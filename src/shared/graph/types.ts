import type { Hook, Script, PassiveEffect, Value } from '../types';
import { tx } from '../text';
import type { NodeCategoryId } from './catalogMetadata';

export type ObjectKind = 'unit' | 'player' | 'npc' | 'follower' | 'character' | 'card' | 'cardDefinition' | 'panel' | 'map' | 'reserve' | 'reserveDefinition' | 'game' | 'event' | 'battle' | 'active' | 'activeDefinition';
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
export type GraphTriggerLocation = 'field' | 'hand';
export interface EffectGraph {
  id: string; name: string; kind: 'event' | 'passive' | 'function' | 'procedure'; hook?: Hook;
  /** 旗帜/场地卡的标准事件图可选择场上全功率响应，或手牌只读记录响应。 */
  triggerLocation?: GraphTriggerLocation;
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
export const objectLabels: Record<ObjectKind, string> = { unit: tx('graph.object_label.unit'), player: tx('graph.object_label.player'), npc: tx('graph.object_label.npc'), follower: tx('graph.object_label.follower'), character: tx('graph.object_label.character'), card: tx('graph.object_label.card'), cardDefinition: tx('graph.object_label.card_definition'), panel: tx('graph.object_label.panel'), map: tx('graph.object_label.map'), reserve: tx('graph.object_label.reserve'), reserveDefinition: tx('graph.object_label.reserve_definition'), game: tx('graph.object_label.game'), event: tx('graph.object_label.event'), battle: tx('graph.object_label.battle'), active: tx('graph.object_label.active'), activeDefinition: tx('graph.object_label.active_definition') };
/** Unit, player, npc and follower share one interchangeable creature type; the kind is marked by properties instead of port types. */
export const creatureKinds: ObjectKind[] = ['unit', 'player', 'npc', 'follower'];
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
/**
 * 常量类型（真人 2026-11-28：「常量」节点以前只能出数值／布尔／文本，所以一件作品定义没法当常量往下传；
 * 「创建列表」也因此在手动填写时只能填数字）。节点配置里存的是下面这些 id 字符串，端口类型一律由
 * `constantType` 现算——这张表是那颗节点的属性下拉、注册表的取值校验、编译与运行时兜底的唯一来源。
 * 「任意」不在这里：它只对创建列表有意义（＝不限制、按填进去的值判断类型），常量选了它就几乎连不出去。
 */
export const constantValueTypes = ['number', 'finite', 'boolean', 'text', 'cardDefinition', 'character', 'map', 'reserveDefinition'] as const;
/** 能当常量持有、并且能在节点里直接「选择作品」的那四种定义。 */
export const constantObjectKinds = ['cardDefinition', 'character', 'map', 'reserveDefinition'] as const;
export function constantType(value: unknown): TypeDescriptor {
  const id = String(value);
  if (id === 'number') return t.number;
  if (id === 'finite') return t.finite;
  if (id === 'boolean') return t.boolean;
  if (id === 'text') return t.text;
  return (constantObjectKinds as readonly string[]).includes(id) ? t.object(id as ObjectKind) : t.any;
}
/** 没填值时的兜底：文本空串、布尔 false、对象引用留空（null），数值仍是 0（沿用旧版读法）。 */
export function constantDefault(type: TypeDescriptor): Value {
  return type.kind === 'text' ? '' : type.kind === 'boolean' ? false : type.kind === 'object' ? null : 0;
}
export function graphId(prefix = 'n'): string { return `${prefix}-${crypto.randomUUID()}`; }
export function createNode(type: string, position = { x: 100, y: 100 }): GraphNode { return { id: graphId(), type, position, config: {}, values: {} }; }
export function createGraph(kind: EffectGraph['kind'], name: string, hook?: Hook): EffectGraph {
  const entry = createNode('entry', { x: 40, y: 100 });
  return { id: graphId('g'), name, kind, hook, nodes: [entry], edges: [], inputs: [], outputs: [] };
}

export function requiredType(type: TypeDescriptor): TypeDescriptor { return type.kind === 'optional' ? requiredType(type.item) : type; }
