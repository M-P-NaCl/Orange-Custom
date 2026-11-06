import { effectEventParameters } from '../shared/effectContext';
import type { EffectGraph, GraphPort } from '../shared/graph/types';

type Direction = 'inputs' | 'outputs';
type PortNotes = Record<string, string>;

const reserveQuery = { target: '要查询储备的单位。', definition: '只统计属于此定义的储备实例。' };
const handFilter = { player: '要检查手牌的玩家。', definition: '只匹配此卡片定义，留空则不限。', minCost: '允许的最低费用，包含边界。', maxCost: '允许的最高费用，包含边界。' };
const bounds = { min: '区间的下边界。', max: '区间的上边界。' };

const inputs: Record<string, PortNotes> = {
  if: { condition: '为真时走「成立」，为假时走「不成立」。' },
  repeat: { count: '循环体要执行的次数。' },
  while: { condition: '每次执行「检查前」后重新读取，为真则继续循环。' },
  forEach: { list: '按顺序逐项遍历的列表。' },
  properties: { object: '要展开属性或字段的对象或结构实例。' },
  property: { object: '要读取所选属性的对象。' },
  lookup: { id: '用于查找指定类型对象的 ID。' },
  cast: { object: '要检查是否属于所选类型的对象。' },
  exists: { value: '要检查是否有值的可选输入。' },
  unwrap: { value: '要取出的可选值，为空时本次效果会报错。' },
  coalesce: { value: '优先使用的可选值。', fallback: '可选值为空时使用的备用值。' },
  binary: { left: '放在运算符左侧的值。', right: '放在运算符右侧的值。' },
  not: { value: '要反转的布尔条件。' },
  capture: { value: '执行到此节点时要保存快照的值。' },
  random: { min: '可能生成的最小整数。', max: '可能生成的最大整数。' },
  rollDie: { target: '进行本次掷骰的单位。' },
  choose: { options: '供玩家选择的非空列表。' },
  setVariable: { value: '要写入所选变量的新值。' },
  field: { record: '要从中读取字段的结构实例。' },
  updateField: { record: '要复制并更新字段的结构实例。', value: '替换所选字段的值。' },
  collection: { list: '要执行所选查询的列表。', index: '要读取的位置，从 0 开始。', value: '要在列表中查找的值。' },
  reroute: { value: '要原样传给下游的值。' },
  'action:damage': { target: '承受伤害的单位。', amount: '交给伤害规则结算的伤害量。' },
  'action:heal': { target: '接受治疗的单位。', amount: '交给治疗规则结算的恢复量。' },
  'action:change': { target: '要调整所选属性的单位。', amount: '加到所选属性上的数值，负数表示减少。' },
  'action:draw': { target: '获得卡片的玩家。', count: '要抽取或领取的卡片张数。' },
  'action:discard': { target: '要从手牌中弃牌的玩家。', count: '要弃置的手牌张数。' },
  'action:giveCard': { target: '接收新卡片的玩家。', definition: '用来生成卡片实例的作品定义。' },
  'action:transferCard': { card: '要转交且仍在原持有者手中的卡片。', target: '接收该手牌的玩家。' },
  'action:discardCard': { card: '要从持有者手中弃置的卡片实例。' },
  'action:move': { target: '要移动的玩家。', panel: '玩家移动后要到达的格子。' },
  'action:battle': { target: '效果拥有者要挑战的单位。' },
  'action:knockOut': { target: '要直接进入倒地状态的单位。' },
  'action:revive': { target: '要复活的倒地玩家。', hp: '复活后要设置的生命值。' },
  'action:panel': { panel: '要更改当前类型的地图格子。' },
  'action:grantReserve': { target: '获得储备的单位。', definition: '决定叠加和计时方式的储备定义。', duration: '按储备定义的计时单位计算的时长。', layers: '本次授予的储备层数。' },
  'action:endReserve': { target: '要移除储备的持有者。', definition: '属于此定义的储备都会结束。' },
  'action:consumeReserve': { target: '要消耗储备的持有者。', definition: '只消耗属于此定义的储备。', amount: '按所选方式消耗的层数或时间。' },
  'action:endReserveInstance': { reserve: '要结束的那一个储备实例。' },
  'action:consumeReserveInstance': { reserve: '要扣除层数或时间的储备实例。', amount: '按所选方式扣除的层数或时间。' },
  'action:passiveModifier': { target: '应用常驻属性修正的单位。', amount: '加到所选属性上的有限修正量。' },
  'action:log': { text: '要写入效果执行记录的文字。' },
  'kit:reserveLayers': reserveQuery,
  'kit:hasReserve': { ...reserveQuery, minimum: '储备总层数至少要达到此值。' },
  'kit:reserveInstances': reserveQuery,
  'kit:reserveTime': reserveQuery,
  'kit:filterHand': handFilter,
  'kit:countHand': handFilter,
  'kit:hasCard': { player: '要检查手牌的玩家。', definition: '要在手牌中查找的卡片定义。', minimum: '匹配的手牌至少要有这么多张。' },
  'kit:unitKind': { target: '要辨别是玩家、野怪还是 Boss 的单位。' },
  'kit:otherPlayers': { player: '要从结果中排除的玩家。' },
  'kit:samePanel': { origin: '要检查的格子，也可以提供位于该格的玩家。' },
  'kit:opponent': { target: '要查找其当前战斗对手的单位。' },
  'kit:health': { target: '要查询生命状况的单位。' },
  'kit:compareUnits': { left: '提供比较左值的单位。', right: '提供比较右值的单位。' },
  'kit:filterProperty': { list: '要逐项比较所选属性的对象列表。', compare: '与各对象的所选属性比较的基准值。' },
  'kit:sortProperty': { list: '要按所选属性排序的对象列表。' },
  'kit:extremeProperty': { list: '要从中查找属性极值的对象列表。' },
  'kit:aggregateProperty': { list: '要统计所选属性数值的对象列表。' },
  'kit:randomItem': { list: '供等概率抽取的候选项。' },
  'kit:weightedChoice': { list: '与权重按相同顺序排列的候选项。', weights: '逐项对应候选列表的非负权重，权重为 0 的项不会被选中。' },
  'kit:chance': { percent: '成功的概率，范围为 0 到 100。' },
  'kit:rollMany': { target: '每次掷骰使用的单位。', count: '要投掷的次数。' },
  'kit:increment': { amount: '加到当前变量值上的数值。' },
  'kit:counter': { amount: '本次累加到计数器的数值。', threshold: '触发达标分支所需达到的正数。' },
  'kit:clamp': { value: '要限制在区间内的数值。', ...bounds },
  'kit:toFinite': { value: '要转换的数值，可以是有限数，也可以是正或负无穷。', posInf: '输入为正无穷时输出的有限数值。', negInf: '输入为负无穷时输出的有限数值。' },
  'kit:safeDivide': { numerator: '被除的数值。', denominator: '用来除分子的数值。', fallback: '分母为零时直接输出的值。' },
  'kit:nonempty': { list: '要检查是否包含项目的列表。' },
  'kit:whenPresent': { value: '要检查是否非空且有效的值。' },
  'kit:chooseOrOnly': { list: '供直接选定或由玩家选择的候选项。' },
  'kit:inRange': { value: '要检查是否落在区间内的数值。', ...bounds },
  'kit:rangeSwitch': { value: '用于匹配已配置区间的数值。' },
  'kit:enumSwitch': { value: '用于精确匹配分支的枚举或文本值。' },
  'kit:scale': { base: '乘以百分比之前的原始数值。', percent: '应用于基础值的百分比，100 表示原值。' },
  'kit:exclude': { list: '要从中移除匹配项的列表。', excluded: '要从列表中排除的值。' },
  'kit:slice': { list: '要从开头或末尾取项的列表。', count: '最多取出这么多项。' },
  'kit:quantify': { list: '要逐项运行条件子图的列表。' },
  'kit:partition': { list: '要按条件子图拆成两组的列表。' },
  'kit:uniqueProperty': { list: '要按所选属性去重的对象列表。' },
  'kit:reserveBonus': { ...reserveQuery, perLayer: '每层储备提供的加成。', cap: '允许的最大加成，留空则不限。' },
  'kit:shortfall': { current: '已经拥有的数量。', target: '希望补足到的数量。' },
  'legacy:read': { target: '要读取所选属性的单位。' },
  'legacy:reserveLayers': { target: '要统计指定储备层数的单位。' },
  'legacy:length': { list: '要计算项数的列表。' },
  'legacy:at': { list: '要从中读取一项的列表。', index: '要读取的位置，从 0 开始。' },
  'legacy:set': { value: '要写入本次效果局部变量的值。' },
  'legacy:remember': { value: '要写入持久存储的值。' },
  'legacy:while': { condition: '每轮循环开始前检查，为真则执行循环体。' },
};

