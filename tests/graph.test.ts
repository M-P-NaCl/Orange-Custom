import legacySeeds from './fixtures/legacy-seeds.json';
import type { ContentPack } from '../src/shared/types';
import { describe, expect, it } from 'vitest';
import { assignable, createGraph, createNode, t, type EffectGraphDocument, type EffectGraph, type GraphNode } from '../src/shared/graph/types';
import { nodeDefinition, nodeDefinitions, objectProperties, outputType, propertyInputType } from '../src/shared/graph/registry';
import { nodeConfigFields } from '../src/shared/graph/configuration';
import { HOOK_LABELS, STAT_LABELS } from '../src/shared/labels';
import { compileEffectGraph, requireCompiledGraph, validValue } from '../src/shared/graph/compiler';
import { migrateLegacyEffects } from '../src/shared/graph/migration';
import { cloneGraphDocument, extractSubgraph, pruneStaleConnections, reconcilePropertyConnections, connectGraphPorts } from '../src/shared/graph/editing';
import { decodeGraphFile, encodeGraphFile } from '../src/shared/graph/graphFiles';
import { synchronizeCardLibrary } from '../src/shared/graph/library';
import { nodePresentation } from '../src/workshop/nodePresentation';
import { advance, applyCommand, createGame } from '../src/engine/game';
import { context, stat } from '../src/engine/helpers';
// DEV-295：极速打底那条用例要把本局节奏拨到 turbo——缺省设置那一份与引擎同源（matchSettings 是口径来源）。
import { DEFAULT_MATCH_SETTINGS } from '../src/shared/matchSettings';
// DEV-73：新用例要读 EffectNumber 口径的星星与生命。
import { asNumber } from '../src/shared/effectValues';
import { executeEffect } from '../src/engine/effects';
import { defaultDeck, samplePack, toCatalog, literal, self } from '../src/shared/sample';
// FB-066：「限时属性调整」改的是游戏状态，不该进常驻图——判定就在 effectRoots 的常驻白名单那一条。
// DEV-75：同一份 effectRoots 里的 acceptsEffectHook（谁能订阅哪条入口）与 isRecordOnlyEvent（哪条入口按只读记录跑）。
import { acceptsEffectHook, acceptsPassiveNode, isRecordOnlyEvent } from '../src/shared/effectRoots';
import { decodePack, encodePack, mergePack, upgradePackGraphs, validatePack, validateReferences } from '../src/shared/content';
import { createSubgraphWork, detachSharedSubgraph, replaceLocalSubgraph } from '../src/shared/graph/subgraphEditing';
import { sharedSubgraphDependencies, subgraphReference, withSharedSubgraphs } from '../src/shared/graph/sharedSubgraphs';
import { insertSubgraphTemplate, makeSubgraphTemplate, templateDisplayName } from '../src/shared/graph/subgraphTemplates';
import { chooseFileTemplates, chooseGraphTemplates } from '../src/workshop/graphFiles';
import { upgradeLegacyStats } from '../src/shared/legacyStats';
import { lookupObject, objectProperty, ref } from '../src/engine/graphObjects';
import { BLANK_HYPER_ID } from '../src/shared/blankHyper';
import { CONTENT_VERSION, CHOICE_SKIP_VALUE, type CardDefinition, type CharacterDefinition, type Definition, type Hook, type ReserveDefinition, type Statement, type Value } from '../src/shared/types';

