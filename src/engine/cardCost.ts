import { t } from '../shared/text';
import { EFFECT_LIMIT, type CardDefinition, type EffectContext, type GameState, type Value } from '../shared/types';
import { COST_PARAMETERS, costGraphOf, isDynamicCostCard, type CostParamId } from '../shared/cardCost';
import { validValue } from '../shared/graph/compiler';
import { isInfinite } from '../shared/effectValues';
import { executeGraph, type GraphHost } from './graphRuntime';
// DEV-81：那份纯表达式求值器（与 effects 执行图时用的是同一份）从这里借给费用计算，见下面 `runCostGraph` 里的注释。
// 与 graphObjects / graphRuntime 之间本来就是同型的双向引用（只用函数声明，不在模块顶层取值），tsc 与打包都已验证过。
import { passiveExpressionEvaluator } from './effects';
import { findCard, ref } from './graphObjects';

/**
 * 「动态费用」的结算侧（真人 2026-11-19 提的这条，四条口径都当面问过，全文见 `shared/cardCost.ts` 顶部）。
 *
 * 这一份只干一件事：**只读**地跑那张被指定的计算子图，把它第一个输出的数值当成这张卡此刻的基础费用。
 * 与 FB-056 那三条常驻查询（属性修正 / 使用卡片规则 / 属性固定）同一条口径：
 * 查询失败就当这次没算出来，绝不让一局因为一件作品的算法崩掉，也不禁用作品——
 * 差别只在真人这一波把「算不出来」的值定成 **0**（原来那三条是「不贡献修正」）。
 *
 * 三种算不出来的情形都落到 0：
 * ① 那张专属费用图没了（整图快照替换把它换掉了）、或它不再是计算子图；
 * ② 跑的过程里任何一步出错（端口缺值、类型不符、旧版节点、超过 `EFFECT_LIMIT` 的运算数）；
 * ③ 递归：这条费用计算又读到同一张卡（同一个人、同一张实例）的费用。
 *    自己那格的固定数走「卡面费用」参数，不需要绕回来读，所以绕回来的那次本来就无从回答。
 */

/** 正在算费用的那张卡（`作品 ID|使用者|实例 ID`），用来挡住递归。 */
const evaluating = new Set<string>();
/** 跨卡片互相引用的层数（A 的费用算 B、B 又算 A 之外第三张……），封顶就停，防住指数级展开。 */
let nesting = 0;
const MAX_NESTING = 8;

/**
 * 这张卡的费用是否要走动态计算——只看那颗开关（`dynamicCost`）。
 * 关掉开关时那张费用子图仍然留在作品里（只是被工坊藏起来），这时读的就是 `cost` 那格。
 */
export function usesDynamicCost(definition: Pick<CardDefinition, 'costGraphId' | 'dynamicCost'> | undefined): boolean {
  return isDynamicCostCard(definition);
}

/**
 * 这张卡在**这个席位手里**的基础费用（开着动态费用的卡跑那张专属图，其余一律读 `cost` 那格）。
 * 修正用的加值与倍率不在这里——那是 `shared/cardUseRules.ts` 的 `effectiveCardCost`，
 * 两个调用处都按「先取基础值、再过修正」的顺序串起来（真人 2026-11-19 拍的第二条口径）。
 */
export function cardBaseCost(s: GameState, definition: CardDefinition | undefined, user: string, cardUid?: string): number {
  if (!definition) return 0;
  if (!isDynamicCostCard(definition)) return definition.cost ?? 0;
  const key = `${definition.id}|${user}|${cardUid ?? ''}`;
  if (evaluating.has(key) || nesting >= MAX_NESTING) return 0;
  evaluating.add(key);
  nesting++;
  try {
    return runCostGraph(s, definition, user, cardUid);
  } catch {
    return 0;
  } finally {
    evaluating.delete(key);
    nesting--;
  }
}

