import type { Catalog, SubgraphDefinition } from '../types';
import { EffectLocationError } from '../effectErrors';
import { tx } from '../text';
import { cloneGraphDocument } from './editing';
import { graphDocumentSchema } from './compiler';
import { localSubgraphId, resolveSubgraph, sharedSubgraphId, subgraphReference, usesSubgraphCallback } from './sharedSubgraphs';
import { createGraph, graphId, type EffectGraph, type EffectGraphDocument, type GraphNode } from './types';

export function createSubgraphWork(name: string, author: string, entry: EffectGraph, effectGraph: EffectGraphDocument): SubgraphDefinition {
  return { id: graphId('subgraph'), kind: 'subgraph', entryGraphId: entry.id, name, author, description: '', revision: 1, scripts: [], effectGraph };
}

export function newSubgraphWork(kind: 'function' | 'procedure', author: string): SubgraphDefinition {
  const name = kind === 'function' ? tx('subgraph.function') : tx('subgraph.procedure');
  const entry = createGraph(kind, name);
  return createSubgraphWork(name, author, entry, { version: 2, graphs: [entry], variables: [], records: [] });
}

export function copySubgraphDocument(document: EffectGraphDocument, entryId: string, privateReserves = new Set<string>(), ownerId?: string, allowRoot = false): EffectGraphDocument {
  const graphs = new Map(document.graphs.map(graph => [graph.id, graph]));
  const included = new Map<string, EffectGraph>();
  const variables = new Set<string>();
  const records = new Set<string>();
  const recordById = new Map(document.records.map(record => [record.id, record]));
  function inspect(value: unknown, key = '') {
    if (Array.isArray(value)) { value.forEach(item => inspect(item)); return; }
    if (typeof value === 'string' && key === 'variableId') variables.add(value);
    if (typeof value === 'string' && ['recordId', '$record'].includes(key)) includeRecord(value);
    if (!value || typeof value !== 'object') return;
    const fields = value as Record<string, unknown>;
    if (fields.kind === 'record' && typeof fields.id === 'string') includeRecord(fields.id);
    for (const [field, child] of Object.entries(fields)) inspect(child, field);
  }
  function includeRecord(id: string) {
    if (records.has(id)) return;
    records.add(id);
    inspect(recordById.get(id)?.fields);
  }
  const queue = [entryId];
  for (const id of queue) {
    if (included.has(id)) continue;
    const graph = graphs.get(id);
    if (!graph || !(allowRoot && id === entryId) && graph.kind !== 'function' && graph.kind !== 'procedure') throw new Error(tx('subgraph.invalid_entry'));
    included.set(id, graph);
    for (const node of graph.nodes) {
      const fail = (message: string): never => { throw new EffectLocationError(message, { definitionId: ownerId, graphId: graph.id, nodeId: node.id, blockId: node.id }); };
      const variable = document.variables.find(item => item.id === node.config.variableId);
      if (!allowRoot && variable && variable.scope !== 'local') fail(tx('subgraph.scope'));
      if (privateReserves.has(String(node.config.reserveId))) fail(tx('subgraph.private_reserve'));
      const local = localSubgraphId(node);
      if (local) queue.push(local);
    }
    inspect(graph);
  }
  const usedVariables = document.variables.filter(variable => variables.has(variable.id));
  inspect(usedVariables);
  return structuredClone({ version: 2, graphs: [...included.values()], variables: usedVariables, records: document.records.filter(record => records.has(record.id)) });
}

export function replaceLocalSubgraph(document: EffectGraphDocument, work: SubgraphDefinition): number {
  let replacements = 0;
  document.graphs = document.graphs.filter(graph => graph.id !== work.entryGraphId);
  for (const graph of document.graphs) for (const node of graph.nodes) {
    if (localSubgraphId(node) !== work.entryGraphId) continue;
    delete node.config.graphId;
    delete node.config.functionId;
    Object.assign(node.config, subgraphReference(work));
    replacements++;
  }
  return replacements;
}

/** Copies the selected call's dependency tree into the destination. Other call sites stay shared. */
export function localizeSharedSubgraphs(document: EffectGraphDocument, calls: { graphId: string; nodeId: string }[], catalog: Pick<Catalog, 'subgraphs'>, migration = false) {
  const next = structuredClone(document);
  const copies = new Map<string, { entry: EffectGraph; ports: Map<string, string> }>();
  const active: SubgraphDefinition[] = [];
  let protectedCopy = false;
  function localize(graph: EffectGraph, node: GraphNode): EffectGraph {
    const { work, graph: entry } = resolveSubgraph(catalog, node);
    if (work.locked && !migration) throw new Error(tx('subgraph.locked', { name: work.name }));
    protectedCopy ||= !!work.locked;
    if (active.some(item => item.id === work.id)) {
      throw new Error(tx('subgraph.cycle', { chain: [...active, work].map(item => item.name).join(' → ') }));
    }
    let copy = copies.get(work.id);
    if (!copy) {
      active.push(work);
      const cloned = cloneGraphDocument(copySubgraphDocument(work.effectGraph, entry.id));
      const localEntry = cloned.graphs[0];
      localEntry.name = work.name;
      const publicPorts = [...entry.inputs, ...entry.outputs];
      const localPorts = [...localEntry.inputs, ...localEntry.outputs];
      copy = { entry: localEntry, ports: new Map(publicPorts.map((port, index) => [port.id, localPorts[index].id])) };
      next.graphs.push(...cloned.graphs);
      next.variables.push(...cloned.variables);
      next.records.push(...cloned.records);
      if (next.graphs.length > 128 || next.variables.length > 128 || next.records.length > 64) throw new Error(tx('subgraph.detach_size'));
      for (const helper of cloned.graphs) for (const nested of helper.nodes) {
        if (sharedSubgraphId(nested)) localize(helper, nested);
      }
      active.pop();
      copies.set(work.id, copy);
    }
    delete node.config.subgraphId;
    delete node.config.subgraphSignature;
    if (usesSubgraphCallback(node)) node.config.functionId = copy.entry.id;
    else {
      node.config.graphId = copy.entry.id;
      const ports = copy.ports;
      for (const edge of graph.edges) {
        if (edge.source === node.id) edge.sourcePort = ports.get(edge.sourcePort) ?? edge.sourcePort;
        if (edge.target === node.id) edge.targetPort = ports.get(edge.targetPort) ?? edge.targetPort;
      }
      node.values = Object.fromEntries(Object.entries(node.values).map(([id, value]) => [ports.get(id) ?? id, value]));
    }
    return copy.entry;
  }
  const entries = calls.map(({ graphId, nodeId }) => {
    const caller = next.graphs.find(graph => graph.id === graphId);
    const selected = caller?.nodes.find(node => node.id === nodeId);
    if (!caller || !selected || !sharedSubgraphId(selected)) throw new Error(tx('subgraph.invalid_entry'));
    return localize(caller, selected).id;
  });
  graphDocumentSchema.parse(next);
  Object.assign(document, next);
  return { entries, protectedCopy };
}

export function detachSharedSubgraph(document: EffectGraphDocument, callerGraphId: string, callerNodeId: string, catalog: Catalog): string {
  return localizeSharedSubgraphs(document, [{ graphId: callerGraphId, nodeId: callerNodeId }], catalog).entries[0];
}
