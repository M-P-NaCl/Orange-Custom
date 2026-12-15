import { describe, expect, it } from 'vitest';
import { createGraph, createNode, graphId, t, type EffectGraphDocument, type EffectGraph, type GraphNode } from '../src/shared/graph/types';
import { nodeDefinitions, nodeDefinition } from '../src/shared/graph/registry';
import { flowCanMove, flowDisconnect, flowInsertAfter, flowModel, flowMove, flowRemoveNode, flowSources } from '../src/shared/graph/flow';
import { nodePresets } from '../src/workshop/nodeCatalog';
import type { Hook, Value } from '../src/shared/types';

function setup(kind: EffectGraph['kind'] = 'event', hook?: Hook) {
  const graph = createGraph(kind, '流程测试', hook);
  const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
  const node = (type: string, config: Record<string, unknown> = {}, values: Record<string, Value> = {}) => {
    const item = createNode(type);
    item.config = { ...nodeDefinitions.find(definition => definition.type === type)?.config, ...config };
    item.values = values;
    graph.nodes.push(item);
    return item;
  };
  let edgeCount = 0;
  const edge = (from: GraphNode, fromPort: string, to: GraphNode, toPort: string, edgeKind: 'data' | 'exec' = 'data') => { graph.edges.push({ id: `e-${edgeCount++}`, source: from.id, sourcePort: fromPort, target: to.id, targetPort: toPort, kind: edgeKind }); };
  const chain = (...items: GraphNode[]) => { for (let i = 0; i + 1 < items.length; i++) edge(items[i], 'next', items[i + 1], 'in', 'exec'); };
  return { graph, document, node, edge, chain, entry: graph.nodes[0] };
}

const ids = (rows: { node: GraphNode }[]) => rows.map(row => row.node.type);

