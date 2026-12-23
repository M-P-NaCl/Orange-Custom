import { assignable, requiredType, createGraph, createNode, graphId, type EffectGraphDocument, type EffectGraph, type GraphNode } from './types';
import { tx } from '../text';
import { outputType } from './compiler';
import { nodeDefinition, propertyInputType, propertyPorts } from './registry';
import { sharedSubgraphId } from './sharedSubgraphs';
import { t } from '../text';

/**
 * FB-141：给一份图文档里**每一个 ID**（图／节点／连线／端口／变量／结构／字段）各发一个新 ID。
 * `cloneGraphDocument` 用它当种子表时，种子命中的一律沿用种子里的新 ID——复制一件带卡内储备的
 * 作品时，主图与各储备页共用同一张种子表，共享子图／记录／局部变量就能在每一页里落到**同一个**新 ID
 * （「各页函数同 ID」是 `shareGraphLibrary` 同步的不变量），各页独有的根图与专属变量才各自拿新 ID。
 */
export function graphDocumentIds(document: EffectGraphDocument, stablePortGraphId?: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const graph of document.graphs) {
    ids.set(graph.id, graphId('g'));
    graph.nodes.forEach(n => ids.set(n.id, graphId()));
    graph.edges.forEach(e => ids.set(e.id, graphId('e')));
    if (graph.id !== stablePortGraphId) for (const p of [...graph.inputs, ...graph.outputs]) ids.set(p.id, graphId('p'));
  }
  document.variables.forEach(v => ids.set(v.id, graphId('v')));
  document.records.forEach(r => { ids.set(r.id, graphId('r')); r.fields.forEach(f => ids.set(f.id, graphId('f'))); });
  return ids;
}

/** One edit/undo transaction for a connection, including automatic optional-value and finite-value adapters. */
export function connectGraphPorts(document: EffectGraphDocument, graph: EffectGraph, sourceId: string, sourcePort: string, targetId: string, targetPort: string, replacedEdgeId?: string): string[] {
  const source = graph.nodes.find(n => n.id === sourceId), target = graph.nodes.find(n => n.id === targetId);
  if (!source || !target) throw new Error(t('engine.edit_edge_node_missing'));
  const from = nodeDefinition(source, graph, document).outputs.find(p => p.id === sourcePort);
  const to = nodeDefinition(target, graph, document).inputs.find(p => p.id === targetPort);
  if (!from || !to || (from.type.kind === 'exec') !== (to.type.kind === 'exec')) throw new Error(t('engine.edit_port_kind_mismatch'));
  const kind = from.type.kind === 'exec' ? 'exec' : 'data';
  let type = outputType(source, sourcePort, graph, document);
  if (target.type === 'properties' && !['object', 'record'].includes(requiredType(type).kind)) throw new Error(t('engine.edit_needs_object'));
  const legacyEdge = source.type.startsWith('legacy:') || target.type.startsWith('legacy:');
  const finiteAdapter = kind === 'data' && !legacyEdge && to.type.kind === 'finite' && requiredType(type).kind === 'number';
  if (kind === 'data' && !legacyEdge && !assignable(type, to.type) && !finiteAdapter) throw new Error(tx('engine.edit_port_type_mismatch'));
  graph.edges = graph.edges.filter(e => e.id !== replacedEdgeId && (kind === 'data' ? e.target !== targetId || e.targetPort !== targetPort : e.source !== sourceId || e.sourcePort !== sourcePort));
  const inserted: string[] = [];
  let previous = sourceId, previousPort = sourcePort;
  if (kind === 'data' && (target.type === 'properties' || !['optional', 'any'].includes(to.type.kind))) {
    while (type.kind === 'optional') {
      const adapter = createNode('unwrap', { x: (source.position.x + target.position.x) / 2, y: Math.max(source.position.y, target.position.y) + 150 + inserted.length * 160 });
      graph.nodes.push(adapter); inserted.push(adapter.id);
      graph.edges.push({ id: graphId('e'), source: previous, sourcePort: previousPort, target: adapter.id, targetPort: 'value', kind: 'data' });
      previous = adapter.id; previousPort = 'value'; type = type.item;
    }
    if (finiteAdapter && type.kind === 'number') {
      const adapter = createNode('kit:toFinite', { x: (source.position.x + target.position.x) / 2, y: Math.max(source.position.y, target.position.y) + 150 + inserted.length * 160 });
      graph.nodes.push(adapter); inserted.push(adapter.id);
      graph.edges.push({ id: graphId('e'), source: previous, sourcePort: previousPort, target: adapter.id, targetPort: 'value', kind: 'data' });
      previous = adapter.id; previousPort = 'value';
    }
  }
  graph.edges.push({ id: graphId('e'), source: previous, sourcePort: previousPort, target: targetId, targetPort, kind });
  return inserted;
}

