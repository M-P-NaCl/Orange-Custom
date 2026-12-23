import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { advance, applyCommand, createGame, getPlayerView } from '../src/engine/game';
import { cardBaseCost, usesDynamicCost } from '../src/engine/cardCost';
import { objectProperty, ref } from '../src/engine/graphObjects';
import { cardPassiveRules, context } from '../src/engine/helpers';
import { cardCostText, costGraphOf, createCostGraph, dynamicCostPatch, hasCostGraph, isDynamicCostCard } from '../src/shared/cardCost';
import { cardUseRestriction, effectiveCardCost } from '../src/shared/cardUseRules';
import { compileEffectGraph } from '../src/shared/graph/compiler';
import { createGraph, createNode, t, type EffectGraph, type EffectGraphDocument, type GraphNode, type GraphPort } from '../src/shared/graph/types';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import type { CardDefinition, GameState, ReserveDefinition, Statement, Value } from '../src/shared/types';

/**
 * 动态费用（真人 2026-11-19 提的这条，复验时改了两处口）。要钉的东西分三层：
 * ① 结算：开着开关时扣的是那张专属费用图现算的数；极端状态（图没了、返回非数字、绕回自己）一律按 0；
 * ② 绑定：第一次勾上自动生成一张参数与输出都备好的图，默认输出就是「卡面费用」；
 *    关掉开关只把它**藏起来**（图与绑定都留着），再勾上还是同一张，而且这张图不给挑、不给删；
 * ③ 叠加与显示：FB-056 的加值与倍率加在现算值之上，「使用卡片限制」的费用条件按这份基础值判；
 *    局外（没有对局状态）卡面写「不定」，局内一律用引擎随视图下发的现算值。
 * 编译期那一段（形状不对当场点名）钉在最后，那是「提前告知」，不替代 ① 的兜底。
 */

function game(): GameState {
  const c = toCatalog(samplePack());
  return createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
}

const userPort: GraphPort = { id: 'user', label: '使用者', type: t.object('unit') };

/**
 * 造一张只含原生节点的计算子图：`入口 → 返回`，第一个输出端口就是费用。
 * 数据来源四选一：`value` 钉常量、`fromUserLevel` 读「使用者」端口的等级、
 * `selfCost` 读这张卡自己的「获取属性 → 费用」（那就是递归）、`legacy` 放一个旧版节点。
 */
function costDocument(spec: {
  inputs?: GraphPort[];
  output?: GraphPort;
  value?: Value;
  fromUserLevel?: boolean;
  selfCost?: string;
  legacy?: boolean;
} = {}): EffectGraphDocument {
  const graph = createGraph('function', '费用算法');
  const entry = graph.nodes[0];
  const returns = createNode('return');
  graph.nodes.push(returns);
  graph.edges.push({ id: 'e-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' });
  graph.inputs = spec.inputs ?? [];
  graph.outputs = [spec.output ?? { id: 'cost', label: '费用', type: t.finite }];
  let source: GraphNode;
  if (spec.legacy) {
    // 旧版节点（`legacy:` 打头）在费用这条通道上没有求值器可用，编译期就该拦住。
    source = createNode('legacy:binary');
    source.config = { operator: '+', left: 1, right: 1 };
    source.values = { left: 1, right: 1 };
  } else if (spec.fromUserLevel || spec.selfCost) {
    source = createNode('property');
    if (spec.fromUserLevel) {
      source.config = { object: 'unit', property: 'level' };
      graph.edges.push({ id: 'e-user', source: entry.id, sourcePort: 'user', target: source.id, targetPort: 'object', kind: 'data' });
    } else {
      source.config = { object: 'cardDefinition', property: 'cost' };
      source.values = { object: { $ref: 'cardDefinition', id: spec.selfCost ?? '' } };
    }
  } else {
    source = createNode('literal');
    source.config = { valueType: typeof spec.value === 'string' ? 'text' : 'finite' };
    source.values = { value: spec.value ?? 0 };
  }
  graph.nodes.push(source);
  graph.edges.push({ id: 'e-out', source: source.id, sourcePort: 'value', target: returns.id, targetPort: graph.outputs[0].id, kind: 'data' });
  return { version: 2, graphs: [graph], variables: [], records: [] };
}