function setup(seatCount = 1) {
  const catalog = toCatalog(samplePack());
  // 真人 2026-12-15：「操作者」用例要两个席位（效果拥有者与操作者不是同一个人）；缺省照旧一席。
  const seats = [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false },
    ...Array.from({ length: Math.max(0, seatCount - 1) }, (_, i) => ({ id: `u${i + 1}`, name: `玩家${i + 1}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }))];
  const state = createGame(catalog, 'seed-orbit', seats, 42);
  const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-graph', name: '节点测试', scripts: [] };
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
  const node = (type: string, config: Record<string, unknown> = {}, values: Record<string, Value> = {}) => { const n = createNode(type); n.config = { ...nodeDefinitions.find(n => n.type === type)?.config, ...config }; n.values = values; graph.nodes.push(n); return n; };
  let edgeCount = 0;
  const edge = (from: GraphNode, fromPort: string, to: GraphNode, toPort: string, kind: 'data' | 'exec' = 'data', targetGraph = graph) => targetGraph.edges.push({ id: `e-${edgeCount++}`, source: from.id, sourcePort: fromPort, target: to.id, targetPort: toPort, kind });
  const run = (answers: string[] = []) => {
    const compiled = requireCompiledGraph(document, definition);
    state.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect };
    return executeEffect(state, { sourceId: definition.id, hook: 'onPlay', context: context(state, 'u0') }, answers, true);
  };
  return { state, definition, graph, document, node, edge, run };
}

describe('extra turn node', () => {
  it('registers turns for the selected player and exposes the game flag', () => {
    const s = setup();
    const spec = nodeDefinitions.find(node => node.type === 'action:extraTurn');
    expect(spec?.inputs.map(port => port.id)).toEqual(['in', 'target', 'count']);
    expect(spec?.category).toBe('游戏操作/回合');
    expect(objectProperties.game.some(property => property.id === 'extraTurn' && property.type.kind === 'boolean')).toBe(true);
    const node = s.node('action:extraTurn', {}, { target: ref('player', 'u0'), count: 2 });
    s.edge(s.graph.nodes[0], 'next', node, 'in', 'exec');
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(result.state.extraTurns).toEqual({ u0: 2 });
  });
});
// FB-143（真人 2026-12-16）：对局的「场地卡」属性与「清除场地」节点——属性返回当前生效的场地实例；
// 节点把场地整个废弃（与替换同一口径：不触发「丢弃此卡时」；没有场地也不报错）。
describe('field card on the game object', () => {
  it('exposes the unfolded field card and clears it with action:clearField (FB-143)', () => {
    const s = setup();
    const gameRef = ref('game', s.state.id);
    const gameCtx = context(s.state, 'u0');
    expect(objectProperties.game.some(property => property.id === 'fieldCard' && property.type.kind === 'optional')).toBe(true);
    // 没有场地：属性读空值；「清除场地」什么都不做，也不报错。
    expect(objectProperty(s.state, gameRef, 'fieldCard', gameCtx, false)).toBeNull();
    const clear = s.node('action:clearField');
    s.edge(s.graph.nodes[0], 'next', clear, 'in', 'exec');
    const empty = s.run();
    expect(empty.trace.error).toBeUndefined();
    expect(empty.state.field).toBeUndefined();
    // 展开一张场地卡：属性读到那张实例；清除后场地槽清空、旧卡进弃牌堆、写清除日志。
    const fieldDef: CardDefinition = { ...s.state.catalog.cards['seed-pocket'], id: 'test-field-clear', name: '待清除场地', cardType: 'field', scripts: [
      { event: 'onDiscard', body: [{ op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 5 } }] },
    ] } as CardDefinition;
    s.state.catalog.cards[fieldDef.id] = fieldDef;
    s.state.field = { card: { uid: 'field-clear', definitionId: fieldDef.id }, owner: 'u0' };
    expect(objectProperty(s.state, gameRef, 'fieldCard', gameCtx, false)).toEqual({ $ref: 'card', id: 'field-clear' });
    const stars = asNumber(s.state.players[0].stars);
    // DEV-214 追记：先摆上当前音乐——清除后应直接中止（s.music 清空，与回退链末端同一写法）。
    s.state.music = { source: 'youtube', url: 'https://youtu.be/M7lc1UVf-VE' };
    const cleared = s.run();
    expect(cleared.trace.error).toBeUndefined();
    expect(cleared.state.field).toBeUndefined();
    expect(cleared.state.discard.some(card => card.uid === 'field-clear')).toBe(true);
    expect(cleared.state.events.some(event => event.text.includes('清除了场地'))).toBe(true);
    // 与替换同一口径：「丢弃此卡时」不触发。
    expect(asNumber(cleared.state.players[0].stars)).toBe(stars);
    // DEV-214 追记：音乐直接中止；日志来源取「清除场地这个效果」（本作品），不是场地本身。
    expect(cleared.state.music).toBeNull();
    expect(cleared.state.events.find(event => event.text.includes('清除了场地'))?.sourceId).toBe(s.definition.id);
  });
});

// DEV-295（真人 2026-12-31）：「目标检测/升级」——让指定玩家进行一次 Norma 检测，与停在家园格那次一样
//（读的就是家园分支同一份 tempoNormaGoals／tempoNextLevel／tempoBossLevel／isTurboTempo）；
// 「无视目标」跳过对照、始终视为达成——星星与胜利数两样都照样不动。
describe('goal check node (DEV-295)', () => {
  const check = (s: ReturnType<typeof setup>, config: Record<string, unknown> = {}, target = 'u0') => {
    const node = s.node('action:normaCheck', config, { target: ref('player', target) });
    s.edge(s.graph.nodes[0], 'next', node, 'in', 'exec');
    return node;
  };

  it('registers as a game action with the required 目标玩家 port and the 无视目标 config', () => {
    const s = setup();
    const spec = nodeDefinitions.find(node => node.type === 'action:normaCheck')!;
    expect(spec.inputs.map(port => port.id)).toEqual(['in', 'target']);
    expect(spec.outputs.map(port => port.id)).toEqual(['next']);
    expect({ mode: spec.mode, passive: spec.passive, label: spec.label, category: spec.category })
      .toEqual({ mode: 'action', passive: false, label: '目标检测/升级', category: '游戏操作/生命与属性' });
    expect(spec.config).toMatchObject({ ignoreGoal: false });
    expect(spec.description.length).toBeGreaterThan(spec.label.length);
    // 属性页上「无视目标」那颗勾选框的字段名走词条；AI 说明书那份目录也读得到同一份配置。
    const fields = nodeConfigFields({ id: 'n', type: 'action:normaCheck', config: { ignoreGoal: false }, values: {}, position: { x: 0, y: 0 } }, s.graph, s.document);
    expect(fields.labels.ignoreGoal).toBe('无视目标');
    // 普通卡片的标准事件图是「在手只读记录」——这颗改变状态，编译期当场点名（与「结束回合」同一条）。
    const record = setup();
    record.graph.hook = 'onLand';
    check(record);
    expect(compileEffectGraph(record.document, record.definition).diagnostics.filter(item => item.severity === 'error').map(item => item.message))
      .toContain('在手记录图只能记录或标记，不能改变游戏状态');
  });

  it('levels the checked player up exactly like the home check, without spending stars or wins', () => {
    const s = setup();
    check(s);
    const u0 = s.state.players[0];
    u0.level = 1; u0.norma = 'stars'; u0.stars = 30; // 1 级星星目标＝10。
    // 角色订阅「有玩家达成 Norma 并升级后」——钩子真响了就留一条日志（与家园那次同一份事件参数）。
    s.state.catalog.characters['seed-wanderer'].scripts = [{ event: 'onNorma', body: [{ op: 'log', text: 'onNorma 响了一次' }] }];
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    // 效果跑在一份克隆上——结算结果读 result.state 那一份（原状态上的 u0 只是摆局面用的）。
    const up = result.state.players[0];
    expect(up.level).toBe(2);
    expect(asNumber(up.stars)).toBe(30); // 升级不花费星星与胜利数。
    expect(up.wins).toBe(0);
    expect(result.state.events.some(event => event.text.includes('完成 Norma'))).toBe(true);
    expect(result.state.events.some(event => event.text === 'onNorma 响了一次')).toBe(true);
    // Norma 再选与家园同一条：登记成主循环的任务，结算得出来时才弹选择。
    expect(result.state.tasks).toEqual([{ type: 'chooseNorma', player: 'u0' }]);
    const settled = advance(result.state);
    expect(settled.pending?.kind).toBe('norma');
  });

  it('logs a miss and leaves everything untouched when the goal is not met', () => {
    const s = setup();
    check(s);
    const u0 = s.state.players[0];
    u0.level = 2; u0.norma = 'stars'; u0.stars = 10; // 2 级星星目标＝30，不够。
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].level).toBe(2);
    expect(asNumber(result.state.players[0].stars)).toBe(10);
    expect(result.state.events.some(event => event.text.includes('未达到 Norma'))).toBe(true);
    expect(result.state.tasks).toEqual([]);
  });

  it('always upgrades when 无视目标 is on, still without touching stars or wins', () => {
    const s = setup(2);
    check(s, { ignoreGoal: true });
    const u0 = s.state.players[0];
    u0.level = 1; u0.norma = 'stars'; u0.stars = 0; // 一颗星都不够——照旧视为达成。
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].level).toBe(2);
    expect(asNumber(result.state.players[0].stars)).toBe(0);
    expect(result.state.tasks).toEqual([{ type: 'chooseNorma', player: 'u0' }]);
  });

  it('wins at level 5 like the home check', () => {
    const s = setup();
    check(s);
    const u0 = s.state.players[0];
    u0.level = 5; u0.norma = 'stars'; u0.stars = 200; // 5 级星星目标＝200。
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(result.state.winner).toBe('u0');
    expect(result.state.ended).toBe(true);
    expect(result.state.events.some(event => event.text.includes('获胜'))).toBe(true);
    expect(result.state.tasks).toEqual([]); // 获胜那条不再排 Norma 再选（与家园同）。
  });

  it('applies boss scheduling and the turbo floor when a node lifts someone to level 5', () => {
    // 四席全用真人（不足四席会补 CPU，CPU 也会被打底抬起、把名单搅长）。
    const s = setup(4);
    check(s);
    s.state.settings = { ...DEFAULT_MATCH_SETTINGS, ...s.state.settings, tempo: 'turbo' };
    const [u0, u1, u2, u3] = s.state.players;
    u0.level = 3; u0.norma = 'stars'; u0.stars = 30; // 极速 3 级目标＝30 颗星星，达成上 5 级。
    u1.level = 1; u2.level = 2; u3.level = 4; // 4 级不在打底名单里——照旧不动。
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    const [a0, a1, a2, a3] = result.state.players;
    expect(a0.level).toBe(5);
    expect(a1.level).toBe(3); expect(a2.level).toBe(3); expect(a3.level).toBe(4); // 打底：不到 3 级的一起升到 3 级。
    expect(result.state.bossScheduled).toBe(true); // 极速的 Boss 在「有玩家达到 5 级」时排进下一章。
    expect(result.state.events.some(event => event.text.includes('跟随升至等级 3'))).toBe(true);
    // 与家园同序：达成者本人的 Norma 再选排在最前，被抬的两位按席位顺序各排一次（4 级那位不在名单里）。
    expect(result.state.tasks).toEqual([
      { type: 'chooseNorma', player: 'u0' },
      { type: 'chooseNorma', player: 'u1' },
      { type: 'chooseNorma', player: 'u2' },
    ]);
  });
});

describe('shared subgraphs', () => {
  it.each(['onReserveGain', 'onAcquire', 'onPlay'] as const)('round-trips the %s event template without owner metadata or reserve variables', hook => {
    const graph = createGraph('event', '专属事件模板', hook);
    const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    const [template] = chooseGraphTemplates(document, [graph.id], { id: 'inline-reserve', name: '主作品：内置储备' });
    const file = decodeGraphFile(encodeGraphFile({ kind: 'subgraph', template }), 'round-trip');
    expect(chooseFileTemplates(file, ['0'])).toEqual([template]);
    const snapshot = decodeGraphFile(encodeGraphFile({ kind: 'snapshot', name: '主作品', document }), 'snapshot');
    const [fromSnapshot] = chooseFileTemplates(snapshot, [graph.id]);
    expect(fromSnapshot.document.graphs[0].hook).toBe(hook);
    const owner: Definition = hook === 'onReserveGain'
      ? { ...setup().definition, kind: 'reserve', unit: 'turn', stacking: 'stack' }
      : { ...setup().definition, cardType: 'gift' };
    const destination: EffectGraphDocument = { version: 2, graphs: [], variables: [], records: [] };
    insertSubgraphTemplate(destination, template);
    expect(compileEffectGraph(destination, owner).diagnostics.filter(item => item.severity === 'error')).toEqual([]);
    const incompatible: Definition = hook === 'onReserveGain' ? setup().definition
      : { ...owner, kind: 'reserve', unit: 'turn', stacking: 'stack' };
    expect(compileEffectGraph(destination, incompatible).diagnostics.some(item => item.message.includes('此作品不支持该事件入口'))).toBe(true);
  });

  function calculation() {
    const graph = createGraph('function', 'Double');
    graph.inputs.push({ id: 'argument', label: 'Input', type: t.number, default: 3 });
    graph.outputs.push({ id: 'answer', label: 'Output', type: t.number });
    const math = createNode('binary');
    math.config.operator = '*';
    math.values.right = 2;
    const result = createNode('return');
    graph.nodes.push(math, result);
    const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    connectGraphPorts(document, graph, graph.nodes[0].id, 'next', result.id, 'in');
    connectGraphPorts(document, graph, graph.nodes[0].id, 'argument', math.id, 'left');
    connectGraphPorts(document, graph, math.id, 'value', result.id, 'answer');
    return { work: createSubgraphWork('Double', '', graph, document), graph, math, result };
  }
  const pack = (...definitions: Definition[]): ContentPack => ({ format: 'orange-forge', version: CONTENT_VERSION, name: 'Shared test', definitions });

  it('copies a template into separate internal graphs and runs with no template catalog', () => {
    const s = setup();
    const { work, graph, math } = calculation();
    const template = makeSubgraphTemplate(work.effectGraph, graph.id, 'Template', { id: s.definition.id, sourceName: 'Origin' }, new Set());
    expect(templateDisplayName(template)).toBe('Origin：Template');
    expect(template.name).toBe('Origin：Template');
    expect(template.sourceName).toBe('Origin');
    const renamed = { ...template, displayName: 'Shortcut' };
    const reloaded = decodeGraphFile(encodeGraphFile({ kind: 'subgraph', template: renamed }), 'renamed-file');
    expect(reloaded).toEqual({ kind: 'subgraph', template: renamed });
    expect(templateDisplayName(renamed)).toBe('Shortcut');
    expect(templateDisplayName({ name: 'Legacy', sourceName: 'Origin' })).toBe('Legacy');
    const first = insertSubgraphTemplate(s.document, template);
    const second = insertSubgraphTemplate(s.document, renamed);
    expect(first.id).not.toBe(second.id);
    expect(first.name).toBe('Origin：Template');
    expect(second.name).toBe('Shortcut');
    math.values.right = 100;
    first.nodes.find(node => node.type === 'binary')!.values.right = 3;
    const call = s.node('call', { graphId: second.id });
    const convert = s.node('binary', { operator: 'concat' }, { right: '' });
    const output = s.node('action:log');
    s.edge(s.graph.nodes[0], 'next', output, 'in', 'exec');
    s.edge(call, second.outputs[0].id, convert, 'left');
    s.edge(convert, 'value', output, 'text');
    expect(sharedSubgraphDependencies(s.document)).toEqual([]);
    expect(s.run().state.events.map(item => item.text)).toContain('6');
  });

  it('loads newer shared logic and defaults while a detached call keeps its copy, ports and constants', () => {
    const s = setup();
    const { work, graph, math } = calculation();
    const call = s.node('call', subgraphReference(work), { argument: 4 });
    const live = s.node('call', subgraphReference(work));
    const output = s.node('action:log');
    s.edge(s.graph.nodes[0], 'next', output, 'in', 'exec');
    const combine = s.node('binary', { operator: 'concat' });
    s.edge(call, 'answer', combine, 'left');
    s.edge(live, 'answer', combine, 'right');
    s.edge(combine, 'value', output, 'text');
    s.state.catalog.subgraphs = { [work.id]: work };
    expect(s.run().state.events.map(event => event.text)).toContain('86');
    const entryId = detachSharedSubgraph(s.document, s.graph.id, call.id, s.state.catalog);
    const updatedCaller = s.document.graphs[0].nodes.find(node => node.id === call.id)!;
    expect(updatedCaller.config).toEqual({ graphId: entryId });
    expect(Object.values(updatedCaller.values)).toEqual([4]);
    expect(sharedSubgraphDependencies(s.document)).toEqual([work.id]);
    math.values.right = 3;
    graph.inputs[0].default = 5;
    const result = s.run();
    expect(result.state.events.map(event => event.text)).toContain('815');
    expect(result.trace.steps.some(step => step.graph?.definitionId === work.id && step.graph.nodeId === math.id)).toBe(true);
  });

  it('collects dependencies, validates updates and rejects a cycle involving a callback', () => {
    const s = setup();
    const first = calculation();
    const second = calculation();
    second.work.name = 'Callback';
    const collection = createNode('collection');
    collection.config = { operation: 'sum', ...subgraphReference(first.work) };
    collection.values.list = [1, 2];
    second.graph.nodes.push(collection);
    connectGraphPorts(second.work.effectGraph, second.graph, collection.id, 'value', second.result.id, 'answer');
    const catalog = mergePack(s.state.catalog, pack(first.work, second.work));
    const works = new Map([[first.work.id, first.work], [second.work.id, second.work]]);
    const exported = withSharedSubgraphs([second.work], works);
    expect(decodePack(encodePack(pack(...exported))).definitions.map(item => item.id)).toEqual([second.work.id, first.work.id]);
    expect(() => mergePack(s.state.catalog, pack(second.work))).toThrow(/找不到子图作品/);
    const incompatible = structuredClone(first.work);
    incompatible.effectGraph.graphs[0].inputs[0].default = undefined;
    expect(() => mergePack(catalog, pack(incompatible))).toThrow(/端口.*不兼容/);
    const recursive = createNode('call');
    recursive.config = subgraphReference(second.work);
    first.graph.nodes.push(recursive);
    expect(() => mergePack(catalog, pack(first.work))).toThrow(/循环调用.*Double.*Callback.*Double/);
  });

  it('rewrites calls in place when publishing and localizes nested works as one atomic edit', () => {
    const s = setup();
    const external = calculation();
    const inner = calculation();
    const nested = createNode('call');
    nested.config = subgraphReference(inner.work);
    external.graph.nodes.push(nested);
    connectGraphPorts(external.work.effectGraph, external.graph, nested.id, 'answer', external.result.id, 'answer');
    const outer = s.node('call', { graphId: external.graph.id });
    const output = s.node('action:log');
    const stringify = s.node('binary', { operator: 'concat' }, { right: '' });
    s.edge(s.graph.nodes[0], 'next', output, 'in', 'exec');
    s.edge(outer, 'answer', stringify, 'left');
    s.edge(stringify, 'value', output, 'text');
    s.document.graphs.push(external.graph);
    expect(replaceLocalSubgraph(s.document, external.work)).toBe(1);
    s.state.catalog.subgraphs = { [external.work.id]: external.work, [inner.work.id]: inner.work };
    const before = structuredClone(s.document);
    inner.work.locked = true;
    expect(() => detachSharedSubgraph(s.document, s.graph.id, outer.id, s.state.catalog)).toThrow(/只读保护/);
    expect(s.document).toEqual(before);
    inner.work.locked = false;
    expect(s.run().state.events.map(item => item.text)).toContain('6');
    detachSharedSubgraph(s.document, s.graph.id, outer.id, s.state.catalog);
    delete s.state.catalog.subgraphs;
    expect(sharedSubgraphDependencies(s.document)).toEqual([]);
    expect(s.run().state.events.map(item => item.text)).toContain('6');
  });

  it('publishes a subgraph segment before its choice and does not replay its log (FB-128)', () => {
    const s = setup();
    const procedure = createGraph('procedure', 'Choose');
    const first = createNode('action:log');
    first.values.text = 'before choice';
    const choose = createNode('choose');
    choose.values.options = ['one', 'two'];
    const output = createNode('action:log');
    procedure.nodes.push(first, choose, output);
    s.edge(procedure.nodes[0], 'next', first, 'in', 'exec', procedure);
    s.edge(first, 'next', choose, 'in', 'exec', procedure);
    s.edge(choose, 'next', output, 'in', 'exec', procedure);
    s.edge(choose, 'value', output, 'text', 'data', procedure);
    const work = createSubgraphWork('Choose', '', procedure, { version: 2, graphs: [procedure], records: [], variables: [] });
    s.state.catalog.subgraphs = { [work.id]: work };
    const call = s.node('call', subgraphReference(work));
    s.edge(s.graph.nodes[0], 'next', call, 'in', 'exec');
    const waiting = s.run();
    expect(waiting.trace.waiting).toBe(true);
    expect(waiting.state.events.map(item => item.text)).toContain('before choice');
    const answer = waiting.state.pending!.options[1].value;
    const restored = JSON.parse(JSON.stringify(waiting.state));
    restored.tasks = [];
    const resumed = applyCommand(restored, 'u0', { id: 'fb128-subgraph', choiceId: restored.pending.id, value: answer });
    expect(resumed.events.map(item => item.text)).toEqual(expect.arrayContaining(['before choice', 'two']));
    expect(resumed.events.filter(item => item.text === 'before choice')).toHaveLength(1);
    const failure = createNode('unwrap');
    failure.values.value = null;
    procedure.nodes.push(failure);
    procedure.edges = procedure.edges.filter(edge => edge.target !== output.id || edge.targetPort !== 'text');
    s.edge(failure, 'value', output, 'text', 'data', procedure);
    const failed = s.run([answer]);
    expect(failed.trace.error).toBeTruthy();
    expect(failed.state.events.map(item => item.text)).not.toContain('before choice');
    expect(failed.state.disabled).toContain(s.definition.id);
  });
});

describe('typed graph compiler and runtime', () => {
  it('generates a blank Hyper definition as the recipient’s Hyper and preserves generated-card rules', () => {
    const s = setup();
    const recipient = s.state.players[1];
    s.state.catalog.cards['recipient-hyper'] = { ...s.state.catalog.cards['seed-hyper'], id: 'recipient-hyper' };
    s.state.catalog.characters['recipient-hero'] = { ...s.state.catalog.characters[recipient.characterId], id: 'recipient-hero', hyperId: 'recipient-hyper' };
    recipient.characterId = 'recipient-hero';
    const blank = { uid: 'generate-blank-source', definitionId: BLANK_HYPER_ID, blank: true };
    s.state.deck.push(blank);
    const definition = s.node('property', { object: 'card', property: 'definition' }, { object: ref('card', blank.uid) });
    const give = s.node('action:giveCard', {}, { target: ref('player', recipient.id) });
    const guard = s.node('kit:whenPresent');
    const discard = s.node('action:discardCard');
    s.edge(s.graph.nodes[0], 'next', give, 'in', 'exec');
    s.edge(definition, 'value', give, 'definition');
    s.edge(give, 'next', guard, 'in', 'exec');
    s.edge(give, 'value', guard, 'value');
    s.edge(guard, 'then', discard, 'in', 'exec');
    s.edge(guard, 'value', discard, 'card');
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    const output = result.trace.steps.find(step => step.graph?.nodeId === give.id && step.graph.outputs)?.graph?.outputs?.value;
    expect(output).toMatchObject({ $ref: 'card' });
    expect(result.state.players[1].hand).toEqual(recipient.hand);
    expect(result.state.discard.some(entry => entry.uid === (output as { id: string }).id)).toBe(false);
    expect(result.state.deck).toContainEqual(blank);

    // Inspect generation before the downstream discard.
    s.graph.edges = s.graph.edges.filter(edge => edge.source !== give.id || edge.sourcePort !== 'next');
    const generated = s.run();
    expect(generated.trace.error).toBeUndefined();
    expect(generated.state.players[1].hand.at(-1)).toMatchObject({ definitionId: 'recipient-hyper', generated: true, blank: true });
    expect(objectProperty(generated.state, ref('card', generated.state.players[1].hand.at(-1)!.uid), 'blank', context(generated.state, 'u0'), false)).toBe(false);

    s.state.disabled.push('recipient-hyper');
    const skipped = s.run();
    expect(skipped.trace.error).toBeUndefined();
    expect(skipped.state.players[1].hand).toEqual(recipient.hand);
    expect(skipped.trace.steps.find(step => step.graph?.nodeId === give.id && step.graph.outputs)?.graph?.outputs?.value).toBeNull();
  });

  it('outputs the new hand card for downstream actions and null if generation is disabled', () => {
    const s = setup();
    const existing = { uid: 'existing-pocket', definitionId: 'seed-pocket' };
    s.state.players[0].hand.push(existing);
    const give = s.node('action:giveCard', {}, { target: ref('player', 'u0'), definition: ref('cardDefinition', existing.definitionId) });
    const guard = s.node('kit:whenPresent');
    const recipient = s.state.players[1].id;
    const transfer = s.node('action:transferCard', {}, { target: ref('player', recipient) });
    s.edge(s.graph.nodes[0], 'next', give, 'in', 'exec');
    s.edge(give, 'next', guard, 'in', 'exec');
    s.edge(give, 'value', guard, 'value');
    s.edge(guard, 'then', transfer, 'in', 'exec');
    s.edge(guard, 'value', transfer, 'card');

    const output = (result: ReturnType<typeof s.run>) => result.trace.steps.find(step => step.graph?.nodeId === give.id && step.graph.outputs)?.graph?.outputs?.value;
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    const generated = result.state.players[1].hand.at(-1)!;
    expect(generated).toMatchObject({ definitionId: existing.definitionId, generated: true });
    expect(output(result)).toEqual(ref('card', generated.uid));
    expect(result.state.players[0].hand).toContainEqual(existing);

    s.state.disabled.push(existing.definitionId);
    const skipped = s.run();
    expect(skipped.trace.error).toBeUndefined();
    expect(output(skipped)).toBeNull();
    expect(skipped.state.players[1].hand).toEqual(s.state.players[1].hand);
  });

  describe('using a card instance from a graph (FB-081)', () => {
    function cardUse() {
      const s = setup();
      const use = s.node('action:useCard');
      s.edge(s.graph.nodes[0], 'next', use, 'in', 'exec');
      for (const [port, label] of [['success', 'success branch'], ['failure', 'failure branch'], ['next', 'continuation']]) {
        s.edge(use, port, s.node('action:log', {}, { text: label }), 'in', 'exec');
      }
      const child: CardDefinition = { ...s.definition, id: 'fb081-child', name: 'Child', description: 'Child description', level: 2, cost: 4,
        scripts: [{ event: 'onPlay', body: [{ op: 'log', text: 'child effect' }] }] };
      const instance = { uid: 'fb081-instance', definitionId: child.id };
      s.state.catalog.cards[child.id] = child;
      s.state.players[0].stars = 10;
      const select = () => { use.values.card = ref('card', instance.uid); };
      const messages = (state: typeof s.state) => state.events.map(event => event.text).filter(text => ['child effect', 'success branch', 'failure branch', 'continuation'].includes(text));
      return { ...s, use, child, instance, select, messages };
    }

    it('uses optional inputs, checks level and cost separately, and consumes cards in their original zone', () => {
      const s = cardUse();
      expect(s.messages(s.run().state)).toEqual(['failure branch', 'continuation']);
      s.select();
      s.state.deck.push(s.instance);
      expect(s.messages(s.run().state)).toEqual(['failure branch', 'continuation']);
      s.use.config.requireLevel = false;
      s.state.players[0].stars = 3;
      const blocked = s.run().state;
      expect(s.messages(blocked)).toEqual(['failure branch', 'continuation']);
      expect(blocked.deck).toContainEqual(s.instance);
      expect(blocked.players[0].stars).toBe(3);
      s.use.config.payCost = false;
      const free = s.run().state;
      expect(s.messages(free)).toEqual(['child effect', 'success branch', 'continuation']);
      expect(free.deck).not.toContainEqual(s.instance);
      expect(free.discard).toContainEqual(s.instance);
      expect(free.players[0].stars).toBe(3);

      s.state.deck.pop();
      s.state.players[1].hand.push(s.instance);
      s.state.players[0].stars = 10;
      s.use.config.payCost = true;
      const paid = s.run().state;
      expect(paid.players[1].hand).not.toContainEqual(s.instance);
      expect(paid.players[0].stars).toBe(6);
      expect(paid.players[0].cardsPlayed).toBe(0);
      expect(paid.events.filter(event => event.presentation?.type === 'card' && event.card?.id === s.child.id)).toHaveLength(1);
    });

    it('allows battle cards only during battle and sets traps without activating them', () => {
      const s = cardUse();
      s.select();
      s.use.config.requireLevel = false;
      s.state.discard.push(s.instance);
      s.child.cardType = 'battle';
      expect(s.messages(s.run().state)).toEqual(['failure branch', 'continuation']);
      s.state.battle = { attacker: 'u0', defender: s.state.players[1].id, choices: {}, revealed: false, strike: 0 };
      expect(s.messages(s.run().state)).toEqual(['child effect', 'success branch', 'continuation']);
      s.child.cardType = 'trap';
      const placed = s.run().state;
      expect(s.messages(placed)).toEqual(['success branch', 'continuation']);
      expect(placed.discard).not.toContainEqual(s.instance);
      expect(placed.traps).toContainEqual({ card: s.instance, owner: 'u0', panel: s.state.players[0].position, hidden: true });
      expect(placed.events.filter(event => event.presentation?.type === 'trapPlaced').map(event => event.presentation)).toEqual([
        { type: 'trapPlaced', actor: 'u0', text: `${s.state.players[0].name}设置了一张陷阱` },
      ]);
      s.state.traps = placed.traps.map(trap => ({ ...trap, card: { ...trap.card, uid: 'existing-trap' } }));
      const occupied = s.run().state;
      expect(s.messages(occupied)).toEqual(['failure branch', 'continuation']);
      expect(occupied.traps).toEqual(s.state.traps);
      expect(occupied.discard).toContainEqual(s.instance);
      expect(occupied.players[0].stars).toBe(10);
      expect(occupied.events.some(event => event.presentation?.type === 'trapPlaced')).toBe(false);
    });

    it('replays a nested card choice after serializing the pending transaction', () => {
      const s = cardUse();
      s.select();
      s.use.config.requireLevel = false;
      s.state.deck.push(s.instance);
      s.child.scripts[0].body.unshift({ op: 'choose', name: 'answer', label: 'Child choice', options: { op: 'literal', value: ['continue'] } });
      const waiting = s.run().state;
      expect(waiting.pending).toMatchObject({ actor: 'u0', label: 'Child choice', description: s.child.description });
      expect(waiting.deck).not.toContainEqual(s.instance);
      expect(waiting.players[0].stars).toBe(6);
      expect(waiting.events.filter(e => e.presentation?.type === 'card')).toHaveLength(2);
      const restored = JSON.parse(JSON.stringify(waiting)) as typeof waiting;
      const command = { id: 'resume-fb081', choiceId: waiting.pending!.id, value: 'continue' };
      const resumed = applyCommand(restored, 'u0', command);
      expect(s.messages(resumed)).toEqual(['child effect', 'success branch', 'continuation']);
      expect(resumed.deck).not.toContainEqual(s.instance);
      expect(resumed.discard.filter(card => card.uid === s.instance.uid)).toHaveLength(1);
      expect(resumed.players[0].stars).toBe(6);
      expect(resumed.events.filter(e => e.presentation?.type === 'card')).toHaveLength(2);
    });

    it('uses a blank Hyper as the actor’s card and keeps its identity after a trap is triggered', () => {
      const s = cardUse();
      const p = s.state.players[0];
      s.select();
      s.use.config = { requireLevel: false, payCost: false };
      const hyperId = s.state.catalog.characters[p.characterId].hyperId!;
      s.state.catalog.cards[hyperId] = { ...s.child, id: hyperId, cardType: 'trap', hyper: true };
      s.state.deck.push({ uid: s.instance.uid, definitionId: BLANK_HYPER_ID, blank: true });
      const placed = s.run().state;
      expect(placed.traps[0].card).toMatchObject({ uid: s.instance.uid, definitionId: hyperId, blank: true });
      placed.tasks = [{ type: 'land' }];
      const triggered = advance(placed);
      expect(triggered.events.some(event => event.text === 'child effect')).toBe(true);
      expect(triggered.discard).toContainEqual({ uid: s.instance.uid, definitionId: hyperId, blank: true });
    });
  });

  it('reads the hand cap with the unified stat names but no longer changes it with action:change', () => {
    const s = setup();
    // FB-061（真人 11-12 22:49）：「调整属性」的属性候选里不再有手牌上限，它已经是角色属性、走常驻效果那条通道。
    const raise = s.node('action:change', { stat: 'maxHp' }, { amount: 2 });
    s.edge(s.graph.nodes[0], 'next', raise, 'in', 'exec');
    s.edge(s.graph.nodes[0], 'self', raise, 'target');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(nodeConfigFields(raise, s.graph, s.document).options.stat.map(([id]) => id)).toEqual(['hp', 'maxHp', 'stars', 'wins']);
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(stat(result.state, 'u0', 'maxHp')).toBe(7);
    // 手牌上限仍按同一套名字读得到（角色基础值 3），只是不能再被这颗节点改。
    expect(objectProperties.unit.some(p => p.id === 'handKeep' && p.label === STAT_LABELS.handKeep)).toBe(true);
    expect(objectProperty(result.state, ref('unit', 'u0'), 'handKeep', context(result.state, 'u0'), false)).toBe(3);
    // 旧图里还选着手牌上限 → 编译期当场报错（措辞沿用「此属性不能直接调整」）。
    raise.config.stat = 'handKeep';
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message === '此属性不能直接调整')).toBe(true);
  });
  it('lists the battle-usable flag among the readable card definition properties', () => {
    // 「获取属性 → 卡片定义」的候选里要有「可在战斗中使用」这一条，且答布尔；
    // 运行时读数（勾了的答是、旧作品答否）钉在 tests/engine.test.ts。
    const field = objectProperties.cardDefinition.find(p => p.id === 'battleUsable');
    expect(field?.label).toBe('可在战斗中使用');
    expect(field?.type).toEqual(t.boolean);
  });
  it('lists field among readable card definition types and card locations (FB-143)', () => {
    const cardType = objectProperties.cardDefinition.find(p => p.id === 'cardType');
    expect(cardType?.type.kind).toBe('enum');
    expect(cardType?.type.kind === 'enum' ? cardType.type.values : []).toContain('field');
    const location = objectProperties.card.find(p => p.id === 'location');
    expect(location?.type.kind).toBe('enum');
    expect(location?.type.kind === 'enum' ? location.type.values : []).toContain('field');
  });
  it('adds text concatenation into the existing operator list of 计算 / 比较 (FB-067)', () => {
    const s = setup();
    // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：拼接不是另开一档模式，就是现有算法表里多出来的一项。
    const join = s.node('binary', { operator: 'concat' }, { left: '星', right: '纹' });
    const mark = s.node('action:setMarker');
    s.edge(join, 'value', mark, 'value');
    s.edge(s.graph.nodes[0], 'next', mark, 'in', 'exec');
    const spec = nodeDefinition(join, s.graph, s.document);
    expect(spec.inputs.map(p => p.type.kind)).toEqual(['any', 'any']);
    expect(spec.outputs[0].type.kind).toBe('text');
    expect(spec.label).toBe('文本拼接');
    const options = nodeConfigFields(join, s.graph, s.document).options.operator;
    expect(options.map(([id]) => id)).toEqual(['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'contains', 'concat']);
    expect(options.find(([id]) => id === 'concat')?.[1]).toBe('拼接');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    // 其余算法一字不变：默认那颗仍是两个数值端口、输出数值、标签「计算 +」，也没有多出来的模式字段。
    const plus = s.node('binary', {}, { left: 1, right: 2 });
    expect(Object.hasOwn(plus.config, 'mode')).toBe(false);
    const numeric = nodeDefinition(plus, s.graph, s.document);
    expect(numeric.inputs.map(p => p.type.kind)).toEqual(['number', 'number']);
    expect(numeric.outputs[0].type.kind).toBe('number');
    expect(numeric.label).toBe('计算 +');
  });
  it('offers the FB-066 timed stat adjustment with the same seven stats and three timing units', () => {
    const s = setup();
    // FB-066（真人 11-13 01:19）：节点属性里选属性与计时单位，幅度与持续时间走端口。
    const tune = s.node('action:adjustStatTimed', {}, { amount: 2 });
    s.edge(s.graph.nodes[0], 'next', tune, 'in', 'exec');
    s.edge(s.graph.nodes[0], 'self', tune, 'target');
    const fields = nodeConfigFields(tune, s.graph, s.document);
    expect(fields.options.stat.map(([id]) => id)).toEqual(['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses']);
    expect(fields.options.unit.map(([id]) => id)).toEqual(['turn', 'chapter', 'battle', 'eachTurn']);
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    // 属性或单位写错都在编译期点名，不用等到跑一局才发现。
    tune.config.stat = 'hp';
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('「限时属性调整」只能调整'))).toBe(true);
    tune.config.stat = 'atk';
    tune.config.unit = 'eternal';
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('计时单位只能选'))).toBe(true);
    // 这颗节点改的是游戏状态，所以不进常驻图（effectRoots 的常驻白名单没列它）。
    expect(acceptsPassiveNode({ op: 'adjustStatTimed', target: { op: 'literal', value: 'u0' }, stat: 'atk', amount: { op: 'literal', value: 1 }, duration: { op: 'literal', value: 1 }, unit: 'turn' })).toBe(false);
  });
  // 真人 2026-11-28：「常量」的属性里多了四种作品定义，「创建列表」也多了一颗同款的项目类型下拉（另加一项保持现状的「任意值」）。
  it('carries a work definition through the constant node and names an unpicked one at compile time', () => {
    const s = setup();
    const constant = s.node('literal', { valueType: 'cardDefinition' }, { value: ref('cardDefinition', 'seed-pocket') });
    const give = s.node('action:giveCard', {}, { target: ref('player', 'u0') });
    s.edge(constant, 'value', give, 'definition');
    s.edge(s.graph.nodes[0], 'next', give, 'in', 'exec');
    expect(nodeDefinition(constant, s.graph, s.document).outputs[0].type).toEqual(t.object('cardDefinition'));
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].hand.at(-1)).toMatchObject({ definitionId: 'seed-pocket', generated: true });
    // 选了作品类型却没挑作品＝这条通道是空的：数值那档没填能按 0 兜底，作品没挑要在编辑期点名，而不是等对局里「输入不能为空」。
    delete constant.values.value;
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('还没挑一件作品'))).toBe(true);
    constant.values.value = 'seed-pocket';
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('常量与声明类型不一致'))).toBe(true);
    // 两颗节点的下拉共用 types.ts 那一张表：列表那一侧只多一项「任意」＝旧版行为，常量没有这一档。
    expect(nodeConfigFields(constant, s.graph, s.document).options.valueType.map(([id]) => id))
      .toEqual(['number', 'finite', 'boolean', 'text', 'cardDefinition', 'character', 'map', 'reserveDefinition']);
    expect(nodeConfigFields(s.node('list', {}), s.graph, s.document).options.itemType.map(([id]) => id))
      .toEqual(['any', ...nodeConfigFields(constant, s.graph, s.document).options.valueType.map(([id]) => id)]);
    expect(nodeConfigFields(s.node('list', {}), s.graph, s.document).labels.itemType).toBe('项目类型');
  });
  it('types 创建列表 items from the node property while 任意值 keeps inferring from what was filled', () => {
    const s = setup();
    // 旧作品里根本没有 itemType 这一项：读出来就是「任意值」，端口仍是任意、列表类型照旧按第 1 项填的值推。
    const legacy = s.node('list', {}, { item0: 3 }); delete legacy.config.itemType;
    expect(nodeDefinition(legacy, s.graph, s.document).inputs.map(p => [p.type, p.default])).toEqual([[t.any, 0]]);
    expect(outputType(legacy, 'value', s.graph, s.document)).toEqual(t.list(t.finite));
    const text = s.node('list', { count: 2, itemType: 'text' }, { item0: '甲', item1: '乙' });
    expect(nodeDefinition(text, s.graph, s.document).inputs.map(p => [p.type.kind, p.default])).toEqual([['text', ''], ['text', '']]);
    expect(outputType(text, 'value', s.graph, s.document)).toEqual(t.list(t.text));
    const definitions = s.node('list', { count: 2, itemType: 'cardDefinition' });
    const spec = nodeDefinition(definitions, s.graph, s.document);
    expect(spec.inputs.map(p => [p.type, Object.hasOwn(p, 'default')])).toEqual([[t.object('cardDefinition'), false], [t.object('cardDefinition'), false]]);
    expect(spec.outputs[0].type).toEqual(t.list(t.object('cardDefinition')));
    // 三颗列表都没挂进流程时不拦作者（没用到就不点名），与旧版那条「未连接到入口的素材不参与执行」一致。
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const hold = s.node('capture'), loop = s.node('forEach'), give = s.node('action:giveCard', {}, { target: ref('player', 'u0') });
    s.edge(text, 'value', hold, 'value');
    s.edge(s.graph.nodes[0], 'next', hold, 'in', 'exec');
    s.edge(hold, 'next', loop, 'in', 'exec');
    s.edge(definitions, 'value', loop, 'list');
    s.edge(loop, 'body', give, 'in', 'exec');
    s.edge(loop, 'item', give, 'definition');
    const missing = compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error').map(d => d.message);
    expect(missing).toEqual(expect.arrayContaining(['缺少输入：第 1 项', '缺少输入：第 2 项']));
    definitions.values.item0 = ref('cardDefinition', 'seed-pocket');
    definitions.values.item1 = ref('cardDefinition', 'seed-pocket');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const before = s.state.players[0].hand.length;
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].hand.length).toBe(before + 2);
    // 填错类型当场点名（这就是「手动输入只能填数字」那一档现在能改成文本／作品的另一半保障）。
    definitions.values.item1 = 7;
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('输入类型错误：第 2 项'))).toBe(true);
    definitions.values.item1 = ref('cardDefinition', 'seed-pocket');
    text.values.item0 = 3;
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('输入类型错误：第 1 项'))).toBe(true);
    // 项目类型也参与连线判定：把它换成 number，那条接进「给予卡片」作品端口的数据线就报不兼容。
    definitions.config.itemType = 'number'; definitions.values.item0 = 1; definitions.values.item1 = 2;
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('端口类型不兼容'))).toBe(true);
  });
  it('treats unit, player and npc as one interchangeable creature type', () => {
    const s = setup();
    expect(assignable(t.object('unit'), t.object('player'))).toBe(true);
    expect(assignable(t.object('npc'), t.object('player'))).toBe(true);
    expect(assignable(t.object('player'), t.object('npc'))).toBe(true);
    expect(assignable(t.object('unit'), t.object('panel'))).toBe(false);
    const ports = objectProperties.unit.map(p => p.id);
    expect(ports).toEqual(expect.arrayContaining(['hand', 'wins', 'level', 'isPlayer', 'isWild', 'boss', 'defeats']));
    expect(objectProperties.player.map(p => p.id)).toEqual(ports);
    expect(objectProperties.npc.map(p => p.id)).toEqual(ports);
    // The unit-typed effect owner plugs straight into the player-typed draw target, and merged ports read live.
    const draw = s.node('action:draw', { mode: 'draw' }, { count: 1 });
    const properties = s.node('properties'), isPlayer = s.node('capture'), hand = s.node('capture'), wins = s.node('capture');
    s.edge(s.graph.nodes[0], 'next', draw, 'in', 'exec'); s.edge(draw, 'next', isPlayer, 'in', 'exec');
    s.edge(isPlayer, 'next', hand, 'in', 'exec'); s.edge(hand, 'next', wins, 'in', 'exec');
    s.edge(s.graph.nodes[0], 'self', draw, 'target');
    s.edge(s.graph.nodes[0], 'self', properties, 'object');
    s.edge(properties, 'isPlayer', isPlayer, 'value'); s.edge(properties, 'hand', hand, 'value'); s.edge(properties, 'wins', wins, 'value');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const before = s.state.players[0].hand.length;
    const result = s.run(); expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].hand.length).toBe(before + 1);
    expect(result.trace.steps.find(st => st.graph?.nodeId === isPlayer.id && st.graph.outputs)?.graph?.outputs?.value).toBe(true);
    expect(result.trace.steps.find(st => st.graph?.nodeId === hand.id && st.graph.outputs)?.graph?.outputs?.value).toHaveLength(before + 1);
    expect(result.trace.steps.find(st => st.graph?.nodeId === wins.id && st.graph.outputs)?.graph?.outputs?.value).toBe(result.state.players[0].wins);
  });
  it('marks creature kinds with properties and reads null where a property does not apply', () => {
    const s = setup();
    const ctx = context(s.state, 'u0');
    const wild = s.state.npcs.find(n => !n.boss)!, boss = s.state.npcs.find(n => n.boss)!;
    expect(objectProperty(s.state, ref('unit', 'u0'), 'isPlayer', ctx, false)).toBe(true);
    expect(objectProperty(s.state, ref('unit', 'u0'), 'isWild', ctx, false)).toBe(false);
    expect(objectProperty(s.state, ref('unit', 'u0'), 'boss', ctx, false)).toBe(false);
    expect(objectProperty(s.state, ref('unit', wild.id), 'isWild', ctx, false)).toBe(true);
    expect(objectProperty(s.state, ref('npc', wild.id), 'isPlayer', ctx, false)).toBe(false);
    expect(objectProperty(s.state, ref('npc', boss.id), 'boss', ctx, false)).toBe(true);
    expect(objectProperty(s.state, ref('npc', boss.id), 'isWild', ctx, false)).toBe(false);
    // Creature-kind fields fall back to null instead of the former "object has no property" failure.
    expect(objectProperty(s.state, ref('unit', wild.id), 'hand', ctx, false)).toBe(null);
    expect(objectProperty(s.state, ref('player', 'u0'), 'defeats', ctx, false)).toBe(null);
    expect(objectProperty(s.state, ref('npc', wild.id), 'level', ctx, false)).toBe(null);
    expect(objectProperty(s.state, ref('unit', wild.id), 'defeats', ctx, false)).toBe(0);
    // A player-only action fed with a unit reference still fails loudly at settlement.
    const draw = s.node('action:draw', { mode: 'draw' }, { count: 1, target: ref('unit', wild.id) });
    s.edge(s.graph.nodes[0], 'next', draw, 'in', 'exec');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const failed = s.run(); expect(failed.trace.error).toMatch(/找不到玩家/);
  });
  it('renders unconfigured variable nodes without relaxing compile validation', () => {
    const s = setup(), read = s.node('variable'), write = s.node('setVariable');
    expect(nodePresentation(read, s.graph, s.document)).toMatchObject({ issue: '请选择变量', spec: { label: '读取变量', outputs: [{ id: 'value' }] } });
    expect(nodePresentation(write, s.graph, s.document).spec.inputs.map(p => p.id)).toEqual(['in', 'value']);
    expect(nodePresentation(write, s.graph, s.document).spec.outputs.map(p => p.id)).toEqual(['next']);
    s.edge(s.graph.nodes[0], 'next', write, 'in', 'exec');
    expect(() => s.run()).toThrow(/请选择变量/);
    s.document.variables.push({ id: 'counter', name: '计数', type: t.number, scope: 'local', default: 0 });
    read.config.variableId = write.config.variableId = 'counter';
    expect(nodePresentation(read, s.graph, s.document).issue).toBeUndefined();
    expect(nodePresentation(read, s.graph, s.document).spec.label).toContain('计数');
    expect(s.run().trace.error).toBeUndefined();
    s.document.variables = [];
    expect(nodePresentation(write, s.graph, s.document).issue).toContain('已不存在');
    expect(nodePresentation(write, s.graph, s.document).spec.inputs).toHaveLength(2);
  });
  it('inserts an explicit optional-value node at required inputs and reports its null failure', () => {
    const s = setup(); s.document.variables.push({ id: 'amount', name: '数值', type: t.optional(t.number), scope: 'local', default: 2 });
    const read = s.node('variable', { variableId: 'amount' }), action = s.node('action:change', { stat: 'stars' }, { target: ref('player', 'u0') });
    s.edge(s.graph.nodes[0], 'next', action, 'in', 'exec');
    const inserted = connectGraphPorts(s.document, s.graph, read.id, 'value', action.id, 'amount');
    expect(inserted).toHaveLength(1); expect(s.graph.nodes.find(n => n.id === inserted[0])?.type).toBe('unwrap');
    expect(s.graph.edges.filter(e => e.source === inserted[0] || e.target === inserted[0])).toHaveLength(2);
    expect(s.run().trace.error).toBeUndefined(); s.document.variables[0].default = null;
    const failed = s.run(); expect(failed.trace.error).toMatch(/可选值为空/); expect(failed.trace.blockId).toBe(inserted[0]);
    expect(failed.state.players[0].stars).toBe(s.state.players[0].stars);
    const fallback = s.node('coalesce'), capture = s.node('capture');
    expect(connectGraphPorts(s.document, s.graph, read.id, 'value', fallback.id, 'value')).toHaveLength(0);
    expect(connectGraphPorts(s.document, s.graph, read.id, 'value', capture.id, 'value')).toHaveLength(0);
    const plain = s.node('literal', { valueType: 'finite' }, { value: 1 });
    expect(connectGraphPorts(s.document, s.graph, plain.id, 'value', action.id, 'amount')).toHaveLength(0);
  });
  it('auto-inserts the finite-value converter for number inputs and maps ±∞ to the chosen amounts', () => {
    const s = setup(); s.document.variables.push({ id: 'boost', name: '加成', type: t.number, scope: 'local', default: { infinity: 1 } });
    const read = s.node('variable', { variableId: 'boost' }), draw = s.node('action:draw', { mode: 'draw' }, { target: ref('player', 'u0') });
    s.edge(s.graph.nodes[0], 'next', draw, 'in', 'exec');
    const inserted = connectGraphPorts(s.document, s.graph, read.id, 'value', draw.id, 'count');
    expect(inserted).toHaveLength(1);
    const adapter = s.graph.nodes.find(n => n.id === inserted[0]);
    expect(adapter?.type).toBe('kit:toFinite');
    expect(s.graph.edges.filter(e => e.source === adapter?.id || e.target === adapter?.id)).toHaveLength(2);
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    adapter!.values.posInf = 2; adapter!.values.negInf = 1;
    let before = s.state.players[0].hand.length;
    const positive = s.run(); expect(positive.trace.error).toBeUndefined();
    expect(positive.state.players[0].hand.length).toBe(before + 2);
    s.document.variables[0].default = 3;
    before = s.state.players[0].hand.length;
    const finite = s.run(); expect(finite.trace.error).toBeUndefined();
    expect(finite.state.players[0].hand.length).toBe(before + 3);
    s.document.variables[0].default = { infinity: -1 };
    before = s.state.players[0].hand.length;
    const negative = s.run(); expect(negative.trace.error).toBeUndefined();
    expect(negative.state.players[0].hand.length).toBe(before + 1);
    const bare = s.node('literal', { valueType: 'number' }, { value: { infinity: 1 } }), bareDraw = s.node('action:draw', { mode: 'draw' }, { target: ref('player', 'u0') });
    s.edge(bare, 'value', bareDraw, 'count');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.severity === 'error' && d.message.includes('数值转换为有限数'))).toBe(true);
  });
  it('chains the unwrap and finite converters when an optional number meets a finite input', () => {
    const s = setup(); s.document.variables.push({ id: 'maybe', name: '可选加成', type: t.optional(t.number), scope: 'local', default: 2 });
    const read = s.node('variable', { variableId: 'maybe' }), draw = s.node('action:draw', { mode: 'draw' }, { target: ref('player', 'u0') });
    s.edge(s.graph.nodes[0], 'next', draw, 'in', 'exec');
    const inserted = connectGraphPorts(s.document, s.graph, read.id, 'value', draw.id, 'count');
    expect(inserted.map(id => s.graph.nodes.find(n => n.id === id)?.type)).toEqual(['unwrap', 'kit:toFinite']);
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const before = s.state.players[0].hand.length;
    const result = s.run(); expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].hand.length).toBe(before + 2);
  });
  it('allows optional values at required inputs and rolls back on null', () => {
    const s = setup();
    s.document.variables.push({ id: 'optionalAmount', name: '可选数值', type: t.optional(t.number), scope: 'local', default: 3 });
    const read = s.node('variable', { variableId: 'optionalAmount' }), change = s.node('action:change', { stat: 'stars' }, { target: ref('player', 'u0') });
    s.edge(s.graph.nodes[0], 'next', change, 'in', 'exec'); s.edge(read, 'value', change, 'amount');
    expect(s.run().trace.error).toBeUndefined();
    s.document.variables[0].default = null;
    const result = s.run(); expect(result.trace.error).toMatch(/必填输入为空/); expect(result.state.players[0].stars).toEqual(s.state.players[0].stars);
    expect(validValue(null, t.number, s.document)).toBe(false);
    expect(validValue(null, t.optional(t.number), s.document)).toBe(true);
    expect(nodeDefinitions.some(n => n.type === 'unwrap')).toBe(true);
  });
  it('exposes all inferred object properties and reads several outputs lazily', () => {
    const s = setup(), properties = s.node('properties'), hp = s.node('capture'), stars = s.node('capture');
    s.edge(s.graph.nodes[0], 'self', properties, 'object');
    s.edge(s.graph.nodes[0], 'next', hp, 'in', 'exec'); s.edge(hp, 'next', stars, 'in', 'exec');
    s.edge(properties, 'hp', hp, 'value'); s.edge(properties, 'stars', stars, 'value');
    const ports = nodeDefinition(properties, s.graph, s.document).outputs;
    expect(ports.map(p => p.id)).toEqual(expect.arrayContaining(['hp', 'stars', 'character', 'reserves']));
    const result = s.run(); expect(result.trace.error).toBeUndefined();
    expect(result.trace.steps.find(step => step.graph?.nodeId === hp.id && step.graph.outputs)?.graph?.outputs?.value).toBe(s.state.players[0].hp);
    expect(result.trace.steps.find(step => step.graph?.nodeId === stars.id && step.graph.outputs)?.graph?.outputs?.value).toBe(s.state.players[0].stars);
  });
  it('clears outputs transitively after changing type but retains same-type rewires', () => {
    const s = setup(), first = s.node('properties'), second = s.node('properties'), captured = s.node('capture');
    s.edge(s.graph.nodes[0], 'self', first, 'object'); s.edge(first, 'character', second, 'object'); s.edge(second, 'hp', captured, 'value');
    const original = structuredClone(s.document), same = s.node('context');
    s.graph.edges[0].source = same.id; s.graph.edges[0].sourcePort = 'value'; reconcilePropertyConnections(original, s.document);
    expect(s.graph.edges).toHaveLength(3);
    const previous = structuredClone(s.document); same.config.key = 'game'; reconcilePropertyConnections(previous, s.document);
    expect(s.graph.edges).toHaveLength(1); expect(propertyInputType(first, s.graph, s.document)).toEqual(t.object('game'));
    expect(nodeDefinition(second, s.graph, s.document).outputs).toEqual([]);
  });
  it('prunes wires to ports that vanish when a node option or parameter shrinks (DEV-236)', () => {
    const s = setup();
    const chooser = s.node('choose', { optional: true }, { options: ['甲'] });
    const picked = s.node('action:log', {}, { text: '已选择' }), skipped = s.node('action:log', {}, { text: '未选择' }), after = s.node('action:log', {}, { text: '然后' });
    s.edge(s.graph.nodes[0], 'next', chooser, 'in', 'exec');
    s.edge(chooser, 'chosen', picked, 'in', 'exec'); s.edge(chooser, 'skipped', skipped, 'in', 'exec'); s.edge(chooser, 'next', after, 'in', 'exec');
    const fx = s.node('action:customEffect', { paramCount: 3, css: '', markup: '', script: '' }, { param0: '保住', param1: '多余', param2: '多余' });
    const context = s.node('context');
    s.edge(s.graph.nodes[0], 'next', fx, 'in', 'exec');
    s.edge(context, 'value', fx, 'param0'); s.edge(context, 'value', fx, 'param1'); s.edge(context, 'value', fx, 'param2');
    const list = s.node('list', { count: 3, itemType: 'any' }, { item1: '多余' });
    s.edge(context, 'value', list, 'item0'); s.edge(context, 'value', list, 'item1'); s.edge(context, 'value', list, 'item2');
    const flash = s.node('action:showEffect', { effect: 'burst', anchor: 'unit' });
    s.edge(s.graph.nodes[0], 'next', flash, 'in', 'exec'); s.edge(s.graph.nodes[0], 'self', flash, 'target');
    const switcher = s.node('kit:rangeSwitch', { ranges: [{ min: 1, max: 3, label: '1–3' }, { min: 4, max: 6, label: '4–6' }] });
    const case1 = s.node('action:log', {}, { text: '第二档' });
    s.edge(switcher, 'case1', case1, 'in', 'exec');
    const query = s.node('collection', { operation: 'at', functionId: '' });
    s.edge(context, 'value', query, 'index');
    const literal = s.node('literal', { valueType: 'finite' }, { value: 5 });
    chooser.config.optional = false; fx.config.paramCount = 1; list.config.count = 1; flash.config.anchor = 'center';
    switcher.config.ranges = [{ min: 1, max: 3, label: '1–3' }]; query.config.operation = 'length';
    pruneStaleConnections(s.document);
    expect(s.graph.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ target: chooser.id, targetPort: 'in' }), expect.objectContaining({ source: chooser.id, sourcePort: 'next', target: after.id }),
      expect.objectContaining({ target: fx.id, targetPort: 'param0' }), expect.objectContaining({ target: list.id, targetPort: 'item0' }),
      expect.objectContaining({ target: flash.id, targetPort: 'in' }),
    ]));
    expect(s.graph.edges.some(e => e.sourcePort === 'chosen' || e.sourcePort === 'skipped' || e.targetPort === 'param1' || e.targetPort === 'param2' || e.targetPort === 'item1' || e.targetPort === 'item2' || e.targetPort === 'target' || e.sourcePort === 'case1' || e.targetPort === 'index')).toBe(false);
    expect(fx.values).toEqual({ param0: '保住' }); expect(list.values).toEqual({});
    expect(literal.values).toEqual({ value: 5 });
    // 剪掉之后编译不再点名「连接使用了不存在的端口」。
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error' && d.message.includes('不存在的端口'))).toEqual([]);
  });
  it('prunes entry wires when a function signature loses an input port (DEV-236)', () => {
    const s = setup();
    const fn = createGraph('function', '函数'); fn.inputs = [{ id: 'p1', label: '甲', type: t.number }, { id: 'p2', label: '乙', type: t.number }];
    s.document.graphs.push(fn);
    const entry = fn.nodes[0], first = s.node('capture'), second = s.node('capture');
    // entry 在别的图里：把 capture 也放进 fn 图。
    const capture = (target: typeof first) => { fn.nodes.push(target); return target; };
    const firstInFn = capture(first), secondInFn = capture(second);
    fn.edges.push({ id: 'fn-1', source: entry.id, sourcePort: 'p1', target: firstInFn.id, targetPort: 'value', kind: 'data' }, { id: 'fn-2', source: entry.id, sourcePort: 'p2', target: secondInFn.id, targetPort: 'value', kind: 'data' });
    fn.inputs = fn.inputs.filter(p => p.id === 'p1');
    pruneStaleConnections(s.document);
    expect(fn.edges).toEqual([expect.objectContaining({ sourcePort: 'p1', target: first.id })]);
  });
  it('supports custom structures and optional object inputs', () => {
    const s = setup(); s.document.records.push({ id: 'stats', name: '统计', fields: [{ id: 'count', label: '次数', type: t.finite, default: 5 }] });
    const record = s.node('record', { recordId: 'stats' }), properties = s.node('properties'), captured = s.node('capture');
    s.edge(record, 'value', properties, 'object'); s.edge(properties, 'count', captured, 'value'); s.edge(s.graph.nodes[0], 'next', captured, 'in', 'exec');
    expect(s.run().trace.error).toBeUndefined();
    record.type = 'cast'; record.config = { object: 'player' }; record.values.object = { $ref: 'unit', id: 'u0' };
    const edge = s.graph.edges.find(e => e.source === properties.id)!; edge.sourcePort = 'hp';
    expect(s.run().trace.error).toBeUndefined();
    record.values.object = { $ref: 'unit', id: s.state.npcs[0].id };
    expect(s.run().trace.error).toMatch(/必填输入为空/);
  });
  it('shares one executed die result across consumers and preserves choice replay', () => {
    const { node, graph, edge, run, document, state } = setup();
    const owner = node('context'), roll = node('rollDie'), first = node('setVariable', { variableId: 'first' }), second = node('setVariable', { variableId: 'second' });
    document.variables.push(...['first', 'second'].map(id => ({ id, name: id, type: t.number, scope: 'memory' as const, default: 0 })));
    edge(graph.nodes[0], 'next', roll, 'in', 'exec'); edge(owner, 'value', roll, 'target'); edge(roll, 'next', first, 'in', 'exec'); edge(first, 'next', second, 'in', 'exec'); edge(roll, 'value', first, 'value'); edge(roll, 'value', second, 'value');
    const result = run(); expect(result.trace.error).toBeUndefined();
    expect(result.state.memory['test-graph:u0'].first).toEqual(result.state.memory['test-graph:u0'].second);
    expect(result.state.events.filter(e => e.kind === 'roll').length - state.events.filter(e => e.kind === 'roll').length).toBe(1);
    const choose = node('choose', {}, { options: [1, 2] }); edge(second, 'next', choose, 'in', 'exec');
    const waiting = run(); expect(waiting.trace.waiting).toBe(true); expect(waiting.state.rng).toBe(result.state.rng);
    // 真人追加（不入库）：节点图这条路也要带上作品描述，卡片选择弹窗才有说明可显示。
    expect(waiting.state.pending!.description).toBe(state.catalog.cards['test-graph'].description);
    const resumed = run([waiting.state.pending!.options[0].value]); expect(resumed.trace.error).toBeUndefined(); expect(resumed.state.rng).toBe(result.state.rng);
  });
  it('routes an optional 玩家选择 through 已选择 / 未选择 and back to 然后 (可选)', () => {
    // 「可选」的玩家选择多出三条执行出口：选了走「已选择」，没选走「未选择」，分支结束都接回「然后」。
    const wire = (s: ReturnType<typeof setup>) => {
      const chooser = s.node('choose', { label: '选一个', optional: true }, { options: ['甲', '乙'] });
      const picked = s.node('action:log', {}, { text: '走了已选择' });
      const skipped = s.node('action:log', {}, { text: '走了未选择' });
      const after = s.node('action:log', {}, { text: '然后走到' });
      s.edge(s.graph.nodes[0], 'next', chooser, 'in', 'exec');
      s.edge(chooser, 'chosen', picked, 'in', 'exec');
      s.edge(chooser, 'skipped', skipped, 'in', 'exec');
      s.edge(chooser, 'next', after, 'in', 'exec');
      return chooser;
    };
    const s = setup(); wire(s);
    const waiting = s.run();
    expect(waiting.trace.waiting).toBe(true);
    expect(waiting.state.pending?.optional).toBe(true);
    // 不选：走「未选择」再接回「然后」，「已选择」不跑；日志里留一条「没有选择任何选项」。
    const skipped = applyCommand(waiting.state, 'u0', { id: 'opt-skip', choiceId: waiting.state.pending!.id, value: CHOICE_SKIP_VALUE });
    const skippedTexts = skipped.events.map(event => event.text);
    expect(skippedTexts).toContain('走了未选择');
    expect(skippedTexts).toContain('然后走到');
    expect(skippedTexts).not.toContain('走了已选择');
    expect(skippedTexts.some(text => text.includes('没有选择任何选项'))).toBe(true);
    // 选了：走「已选择」再接回「然后」，「未选择」不跑。
    const s2 = setup(); wire(s2);
    const waiting2 = s2.run();
    const answered = applyCommand(waiting2.state, 'u0', { id: 'opt-answer', choiceId: waiting2.state.pending!.id, value: waiting2.state.pending!.options[0].value });
    const answeredTexts = answered.events.map(event => event.text);
    expect(answeredTexts).toContain('走了已选择');
    expect(answeredTexts).toContain('然后走到');
    expect(answeredTexts).not.toContain('走了未选择');
    expect(answeredTexts.some(text => text.includes('没有选择任何选项'))).toBe(false);
  });
  it('gives an optional 玩家选择 an empty 结果 when the player does not pick (可选)', () => {
    // 没选时「结果」端口给出的是空值（哨兵只在语句内部流转，到端口这一层归一成空）。
    const s = setup();
    const chooser = s.node('choose', { optional: true }, { options: ['甲', '乙'] });
    const exists = s.node('exists');
    const branch = s.node('if');
    const empty = s.node('action:log', {}, { text: '结果为空' });
    const filled = s.node('action:log', {}, { text: '结果有值' });
    s.edge(s.graph.nodes[0], 'next', chooser, 'in', 'exec');
    s.edge(chooser, 'value', exists, 'value');
    s.edge(exists, 'value', branch, 'condition');
    s.edge(chooser, 'next', branch, 'in', 'exec');
    s.edge(branch, 'then', filled, 'in', 'exec');
    s.edge(branch, 'else', empty, 'in', 'exec');
    const skipped = s.run([CHOICE_SKIP_VALUE]);
    expect(skipped.trace.error).toBeUndefined();
    expect(skipped.state.events.map(event => event.text)).toContain('结果为空');
    const answered = s.run(['甲']);
    expect(answered.trace.error).toBeUndefined();
    expect(answered.state.events.map(event => event.text)).toContain('结果有值');
  });
  it('keeps the plain choose shape without 可选 and names branch edges left on it (可选)', () => {
    const s = setup();
    const plain = s.node('choose', {}, { options: ['甲'] });
    expect(nodeDefinition(plain, s.graph, s.document).outputs.map(port => port.id)).toEqual(['next', 'value']);
    const optional = s.node('choose', { optional: true }, { options: ['甲'] });
    expect(nodeDefinition(optional, s.graph, s.document).outputs.map(port => port.id)).toEqual(['chosen', 'skipped', 'next', 'value']);
    // 「可选」必须是个开关：写成别的类型在节点定义这一步就点名。
    optional.config.optional = 'yes' as never;
    expect(() => nodeDefinition(optional, s.graph, s.document)).toThrow('开关配置必须为布尔值');
    // 把「可选」关回去，挂在「已选择 / 未选择」上的线在编译期点名（端口不存在），不当成没事发生。
    optional.config.optional = false;
    s.edge(s.graph.nodes[0], 'next', plain, 'in', 'exec');
    s.edge(optional, 'chosen', s.node('action:log', {}, { text: 'x' }), 'in', 'exec');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(diagnostic => diagnostic.severity === 'error' && diagnostic.message.includes('不存在的端口'))).toBe(true);
  });
  it('gives the 玩家选择 and 选择唯一或询问玩家 an optional 操作者 port and hands the choice to that player (操作者)', () => {
    // 真人 2026-12-15：两颗节点都带可选的「操作者」输入——接了就把选择交给那位玩家
    // （pending 挂在他身上、只有他提交得动）；没接＝效果拥有者（旧作品全是这一档）。
    const chooser = nodeDefinitions.find(node => node.type === 'choose');
    expect(chooser?.inputs.map(port => port.id)).toEqual(['in', 'options', 'operator']);
    const kit = nodeDefinitions.find(node => node.type === 'kit:chooseOrOnly');
    expect(kit?.inputs.map(port => port.id)).toEqual(['in', 'list', 'operator']);
    // 端口是可选玩家：没接线时默认空值，旧作品照读。
    expect(chooser?.inputs.find(port => port.id === 'operator')?.type).toEqual(t.optional(t.object('player')));
    expect(kit?.inputs.find(port => port.id === 'operator')?.type).toEqual(t.optional(t.object('player')));

    const s = setup(2);
    const operator = s.node('lookup', { object: 'player' }, { id: 'u1' });
    const pick = s.node('choose', { label: '选一个' }, { options: ['甲', '乙'] });
    s.edge(s.graph.nodes[0], 'next', pick, 'in', 'exec');
    s.edge(operator, 'value', pick, 'operator');
    const waiting = s.run();
    expect(waiting.trace.waiting).toBe(true);
    expect(waiting.state.pending?.actor).toBe('u1');
    // 效果拥有者提交被拦，操作者提交得动。
    expect(() => applyCommand(waiting.state, 'u0', { id: 'op-g-u0', choiceId: waiting.state.pending!.id, value: '甲' })).toThrow('还没有轮到你');
    const done = applyCommand(waiting.state, 'u1', { id: 'op-g-u1', choiceId: waiting.state.pending!.id, value: waiting.state.pending!.options[0].value });
    expect(done.pending).toBeUndefined();
    // 没接操作者＝效果拥有者（旧口径）。
    const s2 = setup(2);
    const plain = s2.node('choose', {}, { options: ['甲'] });
    s2.edge(s2.graph.nodes[0], 'next', plain, 'in', 'exec');
    expect(s2.run().state.pending?.actor).toBe('u0');
    // 「选择唯一或询问玩家」多项那一路同样把操作者交下去（单项那一路不问人，操作者无关）。
    const s3 = setup(2);
    const kitNode = s3.node('kit:chooseOrOnly', { label: '选一个' }, { list: ['甲', '乙'] });
    const kitOperator = s3.node('lookup', { object: 'player' }, { id: 'u1' });
    s3.edge(s3.graph.nodes[0], 'next', kitNode, 'in', 'exec');
    s3.edge(kitOperator, 'value', kitNode, 'operator');
    const kitWaiting = s3.run();
    expect(kitWaiting.trace.waiting).toBe(true);
    expect(kitWaiting.state.pending?.actor).toBe('u1');
    const kitDone = applyCommand(kitWaiting.state, 'u1', { id: 'op-g-kit', choiceId: kitWaiting.state.pending!.id, value: kitWaiting.state.pending!.options[0].value });
    expect(kitDone.pending).toBeUndefined();
  });
  // FB-149：「玩家选择（多选）」与「公开列表（多选）」——返回值是列表，下限 / 上限决定挑几项。
  it('registers the two multi-select choose nodes with 下限 / 上限 ports and a list 结果 (FB-149)', () => {
    const many = nodeDefinitions.find(node => node.type === 'chooseMany');
    expect(many?.inputs.map(port => port.id)).toEqual(['in', 'options', 'min', 'max', 'operator']);
    expect(many?.outputs.map(port => port.id)).toEqual(['next', 'value']);
    expect(many?.inputs.find(port => port.id === 'min')?.default).toBe(1);
    expect(many?.inputs.find(port => port.id === 'max')?.default).toBe(256);
    expect(many?.inputs.find(port => port.id === 'operator')?.type).toEqual(t.optional(t.object('player')));
    const publicMany = nodeDefinitions.find(node => node.type === 'choosePublicMany');
    expect(publicMany?.inputs.map(port => port.id)).toEqual(['in', 'options', 'min', 'max', 'target']);
    expect(publicMany?.outputs.map(port => port.id)).toEqual(['next', 'value']);
    // 没有「可选」那颗勾选框，也没有已选择 / 未选择分支端口——只有「然后」与「结果」。
    const s = setup();
    const chooser = s.node('chooseMany', {}, { options: ['甲', '乙'] });
    expect(nodeDefinition(chooser, s.graph, s.document).outputs.map(port => port.id)).toEqual(['next', 'value']);
    expect(nodeDefinition(chooser, s.graph, s.document).config?.optional).toBeUndefined();
  });
  it('routes a 玩家选择（多选）into a list, honouring the count bounds and the 下限 0 skip (FB-149)', () => {
    const wire = (s: ReturnType<typeof setup>, values: Record<string, Value> = {}) => {
      s.document.variables.push({ id: 'picked', name: '多选结果', type: t.list(t.any), scope: 'memory', default: [] });
      const chooser = s.node('chooseMany', { label: '挑几个' }, { options: ['甲', '乙', '丙'], ...values });
      const store = s.node('setVariable', { variableId: 'picked' });
      s.edge(s.graph.nodes[0], 'next', chooser, 'in', 'exec');
      s.edge(chooser, 'next', store, 'in', 'exec');
      s.edge(chooser, 'value', store, 'value');
      return chooser;
    };
    const s = setup(); wire(s);
    // 缺省下限 1 / 上限 256 → 夹到 [1, 3]；pending 带 multi（界面据此给多选弹窗）。
    const waiting = s.run();
    expect(waiting.trace.waiting).toBe(true);
    expect(waiting.state.pending?.multi).toEqual({ min: 1, max: 3 });
    // 选两项：结果是列表、按清单顺序排（不按提交顺序）。
    const done = applyCommand(waiting.state, 'u0', { id: 'm-many', choiceId: waiting.state.pending!.id, value: CHOICE_SKIP_VALUE, values: ['丙', '甲'] });
    expect(done.pending).toBeUndefined();
    expect(done.memory['test-graph:u0'].picked).toEqual(['甲', '丙']);
    // 下限 1 时空选不合法。
    expect(() => applyCommand(waiting.state, 'u0', { id: 'm-empty', choiceId: waiting.state.pending!.id, value: CHOICE_SKIP_VALUE, values: [] })).toThrow('不是一个合法选项');
    // 上限 2 时选三项不合法。
    const s2 = setup(); wire(s2, { max: 2 });
    const waiting2 = s2.run();
    expect(waiting2.state.pending?.multi).toEqual({ min: 1, max: 2 });
    expect(() => applyCommand(waiting2.state, 'u0', { id: 'm-over', choiceId: waiting2.state.pending!.id, value: CHOICE_SKIP_VALUE, values: ['甲', '乙', '丙'] })).toThrow('不是一个合法选项');
    // 下限 0：「不选择」（空选）合法、结果是空列表，并留一条跳过日志。
    const s3 = setup(); wire(s3, { min: 0 });
    const waiting3 = s3.run();
    expect(waiting3.state.pending?.multi).toEqual({ min: 0, max: 3 });
    const skipped = applyCommand(waiting3.state, 'u0', { id: 'm-skip', choiceId: waiting3.state.pending!.id, value: CHOICE_SKIP_VALUE, values: [] });
    expect(skipped.memory['test-graph:u0'].picked).toEqual([]);
    expect(skipped.events.some(event => event.text.includes('没有选择任何选项'))).toBe(true);
    // 一次喂好答案（沙盒 / 测试那条通道）同样走得通：挂起前就把两项选掉。
    const s4 = setup(); wire(s4, { min: 2 });
    const answered = s4.run([JSON.stringify(['甲', '乙'])]);
    expect(answered.trace.error).toBeUndefined();
    expect(answered.state.memory['test-graph:u0'].picked).toEqual(['甲', '乙']);
  });
  it('gives a 展示列表 one 然后 exit, only names the missing 选项 port and waits for the 确认 (展示列表)', () => {
    // 「展示列表」（真人 2026-12-12）：节点只有「然后」一个出口，没有「结果」；
    // 「选项」端口照旧必填——没接在图检查里按「缺少输入」当场点名；
    // DEV-212（真人 2026-12-16）：「玩家」端口改可选（可选玩家、默认空值，与「操作者」同档），
    // 没接不再点名——默认效果拥有者来看。
    const bare = setup();
    const shape = bare.node('displayList', { label: '看看' }, {});
    expect(nodeDefinition(shape, bare.graph, bare.document).outputs.map(port => port.id)).toEqual(['next']);
    const targetPort = nodeDefinitions.find(node => node.type === 'displayList')?.inputs.find(port => port.id === 'target');
    expect(targetPort?.type).toEqual(t.optional(t.object('player')));
    bare.edge(bare.graph.nodes[0], 'next', shape, 'in', 'exec');
    expect(compileEffectGraph(bare.document, bare.definition).diagnostics.some(diagnostic => diagnostic.severity === 'error' && diagnostic.message.includes('缺少输入：选项'))).toBe(true);
    expect(compileEffectGraph(bare.document, bare.definition).diagnostics.some(diagnostic => diagnostic.severity === 'error' && diagnostic.message.includes('缺少输入：玩家'))).toBe(false);
    // 接好之后：挂起等指定的那一位按「确认」（跳过哨兵），确认后走「然后」，日志留一条。
    const s = setup();
    const list = s.node('displayList', { label: '看看' }, { options: ['甲', '乙'] });
    const after = s.node('action:log', {}, { text: '确认后走到' });
    s.edge(s.graph.nodes[0], 'next', list, 'in', 'exec');
    s.edge(s.graph.nodes[0], 'self', list, 'target');
    s.edge(list, 'next', after, 'in', 'exec');
    const waiting = s.run();
    expect(waiting.trace.waiting).toBe(true);
    expect(waiting.state.pending?.displayOnly).toBe(true);
    expect(waiting.state.pending?.actor).toBe('u0');
    const done = applyCommand(waiting.state, 'u0', { id: 'dl-confirm', choiceId: waiting.state.pending!.id, value: CHOICE_SKIP_VALUE });
    expect(done.pending).toBeUndefined();
    const texts = done.events.map(event => event.text);
    expect(texts).toContain('确认后走到');
    expect(texts.some(text => text.includes('确认了展示列表'))).toBe(true);
    // DEV-212：「玩家」没接——默认效果拥有者来看并按「确认」（pending 挂 ctx.self），照旧只认跳过哨兵。
    const s2 = setup();
    const list2 = s2.node('displayList', { label: '看看' }, { options: ['甲', '乙'] });
    const after2 = s2.node('action:log', {}, { text: '确认后走到' });
    s2.edge(s2.graph.nodes[0], 'next', list2, 'in', 'exec');
    s2.edge(list2, 'next', after2, 'in', 'exec');
    const waiting2 = s2.run();
    expect(waiting2.trace.waiting).toBe(true);
    expect(waiting2.state.pending?.displayOnly).toBe(true);
    expect(waiting2.state.pending?.actor).toBe('u0');
    const done2 = applyCommand(waiting2.state, 'u0', { id: 'dl-confirm-self', choiceId: waiting2.state.pending!.id, value: CHOICE_SKIP_VALUE });
    expect(done2.pending).toBeUndefined();
    expect(done2.events.map(event => event.text)).toContain('确认后走到');
  });
  it('rejects incompatible types, control cycles, and data from unexecuted branches', () => {
    const s = setup(), action = s.node('action:damage'), text = s.node('literal', { valueType: 'text' }, { value: 'player' });
    s.edge(s.graph.nodes[0], 'next', action, 'in', 'exec'); s.edge(text, 'value', action, 'target');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.message.includes('类型不兼容'))).toBe(true);
    s.edge(action, 'next', action, 'in', 'exec'); expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => /回连|多个/.test(d.message))).toBe(true);
    const b = setup(), branch = b.node('if'), capture = b.node('capture'), write = b.node('setVariable', { variableId: 'v' });
    b.document.variables.push({ id: 'v', name: 'v', type: t.number, scope: 'memory', default: 0 });
    b.edge(b.graph.nodes[0], 'next', branch, 'in', 'exec'); b.edge(branch, 'then', capture, 'in', 'exec'); b.edge(branch, 'next', write, 'in', 'exec'); b.edge(capture, 'value', write, 'value');
    expect(compileEffectGraph(b.document, b.definition).diagnostics.some(d => d.message.includes('尚未产生'))).toBe(true);
  });
  it('queries card instance relations and transfers the specified card', () => {
    const s = setup(), card = s.state.players[0].hand[0], recipient = s.state.players[1];
    const action = s.node('action:transferCard', {}, { card: ref('card', card.uid), target: ref('player', recipient.id) }); s.edge(s.graph.nodes[0], 'next', action, 'in', 'exec');
    const result = s.run(); expect(result.trace.error).toBeUndefined(); expect(result.state.players[1].hand.some(c => c.uid === card.uid)).toBe(true); expect(result.state.players[0].hand.some(c => c.uid === card.uid)).toBe(false);
    expect(objectProperty(result.state, ref('card', card.uid), 'owner', context(result.state, 'u0'), false)).toEqual(ref('player', recipient.id));
    expect(objectProperty(result.state, ref('card', card.uid), 'definition', context(result.state, 'u0'), false)).toEqual(ref('cardDefinition', card.definitionId));
    // FB-144：「转交指定手牌」这颗节点同样弹一条 cardTransfer 弹窗、留一条日志（与语句路径同档）。
    expect(result.state.events.some(event => (event.presentation as { type?: string } | undefined)?.type === 'cardTransfer')).toBe(true);
  });
  it('treats missing references as optional and queries board relationships', () => {
    const { state } = setup(), ctx = context(state, 'u0');
    expect(lookupObject(state, 'reserve', 'gone', ctx)).toBeNull();
    const panel = state.catalog.maps[state.mapId].panels[0];
    expect(objectProperty(state, ref('panel', panel.id), 'exits', ctx, false)).toEqual(panel.exits.map(id => ref('panel', id)));
    expect(objectProperty(state, ref('game', state.id), 'players', ctx, false)).toHaveLength(4);
  });
  it('supports typed records, field updates, persistent variables and isolated procedure calls', () => {
    const s = setup(); s.document.records.push({ id: 'record', name: '计数', fields: [{ id: 'count', label: '次数', type: t.number, default: 0 }] });
    s.document.variables.push({ id: 'state', name: '状态', type: { kind: 'record', id: 'record' }, scope: 'memory', default: { $record: 'record', fields: { count: 0 } } });
    const record = s.node('record', { recordId: 'record' }, { count: 3 }), update = s.node('updateField', { recordId: 'record', field: 'count' }, { value: 4 }), write = s.node('setVariable', { variableId: 'state' });
    s.edge(record, 'value', update, 'record'); s.edge(update, 'value', write, 'value'); s.edge(s.graph.nodes[0], 'next', write, 'in', 'exec');
    const result = s.run(); expect(result.trace.error).toBeUndefined(); expect(result.state.memory['test-graph:u0'].state).toEqual({ $record: 'record', fields: { count: 4 } });
  });
  it('filters a typed object list using a calculation subgraph', () => {
    const s = setup(), fn = createGraph('function', '仍有生命'); fn.inputs = [{ id: 'who', label: '玩家', type: t.object('player') }]; fn.outputs = [{ id: 'ok', label: '满足', type: t.boolean }];
    const hp = createNode('property'); hp.config = { object: 'player', property: 'hp' }; const compare = createNode('binary'); compare.config.operator = '>'; compare.values.right = 0; const end = createNode('return');
    fn.nodes.push(hp, compare, end); s.document.graphs.push(fn);
    s.edge(fn.nodes[0], 'next', end, 'in', 'exec', fn); s.edge(fn.nodes[0], 'who', hp, 'object', 'data', fn); s.edge(hp, 'value', compare, 'left', 'data', fn); s.edge(compare, 'value', end, 'ok', 'data', fn);
    const game = s.node('context', { key: 'game' }), players = s.node('property', { object: 'game', property: 'players' }), filter = s.node('collection', { operation: 'filter', functionId: fn.id }), capture = s.node('capture');
    s.edge(game, 'value', players, 'object'); s.edge(players, 'value', filter, 'list'); s.edge(filter, 'value', capture, 'value'); s.edge(s.graph.nodes[0], 'next', capture, 'in', 'exec');
    expect(s.run().trace.error).toBeUndefined();
  });
  it('budgets loops and rejects readonly mutations and recursive calls', () => {
    const s = setup(), loop = s.node('while', {}, { condition: true }); s.edge(s.graph.nodes[0], 'next', loop, 'in', 'exec');
    expect(s.run().trace.error).toMatch(/超过/);
    s.graph.kind = 'passive'; s.definition.cardType = 'gift'; const random = s.node('random'); s.edge(loop, 'body', random, 'in', 'exec');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.message.includes('只读'))).toBe(true);
    const fn = createGraph('function', '递归'); const call = createNode('call'); call.config.graphId = fn.id; fn.nodes.push(call); s.document.graphs.push(fn);
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.message.includes('递归'))).toBe(true);
  });
  it('keeps unfinished orphan material but refuses connected missing inputs', () => {
    const s = setup(), damage = s.node('action:damage'); expect(compileEffectGraph(s.document, s.definition).diagnostics.every(d => d.severity === 'warning')).toBe(true);
    s.edge(s.graph.nodes[0], 'next', damage, 'in', 'exec'); expect(() => s.run()).toThrow(/缺少输入/);
  });
  it('consumes and ends the specified reserve instance without affecting siblings', () => {
    const s = setup();
    s.state.catalog.reserves = { reserve: { id: 'reserve', kind: 'reserve', name: '储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'cross', scripts: [] } };
    s.state.reserves = ['a', 'b'].map(id => ({ id, definitionId: 'reserve', owner: 'u0', layers: 3, remaining: 5 }));
    const consume = s.node('action:consumeReserveInstance', { mode: 'layers' }, { reserve: ref('reserve', 'a'), amount: 2 });
    s.edge(s.graph.nodes[0], 'next', consume, 'in', 'exec');
    const result = s.run(); expect(result.trace.error).toBeUndefined(); expect(result.state.reserves!.map(r => r.layers)).toEqual([1, 3]);
    const end = s.node('action:endReserveInstance', {}, { reserve: ref('reserve', 'a') }); s.edge(consume, 'next', end, 'in', 'exec');
    expect(s.run().state.reserves!.map(r => r.id)).toEqual(['b']);
  });
  it('preserves an explicitly empty optional variable and does not initialize memory on reads', () => {
    const s = setup(); s.document.variables.push({ id: 'maybe', name: '可选', type: t.optional(t.number), scope: 'memory', default: 5 });
    const read = s.node('variable', { variableId: 'maybe' }), capture = s.node('capture'); s.edge(s.graph.nodes[0], 'next', capture, 'in', 'exec'); s.edge(read, 'value', capture, 'value');
    expect(s.run().state.memory['test-graph:u0']).toBeUndefined();
    s.state.memory['test-graph:u0'] = { maybe: null };
    const result = s.run(); expect(result.trace.error).toBeUndefined(); expect(result.trace.steps.find(step => step.graph?.nodeId === capture.id && step.graph.outputs)?.graph?.outputs?.value).toBeNull();
  });
  it('opens legacy raw graph files as snapshots and preserves their identifiers in the new format', () => {
    const s = setup(), action = s.node('action:change', { stat: 'stars' }, { target: ref('player', 'u0'), amount: 2 }); s.edge(s.graph.nodes[0], 'next', action, 'in', 'exec');
    const file = decodeGraphFile(JSON.stringify(s.document), 'legacy');
    expect(file).toEqual({ kind: 'snapshot', name: 'legacy', document: s.document });
    expect(decodeGraphFile(encodeGraphFile(file), 'ignored')).toEqual(file);
    expect(() => decodeGraphFile('{"format":"orange-node-graph","version":999}', 'unsupported')).toThrow();
  });
  it('rejects forged number objects and respects effective panel rules', () => {
    const s = setup(); expect(validValue({ invalid: true } as unknown as Value, t.number, s.document)).toBe(false);
    expect(validValue({ $record: 'missing', fields: {} }, t.any, s.document)).toBe(false);
    const ctx = context(s.state, 'u0'), panel = s.state.catalog.maps[s.state.mapId].panels.find(p => !s.state.players.some(player => player.home === p.id))!;
    s.state.panelOverrides[panel.id] = 'bonus'; s.state.chapterOverrides[panel.id] = 'encounter'; s.state.bossActive = true;
    expect(objectProperty(s.state, ref('panel', panel.id), 'type', ctx, false)).toBe('boss');
  });
  it('clones templates with new IDs and extracts a reusable pure graph', () => {
    const s = setup(), literalNode = s.node('literal', { valueType: 'finite' }, { value: 3 }), capture = s.node('capture');
    s.edge(s.graph.nodes[0], 'next', capture, 'in', 'exec'); s.edge(literalNode, 'value', capture, 'value');
    extractSubgraph(s.document, s.graph, new Set([literalNode.id]), '三');
    expect(s.run().trace.error).toBeUndefined();
    const copy = cloneGraphDocument(s.document); expect(copy.graphs[0].id).not.toBe(s.graph.id); expect(compileEffectGraph(copy, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  });
  it('shares functions with inline reserves without dropping their legacy behavior', () => {
    const s = setup(), fn = createGraph('function', '共享函数'); s.document.graphs.push(fn);
    s.definition.effectGraph = s.document;
    s.definition.inlineReserves = [{ id: 'inside', kind: 'reserve', name: '储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [{ event: 'turnStart', body: [{ op: 'log', text: '保留此响应' }] }] }];
    const updated = synchronizeCardLibrary(s.definition, s.document) as CardDefinition;
    expect(updated.inlineReserves![0].effectGraph!.graphs.some(g => g.id === fn.id)).toBe(true);
    expect(requireCompiledGraph(updated.inlineReserves![0].effectGraph!, updated.inlineReserves![0]).scripts[0].body[0]).toMatchObject({ op: 'log', text: '保留此响应' });
  });
  // FB-054：角色也能带卡内储备——主图里的子图 / 结构 / local 变量同样要同步给内层那几份，其余种类原样不动。
  it('keeps a main-only shared subgraph when a reserve page publishes', () => {
    // 主作品没保存的改动（开动态费用生成的费用图等）只存在主作品那份文档里：
    // 储备页发布时不能用储备页那份旧文档把主作品的共享库反写掉。
    const s = setup();
    const fn = createGraph('function', '主作品独有子图'); s.document.graphs.push(fn);
    s.document.records.push({ id: 'rec-main', name: '主作品独有记录', fields: [] });
    s.document.variables.push({ id: 'var-main', name: '主作品独有局部变量', type: t.number, scope: 'local', default: 0 });
    s.definition.effectGraph = s.document;
    s.definition.inlineReserves = [{ id: 'inside', kind: 'reserve', name: '储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } }];
    const reserveDoc = s.definition.inlineReserves[0].effectGraph!;
    const updated = synchronizeCardLibrary(s.definition, reserveDoc) as CardDefinition;
    expect(updated.effectGraph!.graphs.some(g => g.id === fn.id)).toBe(true);
    expect(updated.effectGraph!.records.map(r => r.id)).toContain('rec-main');
    expect(updated.effectGraph!.variables.map(v => v.id)).toContain('var-main');
    expect(updated.inlineReserves![0].effectGraph!.graphs.some(g => g.id === fn.id)).toBe(true);
  });

  it('shares the same library with a character own inline reserves', () => {
    const s = setup(), fn = createGraph('function', '共享函数'); s.document.graphs.push(fn);
    const hero = structuredClone(Object.values(s.state.catalog.characters).find(c => c.role === 'player')!) as CharacterDefinition;
    hero.effectGraph = s.document;
    hero.inlineReserves = [{ id: 'inside-hero', kind: 'reserve', name: '储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [{ event: 'turnStart', body: [{ op: 'log', text: '角色响应' }] }] }];
    const synced = synchronizeCardLibrary(hero, s.document) as CharacterDefinition;
    expect(synced.inlineReserves![0].effectGraph!.graphs.some(g => g.id === fn.id)).toBe(true);
    expect(requireCompiledGraph(synced.inlineReserves![0].effectGraph!, synced.inlineReserves![0]).scripts[0].body[0]).toMatchObject({ op: 'log', text: '角色响应' });
    // 没有这个容器的种类原样返回，不会凭空多出 inlineReserves 字段。
    const stage = structuredClone(s.state.catalog.maps[s.state.mapId]);
    expect(synchronizeCardLibrary(stage, s.document)).toBe(stage);
    expect('inlineReserves' in stage).toBe(false);
    // 节点库这一侧：角色定义也要能读出「卡内储备定义」列表（与卡片定义同一个属性名）。
    expect(objectProperties.character.some(p => p.id === 'inlineReserves')).toBe(true);
    s.state.catalog.characters[synced.id] = synced;
    expect(objectProperty(s.state, ref('character', synced.id), 'inlineReserves', context(s.state, 'u0'), false))
      .toEqual([ref('reserveDefinition', 'inside-hero')]);
  });
  // 真人 2026-11-25：作者实际走的是这条路——在**一份内置储备自己的节点图**里接「授予储备」，储备定义
  // 选同作品的另一份（工坊那块下拉本来就按整件作品列候选）。这一条钉住节点图那条通道：编译无错、
  // 开局那道引用校验放行、运行时真把兄弟姐妹那份挂上单位。改之前红在最后那一关（「不存在或不可引用」）——
  // 节点图里的储备引用保存在 `values.definition`（$ref），静态那道只按整张目录查它存不存在（见 content.ts
  // 那条 `reserveDefinition` 判据，本波没动），所以这条路从来只有运行时拦得住；旧脚本通道那条拦得住的
  // 钉在 tests/advanced-rules.test.ts。
  it('grants a sibling inline reserve through another inline reserve’s own node graph', () => {
    const s = setup();
    const hero = structuredClone(Object.values(s.state.catalog.characters).find(c => c.role === 'player')!) as CharacterDefinition;
    const shield: ReserveDefinition = { id: 'sibling-shield', kind: 'reserve', name: '同作品另一份', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [] };
    const rage: ReserveDefinition = { id: 'sibling-rage', kind: 'reserve', name: '这份内置储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [] };
    const page = createGraph('event', '回合开始后', 'turnStart');
    const grant = createNode('action:grantReserve');
    grant.config = { ...nodeDefinitions.find(n => n.type === 'action:grantReserve')?.config };
    grant.values = { definition: { $ref: 'reserveDefinition', id: shield.id }, duration: 2, layers: 1 };
    page.nodes.push(grant);
    page.edges.push({ id: 'e-self', source: page.nodes[0].id, sourcePort: 'self', target: grant.id, targetPort: 'target', kind: 'data' }, { id: 'e-exec', source: page.nodes[0].id, sourcePort: 'next', target: grant.id, targetPort: 'in', kind: 'exec' });
    const document: EffectGraphDocument = { version: 2, graphs: [page], records: [], variables: [] };
    expect(compileEffectGraph(document, rage).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const compiled = requireCompiledGraph(document, rage);
    const withGraph: ReserveDefinition = { ...rage, effectGraph: document, scripts: compiled.scripts };
    hero.effectGraph = undefined;
    hero.inlineReserves = [withGraph, shield];
    s.state.catalog.characters[hero.id] = hero;
    // 开局那道静态校验（`validateReferences` 只按整件作品遍历，所以这一圈必须按本体算才认得兄弟姐妹）。
    expect(() => validateReferences(s.state.catalog)).not.toThrow();
    const granted = executeEffect(s.state, { sourceId: withGraph.id, hook: 'turnStart', context: context(s.state, 'u0') }, [], true);
    expect(granted.trace.error).toBeUndefined();
    expect(granted.state.reserves?.map(effect => [effect.definitionId, effect.owner, effect.remaining, effect.layers])).toEqual([['sibling-shield', 'u0', 2, 1]]);
  });
  it('requires return values on every possible procedure path', () => {
    const s = setup(), fn = createGraph('procedure', '可能遗漏'); fn.outputs = [{ id: 'value', label: '值', type: t.number }];
    const branch = createNode('if'), returned = createNode('return'); returned.values.value = 1; fn.nodes.push(branch, returned); s.document.graphs.push(fn);
    s.edge(fn.nodes[0], 'next', branch, 'in', 'exec', fn); s.edge(branch, 'then', returned, 'in', 'exec', fn);
    expect(compileEffectGraph(s.document, s.definition).diagnostics.some(d => d.message.includes('每条完成路径'))).toBe(true);
  });
  it('rechecks an effectful loop predicate and does not reuse a previous random result', () => {
    const s = setup(), loop = s.node('while'), random = s.node('random', {}, { min: 0, max: 1 }), compare = s.node('binary', { operator: '==' }, { right: 1 });
    s.edge(s.graph.nodes[0], 'next', loop, 'in', 'exec'); s.edge(loop, 'condition', random, 'in', 'exec'); s.edge(random, 'value', compare, 'left'); s.edge(compare, 'value', loop, 'condition');
    expect(s.run().trace.error).toBeUndefined();
  });
  it('checks a 200-node / 400-connection document within an interactive budget', () => {
    const s = setup(), constant = s.node('literal', { valueType: 'finite' }, { value: 1 });
    const values = Array.from({ length: 98 }, () => { const n = s.node('binary'); s.edge(constant, 'value', n, 'left'); s.edge(constant, 'value', n, 'right'); return n; });
    let previous = s.graph.nodes[0];
    for (let i = 0; i < 100; i++) { const action = s.node(i < 96 ? 'capture' : 'action:damage'); s.edge(previous, 'next', action, 'in', 'exec'); s.edge(values[i % 98], 'value', action, i < 96 ? 'value' : 'amount'); if (i >= 96) s.edge(s.graph.nodes[0], 'self', action, 'target'); previous = action; }
    expect(s.graph.nodes).toHaveLength(200); expect(s.graph.edges).toHaveLength(400);
    const started = performance.now(); expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]); expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe('legacy migration', () => {
  it('round trips sample nodes, preserves rules and produces repeatable documents', () => {
    const original = structuredClone(legacySeeds) as ContentPack, upgraded = upgradePackGraphs(original);
    // 编解码还会把旧作品的 eva 升级为 evd 并补上默认手牌上限，因此按升级后的结果比较。
    // FB-077（真人 2026-11-13 22:14）：round trip 里还多了一条规范化——**玩家角色**身上那条「开局星星」
    // 在载入时被丢掉（野怪与 Boss 那份照旧保留，那一栏在它们身上改名「起始持有星星」）。
    // 所以比较基准也过一遍同样的丢弃，否则这条 diff 只会指向这条有意的变化；下面再正面钉一次。
    const stripPlayerStars = (list: Definition[]) => list.map(item => item.kind === 'character' && item.role === 'player' && 'stars' in item
      ? Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'stars')) as Definition : item);
    const baseline = upgradeLegacyStats(upgraded) as ContentPack;
    const roundTripped = decodePack(encodePack(upgraded));
    expect(roundTripped).toEqual({ ...baseline, definitions: stripPlayerStars(baseline.definitions) });
    const legacyPlayer = original.definitions.find(item => item.kind === 'character' && item.role === 'player') as CharacterDefinition | undefined;
    const nowPlayer = roundTripped.definitions.find(item => item.kind === 'character' && item.role === 'player') as CharacterDefinition | undefined;
    const nowWild = roundTripped.definitions.find(item => item.kind === 'character' && item.role === 'wild') as CharacterDefinition | undefined;
    expect(legacyPlayer && 'stars' in legacyPlayer).toBe(true);
    expect(nowPlayer && 'stars' in nowPlayer).toBe(false);
    expect(typeof nowWild?.stars).toBe('number');
    for (const definition of original.definitions) expect(migrateLegacyEffects(definition).document).toEqual(migrateLegacyEffects(definition).document);
    const s = setup(); const oldCard = original.definitions.find(d => d.id === 'seed-pocket')!;
    const oldState = structuredClone(s.state), newState = structuredClone(s.state);oldState.catalog.cards[oldCard.id]=oldCard as CardDefinition;
    newState.catalog.cards[oldCard.id] = upgraded.definitions.find(d => d.id === oldCard.id) as CardDefinition;
    const activation = { sourceId: oldCard.id, hook: 'onPlay' as const, context: context(s.state, 'u0') };
    const oldResult = executeEffect(oldState, activation), newResult = executeEffect(newState, activation);
    expect(newResult.trace.error).toBeUndefined(); expect(newResult.state.players).toEqual(oldResult.state.players); expect(newResult.state.rng).toBe(oldResult.state.rng); expect(newResult.state.chainSteps).toBe(oldResult.state.chainSteps); expect(newResult.state.events).toEqual(oldResult.state.events);
  });
  it('preserves nested conditions, loop random evaluation, ordering and shared legacy variables', () => {
    const s = setup(); const body: Statement[] = [{ op: 'set', name: 'i', value: literal(0) }, { op: 'while', condition: { op: 'binary', operator: '<', left: { op: 'variable', name: 'i' }, right: { op: 'random', min: literal(2), max: literal(5) } }, body: [
      { op: 'change', target: self, stat: 'stars', amount: { op: 'random', min: literal(1), max: literal(3) } }, { op: 'set', name: 'i', value: { op: 'binary', operator: '+', left: { op: 'variable', name: 'i' }, right: literal(1) } },
    ] }];
    delete s.definition.effectGraph; s.definition.scripts = [{ event: 'onPlay', body }, { event: 'onPlay', body: [{ op: 'remember', name: 'iterations', value: { op: 'variable', name: 'i' } }] }];
    s.state.catalog.cards[s.definition.id] = s.definition;
    const activation = { sourceId: s.definition.id, hook: 'onPlay' as const, context: context(s.state, 'u0') }, old = executeEffect(s.state, activation);
    const upgraded = upgradePackGraphs({ format: 'orange-forge', version: 1, name: 'test', definitions: [s.definition] }).definitions[0];
    s.state.catalog.cards[s.definition.id] = upgraded as CardDefinition;
    const result = executeEffect(s.state, activation); expect(result.trace.error).toBeUndefined(); expect(result.state.players).toEqual(old.state.players); expect(result.state.rng).toEqual(old.state.rng); expect(result.state.memory).toEqual(old.state.memory); expect(result.state.chainSteps).toEqual(old.state.chainSteps);
  });
  it('recompiles at the trust boundary and ignores a forged execution cache', () => {
    const s = setup(); s.definition.effectGraph = s.document; s.definition.scripts = [{ event: 'onPlay', body: [{ op: 'log', text: 'forged' }] }];
    const pack = validatePack({ format: 'orange-forge', version: 2, name: 'test', definitions: [s.definition] });
    expect(JSON.stringify(pack.definitions[0].scripts)).not.toContain('forged');
  });
});


describe('convenience graph integration', () => {
  it('shares random outputs, repeats only on execution and replays waiting choices', () => {
    const s = setup();
    s.document.variables.push({ id: 'sum', name: 'sum', type: t.number, scope: 'memory', default: 0 });
    const repeat = s.node('repeat', {}, { count: 2 }), random = s.node('kit:randomItem', {}, { list: [1, 2, 3] });
    const increment = s.node('kit:increment', { variableId: 'sum' }), second = s.node('kit:increment', { variableId: 'sum' });
    s.edge(s.graph.nodes[0], 'next', repeat, 'in', 'exec'); s.edge(repeat, 'body', random, 'in', 'exec');
    s.edge(random, 'next', increment, 'in', 'exec'); s.edge(increment, 'next', second, 'in', 'exec');
    s.edge(random, 'value', increment, 'amount'); s.edge(random, 'value', second, 'amount');
    const baseline = s.run(); expect(baseline.trace.error).toBeUndefined();
    const choice = s.node('kit:chooseOrOnly', {}, { list: [10, 20] }); s.edge(repeat, 'next', choice, 'in', 'exec');
    const waiting = s.run(); expect(waiting.trace.waiting).toBe(true); expect(waiting.state.rng).toBe(baseline.state.rng); expect(waiting.state.memory).toEqual(baseline.state.memory);
    const resumed = s.run([waiting.state.pending!.options[0].value]); expect(resumed.trace.error).toBeUndefined(); expect(resumed.state.rng).toBe(baseline.state.rng); expect(resumed.state.memory).toEqual(baseline.state.memory);
    const other = setup();
    const randomOnce = other.node('random', {}, { min: 0, max: 2 }), randomTwice = other.node('random', {}, { min: 0, max: 2 });
    other.edge(other.graph.nodes[0], 'next', randomOnce, 'in', 'exec'); other.edge(randomOnce, 'next', randomTwice, 'in', 'exec');
    expect(baseline.state.rng).toBe(other.run().state.rng);
  });
  it('restricts guarded payloads to their successful branch, including indirect consumers', () => {
    const s = setup(), guard = s.node('kit:whenPresent', {}, { value: ref('player', 'u0') }), damage = s.node('action:damage', {}, { amount: 1 });
    s.edge(s.graph.nodes[0], 'next', guard, 'in', 'exec'); s.edge(guard, 'then', damage, 'in', 'exec');
    s.edge(guard, 'value', damage, 'target'); expect(s.run().trace.error).toBeUndefined();
    s.graph.edges.find(e => e.kind === 'exec' && e.source === guard.id)!.sourcePort = 'next';
    expect(() => s.run()).toThrow(/有值分支/);
    const reroute = s.node('reroute'); s.graph.edges.find(e => e.kind === 'data' && e.source === guard.id)!.target = reroute.id;
    s.graph.edges.find(e => e.kind === 'data' && e.source === guard.id)!.targetPort = 'value'; s.edge(reroute, 'value', damage, 'target');
    expect(() => s.run()).toThrow(/有值分支/);
  });
  it('executes multiway branches and completion in sequence with bounded loops', () => {
    const s = setup(), branch = s.node('kit:rangeSwitch', {}, { value: 4 });
    const reward = s.node('action:change', { stat: 'stars' }, { target: ref('player', 'u0'), amount: 3 });
    const after = s.node('action:change', { stat: 'stars' }, { target: ref('player', 'u0'), amount: 2 });
    s.edge(s.graph.nodes[0], 'next', branch, 'in', 'exec'); s.edge(branch, 'case1', reward, 'in', 'exec'); s.edge(branch, 'next', after, 'in', 'exec');
    const result = s.run(); expect(result.trace.error).toBeUndefined(); expect(result.state.players[0].stars).toBe(Number(s.state.players[0].stars) + 5);
    branch.config.ranges = 'invalid'; expect(() => s.run()).toThrow(/分支/);
    branch.config.ranges = []; s.graph.edges = s.graph.edges.filter(e => e.source !== branch.id || e.sourcePort === 'next'); expect(s.run().trace.error).toBeUndefined();
    const repeat = s.node('repeat', {}, { count: 10001 }), counter = s.node('kit:increment', { variableId: 'n' });
    s.document.variables.push({ id: 'n', name: 'n', type: t.number, scope: 'local', default: 0 });
    s.edge(after, 'next', repeat, 'in', 'exec'); s.edge(repeat, 'body', counter, 'in', 'exec');
    expect(s.run().trace.error).toMatch(/预算|步|10000|10,000/);
  });
  it('calls typed predicates and detects recursive predicate graphs', () => {
    const s = setup(), fn = createGraph('function', '大于一'); fn.inputs = [{ id: 'item', label: '项目', type: t.number }]; fn.outputs = [{ id: 'yes', label: '满足', type: t.boolean }]; s.document.graphs.push(fn);
    const test = createNode('binary'); test.config.operator = '>'; test.values.right = 1;
    const ret = createNode('return'); fn.nodes.push(test, ret);
    s.edge(fn.nodes[0], 'next', ret, 'in', 'exec', fn); s.edge(fn.nodes[0], 'item', test, 'left', 'data', fn); s.edge(test, 'value', ret, 'yes', 'data', fn);
    const partition = s.node('kit:partition', { functionId: fn.id }, { list: [1, 2, 3] }), capture = s.node('capture');
    s.edge(s.graph.nodes[0], 'next', capture, 'in', 'exec'); s.edge(partition, 'matching', capture, 'value'); expect(s.run().trace.error).toBeUndefined();
    const recursion = createNode('kit:quantify'); recursion.config.functionId = fn.id; recursion.values.list = [1]; fn.nodes.push(recursion);
    expect(() => s.run()).toThrow(/递归/);
  });
  it('inserts a new element at the given position, appending by default (DEV-209 kit:insert)', () => {
    const s = setup();
    const spec = nodeDefinitions.find(node => node.type === 'kit:insert');
    expect(spec?.category).toBe('列表/整理');
    expect(spec?.inputs.map(port => port.id)).toEqual(['list', 'item', 'index']);
    const index = spec?.inputs.find(port => port.id === 'index');
    expect(index?.type).toEqual(t.optional(t.finite)); expect(index?.default).toBeNull();
    expect(spec?.outputs.map(port => port.id)).toEqual(['value']);
    // 一颗探针接一段执行链（entry 的 next 只能进一条线），逐档核对「结果」里的新列表。
    let cursor = s.graph.nodes[0];
    const inserted = (values: Record<string, Value>) => {
      const node = s.node('kit:insert', {}, values), capture = s.node('capture');
      s.edge(node, 'value', capture, 'value'); s.edge(cursor, 'next', capture, 'in', 'exec'); cursor = capture;
      const result = s.run(); expect(result.trace.error).toBeUndefined();
      return result.trace.steps.find(step => step.graph?.nodeId === node.id && step.graph.outputs)?.graph?.outputs?.value;
    };
    expect(inserted({ list: ['a', 'b', 'c'], item: 'x', index: 1 })).toEqual(['a', 'x', 'b', 'c']);
    expect(inserted({ list: ['a', 'b', 'c'], item: 'x' })).toEqual(['a', 'b', 'c', 'x']); // 不接「索引」＝加入尾部
    expect(inserted({ list: [], item: 'x' })).toEqual(['x']); // 空列表＝新列表只有它
    expect(inserted({ list: ['a'], item: 'x', index: 99 })).toEqual(['a', 'x']); // 越界夹取到尾部
    expect(inserted({ list: ['a'], item: 'x', index: -3 })).toEqual(['x', 'a']); // 负数夹取到首部
    // 输出列表的类型跟着输入走（接得到的下游端口按原项目类型算）。
    const typed = setup(), game = typed.node('context', { key: 'game' }), players = typed.node('property', { object: 'game', property: 'players' });
    const insert = typed.node('kit:insert', {}, { item: ref('card', 'seed-pocket') });
    typed.edge(game, 'value', players, 'object'); typed.edge(players, 'value', insert, 'list');
    expect(outputType(insert, 'value', typed.graph, typed.document)).toEqual(t.list(t.object('player')));
  });
  it('pops a notice from a native graph and keeps it legal inside in-hand record graphs (FB-032)', () => {
    const s = setup();
    const notice = s.node('action:notice', {}, { text: '这里会弹一次提示' });
    s.edge(s.graph.nodes[0], 'next', notice, 'in', 'exec');
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    const cues = result.state.events.filter(event => (event.presentation as { type?: string } | undefined)?.type === 'notice');
    expect(cues).toHaveLength(1);
    expect(cues[0].presentation).toMatchObject({ type: 'notice', actor: 'u0', text: '这里会弹一次提示' });
    // 普通卡片的「在手记录」图里同样放行：它和「记录消息」都不改状态（换成治疗就该报只读错）。
    const catalog = toCatalog(samplePack());
    const record = createGraph('event', '受伤记录', 'onDamage');
    const document: EffectGraphDocument = { version: 2, graphs: [record], records: [], variables: [] };
    const note = createNode('action:notice'); note.values.text = '受伤了'; record.nodes.push(note);
    const entry = record.nodes.find(n => n.type === 'entry')!;
    record.edges.push({ id: 'e-notice', source: entry.id, sourcePort: 'next', target: note.id, targetPort: 'in', kind: 'exec' });
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-notice-record', name: '提示记录', scripts: [], effectGraph: document };
    expect(compileEffectGraph(document, definition).diagnostics.filter(d => d.severity === 'error').map(d => d.message)).toEqual([]);
    const heal = createNode('action:heal'); heal.values.amount = 1; record.nodes.push(heal);
    record.edges.push({ id: 'e-notice-tail', source: note.id, sourcePort: 'next', target: heal.id, targetPort: 'in', kind: 'exec' });
    expect(compileEffectGraph(document, definition).diagnostics.some(d => d.severity === 'error' && /在手记录图只能记录或标记/.test(d.message))).toBe(true);
  });
  it('compiles in-hand record graphs on standard events and keeps GIFT cards full-power (FB-020)', () => {
    const catalog = toCatalog(samplePack());
    const graph = createGraph('event', '受伤记录', 'onDamage');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [{ id: 'rec1', name: '计数', fields: [{ id: 'n', label: '次数', type: t.number, default: 0 }] }], variables: [{ id: 'v-count', name: '受伤次数', type: t.number, scope: 'card', default: 0 }] };
    // 合法：读变量、写卡片记录变量、设置标记。
    const count = (() => { const n = createNode('variable'); n.config.variableId = 'v-count'; graph.nodes.push(n); return n; })();
    const one = (() => { const n = createNode('literal'); n.config.valueType = 'number'; n.values.value = 1; graph.nodes.push(n); return n; })();
    const plus = (() => { const n = createNode('binary'); n.config.operator = '+'; graph.nodes.push(n); return n; })();
    const write = (() => { const n = createNode('setVariable'); n.config.variableId = 'v-count'; graph.nodes.push(n); return n; })();
    const marker = (() => { const n = createNode('action:setMarker'); n.values.value = '累计受伤'; graph.nodes.push(n); return n; })();
    let eid = 0;
    const edge = (from: GraphNode, fromPort: string, to: GraphNode, toPort: string, kind: 'data' | 'exec' = 'data') => graph.edges.push({ id: `e-${eid++}`, source: from.id, sourcePort: fromPort, target: to.id, targetPort: toPort, kind });
    const entry = graph.nodes.find(n => n.type === 'entry')!;
    edge(count, 'value', plus, 'left'); edge(one, 'value', plus, 'right');
    edge(entry, 'next', write, 'in', 'exec');
    edge(plus, 'value', write, 'value');
    edge(write, 'next', marker, 'in', 'exec');
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-hand', name: '在手记录', scripts: [], effectGraph: document };
    expect(definition.cardType).not.toBe('gift');
    expect(definition.cardType).not.toBe('banner');
    const compiled = compileEffectGraph(document, definition);
    expect(compiled.diagnostics.filter(d => d.severity === 'error').map(d => d.message)).toEqual([]);
    expect(compiled.scripts.some(s => s.event === 'onDamage')).toBe(true);
    // 普通卡片的手牌记录图里放改变状态的节点（造成伤害）：编译期直接报错。
    const heal = (() => { const n = createNode('action:heal'); n.values.amount = 2; graph.nodes.push(n); return n; })();
    edge(marker, 'next', heal, 'in', 'exec');
    const strict = compileEffectGraph(document, definition);
    expect(strict.diagnostics.some(d => d.severity === 'error' && /在手记录图只能记录或标记/.test(d.message))).toBe(true);
    // GIFT / BANNER 属"持续卡"，同一张带改状态节点的图不受只读限制（仍按持续光环全功率执行）。
    const giftDefinition: CardDefinition = { ...definition, cardType: 'gift' };
    expect(compileEffectGraph(document, giftDefinition).diagnostics.some(d => d.severity === 'error' && /在手记录图/.test(d.message))).toBe(false);
  });
  it('uses per-graph trigger location for banner and field cards', () => {
    const catalog = toCatalog(samplePack());
    const graph = createGraph('event', '手牌受伤记录', 'onDamage');
    graph.triggerLocation = 'hand';
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const marker = createNode('action:setMarker'); marker.values.value = '手牌标记'; graph.nodes.push(marker);
    const entry = graph.nodes.find(node => node.type === 'entry')!;
    graph.edges.push({ id: 'e-marker', source: entry.id, sourcePort: 'next', target: marker.id, targetPort: 'in', kind: 'exec' });
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-trigger-location', name: '触发位置', cardType: 'banner', scripts: [], effectGraph: document };
    const errors = (target: CardDefinition) => compileEffectGraph(target.effectGraph!, target).diagnostics.filter(issue => issue.severity === 'error').map(issue => issue.message);
    expect(errors(definition)).toEqual([]);
    const heal = createNode('action:heal'); heal.values.amount = 1; graph.nodes.push(heal);
    graph.edges.push(
      { id: 'e-heal', source: marker.id, sourcePort: 'next', target: heal.id, targetPort: 'in', kind: 'exec' },
      { id: 'e-heal-target', source: entry.id, sourcePort: 'self', target: heal.id, targetPort: 'target', kind: 'data' },
    );
    expect(errors(definition).some(message => /在手记录图只能记录或标记/.test(message))).toBe(true);
    expect(errors({ ...definition, cardType: 'field' }).some(message => /在手记录图只能记录或标记/.test(message))).toBe(true);
    const legacyGraph = { ...graph }; delete legacyGraph.triggerLocation;
    const legacyDocument = { ...document, graphs: [legacyGraph] };
    expect(errors({ ...definition, effectGraph: legacyDocument }).some(message => /在手记录图只能记录或标记/.test(message))).toBe(false);
  });

  it('allows one hand and one field graph for the same banner or field event', () => {
    const catalog = toCatalog(samplePack());
    const hand = createGraph('event', '手牌响应', 'onDamage'); hand.triggerLocation = 'hand';
    const field = createGraph('event', '场上响应', 'onDamage'); field.triggerLocation = 'field';
    const document: EffectGraphDocument = { version: 2, graphs: [hand, field], records: [], variables: [] };
    const banner: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-multiple-event-graphs', name: '多图事件', cardType: 'banner', scripts: [], effectGraph: document };
    const compiled = compileEffectGraph(document, banner);
    expect(compiled.diagnostics.filter(issue => issue.severity === 'error')).toEqual([]);
    expect(compiled.scripts.filter(script => script.event === 'onDamage')).toHaveLength(2);
    const duplicateHand = createGraph('event', '重复手牌响应', 'onDamage'); duplicateHand.triggerLocation = 'hand';
    const duplicateDocument = { ...document, graphs: [hand, field, duplicateHand] };
    expect(compileEffectGraph(duplicateDocument, banner).diagnostics.some(issue => /同一触发位置/.test(issue.message))).toBe(true);
    expect(compileEffectGraph(document, { ...banner, cardType: 'boost' }).diagnostics.some(issue => /同一种事件只能有一张主图/.test(issue.message))).toBe(true);
  });

  // DEV-75（真人 2026-11-19 02:18）：新增事件入口「获得此卡时」（`onAcquire`）。
  // 编译期这一层要钉四件事：卡片本体能用（且入口带上那四颗参数端口）、别的作品种类都不能用、
  // 卡片这条仍按「在手只读记录」限制、旗帜卡这一条也只读而 GIFT 照旧全功率。
  it('offers 获得此卡时 to card works only and keeps it a read-only record graph (DEV-75)', () => {
    const catalog = toCatalog(samplePack());
    const graph = createGraph('event', '获得此卡时', 'onAcquire');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const marker = createNode('action:setMarker'); marker.values.value = '我刚到手'; graph.nodes.push(marker);
    const entry = graph.nodes.find(n => n.type === 'entry')!;
    graph.edges.push({ id: 'e-marker', source: entry.id, sourcePort: 'next', target: marker.id, targetPort: 'in', kind: 'exec' });
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-acquire', name: '到手标记', scripts: [], effectGraph: document };
    const errors = (doc: EffectGraphDocument, target: Definition) => compileEffectGraph(doc, target).diagnostics.filter(d => d.severity === 'error').map(d => d.message);
    expect(errors(document, definition)).toEqual([]);
    expect(compileEffectGraph(document, definition).scripts.some(script => script.event === 'onAcquire')).toBe(true);
    // 入口上多出来的四颗参数端口：这张卡自己（作品与实例）＋ 让它的到手的人 ＋ 进手方式。
    const ports = nodeDefinition(entry, graph, document).outputs.map(port => [port.id, port.label]);
    expect(ports.map(([id]) => id)).toEqual(['next', 'self', 'game', 'event', 'eventActor', 'eventCard', 'eventCardUid', 'eventMethod']);
    expect(ports.find(([id]) => id === 'eventActor')?.[1]).toBe('让这张卡进手的人');
    expect(ports.find(([id]) => id === 'eventCard')?.[1]).toBe('此卡的作品 ID');
    expect(ports.find(([id]) => id === 'eventCardUid')?.[1]).toBe('此卡的实例 ID');
    // 角色、地图与卡内储备都不认这条：它们没有「这一张卡片实例」可绑（真人 11-19 定的口径）。
    const others: Definition[] = [
      { ...catalog.characters['seed-wanderer'], id: 'test-acquire-char', effectGraph: document },
      { ...catalog.maps['seed-orbit'], id: 'test-acquire-map', effectGraph: document },
      { ...catalog.cards['seed-brave'].inlineReserves![0], id: 'test-acquire-reserve', effectGraph: document },
    ];
    for (const other of others) {
      expect(errors(document, other).some(message => message.includes('此作品不支持该事件入口')), `${other.kind} ${other.id}`).toBe(true);
    }
    // 普通卡片这条与其余标准事件同样只读：图里接一颗改状态的节点，编译期当场点名。
    const heal = createNode('action:heal'); heal.values.amount = 1; graph.nodes.push(heal);
    graph.edges.push({ id: 'e-heal', source: marker.id, sourcePort: 'next', target: heal.id, targetPort: 'in', kind: 'exec' });
    expect(errors(document, definition).some(message => /在手记录图只能记录或标记/.test(message))).toBe(true);
    // 旗帜卡这一条能听见，但也只能记（FB-062 那条「旗子没插到地图上就别改状态」不因这一波放开）。
    expect(errors(document, { ...definition, cardType: 'banner' } as CardDefinition).some(message => /在手记录图只能记录或标记/.test(message))).toBe(true);
    // GIFT 是持续卡，这条照旧全功率，不受只读限制。
    expect(errors(document, { ...definition, cardType: 'gift' } as CardDefinition).some(message => /在手记录图/.test(message))).toBe(false);
    // 这条入口的只读口径是一张共享的表（`shared/effectRoots.ts` 的 isRecordOnlyEvent）：编译器、引擎派发
    // 与共享子图调用检查三处都读它，所以在这里一次点齐，免得界面放行、跑起来才报「在手记录图只能记录或标记」。
    expect([
      isRecordOnlyEvent(definition, 'onAcquire'), isRecordOnlyEvent(definition, 'onPlay'), isRecordOnlyEvent(definition, 'onDamage'),
      isRecordOnlyEvent({ ...definition, cardType: 'banner' } as CardDefinition, 'onAcquire'),
      isRecordOnlyEvent({ ...definition, cardType: 'banner' } as CardDefinition, 'onDamage'),
      isRecordOnlyEvent({ ...definition, cardType: 'gift' } as CardDefinition, 'onAcquire'),
      isRecordOnlyEvent({ ...definition, cardType: 'gift' } as CardDefinition, 'onDamage'),
      // FB-143：场地卡在手 onAcquire 只读；其余事件展开场地后才全功率生效（isRecordOnlyEvent 返回 false）。
      isRecordOnlyEvent({ ...definition, cardType: 'field' } as CardDefinition, 'onAcquire'),
      isRecordOnlyEvent({ ...definition, cardType: 'field' } as CardDefinition, 'onDamage'),
      isRecordOnlyEvent({ ...definition, cardType: 'field' } as CardDefinition, 'onPlay'),
    ]).toEqual([true, false, true, true, false, false, false, true, false, false]);
    // 「只有卡片本体能订阅」同样是一张表（acceptsEffectHook）：角色 / 地图 / 储备效果一律否。
    expect([
      acceptsEffectHook(definition, 'onAcquire'),
      acceptsEffectHook(others[0], 'onAcquire'), acceptsEffectHook(others[1], 'onAcquire'), acceptsEffectHook(others[2], 'onAcquire'),
      acceptsEffectHook(definition, 'onDamage'), acceptsEffectHook(others[0], 'onDamage'),
      acceptsEffectHook({ ...definition, cardType: 'field' } as CardDefinition, 'onAcquire'),
      acceptsEffectHook({ ...definition, cardType: 'field' } as CardDefinition, 'onDamage'),
    ]).toEqual([true, false, false, false, true, true, true, true]);
  });

  // DEV-133（真人 2026-11-30）：新增事件入口「获得此效果时」（`onReserveGain`）＋那条区分叠层的事件参数。
  // 编译期这一层钉四件事：储备效果本体能用（独立与卡内同一条口径）、卡片 / 角色 / 地图都不能用、
  // 入口上恰好多出「授予这份效果的人」与「是否为层数叠加」两颗端口（后者是数值，能直接接条件分支）、
  // 这条不受「在手只读记录」那套限制（储备图本来就能改状态）。
  it('offers 获得此效果时 to reserve works only and hands out the stacking flag (DEV-133)', () => {
    const catalog = toCatalog(samplePack());
    const graph = createGraph('event', '获得此效果时', 'onReserveGain');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const entry = graph.nodes.find(node => node.type === 'entry')!;
    // 「只有叠层那次才做」的最小写法：读事件入口那颗参数 → 治疗 1 点（改状态的节点，储备图照常全功率）。
    const heal = createNode('action:heal'); heal.values.amount = 1; graph.nodes.push(heal);
    graph.edges.push({ id: 'e-heal', source: entry.id, sourcePort: 'next', target: heal.id, targetPort: 'in', kind: 'exec' });
    // 治疗的目标接入口的「自己」——这份实例的持有者就是入口的 self，不必从事件参数里另找一个。
    graph.edges.push({ id: 'e-self', source: entry.id, sourcePort: 'self', target: heal.id, targetPort: 'target', kind: 'data' });
    const errors = (doc: EffectGraphDocument, target: Definition) => compileEffectGraph(doc, target).diagnostics.filter(d => d.severity === 'error').map(d => d.message);
    // 卡内储备那份（`kind === 'reserve'`）与独立储备效果同一条口径：都能订阅、编译都干净。
    const inline = catalog.cards['seed-brave'].inlineReserves![0];
    const reserveDefinitions: Definition[] = [
      { ...inline, id: 'test-reserve-gain', effectGraph: document },
      { ...inline, id: 'test-reserve-gain-inline', effectGraph: document },
    ];
    for (const reserve of reserveDefinitions) {
      expect(errors(document, reserve), reserve.id).toEqual([]);
      expect(compileEffectGraph(document, reserve).scripts.some(script => script.event === 'onReserveGain'), reserve.id).toBe(true);
    }
    // 入口上多出来的两颗参数端口：谁给的这次获得 ＋ 是不是叠层刷新（数值，0 新获得／1 叠层）。
    const ports = nodeDefinition(entry, graph, document).outputs.map(port => [port.id, port.label, port.type]);
    expect(ports.map(([id]) => id)).toEqual(['next', 'self', 'game', 'event', 'eventActor', 'eventStacked']);
    expect(ports.find(([id]) => id === 'eventActor')?.[1]).toBe('授予这份效果的人');
    expect(ports.find(([id]) => id === 'eventStacked')?.[1]).toBe('是否为层数叠加');
    expect(ports.find(([id]) => id === 'eventStacked')?.[2]).toEqual(t.number);
    // 「获取属性 → 事件」那边也读得到同一颗（事件对象与入口端口是一套，不是两处各写一遍）。
    expect(objectProperties.event.find(item => item.id === 'eventStacked')?.label).toBe('本次获得是否为层数叠加');
    expect(objectProperties.event.find(item => item.id === 'eventStacked')?.type).toEqual(t.number);
    // 卡片、角色与地图不认这条：它们身上没有「这一份储备实例」可绑（真人 11-30 定的口径）。
    const others: Definition[] = [
      { ...catalog.cards['seed-pocket'], id: 'test-gain-card', effectGraph: document },
      { ...catalog.characters['seed-wanderer'], id: 'test-gain-char', effectGraph: document },
      { ...catalog.maps['seed-orbit'], id: 'test-gain-map', effectGraph: document },
    ];
    for (const other of others) {
      expect(errors(document, other).some(message => message.includes('此作品不支持该事件入口')), `${other.kind} ${other.id}`).toBe(true);
    }
    // 内容校验那一道也只按作品种类放行：卡片带着**订阅了这一条的卡内储备**存得下来（内层那份也是 `kind === 'reserve'`），
    // 而卡片自己挂这一条会被当场拦下（旧作品没有这一条照常通过，四个版本号不动）。
    const host: CardDefinition = { ...catalog.cards['seed-brave'], id: 'test-gain-host', effectGraph: undefined, inlineReserves: [{ ...inline, scripts: [{ event: 'onReserveGain', body: [] }] }] };
    expect(() => validatePack({ format: 'orange-forge', version: 2, name: 'test', definitions: [host] })).not.toThrow();
    const cardOwns: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-gain-card-script', effectGraph: undefined, scripts: [{ event: 'onReserveGain', body: [] }] };
    expect(() => validatePack({ format: 'orange-forge', version: 2, name: 'test', definitions: [cardOwns] })).toThrow(/不允许的效果入口/);
    // 「谁能订阅」与「按不按只读记录跑」两张表都读现成那一份：储备效果这一条能订阅、且全功率（能改状态）。
    expect([
      acceptsEffectHook(reserveDefinitions[0], 'onReserveGain'), acceptsEffectHook(others[0], 'onReserveGain'),
      acceptsEffectHook(others[1], 'onReserveGain'), acceptsEffectHook(others[2], 'onReserveGain'),
      acceptsEffectHook(reserveDefinitions[0], 'onAcquire'), acceptsEffectHook(reserveDefinitions[0], 'onDamage'),
      isRecordOnlyEvent(reserveDefinitions[0], 'onReserveGain'), isRecordOnlyEvent(others[0], 'onAcquire'),
    ]).toEqual([true, false, false, false, false, true, false, true]);
    // 工坊「新建图…」下拉就是这张表过滤一遍：储备效果名下它就是第一条，而卡片那两条不出现。
    const menu = Object.keys(HOOK_LABELS).filter(hook => acceptsEffectHook(reserveDefinitions[0], hook as Hook));
    expect(menu[0]).toBe('onReserveGain');
    expect(menu).not.toContain('onPlay');
    expect(menu).not.toContain('onAcquire');
  });

  // DEV-290（真人 2026-12-30）：新增事件入口「玩家星星变化时」（`onStarsChange`）＋事件参数 `eventStars`。
  // 编译期这一层钉四件事：标准事件作品（卡片 / 角色 / 地图 / 储备）都能用、子图作品不认这条、
  // 入口上恰好多出「星星变化的单位」（单位引用）「星星变化量」（数值，带符号）与「变化后星星」（数值）
  // 三颗端口、「获取属性 → 事件」那一侧读得到同名同类型的 eventStars。
  it('offers 玩家星星变化时 to every standard-event work with the signed delta ports (DEV-290)', () => {
    const catalog = toCatalog(samplePack());
    const graph = createGraph('event', '玩家星星变化时', 'onStarsChange');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const entry = graph.nodes.find(node => node.type === 'entry')!;
    // 「只在加星时治疗」的最小写法：读入口「自己」当目标，治疗 1 点（改状态的节点，标准事件图照常全功率）。
    const heal = createNode('action:heal'); heal.values.amount = 1; graph.nodes.push(heal);
    graph.edges.push({ id: 'e-heal', source: entry.id, sourcePort: 'next', target: heal.id, targetPort: 'in', kind: 'exec' });
    graph.edges.push({ id: 'e-self', source: entry.id, sourcePort: 'self', target: heal.id, targetPort: 'target', kind: 'data' });
    const errors = (doc: EffectGraphDocument, target: Definition) => compileEffectGraph(doc, target).diagnostics.filter(d => d.severity === 'error').map(d => d.message);
    // 卡片用 GIFT（持续卡在手全功率）——普通 boost 卡的事件图按「在手只读记录」跑，改状态的节点会被拦，
    // 那一条既有口径照旧（DEV-205 那批钉过），这里只钉「标准事件作品都认这条入口」。
    const works: Definition[] = [
      { ...catalog.cards['seed-pocket'], id: 'test-stars-card', cardType: 'gift', effectGraph: document },
      { ...catalog.characters['seed-wanderer'], id: 'test-stars-char', effectGraph: document },
      { ...catalog.maps['seed-orbit'], id: 'test-stars-map', effectGraph: document },
      { ...catalog.cards['seed-brave'].inlineReserves![0], id: 'test-stars-reserve', effectGraph: document },
    ];
    for (const work of works) {
      expect(errors(document, work), work.id).toEqual([]);
      expect(compileEffectGraph(document, work).scripts.some(script => script.event === 'onStarsChange'), work.id).toBe(true);
    }
    // 入口上多出来的三颗参数端口：星星变了的那个单位（单位引用）＋带符号的变化量＋变化后的星星（都是数值）。
    const ports = nodeDefinition(entry, graph, document).outputs.map(port => [port.id, port.label, port.type]);
    expect(ports.map(([id]) => id)).toEqual(['next', 'self', 'game', 'event', 'eventActor', 'amount', 'eventStars']);
    expect(ports.find(([id]) => id === 'eventActor')?.[1]).toBe('星星变化的单位');
    expect(ports.find(([id]) => id === 'amount')?.[1]).toBe('星星变化量');
    expect(ports.find(([id]) => id === 'eventStars')?.[1]).toBe('变化后星星');
    // 「事件操作者」与其余对象类参数同档：可空的单位引用（事件没带上时读空值）。
    expect(ports.find(([id]) => id === 'eventActor')?.[2]).toEqual(t.optional(t.object('unit')));
    expect(ports.find(([id]) => id === 'amount')?.[2]).toEqual(t.number);
    expect(ports.find(([id]) => id === 'eventStars')?.[2]).toEqual(t.number);
    // 「获取属性 → 事件」那边也读得到同一颗（事件对象与入口端口是一套，不是两处各写一遍）。
    expect(objectProperties.event.find(item => item.id === 'eventStars')?.label).toBe('变化后的星星');
    expect(objectProperties.event.find(item => item.id === 'eventStars')?.type).toEqual(t.number);
    // 子图作品不认这条（与 onDamage 同口径——标准事件入口对子图一律关闭）。
    const subgraph: Definition = { id: 'test-stars-subgraph', kind: 'subgraph', name: '子图', author: '', description: '', revision: 1, scripts: [], entryGraphId: graph.id, effectGraph: document };
    expect(acceptsEffectHook(subgraph, 'onStarsChange')).toBe(false);
    // 下拉候选：卡片名下这条在（书写顺序＝HOOK_LABELS 顺序，排在最末），子图名下不出现。
    const menu = Object.keys(HOOK_LABELS).filter(hook => acceptsEffectHook(catalog.cards['seed-pocket'], hook as Hook));
    expect(menu).toContain('onStarsChange');
    expect(menu.at(-1)).toBe('onStarsChange');
  });

  it('keeps the card being played resolvable for card-scope records during onPlay (FB-020 复验返工)', () => {
    // 复现真人反馈：在「使用卡片时」的流程里读写「卡片记录」变量，会提示「卡片实例已失效」。
    // 出牌先把卡片移出手牌（生成的卡片连弃牌堆都不进），脚本执行期间这份实例在状态里无处可寻。
    const catalog = toCatalog(samplePack());
    const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }], 42);
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-fb20-play', name: '出牌记录', scripts: [] };
    const graph = createGraph('event', '使用此卡时', 'onPlay');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [{ id: 'v-memo', name: '卡片记录', type: t.number, scope: 'card', default: 0 }] };
    const read = createNode('variable'); read.config.variableId = 'v-memo'; graph.nodes.push(read);
    const one = createNode('literal'); one.config.valueType = 'number'; one.values.value = 1; graph.nodes.push(one);
    const plus = createNode('binary'); plus.config.operator = '+'; graph.nodes.push(plus);
    const write = createNode('setVariable'); write.config.variableId = 'v-memo'; graph.nodes.push(write);
    const entry = graph.nodes.find(n => n.type === 'entry')!;
    let eid = 0;
    const edge = (from: GraphNode, fromPort: string, to: GraphNode, toPort: string, kind: 'data' | 'exec' = 'data') => graph.edges.push({ id: `e-${eid++}`, source: from.id, sourcePort: fromPort, target: to.id, targetPort: toPort, kind });
    edge(read, 'value', plus, 'left'); edge(one, 'value', plus, 'right');
    edge(entry, 'next', write, 'in', 'exec'); edge(plus, 'value', write, 'value');
    expect(compileEffectGraph(document, definition).diagnostics.filter(d => d.severity === 'error').map(d => d.message)).toEqual([]);
    state.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compileEffectGraph(document, definition).scripts };
    const instance = { uid: 'fb20-card', definitionId: definition.id, generated: true };
    state.players[0].hand.unshift(instance);
    // 按「使用卡片」通道打出：卡片先离开手牌，脚本仍要能读写它自己那份记录。
    const result = executeEffect(state, { sourceId: definition.id, hook: 'onPlay', context: context(state, 'u0'), cardUid: instance.uid, cost: definition.cost, discard: true }, [], true);
    expect(result.trace.error).toBeUndefined();
    // 记录写进这份随行实例（生成卡片不入弃牌堆，因此不要求落回牌堆，只要求脚本按同一实例结算）。
    const written = result.trace.steps.filter(step => step.graph?.nodeId === write.id).at(-1)?.graph?.inputs;
    expect(written?.value).toBe(1);
    // 非生成的卡片：记录随卡片进入弃牌堆，下一次抽回时仍读得到。
    const held = { uid: 'fb20-held', definitionId: definition.id };
    const state2 = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }], 42);
    state2.catalog.cards[definition.id] = state.catalog.cards[definition.id]!;
    state2.players[0].hand.unshift(held);
    const played = executeEffect(state2, { sourceId: definition.id, hook: 'onPlay', context: context(state2, 'u0'), cardUid: held.uid, cost: definition.cost, discard: true }, [], true);
    expect(played.trace.error).toBeUndefined();
    expect(played.state.discard.find(card => card.uid === held.uid)?.memory?.['v-memo']).toBe(1);
  });
  it('queries and reshuffles the shared deck with the new deck nodes (FB-018)', () => {
    const s = setup();
    const deckBefore = s.state.deck.map(card => card.uid);
    const top = s.node('kit:deckTop', {}, { count: 2 });
    const toHand = s.node('action:deckToHand');
    const backToBottom = s.node('action:addToDeck', { position: 'bottom' }, { cards: null, definition: { $ref: 'cardDefinition', id: 'seed-pocket' } });
    s.edge(s.graph.nodes[0], 'next', toHand, 'in', 'exec');
    s.edge(toHand, 'next', backToBottom, 'in', 'exec');
    s.edge(s.graph.nodes[0], 'self', toHand, 'target');
    s.edge(top, 'value', toHand, 'cards');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    const moved = deckBefore.slice(0, 2);
    const hand = result.state.players[0].hand;
    expect(moved.every(uid => hand.some(card => card.uid === uid))).toBe(true);
    // 新卡定义以生成副本落到牌堆底部，其余牌序保持。
    expect(result.state.deck.slice(0, -1).map(card => card.uid)).toEqual(deckBefore.slice(2));
    const added = result.state.deck.at(-1)!;
    expect(added).toMatchObject({ definitionId: 'seed-pocket', generated: true });
    // 「对局」对象暴露剩余卡组 / 弃牌堆张数（移 2 张入手、底部加 1 张 → 净 -1）。
    const gameCtx = context(result.state, 'u0');
    expect(objectProperty(result.state, ref('game', result.state.id), 'deckCount', gameCtx, false)).toBe(deckBefore.length - 1);
    expect(objectProperty(result.state, ref('game', result.state.id), 'discardCount', gameCtx, false)).toBe(result.state.discard.length);
    const gameIds = objectProperties.game.map(p => p.id);
    expect(gameIds).toEqual(expect.arrayContaining(['deckCount', 'discardCount']));
    // 洗切卡组：同一随机种子可复现，牌堆张数与集合保持。
    const t = setup();
    const shuffleNode = t.node('action:shuffleDeck');
    t.edge(t.graph.nodes[0], 'next', shuffleNode, 'in', 'exec');
    const first = t.run(), second = t.run();
    expect(first.trace.error).toBeUndefined();
    expect(first.state.deck.map(card => card.uid).sort()).toEqual(t.state.deck.map(card => card.uid).sort());
    expect(first.state.deck.map(card => card.uid)).toEqual(second.state.deck.map(card => card.uid));
    // 不在卡组中的实例做「加入手牌」会报错回滚。
    const bad = setup();
    const badToHand = bad.node('action:deckToHand', {}, { cards: [{ $ref: 'card', id: 'not-in-deck' }] });
    bad.edge(bad.graph.nodes[0], 'next', badToHand, 'in', 'exec');
    bad.edge(bad.graph.nodes[0], 'self', badToHand, 'target');
    expect(bad.run().trace.error).toMatch(/不在卡组中/);
  });

  // DEV-67：新增的「获取弃牌堆顶 X 张」走的是同一条图运行期通道——编译要干净、只读，
  // 拿到的实例引用能被「加入卡组」从弃牌堆里搬回牌堆（deckToHand 那条「只认卡组」的判定不在这条路上）。
  it('recovers the newest discarded card through the new discard-pile query node (DEV-67)', () => {
    const s = setup();
    s.state.discard = [{ uid: 'old-1', definitionId: 'seed-brave' }, { uid: 'new-1', definitionId: 'seed-rest' }];
    const deckBefore = s.state.deck.map(card => card.uid);
    const top = s.node('kit:discardTop', {}, { count: 1 });
    const backToTop = s.node('action:addToDeck', { position: 'top' });
    s.edge(s.graph.nodes[0], 'next', backToTop, 'in', 'exec');
    s.edge(top, 'value', backToTop, 'cards');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    // 「顶」＝最后进堆的那张，所以搬回牌堆顶的是 new-1，old-1 仍留在弃牌堆。
    expect(result.state.deck.map(card => card.uid)).toEqual(['new-1', ...deckBefore]);
    expect(result.state.discard.map(card => card.uid)).toEqual(['old-1']);
  });

  // FB-058（真人 11-12 18:16 提的新需求）：常驻节点「属性固定」在节点语言这一侧的接线——
  // 工坊与 AI 走同一条编译通道，所以这里钉三件事：属性页给的是哪几项、事件图里拦不拦、编译出的语句形状。
  it('wires the FB-058 stat-fix node through the graph layer', () => {
    const s = setup();
    // ① 属性候选只有那七项：骰子三项不在这颗节点里（它们另有 FB-021 的合并口径，硬套「固定」会打架）。
    const fix = s.node('action:fixStat', { stat: 'atk' }, { amount: 4 });
    const fields = nodeConfigFields(fix, s.graph, s.document);
    const statOptions = fields.options.stat.map(([id]) => id);
    expect(statOptions).toEqual(['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses']);
    expect(statOptions).not.toContain('diceCount');
    expect(statOptions).not.toContain('diceFaces');
    // 「属性」这个字段名在这颗节点上要写全（共用的两个字在那儿看不出是「要固定的那一项」）。
    expect(fields.labels.stat).toBe('要固定的属性');
    // ② 常驻图（工坊与 AI 的同一条编译通道）编译得过去，并且真的编译出这条常驻语句。
    const passiveDoc: EffectGraphDocument = { version: 2, graphs: [createGraph('passive', '常驻生效')], records: [], variables: [] };
    const passiveGraph = passiveDoc.graphs[0], entry = passiveGraph.nodes[0];
    const pin = createNode('action:fixStat');
    pin.config = { stat: 'handKeep' };
    pin.values = { amount: 1 };
    passiveGraph.nodes.push(pin);
    passiveGraph.edges.push({ id: 'fix-exec', kind: 'exec', source: entry.id, sourcePort: 'next', target: pin.id, targetPort: 'in' });
    passiveGraph.edges.push({ id: 'fix-self', kind: 'data', source: entry.id, sourcePort: 'self', target: pin.id, targetPort: 'target' });
    const gift: CardDefinition = { ...s.definition, cardType: 'gift', id: 'test-fix-graph', name: '固定测试', scripts: [] };
    expect(compileEffectGraph(passiveDoc, gift).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const compiled = requireCompiledGraph(passiveDoc, gift);
    // 常驻图编译成一条 graph 调度语句（节点图都在图里执行），所以这里看有没有诊断、读数准不准，而不是语句列表。
    expect(compiled.passiveEffect?.body.map(node => node.op)).toEqual(['graph']);
    // 编译出来的这份常驻图确实把读数钉住（引擎接线整段钉在 tests/stat-fixes.test.ts，这里只走同一条通道）。
    s.state.catalog.cards[gift.id] = { ...gift, effectGraph: passiveDoc, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect };
    s.state.players[0].hand = [{ uid: 'fix-gift', definitionId: gift.id }];
    expect(stat(s.state, 'u0', 'handKeep')).toBe(1);
    // ③ 放进事件图（不是「常驻生效」图）要当场报错，不该等作者跑完一局才发现这条白写。
    const wrong = setup();
    const stray = wrong.node('action:fixStat', { stat: 'atk' }, { amount: 2 });
    wrong.edge(wrong.graph.nodes[0], 'next', stray, 'in', 'exec');
    wrong.edge(wrong.graph.nodes[0], 'self', stray, 'target');
    const wrongErrors = compileEffectGraph(wrong.document, wrong.definition).diagnostics.filter(d => d.severity === 'error');
    expect(wrongErrors.map(d => d.message)).toContain('常驻修正只能用于常驻图');
    // ④ 选了骰子那三项（不走属性读数）同样在编译期就拦下来。
    const dice = setup();
    const diceNode = dice.node('action:fixStat', { stat: 'diceCount' }, { amount: 2 });
    dice.edge(dice.graph.nodes[0], 'next', diceNode, 'in', 'exec');
    dice.edge(dice.graph.nodes[0], 'self', diceNode, 'target');
    expect(compileEffectGraph(dice.document, dice.definition).diagnostics.filter(d => d.severity === 'error').map(d => d.message).join('；')).toContain('不支持「属性固定」');
  });
});

// DEV-73（真人 11-19 提的新需求，01:04 又补一条）：「结束战斗」与「结束回合」两颗流程节点。要钉住的口径：
// ① 都不当场中断——正在处理的效果先处理完（本图剩下的节点照旧执行）；
// ② 「结束战斗」只中止此刻正在打的那一场，作废的是之后的攻防流程；
// ③ 双方已经选出的战斗卡都会结算，不管结束战斗的是哪一方那张卡（真人 01:04：「不管是哪一方使用卡片，双方使用的卡片都会结算」）；
// ④ 「结束回合」结束的是**当前回合**（与效果挂在谁的作品上无关），进行中的战斗一并结束，
//    本回合排到的流程作废，但陷阱弃牌这类「结算收尾」不作废。
describe('end battle and end turn nodes (DEV-73)', () => {
  // 把图编译进目录、再把效果排进任务队列：executeEffect 只看得到效果本身那一笔，
  // 「中止」是登记给主循环的任务，必须靠 advance 才结算得出来。
  function armed(s: ReturnType<typeof setup>) {
    const compiled = requireCompiledGraph(s.document, s.definition);
    s.state.catalog.cards[s.definition.id] = { ...s.definition, effectGraph: s.document, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect };
    s.state.pending = undefined;
    return { type: 'effect', player: 'u0', sourceId: s.definition.id, hook: 'onPlay' as const };
  }
  const battleOf = (attacker: string, defender: string, strike = 0) => ({ attacker, defender, choices: {}, revealed: true, strike });

  it('registers both nodes as plain flow actions with only exec ports', () => {
    for (const [type, label] of [['action:endBattle', '结束战斗'], ['action:endTurn', '结束回合']] as const) {
      const s = setup();
      const spec = nodeDefinitions.find(node => node.type === type)!;
      expect({ mode: spec.mode, inputs: spec.inputs.map(p => p.id), outputs: spec.outputs.map(p => p.id), passive: spec.passive })
        .toEqual({ mode: 'action', inputs: ['in'], outputs: ['next'], passive: false });
      expect(spec.label).toBe(label);
      expect(spec.category).toBe(type === 'action:endBattle' ? '游戏操作/战斗' : '游戏操作/回合');
      expect(spec.description.length).toBeGreaterThan(label.length);
      const node = s.node(type);
      s.edge(s.graph.nodes[0], 'next', node, 'in', 'exec');
      expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    }
    // 普通卡片的标准事件图是「在手只读记录」，这两颗都改变流程，编译期当场点名，不用等到跑一局。
    const record = setup();
    record.graph.hook = 'onLand';
    const stop = record.node('action:endTurn');
    record.edge(record.graph.nodes[0], 'next', stop, 'in', 'exec');
    expect(compileEffectGraph(record.document, record.definition).diagnostics.filter(d => d.severity === 'error').map(d => d.message))
      .toContain('在手记录图只能记录或标记，不能改变游戏状态');
  });

  it('registers the abort as a deferred request instead of ending the battle inside the effect', () => {
    const s = setup();
    const stop = s.node('action:endBattle');
    s.edge(s.graph.nodes[0], 'next', stop, 'in', 'exec');
    expect(compileEffectGraph(s.document, s.definition).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    s.state.battle = battleOf('u0', 'cpu-2');
    const running = s.run();
    expect(running.trace.error).toBeUndefined();
    // 效果跑完了，战斗还在：中止只是登记成主循环的下一条任务，没有当场改流程。
    expect(running.state.battle).toBeDefined();
    expect(running.state.tasks.map(task => task.type)).toEqual(['abortBattle']);
    expect(running.state.tasks[0].sourceId).toBe(s.definition.id);
    expect(running.state.events.map(event => event.text)).not.toContain('战斗结束');
    // 没有正在进行的战斗时「结束战斗」无事可做，连任务都不排。
    delete s.state.battle;
    const idle = s.run();
    expect(idle.trace.error).toBeUndefined();
    expect(idle.state.tasks).toEqual([]);
  });

  it('ends the running battle only after the whole effect settles and cancels the remaining strikes', () => {
    const s = setup();
    const before = s.node('action:change', { stat: 'stars' }, { amount: 1 });
    const stop = s.node('action:endBattle');
    const later = s.node('action:change', { stat: 'stars' }, { amount: 2 });
    s.edge(s.graph.nodes[0], 'next', before, 'in', 'exec');
    s.edge(before, 'next', stop, 'in', 'exec');
    s.edge(stop, 'next', later, 'in', 'exec');
    for (const target of [before, later]) s.edge(s.graph.nodes[0], 'self', target, 'target');
    const effectTask = armed(s);
    const u0 = s.state.players[0];
    u0.level = 1; u0.stars = 20; u0.hand = [{ uid: 'k-brave', definitionId: 'seed-brave' }];
    s.state.battle = { ...battleOf('u0', 'cpu-2'), choices: { u0: 'k-brave', 'cpu-2': null } };
    s.state.tasks = [effectTask, { type: 'playBattleCard', player: 'u0', cardUid: 'k-brave' }, { type: 'attack' }];
    const hp = [asNumber(u0.hp), asNumber(s.state.players[1].hp)];
    const settled = advance(s.state);
    // 「结束战斗」之后本图剩下的节点照旧执行（+1 与 +2），随后那张已经排着的战斗卡也照样打出去（seed-brave 费用 5）。
    expect(asNumber(settled.players[0].stars)).toBe(20 + 3 - 5);
    // 战斗按结束结算：中止不是分出胜负，双方都没倒下、也没人抢到星。
    expect(settled.battle).toBeUndefined();
    expect([asNumber(settled.players[0].hp), asNumber(settled.players[1].hp)]).toEqual(hp);
    // 排着的战斗卡不会被中止跳过：这张卡照样结算（离开手牌、进弃牌堆）。
    expect(settled.players[0].hand).toEqual([]);
    expect(settled.discard.map(card => card.uid)).toEqual(['k-brave']);
    // 它给的「本次战斗中」那层加成仍在战斗里授予，所以紧接着的战斗结束一并按战斗计时收掉——
    // 结算排在中止之前才有的这个结果；要是让中止插到它前面，这行到期日志就不会出现。
    expect(settled.reserves ?? []).toEqual([]);
    expect(settled.events.map(event => event.text)).toContain('储备效果「攻击提升」持续时间到期，结束了');
    // 作废的是这场战斗之后的攻防流程：回合没被顺带结束，也没留下等防御的那个选择。
    expect(settled.turn).toBe(0);
    expect(settled.pending).toBeUndefined();
    const texts = settled.events.map(event => event.text);
    expect(texts).toContain('这场战斗被效果中止');
    expect(texts.indexOf('这场战斗被效果中止')).toBeLessThan(texts.indexOf('战斗结束'));
    // 日志那条写明来源作品（MatchLog 按 sourceId 现取来源行，与弹窗同一口径）。
    expect(settled.events.find(event => event.text === '这场战斗被效果中止')?.sourceId).toBe(s.definition.id);
  });

  it('ends the current turn together with the battle while keeping settlement housekeeping', () => {
    const s = setup();
    // FB-095 之后先手与走位是抽的；这条要钉的是「结束当回合」那一串收尾，所以把出手次序钉回席位顺序
    // （cpu-2 那一手之后该轮到 cpu-3）。
    s.state.turnOrder = s.state.players.map(p => p.id);
    const stop = s.node('action:endTurn');
    const later = s.node('action:change', { stat: 'stars' }, { amount: 1 });
    s.edge(s.graph.nodes[0], 'next', stop, 'in', 'exec');
    s.edge(stop, 'next', later, 'in', 'exec');
    s.edge(s.graph.nodes[0], 'self', later, 'target');
    const effectTask = armed(s);
    const u0 = s.state.players[0];
    u0.level = 1; u0.stars = 20; u0.hand = [{ uid: 'k-brave', definitionId: 'seed-brave' }];
    // 效果挂在 u0 的作品上，可当前轮到 cpu-2 —— 结束的是当回合（cpu-2 那一回合）。
    s.state.turn = 1;
    s.state.battle = { ...battleOf('cpu-2', 'u0', 1), choices: { 'cpu-2': null, u0: 'k-brave' } };
    s.state.tasks = [
      effectTask,
      // revealCards 之后的真实顺序：双方的出卡排在攻防前面。
      { type: 'playBattleCard', player: 'u0', cardUid: 'k-brave' }, { type: 'attack' },
      { type: 'moveStep' }, { type: 'land' }, { type: 'endTurn' },
      { type: 'trapDiscard', player: 'u0', sourceId: 'seed-trip', cardUid: 't-1', triggeredTrap: { uid: 't-1', definitionId: 'seed-trip' } },
    ];
    const settled = advance(s.state);
    // 登记之后本图剩下的节点照旧跑完（+1），那张排着的战斗卡也照样在这场战斗里打出去（费用 5）。
    expect(asNumber(settled.players[0].stars)).toBe(20 + 1 - 5);
    expect(settled.players[0].hand).toEqual([]);
    // 进行中的战斗一并结束，本回合排到的流程（攻防、继续移动、落地、排好的回合结束）全部作废。
    expect(settled.battle).toBeUndefined();
    // 战斗卡给的加成仍在战斗里授予，所以被这次一并结束的战斗收掉。
    expect(settled.reserves ?? []).toEqual([]);
    expect(settled.turn).toBe(2);
    expect(settled.pending).toMatchObject({ actor: 'cpu-3', kind: 'standby' });
    // 作废的是流程，不是结算：那张已经触发、还没落进弃牌堆的陷阱卡照常进弃牌堆（排在战斗卡之后）。
    expect(settled.discard.map(card => card.uid)).toEqual(['k-brave', 't-1']);
    // 回合交接干净：没有旧回合剩下的任务漏到新回合里。
    expect(settled.tasks).toEqual([]);
    const texts = settled.events.map(event => event.text);
    expect(texts).toContain('这场战斗被效果中止');
    expect(texts.indexOf('这场战斗被效果中止')).toBeLessThan(texts.indexOf('战斗结束'));
    expect(texts.indexOf('战斗结束')).toBeLessThan(texts.indexOf('本回合被效果提前结束'));
  });

  // 真人 11-19 01:04 追加的口径：「通过战斗卡结束战斗时，不管是哪一方使用卡片，双方使用的卡片都会结算。」
  // 这里让先出牌的一方（攻击方）那张战斗卡里写「结束战斗」，另一方已经选出的战斗卡照样要在战斗里结算完。
  it('settles both sides\' battle cards when a battle card ends the battle', () => {
    const s = setup();
    s.definition.cardType = 'battle';
    const stop = s.node('action:endBattle');
    s.edge(s.graph.nodes[0], 'next', stop, 'in', 'exec');
    armed(s);
    const u0 = s.state.players[0], foe = s.state.players[1];
    u0.level = 1; u0.stars = 20; u0.hand = [{ uid: 'k-stop', definitionId: s.definition.id }];
    foe.level = 1; foe.stars = 20; foe.hand = [{ uid: 'k-foe', definitionId: 'seed-brave' }];
    s.state.battle = { ...battleOf('u0', 'cpu-2'), choices: { u0: 'k-stop', 'cpu-2': 'k-foe' } };
    s.state.tasks = [
      { type: 'playBattleCard', player: 'u0', cardUid: 'k-stop' },
      { type: 'playBattleCard', player: 'cpu-2', cardUid: 'k-foe' },
      { type: 'attack' },
    ];
    const hp = [asNumber(u0.hp), asNumber(foe.hp)];
    const settled = advance(s.state);
    // 双方的战斗卡都结算了：都离开手牌、都付了费用（stop 卡 0 星，seed-brave 5 星）、都进了弃牌堆。
    expect([settled.players[0].hand, settled.players[1].hand]).toEqual([[], []]);
    expect(settled.discard.map(card => card.uid)).toEqual(['k-stop', 'k-foe']);
    expect([asNumber(settled.players[0].stars), asNumber(settled.players[1].stars)]).toEqual([20, 15]);
    // 后那张是在**这场战斗还在的时候**结算的：它给的「本次战斗中」加成授予出去了，又被这场战斗的结束收掉
    // （中止若排在它前面，这张根本不会被打出，那条到期日志也就不存在；战斗储备的到期本来就排在
    //  「战斗结束时」之后，这是引擎既有口径，见 finishBattle 排的那条 expireBattleReserves 任务）。
    expect(settled.reserves ?? []).toEqual([]);
    const texts = settled.events.map(event => event.text);
    expect(texts).toContain('储备效果「攻击提升」持续时间到期，结束了');
    // 然后才中止：没打出手、双方都没倒下，排着的攻防作废。
    expect(settled.battle).toBeUndefined();
    expect([asNumber(settled.players[0].hp), asNumber(settled.players[1].hp)]).toEqual(hp);
    expect(settled.pending).toBeUndefined();
    expect(texts).toContain('这场战斗被效果中止');
    // 反过来由后出牌那一方（这里是被攻击方）那张卡结束战斗：先出牌那张同样已经结算完，同样没留下攻防。
    const other = setup();
    other.definition.cardType = 'battle';
    const stopBack = other.node('action:endBattle');
    other.edge(other.graph.nodes[0], 'next', stopBack, 'in', 'exec');
    armed(other);
    const striker = other.state.players[0], respondent = other.state.players[1];
    striker.level = 1; striker.stars = 20; striker.hand = [{ uid: 'k-foe', definitionId: 'seed-brave' }];
    respondent.level = 1; respondent.stars = 20; respondent.hand = [{ uid: 'k-stop', definitionId: other.definition.id }];
    other.state.battle = { ...battleOf('u0', 'cpu-2'), choices: { u0: 'k-foe', 'cpu-2': 'k-stop' } };
    other.state.tasks = [
      { type: 'playBattleCard', player: 'u0', cardUid: 'k-foe' },
      { type: 'playBattleCard', player: 'cpu-2', cardUid: 'k-stop' },
      { type: 'attack' },
    ];
    const reversed = advance(other.state);
    expect(reversed.discard.map(card => card.uid)).toEqual(['k-foe', 'k-stop']);
    expect([asNumber(reversed.players[0].stars), asNumber(reversed.players[1].stars)]).toEqual([15, 20]);
    expect(reversed.players[0].hand).toEqual([]);
    expect(reversed.battle).toBeUndefined();
    expect(reversed.pending).toBeUndefined();
  });
});
