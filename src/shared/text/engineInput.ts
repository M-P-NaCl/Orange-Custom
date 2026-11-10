/**
 * FB-046 词条 · engine 域（第五段：效果输入检查与场地事件相关的说明与校验语）。
 * 由 .cache/fb21-generic-convert.mjs / .mts 从 src/shared/effectInputs.ts 等文件的原文登记，
 * 可重跑；key 前缀 engine.input_* / engine.fields_*，措辞一字未改。
 */
export const engineInputTexts = {
  'engine.input_type_finite': '有限数值',
  'engine.input_type_number': '数值',
  'engine.input_type_duration': '有限数值或正无穷',
  'engine.input_type_player_id': '玩家 ID',
  'engine.input_type_unit_id': '单位 ID',
  'engine.input_type_panel_id': '格子 ID',
  'engine.input_type_card_uid': '手牌实例 ID',
  'engine.input_type_list': '列表',
  'engine.input_choices_empty': '选择列表至少需要一个选项',
  'engine.input_choices_nested_list': '选择列表的选项不能是列表',
  'engine.input_battle_needs_player': '只有玩家可以发起战斗',
  'engine.input_transfer_needs_player': '只有玩家拥有可转交的手牌',
} as const;