/**
 * 真人 2026-11-20 报的那件真作品的形状：**比较**（`>` 这类运算不在图运行器里算，而是交回 effects 那一份
 * 共享表达式求值器）＋「如果」分支 ＋ 两个返回。当年的 bug 就出在那条比较上——费用那条通道把
 * `host.evaluate` 做成了「一律抛错」，于是这类图当场算不出来、按 0 结算（卡面显示 0 星、扣星也是 0），
 * 而同一个子图被效果图直接调用时数值是对的（那时宿主用的是真求值器）。这一条钉住它不再退回 0。
 */
function costBranchDocument(threshold: number, expensive: number): EffectGraphDocument {
  const graph = createGraph('function', '费用算法');
  const entry = graph.nodes[0];
  const level = createNode('property');
  level.config = { object: 'unit', property: 'level' };
  const compare = createNode('binary');
  compare.config = { operator: '>' };
  compare.values = { right: threshold };
  const branch = createNode('if');
  const returnsHigh = createNode('return');
  returnsHigh.values = { cost: expensive };
  const returnsBase = createNode('return');
  graph.nodes.push(level, compare, branch, returnsHigh, returnsBase);
  graph.inputs = [userPort, { id: 'base', label: '卡面费用', type: t.finite }];
  graph.outputs = [{ id: 'cost', label: '费用', type: t.finite }];
  graph.edges.push(
    { id: 'e-user', source: entry.id, sourcePort: 'user', target: level.id, targetPort: 'object', kind: 'data' },
    { id: 'e-level', source: level.id, sourcePort: 'value', target: compare.id, targetPort: 'left', kind: 'data' },
    { id: 'e-test', source: compare.id, sourcePort: 'value', target: branch.id, targetPort: 'condition', kind: 'data' },
    { id: 'e-exec', source: entry.id, sourcePort: 'next', target: branch.id, targetPort: 'in', kind: 'exec' },
    { id: 'e-then', source: branch.id, sourcePort: 'then', target: returnsHigh.id, targetPort: 'in', kind: 'exec' },
    { id: 'e-else', source: branch.id, sourcePort: 'else', target: returnsBase.id, targetPort: 'in', kind: 'exec' },
    { id: 'e-base', source: entry.id, sourcePort: 'base', target: returnsBase.id, targetPort: 'cost', kind: 'data' },
  );
  return { version: 2, graphs: [graph], variables: [], records: [] };
}

