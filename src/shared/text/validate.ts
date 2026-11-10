/**
 * FB-046 词条 · validate 域：内容校验与引用检查抛给界面的句子（第 1 波）。
 * 这些是玩家 / 创作者真会看到的拒绝原因（工坊保存、导入内容包、房主接纳提案时都会读到），
 * 所以按可见文本处理；zod 与库自身抛出的英文技术信息不在这里（界面会另给一句中文说明）。
 * 措辞逐字照搬词条化之前 `src/shared/content.ts` 里的写法——单测里不少用例直接断言这些整句。
 */
export const validateTexts = {
  'validate.id_engine_reserved': '此 ID 由引擎保留',
  'validate.variable_name_invalid': '变量名称无效',
  'validate.image_not_valid_webp': '仅允许不超过 512 × 512 的有效压缩 WebP 图片',
  'validate.content_too_deep': '内容结构过深或过大',
  'validate.content_invalid_field': '内容包含无效字段',
  'validate.pack_too_large_expanded': '内容包展开后不能超过 16 MiB',
  'validate.pack_too_large_compressed': '压缩内容包不能超过 8 MiB',
  'validate.pack_expanded_over_limit': '内容包展开体积超限',
  'validate.pack_missing_content_json': '内容包缺少 content.json',
  'validate.definition_id_duplicated': '内容 ID 不能重复',
  'validate.map_duplicated_panel_id': '地图存在重复格子 ID',
  'validate.map_exit_missing': '格子 {id} 的路线指向不存在的格子',
  'validate.map_needs_spawn': '地图至少需要一套出生点配置',
  'validate.map_spawn_invalid': '{count} 人出生点无效',
  'validate.map_spawn_unreachable': '从出生点 {start} 无法到达其他出生点',
  'validate.character_needs_hyper_card': '{name} 需要一张有效的 Hyper 卡',
  'validate.map_boss_invalid': '{name} 的 Boss 无效',
  'validate.map_wild_invalid': '{name} 的野怪无效',
  'validate.map_mine_needs_trap_card': '地雷事件需要指定陷阱卡',
  'validate.map_spores_needs_custom_cards': '孢子事件需要指定有效的自制卡片',
  'validate.reference_reserve_missing': '{owner} 引用了不存在的储备效果 {reserveId}',
  'validate.reference_card_missing': '{owner} 引用了不存在的卡片 {cardId}',
  'validate.reference_reserve_definition_missing': '储备定义不存在：{id}',
  'validate.reference_card_definition_missing': '卡片定义不存在：{id}',
  'validate.reference_character_missing': '角色定义不存在：{id}',
  'validate.reference_map_missing': '地图不存在：{id}',
} as const;