/** 跑一次费用计算子图，取第一个输出；任何一步不对都抛出去，由 `cardBaseCost` 收成 0。 */
function runCostGraph(s: GameState, definition: CardDefinition, user: string, cardUid: string | undefined): number {
  const document = definition.effectGraph;
  const graph = costGraphOf(definition);
  if (!document || !graph || !graph.outputs.length) throw new Error(t('engine.cost_graph_missing', { id: definition.costGraphId ?? '' }));
  const output = graph.outputs[0];
  const found = cardUid ? findCard(s, cardUid) : undefined;
  const provided: Record<CostParamId, Value> = {
    // 「使用者」：打算用这张卡的那个人（野怪与 Boss 也用同一颗端口，按 unit 读）。
    user: ref('unit', user),
    // 「这张卡」：手上的这一份实例；牌堆里、明细里或已经离场时给空值（端口类型是可空对象才接得住）。
    card: found ? ref('card', found.card.uid) : null,
    // 「卡面费用」：`cost` 那格，作者想「固定值再加减」就从这里起步，不必绕回来读自己的费用。
    base: definition.cost ?? 0,
    // 「对局」：这一局本身（真人 2026-11-20 点名要的）——读得到「当前轮次」「当前玩家」「剩余卡组张数」
    // 「弃牌堆张数」「进行中的战斗」这些，按轮次或局势调价就从它起步。给的是与「获取上下文 → 对局」同一个引用。
    game: ref('game', s.id),
  };
  const parameters: Record<string, Value> = {};
  for (const port of graph.inputs) {
    const parameter = COST_PARAMETERS.find(item => item.id === port.id);
    const value = parameter ? provided[parameter.id] : port.default;
    if (value === undefined || !validValue(value, port.type, document)) throw new Error(t('engine.cost_graph_input_value', { label: port.label }));
    parameters[port.id] = structuredClone(value);
  }
  const player = s.players.find(item => item.id === user);
  const context: EffectContext = {
    self: user, target: user, eventPlayer: user, amount: 0, panel: player?.position ?? '',
    ...(player && s.battle ? { battleParticipants: [s.battle.attacker, s.battle.defender] as [string, string] } : {}),
    ...(found ? { cardInstanceId: found.card.uid } : {}),
  };
  let operations = 0;
  // DEV-81（真人 2026-11-20 的 bug 报告：「直接调用子图时数值是对的，但对局里手牌显示和实际扣星没适用上」）：
  // `binary` 的加减乘除、`>` / `<=`、文本拼接这些运算不在 graphRuntime 里，而是交回 effects 那一份共享求值器
  // （graphRuntime.ts 的 binary 分支调 `host.evaluate`）。这一条原先把 evaluate 也做成「一律抛错」，
  // 于是任何带算术或比较的费用图都当场算不出来、按 0 结算。现在借那份**纯表达式**求值器（它自带只读守卫），
  // 而旧版语句（`execute`）与改状态的动作（`operation`）仍旧抛错——那两样才是真会动状态的东西。
  const evaluateExpression = passiveExpressionEvaluator(s, definition.id, user, !!player);
  const host: GraphHost = {
    state: s, context, definition, passive: true,
    // 计算子图全程只读：写入、随机、投掷、选择、动作节点都不该出现（编译期已经点名），
    // 真撞上了就当场抛错，由 `cardBaseCost` 收成 0，不会半途改到状态。
    tick: () => {
      if (++operations > EFFECT_LIMIT) throw new Error(t('engine.cost_graph_too_many'));
    },
    evaluate: (expression, variables) => evaluateExpression(expression, context, variables),
    execute: () => { throw new Error(t('engine.cost_graph_legacy')); },
    operation: () => { throw new Error(t('engine.cost_graph_no_action')); },
  };
  const result = executeGraph(document, graph.id, host, {}, parameters);
  const value = result[output.id];
  // 费用是整数星数：无穷、NaN、文本都不算数（真人那条「极端状态视为 0」），
  // 取整与「不为负」跟 FB-056 那笔修正合并时的口径一致（向下取整、小于 0 按 0）。
  if (isInfinite(value) || typeof value !== 'number' || !Number.isFinite(value)) throw new Error(t('engine.cost_graph_not_number'));
  return Math.max(0, Math.floor(value));
}
