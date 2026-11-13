// FB-073（真人 2026-11-13 21:55）：「混乱状态下的卡片会显示为增益卡·1级·0费用，这些信息不应该显示」。
// 场地事件「混乱」期间，引擎把这张席位自己手牌的 `definitionId` 换成这里这个保留 ID（`engine/game.ts` 的
// getPlayerView 与 `shared/presentationState.ts` 的演出快照两处都做同样的替换），目录里查不到这张卡，
// 界面只能拿一张占位卡面顶上。改前那张占位卡面带着 `cardType: 'boost'`、`level: 1`、`cost: 0`，
// 于是卡面下方那行「类型 · 等级 · 费用」照写，读起来就像这张卡真的是 0 费用的 1 级增益卡。
// 现在这个 ID 只写在这一个地方：引擎替换、演出替换、卡面判暗牌三处都读它，改名字也不会漂移。
export const HIDDEN_CARD_DEFINITION_ID = '__hidden';

/** 这张卡（或这条候选）现在是不是「按暗牌处理」——混乱期间的自己的手牌、以及演出快照里同一条口径。 */
export function isHiddenCard(card?: { definitionId?: string } | { id?: string } | null): boolean {
  return !!card && ((card as { definitionId?: string }).definitionId === HIDDEN_CARD_DEFINITION_ID
    || (card as { id?: string }).id === HIDDEN_CARD_DEFINITION_ID);
}
