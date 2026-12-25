import type { CharacterDefinition, EffectNumber, GameState, PlayerView, Status, UnitCombat } from './types';
import { DEFAULT_CARD_USES, DEFAULT_HAND_KEEP } from './types';
import { addNumbers, asNumber, storeNumber } from './effectValues';
// FB-073（真人 2026-11-13 21:55）：演出快照里也按同一个保留 ID 遮手牌（与 engine/game.ts 的 getPlayerView 同源）。
import { HIDDEN_CARD_DEFINITION_ID } from './hiddenCard';
// FB-095 追加（真人 2026-11-23 18:22：「开局后第一个玩家完成回合后，玩家列表部分会更改显示顺序」）：
// 名单按出手次序排、`turn` 是那份名单里的位次——这一对口径必须与实时视图同源，见下面 capturePresentation 里那段。
import { orderedRoster, turnOrderOf } from './turnOrder';
export const presentationFields = ['areaDisplay', 'music', 'chapter', 'turn', 'players', 'npcs', 'battle', 'bossActive', 'bossDefeated', 'bossScheduled', 'movement', 'movementSteps', 'panelOverrides', 'chapterOverrides', 'activeFieldEvents', 'bombs', 'pickups', 'banners', 'reserves', 'field', 'winner', 'ended', 'deckCount', 'discardCount'] as const;
export type PresentationSnapshot = Pick<PlayerView, typeof presentationFields[number]>;
const statusTotal = (statuses: Status[], key: string, disabled: string[]) => statuses.filter(status => status.stat === key && !disabled.includes(status.sourceId)).reduce((total, status) => total + status.amount, 0);
/**
 * 演出快照里的当前属性：与快照里的 handKeep 一样按角色基础值加状态修正近似，
 * 常驻修正只在服务端下发的实时视图里给出，因此逐帧回放时数值会稍偏、追上后归位。
 */
export function snapshotCombat(character: CharacterDefinition | undefined, statuses: Status[], disabled: string[]): UnitCombat {
  const combatStat = (base: EffectNumber, key: 'atk' | 'def' | 'evd' | 'rec') => {
    const value = addNumbers(asNumber(base), statusTotal(statuses, key, disabled));
    if (Number.isFinite(value)) return key === 'rec' ? Math.max(1, Math.min(1_000_000, Math.trunc(value))) : Math.max(-1_000_000, Math.min(9, Math.trunc(value)));
    return storeNumber(value);
  };
  return {
    maxHp: Math.max(1, Math.min(1_000_000, Math.trunc((character?.hp ?? 0) + statusTotal(statuses, 'maxHp', disabled)))),
    atk: combatStat(character?.atk ?? 0, 'atk'), def: combatStat(character?.def ?? 0, 'def'),
    evd: combatStat(character?.evd ?? 0, 'evd'), rec: combatStat(character?.rec ?? 1, 'rec'),
  };
}
/**
 * 事件快照。`combatOf` 由引擎传入按当前状态与常驻修正结算的真实战斗属性
 * （战斗卡授予的战斗期储备也计入），因此战斗窗口逐帧演出时双方数值能随能力变化即时更新；
 * 缺省（旧调用方）时回退到 `snapshotCombat` 的「基础值 + 状态修正」近似。
 */
export function capturePresentation(s: GameState, combatOf?: (id: string) => UnitCombat): PresentationSnapshot {
  const fields = Object.fromEntries(presentationFields.map(key => [key, key in s ? s[key as keyof GameState] : undefined]));
  // FB-095 追加（真人 2026-11-23 18:22）：这份快照排的是**席位顺序**，而下发给界面的那份名单（`getPlayerView`）
  // 按出手次序排，两边不是一套。演出没跑完时界面读的就是这份快照（`playbackSteps` 逐步覆盖 `players` 与 `turn`），
  // 于是出现「开局后等第一位玩家走完这一手，玩家列表才换成实际次序」——列表在演出队列跑完那一刻才跳。
  // 现在两边同源：名单按 `turnOrder` 排，`turn` 跟着换成那份名单里的位次（客户端两处读的都是
  // `game.players[game.turn]`，这一对必须一起换，单换一边就会指到错的人）。旧存档读不到那份次序就照席位顺序，
  // 与实时视图同一个退路，逐帧复现与补播都不受影响（这里排的只是下发的展示，不碰引擎状态）。
  const { ordered, turn } = orderedRoster(s.players, turnOrderOf(s), s.players[s.turn]?.id);
  return structuredClone({ ...fields, turn, music: s.music === undefined ? s.catalog.maps[s.mapId]?.music ?? null : s.music, deckCount: s.deck.length, discardCount: s.discard.length,
    reserves: s.reserves?.map(({ memory: _, ...reserve }) => reserve),
    npcs: s.npcs.map(npc => ({ ...npc, combat: combatOf?.(npc.id) ?? snapshotCombat(s.catalog.characters[npc.characterId], npc.statuses, s.disabled) })),
    players: ordered.map(p => {
      const gifts = new Map<string, number>();
      for (const card of p.hand) if (s.catalog.cards[card.definitionId]?.cardType === 'gift') gifts.set(card.definitionId, (gifts.get(card.definitionId) ?? 0) + 1);
      // 快照里的战斗属性优先取引擎实时结算；手牌上限与可用卡片次数仍按角色属性加状态与常驻近似。
      const handKeep = Math.max(1, (s.catalog.characters[p.characterId]?.handKeep ?? DEFAULT_HAND_KEEP)
        + p.statuses.filter(status => status.stat === 'handKeep' && !s.disabled.includes(status.sourceId)).reduce((total, status) => total + status.amount, 0));
      const cardUses = Math.max(0, Math.min(64, (s.catalog.characters[p.characterId]?.cardUses ?? DEFAULT_CARD_USES)
        + p.statuses.filter(status => status.stat === 'cardUses' && !s.disabled.includes(status.sourceId)).reduce((total, status) => total + status.amount, 0)));
      return { ...p, handCount: p.hand.length, handKeep, cardUses, combat: combatOf?.(p.id) ?? snapshotCombat(s.catalog.characters[p.characterId], p.statuses, s.disabled),
        gifts: [...gifts].map(([definitionId, count]) => ({ definitionId, count })),
        // DEV-246：演出快照的玩家也带主动效果（与 getPlayerView 同一条：礼物实例按「卡在他手里」、角色按 owner）。
        // 引擎的 actives 是顶层 `s.actives`、不在玩家身上，快照摊开玩家时这一栏会丢——逐帧回放（playbackSteps）
        // 用快照玩家覆盖后手牌栏的 me.actives 就空了，主动效果在演出期间闪掉、追平后才回来。补上这一栏。
        actives: (s.actives ?? []).filter(a => a.source.kind === 'gift' ? p.hand.some(c => c.uid === a.source.sourceUid) : a.owner === p.id) };
    }),
  }) as PresentationSnapshot;
}
export function projectPresentation(frame: PresentationSnapshot, viewer: string): PresentationSnapshot {
  return { ...frame,
    players: frame.players.map(p => ({ ...p, hand: p.id !== viewer ? [] : frame.activeFieldEvents.includes('confusion') ? p.hand.map(card => ({ uid: card.uid, definitionId: HIDDEN_CARD_DEFINITION_ID })) : p.hand, actives: p.id === viewer ? p.actives : [] })),
    battle: frame.battle ? { ...frame.battle, choices: Object.fromEntries(Object.entries(frame.battle.choices).filter(([id]) => frame.battle!.revealed || id === viewer)) } : undefined,
  };
}
