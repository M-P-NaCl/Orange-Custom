import { describe, expect, it } from 'vitest';
import { advance, applyCommand, createGame, getPlayerView } from '../src/engine/game';
import { cardRulesFor } from '../src/engine/cardConditions';
import { cardMatchesUseFilter, cardUseFilterIsEmpty, cardUseFilterSummary, cardUseRestriction, effectiveCardCost, type CardPassiveRules } from '../src/shared/cardUseRules';
import { compileEffectGraph } from '../src/shared/graph/compiler';
import { createGraph, createNode, t, type EffectGraph, type EffectGraphDocument, type GraphNode, type GraphPort } from '../src/shared/graph/types';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import type { CardDefinition, Definition, GameState, Statement } from '../src/shared/types';

/**
 * 「卡片条件」（真人 2026-12-09）：「使用卡片限制」与「使用费用修正」各接一张本作品的计算子图
 *（恰好 1 进卡片实例、1 出布尔，true＝满足筛选）。要钉的东西分三层：
 * ① 判定层：条件图的答案写成 `conditionOk` 标记——「只能」＋条件不命中仍压住这张卡
 * （不是把规则丢掉）、「不能」＋条件不命中＝没排除、费用修正跳过不满足的那条；
 * ② 引擎接线：出卡候选、实扣的星、随视图下发的那份费用与压暗原因，四处同一份判据；
 * ③ 兜底与点名：图没了 / 返回非布尔 / 旧版节点 / 没有实例都按「不满足」，编译期把形状不对的当场点名。
 */
function game(): GameState {
  const c = toCatalog(samplePack());
  return createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
}

const source = { sourceId: 'giver', sourceName: '条件作' };

/** 造一张计算子图的骨架：1 个输入端口（默认接卡片实例）、1 个布尔输出端口；入口往后的接线由调用方自己接。 */
function conditionDocument(build: (graph: EffectGraph, entry: GraphNode, input: GraphPort) => void, input: GraphPort = { id: 'card', label: '这张卡', type: t.object('card') }, output: GraphPort = { id: 'ok', label: '满足', type: t.boolean }): EffectGraphDocument {
  const graph = createGraph('function', '卡片条件');
  const entry = graph.nodes[0];
  graph.inputs = [input];
  graph.outputs = [output];
  build(graph, entry, input);
  return { version: 2, graphs: [graph], variables: [], records: [] };
}

