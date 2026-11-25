import type { Hook, Script, PassiveEffect, Value } from '../types';
import { tx } from '../text';
import type { NodeCategoryId } from './catalogMetadata';

export type ObjectKind = 'unit' | 'player' | 'npc' | 'character' | 'card' | 'cardDefinition' | 'panel' | 'map' | 'reserve' | 'reserveDefinition' | 'game' | 'event' | 'battle';
export interface ObjectReference { $ref: ObjectKind; id: string }
export interface RecordValue { $record: string; fields: Record<string, Value> }
export type TypeDescriptor =
  | { kind: 'any' | 'number' | 'finite' | 'boolean' | 'text' | 'exec' | 'music' }
  | { kind: 'enum'; values: string[] }
  | { kind: 'object'; object: ObjectKind; alternatives?: ObjectKind[] }
  | { kind: 'list' | 'optional'; item: TypeDescriptor }
  | { kind: 'record'; id: string };
export interface GraphPort { id: string; label: string; type: TypeDescriptor; default?: Value }
export interface GraphNode {
  id: string; type: string; position: { x: number; y: number };
  config: Record<string, unknown>; values: Record<string, Value>;
  label?: string; comment?: string; group?: string; collapsed?: boolean;
}
export interface GraphEdge { id: string; source: string; sourcePort: string; target: string; targetPort: string; kind: 'exec' | 'data' }
export interface GraphVariable { id: string; name: string; type: TypeDescriptor; scope: 'local' | 'memory' | 'reserve' | 'card'; default: Value }
export interface GraphRecord { id: string; name: string; fields: (GraphPort & { default: Value })[] }
export interface EffectGraph {
  id: string; name: string; kind: 'event' | 'passive' | 'function' | 'procedure'; hook?: Hook;
  nodes: GraphNode[]; edges: GraphEdge[]; inputs: GraphPort[]; outputs: GraphPort[];
  viewport?: { x: number; y: number; zoom: number };
}
export interface EffectGraphDocument { version: 2; graphs: EffectGraph[]; variables: GraphVariable[]; records: GraphRecord[] }
export interface GraphDiagnostic { severity: 'error' | 'warning'; message: string; graphId?: string; nodeId?: string; portId?: string }
export interface GraphCompilation {
  scripts: Script[]; passiveEffect?: PassiveEffect; program: EffectGraphDocument;
  diagnostics: GraphDiagnostic[]; sourceMap: Record<string, { graphId: string; nodeId: string }>;
}
export interface NodeDefinition {
  type: string; label: string; category: string; description: string;
  categoryId?: NodeCategoryId;
  mode: 'pure' | 'action' | 'control' | 'entry'; passive: boolean;
  inputs: GraphPort[]; outputs: GraphPort[]; config?: Record<string, unknown>;
  help?: { example: string; notes: string[] };
  configOptions?: Record<string, [string, string][]>;
  outputRegions?: Record<string, string[]>;
}
export const t = {
  music: { kind: 'music' } as TypeDescriptor,
  any: { kind: 'any' } as TypeDescriptor, exec: { kind: 'exec' } as TypeDescriptor,
  number: { kind: 'number' } as TypeDescriptor, finite: { kind: 'finite' } as TypeDescriptor,
  boolean: { kind: 'boolean' } as TypeDescriptor, text: { kind: 'text' } as TypeDescriptor,
  object: (object: ObjectKind): TypeDescriptor => ({ kind: 'object', object }),
  list: (item: TypeDescriptor): TypeDescriptor => ({ kind: 'list', item }),
  optional: (item: TypeDescriptor): TypeDescriptor => ({ kind: 'optional', item }),
};
export function typeLabel(type: TypeDescriptor): string {
  if (type.kind === 'object') return [type.object, ...(type.alternatives ?? [])].map(kind => objectLabels[kind]).join(' / ');
  if (type.kind === 'list') return tx('graph.type.list', { item: typeLabel(type.item) });
  if (type.kind === 'optional') return tx('graph.type.optional', { item: typeLabel(type.item) });
  if (type.kind === 'record') return tx('graph.type.record');
  if (type.kind === 'enum') return type.values.join(' / ');
  return ({ any: tx('graph.type.any'), number: tx('graph.type.number'), finite: tx('graph.type.finite'), boolean: tx('graph.type.boolean'), text: tx('graph.type.text'), exec: tx('graph.type.exec'), music: tx('music.label') })[type.kind];
}
export const objectLabels: Record<ObjectKind, string> = { unit: tx('graph.object_label.unit'), player: tx('graph.object_label.player'), npc: tx('graph.object_label.npc'), character: tx('graph.object_label.character'), card: tx('graph.object_label.card'), cardDefinition: tx('graph.object_label.card_definition'), panel: tx('graph.object_label.panel'), map: tx('graph.object_label.map'), reserve: tx('graph.object_label.reserve'), reserveDefinition: tx('graph.object_label.reserve_definition'), game: tx('graph.object_label.game'), event: tx('graph.object_label.event'), battle: tx('graph.object_label.battle') };
/** Unit, player and npc share one interchangeable creature type; the kind is marked by properties instead of port types. */
export const creatureKinds: ObjectKind[] = ['unit', 'player', 'npc'];
export function assignable(from: TypeDescriptor, to: TypeDescriptor): boolean {
  if (to.kind === 'any') return from.kind !== 'exec';
  if (from.kind === 'optional') return assignable(from.item, to);
  if (from.kind === 'any') return false;
  if (to.kind === 'optional') return assignable(from, to.item);
  if (from.kind === 'finite' && to.kind === 'number') return true;
  if (from.kind === 'enum' && to.kind === 'text') return true;
  if (from.kind !== to.kind) return false;
  if (from.kind === 'object' && to.kind === 'object') return [from.object, ...(from.alternatives ?? [])].every(source =>
    [to.object, ...(to.alternatives ?? [])].some(target => creatureKinds.includes(source) && creatureKinds.includes(target) || source === target));
  if (from.kind === 'record' && to.kind === 'record') return from.id === to.id;
  if (from.kind === 'list' && to.kind === 'list') return assignable(from.item, to.item);
  if (from.kind === 'enum' && to.kind === 'enum') return from.values.every(v => to.values.includes(v));
  return true;
}
export function valueType(value: Value): TypeDescriptor {
  if (value === null) return t.optional(t.any);
  if (Array.isArray(value)) return t.list(value.length ? valueType(value[0]) : t.any);
  if (typeof value === 'object') {
    if ('$music' in value) return t.music;
    if ('$ref' in value) return t.object(value.$ref);
    if ('$record' in value) return { kind: 'record', id: value.$record };
    return t.number;
  }
  return typeof value === 'number' ? t.finite : typeof value === 'boolean' ? t.boolean : t.text;
}
export function isReference(value: Value): value is ObjectReference { return !!value && typeof value === 'object' && !Array.isArray(value) && '$ref' in value; }
export function graphId(prefix = 'n'): string { return `${prefix}-${crypto.randomUUID()}`; }
export function createNode(type: string, position = { x: 100, y: 100 }): GraphNode { return { id: graphId(), type, position, config: {}, values: {} }; }
export function createGraph(kind: EffectGraph['kind'], name: string, hook?: Hook): EffectGraph {
  const entry = createNode('entry', { x: 40, y: 100 });
  return { id: graphId('g'), name, kind, hook, nodes: [entry], edges: [], inputs: [], outputs: [] };
}

export function requiredType(type: TypeDescriptor): TypeDescriptor { return type.kind === 'optional' ? requiredType(type.item) : type; }