const outputs: Record<string, PortNotes> = {
  entry: { next: '从这里开始执行当前图。' },
  if: { then: '条件为真时执行。', else: '条件为假时执行。' },
  while: { condition: '每次判断是否继续循环之前先执行此分支。' },
  forEach: { item: '本次循环正在处理的列表项。', index: '当前项在列表中的位置，从 0 开始。' },
  literal: { value: '节点中设置的固定值。' },
  context: { value: '本次效果中所选的上下文对象。' },
  property: { value: '所选对象属性的当前值。' },
  lookup: { value: '按 ID 找到的对象，找不到时为空。' },
  cast: { value: '符合指定类型的对象，类型不符时为空。' },
  exists: { value: '有值且对象引用有效时为真。' },
  unwrap: { value: '取出的非空值。' },
  coalesce: { value: '可选值有值时输出原值，否则输出缺省值。' },
  binary: { value: '所选运算得到的数值或布尔结果。' },
  not: { value: '输入条件的反值。' },
  capture: { value: '执行到该节点时保存的值。' },
  random: { value: '本次生成的整数，包含上下限。' },
  rollDie: { value: '这枚骰子掷出的原始点数。' },
  choose: { value: '玩家从选项中选中的值。' },
  variable: { value: '所选变量在读取时的值。' },
  record: { value: '由各字段输入组成的新结构。' },
  field: { value: '所选字段在输入结构中的值。' },
  updateField: { value: '替换了所选字段的结构副本。' },
  list: { value: '按输入顺序组成的列表。' },
  reroute: { value: '从输入端原样传来的值。' },
  'kit:reserveLayers': { value: '匹配的储备实例层数之和。' },
  'kit:hasReserve': { value: '有匹配储备且总层数达到要求时为真。' },
  'kit:reserveInstances': { value: '该单位持有的所有匹配储备实例。' },
  'kit:reserveTime': { min: '匹配实例中最短的剩余时间，永久按无穷计算。', max: '匹配实例中最长的剩余时间，永久按无穷计算。', permanent: '至少有一个匹配实例为永久时为真。' },
  'kit:filterHand': { value: '所有匹配的手牌实例，保留手牌顺序。' },
  'kit:countHand': { value: '符合全部筛选条件的手牌张数。' },
  'kit:hasCard': { value: '指定卡片的张数达到最低要求时为真。' },
  'kit:unitKind': { isPlayer: '该单位为玩家时为真。', isWild: '该单位为普通野怪时为真。', isBoss: '该单位为 Boss 时为真。', player: '该单位对应的玩家对象，类型不符时为空。', wild: '该单位对应的野怪对象，类型不符时为空。', boss: '该单位对应的 Boss 对象，类型不符时为空。' },
  'kit:otherPlayers': { value: '除输入玩家外、符合配置的其他玩家。' },
  'kit:samePanel': { value: '在指定格子上且符合配置的玩家列表。' },
  'kit:opponent': { value: '该单位的当前战斗对手，未参战时为空。' },
  'kit:health': { hp: '单位当前的生命值。', maxHp: '单位当前的生命上限。', missing: '距生命上限还差多少，最低为 0。', excess: '当前生命超过上限的部分，最低为 0。', percent: '当前生命占上限的百分比，向下取整。', full: '当前生命达到或超过上限时为真。' },
  'kit:compareUnits': { difference: '左侧单位的属性值减去右侧的属性值。', greater: '左侧的属性值更大时为真。', equal: '两侧的属性值相等时为真。', less: '左侧的属性值更小时为真。' },
  'kit:filterProperty': { value: '属性符合比较条件的对象，保留原顺序。' },
  'kit:sortProperty': { value: '按所选属性及方向排序后的对象列表。' },
  'kit:extremeProperty': { extreme: '所选属性的最大或最小值，列表为空时为空。', items: '属性值等于极值的全部对象。' },
  'kit:aggregateProperty': { sum: '所有对象的所选属性之和。', min: '最小属性值，列表为空时为空。', max: '最大属性值，列表为空时为空。' },
  'kit:randomItem': { value: '等概率抽中的一项，候选为空时为空。' },
  'kit:weightedChoice': { value: '按权重抽中的一项，候选为空时为空。' },
  'kit:chance': { then: '概率判定成功时执行。', else: '概率判定失败时执行。', success: '本次概率判定是否成功。' },
  'kit:rollMany': { sum: '本次所有原始骰点之和。', rolls: '按投掷顺序记录的各次原始骰点。' },
  'kit:increment': { before: '累加之前的变量值。', value: '累加后写回变量的值。' },
  'kit:counter': { then: '累加后达到阈值时执行。', else: '累加后未达到阈值时执行。', total: '累加后、应用重置规则之前的计数。', value: '应用重置规则后写回变量的计数。', reached: '本次累加后的计数是否达到阈值。' },
  'kit:clamp': { value: '超出范围时取最近的边界，否则保留原值。' },
  'kit:toFinite': { value: '有限输入时原值；正无穷输入时为「正∞替代值」，负无穷输入时为「负∞替代值」。' },
  'kit:safeDivide': { value: '相除后向零取整的结果，分母为零时为缺省值。' },
  'kit:nonempty': { then: '列表至少有一项时执行。', else: '列表为空时执行。', count: '列表中的项目总数。' },
  'kit:whenPresent': { then: '输入有值且有效时执行。', else: '输入为空或对象引用失效时执行。', value: '从可选输入取出的有效值。' },
  'kit:chooseOrOnly': { then: '自动选定或收到玩家选择后执行。', else: '没有候选项时执行。', value: '自动选定或由玩家选中的项。' },
  'kit:inRange': { value: '按所选边界规则判断，数值在区间内时为真。' },
  'kit:rangeSwitch': { otherwise: '数值未匹配任何区间时执行。' },
  'kit:enumSwitch': { otherwise: '输入未匹配任何分支值时执行。' },
  'kit:scale': { value: '应用百分比并按所选方式取整后的数值。' },
  'kit:exclude': { value: '移除所有相等项后留下的列表。' },
  'kit:slice': { value: '从配置所选的一端取出的项目，保留原顺序。' },
  'kit:quantify': { any: '至少有一项通过条件时为真。', all: '所有项都通过条件时为真，空列表也为真。' },
  'kit:partition': { matching: '通过条件子图的项目，保留原顺序。', remaining: '未通过条件子图的项目，保留原顺序。' },
  'kit:uniqueProperty': { value: '每种属性值仅保留第一个对象的列表。' },
  'kit:reserveBonus': { value: '总层数乘以每层加成后应用上限的结果。' },
  'kit:shortfall': { value: '达到目标还需要补充的数量，最低为 0。' },
  'kit:firstTime': { then: '标记原本为假并已写入真时执行。', else: '标记原本已经为真时执行。', first: '本次是否首次将标记写为真。' },
  'legacy:read': { value: '所选单位属性的当前值。' },
  'legacy:reserveLayers': { value: '该单位持有的指定储备的总层数。' },
  'legacy:length': { value: '输入列表中的项目数。' },
  'legacy:at': { value: '指定位置的列表项，索引越界时会报错。' },
  'legacy:memory': { value: '从持久存储读取的值。' },
  'legacy:context': { value: '本次效果提供的所选上下文值。' },
};

