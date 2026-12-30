import { tx } from './text';
import type { CardDefinition } from './types';
import { assignable, graphId, t, type EffectGraph, type EffectGraphDocument, type GraphNode, type GraphPort, type TypeDescriptor } from './graph/types';

/**
 * 「动态费用」的判定层。真人 2026-11-19 提的这条原话是「卡片的费用可以不设定为固定值。需要指定一个卡片内的
 * 计算子图来获取费用。（当极端状态下无法通过正常该方式获得费用时，视为0避免报错）」，
 * 第一版做完之后复验又改了两处口（都按他写的做）：
 * 「改为始终可以勾选动态费用。在采用动态费用时自动添加一个已经设置好参数和输出的子图」、
 * 「不再能够主动选择计算子图作为费用，而是将这个功能与这个初始准备好参数的子图绑定，费用子图不能删除，
 * 只要生成过这个子图，即使关掉动态费用也只会隐藏而不会删除」。
 * 2026-11-20 他又一句话加了一条参数：「另外给费用子图新增『对局』参数」（按轮次、按现在是谁的回合调价）。
 *
 * 现在这一条的形状（逐条都不是我自己猜的）：
 * ① **一张专属图，不给挑**：每件卡片作品只有一张「费用计算」子图，第一次勾上那颗勾选框时由工坊自动生成——
 *    四个入参端口（`user` / `card` / `base` / `game`）与一个数值输出都预先备好，而且**默认已经把「卡面费用」接到输出上**，
 *    所以刚勾上那一刻费用与勾选前一模一样，作者往图里接别的算法才改变得了费用。
 *    作者不能把自己另画的计算子图指认为费用来源，也删不掉这张（要停用就关掉那颗勾选）。
 * ② **开关与绑定是两个字段**：`dynamicCost` 是那颗勾选框，`costGraphId` 是那张图的 ID。
 *    关掉勾选只把图**藏起来**（工坊的图列表不再列出它），ID 与图本体都留在作品里；再勾上用的还是**同一张**，
 *    作者在里面写好的算法不会因为关过一次就丢。
 * ③ **参数按端口 ID 喂、费用取第一个输出**（端口 ID 由生成器与「补回费用参数」按钮写死，改显示名不断线；
 *    这四个 ID 之外的入参必须有默认值）。
 * ④ **动态算出来的是基础费用**：FB-056 的「使用费用修正」照旧加在它之上，「使用卡片限制」的费用上下限
 *    也按这份基础值判（与 FB-056 一样不含别处的加值与倍率）。
 * ⑤ **极端状态一律按 0**：那张图没了（整图快照替换把它换掉了、或种类不再是计算子图）、跑出错、
 *    返回的不是数字、递归回到这张卡自己的费用——都按 **0** 结算，不报错也不禁用作品。
 *    局外（工坊实时预览、作品库、明细、分享、首页、卡片选择弹窗）没有对局状态，卡面写「**不定**」；
 *    作品库里按星星筛选与排序仍照「费用」那格比（那是唯一能静态比较的数）。
 *
 * 两个字段都是可选的：四个版本号与 `CONTENT_VERSION` 一律不动，旧作品与旧内容包没有这两条 ＝ 固定费用，
 * 旧版读到新包会把它们剥掉，那张卡退回固定费用照常能用。
 */

/** 引擎按端口 ID 提供的四个参数（真人 2026-11-19 选的「固定入参端口」，2026-11-20 又点名加一条「对局」）。 */
export const COST_PARAM_IDS = ['user', 'card', 'base', 'game'] as const;
export type CostParamId = typeof COST_PARAM_IDS[number];

export interface CostParameter {
  id: CostParamId;
  /** 界面显示的参数名（也是生成器新建端口时的 label；绑定看的是 `id`）。 */
  label: string;
  /** 引擎喂进去的值的类型，端口类型必须接得住它。 */
  type: TypeDescriptor;
  description: string;
}

export const COST_PARAMETERS: CostParameter[] = [
  { id: 'user', label: tx('graph.param.cost_user'), type: t.object('unit'), description: tx('graph.param.cost_user_help') },
  { id: 'card', label: tx('graph.param.cost_card'), type: t.optional(t.object('card')), description: tx('graph.param.cost_card_help') },
  { id: 'base', label: tx('graph.param.cost_base'), type: t.finite, description: tx('graph.param.cost_base_help') },
  // 真人 2026-11-20：「另外给费用子图新增『对局』参数」——按当前轮次、按现在是谁的回合、按卡组还剩几张调价。
  { id: 'game', label: tx('graph.param.cost_game'), type: t.object('game'), description: tx('graph.param.cost_game_help') },
];