/** 读「对局」这条参数（真人 2026-11-20 点名加的）：费用就是当前轮次。 */
function costRoundDocument(): EffectGraphDocument {
  const graph = createGraph('function', '费用算法');
  const entry = graph.nodes[0];
  const returns = createNode('return');
  const chapter = createNode('property');
  chapter.config = { object: 'game', property: 'chapter' };
  graph.nodes.push(returns, chapter);
  graph.inputs = [{ id: 'game', label: '对局', type: t.object('game') }];
  graph.outputs = [{ id: 'cost', label: '费用', type: t.finite }];
  graph.edges.push(
    { id: 'e-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
    { id: 'e-game', source: entry.id, sourcePort: 'game', target: chapter.id, targetPort: 'object', kind: 'data' },
    { id: 'e-round', source: chapter.id, sourcePort: 'value', target: returns.id, targetPort: 'cost', kind: 'data' },
  );
  return { version: 2, graphs: [graph], variables: [], records: [] };
}

const card = (over: Partial<CardDefinition> = {}): CardDefinition => ({
  id: 'dyn-card', kind: 'card', name: '动态费用卡', description: '', author: '', revision: 1,
  cardType: 'boost', cost: 5, level: 1, maxCopies: 2, hyper: false, scripts: [], tags: [],
  ...over,
} as CardDefinition);

/**
 * 费用图读**这一份实例的记录**上的卡片作用域变量（真人 2026-12-09 要的「涉及变量的费用」）：
 * 实例那一侧传得进实例、读得到那份记录；定义那一侧传不进实例，这颗变量读取当场抛错、落成 0。
 */
function variableCostDocument(variableId: string): EffectGraphDocument {
  const graph = createGraph('function', '费用算法');
  const entry = graph.nodes[0];
  const returns = createNode('return');
  const variable = createNode('variable');
  variable.config = { variableId };
  graph.nodes.push(returns, variable);
  graph.inputs = [];
  graph.outputs = [{ id: 'cost', label: '费用', type: t.finite }];
  graph.edges.push(
    { id: 'v-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
    { id: 'v-out', source: variable.id, sourcePort: 'value', target: returns.id, targetPort: 'cost', kind: 'data' },
  );
  return { version: 2, graphs: [graph], variables: [{ id: variableId, name: '费用加数', type: t.finite, scope: 'card', default: 0 }], records: [] };
}

/** 接上费用计算子图并把开关打开：省掉「先造文档、再抄它的图 ID」这一步重复。 */
const withCostGraph = (document: EffectGraphDocument, over: Partial<CardDefinition> = {}) =>
  card({ ...over, effectGraph: document, costGraphId: document.graphs[0].id, dynamicCost: true });

/** 把这张卡（可再带几张别的）放进 u0 手里，停在待机。 */
function standby(s: GameState, definition: CardDefinition, extra: { uid: string; definitionId: string }[] = [], uid = 'dyn-1') {
  s.catalog.cards[definition.id] = definition;
  s.players[0].hand = [{ uid, definitionId: definition.id }, ...extra];
  s.players[0].stars = 30;
  s.pending = undefined;
  s.tasks = [{ type: 'standby' }];
  return advance(s);
}
const offered = (s: GameState) => (s.pending?.options ?? []).map(option => option.value);
const view = (s: GameState, who = 'u0') => getPlayerView(s, who).players.find(player => player.id === who)!;

describe('dynamic card cost computed by the card’s own cost subgraph', () => {
  it('pays what the subgraph returns instead of the printed cost, and shows that number in the hand', () => {
    const s = game();
    // 卡面写着 5 星，算法读的是「用这张卡的人此刻的等级」——等级 2 就是 2 星。
    const definition = withCostGraph(costDocument({ inputs: [userPort], fromUserLevel: true }));
    s.players[0].level = 2;
    expect(usesDynamicCost(definition)).toBe(true);
    expect(isDynamicCostCard(definition)).toBe(true);
    expect(costGraphOf(definition)?.id).toBe(definition.costGraphId);
    expect(cardBaseCost(s, definition, 'u0', 'dyn-1')).toBe(2);

    const prompted = standby(s, definition);
    expect(prompted.pending?.kind).toBe('standby');
    // 待机候选按现算的费用放行（30 星、要 2 星），界面那一枚星数也用同一个数。
    expect(offered(prompted)).toContain('dyn-1');
    expect(view(prompted).cardCosts?.[definition.id]).toMatchObject({ cost: 2, dynamic: true });
    expect(view(prompted).cardCosts?.[definition.id]?.adjusted).toBeUndefined();

    const played = applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'dyn-1' });
    // 扣的就是这份现算值（这张卡的 scripts 是空的，不会有别的加减）。
    expect(played.players.find(player => player.id === 'u0')!.stars).toBe(28);
    expect(played.events.some(event => event.kind === 'error')).toBe(false);

    // 「获取属性 → 卡片定义 → 费用」读的也是这一刻的基础费用，作者不必知道它是不是动态算的。
    expect(objectProperty(s, ref('cardDefinition', definition.id), 'cost', context(s, 'u0'), false)).toBe(2);
  });

  it('typesets a dynamic cost in italic, on every card face', () => {
    // 真人 2026-11-20 的显示口径：开着动态费用的卡，卡面那一枚星数（具体数字或「不定」都算）排斜体，
    // 与写死的费用区分开。判定只有 `isDynamicCostCard` 一条、样式只有 `.cost-dynamic` 一条，
    // 两者都在卡面组件里接上；computed style 由 tests/e2e/graph.spec.ts 在真浏览器里钉。
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    expect(css).toContain('.cost-dynamic{font-style:italic}');
    const face = readFileSync(new URL('../src/components/HandCard.tsx', import.meta.url), 'utf8');
    expect(face).toContain("className={isDynamicCostCard(card) ? 'cost-dynamic' : undefined}");
    // 「不定」与现算数字走的是同一个元素，所以两种取值都跟着斜体（判定不看值只看开关）。
    expect(cardCostText(card({ dynamicCost: true, costGraphId: 'g-1' }))).toBe('不定');
    expect(cardCostText(card({ dynamicCost: true, costGraphId: 'g-1' }), 7)).toBe('7');
  });

  it('shows the base cost with a question mark out of game when the card opts in (FB-148)', () => {
    // 真人 2026-12-21：动态费用的「显示数字」子设置——勾上之后，局外读不到现算费用的卡面
    // 不再写「不定」，改显示这张卡「费用」那格的数字后面加一个问号（仍然斜体——样式同一条 `.cost-dynamic`）；
    // 对局手牌照旧显示引擎现算的数字、不加问号。只在「费用来自动态计算」勾上时才读这一条。
    expect(cardCostText(card({ dynamicCost: true, costGraphId: 'g-1', costShowNumber: true }))).toBe('5？');
    expect(cardCostText(card({ dynamicCost: true, costGraphId: 'g-1', costShowNumber: true }), 7)).toBe('7');
    // 极端状态（局内现算 0）：照旧显示数字，不是「0？」。
    expect(cardCostText(card({ dynamicCost: true, costGraphId: 'g-1', costShowNumber: true }), 0)).toBe('0');
    // 没勾这一条（默认）：局外照旧写「不定」。
    expect(cardCostText(card({ dynamicCost: true, costGraphId: 'g-1' }))).toBe('不定');
    // 没勾动态费用：这一勾不生效（勾的值留在作品里），那格数字照旧是费用。
    expect(cardCostText(card({ costShowNumber: true }))).toBe('5');
  });

  it('prices with a comparison and a branch, not only a literal (DEV-81 的 bug), and can read the 对局 parameter', () => {
    const s = game();
    // 他真作品的形状：等级 > 2 就 30 星，否则就是卡面那格 5 星。当年这条比较让费用那条通道当场抛错、兜底成 0。
    const definition = withCostGraph(costBranchDocument(2, 30));
    s.players[0].level = 1;
    expect(cardBaseCost(s, definition, 'u0', 'dyn-1')).toBe(5);
    s.players[0].level = 3;
    expect(cardBaseCost(s, definition, 'u0', 'dyn-1')).toBe(30);
    // 他点名的那两处走的是同一份：手牌上那一枚星数与实际扣的星都跟着这份比较结果，不再停在 0。
    const prompted = standby(s, definition);
    expect(prompted.pending?.kind).toBe('standby');
    expect(offered(prompted)).toContain('dyn-1');
    expect(view(prompted).cardCosts?.[definition.id]).toMatchObject({ cost: 30, dynamic: true, from: '这张卡自己的费用计算' });
    const played = applyCommand(prompted, 'u0', { id: 'dev81', choiceId: prompted.pending!.id, value: 'dyn-1' });
    // 手里 30 星、这张卡此刻要 30 星 → 扣完正好 0（当年扣的是 0：那次计算当场抛错被兜底成 0）。
    expect(played.players.find(player => player.id === 'u0')!.stars).toBe(0);

    // 「对局」这条参数（真人 2026-11-20 点名加的）：按当前轮次定价。
    const byRound = withCostGraph(costRoundDocument());
    s.catalog.cards[byRound.id] = byRound;
    for (const chapter of [1, 3]) {
      s.chapter = chapter;
      expect(cardBaseCost(s, byRound, 'u0', 'dyn-1')).toBe(chapter);
    }
    // 「获取属性 → 卡片定义 → 费用」读的也是这一份，节点与界面不会各算一套。
    expect(objectProperty(s, ref('cardDefinition', byRound.id), 'cost', context(s, 'u0'), false)).toBe(3);
  });

  it('keeps the graph but stops using it when the switch is off, and re-uses the same one when back on', () => {
    const s = game();
    const document = costDocument({ inputs: [userPort], fromUserLevel: true });
    const on = withCostGraph(document);
    // 关掉开关：图仍然挂在作品上（工坊只是把它从图列表里藏起来），但结算读回 `cost` 那格。
    const off = { ...on, dynamicCost: false };
    expect(isDynamicCostCard(off)).toBe(false);
    expect(costGraphOf(off)?.id).toBe(on.costGraphId);
    s.players[0].level = 2;
    expect(cardBaseCost(s, on, 'u0', 'dyn-1')).toBe(2);
    expect(cardBaseCost(s, off, 'u0', 'dyn-1')).toBe(5);
    // 卡面也不再写「不定」——开关关着，这格数字就是费用。
    expect(cardCostText(on)).toBe('不定');
    expect(cardCostText(off)).toBe('5');
    const prompted = standby(s, off);
    expect(view(prompted).cardCosts?.[off.id]).toBeUndefined();
    expect(offered(prompted)).toContain('dyn-1');
    const played = applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'dyn-1' });
    expect(played.players.find(player => player.id === 'u0')!.stars).toBe(25);
  });

  it('generates one prepared cost subgraph on first use and keeps binding to that same graph', () => {
    // 生成器那份形状：三个入参端口 ID 写死、一个数值输出、入口 → 返回、默认把「卡面费用」接到输出上。
    const generated = createCostGraph();
    expect(generated.kind).toBe('function');
    expect(generated.inputs.map(port => port.id)).toEqual(['user', 'card', 'base', 'game']);
    expect(generated.outputs.map(port => [port.id, port.type.kind])).toEqual([['cost', 'finite']]);
    expect(generated.nodes.map(node => node.type)).toEqual(['entry', 'return']);
    expect(generated.edges).toHaveLength(2);
    // 编译期这一张就该是干净的（作者勾上开关不该立刻撞上红字）。
    const fresh = card({ effectGraph: { version: 2, graphs: [generated], variables: [], records: [] }, costGraphId: generated.id, dynamicCost: true });
    expect(compileEffectGraph(fresh.effectGraph!, fresh).diagnostics.filter(item => item.severity === 'error')).toEqual([]);
    // 默认输出接的是「卡面费用」，所以刚勾上那一刻费用与勾选前一模一样。
    const s = game();
    s.players[0].level = 4;
    expect(cardBaseCost(s, fresh, 'u0', 'dyn-1')).toBe(fresh.cost);

    // 工坊那颗勾选框的补丁：第一次勾上生成并绑上，之后再勾用同一张，关掉只改开关。
    const start = card({});
    const first = { ...start, ...dynamicCostPatch(start, true) } as CardDefinition;
    expect(first.dynamicCost).toBe(true);
    expect(hasCostGraph(first)).toBe(true);
    const second = { ...first, ...dynamicCostPatch(first, true) } as CardDefinition;
    expect(second.costGraphId).toBe(first.costGraphId);
    const closed = { ...second, ...dynamicCostPatch(second, false) } as CardDefinition;
    expect(closed.dynamicCost).toBe(false);
    expect(closed.costGraphId).toBe(first.costGraphId);
    expect(hasCostGraph(closed)).toBe(true);
    const reopened = { ...closed, ...dynamicCostPatch(closed, true) } as CardDefinition;
    expect(reopened.costGraphId).toBe(first.costGraphId);
    // 认不出原来那张（被整图快照替换换掉了）时才重新生成一张，不会留一个对不上的绑定。
    const replaced = { ...reopened, effectGraph: { version: 2 as const, graphs: [], variables: [], records: [] } };
    expect(hasCostGraph(replaced)).toBe(false);
    expect({ ...replaced, ...dynamicCostPatch(replaced, true) }.costGraphId).not.toBe(first.costGraphId);
  });

  it('puts the generated cost subgraph into inline reserves too, so a reserve-page publish keeps it', () => {
    // 主作品独有这张图时，切到卡内储备页一挂载、发布就用储备页那份旧文档反写主作品，费用图被挤掉。
    const reserve: ReserveDefinition = { kind: 'reserve', id: 'dyn-inline', name: '内层', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } };
    const start = card({ inlineReserves: [reserve] });
    const first = { ...start, ...dynamicCostPatch(start, true) } as CardDefinition;
    expect(first.inlineReserves![0].effectGraph!.graphs.map(graph => graph.id)).toEqual([first.costGraphId]);
    // 再勾一次（认得出原来那张）：储备页那份也补上同一张，不会多出第二张。
    const second = { ...first, ...dynamicCostPatch(first, true) } as CardDefinition;
    expect(second.costGraphId).toBe(first.costGraphId);
    expect(second.inlineReserves![0].effectGraph!.graphs.filter(graph => graph.id === first.costGraphId)).toHaveLength(1);
  });

  it('treats every extreme state as zero — free to play, no error, work not disabled', () => {
    const cases: [string, () => CardDefinition][] = [
      // ① 绑定留着、图没了（整图快照替换把那张换掉了）。
      ['graph replaced', () => ({ ...card(), effectGraph: costDocument({ value: 4 }), costGraphId: 'g-gone', dynamicCost: true })],
      // ② 跑通了、返回的却不是数字。
      ['not a number', () => withCostGraph(costDocument({ value: '三点', output: { id: 'cost', label: '费用', type: t.any } }))],
      // ③ 递归：费用算法里又去读这张卡自己的「费用」。
      ['self read', () => withCostGraph(costDocument({ selfCost: 'dyn-card' }))],
    ];
    for (const [label, build] of cases) {
      const s = game();
      const definition = build();
      expect(cardBaseCost(s, definition, 'u0', 'dyn-1'), label).toBe(0);
      const prompted = standby(s, definition);
      // 按 0 结算意味着这张卡照样打得出去：不会因为算不出来就扣不起星、也不会被禁掉这件作品。
      expect(offered(prompted), label).toContain('dyn-1');
      // 视图里仍然下发这一份（卡面显示 0，而不是退回卡面那格 5）。
      expect(view(prompted).cardCosts?.[definition.id], label).toMatchObject({ cost: 0, dynamic: true });
      const played = applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'dyn-1' });
      expect(played.players.find(player => player.id === 'u0')!.stars, label).toBe(30);
      expect(played.disabled.includes(definition.id), label).toBe(false);
      expect(played.events.some(event => event.kind === 'error'), label).toBe(false);
    }
  });

  it('layers the standing cost adjustments on top, and lets the cost conditions judge the computed base', () => {
    const s = game();
    // 一张常驻来源：压「费用 2 星以上的增益卡」＋ 所有卡片费用 +2（与 FB-056 那条用例同一形状）。
    const gift = { uid: 'dyn-gift-card', definitionId: 'dyn-gift' };
    s.catalog.cards['dyn-gift'] = {
      ...s.catalog.cards['seed-pocket'], id: 'dyn-gift', name: '费用作', cardType: 'gift', cost: 0,
      passiveEffect: { target: { kind: 'self' }, body: [
        { op: 'restrictCardUse', mode: 'cannot', cardType: 'boost', costMin: 2 },
        { op: 'adjustCardCost', mode: 'add', amount: literal(2) },
      ] as Statement[] },
    };
    const definition = withCostGraph(costDocument({ inputs: [userPort], fromUserLevel: true }));
    s.players[0].level = 1;
    const prompted = standby(s, definition, [gift]);
    const rules = cardPassiveRules(s, 'u0');
    const base = cardBaseCost(s, definition, 'u0', 'dyn-1');
    // ③ 前半：动态算出 1，常驻的 +2 加在它之上 → 实付 3（不是 5 + 2）。
    expect(base).toBe(1);
    expect(effectiveCardCost(base, rules)).toBe(3);
    expect(view(prompted).cardCosts?.[definition.id]).toMatchObject({ cost: 3, dynamic: true, adjusted: true });
    // ③ 后半：「费用 2 星以上不能用」判的是这份基础值，1 星没到线 → 放开。
    expect(cardUseRestriction(rules, definition, base)).toBeUndefined();
    expect(offered(prompted)).toContain('dyn-1');
    // 等级抬到 2 → 基础值 2，正好落进那条限制：这张卡此刻不能用。
    // （限制条件读的是**基础值**，不含别处的 +2 —— 与 FB-056 那条口径一字不差。）
    s.players[0].level = 2;
    const raised = cardBaseCost(s, definition, 'u0', 'dyn-1');
    expect(raised).toBe(2);
    expect(cardUseRestriction(rules, definition, raised)?.sourceName).toBe('费用作');
    s.players[0].hand = [{ uid: 'dyn-1', definitionId: definition.id }, gift];
    s.pending = undefined;
    s.tasks = [{ type: 'standby' }];
    expect(offered(advance(s))).not.toContain('dyn-1');
  });

  it('exposes the cost as a card-instance property, passing the instance the definition cannot', () => {
    const s = game();
    // ① 实例那一侧把这一份传进去：费用图读**这一份实例的记录**上的卡片作用域变量。
    //    定义的「费用」传不进实例（那颗变量读取当场抛错、落成 0）；实例的「费用」读到 7。
    const variableDoc = variableCostDocument('cv-1');
    const definition = withCostGraph(variableDoc);
    s.catalog.cards[definition.id] = definition;
    s.players[0].hand = [{ uid: 'cv-1-card', definitionId: definition.id }];
    s.players[0].hand[0].memory = { 'cv-1': 7 };
    expect(objectProperty(s, ref('card', 'cv-1-card'), 'cost', context(s, 'u0'), false)).toBe(7);
    expect(objectProperty(s, ref('cardDefinition', definition.id), 'cost', context(s, 'u0'), false)).toBe(0);
    // ② 在手按**持有者**算用户（与扣星、卡面同一份算法），不按读它的人：u0 读 u1 手里那张＝u1 的等级。
    const s2 = game();
    const levelDef = withCostGraph(costDocument({ inputs: [userPort], fromUserLevel: true }));
    s2.catalog.cards[levelDef.id] = levelDef;
    s2.players[0].level = 1;
    s2.players[1].level = 4;
    s2.players[1].hand = [{ uid: 'lv-1', definitionId: levelDef.id }];
    expect(objectProperty(s2, ref('card', 'lv-1'), 'cost', context(s2, 'u0'), false)).toBe(4);
    // 同一张卡的定义费用按读它的人（u0）算＝1——两条读法的差别正是「谁要用它」。
    expect(objectProperty(s2, ref('cardDefinition', levelDef.id), 'cost', context(s2, 'u0'), false)).toBe(1);
    // ③ 不在手（牌堆里）：没有持有者，按读它的人算用户——u0 的等级 1 → 1。
    s2.players[1].hand = [];
    s2.deck.push({ uid: 'lv-2', definitionId: levelDef.id });
    expect(objectProperty(s2, ref('card', 'lv-2'), 'cost', context(s2, 'u0'), false)).toBe(1);
    // ④ 没接费用子图的卡：实例费用照 `cost` 那格，与从前一字不差。
    const plain = card({ id: 'plain-cost', cost: 6 });
    s.catalog.cards[plain.id] = plain;
    s.players[0].hand.push({ uid: 'plain-1', definitionId: plain.id });
    expect(objectProperty(s, ref('card', 'plain-1'), 'cost', context(s, 'u0'), false)).toBe(6);
  });

  it('names a badly shaped cost subgraph at compile time, but only while the switch is on', () => {
    const errors = (document: EffectGraphDocument, over: Partial<CardDefinition> = {}) =>
      compileEffectGraph(document, withCostGraph(document, over)).diagnostics
        .filter(item => item.severity === 'error').map(item => item.message).join('；');

    // 形状对：零入参、一个数值输出 → 一声不吭。
    expect(errors(costDocument({ value: 2 }))).toBe('');
    // 三个参数都声明了、类型也接得住 → 同样一声不吭（连默认值都不必填）。
    expect(errors(costDocument({ value: 2, inputs: [
      { id: 'user', label: '使用者', type: t.object('unit') },
      { id: 'card', label: '这张卡', type: t.optional(t.object('card')) },
      { id: 'base', label: '卡面费用', type: t.finite },
    ] }))).toBe('');
    // 指向一张不存在的图。
    expect(compileEffectGraph(costDocument({ value: 2 }), card({ costGraphId: 'g-nope', dynamicCost: true })).diagnostics
      .map(item => item.message).join('；')).toContain('找不到这张卡的费用计算子图');
    // 那张图不再是计算子图（被换成别的种类）时也点名。
    const procedure = costDocument({ value: 2 });
    procedure.graphs[0].kind = 'procedure' as EffectGraph['kind'];
    expect(errors(procedure)).toContain('必须是一张「计算子图」');
    // 第一个输出不是数值。
    expect(errors(costDocument({ value: 2, output: { id: 'cost', label: '费用', type: t.text } }))).toContain('第一个输出');
    // 一个输出都没有。
    const silent = costDocument({ value: 2 });
    silent.graphs[0].outputs = [];
    expect(errors(silent)).toContain('第一个输出');
    // 认得的参数 ID 但类型接不住（把「使用者」写成文本）。
    expect(errors(costDocument({ value: 2, inputs: [{ id: 'user', label: '使用者', type: t.text }] }))).toContain('接不住引擎提供的同名参数');
    // 「对局」这条也一样：ID 认得，但类型得接得住那个 game 引用。
    expect(errors(costDocument({ value: 2, inputs: [{ id: 'game', label: '对局', type: t.text }] }))).toContain('接不住引擎提供的同名参数');
    expect(errors(costDocument({ value: 2, inputs: [{ id: 'game', label: '对局', type: t.object('game') }] }))).toBe('');
    // 不认识的入参又没默认值：调用时必缺。
    expect(errors(costDocument({ value: 2, inputs: [{ id: 'helper', label: '帮忙的', type: t.finite }] }))).toContain('也没有默认值');
    // 不认识的入参带上默认值就行（引擎照默认值喂）。
    expect(errors(costDocument({ value: 2, inputs: [{ id: 'helper', label: '帮忙的', type: t.finite, default: 1 }] }))).toBe('');
    // 旧版节点在这条通道上没有求值器，编译期就该拦住。
    expect(errors(costDocument({ legacy: true }))).toContain('不能包含旧版节点');
    // 开关关着时这张图只是藏在作品里，形状不该拦下保存。
    const offSwitch = costDocument({ value: 2, inputs: [{ id: 'helper', label: '帮忙的', type: t.finite }] });
    expect(compileEffectGraph(offSwitch, { ...card(), effectGraph: offSwitch, costGraphId: offSwitch.graphs[0].id, dynamicCost: false })
      .diagnostics.filter(item => item.severity === 'error')).toEqual([]);
  });
});

const definitionId = (definition: CardDefinition) => definition.id;
