import { z } from 'zod';
import type { Catalog, Definition, SubgraphDefinition } from '../types';
import { inlineReservesOf } from '../inlineReserves';
// DEV-75：「这个入口按只读记录跑」这一条判定只有 effectRoots 一份（编译器、引擎派发、这里三处同源），
// 免得界面放行、跑起来才报「在手记录不能调用含有状态修改、选择或随机节点的子图」。
import { isRecordOnlyEvent } from '../effectRoots';
import { EffectLocationError } from '../effectErrors';
import { tx } from '../text';
import { convenienceNodes, predicateKits } from './convenience';
import type { EffectGraph, EffectGraphDocument, GraphNode, GraphPort, TypeDescriptor } from './types';

export interface SubgraphSignature {
  name: string;
  kind: 'function' | 'procedure';
  inputs: GraphPort[];
  outputs: GraphPort[];
}

const callbackOperations = new Set(['filter', 'map', 'find', 'count', 'sort', 'sum']);
export function usesSubgraphCallback(node: GraphNode) {
  return predicateKits.has(node.type) || node.type === 'collection' && callbackOperations.has(String(node.config.operation));
}

export function sharedSubgraphId(node: GraphNode): string | undefined {
  return (node.type === 'call' || usesSubgraphCallback(node)) && typeof node.config.subgraphId === 'string' ? node.config.subgraphId : undefined;
}

export function localSubgraphId(node: GraphNode): string | undefined {
  if (sharedSubgraphId(node)) return undefined;
  const value = node.type === 'call' ? node.config.graphId : usesSubgraphCallback(node) ? node.config.functionId : undefined;
  return typeof value === 'string' && value ? value : undefined;
}

export function publicSubgraph(work: SubgraphDefinition) {
  const graph = work.effectGraph.graphs.find(item => item.id === work.entryGraphId);
  if (!graph || graph.kind !== 'function' && graph.kind !== 'procedure') throw new Error(tx('subgraph.invalid_entry'));
  return graph;
}

export function subgraphSignature(graph: EffectGraph, name = graph.name): SubgraphSignature {
  if (graph.kind !== 'function' && graph.kind !== 'procedure') throw new Error(tx('subgraph.invalid_entry'));
  return { name, kind: graph.kind, inputs: graph.inputs, outputs: graph.outputs };
}

export function subgraphReference(work: SubgraphDefinition): Record<string, unknown> {
  return { subgraphId: work.id, subgraphSignature: structuredClone(subgraphSignature(publicSubgraph(work), work.name)) };
}

function portable(type: TypeDescriptor): boolean {
  if (type.kind === 'list' || type.kind === 'optional') return portable(type.item);
  return type.kind !== 'record' && type.kind !== 'exec';
}

export function validPublicPorts(signature: SubgraphSignature) {
  return [signature.inputs, signature.outputs].every(ports =>
    new Set(ports.map(port => port.id)).size === ports.length &&
    ports.every(port => !['next', 'in'].includes(port.id) && portable(port.type)));
}

export function referenceSignature(node: GraphNode): SubgraphSignature {
  const value = node.config.subgraphSignature as SubgraphSignature | undefined;
  if (!value) throw new Error(tx('subgraph.invalid_signature'));
  return value;
}

export function subgraphReferenceSchema(port: z.ZodTypeAny) {
  return z.object({ name: z.string().max(100), kind: z.enum(['function', 'procedure']), inputs: z.array(port).max(64), outputs: z.array(port).max(64) });
}

function typeKey(type: TypeDescriptor): string {
  if (type.kind === 'list' || type.kind === 'optional') return `${type.kind}:${typeKey(type.item)}`;
  if (type.kind === 'enum') return `enum:${JSON.stringify([...new Set(type.values)].sort())}`;
  if (type.kind === 'object') return `object:${type.object}`;
  return type.kind;
}