/** 那张专属图的输出端口 ID（引擎取的是第一个输出；这个名字是给作者看的）。 */
export const COST_OUTPUT_ID = 'cost';

export function costParameter(id: string | undefined): CostParameter | undefined {
  return COST_PARAMETERS.find(item => item.id === id);
}

/** 端口 ID 写死，作者只改显示名与类型（改名字不会断线）。 */
export function createCostParameter(id: CostParamId): GraphPort {
  const parameter = costParameter(id)!;
  return { id: parameter.id, label: parameter.label, type: parameter.type };
}

/**
 * 第一次勾上「费用来自动态计算」时生成的那张计算子图：入口 → 返回，四个入参端口都备好，
 * 并且默认把「卡面费用」那颗参数接到输出上——勾上这一条不会让费用突变。
 * 输出的默认值也写上 0：作者把那条默认连线删掉之后，图本身仍然编译得过（那时费用就是 0，看得见也改得动）。
 */
export function createCostGraph(): EffectGraph {
  const entry: GraphNode = { id: graphId('n'), type: 'entry', position: { x: 60, y: 140 }, config: {}, values: {} };
  const returns: GraphNode = { id: graphId('n'), type: 'return', position: { x: 560, y: 140 }, config: {}, values: {} };
  return {
    id: graphId('g'), name: tx('graph.cost_graph_name'), kind: 'function',
    nodes: [entry, returns],
    edges: [
      { id: graphId('e'), source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
      { id: graphId('e'), source: entry.id, sourcePort: 'base', target: returns.id, targetPort: COST_OUTPUT_ID, kind: 'data' },
    ],
    inputs: COST_PARAMETERS.map(parameter => createCostParameter(parameter.id)),
    outputs: [{ id: COST_OUTPUT_ID, label: tx('graph.cost_graph_output'), type: t.finite, default: 0 }],
  };
}

/** 这张卡此刻是否要用动态费用（关掉那颗勾选＝读 `cost` 那格，哪怕那张图还留在作品里）。 */
export function isDynamicCostCard(definition: Pick<CardDefinition, 'costGraphId' | 'dynamicCost'> | null | undefined): boolean {
  return !!definition?.dynamicCost && !!definition.costGraphId;
}

/** 这件作品的费用子图 ID（生成过就一直留着，与开关无关）。 */
export function costGraphIdOf(definition: Pick<CardDefinition, 'costGraphId'> | null | undefined): string | undefined {
  return definition?.costGraphId || undefined;
}

/**
 * 按 ID 取本作品的费用子图；不存在、或那张图已经不是计算子图时答 undefined（结算按 0）。
 * 这里**不看** `dynamicCost`：引擎那一头在 `engine/cardCost.ts` 的 `cardBaseCost` 里先过开关，
 * 而工坊与编译器要连藏着的那张一起看（要显示、要保护、要校验形状、要能认出「还能接着用同一张」）。
 */
export function costGraphOf(definition: Pick<CardDefinition, 'effectGraph' | 'costGraphId'> | null | undefined): EffectGraph | undefined {
  const id = costGraphIdOf(definition);
  return id ? (definition?.effectGraph?.graphs ?? []).find(graph => graph.id === id && graph.kind === 'function') : undefined;
}

/**
 * 生成那张图之前先问这一句：作品里现在**还认得出**是哪一张吗？认得出就接着用同一张。
 * 认不出（没生成过，或整图快照替换把那张换掉了、改成别的种类了）时勾上勾选框就重新生成一张。
 */
export function hasCostGraph(definition: Pick<CardDefinition, 'effectGraph' | 'costGraphId'> | null | undefined): boolean {
  return !!costGraphOf(definition);
}

/** 把一张新的费用子图并进这份图文档（图本体追加在末尾，其余原样保留）。 */
export function withCostGraphDocument(document: EffectGraphDocument | undefined, graph: EffectGraph): EffectGraphDocument {
  const base: EffectGraphDocument = document ?? { version: 2, graphs: [], variables: [], records: [] };
  return { ...base, graphs: [...base.graphs, graph] };
}

/**
 * 那颗「费用来自动态计算」勾选框要写进作品的补丁（真人复验改的口：始终可勾，勾上就自动备好一张图）。
 * 勾上：认得出原来那张就沿用同一张（里面作者写好的算法不丢），认不出（没生成过，或整图快照替换把它换掉了）
 * 才当场生成一张新的。关掉只写 `dynamicCost: false`——那张图与 `costGraphId` 都留着，只是被工坊藏起来。
 * 勾上时把这张图也并进每一份卡内储备的图文档（与 `synchronizeCardLibrary` 的共享库口径一致）：
 * 否则主作品独有这一张图，切换到储备页一挂载、发布就用储备页那份旧文档反写主作品，费用图当场被挤掉。
 */
export function dynamicCostPatch(definition: CardDefinition, on: boolean): Partial<CardDefinition> {
  if (!on) return { dynamicCost: false };
  const existing = costGraphOf(definition);
  const graph = existing ?? createCostGraph();
  const patch: Partial<CardDefinition> = { dynamicCost: true, costGraphId: graph.id };
  if (!existing) patch.effectGraph = withCostGraphDocument(definition.effectGraph, graph);
  if (definition.inlineReserves?.length) {
    patch.inlineReserves = definition.inlineReserves.map(reserve => reserve.effectGraph?.graphs.some(item => item.id === graph.id)
      ? reserve
      : { ...reserve, effectGraph: withCostGraphDocument(reserve.effectGraph, structuredClone(graph)) });
  }
  return patch;
}

/**
 * 把「费用来自动态计算」的绑定补回一件卡片作品（DEV-288）：认得出 `costGraphId` 那张计算子图就沿用，
 * 认不出（没生成过、被整图快照换掉、或 AI 通道根本没绑）就生成一张新的并绑上——与上面那颗勾选框
 * 同一套口径（`dynamicCostPatch`，含卡内储备同步）。本来就认得出时原样返回、不改任何字段；
 * 没开动态费用时也原样返回。AI 通道（单件与批量）重建候选后用它补回绑定。
 */
export function bindCostGraph(definition: CardDefinition): CardDefinition {
  return definition.dynamicCost ? { ...definition, ...dynamicCostPatch(definition, true) } : definition;
}

/**
 * 卡面与明细上那一枚星星的文本。
 * `resolved` 是引擎随视图下发的当前费用（局内都有）；没有对局状态时动态卡写「不定」，
 * 免得作者与玩家把一个根本不参与结算的占位数字当成真费用。
 * FB-148（真人 2026-12-21）：这张卡勾了「显示数字」（`costShowNumber`）时，局外读不到现算费用
 * 就写「费用」那格的数字后面加一个问号（如「3？」），仍然排斜体（样式同一条 `.cost-dynamic`）；
 * 对局手牌上照旧显示现算数字、不加问号。只在「费用来自动态计算」勾上时才读这一条。
 */
export function cardCostText(definition: Pick<CardDefinition, 'cost' | 'costGraphId' | 'dynamicCost' | 'costShowNumber'>, resolved?: number): string {
  if (resolved !== undefined) return String(resolved);
  if (!isDynamicCostCard(definition)) return String(definition.cost ?? 0);
  return definition.costShowNumber ? tx('room.ui.cost_dynamic_number', { cost: String(definition.cost ?? 0) }) : tx('room.ui.cost_dynamic');
}

/** 第一个输出端口能不能当费用用（数值档，或「任意」由引擎当场判）。 */
export function costOutputUsable(type: TypeDescriptor | undefined): boolean {
  return !!type && ['number', 'finite', 'any'].includes(type.kind);
}

/**
 * 一个入参端口能不能在费用计算里用：
 * `'type'` ＝ ID 是引擎提供的三个参数之一，但类型接不住那个值；
 * `'value'` ＝ 既不是那三个 ID，也没有可用的默认值（引擎无从提供，调用时必缺）。
 * 返回 undefined 表示这个端口没问题。
 */
export function costInputProblem(port: GraphPort): 'type' | 'value' | undefined {
  const parameter = costParameter(port.id);
  if (parameter) return assignable(parameter.type, port.type) ? undefined : 'type';
  return port.default === undefined ? 'value' : undefined;
}