describe('flowModel linearizes the execution tree', () => {
  it('walks a plain chain in order and reports exec predecessors', () => {
    const s = setup();
    const a = s.node('action:notice'), b = s.node('action:log'), c = s.node('action:endTurn');
    s.chain(s.entry, a, b, c);
    const model = flowModel(s.graph, s.document);
    expect(ids(model.rows)).toEqual(['entry', 'action:notice', 'action:log', 'action:endTurn']);
    expect(model.rows[1].execInputs).toEqual([{ nodeId: s.entry.id, portId: 'next' }]);
    expect(model.rows[1].branches).toEqual([]);
    expect(model.loose).toEqual([]);
  });

  it('opens branch sections per exec exit and keeps 然后 as the chain continuation', () => {
    const s = setup();
    const branch = s.node('if', {}, { condition: true });
    const then = s.node('action:notice'), otherwise = s.node('action:log'), after = s.node('action:endTurn');
    s.chain(s.entry, branch);
    s.edge(branch, 'then', then, 'in', 'exec');
    s.edge(branch, 'else', otherwise, 'in', 'exec');
    s.edge(branch, 'next', after, 'in', 'exec');
    const model = flowModel(s.graph, s.document);
    expect(ids(model.rows)).toEqual(['entry', 'if', 'action:endTurn']);
    const spec = nodeDefinition(branch, s.graph, s.document);
    const branchPorts = spec.outputs.filter(port => port.type.kind === 'exec' && port.id !== 'next');
    const sections = model.rows[1].branches;
    expect(sections.map(section => section.portLabel)).toEqual(branchPorts.map(port => port.label));
    expect(ids(sections[0].rows)).toEqual(['action:notice']);
    expect(ids(sections[1].rows)).toEqual(['action:log']);
    expect(sections[0].connected && sections[1].connected).toBe(true);
  });

  it('marks an unconnected branch exit as an empty section to fill', () => {
    const s = setup();
    const branch = s.node('if', {}, { condition: true });
    s.chain(s.entry, branch);
    s.edge(branch, 'then', s.node('action:notice'), 'in', 'exec');
    const sections = flowModel(s.graph, s.document).rows[1].branches;
    expect(sections.map(section => section.connected)).toEqual([true, false]);
    expect(sections[1].rows).toEqual([]);
  });

  it('handles loops: condition and body are sections, 然后 continues the parent chain', () => {
    const s = setup();
    const loop = s.node('while', {}, { condition: true });
    const check = s.node('action:log'), body = s.node('action:notice'), after = s.node('action:endTurn');
    s.chain(s.entry, loop);
    s.edge(loop, 'condition', check, 'in', 'exec');
    s.edge(loop, 'body', body, 'in', 'exec');
    s.edge(loop, 'next', after, 'in', 'exec');
    const model = flowModel(s.graph, s.document);
    expect(ids(model.rows)).toEqual(['entry', 'while', 'action:endTurn']);
    expect(ids(model.rows[1].branches[0].rows)).toEqual(['action:log']);
    expect(ids(model.rows[1].branches[1].rows)).toEqual(['action:notice']);
  });

  it('nests branches inside branches', () => {
    const s = setup();
    const outer = s.node('if', {}, { condition: true });
    const inner = s.node('if', {}, { condition: true });
    s.chain(s.entry, outer);
    s.edge(outer, 'then', inner, 'in', 'exec');
    s.edge(inner, 'then', s.node('action:notice'), 'in', 'exec');
    const model = flowModel(s.graph, s.document);
    expect(ids(model.rows[1].branches[0].rows)).toEqual(['if']);
    expect(model.rows[1].branches[0].rows[0].branches[0].connected).toBe(true);
  });

  it('shows a join node once and marks the duplicate with a chip flag', () => {
    const s = setup();
    const branch = s.node('if', {}, { condition: true });
    const joined = s.node('action:notice'), after = s.node('action:endTurn');
    s.chain(s.entry, branch);
    s.edge(branch, 'then', joined, 'in', 'exec');
    s.edge(branch, 'else', joined, 'in', 'exec');
    s.edge(branch, 'next', after, 'in', 'exec');
    const model = flowModel(s.graph, s.document);
    expect(model.rows[1].branches[0].rows[0].duplicate).toBe(false);
    expect(model.rows[1].branches[1].rows[0].duplicate).toBe(true);
    expect(ids(model.rows[1].branches[1].rows)).toEqual(['action:notice']);
  });

  it('collects unreachable nodes (comments and data-only helpers) as loose rows', () => {
    const s = setup();
    const notice = s.node('action:notice');
    s.chain(s.entry, notice);
    const literal = s.node('literal', { valueType: 'finite' }, { value: 5 });
    const comment = s.node('comment', { text: '备注' });
    s.edge(literal, 'value', notice, 'target');
    const model = flowModel(s.graph, s.document);
    expect(ids(model.rows)).toEqual(['entry', 'action:notice']);
    // DEV-202：喂进流程行的纯节点就地展开在它下面的「数据来源」里，不再算游离；游离区只剩注释。
    expect(model.rows[1].sources.map(item => item.type)).toEqual(['literal']);
    expect(model.loose.map(item => item.node.type)).toEqual(['comment']);
    expect(model.loose[0].isComment).toBe(true);
  });
});

