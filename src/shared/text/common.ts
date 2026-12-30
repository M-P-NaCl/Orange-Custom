/**
 * FB-046 词条 · common 域：跨界面复用的枚举显示名（第 1 波）。
 *
 * key 的读法：`common.<表>.<代码>`，代码就是数据里那个英文字段值，所以字典本身就是一张表，
 * 与 `src/shared/labels.ts` 里那些 `Record<CardType, string>` 一一对应。
 * 措辞逐字照搬词条化之前 labels.ts 里的写法，这一轮只改「文本从哪来」。
 */

/** 事件参数名（引擎下发 `EventField` 代码，界面按这张表显示）。 */
export const commonTexts = {
  'global.locate_action': '定位',
  'global.query_category': '全局效果/查询',
  'global.action_category': '全局效果/操作',
  // FB-138（真人 2026-12-14）：「随从」大类的两个末级目录（照「全局效果」那族的先例）。
  'follower.query_category': '随从/查询',
  'follower.action_category': '随从/操作',
  'common.description_annotation_hint': '注释格式：[显示文字](note:补充说明)。所有作品的作者说明都可使用；明细中点文字查看，其它显示位置只显示下划线文字。',
  'global.node_help': '操作无持有者的全局效果；定义可引用独立作品或本作品内置效果。实例可接获取属性、结束储备实例、消耗储备实例。',
  'global.help': '无持有者的效果。使用全局占位符，不能作为玩家或单位操作；请显式指定实际目标。自身回合计时按每个回合消耗，其余计时与储备效果一致。',
  'global.layers': '全局效果层数',
  'global.find': '查找全局效果',
  'global.consume': '消耗全局效果',
  'global.end': '结束全局效果',
  'global.grant': '给予全局效果',
  'global.owner': '全局',
  'global.locate': '定位 {name}',
  'global.active': '地图生效中效果',
  'global.effect_kind': '效果类型',
  'global.new': '新全局效果',
  'global.kind': '全局效果',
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
  // DEV-133（真人 2026-11-30）：「获得此效果时」那一条区分新获得／叠层刷新的参数（引擎下发 0 与 1）。
  'common.event_field.event_stacked': '本次获得是否为层数叠加',
  // DEV-290（真人 2026-12-30）：「玩家星星变化时」变化后的星星数（变化量走既有的「数量」，带符号）。
  'common.event_field.event_stars': '变化后的星星',

  // 卡片种类。Hyper 前缀那句是拼装（见 labels.ts 的 cardTypeLabel），这里只放种类名本身。
  'common.card_type.boost': '增益',
  'common.card_type.battle': '战斗',
  'common.card_type.trap': '陷阱',
  'common.card_type.event': '事件',
  'common.card_type.gift': '礼物',
  'common.card_type.banner': '旗帜',
  // FB-143：新卡片种类「场地卡」。
  'common.card_type.field': '场地',

  // FB-027：卡片选择弹窗里每个卡面下方的来源标签。
  'common.card_zone.own_hand': '手牌',
  'common.card_zone.other_hand': '其它玩家手牌',
  'common.card_zone.deck': '卡组',
  'common.card_zone.discard': '弃牌堆',
  'common.card_zone.trap': '陷阱',
  'common.card_zone.banner': '旗帜',
  // FB-143：场地卡展开后所在区域。
  'common.card_zone.field': '场地',
  'common.card_zone.playing': '正在使用',
  'common.card_zone.definition': '卡片定义',

  // 四种作品。
  'common.content_kind.card': '卡片',
  'common.content_kind.character': '角色',
  'common.content_kind.map': '地图',
  'common.content_kind.reserve': '储备效果',

  // 角色阵营。
  'common.character_role.player': '玩家角色',
  // FB-138（真人 2026-12-14）：第四种角色 role——「随从」。
  'common.character_role.follower': '随从角色',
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
  // DEV-133（真人 2026-11-30）：储备效果自己的那一条——每一次「授予储备」都响一次，
  // 只有刚被获得的那一份实例响应；叠层刷新也算获得，用「本次获得是否为层数叠加」区分。
  'common.hook.on_reserve_gain': '获得此效果时',
  'common.hook.chapter_start': '轮次开始时',
  'common.hook.chapter_end': '轮次结束时',
  'common.hook.turn_start': '有玩家开始回合时',
  'common.hook.turn_end': '有玩家结束回合时',
  'common.hook.on_draw': '有玩家抽牌后',
  // DEV-75（真人 11-19 02:18）：卡片自己的那一条——只有被拿到手里的这一张实例响应，
  // 用来在进手那一刻就把「设置手牌标记」这类状态写好（普通卡片仍受在手只读记录限制）。
  'common.hook.on_acquire': '获得此卡时',
  'common.hook.on_take': '有玩家获得卡片后',
  'common.hook.on_discard': '有玩家丢弃手牌后',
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
  // DEV-290（真人 2026-12-30）：资源变化那一条——星星真正变了（增加或减少都算）才响，
  // 登记点只有引擎的 changeStars 一个漏斗；玩家与野怪／Boss 都算（随从没有星星，不响）。
  'common.hook.on_stars_change': '玩家星星变化时',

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
  'common.stat.dice_count': '骰子数量',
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

  // FB-131：常驻「伤害调整」的方向与适用范围措辞（两颗下拉与两个勾选框的显示名；
  // 作品明细里那句生成文本另走 effect 域的词条）。范围全不勾＝两类通用。
  'common.damage_direction_dealt': '造成的伤害',
  'common.damage_direction_received': '受到的伤害',
  'common.damage_scope_attack': '攻击伤害',
  'common.damage_scope_effect': '效果伤害',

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

  // FB-120（DEV-136）：作品「持有期间的展示」的显示名。第二轮（真人 2026-11-30 14:0x，DEV-137）把它拆成
  // **载体 × 动作**两层：表在 labels.ts 的 `DISPLAY_STYLE_LABELS`（载体）与 `DISPLAY_MOTION_LABELS`（动作），
  // 工坊那两个下拉的候选与顺序、棋盘上的 data-display-style / data-display-motion 都读这两份代码。
  // 第一轮的「漂浮」本来是一种形态，现在归进动作层——存量作品里那些 `style:'float'` 由
  // `shared/displayEffects.ts` 的 `displayCarrierOf` 读成「角标＋上下漂浮」，工坊里也照这个回显，
  // 所以载体这一组不再有 float；同日 14:5x 又把**星点**（`sparkle`，徽标外围三颗同色小点）整档摘掉——
  // 那正是真人说「不是说在图标旁边添加粒子」指的那种做法。现在载体是四个：角标／光环／**环绕**／**飘落**，
  // 后两档的粒子就是图标本身。两个旧值仍被 `displayCarrierOf` 读成普通徽标（`float` 另带上下漂浮动作）。
  // 「不显示」与「静止」都不在这一族里：前者是把整条 display 清掉，后者是不写 motion 字段。
  'common.display_style.badge': '角标',
  'common.display_style.aura': '光环',
  'common.display_style.orbit': '环绕',
  'common.display_style.drift': '飘落',
  'common.display_motion.float': '上下漂浮',
  'common.display_motion.sway': '左右摇摆',
  'common.display_motion.breathe': '呼吸缩放',
  'common.display_motion.blink': '明暗闪烁',
  'common.display_motion.tremble': '高频颤动',
  'common.display_motion.wipe': '擦除高光',
  'common.display_motion.spin': '自身旋转',

  // FB-137（DEV-192）：全局效果「场地特效」九件的显示名。表在 labels.ts 的 `FIELD_FX_KIND_LABELS`
  // （书写顺序＝下拉顺序＝shared/fieldFx.ts 的 FIELD_FX_KINDS）；场地图层上每帧的
  // `data-field-fx-kind` 也写这几个代码。配色复用上面 `common.fx_tone.*` 那七档（席位色解析为
  // 当前回合玩家的席位色——全局没有持有者，真人拍板跟当前回合走）。
  'common.field_fx_kind.rain': '雨',
  'common.field_fx_kind.snow': '雪',
  'common.field_fx_kind.fog': '雾',
  'common.field_fx_kind.stars': '星夜',
  'common.field_fx_kind.firefly': '萤火',
  'common.field_fx_kind.icon_fall': '图标飘落',
  'common.field_fx_kind.icon_rise': '图标上浮',
  'common.field_fx_kind.icon_banner': '横幅文本',

  // 上面那些表拼不出来的短句（带参数的组装句子）。
  'common.passive_target.seat_numbered': '第 {seat} 席玩家',
  'common.card_type.hyper_prefix': 'Hyper · {label}',
  // DEV-205（真人 2026-12-15）：起步卡同样另起一句（与 Hyper 卡互斥，见 labels.ts 的 cardTypeLabel）。
  'common.card_type.starter_prefix': '起步 · {label}',
  // FB-052：公共牌堆里的空白 Hyper 卡（内置合成定义，见 src/shared/blankHyper.ts）。
  // 名称与种类标签都要跟那张成品 Hyper 卡区分开，所以另写三条，不复用上面那条 hyper_prefix。
  'common.card_type.blank_hyper_prefix': '空白 Hyper · {label}',
  'common.card_type.blank_hyper_name': '空白 Hyper · {name}',
  'common.card_type.blank_hyper_unknown': '空白 Hyper 卡',
  'common.card_type.blank_hyper_badge': '空白 Hyper',
  'common.card_type.blank_hyper_description': '空白 Hyper 卡：抽到或用效果加入手牌时会变成「{name}」；具体身份保留到弃牌洗回卡组刷新时才变回空白。',
  'common.card_type.blank_hyper_description_unknown': '空白 Hyper 卡：公共牌堆里的特殊卡片，抽到或加入手牌时会变成所属角色的 Hyper 卡；具体身份保留到弃牌洗回卡组刷新时才变回空白。',

  // 词条层自己抛的开发期错误（界面见不到，但也不留写死中文：core.ts 与 effectText.ts 共用这句）。
  'text.error.unexpected_params': '词条 {key} 多传了用不上的参数：{names}',
// DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」节点的四类特效、三档强度、三种配色与三档落点。
// DEV-152（真人 2026-12-05）：特效扩到十类、配色扩到七种（追加的六类与四种排在后面，书写顺序就是下拉顺序）。
// DEV-153（真人 2026-12-05）：再加全屏八件与镜头四件（种类 22），外加「特效范围」三档（结构 A2）。
// 书写顺序就是工坊那几个下拉的顺序（与上面 DISPLAY_STYLE_LABELS 同一口径）；节点上的代码写在
// `shared/effectFlashes.ts` 那几张清单里，这里只出中文名。
  'common.fx_kind.burst': '闪光爆芯',
  'common.fx_kind.ring': '扩散环',
  'common.fx_kind.rise': '光点上浮',
  'common.fx_kind.text': '文字飘升',
  'common.fx_kind.double_ring': '双环反转',
  'common.fx_kind.tile_glow': '格子亮起',
  'common.fx_kind.star_rain': '落星雨',
  'common.fx_kind.star_burst': '星芒爆闪',
  'common.fx_kind.vortex': '漩涡',
  'common.fx_kind.beam': '光柱',
  'common.fx_kind.screen_flash': '全屏色闪',
  'common.fx_kind.shockwave': '整盘冲击波',
  'common.fx_kind.sweep': '斜向扫光',
  'common.fx_kind.star_storm': '全屏星雨',
  'common.fx_kind.edge_glow': '边缘流光',
  'common.fx_kind.vignette': '暗角聚焦',
  'common.fx_kind.impact_lines': '放射冲击线',
  'common.fx_kind.banner': '大字横幅',
  'common.fx_kind.shake': '震屏',
  'common.fx_kind.punch_in': '推近特写',
  'common.fx_kind.zoom_out': '拉远全图',
  'common.fx_kind.pan_to': '平移聚焦',
  'common.fx_scope.board': '棋盘特效',
  'common.fx_scope.fullscreen': '全屏特效',
  'common.fx_scope.camera': '镜头特效',
  'common.fx_power.small': '小',
  'common.fx_power.normal': '标准',
  'common.fx_power.large': '大',
  'common.fx_tone.seat': '席位色',
  'common.fx_tone.gold': '暖金',
  'common.fx_tone.white': '冷白',
  'common.fx_tone.red': '焰红',
  'common.fx_tone.blue': '冰蓝',
  'common.fx_tone.green': '翠绿',
  'common.fx_tone.purple': '幻紫',
  'common.fx_anchor.unit': '挂在单位身上',
  'common.fx_anchor.panel': '落在格子上',
  'common.fx_anchor.center': '画面中央',
} as const;
