/**
 * FB-046 词条 · common 域：跨界面复用的枚举显示名（第 1 波）。
 *
 * key 的读法：`common.<表>.<代码>`，代码就是数据里那个英文字段值，所以字典本身就是一张表，
 * 与 `src/shared/labels.ts` 里那些 `Record<CardType, string>` 一一对应。
 * 措辞逐字照搬词条化之前 labels.ts 里的写法，这一轮只改「文本从哪来」。
 */

/** 事件参数名（引擎下发 `EventField` 代码，界面按这张表显示）。 */
export const commonTexts = {
  'common.event_field.event_actor': '事件操作者',
  'common.event_field.event_target': '事件作用对象',
  'common.event_field.event_card': '事件卡片 ID',
  'common.event_field.event_card_uid': '事件卡片实例 ID',
  'common.event_field.event_from_panel': '移动起点格子 ID',
  'common.event_field.event_winner': '战斗胜者',
  'common.event_field.event_trap_owner': '陷阱放置者',
  'common.event_field.event_method': '事件方式',
  'common.event_field.event_hp': '结算后生命',
  'common.event_field.event_level': '完成 Norma 后的等级',
  'common.event_field.event_roll_total': '修正后骰点',
  'common.event_field.event_dice_count': '骰子数量',

  // 卡片种类。Hyper 前缀那句是拼装（见 labels.ts 的 cardTypeLabel），这里只放种类名本身。
  'common.card_type.boost': '增益',
  'common.card_type.battle': '战斗',
  'common.card_type.trap': '陷阱',
  'common.card_type.event': '事件',
  'common.card_type.gift': '礼物',
  'common.card_type.banner': '旗帜',

  // FB-027：卡片选择弹窗里每个卡面下方的来源标签。
  'common.card_zone.own_hand': '手牌',
  'common.card_zone.other_hand': '其它玩家手牌',
  'common.card_zone.deck': '卡组',
  'common.card_zone.discard': '弃牌堆',
  'common.card_zone.trap': '陷阱',
  'common.card_zone.banner': '旗帜',
  'common.card_zone.playing': '正在使用',
  'common.card_zone.definition': '卡片定义',

  // 四种作品。
  'common.content_kind.card': '卡片',
  'common.content_kind.character': '角色',
  'common.content_kind.map': '地图',
  'common.content_kind.reserve': '储备效果',

  // 角色阵营。
  'common.character_role.player': '玩家角色',
  'common.character_role.wild': '野怪',
  'common.character_role.boss': 'Boss',

  // 格子类型。
  'common.panel.neutral': '空白',
  'common.panel.bonus': '奖励',
  'common.panel.drop': '损失',
  'common.panel.draw': '抽卡',
  'common.panel.warp': '传送',
  'common.panel.encounter': '遭遇',
  'common.panel.home': '家园',
  'common.panel.boss': 'Boss',
  'common.panel.move': '再移动',
  'common.panel.move_bonus': '奖励移动',
  'common.panel.move_drop': '损失移动',
  'common.panel.slide': '滑行',
  'common.panel.ice': '冰面',
  'common.panel.warp_move': '传送移动',
  'common.panel.warp_node': '传送节点',
  'common.panel.goo': '黏液',
  'common.panel.heal': '治疗',
  'common.panel.damage': '伤害',

  // 效果触发时机（工坊与自动生成的效果描述都用这套说法）。
  'common.hook.on_play': '使用此卡或踩中此陷阱时',
  'common.hook.chapter_start': '轮次开始时',
  'common.hook.chapter_end': '轮次结束时',
  'common.hook.turn_start': '有玩家开始回合时',
  'common.hook.turn_end': '有玩家结束回合时',
  'common.hook.on_draw': '有玩家抽牌后',
  // DEV-75（真人 11-19 02:18）：卡片自己的那一条——只有被拿到手里的这一张实例响应，
  // 用来在进手那一刻就把「设置手牌标记」这类状态写好（普通卡片仍受在手只读记录限制）。
  'common.hook.on_acquire': '获得此卡时',
  'common.hook.on_take': '有玩家获得卡片后',
  'common.hook.on_discard': '有玩家弃掉手牌后',
  'common.hook.before_move': '玩家选择前进、掷骰前',
  'common.hook.after_move': '有玩家移动结算后',
  'common.hook.on_land': '有玩家停格时',
  'common.hook.before_battle': '战斗开始时',
  'common.hook.after_battle': '战斗结束时',
  'common.hook.on_damage': '有单位受到伤害后',
  'common.hook.on_ko': '有单位倒地后',
  'common.hook.on_recover': '有玩家复活后',
  'common.hook.on_norma': '有玩家达成 Norma 并升级后',
  'common.hook.on_card_played': '有玩家用卡或放置陷阱后',
  'common.hook.on_trap': '有玩家踩中陷阱后',
  'common.hook.on_effect_roll': '有单位掷骰后',

  // 场地事件。
  'common.field_event.regeneration': '再生',
  'common.field_event.charity': '慈善',
  'common.field_event.random_warp': '随机传送',
  'common.field_event.miracle': '奇迹',
  'common.field_event.air_raid': '空袭',
  'common.field_event.battlefield': '战场',
  'common.field_event.mine_layer': '布雷',
  'common.field_event.sprint': '疾行',
  'common.field_event.home_roulette': '家园轮换',
  'common.field_event.freeze': '冰冻',
  'common.field_event.goo': '黏液',
  'common.field_event.amplify': '强化',
  'common.field_event.backtrack': '逆行',
  'common.field_event.bomber': '炸弹',
  'common.field_event.confusion': '混乱',
  'common.field_event.mystery': '神秘',
  'common.field_event.treasure': '宝藏',
  'common.field_event.spores': '孢子',

  // 可查询与可修正的属性名。
  'common.stat.hp': '生命',
  'common.stat.max_hp': '生命上限',
  'common.stat.stars': '星星',
  'common.stat.wins': '胜利数',
  'common.stat.atk': '攻击',
  'common.stat.def': '防御',
  'common.stat.evd': '闪避',
  'common.stat.rec': '恢复',
  'common.stat.hand_keep': '手牌上限',
  'common.stat.card_uses': '可用卡片次数',
  'common.stat.dice_count': '骰子数量增加',
  'common.stat.dice_multiply': '骰子数量倍率',
  'common.stat.dice_faces': '可投点数限定',
  'common.stat.level': '等级',
  'common.stat.position': '所在格子',
  'common.stat.hand_size': '手牌数',
  'common.stat.move': '移动',

  // FB-021：骰子常驻修正可勾选的投骰场合（不勾任何一项＝所有场合通用）。
  'common.dice_purpose.panel': '格子',
  'common.dice_purpose.move': '移动',
  'common.dice_purpose.attack': '攻击',
  'common.dice_purpose.defend': '防御',
  'common.dice_purpose.evade': '闪避',
  'common.dice_purpose.revive': '复活',
  'common.dice_purpose.card_effect': '卡片效果',

  // 常驻修正的生效范围与持续时间。
  'common.turn_scope.all': '不限回合',
  'common.turn_scope.others': '仅其他玩家回合',
  'common.turn_scope.self': '仅拥有者回合',
  'common.duration.turn': '自身回合',
  'common.duration.chapter': '轮次',
  'common.duration.battle': '战斗',
  'common.duration.each_turn': '每回合消耗',

  // 常驻修正的作用对象。
  'common.passive_target.self': '使用者',
  'common.passive_target.all': '所有玩家',
  'common.passive_target.seat': '特定玩家',

  // 上面那些表拼不出来的短句（带参数的组装句子）。
  'common.passive_target.seat_numbered': '第 {seat} 席玩家',
  'common.card_type.hyper_prefix': 'Hyper · {label}',
  // FB-052：公共牌堆里的空白 Hyper 卡（内置合成定义，见 src/shared/blankHyper.ts）。
  // 名称与种类标签都要跟那张成品 Hyper 卡区分开，所以另写三条，不复用上面那条 hyper_prefix。
  'common.card_type.blank_hyper_prefix': '空白 Hyper · {label}',
  'common.card_type.blank_hyper_name': '空白 · {name}',
  'common.card_type.blank_hyper_unknown': '空白 Hyper 卡',
  'common.card_type.blank_hyper_badge': '空白',
  'common.card_type.blank_hyper_description': '空白 Hyper 卡：抽到或用效果加入手牌时会变成「{name}」；具体身份保留到弃牌洗回卡组刷新时才变回空白。',
  'common.card_type.blank_hyper_description_unknown': '空白 Hyper 卡：公共牌堆里的特殊卡片，抽到或加入手牌时会变成所属角色的 Hyper 卡；具体身份保留到弃牌洗回卡组刷新时才变回空白。',

  // 词条层自己抛的开发期错误（界面见不到，但也不留写死中文：core.ts 与 effectText.ts 共用这句）。
  'text.error.unexpected_params': '词条 {key} 多传了用不上的参数：{names}',
} as const;