describe('flow editing rewires exec edges', () => {
  it('inserts between two chained nodes', () => {
    const s = setup();
    const a = s.node('action:notice'), b = s.node('action:log');
    s.chain(s.entry, a, b);
    const fresh = createNode('action:endTurn');
    flowInsertAfter(s.graph, s.document, { nodeId: a.id, portId: 'next' }, fresh);
    expect(ids(flowModel(s.graph, s.document).rows)).toEqual(['entry', 'action:notice', 'action:endTurn', 'action:log']);
    expect(s.graph.edges.some(edge => edge.source === a.id && edge.sourcePort === 'next' && edge.target === fresh.id)).toBe(true);
    expect(s.graph.edges.some(edge => edge.source === fresh.id && edge.sourcePort === 'next' && edge.target === b.id)).toBe(true);
  });

  it('appends after a tail and fills an empty branch exit', () => {
    const s = setup();
    const branch = s.node('if', {}, { condition: true });
    s.chain(s.entry, branch);
    const tail = createNode('action:endTurn');
    flowInsertAfter(s.graph, s.document, { nodeId: branch.id, portId: 'next' }, tail);
    expect(ids(flowModel(s.graph, s.document).rows)).toEqual(['entry', 'if', 'action:endTurn']);
    const inElse = createNode('action:notice');
    flowInsertAfter(s.graph, s.document, { nodeId: branch.id, portId: 'else' }, inElse);
    const model = flowModel(s.graph, s.document);
    expect(model.rows[1].branches[1].connected).toBe(true);
    expect(ids(model.rows[1].branches[1].rows)).toEqual(['action:notice']);
  });

  it('drops exec wiring for pure nodes and keeps terminators terminal (DEV-197)', () => {
    const s = setup();
    const a = s.node('action:notice'), b = s.node('action:log');
    s.chain(s.entry, a, b);
    // 纯计算节点没有执行 in／next 口：接进去也不留线，直接进游离区，原有链一字不动。
    const literal = s.node('literal', { valueType: 'finite' }, { value: 5 });
    flowInsertAfter(s.graph, s.document, { nodeId: b.id, portId: 'next' }, literal);
    expect(s.graph.edges.some(edge => edge.source === literal.id || edge.target === literal.id)).toBe(false);
    const model = flowModel(s.graph, s.document);
    expect(model.loose.some(item => item.node.id === literal.id)).toBe(true);
    expect(ids(model.rows)).toEqual(['entry', 'action:notice', 'action:log']);
    // 「return」只有 in 口没有 next 口：接进链里就到此为止，后继断开进游离区。
    const terminator = s.node('return');
    flowInsertAfter(s.graph, s.document, { nodeId: a.id, portId: 'next' }, terminator);
    expect(s.graph.edges.some(edge => edge.source === a.id && edge.target === terminator.id)).toBe(true);
    expect(s.graph.edges.some(edge => edge.source === terminator.id)).toBe(false);
    const after = flowModel(s.graph, s.document);
    expect(ids(after.rows)).toEqual(['entry', 'action:notice', 'return']);
    expect(after.loose.some(item => item.node.id === b.id)).toBe(true);
  });

  it('moves a node down and up within its segment', () => {
    const s = setup();
    const a = s.node('action:notice'), b = s.node('action:log');
    s.chain(s.entry, a, b);
    flowMove(s.graph, b.id, 'up');
    expect(ids(flowModel(s.graph, s.document).rows)).toEqual(['entry', 'action:log', 'action:notice']);
    flowMove(s.graph, b.id, 'down');
    expect(ids(flowModel(s.graph, s.document).rows)).toEqual(['entry', 'action:notice', 'action:log']);
  });

  it('keeps branch sections attached to their node when moving', () => {
    const s = setup();
    const branch = s.node('if', {}, { condition: true });
    const section = s.node('action:notice');
    s.chain(s.entry, branch);
    s.edge(branch, 'then', section, 'in', 'exec');
    flowMove(s.graph, section.id, 'up');
    const model = flowModel(s.graph, s.document);
    expect(ids(model.rows)).toEqual(['entry', 'action:notice', 'if']);
    const ifRow = model.rows.find(row => row.node.type === 'if')!;
    expect(ifRow.branches[0].connected).toBe(false);
  });

  it('disables moves at segment boundaries', () => {
    const s = setup();
    const a = s.node('action:notice');
    s.chain(s.entry, a);
    // 入口是执行线的根：两个方向都不动。
    expect(flowCanMove(s.graph, s.entry.id, 'down')).toBe(false);
    expect(flowCanMove(s.graph, s.entry.id, 'up')).toBe(false);
    expect(flowCanMove(s.graph, a.id, 'down')).toBe(false);
    // a 的前驱是入口：入口没有「in」口，a 不能移到入口上面去。
    expect(flowCanMove(s.graph, a.id, 'up')).toBe(false);
  });

  it('removes a node with every edge into and out of it', () => {
    const s = setup();
    const notice = s.node('action:notice');
    const literal = s.node('literal', { valueType: 'finite' }, { value: 5 });
    s.chain(s.entry, notice);
    s.edge(literal, 'value', notice, 'target');
    flowRemoveNode(s.graph, notice.id);
    expect(s.graph.nodes.some(node => node.id === notice.id)).toBe(false);
    expect(s.graph.edges.some(edge => edge.source === notice.id || edge.target === notice.id)).toBe(false);
  });

  it('disconnects a data edge so the input falls back to its inline control', () => {
    const s = setup();
    const notice = s.node('action:notice');
    const literal = s.node('literal', { valueType: 'finite' }, { value: 5 });
    s.chain(s.entry, notice);
    s.edge(literal, 'value', notice, 'target');
    flowDisconnect(s.graph, notice.id, 'target');
    expect(s.graph.edges.some(edge => edge.target === notice.id && edge.targetPort === 'target')).toBe(false);
  });
});

