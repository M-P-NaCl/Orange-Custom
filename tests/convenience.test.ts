import { describe, expect, it, vi } from 'vitest';
import { runConvenience, type ConvenienceHost } from '../src/engine/graphConvenience';
import { convenienceNodes } from '../src/shared/graph/convenience';
import { nodeDefinition, nodeDefinitions } from '../src/shared/graph/registry';
import { createGraph, createNode, t, type EffectGraphDocument } from '../src/shared/graph/types';
import { createGame } from '../src/engine/game';
import { context } from '../src/engine/helpers';
import { ref } from '../src/engine/graphObjects';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { BLANK_HYPER_ID } from '../src/shared/blankHyper';
import type { Value } from '../src/shared/types';

function setup() {
  const catalog = toCatalog(samplePack());
  const state = createGame(catalog, 'seed-orbit', ['a', 'b', 'c'].map(id => ({ id, name: id, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false })), 42);
  state.players = state.players.filter(p => ['a', 'b', 'c'].includes(p.id));
  state.players.forEach((p, i) => { p.stars = i === 0 ? 4 : 8; p.position = state.players[0].position; });
  state.players[0].hand = [{ uid: 'c1', definitionId: 'seed-pocket' }, { uid: 'c2', definitionId: 'seed-pocket' }];
  state.catalog.reserves = { r: { id: 'r', name: 'R', kind: 'reserve', revision: 1, description: '', author: '', scripts: [], unit: 'turn', stacking: 'cross' } };
  state.reserves = [{ id: 'r1', owner: 'a', definitionId: 'r', layers: 2, remaining: 3 }, { id: 'r2', owner: 'a', definitionId: 'r', layers: 3, remaining: 'permanent' }];
  const variables: Record<string, Value> = { n: 2, flag: false };
  const host: ConvenienceHost = { state, context: context(state, 'a'), passive: false, tick: vi.fn(), random: vi.fn((min: number) => min), roll: vi.fn(() => 3), choose: vi.fn(values => values[1]), predicate: vi.fn((_, value) => typeof value === 'number' && value > 1), readVariable: id => variables[id], writeVariable: (id, v) => { variables[id] = v; } };
  const run = (id: string, input: Record<string, Value> = {}, config: Record<string, unknown> = {}) => {
    const spec = convenienceNodes.find(n => n.type === `kit:${id}`)!;
    const node = createNode(spec.type); node.config = { ...spec.config, ...config };
    return runConvenience(node, { ...Object.fromEntries(spec.inputs.filter(p => p.default !== undefined).map(p => [p.id, p.default!])), ...input }, host);
  };
  return { state, host, run, variables };
}
const a = ref('player', 'a'), b = ref('player', 'b'), c = ref('player', 'c'), reserve = { target: a, definition: ref('reserveDefinition', 'r') };

