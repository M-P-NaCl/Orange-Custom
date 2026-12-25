import type { ActiveDefinition, ActiveInstance, Catalog, Definition } from './types';
import { t } from './text';

export function findActiveDefinition(catalog: Catalog, id: string): ActiveDefinition | undefined {
  return catalog.actives?.[id];
}
export function activeDefsFor(catalog: Catalog, owner: Definition | undefined): ActiveDefinition[] {
  if (!owner || !('activeIds' in owner)) return [];
  const out: ActiveDefinition[] = [];
  for (const id of owner.activeIds ?? []) { const d = catalog.actives?.[id]; if (d) out.push(d); }
  return out;
}
export function initialCooldown(def: ActiveDefinition): number { return def.cooldownAmount === 'infinite' ? 1 : def.cooldownAmount; }
export function isUsesFull(def: ActiveDefinition, inst: ActiveInstance): boolean {
  return def.maxUses !== 'infinite' && !inst.usesInfinite && inst.uses >= def.maxUses;
}
export function maxUsesOf(def: ActiveDefinition): number { return def.maxUses === 'infinite' ? Infinity : def.maxUses; }
export function defaultActiveGraph(id: string): import('./graph/types').EffectGraphDocument {
  return { version: 2, graphs: [{ id: `${id}-graph`, name: t('active.default_graph_name'), kind: 'event', hook: 'onPlay', inputs: [], outputs: [], nodes: [{ id: `${id}-entry`, type: 'entry', position: { x: 40, y: 100 }, values: {}, config: {} }], edges: [] }], variables: [], records: [] };
}
