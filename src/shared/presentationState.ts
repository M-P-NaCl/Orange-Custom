import type { GameState, PlayerView } from './types';
import { DEFAULT_HAND_KEEP } from './types';
export const presentationFields = ['chapter', 'turn', 'players', 'npcs', 'battle', 'bossActive', 'bossDefeated', 'bossScheduled', 'movement', 'movementSteps', 'panelOverrides', 'chapterOverrides', 'activeFieldEvents', 'bombs', 'pickups', 'banners', 'reserves', 'winner', 'ended', 'deckCount', 'discardCount'] as const;
export type PresentationSnapshot = Pick<PlayerView, typeof presentationFields[number]>;
export function capturePresentation(s: GameState): PresentationSnapshot {
  const fields = Object.fromEntries(presentationFields.map(key => [key, key in s ? s[key as keyof GameState] : undefined]));
  return structuredClone({ ...fields, deckCount: s.deck.length, discardCount: s.discard.length,
    reserves: s.reserves?.map(({ memory: _, ...reserve }) => reserve),
    players: s.players.map(p => {
      const gifts = new Map<string, number>();
      for (const card of p.hand) if (s.catalog.cards[card.definitionId]?.cardType === 'gift') gifts.set(card.definitionId, (gifts.get(card.definitionId) ?? 0) + 1);
      // 快照只带角色属性与状态修正后的手牌上限；常驻修正在实时视图中提供。
      const handKeep = Math.max(1, (s.catalog.characters[p.characterId]?.handKeep ?? DEFAULT_HAND_KEEP)
        + p.statuses.filter(status => status.stat === 'handKeep' && !s.disabled.includes(status.sourceId)).reduce((total, status) => total + status.amount, 0));
      return { ...p, handCount: p.hand.length, handKeep, gifts: [...gifts].map(([definitionId, count]) => ({ definitionId, count })) };
    }),
  }) as PresentationSnapshot;
}
export function projectPresentation(frame: PresentationSnapshot, viewer: string): PresentationSnapshot {
  return { ...frame,
    players: frame.players.map(p => ({ ...p, hand: p.id !== viewer ? [] : frame.activeFieldEvents.includes('confusion') ? p.hand.map(card => ({ uid: card.uid, definitionId: '__hidden' })) : p.hand })),
    battle: frame.battle ? { ...frame.battle, choices: Object.fromEntries(Object.entries(frame.battle.choices).filter(([id]) => frame.battle!.revealed || id === viewer)) } : undefined,
  };
}
