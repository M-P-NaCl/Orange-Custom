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
  'engine.plain_12': '有玩家踩中此陷阱时',
  'engine.plain_13': '使用此卡时',
  // FB-143：场地卡的激活标题——使用场地卡会展开场地（即使没有 onPlay 效果）。
  'engine.plain_13_field': '使用此卡时（展开场地）',
  'engine.plain_14': '此节点不能用于「常驻生效」',
  'engine.plain_15': '「常驻修正」节点只能用于「常驻生效」',
  'engine.plain_16': '此作品没有自己的回合，请选择「不限回合」',
} as const;
