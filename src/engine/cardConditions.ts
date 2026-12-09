import { t } from '../shared/text';
import { EFFECT_LIMIT, type CardInstance, type Definition, type EffectContext, type GameState, type Value } from '../shared/types';
import type { EffectGraph, EffectGraphDocument } from '../shared/graph/types';
import { validValue } from '../shared/graph/compiler';
import { executeGraph, type GraphHost } from './graphRuntime';
// 「卡片条件」借的两份现成件与动态费用同一套：纯表达式求值器（DEV-81 那条口径）与卡片实例引用。
import { passiveExpressionEvaluator } from './effects';
import { ref } from './graphObjects';
import { findReserve } from './reserves';
import { emptyCardPassiveRules, type CardPassiveRules } from '../shared/cardUseRules';

/**
 * 「卡片条件」（真人 2026-12-09）：给常驻节点「使用卡片限制」与「使用费用修正」各接一张
 * **本作品的计算子图**——恰好 1 个输入端口（接这张卡的实例）、1 个输出端口（布尔）。
 * 对某张卡运行时返回 `true` 即「满足筛选」：「使用卡片限制」按它决定这张卡命中哪条限制
 *（「只能」＝放开、「不能」＝排除），「使用费用修正」按它决定这条加值／倍率生效不生效。
 *
 * 与 FB-056 那三条常驻查询、DEV-79 动态费用同一条只读口径：图里任何一步出错都当
 * **「不满足」**（对「只能」表现为压住这张卡、对「不能」表现为没排除、对费用修正表现为不生效），
 * 不把整局带崩，也不禁用作品。形状校验（1 进 1 出、类型接得住、无旧版节点）在编译器提前点名。
 *
 * 判定为什么是「标记」而不是「丢规则」：见 `shared/cardUseRules.ts` 的 `conditionOk` 注释——
 * 「只能」＋唯一一条条件不命中时仍要压住这张卡（返回该条、界面写清是谁压的）。
 */

/** 正在算条件的那组（来源作品＋条件图＋卡片实例），用来挡住递归；跨卡片嵌套封顶，防指数级展开。 */
const evaluating = new Set<string>();
let nesting = 0;
const MAX_NESTING = 8;

/**
 * 这张卡对这张条件子图是否「满足」。按规则上的 `sourceId` 找回来源作品
 *（与 helpers.presentationOrigin 同一把查法：卡片／角色／地图／储备），
 * 在它自己的图文档里找那张计算子图；图没了、种类不对、跑出错、返回的不是布尔 `true`
 * 或撞上递归，一律 `false`。
 */
export function cardConditionMatches(s: GameState, sourceId: string, graphId: string, card: CardInstance, user: string): boolean {
  const definition = s.catalog.cards[sourceId] ?? s.catalog.characters[sourceId] ?? s.catalog.maps[sourceId] ?? findReserve(s.catalog, sourceId);
  const document = definition?.effectGraph;
  const graph = document?.graphs.find(item => item.id === graphId && item.kind === 'function');
  if (!definition || !document || !graph || !graph.inputs.length || !graph.outputs.length) return false;
  const key = `${sourceId}|${graphId}|${card.uid}`;
  if (evaluating.has(key) || nesting >= MAX_NESTING) return false;
  evaluating.add(key);
  nesting++;
  try {
    return runConditionGraph(s, document, graph, card, user, definition);
  } catch {
    return false;
  } finally {
    evaluating.delete(key);
    nesting--;
  }
}

/** 跑一次条件子图，取唯一输出；任何一步不对都抛出去，由 `cardConditionMatches` 收成 false。 */
function runConditionGraph(s: GameState, document: EffectGraphDocument, graph: EffectGraph, card: CardInstance, user: string, definition: Definition): boolean {
  const input = graph.inputs[0];
  const output = graph.outputs[0];
  // 引擎按**唯一输入端口**喂这张卡的实例引用（端口 id 不限，显示名作者随便改）；
  // 端口类型接不住卡片实例时 validValue 当场抛错，由上层收成 false。
  const value: Value = ref('card', card.uid);
  if (!validValue(value, input.type, document)) throw new Error(t('engine.error.card_condition_graph_input_type', { label: input.label }));
  const parameters: Record<string, Value> = { [input.id]: structuredClone(value) };
  const player = s.players.find(item => item.id === user);
  const context: EffectContext = {
    self: user, target: user, eventPlayer: user, amount: 0, panel: player?.position ?? '',
    ...(player && s.battle ? { battleParticipants: [s.battle.attacker, s.battle.defender] as [string, string] } : {}),
    // 这张卡就是查询的主体：卡片记录／「这张卡片实例 ID」上下文照旧读得到（与费用计算同一条口径）。
    cardInstanceId: card.uid,
  };
  let operations = 0;
  // 与费用计算同一条只读宿主：写入、随机、投掷、选择、动作都不该出现（编译期已点名旧版节点），
  // 真撞上了就当场抛错，收成「不满足」，不会半途改到状态。
  const evaluateExpression = passiveExpressionEvaluator(s, definition.id, user, !!player);
  const host: GraphHost = {
    state: s, context, definition, passive: true,
    tick: () => { if (++operations > EFFECT_LIMIT) throw new Error(t('engine.cost_graph_too_many')); },
    evaluate: (expression, variables) => evaluateExpression(expression, context, variables),
    execute: () => { throw new Error(t('engine.cost_graph_legacy')); },
    operation: () => { throw new Error(t('engine.cost_graph_no_action')); },
  };
  const result = executeGraph(document, graph.id, host, {}, parameters);
  // 输出只有布尔 `true` 算满足：图跑出错、返回数字／文本／空值（'any' 端口的运行时兜底）都按不满足。
  return result[output.id] === true;
}

/**
 * 逐卡评估：给这份规则集里每条接了「卡片条件」的限制／修正写上 `conditionOk`
 *（没有实例可评估时也是 `false`——条件无从回答就当不满足）；没接条件图的原样保留。
 * `game.ts` 的四个读点（出卡候选、实际扣星、玩家视图、CPU 挑卡）都在判定前套这一道，
 * 判定层（cardUseRules）保持纯函数、单测直接钉。
 */
export function cardRulesFor(s: GameState, rules: CardPassiveRules, card: CardInstance | undefined, user: string): CardPassiveRules {
  const all = emptyCardPassiveRules();
  for (const rule of rules.restrictions) all.restrictions.push(withCondition(s, rule, card, user));
  for (const item of rules.adjustments) all.adjustments.push(withCondition(s, item, card, user));
  return all;
}

function withCondition<T extends { conditionGraphId?: string; sourceId: string }>(s: GameState, rule: T, card: CardInstance | undefined, user: string): T {
  if (!rule.conditionGraphId) return rule;
  return { ...rule, conditionOk: card ? cardConditionMatches(s, rule.sourceId, rule.conditionGraphId, card, user) : false };
}