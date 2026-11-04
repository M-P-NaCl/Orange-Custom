import { integer, shuffle } from '../shared/random';
import type { CardInstance, EffectContext, GameState, Hook, Npc, Player, Stat } from '../shared/types';

export interface HookEvent { hook: Hook; context: EffectContext }
export const bounded = (n: number, min = 0, max = 1_000_000) => Math.max(min, Math.min(max, Math.trunc(n)));
export function uid(s: GameState, prefix = 'i') { return `${prefix}${s.nextId++}`; }
export function player(s: GameState, id: string): Player { const p = s.players.find(p => p.id === id); if (!p) throw new Error(`找不到玩家 ${id}`); return p; }
export function unit(s: GameState, id: string): Player | Npc { const p = s.players.find(p => p.id === id) ?? s.npcs.find(p => p.id === id); if (!p) throw new Error(`找不到单位 ${id}`); return p; }
export function unitName(s: GameState, id: string) { const p = unit(s, id); return 'name' in p ? p.name : s.catalog.characters[p.characterId].name; }
export function stat(s: GameState, id: string, key: Stat | 'move'): number | string {
  const p = unit(s, id); const c = s.catalog.characters[p.characterId];
  const modifier = p.statuses.filter(v => v.stat === key && !s.disabled.includes(v.sourceId)).reduce((n, v) => n + v.amount, 0);
  if (key === 'maxHp') return bounded(c.hp + modifier, 1);
  if (['atk', 'def', 'eva'].includes(key)) return bounded(c[key as 'atk'] + modifier, -1_000_000, 9);
  if (key === 'rec') return bounded(c.rec + modifier, 1);
  if (key === 'move') return modifier;
  if (key === 'handSize') return 'hand' in p ? p.hand.length : 0;
  if (key === 'position') return 'position' in p ? p.position : '';
  if (key === 'level') return 'level' in p ? p.level : 1;
  if (key === 'wins') return 'wins' in p ? p.wins : 0;
  return p[key as 'hp' | 'stars'];
}
export function log(s: GameState, text: string, kind: import('../shared/types').GameEvent['kind'] = 'info', extra: Partial<import('../shared/types').GameEvent> = {}) {
  s.events.push({ seq: s.nextId++, chapter: s.chapter, text, kind, ...extra });
  if (s.events.length > 300) s.events.splice(0, s.events.length - 300);
}
export function context(s: GameState, id: string, target = id, amount = 0): EffectContext {
  return { self: id, target, eventPlayer: id, amount, panel: s.players.find(p => p.id === id)?.position ?? '' };
}
export function discardCard(s: GameState, card: CardInstance) {
  if (s.disabled.includes(card.definitionId) || card.generated) return;
  s.discard.push(card.blank ? { uid: card.uid, definitionId: '__hyper', blank: true } : card);
}
export function drawCards(s: GameState, id: string, count: number, mode: 'draw' | 'take', hooks: HookEvent[]) {
  const p = player(s, id);
  for (let i = 0; i < bounded(count, 0, 256); i++) {
    if (p.hand.length >= 256) throw new Error('手牌数量超过安全上限');
    if (!s.deck.length) { s.deck = shuffle(s, s.discard.filter(c => !s.disabled.includes(c.definitionId))); s.discard = []; }
    const card = s.deck.shift(); if (!card) return;
    if (card.blank) card.definitionId = s.catalog.characters[p.characterId].hyperId!;
    if (s.disabled.includes(card.definitionId)) continue;
    p.hand.push(card);
    hooks.push({ hook: mode === 'draw' ? 'onDraw' : 'onTake', context: context(s, p.id) });
  }
}
export function roll(s: GameState, id: string, kind: 'atk' | 'def' | 'eva' | 'move' | 'none', dice = 1) {
  const raw = Array.from({ length: dice }, () => integer(s, 1, 6)).reduce((a, b) => a + b, 0);
  const modifier = kind === 'none' ? 0 : Number(stat(s, id, kind));
  return { raw, result: bounded(raw + modifier, 1), modifier };
}
export function healHp(s: GameState, id: string, amount: number) {
  const target = unit(s, id);
  if (target.hp <= 0) return;
  const missing = Math.max(0, Number(stat(s, id, 'maxHp')) - target.hp);
  target.hp += bounded(amount, 0, missing);
}

