import { createGraph, createNode, type GraphNode } from '../../src/shared/graph/types';
import { requireCompiledGraph } from '../../src/shared/graph/compiler';
import { DEFAULT_REGION, type RegionShape } from '../../src/shared/regions';
import type { CardDefinition } from '../../src/shared/types';
export function regionCard(shape: RegionShape = 'sector', references = 0): CardDefinition {
    const graph = createGraph('event', '使用此卡时', 'onPlay'), entry = graph.nodes[0];
    const area = createNode('selectArea');
    area.config = { ...DEFAULT_REGION, shape, references, movable: references === 0, rotatable: references < 2 };
    area.values = { x: 450, y: 380, angle: 0, size: 180, aperture: shape === 'sector' ? 120 : 360, width: 80, actor: null };
    const nodes: GraphNode[] = [area], edges = graph.edges;
    edges.push({ id: 'area-exec', kind: 'exec', source: entry.id, sourcePort: 'next', target: area.id, targetPort: 'in' });
    if (references === 1) {
        edges.push({ id: 'area-origin', kind: 'data', source: entry.id, sourcePort: 'self', target: area.id, targetPort: 'origin' });
    }
    if (references === 2) {
        const game = createNode('properties'), map = createNode('properties'), first = createNode('collection'), second = createNode('collection');
        first.config = { operation: 'at' };
        first.values = { index: 0 };
        second.config = { operation: 'at' };
        second.values = { index: 1 };
        nodes.push(game, map, first, second);
        for (const [i, source, sourcePort, target, targetPort] of [[0, entry.id, 'game', game.id, 'object'], [1, game.id, 'map', map.id, 'object'], [2, map.id, 'panels', first.id, 'list'], [3, first.id, 'value', area.id, 'origin'], [4, map.id, 'panels', second.id, 'list'], [5, second.id, 'value', area.id, 'end']] as const)
            edges.push({ id: 'end-' + i, kind: 'data', source, sourcePort, target, targetPort });
    }
    const loop = createNode('forEach'), damage = createNode('action:damage');
    damage.values = { amount: 1 };
    nodes.push(loop, damage);
    for (const [i, kind, source, sourcePort, target, targetPort] of [[0, 'exec', area.id, 'next', loop.id, 'in'], [1, 'data', area.id, 'units', loop.id, 'list'], [2, 'exec', loop.id, 'body', damage.id, 'in'], [3, 'data', loop.id, 'item', damage.id, 'target']] as const)
        edges.push({ id: 'result-' + i, kind, source, sourcePort, target, targetPort });
    graph.nodes.push(...nodes);
    const card: CardDefinition = { id: 'region-demo-' + shape, kind: 'card', name: '区域评估 · ' + shape, author: 'Orange Custom', revision: 1, description: '确认范围后，对命中的每个非 KO 玩家造成 1 点伤害（包括自己）。地图坐标单位；可在出牌前预览。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
    card.scripts = requireCompiledGraph(card.effectGraph!, card).scripts;
    return card;
}
