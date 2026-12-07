import type { GameState, ReserveInstance } from './types';

/**
 * FB-095（真人 2026-11-23 14:01：开局打乱出手次序）：本局那份**出手次序**读法。
 * 旧存档读不到 `turnOrder`，或者那份长度跟席位数对不上（席位中途改过），一律退回按席位顺序——
 * 也就是打乱之前的老行为，不猜、也不报错。
 *
 * 这份读法只有这一处有。下发给界面的那份名单（`engine/game.ts` 的 `getPlayerView`）与演出快照
 * （`shared/presentationState.ts` 的 `capturePresentation`）都必须按同一条口径排，否则就会出现
 * 真人 2026-11-23 18:22 报的那个现象：开局后等第一位玩家走完这一手，玩家列表才改换成实际次序。
 */
export function turnOrderOf(s: Pick<GameState, 'players' | 'turnOrder'>): string[] {
  return s.turnOrder?.length === s.players.length ? s.turnOrder : s.players.map(player => player.id);
}

/** 轮次储备从授予时所在的正常回合起算；额外回合则从它后面的第一个正常回合起算完整一轮。 */
export function nextChapterReserveTick(s: GameState): NonNullable<ReserveInstance['chapterTick']> {
  const current = s.players[s.turn]?.id ?? s.players[0]?.id ?? '';
  if (!s.extraTurn) return { chapter: s.chapter + 1, player: current };
  const order = turnOrderOf(s);
  const anchor = s.normalTurnPlayer ?? current;
  const position = Math.max(0, order.indexOf(anchor));
  const nextPosition = (position + 1) % order.length;
  return { chapter: s.chapter + (nextPosition === 0 ? 2 : 1), player: order[nextPosition] };
}

/**
 * 下发给界面那份名单的形状：`ordered` 按出手次序排（从上往下就是「谁先动、随后是谁」），
 * `turn` 是**这份名单里的位次**，不是席位表下标——客户端两处读的都是 `game.players[game.turn]`
 * （`Board.tsx` 取当前行动者、`Play.tsx` 取「我」与当前席位）。
 * 那份次序里缺席的排到末尾（sort 稳定，不会漏人）；当前行动者合不上就当作第一位，与改之前一致。
 * 席位号与席位色照旧跟着 `player.seat`，所以这里排的只是行，不是座位。
 */
export function orderedRoster<T extends { id: string }>(
  players: readonly T[], order: readonly string[], currentId?: string,
): { ordered: T[]; turn: number } {
  const rank = new Map(order.map((id, position) => [id, position] as const));
  const rankOf = (id: string) => rank.has(id) ? rank.get(id)! : players.length;
  const ordered = [...players].sort((a, b) => rankOf(a.id) - rankOf(b.id));
  return { ordered, turn: Math.max(0, ordered.findIndex(player => player.id === currentId)) };
}
