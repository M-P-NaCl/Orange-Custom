/**
 * FB-046 词条 · graph 域（第二段：节点配置面板上的选项与字段名）。
 * key 读法：graph.fallback.*（节点定义缺失时的兜底说法）、graph.option.<组>_<代码>（下拉项）、
 * graph.field_label.<配置项代码>（配置项左侧那个名字）。措辞逐字照搬词条化之前
 * src/shared/graph/configuration.ts 的写法，e2e 会按这些中文定位控件，改一个字都会红。
 */
export const graphNodeTexts = {
  'graph.field_label.use_card_require_level': '要求满足等级',
  'graph.field_label.use_card_pay_cost': '支付使用费用',
  'graph.fallback.category': '待配置',
  'graph.fallback.description': '请检查节点配置。',
  'graph.fallback.issue': '配置无效',

  // FB-138（真人 2026-12-14）：「随从」对象标签与「获得随从」那颗属性页的控件文案。
  'graph.object_label.follower': '随从',
  'graph.option.follower_battle_none': '不代替',
  'graph.option.follower_battle_optional': '可选代替',
  'graph.option.follower_battle_forced': '强制代替',
  'graph.field_label.follower_battle_mode': '代替战斗',
  'graph.field_label.follower_scope_def': '防守时',
  'graph.field_label.follower_scope_atk': '进攻时',
  'graph.field_label.follower_share': '共用玩家内容',
  'graph.field_label.follower_swap': '可交换',
  'graph.field_label.follower_revive': '倒下后可复活',
  // FB-138：「获得随从」生成文本的配置摘要（节点图那侧的生成文本读这几条）。
  'graph.follower_battle_optional': '可选代替：涉及他的战斗由本人在与随从之间选一边',
  'graph.follower_battle_forced': '强制代替：涉及他的战斗随从直接上场',
  'graph.follower_scope_def_only': '只代替防守',
  'graph.follower_scope_atk_only': '只代替进攻',
  'graph.follower_share_note': '共用玩家内容（手牌 / 储备 / 状态）',
  'graph.follower_swap_note': '可交换',
  'graph.follower_no_revive_note': '倒下即移除',
  'graph.follower_note_separator': '；',

  // 上下文节点的下拉项
  'graph.option.context_self': '效果拥有者',
  'graph.option.context_game': '对局',
  'graph.option.context_event': '本次事件',
  'graph.option.context_reserve': '当前储备实例',
  'graph.option.context_battle': '当前战斗',
  'graph.option.context_card_instance': '这张卡片实例 ID',

  // 常量类型
  'graph.option.value_type_number': '数值（支持 ∞）',
  'graph.option.value_type_finite': '有限数值',
  'graph.option.value_type_boolean': '布尔',
  'graph.option.value_type_text': '文本',
  // 真人 2026-11-28：「创建列表」属性页上那句口径；下拉里的「任意值」复用 graph.type.any，与端口上显示的类型名同一份措辞。
  'graph.hint.list_item_type': '「任意值」＝不限类型，列表类型按第 1 项填的值判断（旧作品就是这个）。选定具体类型后，每个项目都要填上或接一条同类型的数据线；用到这颗节点时缺一项就会点名。选作品定义时项目直接下拉选作品。',

  // 列表查询方式
  'graph.option.operation_length': '长度',
  'graph.option.operation_at': '索引项',
  'graph.option.operation_contains': '包含',
  'graph.option.operation_unique': '去重',
  'graph.option.operation_filter': '筛选',
  'graph.option.operation_map': '映射',
  'graph.option.operation_find': '查找',
  'graph.option.operation_count': '条件计数',
  'graph.option.operation_sum': '求和',
  'graph.option.operation_sort': '稳定排序',

  // 取牌方式 / 储备方式的 mode（按节点类型二选一）
  'graph.option.mode_draw': '抽牌',
  'graph.option.mode_take': '取牌',
  'graph.option.mode_layers': '层数',
  // FB-056：「使用卡片限制 / 使用费用修正」两个常驻节点的控件文案（graph.option.* 是下拉取值，graph.field_label.* 是字段名，graph.hint.* 是属性页里那句提示）。
  'graph.option.card_mode_cannot': '不能',
  'graph.option.card_mode_can_only': '只能',
  'graph.option.card_cost_add': '加值（可为负）',
  'graph.option.card_cost_multiply': '倍率',
  'graph.option.card_type_all': '不限',
  'graph.option.hyper_yes': '是 Hyper',
  'graph.option.hyper_no': '不是 Hyper',
  'graph.option.tag_mode_any': '含任一标签',
  'graph.option.tag_mode_all': '含全部标签',
  'graph.field_label.cost_min': '费用下限（-1 为不限）',
  'graph.field_label.cost_max': '费用上限（-1 为不限）',
  'graph.field_label.level_min': '等级下限（-1 为不限）',
  'graph.field_label.level_max': '等级上限（-1 为不限）',
  'graph.field_label.tags': '标签（逗号分隔）',
  'graph.field_label.tag_mode': '标签怎么算命中',
  'graph.hint.card_cannot_empty': '「不能」这条一个条件都没填＝不生效；要压住某类卡，至少填一项。',
  'graph.hint.card_can_only_empty': '「只能」这条一个条件都没填＝这个席位一张卡都不能用（真人 2026-11-12 拍的口径）。',
  'graph.hint.card_cost_merge': '几条费用修正并存时：先把加值累加（可以是负数），再逐条乘倍率，只在最后向下取整一次；算下来不足 1 星就是 0 星（免费）。倍率写小数会按你写的原值参与，不会中途被取整。',
  // 「卡片条件」（真人 2026-12-09）：两颗常驻节点各接一张本作品的计算子图筛卡片（1 进卡片实例、1 出布尔）。
  'graph.field_label.card_condition': '卡片条件',
  // 追加口径：不接子图（默认）时这颗下拉的空档写「不筛选」，不是共用的「请选择」。
  'graph.option.card_condition_none': '不筛选',
  'graph.hint.card_condition': '选一张本作品的计算子图来筛选效果生效的卡片：它恰好要有 1 个输入端口（接卡片实例）与 1 个输出端口（布尔），对某张卡返回 true 即满足筛选——「使用卡片限制」按它决定这张卡能否用，「使用费用修正」按它决定这条修正是否生效在这张卡上。与其余条件同时满足才命中；不选＝没有这一条；图跑不出结果时按不满足算，不报错。',
  // FB-058（真人 11-12 18:16）：「属性固定」的属性名与那句结算口径——它排在属性修正之后，
  // 与「常驻属性修正」只差这一步，不写清楚作者很容易以为两条是同一种加法。
  'graph.field_label.stat_fix': '要固定的属性',
  'graph.hint.stat_fix_rule': '「固定」不是加法：这件作品常驻生效期间，这一项属性就是这个数，临时状态与常驻属性修正都不再改变它（结算排在属性修正之后）。同一个属性被几条固定同时钉住时，以最晚结算到的那一条为准；骰子的数量与点数另有规则，不在这颗节点里（要限定骰子点数用「限制骰子点数」）。',
  'graph.option.mode_duration': '时间',

  // FB-131（真人 2026-12-05）：常驻「伤害调整」的控件文案（graph.field_label.* 是字段名，graph.hint.* 是属性页里那句提示）。
  // 方向下拉的候选不另立 graph.option.*：它直接读 labels.ts 的 DAMAGE_DIRECTION_LABELS（与 common.damage_direction_* 同源一份）。
  'graph.field_label.damage_direction': '调整方向',
  'graph.field_label.damage_min': '伤害下限（-1 为不限）',
  'graph.field_label.damage_max': '伤害上限（-1 为不限）',
  'graph.field_label.damage_scopes': '适用范围（全不勾＝通用）',
  'graph.option.damage_min': '下限',
  'graph.option.damage_max': '上限',
  'graph.hint.damage_merge': '「下限」「上限」也是运算，界限值填在「修正」端口。几条伤害调整并存时与获得顺序无关：先把所有加减累加（可为负），再逐颗乘除（÷ 除数为 0 的那条跳过），再下限（几条取最大）后上限（几条取最小），最后逐颗取余（% 除数为 0 的那条跳过）——取余排在上下限之后；最终为负按 0——这个 0 照算一次「0 点伤害」、会触发「有单位受到伤害后」（数值 0），中途不夹——取整只发生在引擎伤害结算那一步。这里的 ÷ 是真除；要算法表里那个取整的 ÷，把它放进数值表达式里。攻击伤害＝战斗攻防结算的那一笔，效果伤害＝其余非战斗伤害（造成伤害语句、场地事件、格子伤害）。',
  // 2026-12-09：「常驻属性修正」的「运算」合并口径——与「伤害调整」同一条顺序（加减→乘除→下限→上限→取余；
  // 2026-12-31 真人改口径：取余从乘除段挪到最后、排在上限之后），
  // 差别只有：属性这边没有「负数按 0」、上限在「能力固定」之下；骰子数量也走这条，最终仍夹 1–12 枚。
  'graph.hint.stat_merge': '「运算」与「伤害调整」同一套：+ − × ÷ % 下限 上限，界限值也填在「修正」端口。几条属性修正并存时与获得顺序无关：先把所有加减累加（可为负），再逐颗乘除（÷ 除数为 0 的那条跳过），再下限（几条取最大）后上限（几条取最小），最后逐颗取余（% 除数为 0 的那条跳过）——取余排在上下限之后；「属性固定」排在这之上最后结算、直接把这项属性钉成你填的数。骰子数量也走这条合并，最终每掷最少 1 枚、最多 12 枚；其余属性仍按各自既有上下限收口（攻防躲最多 9、手牌上限至少 0、可用卡片次数最多 64 等）。这里的 ÷ 是真除；要算法表里那个取整的 ÷，把它放进数值表达式里。',

  // 「可选」的玩家选择（真人 2026-12-07）：属性页上那颗勾选框的字段名与勾上后就地提示的那句口径。
  'graph.field_label.choose_optional': '可选',
  'graph.hint.choose_optional': '勾上「可选」后，玩家可以不选择任何选项完成这次选择：节点多出「已选择 / 未选择 / 然后」三个执行出口——选了走「已选择」，没选走「未选择」（「结果」端口给出的是空值），两条分支结束后都接回「然后」。CPU 不会主动跳过，照旧必挑一项。',
  // DEV-295（真人 2026-12-31）：「目标检测/升级」的「无视目标」勾选框与勾上后就地提示的那句口径。
  'graph.field_label.ignore_goal': '无视目标',
  'graph.hint.norma_ignore_goal': '勾上「无视目标」后，这颗节点跳过 Norma 目标对照、始终视为达成并升级（5 级达成时照样获胜）；星星与胜利数两样都不因此改变。',

  // FB-018：「加入卡组」的放置位置
  'graph.option.position_top': '牌堆顶部（下次先抽到）',
  'graph.option.position_bottom': '牌堆底部',

  // 配置项左侧的名字
  'graph.field_label.card_type': '卡片类型',
  'graph.field_label.hyper': 'Hyper 条件',
  'graph.field_label.exclude_ko': '排除倒地玩家',
  'graph.field_label.exclude_self': '排除自身',
  'graph.field_label.descending': '降序',
  'graph.field_label.highest': '取最大值',
  'graph.field_label.reset': '达到阈值后',
  'graph.field_label.end': '从末尾取',
  'graph.field_label.include_min': '包含下限',
  'graph.field_label.include_max': '包含上限',
  'graph.field_label.rounding': '取整方式',
  'graph.field_label.ranges': '数值区间',
  'graph.field_label.cases': '枚举分支',
  'graph.field_label.object': '对象类型',
  'graph.field_label.property': '属性',
  'graph.field_label.key': '上下文',
  'graph.field_label.value_type': '常量类型',
  // 真人 2026-11-28：「创建列表」那颗与「常量类型」同款的下拉。
  'graph.field_label.item_type': '项目类型',
  'graph.field_label.operator': '运算',
  // FB-066（真人 11-13 01:19）：「限时属性调整」节点上的两处字段名（属性沿用「要固定的那一项」同类的写全法，单位三档）。
  'graph.field_label.stat_timed_adjust': '要限时调整的属性',
  'graph.field_label.duration_unit': '计时单位',
  'graph.field_label.variable_id': '变量',
  'graph.field_label.record_id': '结构',
  'graph.field_label.graph_id': '子图',
  'graph.field_label.function_id': '计算子图',
  'graph.field_label.operation': '查询方式',
  'graph.field_label.field': '字段',
  'graph.field_label.count': '项数',
  'graph.field_label.stat': '属性',
  'graph.field_label.mode': '方式',
  // FB-056：两个「使用卡片」常驻节点的「方式」字段各有更具体的名字（共用那句「方式」太含糊）。
  'graph.field_label.card_use_mode': '怎么限制',
  'graph.field_label.cost_mode': '怎么改费用',
  'graph.field_label.label': '选择提示',
  'graph.field_label.text': '注释内容',
  'graph.field_label.name': '变量名',
  'graph.field_label.reserve_id': '储备定义 ID',
  'graph.field_label.card_id': '卡片定义 ID',
  'graph.field_label.panel_type': '格子类型',
  'graph.field_label.turn_scope': '回合范围',

  // 端口与表达式的类型名（连线检查、节点提示里都会出现）
  'graph.type.any': '任意值',
  'graph.type.number': '数值',
  'graph.type.finite': '有限数值',
  'graph.type.boolean': '布尔',
  'graph.type.text': '文本',
  'graph.type.exec': '执行',
  'graph.type.record': '结构',
  'graph.type.list': '列表<{item}>',
  'graph.type.optional': '可选<{item}>',
  // DEV-228 重设计：「自定义特效」那几颗自由参数端口的名字（param0… 按数量动态生成）。
  'graph.port_label.param': '参数 {p0}',

  // 数据对象名（对象读取 / 对象属性节点的下拉项）
  'graph.object_label.unit': '单位',
  'graph.object_label.player': '玩家',
  'graph.object_label.npc': '野怪 / Boss',
  'graph.object_label.character': '角色定义',
  'graph.object_label.card': '卡片实例',
  'graph.object_label.card_definition': '卡片定义',
  'graph.object_label.panel': '格子',
  'graph.object_label.map': '地图',
  'graph.object_label.reserve': '储备实例',
  'graph.object_label.reserve_definition': '储备定义',
  'graph.object_label.game': '对局',
  'graph.object_label.event': '事件',
  'graph.object_label.battle': '战斗',
  'graph.object_label.active': '主动效果',
  'graph.object_label.active_definition': '主动效果定义',
// DEV-141（FB-121）：「展示特效」节点那五个下拉的字段名（DEV-153 起多一颗「特效范围」）。
  'graph.field_label.fx_scope': '特效范围',
  'graph.field_label.fx_kind': '特效种类',
  'graph.field_label.fx_power': '强度',
  'graph.field_label.fx_tone': '配色',
  'graph.field_label.fx_anchor': '落点',
  // DEV-228：「自定义特效」三段代码那三个代码框的字段名＋「参数数量」那颗数字框的字段名。
  'graph.field_label.fx_custom_css': 'CSS 代码',
  'graph.field_label.fx_custom_markup': 'SVG 标记',
  'graph.field_label.fx_custom_script': 'JS 脚本',
  'graph.field_label.param_count': '参数数量',
  'graph.hint.custom_effect': '这条节点是一条时间线：JS 是函数体，拿 ctx 与 helpers 两个形参，最后 return 一个对象（字段 durationMs／steps）——steps 是复数段（每段＝一个子特效：棋盘／全屏绘制段带 markup／css／color／at，镜头段带 camera、可带 exitOverview 要求退出全图），按各自 delayMs 排先后、窗口重叠即组合，一段都没给时兜底把上面那两段静态代码铺成一层棋盘段。durationMs 夹 200–5000ms。自由参数（paramCount 那颗）接好后在 ctx.params 里按位置取；落点／颜色全由代码给（helpers.seatColor 取席位色、ctx.game 读对局）。CSS 选择器自动收进根类作用域、@keyframes 自动改名；段上挂 --fx-step-delay／--fx-step-duration 排期，可用变量 --fx-color／--fx-view-*。markup 走白名单清洗。节点说明与「AI 编写」文档里有完整契约。',
} as const;