export function changeHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[]) {
  adjustHp(s, id, amount, source, hooks, false, false);
}

export function damageHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[], combat = false) {
  adjustHp(s, id, -bounded(amount), source, hooks, true, combat);
}

function adjustHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[], damage: boolean, combat: boolean) {
  const p = unit(s, id);
  if (p.hp <= 0) return;
  const before = p.hp;
  p.hp = bounded(p.hp + amount);
  if (damage && p.hp < before) hooks.push({ hook: 'onDamage', context: context(s, id, source, before - p.hp) });
  if (p.hp > 0) return;
  log(s, `${unitName(s, id)} 倒下了`, 'battle');
  if ('ko' in p) { p.ko = true; p.recovery = Number(stat(s, id, 'rec')); }
  if (combat && source !== id) {
    const winner = unit(s, source); const stolen = 'ko' in p ? Math.floor(p.stars / 2) : p.stars;
    p.stars -= stolen; winner.stars = bounded(winner.stars + stolen);
    const wins = 'ko' in p ? 2 : p.boss ? 3 : s.battle?.bonusWin ? 2 : 1;
    if ('wins' in winner) winner.wins = bounded(winner.wins + wins);
    log(s, `${unitName(s, source)} 获得 ${stolen} 颗星星与${wins} 胜利数`, 'battle');
  }
  if (!('ko' in p) && p.boss) { s.bossActive = false; s.bossDefeated = true; log(s, 'Boss 已被击败，遭遇格恢复正常'); }
  hooks.push({ hook: 'onKO', context: context(s, id, source) });
}
export function reconcileMaxHp(s: GameState, target: Player | Npc, previousMax: number) {
  const currentMax = Number(stat(s, target.id, 'maxHp'));
  if (currentMax < previousMax) {
    // Keep any HP already gained beyond the old maximum.
    target.hp = Math.min(target.hp, currentMax + Math.max(0, target.hp - previousMax));
  }
}

export function removeDisabled(s: GameState, sourceId: string) {
  const units = [...s.players, ...s.npcs];
  const previousMax = units.map(p => Number(stat(s, p.id, 'maxHp')));
  if (!s.disabled.includes(sourceId)) s.disabled.push(sourceId);
  s.deck = s.deck.filter(c => c.definitionId !== sourceId);
  s.discard = s.discard.filter(c => c.definitionId !== sourceId);
  for (const [index, p] of units.entries()) {
    p.statuses = p.statuses.filter(v => v.sourceId !== sourceId);
    if ('hand' in p) p.hand = p.hand.filter(c => c.definitionId !== sourceId);
    reconcileMaxHp(s, p, previousMax[index]);
  }
  s.traps = s.traps.filter(t => t.card.definitionId !== sourceId);
  s.banners = s.banners.filter(t => t.card.definitionId !== sourceId);
  s.activeEffects = s.activeEffects.filter(e => e.sourceId !== sourceId);
}
export function expire(s: GameState, scope: 'turn' | 'chapter' | 'battle', id?: string) {
  for (const p of [...s.players, ...s.npcs]) {
    const previousMax = Number(stat(s, p.id, 'maxHp'));
    p.statuses = p.statuses.filter(v => v.unit !== scope || (scope === 'turn' && p.id !== id) || --v.remaining > 0);
    reconcileMaxHp(s, p, previousMax);
  }
  s.activeEffects = s.activeEffects.filter(v => v.unit !== scope || (scope === 'turn' && v.owner !== id) || --v.remaining > 0);
}
