/**
 * FB-046 词条 · room 域：等待室与房间分享在界面上出现的句子（第 1 波）。
 * 措辞逐字照搬词条化之前 `src/shared/roomSharing.ts` 等文件里的写法。
 */
export const roomTexts = {
  'room.ui.battle_expand': '展开战斗窗口',
  'room.ui.battle_collapse': '收起战斗窗口',
  'room.ui.pick_player_map': '请在地图上点击高亮棋子选择玩家。',
  'room.ui.pick_panel_map': '请在地图上点击高亮格子选择目标。',
  'room.ui.pick_target': '可选择',
  // 改动摘要里的字段名（FB-047：告诉房主两个版本的顶层字段差在哪）
  'room.field_hint.name': '名称',
  'room.field_hint.description': '说明',
  'room.field_hint.author': '作者',
  'room.field_hint.tags': '标签',
  'room.field_hint.card_type': '卡片类型',
  'room.field_hint.cost': '费用',
  // 动态费用（真人 2026-11-19）：房间分享做两版差异摘要时，这条要写人话而不是原始字段名。
  'room.field_hint.cost_graph': '费用计算子图',
  // 那颗「费用来自动态计算」的开关（真人 2026-11-19 复验改的口：始终可勾、那张图与功能绑死）：同样只写人话。
  'room.field_hint.dynamic_cost': '费用来自动态计算',
  // FB-148（真人 2026-12-21）：动态费用的「显示数字」子设置——差异摘要里同样写人话。
  'room.field_hint.cost_show_number': '动态费用显示数字',
  'room.field_hint.level': '使用等级',
  'room.field_hint.max_copies': '可携带张数',
  'room.field_hint.hyper': 'Hyper 标记',
  'room.field_hint.hp': '生命',
  'room.field_hint.max_hp': '生命上限',
  'room.field_hint.hand_keep': '手牌上限',
  'room.field_hint.card_uses': '可用卡片次数',
  'room.field_hint.atk': '攻击',
  'room.field_hint.def': '防御',
  'room.field_hint.evd': '闪避',
  'room.field_hint.rec': '恢复',
  'room.field_hint.stars': '星星',
  'room.field_hint.wins': '胜利数',
  'room.field_hint.role': '身份',
  'room.field_hint.effect_graph': '效果节点',
  'room.field_hint.scripts': '脚本',
  'room.field_hint.passive': '常驻修正',
  'room.field_hint.passive_effect': '常驻效果',
  'room.field_hint.inline_reserves': '卡内储备',
  'room.field_hint.boss_id': 'Boss 卡片',
  'room.field_hint.wild_ids': '野怪名单',
  'room.field_hint.mine_card_id': '布雷陷阱卡',
  'room.field_hint.spore_card_ids': '孢子卡片',
  'room.field_hint.hyper_id': 'Hyper 卡',
  'room.field_hint.layout': '棋盘布局',
  'room.field_hint.stacking': '叠加规则',
  'room.field_hint.unit': '计时方式',
  'room.field_hint.image': '图片',

  // 版本说明（房主挑版本时悬停在某一版上看到的那句）
  'room.share_version.new_in_room': '房间里还没有这件{kind}，是新增内容。',
  'room.share_version.room_current': '房内目前版本。',
  'room.share_version.identical': '与房内版本相同。',
  'room.share_version.diff': '与房内那版的差异（只比到顶层字段）：{fields}。',
  'room.share_version.diff_separator': '、',
  'room.share_version.same_as_room': '与房内那版内容一致。',
  'room.share_version.id_different': '内容 ID 不同',

  // 「保留双方」时落选那一版另存副本的命名口径（FB-047）
  'room.share_copy.suffix': ' · 他人版本',

  // 卡片明细那一段末尾多出来的一句：这张卡勾了「可以在战斗中使用」，而且是张非战斗卡。
  'room.card.battle_usable': '可在战斗中使用',
  // 房间提案比对两个版本时，这一项的字段名（与上面那两处卡片字段同一个写法）。
  'room.field_hint.battle_usable': '可在战斗中使用',
  // 作品名「注音」在改动摘要里的字段名（显示用的一条，但两份作品确实因此不同）。
  'room.field_hint.name_ruby': '名称注音',
} as const;