/** Keep same-type rewires intact; invalidate all old results when the source type changes. */
export function reconcilePropertyConnections(previous: EffectGraphDocument, next: EffectGraphDocument): void {
  for (const graph of next.graphs) {
    const old = previous.graphs.find(g => g.id === graph.id);
    if (!old) continue;
    let removed: boolean;
    do {
      removed = false;
      for (const node of graph.nodes.filter(n => n.type === 'properties')) {
        const before = old.nodes.find(n => n.id === node.id);
        if (!before) continue;
        const type = propertyInputType(node, graph, next);
        const changed = JSON.stringify(propertyInputType(before, old, previous)) !== JSON.stringify(type);
        const ports = propertyPorts(type, next);
        const count = graph.edges.length;
        graph.edges = graph.edges.filter(e => e.source !== node.id || !changed && ports.some(p => p.id === e.sourcePort));
        removed ||= graph.edges.length !== count;
      }
    } while (removed);
  }
}

/**
 * DEV-236：接受／提供的参数（端口）随选项或参数变化时（`choose` 的「可选」、`action:customEffect`
 * 的参数数量、`list` 的项目数、`kit:rangeSwitch`／`kit:enumSwitch` 的分支数、`action:showEffect`
 * 的落点／种类、`collection` 的运算、`selectArea` 的形状、`call`／`entry`／`return` 的签名、
 * `record` 的字段……），先前接在消失端口上的连线自动断开，并清掉消失输入端口的 `values`。
 * 放在 `GraphEditor` 的 `mutate` 语义编辑之后跑一次——`setConfig` 的各处早退与
 * `SchemaPanel` 改签名都走这条路，不必在每个改配置处各记一遍。
 * 删一条线可能改 `properties` 的输入推断、再让它的输出缩小，所以迭代到不再删线为止；
 * 描述不出来的节点（`nodeDefinition` 抛错，诊断另行点名）留住它的线与值，不当成没事发生。
 */
export function pruneStaleConnections(document: EffectGraphDocument): void {
  for (const graph of document.graphs) {
    let removed = true;
    while (removed) {
      removed = false;
      const specs = new Map<string, { inputs: Set<string>; outputs: Set<string> }>();
      for (const node of graph.nodes) {
        try {
          const spec = nodeDefinition(node, graph, document);
          specs.set(node.id, { inputs: new Set(spec.inputs.map(p => p.id)), outputs: new Set(spec.outputs.map(p => p.id)) });
        } catch { /* 未配好：诊断点名，留住连线 */ }
      }
      const before = graph.edges.length;
      graph.edges = graph.edges.filter(edge => {
        const source = specs.get(edge.source), target = specs.get(edge.target);
        return (source?.outputs.has(edge.sourcePort) ?? true) && (target?.inputs.has(edge.targetPort) ?? true);
      });
      removed = graph.edges.length !== before;
      for (const node of graph.nodes) {
        const spec = specs.get(node.id);
        if (!spec) continue;
        for (const key of Object.keys(node.values)) {
          // 「常量」的值不在输入端口上（`literal` 的 `values.value`），别当成多余清掉。
          if (node.type === 'literal' && key === 'value') continue;
          if (!spec.inputs.has(key)) delete node.values[key];
        }
      }
    }
  }
}

/**
 * `seed`（FB-141）：预先发好的 ID 表——种子命中的 ID 一律沿用种子里的新 ID，没命中的照旧现场发。
 * 复制带卡内储备的作品时，主图与每一页都用同一张种子表，共享子图才不会各页错位。
 */
export function cloneGraphDocument(document: EffectGraphDocument, stablePortGraphId?: string, seed?: ReadonlyMap<string, string>): EffectGraphDocument {
  const ids = new Map<string, string>(seed);
  const fresh = (key: string, make: () => string) => { if (!ids.has(key)) ids.set(key, make()); };
  for (const graph of document.graphs) {
    fresh(graph.id, () => graphId('g'));
    graph.nodes.forEach(n => fresh(n.id, () => graphId()));
    graph.edges.forEach(e => fresh(e.id, () => graphId('e')));
    if (graph.id !== stablePortGraphId) for (const p of [...graph.inputs, ...graph.outputs]) fresh(p.id, () => graphId('p'));
  }
  document.variables.forEach(v => fresh(v.id, () => graphId('v')));
  document.records.forEach(r => { fresh(r.id, () => graphId('r')); r.fields.forEach(f => fresh(f.id, () => graphId('f'))); });
  const replace = (value: unknown, key = ''): unknown => {
    if (Array.isArray(value)) return value.map(v => replace(v));
    if (value && typeof value === 'object') {
      if ('$ref' in value || key === 'subgraphSignature') return structuredClone(value);
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [ids.get(k) ?? k, replace(v, k)]));
    }
    return typeof value === 'string' && ['id', 'source', 'target', 'sourcePort', 'targetPort', 'group', 'graphId', 'functionId', 'conditionGraphId', 'variableId', 'recordId', '$record', 'field'].includes(key) ? ids.get(value) ?? value : value;
  };
  const copy = replace(document) as EffectGraphDocument;
  document.graphs.forEach((graph, graphIndex) => {
    const cloned = copy.graphs[graphIndex];
    const external = new Set<string>();
    graph.nodes.forEach((node, nodeIndex) => {
      if (node.type !== 'call' || !sharedSubgraphId(node)) return;
      external.add(node.id);
      cloned.nodes[nodeIndex].values = Object.fromEntries(Object.entries(node.values).map(([key, value]) => [key, replace(value)])) as GraphNode['values'];
    });
    graph.edges.forEach((edge, edgeIndex) => {
      if (external.has(edge.source)) cloned.edges[edgeIndex].sourcePort = edge.sourcePort;
      if (external.has(edge.target)) cloned.edges[edgeIndex].targetPort = edge.targetPort;
    });
  });
  return copy;
}

