/**
 * FB-046 词条 · engine 域：对局日志与演出里出现的句子（第 1 波，逐文件搬迁中）。
 *
 * 口径：`GameEvent.text` 与 `presentation` 仍是成品句子、仍写进 `rooms.json`（事件与存档格式一字不动），
 * 但句子必须由引擎调 `t()` 从这里拼装，`src/engine/` 内不留中文字面量。
 * 句子必须与词条化之前逐字一致——e2e 与真人复验都按这些文字定位与阅读。
 */
export const engineTexts = {
  'engine.error_nested_card_use_limit': '连续嵌套使用的卡片过多',
  // 属性名（与 common.stat.* 是不同措辞：这里只用在「不能为∞」那一句里，走调用方传词条 value）
  // 单位与资源变动
  'engine.log.stars_change': '{unit} 星星 {delta}',
  'engine.log.move_to': '{name} {method}至 {destination}',
  // FB-078（真人 2026-11-13 22:15）：一整次移动只在走完时写这一条；上面那条逐步的仍然发，只是标成不进日志。
  'engine.log.move_run': '{name} 从 {from} 移动到 {to}（{steps} 格）',
  'engine.log.move_method_walk': '移动',
  'engine.log.move_method_warp': '传送',
  'engine.log.discard_cards': '{unit} 丢弃了 {count} 张卡片',
  'engine.log.draw_cards': '{name} 获得 {count} 张卡片',
  // FB-144（真人 2026-12-20）：移交卡片与生成卡片各留一条对局日志（与抽牌／弃牌同档：同一事件带弹窗演出）。
  'engine.log.card_transfered': '{recipient} 获得了 {owner} 的卡片',
  'engine.log.card_generated': '生成了 {count} 张卡片',
  'engine.log.recovered_hp': '{unit} 恢复了 {amount} HP',
  'engine.log.damage_taken': '{unit} 受到 {amount} 点伤害',
  'engine.log.hp_changed': '{unit} 的 HP {direction} {amount}',
  'engine.log.hp_direction_increase': '增加',
  'engine.log.hp_direction_decrease': '减少',
  'engine.log.knocked_out': '{unit} 倒地',
  'engine.log.won_stars_and_wins': '{unit} 获得 {stars} 颗星星与{wins} 胜利数',
  'engine.log.boss_cleared_panel_restored': 'Boss 已被击败，遭遇格恢复正常',
  'engine.log.reserve_duration_expired': '储备效果「{name}」持续时间到期，结束了',
  // DEV-73（真人 11-19）：「结束战斗」「结束回合」两条流程节点留下的两行日志。
  // 句子不写作品名：来源行由日志按事件的 sourceId 现取（components/MatchLog.tsx），与弹窗同一口径。
  'engine.log.battle_aborted': '这场战斗被效果中止',
  'engine.log.turn_aborted': '本回合被效果提前结束',

  // 运行期错误（界面与日志都会读到）
  'engine.error.resource_infinite': '{label}不能为∞',
  'engine.error.hand_overflow': '手牌数量超过安全上限',
  'engine.error.player_missing': '找不到玩家 {id}',
  'engine.error.unit_missing': '找不到单位 {id}',

  // 投骰场合名（与 common.dice_purpose.* 同词，这里是引擎内部的展示回退表）
  'engine.dice_purpose.panel': '格子',
  'engine.dice_purpose.move': '移动',
  'engine.dice_purpose.attack': '攻击',
  'engine.dice_purpose.defend': '防御',
  'engine.dice_purpose.evade': '闪避',
  'engine.dice_purpose.revive': '复活',
  'engine.dice_purpose.card_effect': '卡片效果',
} as const;