describe('flowSources mirrors connectGraphPorts compatibility', () => {
  it('accepts finite adapters, optional unwraps and rejects mismatched types', () => {
    const s = setup();
    const holder = s.node('action:notice');
    s.chain(s.entry, holder);
    const finite = s.node('literal', { valueType: 'finite' }, { value: 5 });
    const text = s.node('literal', { valueType: 'text' }, { value: '甲' });
    const optionalUnit = s.node('context', { key: 'self' });
    // 「弹窗提示」的 text 输入收文本与任意；finite 字面量经适配也进候选（与 connectGraphPorts 同一条口径）。
    const textPorts = flowSources(s.graph, s.document, holder.id, 'text').map(candidate => candidate.nodeId);
    expect(textPorts).toContain(text.id);
    expect(textPorts).not.toContain(optionalUnit.id);
    // 单位目标：context 的 self 输出（unit）进候选，文本不进。
    const unitHolder = s.node('action:knockOut');
    s.chain(s.entry, unitHolder);
    const unitPorts = flowSources(s.graph, s.document, unitHolder.id, 'target').map(candidate => candidate.nodeId);
    expect(unitPorts).toContain(optionalUnit.id);
    expect(unitPorts).not.toContain(text.id);
    expect(unitPorts).not.toContain(finite.id);
    // 执行出口不进候选。
    const execOnly = flowSources(s.graph, s.document, holder.id, 'text').every(candidate => {
      const source = s.graph.nodes.find(node => node.id === candidate.nodeId)!;
      return nodeDefinition(source, s.graph, s.document).outputs.find(port => port.id === candidate.portId)?.type.kind !== 'exec';
    });
    expect(execOnly).toBe(true);
  });

  it('the properties node only accepts object and record sources', () => {
    const s = setup('passive');
    const properties = s.node('properties');
    const context = s.node('context', { key: 'self' });
    const literal = s.node('literal', { valueType: 'number' }, { value: 3 });
    const candidates = flowSources(s.graph, s.document, properties.id, 'object').map(candidate => candidate.nodeId);
    expect(candidates).toContain(context.id);
    expect(candidates).not.toContain(literal.id);
  });
});

describe('flowModel inline data sources (DEV-202)', () => {
  it('lists pure feeders under the row they feed and drops them from the loose area', () => {
    const s = setup();
    const notice = s.node('action:notice');
    s.chain(s.entry, notice);
    const literal = s.node('literal', { valueType: 'text' }, { value: '备注来源' });
    s.edge(literal, 'result', notice, 'text');
    const model = flowModel(s.graph, s.document);
    expect(model.rows[1].sources.map(node => node.id)).toEqual([literal.id]);
    expect(model.loose).toEqual([]);
  });

  it('keeps exec feeders and pure-no-feed nodes in the loose area', () => {
    const s = setup();
    const notice = s.node('action:notice');
    s.chain(s.entry, notice);
    const feeder = s.node('action:log');
    const unused = s.node('literal', { valueType: 'text' }, { value: 'x' });
    s.edge(feeder, 'result', notice, 'text');
    const model = flowModel(s.graph, s.document);
    expect(model.rows[1].sources).toEqual([]);
    expect(model.loose.map(item => item.node.id).sort()).toEqual([feeder.id, unused.id].sort());
  });

  it('expands only one level: a feeder of a feeder stays loose', () => {
    const s = setup();
    const notice = s.node('action:notice');
    s.chain(s.entry, notice);
    const inner = s.node('literal', { valueType: 'text' }, { value: 'a' });
    const outer = s.node('literal', { valueType: 'text' }, { value: 'b' });
    s.edge(inner, 'result', notice, 'text');
    s.edge(outer, 'result', inner, 'value');
    const model = flowModel(s.graph, s.document);
    expect(model.rows[1].sources.map(node => node.id)).toEqual([inner.id]);
    expect(model.loose.map(item => item.node.id)).toEqual([outer.id]);
  });

  it('feeds a branch row too', () => {
    const s = setup();
    const branch = s.node('if', {}, { condition: true });
    const then = s.node('action:notice');
    s.chain(s.entry, branch);
    s.edge(branch, 'then', then, 'in', 'exec');
    const literal = s.node('literal', { valueType: 'text' }, { value: 'z' });
    s.edge(literal, 'result', then, 'text');
    const model = flowModel(s.graph, s.document);
    expect(model.rows[1].branches[0].rows[0].sources.map(node => node.id)).toEqual([literal.id]);
    expect(model.loose).toEqual([]);
  });

  it('does not wire through anchors that lack the port (pure row ＋ / return tail)', () => {
    const s = setup();
    const pure = s.node('literal', { valueType: 'text' }, { value: 'a' });
    const added = s.node('action:notice');
    flowInsertAfter(s.graph, s.document, { nodeId: pure.id, portId: 'next' }, added);
    expect(s.graph.edges.some(edge => edge.source === pure.id || edge.target === pure.id)).toBe(false);
    expect(s.graph.edges.some(edge => edge.target === added.id)).toBe(false);
    const terminator = s.node('return');
    const added2 = s.node('action:log');
    flowInsertAfter(s.graph, s.document, { nodeId: terminator.id, portId: 'next' }, added2);
    expect(s.graph.edges.some(edge => edge.source === terminator.id)).toBe(false);
  });
});

