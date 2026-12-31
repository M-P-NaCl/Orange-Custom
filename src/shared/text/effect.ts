/**
 * FB-046 词条 · effect 域：工坊「效果说明」里由程序自动生成的那批句子。
 * 这些文字是作者看效果明细、编辑器写脚本时逐字看到的，所以措辞、空格、全角符号都按
 * 词条化之前 src/shared/effectText.ts 的写法原样登记；带 {x} 的地方由代码填进
 * 「属性名 / 表达式片段 / 作品链接」，其中作品链接是一段可点对象，因此这个文件用
 * effectText.ts 里的 se() 按段拼装（t() 只填纯文本，见那里的说明）。
 */
export const effectTexts = {
  // 表达式（条件与数值里嵌的那段说明）
  'effect.expr.true': '真',
  'effect.expr.false': '假',
  'effect.expr.variable': '变量「{name}」',
  'effect.expr.memory': '存储变量「{name}」（缺省为 0）',
  'effect.expr.read': '{target}的{stat}',
  'effect.expr.binary': '（{left} {op} {right}）',
  'effect.expr.operator_and': '且',
  'effect.expr.operator_or': '或',
  'effect.expr.operator_divide': '÷（取整）',
  'effect.expr.operator_modulo': '取余',
  'effect.expr.not': '非（{value}）',
  'effect.expr.random': '从 {min} 至 {max} 随机取整数（含两端）',
  'effect.expr.reserve_layers': '{target} 持有的储备效果「{reserve}」的总层数（未持有时为 0）',
  'effect.expr.roll_die': '让 {target} 投掷一枚骰子，返回 1–6 的点数，并触发「{hook}」',
  'effect.expr.list': '列表［{items}］',
  'effect.expr.list_separator': '、',
  'effect.expr.length': '{list}的长度',
  'effect.expr.at': '{list}中索引为 {index} 的项（从 0 开始）',

  // 语句（效果明细里一行一条的操作）
  'effect.statement.graph_missing': '节点能力（打开节点图查看对象、条件与操作）',
  // FB-055：生成文本时遇到没选变量（或变量已删）的变量节点，就地写这一句，不再抛错把整页崩掉。
  'effect.text.variable_unselected': '（变量未选择）',
  'effect.statement.all_players': '所有玩家',
  'effect.statement.dice_scope': '（仅「{purposes}」场合的投掷）',
  'effect.statement.dice_scope_separator': '」「',
  'effect.statement.dice_faces_missing': '（尚未勾选点数）',
  'effect.statement.dice_faces': '限定 {who} {scope}只能掷出 {faces} 点；同时存在多个点数限定时，以最后结算到的一个为准。',
    // FB-056：两条常驻语句在作品明细里的说法（{who} 是收件人、{conditions} 是条件摘要、{change} 是加值或倍率那段）。
  'effect.statement.restrict_card_use_cannot': '不让{who}使用这些卡片：{conditions}。',
  'effect.statement.restrict_card_use_can_only': '只让{who}使用这些卡片：{conditions}。',
  'effect.statement.card_filter_type': '{type}类卡片',
  'effect.statement.card_filter_hyper_yes': 'Hyper 卡',
  'effect.statement.card_filter_hyper_no': '不是 Hyper 的卡',
  'effect.statement.card_filter_cost': '费用 {min}–{max}',
  'effect.statement.card_filter_level': '等级 {min}–{max}',
  'effect.statement.card_filter_tags_any': '标签含任一：{tags}',
  'effect.statement.card_filter_tags_all': '标签含全部：{tags}',
  'effect.statement.card_filter_separator': '、',
  'effect.statement.card_filter_tag_separator': '、',
  'effect.statement.card_filter_none': '（没填任何条件）',
  // 「卡片条件」（真人 2026-12-09）：条件摘要里那一段；拿不到图名的调用处（作品明细的语句档）用不带名字的兜底。
  'effect.statement.card_filter_condition': '卡片条件：{name}',
  'effect.statement.card_filter_condition_unknown': '卡片条件（计算子图）',
  'effect.statement.adjust_card_cost': '{who}使用卡片的费用{change}。',
  'effect.statement.card_cost_add': '加上 {amount}',
  'effect.statement.card_cost_multiply': '乘 {amount}',
  'effect.statement.card_cost_mode_add': '加值',
  'effect.statement.card_cost_mode_multiply': '倍率',
  // FB-131：常驻「伤害调整」在作品明细里那句读法（{who} 是收件人、{direction} 是造成 / 受到、
  // {scope} 是范围摘要、{change} 是运算与数值那段、{bounds} 是上下限摘要，没填的界限不出现在句子里）。
  'effect.statement.adjust_damage': '将 {who}{direction}{scope}伤害{change}{bounds}（多条伤害调整与获得顺序无关：先全部加减累加、再逐颗乘除、再下限后上限、最后取余；最终为负按 0）。',
  'effect.statement.damage_direction_dealt': '造成的',
  'effect.statement.damage_direction_received': '受到的',
  'effect.statement.damage_scope_all': '攻击与效果',
  'effect.statement.damage_scope_separator': '与',
  'effect.statement.damage_add': '加上 {amount}',
  'effect.statement.damage_subtract': '减去 {amount}',
  'effect.statement.damage_multiply': '乘以 {amount}',
  'effect.statement.damage_divide': '除以 {amount}',
  'effect.statement.damage_modulo': '对 {amount} 取余',
  'effect.statement.damage_minimum': '以下限 {amount} 约束',
  'effect.statement.damage_maximum': '以上限 {amount} 约束',
  'effect.statement.damage_bounds': '（伤害下限 {min}、伤害上限 {max}）',
  'effect.statement.damage_bounds_min_only': '（伤害下限 {min}）',
  'effect.statement.damage_bounds_max_only': '（伤害上限 {max}）',
  // 节点图生成的那一行里补的摘要（端口本身只写「对象 / 修正」，看不出调的是哪个方向、哪种伤害、怎么调）。
  'effect.statement.adjust_damage_node': '{direction} · {scope} · 运算 {operator}',
  'effect.statement.damage_legacy_bounds': '旧版界限：下限 {min} · 上限 {max}',
  'effect.statement.damage_unlimited': '不限',
  // 2026-12-09：骰子数量增加与倍率合并成「骰子数量」——两条旧词条（dice_multiply / dice_count）删除，
  // 语句改走下面这条运算感知的读法（运算措辞复用 damage_add 那一组）。
  'effect.statement.passive_modifier': '将 {who} 的{stat}常驻{change}（多条并存时与获得顺序无关：先加减、再乘除、再下限后上限、最后取余；能力固定最后）。',
  // 节点图生成的那一行里补的摘要（端口本身只写「属性 / 修正」，看不出这颗节点按哪种运算参与合并）。
  'effect.statement.passive_modifier_node': '{stat} · 运算 {operator}',
  // FB-058（真人 11-12 18:16）：「属性固定」在作品明细里那句读法——写清它不是加法、也不吃后续修正。
  'effect.statement.fix_stat': '在常驻生效期间把 {who} 的{stat}固定为 {amount}（结算排在属性修正之后，临时状态与属性修正都不再改变它；同一属性有多条固定时，以最晚结算到的为准）。',
  // 节点图生成的那一行里补的属性名（端口本身只写「修正：数值」，看不出钉的是哪一项）。
  'effect.statement.fix_stat_node': '固定的属性：{stat}',
  // FB-066（真人 11-13 01:19）：「限时属性调整」在作品明细里那句生成文本。
  'effect.statement.adjust_stat_timed': '让 {who} 的{stat}在 {duration} 个{unit}内按 {amount} 调整（负值为减少；内部走一份引擎自带的储备，同一属性同一方向重复施加会合并成一条，到期自动结束）。',
  'effect.statement.grant_reserve': '使 {target} 获得储备效果「{reserve}」，持续 {duration} 个该效果的计时单位，增加 {layers} 层。',
  'effect.statement.end_reserve': '结束 {target} 身上所有「{reserve}」储备效果实例。',
  'effect.statement.consume_layers': '层',
  'effect.statement.consume_duration': '个计时单位（跳过永久实例）',
  'effect.statement.consume_reserve': '消耗 {target} 的「{reserve}」储备效果 {amount} {unit}，从最早获得的实例开始扣除；没有可消耗的实例时跳过。',
  'effect.statement.set': '将变量「{name}」设为 {value}。',
  'effect.statement.remember_card': '将 {value} 写入这张卡的卡片记录「{name}」。',
  'effect.statement.remember_memory': '将 {value} 写入存储变量「{name}」。',
  'effect.statement.set_marker': '把 {value} 作为标记显示在持有者的这张手牌上（FB-020，随实例记录保存）。',
  'effect.statement.revive': '若 {target} 已倒地，将其复活并设为 {hp} HP（受生命上限约束）。',
  'effect.statement.knock_out': '若 {target} 尚未倒地，将其 HP 设为 0 并触发倒地事件。此操作无伤害事件和战斗奖励。',
  'effect.statement.battle': '安排效果拥有者与 {target} 战斗。',
  // DEV-295（真人 2026-12-31）：「目标检测/升级」在作品明细里的两种说法（开没开「无视目标」）。
  'effect.statement.norma_check': '让 {who} 进行一次 Norma 检测，与停在家园格那次一样：按其当前的 Norma 方式（星星／胜利数）对照本级目标，达到就升级（5 级达成即获胜），未达成只留一条日志。升级不花费星星与胜利数；达成后照常触发「有玩家达成 Norma 并升级后」事件、再选一次 Norma，Boss 排期与极速打底也照家园那条走。',
  'effect.statement.norma_check_ignore': '让 {who} 进行一次 Norma 检测（无视目标：跳过对照、始终视为达成并升级，星星与胜利数不变），与停在家园格那次一样：5 级达成即获胜；达成后照常触发「有玩家达成 Norma 并升级后」事件、再选一次 Norma，Boss 排期与极速打底也照家园那条走。',
  'effect.statement.transfer_card': '从拥有者的手牌中，将实例 ID 为 {card} 的卡转交给 {target}。',
  'effect.statement.change_hp': '直接将 {target} 的 HP 加上 {amount}。正值可超过生命上限，负值不触发伤害事件。',
  'effect.statement.change_cap': '，修正持续 1,000,000 轮',
  'effect.statement.change': '将 {target} 的{stat}加上 {amount}（负值为减少）{cap}。',
  'effect.statement.heal': '为 {target} 恢复 {amount} HP，最多恢复至生命上限。',
  'effect.statement.damage': '对 {target} 造成 {amount} 点伤害。伤害事件按结算后的伤害触发：被修正到 0（或从一开始就是 0）也算造成了 0 点伤害、照发事件（数值 0）；闪避成功不产生伤害。',
  'effect.statement.draw_mode_draw': '从牌堆顶抽取',
  'effect.statement.draw_mode_take': '从牌堆顶直接取得（只触发获得卡片事件）',
  'effect.statement.draw': '让 {target} {mode} {count} 张卡。',
  'effect.statement.give_card': '为 {target} 生成一张卡片「{card}」。',
  'effect.statement.discard': '让 {target} 丢弃手牌前 {count} 张。',
  'effect.statement.deck_to_hand': '从卡组取出列表 {cards} 中的卡片，按列表顺序加入 {target} 的手牌（视为获得卡片，不走抽牌事件）。',
  'effect.statement.deck_to_discard': '从卡组取出列表 {cards} 中的卡片放入弃牌堆，并为 {target} 触发弃牌事件。',
  'effect.statement.deck_top': '卡组顶部（下一张先被抽到）',
  'effect.statement.deck_bottom': '卡组底部',
  'effect.statement.add_new_to_deck': '将一张新生成的「{card}」卡片放到{where}。',
  'effect.statement.move_list_to_deck': '将列表 {cards} 中的卡片移动到{where}。',
  'effect.statement.move_list_with_new_to_deck': '将列表 {cards} 中的卡片，连同一张新生成的「{card}」，移动到{where}。',
  'effect.statement.shuffle_deck': '把整个卡组重新洗切。',
  'effect.statement.move': '将 {target} 移到格子 {panel}，触发移动结算事件。',
  'effect.statement.panel': '将格子 {panel} 的类型改为「{panelType}」。',
  'effect.statement.if': '如果 {condition}：',
  'effect.statement.else': '否则：',
  'effect.statement.repeat': '重复 {count} 次：',
  'effect.statement.while': '当 {condition} 成立时，重复：',
  'effect.statement.for_each': '依次遍历 {list}，将每项设为变量「{name}」：',
  'effect.statement.choose': '让效果拥有者从 {options} 中选择一项，存入变量「{name}」。提示：{label}。',
  // 「可选」的玩家选择在作品明细里的说法：可以不选、不选时变量写空值。
  'effect.statement.choose_optional': '让效果拥有者从 {options} 中选择一项，也可以不选择任何选项完成这次选择（不选时存入变量「{name}」的是空值）。提示：{label}。',
  // 真人 2026-12-15：「操作者」输入接了人时的两种说法——由那位玩家来选择（选项只下发给他）。
  'effect.statement.choose_operator': '让 {who} 从 {options} 中选择一项，存入变量「{name}」（选项只下发给他看）。提示：{label}。',
  'effect.statement.choose_optional_operator': '让 {who} 从 {options} 中选择一项，也可以不选择任何选项完成这次选择（不选时存入变量「{name}」的是空值；选项只下发给他看）。提示：{label}。',
  // 节点图上那行生成文本的摘要：这颗节点开了「可选」。
  'effect.statement.choose_optional_note': '可跳过',
  // DEV-295：「目标检测/升级」开了「无视目标」时，节点图上那行生成文本的摘要。
  'effect.statement.norma_check_ignore_note': '无视目标：始终视为达成',
  // FB-057：「公开列表」在作品明细里的两种说法（接了选择者 / 没接）。
  'effect.statement.choose_public': '把 {options} 同时对所有玩家公开，由 {who} 在其中选一项写进变量「{name}」（弹窗标题 {label}）；其他玩家看得见同样的选项，但不能选。',
  'effect.statement.choose_public_no_chooser': '把 {options} 对所有玩家公开一次（弹窗标题 {label}）：没人被指定来选择，窗口只展示、流程不等待，变量「{name}」写入空值。',
  // FB-149：「玩家选择（多选）」／「公开列表（多选）」在作品明细里的说法——写明挑「下限～上限」项、结果是列表。
  'effect.statement.choose_many': '让效果拥有者从 {options} 中选择 {min}–{max} 项，存入变量「{name}」（结果是列表）。提示：{label}。',
  'effect.statement.choose_many_operator': '让 {who} 从 {options} 中选择 {min}–{max} 项，存入变量「{name}」（选项只下发给他看，结果是列表）。提示：{label}。',
  'effect.statement.choose_public_many': '把 {options} 同时对所有玩家公开，由 {who} 在其中选 {min}–{max} 项写进变量「{name}」（结果是列表；弹窗标题 {label}）；其他玩家看得见同样的选项，但不能选。',
  'effect.statement.choose_public_many_no_chooser': '把 {options} 对所有玩家公开一次（弹窗标题 {label}）：没人被指定来选择，窗口只展示、流程不等待，变量「{name}」写入空列表。',
  // 「展示列表」（真人 2026-12-12）在作品明细里的说法：只给指定玩家看、只确认不选择。
  'effect.statement.display_list': '把 {options} 展示给 {who} 看（只展示、不从中选择，弹窗标题 {label}）；对方按「确认」后流程继续。',
  // DEV-212（真人 2026-12-16）：「玩家」没接（默认＝效果拥有者）时的说法。
  'effect.statement.display_list_self': '把 {options} 展示给效果拥有者本人看（只展示、不从中选择，弹窗标题 {label}）；本人按「确认」后流程继续。',
  // FB-138（真人 2026-12-14）：「随从」三颗语句的明细行与「获得随从」的配置摘要。
  'effect.statement.grant_follower': '{who} 获得随从「{work}」{note}',
  'effect.statement.swap_follower': '{who} 与自己的随从交换角色',
  'effect.statement.lose_follower': '{who} 失去自己的随从',
  'effect.follower_note_prefix': '（{notes}）',
  'effect.follower_note_separator': '；',
  'effect.follower_battle_optional': '可选代替：涉及他的战斗由本人在与随从之间选一边',
  'effect.follower_battle_forced': '强制代替：涉及他的战斗随从直接上场',
  'effect.follower_scope_def_only': '只代替防守',
  'effect.follower_scope_atk_only': '只代替进攻',
  'effect.follower_share_note': '共用玩家内容（手牌 / 储备 / 状态）',
  'effect.follower_swap_note': '可交换',
  'effect.follower_no_revive_note': '倒下即移除',
  'effect.statement.log': '显示日志 {text}。',
  'effect.statement.notice': '在画面上弹一次提示 {text}（只影响显示，不改变任何数值或事件顺序）。',

  // 段落标题与收尾（effectTextParts 拼的那几段）
  'effect.part.empty': '没有效果节点。',
  'effect.part.hand_only': '{event}（在手期间只记录，不改变游戏状态）{scope}',
  // FB-143：场地卡展开后其余事件才全功率生效；onAcquire 仍按在手只读记录。
  'effect.part.field_only': '{event}（展开场地后生效）{scope}',
  'effect.part.event_scope': '（{scope}）',
  'effect.part.heading': '{heading}：',
  'effect.part.nothing': '\n　无操作。',
  'effect.part.passive': '常驻生效',
  // DEV-141（FB-121）：「展示特效」——措辞里写明它只影响显示，免得作者以为它会改状态。
  'effect.statement.show_effect': '播一次展示特效：{kind}（强度 {power}／配色 {tone}／落点：{anchor}）。只影响显示，不改数值、不动流程，也不产生等待。',
  // DEV-228：「自定义特效」在效果明细里的措辞（范围／配色／落点三档与 showEffect 同一组表）。
  'effect.statement.custom_effect': '播一次自定义特效（{paramCount} 颗自由参数）：脚本返回的那条时间线（数个段按偏移排先后、可重叠组合）决定的那一次画面。进演出队列并等待，播完才放行；只影响显示，不改数值、不动流程。',
} as const;