export function compatibleSubgraph(previous: SubgraphSignature, current: SubgraphSignature): boolean {
  const matches = (before: GraphPort[], after: GraphPort[]) => before.length === after.length && before.every(port =>
    after.some(next => next.id === port.id && typeKey(next.type) === typeKey(port.type) && (port.default === undefined || next.default !== undefined)));
  return previous.kind === current.kind && matches(previous.inputs, current.inputs) && matches(previous.outputs, current.outputs);
}

export function resolveSubgraph(catalog: Pick<Catalog, 'subgraphs'>, node: GraphNode) {
  const id = sharedSubgraphId(node);
  const work = id && Object.hasOwn(catalog.subgraphs ?? {}, id) ? catalog.subgraphs?.[id] : undefined;
  if (!work) throw new Error(tx('subgraph.missing', { id: id ?? '' }));
  const graph = publicSubgraph(work);
  if (!compatibleSubgraph(referenceSignature(node), subgraphSignature(graph))) throw new Error(tx('subgraph.incompatible', { name: work.name }));
  return { work, graph };
}

const recordActions = new Set(['action:setMarker', 'action:log', 'action:notice']);
const recordBlocked = new Set(['random', 'rollDie', 'choose', 'choosePublic',
  ...convenienceNodes.filter(node => !node.passive).map(node => node.type)]);

function reachableNodes(graph: EffectGraph) {
  const adjacent = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const from = edge.kind === 'exec' ? edge.source : edge.target;
    const to = edge.kind === 'exec' ? edge.target : edge.source;
    const targets = adjacent.get(from) ?? [];
    targets.push(to);
    adjacent.set(from, targets);
  }
  const seen = new Set<string>();
  const entry = graph.nodes.find(node => node.type === 'entry');
  const queue = entry ? [entry.id] : [];
  for (const id of queue) {
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(adjacent.get(id) ?? []));
  }
  return graph.nodes.filter(node => seen.has(node.id));
}

function validateSharedRecordCalls(definitions: Definition[], catalog: Pick<Catalog, 'subgraphs'>) {
  const safe = new Set<EffectGraph>();
  function checkShared(target: { work: Definition; graph: EffectGraph }): boolean {
    const seen = new Set<EffectGraph>();
    const queue = [target];
    for (const { work, graph } of queue) {
      if (safe.has(graph) || seen.has(graph)) continue;
      seen.add(graph);
      for (const node of reachableNodes(graph)) {
        if (recordBlocked.has(node.type) || node.type.startsWith('action:') && !recordActions.has(node.type)) return false;
        const id = localSubgraphId(node);
        const local = id && work.effectGraph?.graphs.find(item => item.id === id);
        if (local) queue.push({ work, graph: local });
        if (sharedSubgraphId(node)) queue.push(resolveSubgraph(catalog, node));
      }
    }
    for (const graph of seen) safe.add(graph);
    return true;
  }
  for (const work of definitions) {
    // DEV-75：这一圈从前是「普通卡片才查、GIFT / BANNER 整件作品跳过」；现在改成逐图问 isRecordOnlyEvent，
    // 于是手牌里 BANNER 那条「获得此卡时」只读图也一起受这条约束（它调一个会改状态的共享子图，保存当场就该点名）。
    if (work.kind !== 'card') continue;
    const graphs = work.effectGraph?.graphs ?? [];
    const scanned = new Set<EffectGraph>();
    const queue = graphs.filter(graph => graph.kind === 'event' && isRecordOnlyEvent(work, graph.hook));
    for (const graph of queue) {
      if (scanned.has(graph)) continue;
      scanned.add(graph);
      for (const node of reachableNodes(graph)) {
        const id = localSubgraphId(node);
        const local = id && graphs.find(item => item.id === id);
        if (local) queue.push(local);
        if (!sharedSubgraphId(node) || checkShared(resolveSubgraph(catalog, node))) continue;
        throw new EffectLocationError(tx('subgraph.caller_error', { name: work.name, message: tx('subgraph.record_only') }),
          { definitionId: work.id, graphId: graph.id, nodeId: node.id, blockId: node.id });
      }
    }
  }
}

