import { describe, expect, it } from 'vitest';
import { catalogIdentityText, createNodeCatalog, matchesNodeSearch, nodePresets } from '../src/workshop/nodeCatalog';
import { nodeCatalogProblems } from '../src/workshop/nodeCatalogAudit';
import { nodeMetadata, nodeCategories } from '../src/shared/graph/catalogMetadata';
import { nodeDefinition, nodeDefinitions } from '../src/shared/graph/registry';
import { createGraph, createNode, type EffectGraphDocument } from '../src/shared/graph/types';
import { nodePlacementProblems, recordNodeProblem } from '../src/shared/graph/placement';
import { compileEffectGraph } from '../src/shared/graph/compiler';
import { recordSubgraphSafe } from '../src/shared/graph/sharedSubgraphs';
import { samplePack } from '../src/shared/sample';
import type { CardDefinition } from '../src/shared/types';

describe('node insertion catalog', () => {
  const definition = { ...samplePack().definitions.find(item => item.kind === 'card')!, cardType: 'boost' } as CardDefinition;
  it('uses explicit category order and the same identity data in the guide and insertion library', () => {
    const graph = createGraph('function', '计算');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    const guide = createNodeCatalog(document, graph, [], true);
    const library = createNodeCatalog(document, graph);
    const roots = [...new Set(guide.map(item => item.categoryId.split('.')[0]))];
    expect(roots).toEqual(['flow', 'values', 'variables', 'lists', 'objects', 'subgraphs', 'random', 'game', 'cards', 'globals', 'followers', 'reserves', 'passive', 'actives', 'presentation', 'debug', 'canvas']);
    expect(library.some(item => item.key === 'entry' || item.identity === 'passive')).toBe(false);
    expect(library.find(item => item.key === 'return')).toEqual(guide.find(item => item.key === 'return'));
    expect(catalogIdentityText(guide.find(item => item.key === 'entry')!)).toContain('自动生成');
    expect(library.find(item => item.key === 'property')?.label).toBe('获取单个属性');
    expect(catalogIdentityText(guide.find(item => item.key === 'property')!)).not.toContain('兼容');
    expect(catalogIdentityText(guide.find(item => item.key === 'preset:concat')!)).toContain('binary');
    expect(nodeCatalogProblems()).toEqual([]);
  });

  it('rejects missing, duplicate or mismatched metadata and invalid preset configurations', () => {
    expect(nodeCatalogProblems(nodeDefinitions, nodePresets(), nodeCategories, nodeMetadata.filter(item => item.type !== 'entry'))).toContain('Missing node metadata: entry');
    expect(nodeCatalogProblems(nodeDefinitions, nodePresets(), [...nodeCategories, nodeCategories[0]])).toContain('Duplicate category ID: flow.entry');
    const presets = nodePresets();
    presets[0].config = { operator: 'not-an-operator' };
    expect(nodeCatalogProblems(nodeDefinitions, presets).some(problem => problem.startsWith('Invalid preset configuration: preset:concat'))).toBe(true);
    expect(nodeCatalogProblems(nodeDefinitions, [...nodePresets(), nodePresets()[0]])).toContain('Duplicate catalog key: preset:concat');
    expect(nodeCatalogProblems(nodeDefinitions.map(spec => spec.type === 'entry' ? { ...spec, category: 'wrong' } : spec))).toContain('Category mismatch: entry');
  });
  it('finds operation recipes and old deck names without renaming or adding registered types', () => {
    const before = structuredClone(nodeDefinitions);
    const presets = nodePresets();
    for (const [query, key] of [['连接文本', 'preset:concat'], ['列表数量', 'preset:collection:length'], ['按位置取值', 'preset:collection:at'], ['过滤列表', 'preset:collection:filter'], ['逐项计算', 'preset:collection:map']]) {
      expect(presets.filter(item => matchesNodeSearch(item, query)).map(item => item.key)).toContain(key);
    }
    const deck = { key: 'kit:deckTop', type: 'kit:deckTop', label: '获取卡组顶 X 张', category: '卡片/卡组与弃牌堆查询' };
    for (const query of ['获取牌组顶', '查看卡组顶', '查询与整理']) expect(matchesNodeSearch(deck, query)).toBe(true);
    expect(deck.label).toBe('获取卡组顶 X 张');
    expect(nodeDefinitions).toEqual(before);
  });

  it('builds the selected operation with its correct ports, keeping recipes independent', () => {
    const graph = createGraph('function', '计算');
    const doc: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    const resolve = (key: string) => {
      const item = nodePresets().find(item => item.key === key)!;
      return nodeDefinition({ ...createNode(item.type), config: item.config! }, graph, doc);
    };
    expect(resolve('preset:concat').outputs[0].type.kind).toBe('text');
    expect(resolve('preset:collection:at').inputs.map(port => port.id)).toEqual(['list', 'index']);
    expect(resolve('preset:collection:contains').outputs[0].type.kind).toBe('boolean');
    expect(resolve('preset:collection:length').inputs.map(port => port.id)).toEqual(['list']);
  });

  it('shares placement diagnostics with the compiler and distinguishes local and stored writes', () => {
    const graph = createGraph('function', '只读');
    const random = createNode('random');
    random.values = { min: 1, max: 6 };
    graph.nodes.push(random);
    graph.edges.push({ id: 'run', source: graph.nodes[0].id, sourcePort: 'next', target: random.id, targetPort: 'in', kind: 'exec' });
    const doc: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    const problem = nodePlacementProblems(random, nodeDefinition(random, graph, doc), graph, definition)[0];
    expect(problem).toBeTruthy();
    expect(compileEffectGraph(doc, definition).diagnostics.map(item => item.message)).toContain(problem);
    for (const scope of ['local', 'memory'] as const) {
      doc.variables = [{ id: 'x', name: '计数', scope, type: { kind: 'finite' }, default: 0 }];
      const write = { ...createNode('setVariable'), config: { variableId: 'x' } };
      expect(nodePlacementProblems(write, nodeDefinition(write, graph, doc), graph, definition).length).toBe(scope === 'local' ? 0 : 1);
    }
    expect(recordNodeProblem('action:log')).toBeUndefined();
    expect(recordNodeProblem('action:notice')).toBeUndefined();
    expect(recordNodeProblem('kit:randomItem')).toBeTruthy();
    expect(recordNodeProblem('kit:filterHand')).toBeUndefined();
  });

  it('places the follower nodes like their peers: three actions blocked in read-only graphs, the query stays pure (FB-138)', () => {
    // FB-138（真人 2026-12-14）：随从的三颗操作节点是可执行节点——常驻图与函数字图照「获得储备效果」
    // 那条口径拒收（只读图不能执行此操作）；「获取随从」查询是纯节点，常驻图照收。
    const graph = createGraph('passive', '常驻');
    const doc: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    for (const type of ['action:grantFollower', 'action:swapFollower', 'action:loseFollower']) {
      const node = createNode(type);
      graph.nodes.push(node);
      expect(nodePlacementProblems(node, nodeDefinition(node, graph, doc), graph, definition).join('\n')).toContain('只读图不能执行此操作');
      expect(recordNodeProblem(type)).toBeTruthy();
      graph.nodes.pop();
    }
    const query = createNode('getFollower');
    graph.nodes.push(query);
    expect(nodePlacementProblems(query, nodeDefinition(query, graph, doc), graph, definition)).toEqual([]);
    expect(recordNodeProblem('getFollower')).toBeUndefined();
  });

  it('names the use-card port after any-region cards while its hand-only peers keep the old name (DEV-210)', () => {
    // 真人 2026-12-16：「使用卡片」那颗输入本来就收任意区域的卡片实例，名字改成「卡片实例」；
    // 「转交指定手牌」「丢弃指定手牌」两颗仍只认手牌，照旧叫「手牌实例」（只改这一颗节点）。
    const graph = createGraph('event', '出卡', 'onPlay');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    const label = (type: string) => nodeDefinition(createNode(type), graph, document).inputs.find(port => port.id === 'card')?.label;
    expect(label('action:useCard')).toBe('卡片实例');
    expect(label('action:transferCard')).toBe('手牌实例');
    expect(label('action:discardCard')).toBe('手牌实例');
  });

  it('checks nested calls in record-only events without rejecting a safe logging procedure', () => {
    const outer = createGraph('procedure', '外层'), inner = createGraph('procedure', '内层');
    const call = { ...createNode('call'), config: { graphId: inner.id } };
    outer.nodes.push(call);
    outer.edges.push({ id: 'call', source: outer.nodes[0].id, sourcePort: 'next', target: call.id, targetPort: 'in', kind: 'exec' });
    const log = createNode('action:log');
    inner.nodes.push(log);
    inner.edges.push({ id: 'log', source: inner.nodes[0].id, sourcePort: 'next', target: log.id, targetPort: 'in', kind: 'exec' });
    const work = { ...definition, effectGraph: { version: 2 as const, graphs: [outer, inner], variables: [], records: [] } };
    expect(recordSubgraphSafe({ work, graph: outer }, { subgraphs: {} })).toBe(true);
    log.type = 'random';
    expect(recordSubgraphSafe({ work, graph: outer }, { subgraphs: {} })).toBe(false);
  });
});