/** 与卡片实例无关、恒真／恒假的布尔子图（「满足」那一格接一个常量）。 */
function boolDocument(value: boolean): EffectGraphDocument {
  return conditionDocument((graph, entry) => {
    const returns = createNode('return');
    const flag = createNode('literal');
    flag.config = { valueType: 'boolean' };
    flag.values = { value };
    graph.nodes.push(returns, flag);
    graph.edges.push(
      { id: 'e-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
      { id: 'e-out', source: flag.id, sourcePort: 'value', target: returns.id, targetPort: 'ok', kind: 'data' },
    );
  });
}

/**
 * 逐卡有别的条件子图：「这张卡的定义费用 ≥ 门槛」才满足。
 * 卡片实例 → 「定义」→ 费用 → 比较 → 如果分支两个返回——钉住引擎喂进来的确实是这张卡的实例。
 */
function costDocument(threshold: number): EffectGraphDocument {
  return conditionDocument((graph, entry) => {
    const definition = createNode('property');
    definition.config = { object: 'card', property: 'definition' };
    const cost = createNode('property');
    cost.config = { object: 'cardDefinition', property: 'cost' };
    const compare = createNode('binary');
    compare.config = { operator: '>=' };
    compare.values = { right: threshold };
    const branch = createNode('if');
    const yes = createNode('return'); yes.values = { ok: true };
    const no = createNode('return'); no.values = { ok: false };
    graph.nodes.push(definition, cost, compare, branch, yes, no);
    graph.edges.push(
      { id: 'e-card', source: entry.id, sourcePort: 'card', target: definition.id, targetPort: 'object', kind: 'data' },
      { id: 'e-def', source: definition.id, sourcePort: 'value', target: cost.id, targetPort: 'object', kind: 'data' },
      { id: 'e-cost', source: cost.id, sourcePort: 'value', target: compare.id, targetPort: 'left', kind: 'data' },
      { id: 'e-test', source: compare.id, sourcePort: 'value', target: branch.id, targetPort: 'condition', kind: 'data' },
      { id: 'e-exec', source: entry.id, sourcePort: 'next', target: branch.id, targetPort: 'in', kind: 'exec' },
      { id: 'e-then', source: branch.id, sourcePort: 'then', target: yes.id, targetPort: 'in', kind: 'exec' },
      { id: 'e-else', source: branch.id, sourcePort: 'else', target: no.id, targetPort: 'in', kind: 'exec' },
    );
  });
}

/** 把一份图文档挂到 `giver` 这张 GIFT 上（规则上的 sourceId 指的就是它）。 */
function attach(document: EffectGraphDocument, state: GameState) {
  state.catalog.cards['giver'] = {
    ...state.catalog.cards['seed-pocket'], id: 'giver', name: '条件作', cardType: 'gift', cost: 0,
    effectGraph: document,
  };
}

/** 把常驻来源塞进 u0 手里、摆好手牌并停在待机（GIFT 的常驻图就是 attach 挂上的那份）。 */
function standbyWithCondition(s: GameState, body: Statement[], hand: { uid: string; definitionId: string }[]) {
  s.catalog.cards['giver'] = { ...s.catalog.cards['giver'], passiveEffect: { target: { kind: 'self' }, body } as NonNullable<CardDefinition['passiveEffect']> };
  s.players[0].hand = [{ uid: 'cond-gift-card', definitionId: 'giver' }, ...hand];
  s.players[0].stars = 30;
  s.pending = undefined;
  s.tasks = [{ type: 'standby' }];
  return advance(s);
}

const offered = (s: GameState) => (s.pending?.options ?? []).map(option => option.value);
const view = (s: GameState, who = 'u0') => getPlayerView(s, who).players.find(player => player.id === who)!;

describe('card condition subgraphs on the two card-use passive nodes', () => {
  it('counts a condition graph as a filled condition, and lets the evaluated flag decide the match', () => {
    // 只接了「卡片条件」的规则不再是空条件：「只能」不会因此变成「一张都不能用」。
    expect(cardUseFilterIsEmpty({ conditionGraphId: 'g-1' })).toBe(false);
    const boost = { cardType: 'boost', cost: 3, level: 1, hyper: false, tags: [] } as unknown as CardDefinition;
    // 条件图答 true＝这一条命中（其余条件没填＝全放开）；答 false＝不命中。
    expect(cardMatchesUseFilter(boost, { conditionGraphId: 'g-1', conditionOk: true })).toBe(true);
    expect(cardMatchesUseFilter(boost, { conditionGraphId: 'g-1', conditionOk: false })).toBe(false);
    // 「只能」＋唯一一条条件不命中：仍然压住这张卡（返回该条、带来源名），不是把它放过去。
    const restriction = cardUseRestriction({ restrictions: [{ mode: 'canOnly', conditionGraphId: 'g-1', conditionOk: false, ...source }], adjustments: [] }, boost);
    expect(restriction?.mode).toBe('canOnly');
    expect(restriction?.sourceName).toBe('条件作');
    // 「不能」＋条件不命中＝没排除。
    expect(cardUseRestriction({ restrictions: [{ mode: 'cannot', conditionGraphId: 'g-1', conditionOk: false, ...source }], adjustments: [] }, boost)).toBeUndefined();
    // 费用修正跳过不满足的那条，满足的照常参与合并。
    expect(effectiveCardCost(5, { restrictions: [], adjustments: [{ mode: 'add', amount: 2, conditionOk: false, ...source }] })).toBe(5);
    expect(effectiveCardCost(5, { restrictions: [], adjustments: [{ mode: 'add', amount: 2, conditionOk: true, ...source }] })).toBe(7);
  });

  it('writes the condition into the details summary, with the graph name when the document is at hand', () => {
    expect(cardUseFilterSummary({ conditionGraphId: 'g-1' }, '贵卡才行')).toContain('卡片条件：贵卡才行');
    expect(cardUseFilterSummary({ cardType: 'boost', conditionGraphId: 'g-1' })).toContain('卡片条件（计算子图）');
    expect(cardUseFilterSummary({ cardType: 'boost' })).not.toContain('卡片条件');
  });

  it('gates candidates, blocked reasons and the view through the same per-card evaluation', () => {
    const s = game();
    const trueDoc = boolDocument(true);
    attach(trueDoc, s);
    const prompted = standbyWithCondition(s,
      [{ op: 'restrictCardUse', mode: 'canOnly', conditionGraphId: trueDoc.graphs[0].id } as Statement],
      [{ uid: 'probe-1', definitionId: 'seed-rest' }, { uid: 'probe-2', definitionId: 'seed-pocket' }]);
    // 条件恒真：「只能」这张卡全部放开，没有一张被压住。
    expect(offered(prompted)).toContain('probe-1');
    expect(offered(prompted)).toContain('probe-2');
    expect(view(prompted).cardBlocked).toEqual({});

    // 同一件作品换一张恒假的图：「只能」命中集为空，一张都不能用，压暗原因写的是来源名。
    const falseGame = game();
    const falseDoc = boolDocument(false);
    attach(falseDoc, falseGame);
    const blockedPrompted = standbyWithCondition(falseGame,
      [{ op: 'restrictCardUse', mode: 'canOnly', conditionGraphId: falseDoc.graphs[0].id } as Statement],
      [{ uid: 'probe-1', definitionId: 'seed-rest' }]);
    expect(offered(blockedPrompted)).not.toContain('probe-1');
    expect(view(blockedPrompted).cardBlocked?.['seed-rest']).toBe('条件作');
    // 被压住那张即便硬发命令也进不了选项（界面不给点，服务端也不放行）。
    expect(() => applyCommand(blockedPrompted, 'u0', { id: 'test', choiceId: blockedPrompted.pending!.id, value: 'probe-1' })).toThrow();
  });

  it('excludes with cannot only when the condition holds, and adjusts costs only for matching cards', () => {
    const s = game();
    const document = costDocument(3);
    attach(document, s);
    // 「不能用满足条件的卡」＋「满足条件的卡 +2 星」：贵的（费用 5）满足、便宜的（费用 0）不满足。
    const prompted = standbyWithCondition(s, [
      { op: 'restrictCardUse', mode: 'cannot', conditionGraphId: document.graphs[0].id },
      { op: 'adjustCardCost', mode: 'add', amount: literal(2), conditionGraphId: document.graphs[0].id },
    ] as Statement[], [{ uid: 'probe-dear', definitionId: 'seed-rest' }, { uid: 'probe-cheap', definitionId: 'seed-pocket' }]);
    // seed-rest 费用 5 ≥ 3 → 满足 → 被「不能」排除；seed-pocket 费用 0 → 不满足 → 照常能打。
    expect(offered(prompted)).toContain('probe-cheap');
    expect(offered(prompted)).not.toContain('probe-dear');
    const me = view(prompted);
    expect(me.cardBlocked?.['seed-rest']).toBe('条件作');
    // 便宜的这张：+2 只落在满足条件的那些卡上——它不满足，费用仍是 0，也不下发修正来源。
    expect(me.cardCosts?.['seed-pocket']).toBeUndefined();
    // 真打出便宜那张：扣的是原费用（0），条件修正没掺进来（seed-pocket 自己送 5 星，故终点 35）。
    const played = applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'probe-cheap' });
    expect(played.players.find(player => player.id === 'u0')!.stars).toBe(35);
  });

  it('feeds the real card instance: the same graph answers differently per card', () => {
    const s = game();
    // 门槛 5：费用 5 的满足、费用 3 的不满足——同一张图对两张卡给出不同答案。
    const dear = { id: 'probe-dear', kind: 'card', name: '贵的', description: '', author: '', revision: 1, cardType: 'boost', cost: 5, level: 1, maxCopies: 2, hyper: false, scripts: [], tags: [] } as CardDefinition;
    const cheap = { id: 'probe-cheap2', kind: 'card', name: '便宜的', description: '', author: '', revision: 1, cardType: 'boost', cost: 3, level: 1, maxCopies: 2, hyper: false, scripts: [], tags: [] } as CardDefinition;
    s.catalog.cards[dear.id] = dear;
    s.catalog.cards[cheap.id] = cheap;
    const document = costDocument(5);
    attach(document, s);
    const prompted = standbyWithCondition(s,
      [{ op: 'adjustCardCost', mode: 'multiply', amount: literal(2), conditionGraphId: document.graphs[0].id } as Statement],
      [{ uid: 'probe-dear', definitionId: dear.id }, { uid: 'probe-cheap', definitionId: cheap.id }]);
    const me = view(prompted);
    // 满足的那张：5 × 2 = 10（涨价）；不满足的那张：倍率不参与 → 原费用 3，也不下发修正来源。
    expect(me.cardCosts?.[dear.id]?.cost).toBe(10);
    expect(me.cardCosts?.[cheap.id]).toBeUndefined();
    // 实扣也同一份：打出便宜那张扣 3 星（seed-pocket 那类送星不算——这两张 scripts 为空，故净 -3）。
    const played = applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'probe-cheap' });
    expect(played.players.find(player => player.id === 'u0')!.stars).toBe(27);
  });

  it('treats a missing graph, a non-boolean answer, a legacy node and a missing instance as not satisfied', () => {
    const boost = { cardType: 'boost', cost: 3, level: 1, hyper: false, tags: [] } as unknown as CardDefinition;
    const cardInstance = { uid: 'probe-1', definitionId: 'seed-rest' };
    const canOnly = (graphId: string): CardPassiveRules => ({ restrictions: [{ mode: 'canOnly', conditionGraphId: graphId, ...source }], adjustments: [] });
    // ① 图没了（整图快照替换把它换掉了）。
    const gone = game();
    attach(boolDocument(true), gone);
    expect(cardRulesFor(gone, canOnly('g-gone'), cardInstance, 'u0').restrictions[0].conditionOk).toBe(false);
    // ② 跑通了、返回的不是布尔（'any' 端口的运行时兜底）。
    const texty = game();
    const textDoc = conditionDocument((graph, entry) => {
      const returns = createNode('return');
      const flag = createNode('literal');
      flag.config = { valueType: 'text' };
      flag.values = { value: '是' };
      graph.nodes.push(returns, flag);
      graph.edges.push(
        { id: 'e-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
        { id: 'e-out', source: flag.id, sourcePort: 'value', target: returns.id, targetPort: 'ok', kind: 'data' },
      );
    }, { id: 'card', label: '这张卡', type: t.object('card') }, { id: 'ok', label: '满足', type: t.any });
    attach(textDoc, texty);
    expect(cardRulesFor(texty, canOnly(textDoc.graphs[0].id), cardInstance, 'u0').restrictions[0].conditionOk).toBe(false);
    // ③ 执行通道里撞上一个旧版节点（只读通道上没有求值器可用）：跑出错也按不满足。
    const legacyDoc = conditionDocument((graph, entry) => {
      const returns = createNode('return');
      const setter = createNode('legacy:set');
      setter.config = { name: 'x' };
      setter.values = { value: 1 };
      graph.nodes.push(returns, setter);
      graph.edges.push(
        { id: 'e-exec', source: entry.id, sourcePort: 'next', target: setter.id, targetPort: 'in', kind: 'exec' },
        { id: 'e-after', source: setter.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
      );
    });
    attach(legacyDoc, texty);
    expect(cardRulesFor(texty, canOnly(legacyDoc.graphs[0].id), cardInstance, 'u0').restrictions[0].conditionOk).toBe(false);
    // ④ 没有实例可评估（条件无从回答）也按不满足。
    expect(cardRulesFor(texty, canOnly(textDoc.graphs[0].id), undefined, 'u0').restrictions[0].conditionOk).toBe(false);
    // 没接条件图的原样保留（不写 conditionOk）。
    const plain = cardRulesFor(texty, { restrictions: [{ mode: 'canOnly', cardType: 'boost', ...source }], adjustments: [] }, cardInstance, 'u0');
    expect(plain.restrictions[0].conditionOk).toBeUndefined();
    expect(cardUseRestriction(plain, boost)).toBeUndefined();
  });

  it('names a badly shaped condition subgraph at compile time', () => {
    const errors = (condition: EffectGraph | undefined, nodeType = 'action:restrictCardUse') => {
      const document: EffectGraphDocument = { version: 2, graphs: [], variables: [], records: [] };
      if (condition) document.graphs.push(condition);
      const graph = createGraph('passive', '常驻生效');
      const node = createNode(nodeType, { x: 200, y: 100 });
      node.config = { ...(nodeType === 'action:restrictCardUse' ? { mode: 'canOnly' } : { mode: 'add' }), conditionGraphId: condition?.id ?? 'g-nope' };
      graph.nodes.push(node);
      graph.edges.push({ id: 'e-exec', source: graph.nodes[0].id, sourcePort: 'next', target: node.id, targetPort: 'in', kind: 'exec' });
      // 「对象」那格接常驻图自带的「自己」（与 FB-058 那条用例同一接法），不然编译期报「缺少输入」。
      graph.edges.push({ id: 'e-self', source: graph.nodes[0].id, sourcePort: 'self', target: node.id, targetPort: 'target', kind: 'data' });
      document.graphs.push(graph);
      const definition = { id: 'cond-src', kind: 'card', name: '条件作', description: '', author: '', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 2, hyper: false, scripts: [], tags: [], effectGraph: document } as Definition;
      return compileEffectGraph(document, definition).diagnostics.filter(d => d.severity === 'error').map(d => d.message).join('；');
    };
    // 形状对：1 进（卡片实例）1 出（布尔）→ 一声不吭。
    expect(errors(boolDocument(true).graphs[0])).toBe('');
    // 指向一张不存在的图。
    expect(errors(undefined)).toContain('找不到了');
    // 那张图不是计算子图。
    const procedure = boolDocument(true).graphs[0];
    procedure.kind = 'procedure';
    expect(errors(procedure)).toContain('计算子图');
    // 端口数不对（两个输入）。
    const wide = boolDocument(true).graphs[0];
    wide.inputs.push({ id: 'extra', label: '多的', type: t.finite });
    expect(errors(wide)).toContain('1 个输入端口');
    // 输入接不住卡片实例（写成文本）。
    const textInput = conditionDocument((graph, entry) => {
      const returns = createNode('return');
      const flag = createNode('literal');
      flag.config = { valueType: 'boolean' };
      flag.values = { value: true };
      graph.nodes.push(returns, flag);
      graph.edges.push(
        { id: 'e-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
        { id: 'e-out', source: flag.id, sourcePort: 'value', target: returns.id, targetPort: 'ok', kind: 'data' },
      );
    }, { id: 'card', label: '这张卡', type: t.text });
    expect(errors(textInput.graphs[0])).toContain('接不住卡片实例');
    // 输出不是布尔。
    const textOutput = conditionDocument((graph, entry) => {
      const returns = createNode('return');
      const flag = createNode('literal');
      flag.config = { valueType: 'finite' };
      flag.values = { value: 1 };
      graph.nodes.push(returns, flag);
      graph.edges.push(
        { id: 'e-exec', source: entry.id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
        { id: 'e-out', source: flag.id, sourcePort: 'value', target: returns.id, targetPort: 'ok', kind: 'data' },
      );
    }, { id: 'card', label: '这张卡', type: t.object('card') }, { id: 'ok', label: '满足', type: t.finite });
    expect(errors(textOutput.graphs[0])).toContain('必须是布尔');
    // 「使用费用修正」那颗同一条校验。
    expect(errors(undefined, 'action:adjustCardCost')).toContain('找不到了');
  });
});