/** Traverse graph identities within each work. Ordinary content links do not execute a graph. */
export function validateSharedSubgraphs(definitions: Definition[], catalog: Pick<Catalog, 'subgraphs'>) {
  const checked = new Set<string>();
  const active = new Set<string>();
  const stack: { owner: Definition; graph: EffectGraph; cursor: number; key: string }[] = [];
  const enter = (owner: Definition, graph: EffectGraph) => {
    const key = JSON.stringify([owner.id, graph.id]);
    if (checked.has(key)) return;
    stack.push({ owner, graph, cursor: 0, key });
    active.add(key);
  };
  for (const definition of definitions) for (const owner of [definition, ...inlineReservesOf(definition)]) {
    for (const graph of owner.effectGraph?.graphs ?? []) {
      enter(owner, graph);
      while (stack.length) {
        const frame = stack[stack.length - 1];
        const node = frame.graph.nodes[frame.cursor++];
        if (!node) {
          active.delete(frame.key);
          checked.add(frame.key);
          stack.pop();
          continue;
        }
        try {
          const localId = localSubgraphId(node);
          const local = localId && frame.owner.effectGraph?.graphs.find(item => item.id === localId);
          const target = sharedSubgraphId(node) ? resolveSubgraph(catalog, node) : local ? { work: frame.owner, graph: local } : undefined;
          if (!target) continue;
          const targetKey = JSON.stringify([target.work.id, target.graph.id]);
          if (active.has(targetKey)) {
            const chain = [...stack.map(item => `${item.owner.name} / ${item.graph.name}`), `${target.work.name} / ${target.graph.name}`].join(' → ');
            throw new Error(tx('subgraph.cycle', { chain }));
          }
          enter(target.work, target.graph);
        } catch (error) {
          throw new EffectLocationError(tx('subgraph.caller_error', { name: frame.owner.name, message: String(error instanceof Error ? error.message : error) }),
            { definitionId: frame.owner.id, graphId: frame.graph.id, nodeId: node.id, blockId: node.id });
        }
      }
    }
  }
  validateSharedRecordCalls(definitions, catalog);
}

export function sharedSubgraphDependencies(document: EffectGraphDocument | undefined): string[] {
  return [...new Set(document?.graphs.flatMap(graph => graph.nodes.flatMap(node => {
    const id = sharedSubgraphId(node);
    return id ? [id] : [];
  })) ?? [])];
}

export function withSharedSubgraphs(
  selected: Definition[], available: ReadonlyMap<string, Definition>,
  options: { existing?: ReadonlyMap<string, Definition>; transferable?: boolean } = {},
): Definition[] {
  const included = new Map(selected.map(definition => [definition.id, definition]));
  for (const definition of included.values()) {
    const documents = [definition, ...inlineReservesOf(definition)].map(owner => owner.effectGraph);
    for (const id of documents.flatMap(sharedSubgraphDependencies)) {
      if (included.has(id)) continue;
      const candidate = available.get(id);
      if ((!candidate || candidate.locked && options.transferable) && options.existing?.get(id)?.kind === 'subgraph') continue;
      if (candidate?.kind !== 'subgraph') throw new Error(tx('subgraph.missing', { id }));
      if (candidate.locked && options.transferable) throw new Error(tx('subgraph.locked', { name: candidate.name }));
      included.set(id, candidate);
    }
  }
  return [...included.values()];
}

export function refreshSharedSignatures(document: EffectGraphDocument, catalog: Catalog) {
  const next = structuredClone(document);
  for (const graph of next.graphs) for (const node of graph.nodes) {
    if (!sharedSubgraphId(node)) continue;
    try {
      const { work } = resolveSubgraph(catalog, node);
      Object.assign(node.config, subgraphReference(work));
    } catch {
      // Keep the saved ports visible so a broken reference can still be diagnosed.
    }
  }
  return next;
}
