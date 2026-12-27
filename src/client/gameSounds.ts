import type { GameEvent, PlayerView } from '../shared/types';
import type { SoundAction } from './selectedSounds';

/** Route the visible, grouped cue, never the already-resolved incoming snapshot. */
export function cueSound(cue: GameEvent, game: Pick<PlayerView, 'catalog' | 'you'>): SoundAction | undefined {
  const data = cue.presentation;
  if (!data) return;
  switch (data.type) {
    case 'card': return game.catalog.cards[data.cardId]?.cardType === 'trap' ? 'trapTrigger' : 'card';
    case 'activeUse': return 'card';
    case 'trapPlaced': return 'trapPlace';
    case 'battle': return 'battle';
    case 'attack': return data.damage && data.damage.amount > 0 ? 'hurt' : undefined;
    case 'defend': return data.damage && data.damage.amount > 0 ? 'hurt' : 'block';
    case 'evade': return data.damage && data.damage.amount > 0 ? 'hurt' : 'evade';
    case 'resource': return data.delta === 0 ? undefined : data.resource === 'hp' ? data.delta > 0 ? 'heal' : 'hurt' : data.delta > 0 ? 'starsGain' : 'starsLose';
    case 'ko': return 'ko';
    case 'revive': return 'revive';
    case 'norma': return 'norma';
    case 'victory': return data.actor === game.you ? 'win' : 'lose';
    case 'move': return data.method === 'warp' ? 'warp' : 'step';
    case 'draw': return data.count > 0 ? 'draw' : undefined;
    case 'discard': return data.count > 0 ? 'discard' : undefined;
    case 'reserve': return data.action === 'gain' ? 'reserveGain' : data.action === 'consume' ? 'reserveConsume' : 'reserveEnd';
    case 'fieldEvent': return 'fieldEvent';
    case 'boss': return 'boss';
  }
}

/** One session's audible high-water mark. Background/reconnection history is silent. */
export class SoundCursor {
  private floor: number;
  private previous: { id: string; seq: number; revision: number; active: boolean };
  private consumed = new Set<string>();
  constructor(id: string, seq: number, revision: number, active: boolean) {
    this.floor = seq; this.previous = { id, seq, revision, active };
  }
  observe(id: string, seq: number, revision: number, active: boolean) {
    const old = this.previous;
    const reset = old.id !== id || revision < old.revision || seq < old.seq || !active || old.active !== active;
    if (reset) { this.floor = seq; if (old.id !== id || revision < old.revision || seq < old.seq) this.consumed.clear(); }
    this.previous = { id, seq, revision, active };
    return reset;
  }
  cue(seq: number, phase: 'dice' | 'result') { return seq > this.floor && this.once(`cue:${seq}:${phase}`); }
  once(key: string) {
    if (this.consumed.has(key)) return false;
    this.consumed.add(key);
    if (this.consumed.size > 512) this.consumed.delete(this.consumed.values().next().value!);
    return true;
  }
}
