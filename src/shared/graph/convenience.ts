import { t, type GraphPort, type NodeDefinition } from './types';

const p = (id: string, label: string, type = t.number, value?: GraphPort['default']): GraphPort => ({ id, label, type, ...(value !== undefined ? { default: value } : {}) });
const out = (type = t.number) => p('value', '结果', type);
const target = p('target', '单位', t.object('unit')), player = p('player', '玩家', t.object('player'));
const reserve = p('definition', '储备定义', t.object('reserveDefinition')), card = p('definition', '卡片定义', t.object('cardDefinition'));
const list = p('list', '列表', t.list(t.any));
const then = p('then', '成立', t.exec), otherwise = p('else', '不成立', t.exec), next = p('next', '然后', t.exec);
const configOptions = (values: string[]): [string, string][] => values.map(v => [v, v]);
export const convenienceNodes: NodeDefinition[] = [];
function add(id: string, label: string, category: string, inputs: GraphPort[], outputs: GraphPort[], description: string, example: string, notes: string[], config: Record<string, unknown> = {}, mode: NodeDefinition['mode'] = 'pure', passive = mode === 'pure', options?: NodeDefinition['configOptions']) {
  convenienceNodes.push({ type: `kit:${id}`, label, category, inputs: mode === 'pure' ? inputs : [p('in', '执行', t.exec), ...inputs], outputs: mode === 'action' ? [next, ...outputs] : outputs, description, help: { example, notes }, config, mode, passive, configOptions: options });
}
const reserveNotes = ['只统计该单位持有且定义匹配的实例；交叉型实例合并统计。'];
add('reserveLayers', '获取储备总层数', '储备/查询与统计', [target, reserve], [out(t.finite)], '合计单位持有的指定储备效果层数。', '计算中毒总层数作为伤害。', [...reserveNotes, '没有匹配实例时返回 0。']);
add('hasReserve', '是否持有储备', '储备/查询与统计', [target, reserve, p('minimum', '最低层数', t.finite, 1)], [out(t.boolean)], '检查是否有匹配实例且总层数达到要求。', '至少持有 3 层护盾时走强化分支。', [...reserveNotes, '最低层数必须为非负整数；没有实例始终为假。']);
add('reserveInstances', '获取指定储备实例', '储备/查询与统计', [target, reserve], [out(t.list(t.object('reserve')))], '返回匹配实例，保留获得顺序。', '逐个消耗某种储备的剩余时间。', [...reserveNotes, '没有匹配实例时返回空列表。']);
add('reserveTime', '获取储备剩余时间统计', '储备/查询与统计', [target, reserve], [p('min', '最短时间', t.optional(t.number)), p('max', '最长时间', t.optional(t.number)), p('permanent', '存在永久实例', t.boolean)], '统计指定储备的剩余时间与永久状态。', '在所有护盾即将到期时触发提醒。', [...reserveNotes, '没有实例时最短、最长为空；永久时间按正无穷参与比较。']);
const handInputs = [player, p('definition', '限定卡片定义', t.optional(t.object('cardDefinition')), null), p('minCost', '最低费用', t.finite, 0), p('maxCost', '最高费用', t.finite, 1000000)];
const handConfig = { cardType: 'all', hyper: 'all' };
const handOptions = { cardType: [['all', '不限'], ['boost', '增益'], ['battle', '战斗'], ['trap', '陷阱'], ['event', '事件'], ['gift', 'GIFT'], ['banner', 'BANNER']] as [string, string][], hyper: [['all', '不限'], ['yes', '仅 Hyper'], ['no', '排除 Hyper']] as [string, string][] };
add('filterHand', '筛选手牌', '卡片/手牌查询', handInputs, [out(t.list(t.object('card')))], '按定义、类型、Hyper 标记和费用范围筛选手牌。', '找到费用不超过 3 的战斗牌。', ['所有启用条件同时满足；费用边界包含在内。', '输出实际卡片实例，保留手牌顺序；没有匹配项时为空列表。'], handConfig, 'pure', true, handOptions);
add('countHand', '统计指定手牌数量', '卡片/手牌查询', handInputs, [out(t.finite)], '按与筛选手牌相同的条件统计数量。', '根据持有的 GIFT 数量计算加成。', ['条件同时生效；没有匹配项时返回 0。'], handConfig, 'pure', true, handOptions);
add('hasCard', '是否持有指定卡片', '卡片/手牌查询', [player, card, p('minimum', '最低数量', t.finite, 1)], [out(t.boolean)], '检查手牌中指定定义的卡片数量。', '持有至少两张恢复牌时发动能力。', ['最低数量须为非负整数；设为 0 时总是成立。']);
add('unitKind', '判断单位类型', '对象/单位与战斗', [target], [p('isPlayer', '是玩家', t.boolean), p('isWild', '是野怪', t.boolean), p('isBoss', '是 Boss', t.boolean), p('player', '玩家对象', t.optional(t.object('player'))), p('wild', '野怪对象', t.optional(t.object('npc'))), p('boss', 'Boss 对象', t.optional(t.object('npc')))], '判断单位角色并提供对应的可选对象。', '受伤者是玩家时查询其手牌。', ['不匹配的对象输出为空。']);
add('otherPlayers', '获取其他玩家', '对象/玩家与位置', [player], [out(t.list(t.object('player')))], '取得对局中除指定玩家外的玩家。', '对其他未倒地玩家逐个结算。', ['按席位顺序返回，包含 CPU。'], { excludeKO: true });
add('samePanel', '获取同格玩家', '对象/玩家与位置', [p('origin', '玩家或格子', t.any)], [out(t.list(t.object('player')))], '取得指定玩家所在格子或指定格子上的玩家。', '对同格其他玩家造成伤害。', ['输入玩家时可排除该玩家；输入格子时没有“自己”可排除。'], { excludeSelf: true, excludeKO: true });
add('opponent', '获取当前战斗对手', '对象/单位与战斗', [target], [out(t.optional(t.object('unit')))], '取得当前战斗中指定单位的另一方。', '仅对当前对手施加修正。', ['不在当前战斗中或没有战斗时返回空值。']);
add('health', '获取生命状况', '对象/单位与战斗', [target], [p('hp', '当前生命'), p('maxHp', '生命上限'), p('missing', '已损失生命'), p('excess', '超额生命'), p('percent', '生命百分比'), p('full', '已满血', t.boolean)], '同时查询生命与衍生状态。', '每损失 2 点生命增加 1 点攻击。', ['已损失与超额生命最低为 0；超额生命也视为满血。', '百分比向下取整，可超过 100；生命上限为 0 时百分比为 0。']);
add('compareUnits', '比较单位属性', '对象/单位与战斗', [p('left', '左侧单位', t.object('unit')), p('right', '右侧单位', t.object('unit'))], [p('difference', '左减右'), p('greater', '大于', t.boolean), p('equal', '等于', t.boolean), p('less', '小于', t.boolean)], '比较两个单位的指定数值属性。', '自己的星星少于对手时获得补偿。', ['使用当前属性；常驻图中读取修正前属性。', '相同无穷的差值约定为 0。'], { property: 'stars' });
const propertyConfig = { object: 'player', property: 'stars' };
add('filterProperty', '按属性筛选对象', '列表/属性查询', [list, p('compare', '比较值', t.any, 0)], [out(t.list(t.any))], '用一个属性比较条件筛选列表。', '筛选星星大于 50 的玩家。', ['顺序不变；不需要建立条件子图。', '大小比较只支持数值或文本；等于、不等于支持对象引用；「包含」按标签列表是否含该文本、或文本是否含该子串筛选（FB-019 标签筛选）。'], { ...propertyConfig, operator: '>=' }, 'pure', true, { operator: [...configOptions(['==', '!=', '<', '<=', '>', '>=']), ['contains', '包含'], ['notContains', '不包含']] });
add('deckTop', '查看卡组顶 X 张', '卡组/查询与整理', [p('count', '张数', t.finite, 5)], [out(t.list(t.object('card')))], '按抽取顺序返回公共牌堆顶部最多 X 张卡片实例；只查看，不改变牌堆也不触发抽牌事件。', '取牌堆顶 5 张，用「按属性筛选对象」挑出目标卡后「将卡组卡片加入手牌」。', ['X 最多 64，牌堆不足时返回现有张数。', '输出的是卡片实例引用，可接卡组移动 / 弃置 / 加入卡组等操作。'], {}, 'pure', true);
add('sortProperty', '按属性排序对象', '列表/属性查询', [list], [out(t.list(t.any))], '按选定数值或文本属性稳定排序。', '按生命从少到多排列玩家。', ['相同属性保留原顺序。'], { ...propertyConfig, descending: false });
add('extremeProperty', '获取属性最高／最低的对象', '列表/属性查询', [list], [p('extreme', '极值', t.optional(t.number)), p('items', '所有并列对象', t.list(t.any))], '找出数值属性最高或最低的所有对象。', '对星星最多的所有玩家结算。', ['空列表输出空极值与空列表；并列对象保留原顺序。'], { ...propertyConfig, highest: true });
add('aggregateProperty', '汇总对象属性', '列表/属性查询', [list], [p('sum', '总和'), p('min', '最小值', t.optional(t.number)), p('max', '最大值', t.optional(t.number))], '汇总列表中对象的数值属性。', '计算其他玩家拥有的星星总数。', ['空列表总和为 0，最小与最大值为空。', '正负无穷相加等未定义运算会报错。'], propertyConfig);
add('randomItem', '随机选取一项', '随机与选择/随机', [list], [out(t.optional(t.any))], '从列表中等概率选取一项。', '随机选中一个其他玩家。', ['空列表返回空值且不消耗随机数；否则消耗一次随机数。', '必须接执行线；本次结果供所有消费者共享。'], {}, 'action');
add('weightedChoice', '按权重随机选择', '随机与选择/随机', [list, p('weights', '权重列表', t.list(t.finite))], [out(t.optional(t.any))], '根据同位置的权重随机选取一项。', '以 1:3 的权重选择两种奖励。', ['两列表长度须一致，权重须非负；非空列表总权重须大于 0。', '空列表返回空值；非空时消耗一次随机数。'], {}, 'action');
add('chance', '按概率分支', '随机与选择/随机', [p('percent', '成功概率 %', t.finite, 50)], [then, otherwise, next, p('success', '判定成功', t.boolean)], '按百分比决定走成立或不成立分支。', '30% 概率触发额外抽牌。', ['概率须在 0–100；每次执行消耗一次随机数，包括 0% 和 100%。', '所选分支完成后执行“然后”。'], {}, 'control', false);
add('rollMany', '重复掷骰并汇总', '随机与选择/骰子', [target, p('count', '次数', t.finite, 2)], [p('sum', '总点数'), p('rolls', '各次点数', t.list(t.number))], '连续执行指定次数的掷骰并汇总。', '掷两枚骰，以总点数造成伤害。', ['次数须为 0–256 的整数；每次掷骰均沿用游戏修正与事件。', '零次输出总和 0 与空列表。'], {}, 'action');
add('increment', '变量增减', '变量与结构/变量', [p('amount', '增量', t.number, 1)], [p('before', '原值'), out()], '读取数值变量，加上增量后写回并输出。', '累计受到伤害的次数。', ['需选择数值变量；是否跨事件保留由变量作用域决定。'], { variableId: '' }, 'action', true);
add('counter', '计数达到阈值', '变量与结构/变量', [p('amount', '增量', t.number, 1), p('threshold', '阈值', t.finite, 3)], [then, otherwise, next, p('total', '重置前总数'), out(), p('reached', '已达标', t.boolean)], '累加计数，判断是否达标并按配置重置。', '每触发三次伤害获得奖励，达标后扣除 3。', ['阈值须大于 0；每次执行只触发一次达标出口，扣除阈值也仅扣一次。', '结果为重置后的变量值；分支完成后执行“然后”。'], { variableId: '', reset: 'subtract' }, 'control', true, { reset: [['keep', '保留'], ['zero', '清零'], ['subtract', '扣除阈值']] });
add('clamp', '限制数值范围', '数值与逻辑/数值', [p('value', '数值'), p('min', '下限', t.number, 0), p('max', '上限', t.number, 100)], [out()], '将数值限制在闭区间内。', '将奖励星星限制在 0–10。', ['下限不能大于上限。']);
add('safeDivide', '安全除法', '数值与逻辑/数值', [p('numerator', '分子'), p('denominator', '分母', t.number, 1), p('fallback', '零分母缺省值', t.number, 0)], [out()], '分母为零时返回缺省值，否则相除。', '人数为零时平均奖励返回 0。', ['除法向零取整；其他未定义运算仍报错。']);
add('toFinite', '数值转换为有限数', '数值与逻辑/数值', [p('value', '数值（可含 ∞）'), p('posInf', '正∞替代值', t.finite, 1000000), p('negInf', '负∞替代值', t.finite, -1000000)], [out(t.finite)], '有限数值原样输出；正无穷与负无穷分别替换为指定的替代数值。数值输出接有限数值输入时编辑器会自动插入本节点。', '把 ∞ 攻击力的读取结果换算成 10000 点常驻修正。', ['两个替代值本身必须是有限数值；建议不超过游戏结算边界 ±1,000,000。', '只有类型可为 ∞ 的数值端口需要本节点；有限数值输出可直接连接，无需转换。']);
add('nonempty', '列表非空分支', '流程/条件分支', [list], [then, otherwise, next, p('count', '项目数量', t.finite)], '按列表是否含有项目选择分支。', '存在候选目标时才继续选择。', ['空列表进入不成立分支。'], {}, 'control', true);
add('whenPresent', '仅在值存在时执行', '流程/条件分支', [p('value', '可选值', t.any)], [then, otherwise, next, out(t.any)], '值存在时进入成立分支并提供取出的值。', '有战斗对手时才结算。', ['失效对象引用也视为不存在；取出的值只能用于成立分支。'], {}, 'control', true);
add('chooseOrOnly', '选择唯一或询问玩家', '随机与选择/玩家选择', [list], [p('then', '已选定', t.exec), p('else', '无目标', t.exec), next, out(t.any)], '零项跳过，一项直接选定，多项询问玩家。', '从符合条件的手牌中选择一张。', ['仅多项时等待玩家选择；沿用效果拥有者的选择规则。', '选中值只能在已选定分支使用；所有分支完成后执行“然后”。'], { label: '请选择目标' }, 'control', false);
add('inRange', '数值区间判断', '数值与逻辑/逻辑', [p('value', '数值'), p('min', '下限', t.number, 0), p('max', '上限', t.number, 100)], [out(t.boolean)], '检查数值是否落在指定区间。', '生命介于 1 与 3 时触发。', ['可以分别选择是否包含上下边界；下限不能大于上限。'], { includeMin: true, includeMax: true });
add('rangeSwitch', '数值多路分支', '流程/多路分支', [p('value', '数值')], [p('otherwise', '未匹配', t.exec), next], '按数值落入的区间执行不同分支。', '骰点 1–3 与 4–6 分别结算。', ['区间包含边界；重叠时选择配置顺序中第一个匹配区间。', '最多 16 个分支；所选分支完成后执行“然后”。'], { ranges: [{ min: 1, max: 3, label: '1–3' }, { min: 4, max: 6, label: '4–6' }] }, 'control', true);
add('enumSwitch', '枚举多路分支', '流程/多路分支', [p('value', '枚举或文本', t.text, '')], [p('otherwise', '未匹配', t.exec), next], '按枚举或文本的精确值执行不同分支。', '增益牌与战斗牌走不同效果。', ['区分大小写；最多 16 个不重复选项。', '所选分支完成后执行“然后”。'], { cases: ['boost', 'battle', 'trap'] }, 'control', true);
add('scale', '按比例计算数值', '数值与逻辑/数值', [p('base', '基础值'), p('percent', '比例 %', t.finite, 50)], [out()], '将基础值乘以百分比，并按指定方式取整。', '扣除目标 20% 的星星，向下取整。', ['比例可大于 100 或为负；零乘无穷等未定义运算会报错。'], { rounding: 'floor' }, 'pure', true, { rounding: [['floor', '向下取整'], ['ceil', '向上取整'], ['trunc', '向零取整'], ['round', '四舍五入（半值向正方向）']] });
add('exclude', '从列表排除指定对象', '列表/整理', [list, p('excluded', '待排除对象', t.any)], [out(t.list(t.any))], '移除所有与指定值相等的项目。', '从目标列表中排除自己。', ['对象按实际对象身份比较；其余项目保留原顺序。']);
add('slice', '取列表前／后若干项', '列表/整理', [list, p('count', '数量', t.finite, 1)], [out(t.list(t.any))], '取得列表开头或结尾的指定数量项目。', '排序后取生命最低的两个玩家。', ['数量须为非负整数；超过长度时返回整个列表，0 返回空列表。'], { end: false });
add('quantify', '判断任一／全部满足条件', '列表/条件子图', [list], [p('any', '至少一个满足', t.boolean), p('all', '全部满足', t.boolean)], '使用条件子图检查列表项目。', '判断是否所有玩家都已满血。', ['子图须有一个列表项输入和一个布尔输出；每项仅计算一次。', '空列表的任一为假、全部为真。'], { functionId: '' });
add('partition', '按条件拆分列表', '列表/条件子图', [list], [p('matching', '满足条件', t.list(t.any)), p('remaining', '不满足条件', t.list(t.any))], '按条件子图将项目分成两组。', '将玩家拆分为倒地和未倒地两组。', ['子图须有一个输入和一个布尔输出；每项仅计算一次，两组均保留原顺序。'], { functionId: '' });
add('uniqueProperty', '按对象属性去重', '列表/属性查询', [list], [out(t.list(t.any))], '同一属性值只保留第一个对象。', '卡片实例按“卡片定义”去重，每种保留一张。', ['保留首次出现顺序；可选属性为空的项目视为同一组。'], { object: 'card', property: 'definition' });
add('reserveBonus', '获取单位的指定储备加成值', '储备/查询与统计', [target, reserve, p('perLayer', '每层数值', t.number, 1), p('cap', '加成上限', t.optional(t.number), null)], [out()], '将指定储备总层数乘以每层数值，并应用可选上限。', '每层强化增加 2 点，上限为 6。', ['无储备时原始加成为 0；不连接上限时不封顶。', '可用于常驻图；常驻结果是否接受无穷由接收端决定。']);
add('shortfall', '补足到指定数量', '数值与逻辑/数值', [p('current', '当前数量'), p('target', '目标数量')], [out()], '计算还差多少才能达到目标，最低为 0。', '将手牌补足到 3 张。', ['已经达到或超过目标时返回 0；本节点只计算数量，不修改状态。']);
add('firstTime', '标记首次发生', '变量与结构/变量', [], [p('then', '首次发生', t.exec), p('else', '已经发生', t.exec), next, p('first', '本次是首次', t.boolean)], '读取布尔变量，首次为假时写入真并走首次分支。', '每轮仅触发一次奖励，轮次开始时另行清零。', ['必须选择布尔变量；跨事件记录应使用存储变量。', '不会自动按回合重置，需要由其他事件写入假。'], { variableId: '' }, 'control', true);

export const predicateKits = new Set(['kit:quantify', 'kit:partition']);
export const variableKits = new Set(['kit:increment', 'kit:counter', 'kit:firstTime']);
export const propertyKits = new Set(['kit:filterProperty', 'kit:sortProperty', 'kit:extremeProperty', 'kit:aggregateProperty', 'kit:uniqueProperty']);
export function kitBranches(node: { type: string; config: Record<string, unknown> }): string[] {
  if (['kit:rangeSwitch', 'kit:enumSwitch'].includes(node.type)) { const config = { ...convenienceNodes.find(n => n.type === node.type)?.config, ...node.config }; const values = config[node.type === 'kit:rangeSwitch' ? 'ranges' : 'cases']; return [...(Array.isArray(values) ? values.slice(0, 16) : []).map((_, i) => `case${i}`), 'otherwise']; }
  return convenienceNodes.find(n => n.type === node.type)?.mode === 'control' ? ['then', 'else'] : [];
}