export function pasteNodes(graph: EffectGraph, selection: GraphNode[], source: EffectGraph) {
  const ids = new Map(selection.filter(n => n.type !== 'entry').map(n => [n.id, graphId()]));
  graph.nodes.push(...selection.filter(n => ids.has(n.id)).map(n => ({ ...structuredClone(n), id: ids.get(n.id)!, group: n.group ? ids.get(n.group) : undefined, position: { x: n.position.x + 50, y: n.position.y + 50 } })));
  graph.edges.push(...source.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(e => ({ ...e, id: graphId('e'), source: ids.get(e.source)!, target: ids.get(e.target)! })));
  return [...ids.values()];
}

export function extractSubgraph(document: EffectGraphDocument, graph: EffectGraph, selected: Set<string>, name: string): string {
  if (graph.nodes.some(n => selected.has(n.id) && ['entry', 'return'].includes(n.type))) throw new Error(tx('engine.edit_extract_excludes_entry'));
  const incoming = graph.edges.filter(e => !selected.has(e.source) && selected.has(e.target));
  const outgoing = graph.edges.filter(e => selected.has(e.source) && !selected.has(e.target));
  const execIn = incoming.filter(e => e.kind === 'exec'), execOut = outgoing.filter(e => e.kind === 'exec');
  const hasExecution = execIn.length || execOut.length || graph.edges.some(e => e.kind === 'exec' && selected.has(e.source));
  if (hasExecution && (execIn.length !== 1 || execOut.length > 1)) throw new Error(tx('engine.edit_extract_needs_exec_pair'));
  const fn = createGraph(hasExecution ? 'procedure' : 'function', name), entry = fn.nodes[0], end = createNode('return', { x: 900, y: 120 });
  const call = createNode('call', graph.nodes.find(n => selected.has(n.id))?.position); call.config.graphId = fn.id;
  fn.nodes.push(...graph.nodes.filter(n => selected.has(n.id)), end);
  fn.edges = graph.edges.filter(e => selected.has(e.source) && selected.has(e.target));
  const add = (source: string, sourcePort: string, target: string, targetPort: string, kind: 'data' | 'exec') => ({ id: graphId('e'), source, sourcePort, target, targetPort, kind });
  if (hasExecution) {
    fn.edges.push(add(entry.id, 'next', execIn[0].target, 'in', 'exec'));
    if (execOut[0]) fn.edges.push(add(execOut[0].source, execOut[0].sourcePort, end.id, 'in', 'exec'));
    else {
      const tails = fn.nodes.filter(n => selected.has(n.id) && !fn.edges.some(e => e.kind === 'exec' && e.source === n.id));
      if (tails.length !== 1) throw new Error(tx('engine.edit_extract_single_tail'));
      fn.edges.push(add(tails[0].id, 'next', end.id, 'in', 'exec'));
    }
  } else fn.edges.push(add(entry.id, 'next', end.id, 'in', 'exec'));
  const replacement = [];
  for (const edge of incoming.filter(e => e.kind === 'data')) {
    const parameter = { id: graphId('p'), label: tx('enginegraph.11140', { p0: fn.inputs.length + 1 }), type: outputType(graph.nodes.find(n => n.id === edge.source)!, edge.sourcePort, graph, document) };
    fn.inputs.push(parameter); fn.edges.push(add(entry.id, parameter.id, edge.target, edge.targetPort, 'data'));
    replacement.push(add(edge.source, edge.sourcePort, call.id, parameter.id, 'data'));
  }
  for (const edge of outgoing.filter(e => e.kind === 'data')) {
    const parameter = { id: graphId('p'), label: tx('enginegraph.11141', { p0: fn.outputs.length + 1 }), type: outputType(graph.nodes.find(n => n.id === edge.source)!, edge.sourcePort, graph, document) };
    fn.outputs.push(parameter); fn.edges.push(add(edge.source, edge.sourcePort, end.id, parameter.id, 'data'));
    replacement.push(add(call.id, parameter.id, edge.target, edge.targetPort, 'data'));
  }
  if (execIn[0]) replacement.push(add(execIn[0].source, execIn[0].sourcePort, call.id, 'in', 'exec'));
  if (execOut[0]) replacement.push(add(call.id, 'next', execOut[0].target, execOut[0].targetPort, 'exec'));
  graph.nodes = graph.nodes.filter(n => !selected.has(n.id)); graph.nodes.push(call);
  graph.edges = graph.edges.filter(e => !selected.has(e.source) && !selected.has(e.target)); graph.edges.push(...replacement);
  document.graphs.push(fn); return fn.id;
}