describe('convenience nodes', () => {
  it('registers all 46 nodes with folders and actionable documentation', () => {
    expect(convenienceNodes).toHaveLength(46);
    for (const n of convenienceNodes) { expect(n.help?.example).toBeTruthy(); expect(n.help?.notes.length).toBeGreaterThan(0); }
    for (const n of nodeDefinitions) { expect(n.category.split('/').every(part => part.trim().length > 0)).toBe(true); expect(n.description.length).toBeGreaterThan(n.label.length); }
  });
  it('queries reserve instances, totals, permanent time and capped bonuses', () => {
    const { run, state } = setup();
    expect(run('reserveLayers', reserve).outputs.value).toBe(5);
    expect(run('hasReserve', { ...reserve, minimum: 6 }).outputs.value).toBe(false);
    expect(run('reserveInstances', reserve).outputs.value).toEqual([ref('reserve', 'r1'), ref('reserve', 'r2')]);
    expect(run('reserveTime', reserve).outputs).toEqual({ min: 3, max: { infinity: 1 }, permanent: true });
    expect(run('reserveBonus', { ...reserve, perLayer: 2, cap: 6 }).outputs.value).toBe(6);
    state.reserves = [];
    expect(run('reserveTime', reserve).outputs).toEqual({ min: null, max: null, permanent: false });
    expect(run('hasReserve', { ...reserve, minimum: 0 }).outputs.value).toBe(false);
  });
  it('queries actual hand instances and typed unit relationships', () => {
    const { run, state } = setup();
    expect(run('filterHand', { player: a }).outputs.value).toEqual([ref('card', 'c1'), ref('card', 'c2')]);
    expect(run('countHand', { player: a }).outputs.value).toBe(2);
    expect(run('hasCard', { player: a, definition: ref('cardDefinition', 'seed-pocket'), minimum: 2 }).outputs.value).toBe(true);
    expect(run('unitKind', { target: a }).outputs).toMatchObject({ isPlayer: true, isWild: false, player: a, boss: null });
    expect(run('otherPlayers', { player: a }).outputs.value).toEqual([b, c]);
    expect(run('samePanel', { origin: a }).outputs.value).toEqual([b, c]);
    expect(run('opponent', { target: a }).outputs.value).toBe(null);
    state.players[0].hp = 2;
    expect(run('health', { target: a }).outputs).toMatchObject({ hp: 2, missing: state.catalog.characters['seed-wanderer'].hp - 2, full: false });
    expect(run('compareUnits', { left: a, right: b }).outputs).toEqual({ difference: -4, greater: false, equal: false, less: true });
  });
  it('offers field among the hand card-type filter options (FB-143)', () => {
    const spec = convenienceNodes.find(n => n.type === 'kit:filterHand')!;
    expect(spec.configOptions?.cardType.map(([id]) => id)).toContain('field');
    expect(spec.configOptions?.cardType.find(([id]) => id === 'field')?.[1]).toBe('场地');
  });
  it('reads the deck top without touching the draw pile (FB-018)', () => {
    const { run, state } = setup();
    const top = state.deck.slice(0, 2).map(c => ref('card', c.uid));
    expect(run('deckTop', { count: 2 }).outputs.value).toEqual(top);
    expect(run('deckTop', { count: 999 }).outputs.value).toHaveLength(Math.min(64, state.deck.length));
    expect(state.deck.length).toBeGreaterThan(0);
  });
  it('reads the discard pile top newest-first without touching it (DEV-67)', () => {
    const { run, state } = setup();
    const pile = [{ uid: 'd1', definitionId: 'seed-pocket' }, { uid: 'd2', definitionId: 'seed-brave' }, { uid: 'd3', definitionId: 'seed-rest' }];
    state.discard = structuredClone(pile);
    // 「顶」＝最后进堆的那张（discardCard 是 push），所以返回顺序从新到旧。
    expect(run('discardTop', { count: 1 }).outputs.value).toEqual([ref('card', 'd3')]);
    expect(run('discardTop', { count: 2 }).outputs.value).toEqual([ref('card', 'd3'), ref('card', 'd2')]);
    expect(run('discardTop', { count: 999 }).outputs.value).toEqual([ref('card', 'd3'), ref('card', 'd2'), ref('card', 'd1')]);
    expect(run('discardTop', { count: 0 }).outputs.value).toEqual([]);
    expect(run('discardTop', { count: -3 }).outputs.value).toEqual([]);
    // 只读：堆内容与顺序、卡组、手牌一字不动（与 deckTop 同一条口径，也不触发弃牌事件）。
    expect(state.discard).toEqual(pile);
    // 封顶 64，堆不足时给现有张数。
    state.discard = Array.from({ length: 100 }, (_, index) => ({ uid: `x${index}`, definitionId: 'seed-pocket' }));
    const list = run('discardTop', { count: 999 }).outputs.value as Value[];
    expect(list).toHaveLength(64);
    expect(list[0]).toEqual(ref('card', 'x99'));
    expect(list.at(-1)).toEqual(ref('card', 'x36'));
    // 拿到的引用能按「所在区域」筛回弃牌堆，也能按定义读属性（空白 Hyper 在堆里同理读得到）。
    state.discard = [{ uid: 'blank-1', definitionId: BLANK_HYPER_ID, blank: true }, { uid: 'd9', definitionId: 'seed-pocket' }];
    expect(run('filterProperty', { list: run('discardTop', { count: 5 }).outputs.value, compare: 'discard' }, { object: 'card', property: 'location', operator: '==' }).outputs.value).toEqual([ref('card', 'd9'), ref('card', 'blank-1')]);
    expect(run('filterProperty', { list: run('discardTop', { count: 5 }).outputs.value, compare: true }, { object: 'card', property: 'blank', operator: '==' }).outputs.value).toEqual([ref('card', 'blank-1')]);
    // 两颗查询节点的目录口径：同一个文件夹、同样只读（所以常驻图与在手记录图都允许），标题成对。
    const spec = (id: string) => convenienceNodes.find(n => n.type === `kit:${id}`)!;
    expect({ label: spec('discardTop').label, category: spec('discardTop').category, mode: spec('discardTop').mode, passive: spec('discardTop').passive }).toEqual({
      label: '获取弃牌堆顶 X 张', category: '卡片/卡组与弃牌堆查询', mode: 'pure', passive: true,
    });
    expect(spec('deckTop').label).toBe('获取卡组顶 X 张');
    expect(spec('deckTop').category).toBe(spec('discardTop').category);
  });
  it('filters the deck top by the blank Hyper card and its derived definition (FB-052)', () => {
    const { run, state } = setup();
    const list = run('deckTop', { count: 999 }).outputs.value as Value[];
    const blanks = state.deck.filter(card => card.definitionId === BLANK_HYPER_ID).map(card => ref('card', card.uid));
    expect(blanks.length).toBeGreaterThan(0);
    // 「是空白 Hyper」这条属性筛得出来（原来靠实例标记，现在仍成立）。
    expect(run('filterProperty', { list, compare: true }, { object: 'card', property: 'blank', operator: '==' }).outputs.value).toEqual(blanks);
    // 「定义」这条属性原来是个悬空引用（筛不到、还会报「对象不存在」），现在是一张按视角合成的定义。
    expect(run('filterProperty', { list, compare: ref('cardDefinition', BLANK_HYPER_ID) }, { object: 'card', property: 'definition', operator: '==' }).outputs.value).toEqual(blanks);
    // 那张内置定义跟着本席位角色的 Hyper 卡走：费用、标签这类属性都读得到（原来整条线是悬空的）。
    const hyper = state.catalog.characters['seed-wanderer']!.hyperId!;
    expect(run('filterProperty', { list: [ref('cardDefinition', BLANK_HYPER_ID)], compare: state.catalog.cards[hyper]!.cost }, { object: 'cardDefinition', property: 'cost', operator: '==' }).outputs.value).toEqual([ref('cardDefinition', BLANK_HYPER_ID)]);
    expect(run('filterProperty', { list: [ref('cardDefinition', BLANK_HYPER_ID)], compare: true }, { object: 'cardDefinition', property: 'hyper', operator: '==' }).outputs.value).toEqual([ref('cardDefinition', BLANK_HYPER_ID)]);
  });
  it('filters lists by tag membership with contains and notContains (FB-019)', () => {    const { run, state } = setup();
    state.catalog.cards['seed-pocket']!.tags = ['近战', '星纹'];
    const other = Object.keys(state.catalog.cards).find(id => id !== 'seed-pocket')!;
    const list = [ref('cardDefinition', 'seed-pocket'), ref('cardDefinition', other)];
    expect(run('filterProperty', { list, compare: '星纹' }, { object: 'cardDefinition', property: 'tags', operator: 'contains' }).outputs.value).toEqual([ref('cardDefinition', 'seed-pocket')]);
    expect(run('filterProperty', { list, compare: '星纹' }, { object: 'cardDefinition', property: 'tags', operator: 'notContains' }).outputs.value).toEqual([ref('cardDefinition', other)]);
    // 无标签旧作品读到空值，「不包含」照常成立（FB-019 兼容口径）。
    expect(run('filterProperty', { list, compare: '任意' }, { object: 'cardDefinition', property: 'tags', operator: 'notContains' }).outputs.value).toEqual(list);
  });
  it('filters, stably sorts, aggregates, excludes and deduplicates objects', () => {
    const { run } = setup(), list = [c, a, b];
    expect(run('filterProperty', { list, compare: 8 }).outputs.value).toEqual([c, b]);
    expect(run('sortProperty', { list }).outputs.value).toEqual([a, c, b]);
    expect(run('extremeProperty', { list }).outputs).toEqual({ extreme: 8, items: [c, b] });
    expect(run('aggregateProperty', { list }).outputs).toEqual({ sum: 20, min: 4, max: 8 });
    expect(run('aggregateProperty', { list: [] }).outputs).toEqual({ sum: 0, min: null, max: null });
    expect(run('uniqueProperty', { list: [ref('card', 'c1'), ref('card', 'c2')] }).outputs.value).toEqual([ref('card', 'c1')]);
    expect(run('exclude', { list, excluded: ref('unit', 'a') }).outputs.value).toEqual([c, b]);
    expect(run('slice', { list, count: 2 }, { end: true }).outputs.value).toEqual([a, b]);
    expect(run('slice', { list, count: 0 }, { end: true }).outputs.value).toEqual([]);
    // DEV-209：「插入列表」——指定位置插入、不接「索引」＝加入尾部、越界夹取到首尾。
    expect(run('insert', { list, item: a, index: 1 }).outputs.value).toEqual([c, a, a, b]);
    expect(run('insert', { list, item: a }).outputs.value).toEqual([c, a, b, a]);
    expect(run('insert', { list: [], item: a, index: 4 }).outputs.value).toEqual([a]);
    expect(run('insert', { list, item: a, index: -2 }).outputs.value).toEqual([a, c, a, b]);
    expect(run('quantify', { list: [0, 2] }).outputs).toEqual({ any: true, all: false });
    expect(run('quantify', { list: [] }).outputs).toEqual({ any: false, all: true });
    expect(run('partition', { list: [0, 2, 1, 3] }).outputs).toEqual({ matching: [2, 3], remaining: [0, 1] });
  });
  it('counts RNG and choice calls and handles empty or zero-weight lists', () => {
    const { run, host } = setup();
    expect(run('randomItem', { list: [] }).outputs.value).toBe(null); expect(host.random).not.toHaveBeenCalled();
    expect(run('randomItem', { list: [a, b] }).outputs.value).toEqual(a);
    expect(run('weightedChoice', { list: [a, b], weights: [0, 3] }).outputs.value).toEqual(b);
    expect(() => run('weightedChoice', { list: [a, b], weights: [0, 0] })).toThrow('总权重');
    expect(run('chance', { percent: 0 }).branch).toBe('else'); expect(run('chance', { percent: 100 }).branch).toBe('then');
    expect(host.random).toHaveBeenCalledTimes(4);
    expect(run('rollMany', { target: a, count: 3 }).outputs).toEqual({ sum: 9, rolls: [3, 3, 3] }); expect(host.roll).toHaveBeenCalledTimes(3);
    expect(run('chooseOrOnly', { list: [] }).branch).toBe('else');
    expect(run('chooseOrOnly', { list: [a] }).outputs.value).toEqual(a); expect(host.choose).not.toHaveBeenCalled();
    expect(run('chooseOrOnly', { list: [a, b] }).outputs.value).toEqual(b); expect(host.choose).toHaveBeenCalledTimes(1);
  });
  it('writes variables and executes conditional branches with defined boundaries', () => {
    const { run, variables } = setup();
    expect(run('increment', { amount: 2 }, { variableId: 'n' }).outputs).toEqual({ before: 2, value: 4 });
    expect(run('counter', {}, { variableId: 'n' })).toEqual({ branch: 'then', outputs: { total: 5, value: 2, reached: true } }); expect(variables.n).toBe(2);
    expect(run('firstTime', {}, { variableId: 'flag' }).branch).toBe('then'); expect(run('firstTime', {}, { variableId: 'flag' }).branch).toBe('else');
    expect(run('nonempty', { list: [] }).branch).toBe('else');
    expect(run('whenPresent', { value: ref('card', 'gone') }).branch).toBe('else'); expect(run('whenPresent', { value: 0 }).branch).toBe('then');
    expect(run('rangeSwitch', { value: 3 }).branch).toBe('case0'); expect(run('rangeSwitch', { value: 0 }).branch).toBe('otherwise');
    expect(run('enumSwitch', { value: 'battle' }).branch).toBe('case1');
  });
  it('defines division, rounding, clamping and infinity edge cases', () => {
    const { run } = setup();
    expect(run('clamp', { value: -1 }).outputs.value).toBe(0);
    expect(run('safeDivide', { numerator: 5, denominator: 0, fallback: 7 }).outputs.value).toBe(7);
    expect(run('safeDivide', { numerator: -5, denominator: 2 }).outputs.value).toBe(-2);
    expect(run('inRange', { value: 0 }, { includeMin: false }).outputs.value).toBe(false);
    expect(run('scale', { base: 3 }).outputs.value).toBe(1);
    expect(run('shortfall', { current: 5, target: 3 }).outputs.value).toBe(0);
    expect(run('toFinite', { value: { infinity: 1 } }).outputs.value).toBe(1000000);
    expect(run('toFinite', { value: { infinity: 1 }, posInf: 9 }).outputs.value).toBe(9);
    expect(run('toFinite', { value: { infinity: -1 }, negInf: -9 }).outputs.value).toBe(-9);
    expect(run('toFinite', { value: 4 }).outputs.value).toBe(4);
    expect(() => run('toFinite', { value: { infinity: 1 }, posInf: { infinity: 1 } })).toThrow('有限数值');
    expect(() => run('scale', { base: { infinity: 1 }, percent: 0 })).toThrow('没有定义');
    expect(() => run('rollMany', { target: a, count: 257 })).toThrow('整数');
  });
  it('rejects invalid node configurations and restricts persisted writes in read-only graphs', () => {
    const graph = createGraph('event', '测试', 'onPlay'), document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [{ id: 'n', name: '计数', type: t.number, scope: 'memory', default: 0 }] };
    const node = createNode('kit:increment'); node.config.variableId = 'n';
    expect(nodeDefinition(node, graph, document).passive).toBe(false);
    node.type = 'kit:firstTime'; expect(() => nodeDefinition(node, graph, document)).toThrow('变量类型');
    node.type = 'kit:rangeSwitch'; node.config = { ranges: [{ min: 5, max: 1 }] }; expect(() => nodeDefinition(node, graph, document)).toThrow('分支');
    node.type = 'kit:quantify'; node.config = {}; expect(() => nodeDefinition(node, graph, document)).toThrow('计算子图');
  });
});
