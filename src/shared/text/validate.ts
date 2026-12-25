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
  // FB-097（玩家 2026-11-23：「制作地图过程中无法保存并弹出 definitions.0.spawns.5.0: Invalid」）：
  // 那一档人数的出生点没配齐本来就该拦（缺了那一档，那个人数开不了局），拦得对；玩家看不懂的是原来那串字段路径。
  // 出生点坏掉分三种、修法各不一样，所以各一句：这一席没点过、指的格子已被删、跟别席撞了同一格。
  // dev 2026-11-23 18:24 追加（「弹出的提示过于冗长：错误提示里仅弹错误信息，另外弹一条提示显示修复操作」）：
  // 每一类都拆成两句——`*_spawn_*` 只说**错在哪**（保存拦下时弹的就是这一句，短到一屏放得下），
  // `*_fix` 只说**怎么修**（跟着错误一起给，界面上另起一条提示；见 content.ts 的 ValidationNoticeError）。
  'validate.map_spawn_missing': '「{name}」{count} 人局的出生点还差 {n} 席没点（第 {seats} 席）。',
  'validate.map_spawn_missing_fix': '在地图编辑器里用「在图上点选出生点」把缺的那几席补上；不做这一档人数，就在「出生点」那一栏把这一档清空。',
  'validate.map_spawn_stale': '「{name}」{count} 人局第 {seats} 席出生点指着一张已经不在图里的格子（多半是那张格子后来被删掉了）。',
  'validate.map_spawn_stale_fix': '用「在图上点选出生点」给这一席重新点一格。',
  'validate.map_spawn_duplicated': '「{name}」{count} 人局第 {seats} 席与别的席位点了同一格——同一档里一格只能占一席。',
  'validate.map_spawn_duplicated_fix': '用「在图上点选出生点」把这一席换到别的一格。',
  'validate.list_separator': '、',
  'validate.map_spawn_unreachable': '从出生点 {start} 无法到达其他出生点',
  'validate.character_needs_hyper_card': '{name} 需要一张有效的 Hyper 卡',
  // DEV-205（真人 2026-12-15）：起步卡与 Hyper 卡互斥（工坊那两颗勾选框联动清掉，这里兜住手写的包）。
  'validate.card_starter_hyper_conflict': '「{name}」不能同时是 Hyper 卡与起步卡',
  'validate.active_attach_host': '「{name}」只能由角色或礼物卡附加主动效果',
  'validate.active_duplicate': '「{name}」重复附加了同一个主动效果',
  'validate.active_missing_ref': '「{name}」引用的主动效果不存在',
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
  // FB-120（DEV-136）：展示文本按**码点**数限，emoji（一对代理）算一个字。
  'validate.display_text_length': '「持有期间的展示」那行展示文本要填 1 到 24 个字（含 emoji）。',
  // FB-137（DEV-192）：场地特效那行展示文本同一把尺（码点数、上限 24），只是报哪一节用哪句。
  'validate.field_fx_text_length': '「场地特效」那行展示文本要填 1 到 24 个字（含 emoji）。',
  // DEV-173：地图背景图片的链接口径（只收 http(s):// 或以 / 开头的绝对路径）。
  'validate.background_url_invalid': '背景图片的链接无效：要一条 http(s):// 开头的网络链接，或以 / 开头的绝对路径。',
} as const;