describe('every registered node renders in the flow view', () => {
  it('covers the whole registry (plus presets) without a single special case', () => {
    const graph = createGraph('event', '全节点走查', 'onPlay');
    const document: EffectGraphDocument = {
      version: 2, graphs: [graph],
      variables: [{ id: 'v-flow', name: '变量', type: t.number, scope: 'local', default: 0 }],
      records: [{ id: 'r-flow', name: '结构', fields: [{ id: 'f-flow', label: '字段', type: t.number, default: 0 }] }],
    };
    const helper = createGraph('function', '计算子图');
    document.graphs.push(helper);
    const chain: GraphNode[] = [graph.nodes[0]];
    for (const definition of nodeDefinitions) {
      const node = createNode(definition.type, { x: 0, y: 0 });
      node.config = { ...definition.config };
      if (node.type === 'variable' || node.type === 'setVariable' || node.type === 'kit:increment' || node.type === 'kit:counter' || node.type === 'kit:firstTime') node.config.variableId = 'v-flow';
      if (node.type === 'record' || node.type === 'field' || node.type === 'updateField') node.config.recordId = 'r-flow';
      if (node.type === 'field' || node.type === 'updateField') node.config.field = 'f-flow';
      if (node.type === 'call') node.config.graphId = helper.id;
      graph.nodes.push(node);
      chain.push(node);
    }
    for (const preset of nodePresets()) {
      const node = createNode(preset.type, { x: 0, y: 0 });
      node.config = { ...preset.config };
      graph.nodes.push(node);
      chain.push(node);
    }
    for (let i = 0; i + 1 < chain.length; i++) graph.edges.push({ id: graphId('e'), source: chain[i].id, sourcePort: 'next', target: chain[i + 1].id, targetPort: 'in', kind: 'exec' });
    const model = flowModel(graph, document);
    const seen = new Set<string>();
    const collect = (rows: typeof model.rows) => { for (const row of rows) { seen.add(row.node.id); collect(row.branches.flatMap(branch => branch.rows)); } };
    collect(model.rows);
    for (const item of model.loose) seen.add(item.node.id);
    for (const node of graph.nodes) expect(seen.has(node.id), `节点 ${node.type} 不在流程视图里`).toBe(true);
    // 每个非执行输入口都枚举得出来源（不抛错即可；坏配置由 safeSpec 兜底）。
    for (const node of graph.nodes) {
      let spec;
      try { spec = nodeDefinition(node, graph, document); } catch { continue; }
      for (const port of spec.inputs) {
        if (port.type.kind === 'exec') continue;
        expect(() => flowSources(graph, document, node.id, port.id)).not.toThrow();
      }
    }
  });
});