import type { Catalog, GameState, ReserveDefinition, ReserveInstance } from '../shared/types';
import { t } from '../shared/text';

export function findReserve(catalog: Catalog, id: string): ReserveDefinition | undefined {
  const independent = catalog.reserves?.[id];
  if (independent) return independent;
  for (const card of Object.values(catalog.cards)) {
    const inline = card.inlineReserves?.find(reserve => reserve.id === id);
    if (inline) return inline;
  }
}

export function grantReserve(state: GameState, definition: ReserveDefinition, owner: string, duration: ReserveInstance['remaining'], layers: number) {
  const reserves = state.reserves ??= [];
  const existing = definition.stacking === 'stack' && reserves.find(effect => effect.owner === owner && effect.definitionId === definition.id);
  if (existing) {
    existing.remaining = duration;
    existing.layers = Math.min(9999, existing.layers + layers);
  } else {
    if (reserves.length >= 1024) throw new Error(t('engine.s108'));
    reserves.push({ id: `reserve-${state.nextId++}`, definitionId: definition.id, owner, remaining: duration, layers });
  }
}

export function endReserves(state: GameState, owner: string, definitionId: string) {
  if (state.reserves) state.reserves = state.reserves.filter(effect => effect.owner !== owner || effect.definitionId !== definitionId);
}

export function consumeReserves(state: GameState, matching: ReserveInstance[], mode: 'layers' | 'duration', amount: number) {
  const ended = new Set<string>();
  let budget = amount;
  for (const effect of matching) {
    if (budget <= 0) break;
    if (mode === 'duration' && effect.remaining === 'permanent') continue;
    const available = mode === 'layers' ? effect.layers : Number(effect.remaining);
    const consumed = Math.min(budget, available);
    budget -= consumed;
    if (mode === 'layers') effect.layers -= consumed;
    else effect.remaining = available - consumed;
    if (consumed === available) ended.add(effect.id);
  }
  if (ended.size) state.reserves = state.reserves?.filter(effect => !ended.has(effect.id));
}
