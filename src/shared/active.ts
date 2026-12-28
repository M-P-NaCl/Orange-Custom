import type { ActiveDefinition, ActiveInstance, Catalog, Definition, GameState, Player } from './types';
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
/** 对局视图与演出快照共用：玩家能看到自己角色、手里礼物卡和当前随从的主动效果。 */
export function visibleActivesForPlayer(s: GameState, p: Player): ActiveInstance[] {
  const follower = p.follower && !p.follower.removed ? p.follower : undefined;
  return (s.actives ?? []).filter(inst => {
    if (inst.source.kind === 'gift') return p.hand.some(card => card.uid === inst.source.sourceUid);
    if (inst.owner === p.id) return true;
    if (!follower || inst.owner !== follower.id) return false;
    // 随从换角色后，只保留当前角色实际附加的那份主动效果。
    return s.catalog.characters[follower.characterId]?.id === inst.source.sourceId;
  });
}
export function initialCooldown(def: ActiveDefinition): number { return def.cooldownAmount === 'infinite' ? 1 : def.cooldownAmount; }
/**
 * DEV-247（真人 2026-12-25）：工坊「主动效果卡面预览」用——照 `grantActive` 的口径合成一颗实例
 * （满次数、起始冷却、可用），预览才会和对局里刚发出的那颗同一副面孔：次数不亮「不可用」、
 * 满次数时冷却行不显示（ActiveCard 自己的口径），无限次数那颗写 `1/∞` 也与局内一致。
 */
export function previewActiveInstance(def: ActiveDefinition): ActiveInstance {
  return { id: `${def.id}-preview`, definitionId: def.id, owner: 'preview', source: { kind: 'gift', sourceId: def.id }, uses: def.maxUses === 'infinite' ? 1 : def.maxUses, cooldownRemaining: initialCooldown(def), usable: true };
}
export function isUsesFull(def: ActiveDefinition, inst: ActiveInstance): boolean {
  return def.maxUses !== 'infinite' && !inst.usesInfinite && inst.uses >= def.maxUses;
}
export function maxUsesOf(def: ActiveDefinition): number { return def.maxUses === 'infinite' ? Infinity : def.maxUses; }
export function defaultActiveGraph(id: string): import('./graph/types').EffectGraphDocument {
  return { version: 2, graphs: [{ id: `${id}-graph`, name: t('active.default_graph_name'), kind: 'event', hook: 'onPlay', inputs: [], outputs: [], nodes: [{ id: `${id}-entry`, type: 'entry', position: { x: 40, y: 100 }, values: {}, config: {} }], edges: [] }], variables: [], records: [] };
}
