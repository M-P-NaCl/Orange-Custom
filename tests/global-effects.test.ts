import { describe, expect, it } from 'vitest';
import { createGame, getPlayerView } from '../src/engine/game';
import { context, expireReserves, stat } from '../src/engine/helpers';
import { executeEffect } from '../src/engine/effects';
import { consumeReserves, grantReserve } from '../src/engine/reserves';
import { decodePack, encodePack, mergePack, validatePack } from '../src/shared/content';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { CONTENT_VERSION, GLOBAL_EFFECT_OWNER, type CardDefinition, type ReserveDefinition } from '../src/shared/types';
import { createGraph, createNode, type GraphNode } from '../src/shared/graph/types';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import { runConvenience } from '../src/engine/graphConvenience';
import { cardAnnotationParts } from '../src/shared/cardAnnotations';
import { objectProperty, ref } from '../src/engine/graphObjects';

const global: ReserveDefinition = { id: 'global-weather', kind: 'global', name: '全场天气', author: '', revision: 1, description: '', scripts: [], stacking: 'stack', unit: 'chapter' };
function scene() {
  const catalog = mergePack(toCatalog(samplePack()), { format: 'orange-forge', version: CONTENT_VERSION, name: '全局测试', definitions: [global] });
  return createGame(catalog, 'seed-orbit', [0, 1].map(i => ({ id: `u${i}`, name: `玩家${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog) })), 42);
}
function action(state: ReturnType<typeof scene>, type: string, values: GraphNode['values'], config = {}) {
  const graph = createGraph('event', '使用', 'onPlay'), node = createNode(type);
  node.values = values; node.config = config; graph.nodes.push(node);
  graph.edges.push({ id: 'run', source: graph.nodes[0].id, sourcePort: 'next', target: node.id, targetPort: 'in', kind: 'exec' });
  const definition: CardDefinition = { ...state.catalog.cards['seed-pocket'], id: 'global-test-card', effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const compiled = requireCompiledGraph(definition.effectGraph!, definition);
  definition.scripts = compiled.scripts; state.catalog.cards[definition.id] = definition;
  return executeEffect(state, { sourceId: definition.id, hook: 'onPlay', context: context(state, 'u0') });
}

describe('FB-133 global effects', () => {
  it('round-trips independent and inline globals while accepting old packs', () => {
    const card: CardDefinition = { ...scene().catalog.cards['seed-pocket'], inlineReserves: [global] };
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: '内置全局', definitions: [card] };
    expect(decodePack(encodePack(pack)).definitions[0]).toMatchObject({ inlineReserves: [{ kind: 'global' }] });
    expect(decodePack(encodePack({ ...pack, definitions: [global] })).definitions[0]).toMatchObject(global);
    expect(validatePack({ ...samplePack(), version: 5 }).version).toBe(CONTENT_VERSION);
  });
  it('uses one global owner across grant, query, consume and end graph nodes', () => {
    let state = scene();
    const definition = { $ref: 'reserveDefinition' as const, id: global.id };
    let result = action(state, 'action:grantGlobal', { definition, duration: 3, layers: 2 });
    expect(result.trace.error).toBeUndefined(); state = result.state;
    grantReserve(state, global, 'u1', 4, 1);
    expect(state.reserves).toMatchObject([{ owner: GLOBAL_EFFECT_OWNER, remaining: 4, layers: 3 }]);
    expect(state.reserves).toHaveLength(1);
    const query = createNode('kit:globalInstances');
    const values = runConvenience(query, { definition: definition as never }, { state, context: context(state, 'u0'), tick() {} } as never).outputs.value;
    expect(values).toEqual([{ $ref: 'reserve', id: state.reserves![0].id }]);
    expect(getPlayerView(state, 'u0').reserves?.[0].owner).toBe(GLOBAL_EFFECT_OWNER);
    expect(objectProperty(state, ref('reserve', state.reserves![0].id), 'owner', context(state, 'u0'), false)).toEqual(ref('unit', GLOBAL_EFFECT_OWNER));
    result = action(state, 'action:consumeGlobal', { definition, amount: 1 }, { mode: 'layers' });
    expect(result.trace.error).toBeUndefined(); expect(result.state.reserves![0].layers).toBe(2);
    result = action(result.state, 'action:endGlobal', { definition });
    expect(result.trace.error).toBeUndefined(); expect(result.state.reserves).toEqual([]);
  });
  it('keeps personal reserves owned and rejects granting a global through a personal node', () => {
    const state = scene();
    const personal: ReserveDefinition = { ...global, id: 'personal', kind: 'reserve' };
    grantReserve(state, personal, 'u0', 3, 1);
    grantReserve(state, personal, 'u1', 3, 1);
    expect(state.reserves?.map(r => r.owner)).toEqual(['u0', 'u1']);
    const result = action(state, 'action:grantReserve', { definition: { $ref: 'reserveDefinition', id: global.id }, target: { $ref: 'unit', id: 'u0' }, duration: 1, layers: 1 });
    expect(result.trace.error).toBeTruthy();
  });
  it.each(['turn', 'eachTurn', 'battle', 'chapter'] as const)('expires global %s effects without inventing a player', unit => {
    const state = scene(), definition = { ...global, unit };
    state.catalog.reserves![global.id] = definition;
    grantReserve(state, definition, 'u0', 2, 1);
    if (unit === 'chapter') { state.chapter = state.reserves![0].chapterTick!.chapter; }
    const id = unit === 'chapter' ? state.reserves![0].chapterTick!.player : 'u0';
    expireReserves(state, unit, id);
    expect(state.reserves![0].remaining).toBe(1);
    if (unit === 'chapter') state.chapter++;
    expireReserves(state, unit, id);
    expect(state.reserves).toEqual([]);
    grantReserve(state, definition, 'u0', 'permanent', 2);
    consumeReserves(state, state.reserves!, 'duration', 999);
    expect(state.reserves![0].remaining).toBe('permanent');
  });
  it('applies passive rules to actual targets and binds events once to the global instance', () => {
    const state = scene();
    const definition: ReserveDefinition = { ...global, passiveEffect: { body: [{ op: 'passiveModifier', stat: 'atk', target: 'all', amount: { op: 'literal', value: 1 } }] }, scripts: [{ event: 'turnStart', body: [{ op: 'remember', name: 'owner', value: { op: 'context', key: 'self' } }] }] };
    state.catalog.reserves![global.id] = definition;
    const before = state.players.map(p => stat(state, p.id, 'atk'));
    grantReserve(state, definition, 'u0', 3, 2);
    expect(state.players.map(p => stat(state, p.id, 'atk'))).toEqual(before.map(n => Number(n) + 2));
    const result = executeEffect(state, { sourceId: '__hook', hook: 'turnStart', context: context(state, 'u0') });
    expect(result.trace.error).toBeUndefined();
    expect(result.state.reserves![0].memory?.owner).toBe(GLOBAL_EFFECT_OWNER);
  });
});

it('FB-135 parses notes as plain text and leaves malformed annotations readable', () => {
  expect(cardAnnotationParts('获得[星星](note:数值由层数决定)。')).toEqual(['获得', { label: '星星', note: '数值由层数决定' }, '。']);
  expect(cardAnnotationParts('[甲](note:说明一)[乙](note:说明二)')).toHaveLength(5);
  expect(cardAnnotationParts('[甲](note:) [乙](note:未闭合')).toEqual(['[甲](note:) [乙](note:未闭合']);
});
