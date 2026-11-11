import { assignable, requiredType, createGraph, createNode, graphId, type EffectGraphDocument, type EffectGraph, type GraphNode } from './types';
import { tx } from '../text';
import { outputType } from './compiler';
import { nodeDefinition, propertyInputType, propertyPorts } from './registry';
import { t } from '../text';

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

export function cloneGraphDocument(document: EffectGraphDocument): EffectGraphDocument {
  const ids = new Map<string, string>();
  for (const graph of document.graphs) {
    ids.set(graph.id, graphId('g')); graph.nodes.forEach(n => ids.set(n.id, graphId())); graph.edges.forEach(e => ids.set(e.id, graphId('e')));
    for (const p of [...graph.inputs, ...graph.outputs]) ids.set(p.id, graphId('p'));
  }
  document.variables.forEach(v => ids.set(v.id, graphId('v')));
  document.records.forEach(r => { ids.set(r.id, graphId('r')); r.fields.forEach(f => ids.set(f.id, graphId('f'))); });
  const replace = (value: unknown, key = ''): unknown => {
    if (Array.isArray(value)) return value.map(v => replace(v));
    if (value && typeof value === 'object') {
      if ('$ref' in value) return structuredClone(value);
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [ids.get(k) ?? k, replace(v, k)]));
    }
    return typeof value === 'string' && ['id', 'source', 'target', 'sourcePort', 'targetPort', 'group', 'graphId', 'functionId', 'variableId', 'recordId', '$record', 'field'].includes(key) ? ids.get(value) ?? value : value;
  };
  return replace(document) as EffectGraphDocument;
}

export function pasteNodes(graph: EffectGraph, selection: GraphNode[], source: EffectGraph) {
  const ids = new Map(selection.filter(n => n.type !== 'entry').map(n => [n.id, graphId()]));
  graph.nodes.push(...selection.filter(n => ids.has(n.id)).map(n => ({ ...structuredClone(n), id: ids.get(n.id)!, group: n.group ? ids.get(n.group) : undefined, position: { x: n.position.x + 50, y: n.position.y + 50 } })));
  graph.edges.push(...source.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(e => ({ ...e, id: graphId('e'), source: ids.get(e.source)!, target: ids.get(e.target)! })));
  return [...ids.values()];
}

export function importGraphTemplate(document: EffectGraphDocument, template: EffectGraphDocument) {
  const copy = cloneGraphDocument(template);
  document.variables.push(...copy.variables); document.records.push(...copy.records);
  for (const graph of copy.graphs) {
    const existing = document.graphs.find(g => g.kind === graph.kind && (g.kind === 'event' ? g.hook === graph.hook : g.kind === 'passive'));
    if (!existing) { document.graphs.push(graph); continue; }
    const entry = graph.nodes.find(n => n.type === 'entry'), targetEntry = existing.nodes.find(n => n.type === 'entry');
    if (!entry || !targetEntry) throw new Error(tx('engine.edit_template_no_entry'));
    let tail = targetEntry.id; const visited = new Set<string>();
    while (true) {
      if (visited.has(tail)) throw new Error(tx('engine.edit_template_needs_acyclic')); visited.add(tail);
      const edge = existing.edges.find(e => e.kind === 'exec' && e.source === tail && e.sourcePort === 'next'); if (!edge) break; tail = edge.target;
    }
    existing.nodes.push(...graph.nodes.filter(n => n.id !== entry.id));
    existing.edges.push(...graph.edges.map(e => e.source === entry.id ? { ...e, source: e.kind === 'exec' ? tail : targetEntry.id } : e));
  }
  return copy.graphs[0]?.kind === 'event' ? document.graphs.find(g => g.hook === copy.graphs[0].hook)?.id : copy.graphs[0]?.id;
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