const collectionResults: PortNotes = {
  length: '列表中的项目总数。',
  at: '指定索引的项目，索引越界时为空。',
  contains: '列表包含与查找值相等的项目时为真。',
  unique: '去掉重复项后保留的列表。',
  filter: '通过条件子图的项目列表。',
  map: '按原顺序收集每项的子图计算结果。',
  find: '首个通过条件子图的项目，没有匹配时为空。',
  count: '通过条件子图的项目数。',
  sum: '各项的子图计算结果之和。',
  sort: '按子图计算结果升序排列的项目列表。',
};

export function portHelp(type: string, direction: Direction, port: GraphPort, config: Record<string, unknown>, graph: EffectGraph): string {
  const { id, label } = port;
  const input = direction === 'inputs';
  const legacy = type.startsWith('legacy:');
  const op = legacy ? type.slice(7) : type;

  if (port.type.kind === 'exec') {
    if (id === 'in') return type === 'return' ? '沿此连线进入时结束当前子图并交回返回值。' : '沿此连线进入时执行此节点。';
    if (id === 'next') return outputs[op]?.next ?? '节点及其分支或循环完成后，从这里继续。';
    if (id === 'body') return op === 'forEach' ? '每处理一项就执行一次此分支。' : op === 'scope' ? '在指定的回合范围内执行此分支。' : '每次循环执行一次此分支。';
    if (id.startsWith('case')) return op === 'kit:rangeSwitch' ? `「${label}」是首个匹配区间时执行。` : `输入精确匹配「${label}」时执行。`;
  } else {
    if (op === 'entry') {
      if (graph.kind === 'event' || graph.kind === 'passive') {
        if (id === 'self') return '拥有当前效果的单位。';
        if (id === 'game') return '当前对局对象，可用于读取对局状态。';
      }
      if (graph.kind === 'event' && graph.hook) {
        if (id === 'event') return '触发当前效果的事件对象。';
        const eventNote = effectEventParameters(graph.hook).find(([key]) => key === id)?.[1];
        if (eventNote) return `${eventNote.replace(/作品 ID/g, '作品定义').replace(/实例 ID/g, '实例').replace('空文本', '空值')}。`;
      }
      return `调用方传入的「${label}」参数。`;
    }
    if (op === 'return') return `交回给调用方的「${label}」结果。`;
    if (op === 'call') return input ? `传给子图的「${label}」参数。` : `子图返回的「${label}」结果。`;
    if (op === 'record' && input) return `用于初始化结构的「${label}」字段。`;
    if (op === 'properties' && !input) return `从输入实例中读取的「${label}」。`;
    if (op === 'list' && input) return `放入列表第 ${Number(id.slice(4)) + 1} 个位置的值。`;
    if (op === 'collection' && !input) {
      const operation = String(config.operation ?? 'length');
      if (Object.hasOwn(collectionResults, operation)) return collectionResults[operation];
    }
  }

  const notes = input ? inputs : outputs;
  const nodeNotes = notes[type] ?? (legacy ? notes[op] ?? notes[`action:${op}`] : undefined);
  if (nodeNotes && Object.hasOwn(nodeNotes, id)) return nodeNotes[id];
  return input ? `为此节点提供「${label}」。` : `供下游使用的「${label}」。`;
}
