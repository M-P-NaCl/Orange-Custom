import type { NodeDefinition } from './types';

// Shared by the inspector and guide; folders never affect saved node identifiers.
const descriptions: Record<string, string> = {
  entry: '事件触发或子图调用时从这里开始。数据输出提供本次调用的参数和上下文。',
  return: '结束当前子图并返回各输出参数。所有完成路径都必须提供要求的返回值。',
  if: '根据布尔条件执行成立或不成立分支，分支结束后继续「然后」。',
  repeat: '按指定次数执行循环体，完成后继续「然后」。次数受执行预算限制。',
  while: '每次先执行「检查前」，重新计算条件；成立时执行循环体，否则完成循环。',
  forEach: '按列表顺序逐项执行循环体，当前项和从 0 开始的索引仅在循环体中使用。',
  literal: '输出固定的数值、布尔或文本。普通输入也可以直接填写常量。',
  context: '取得效果拥有者、对局、本次事件、当前战斗或当前储备。不存在的临时上下文返回空值。',
  property: '读取指定对象的一项当前属性。新作品建议使用「获取属性」一次展开多个输出。',
  lookup: '使用明确的对象类型和 ID 查找对象，查找失败返回空值。普通文本不会自动成为对象。',
  cast: '判断对象是否属于指定类型，符合时输出该类型对象，不符合时返回空值。单位、玩家与野怪的端口已可自由互连，只有需要按类型走不同分支或取得更精确类型时才用本节点。',
  exists: '判断值是否非空；对象引用还会检查对象目前是否有效。输出布尔结果。',
  coalesce: '可选值非空时输出原值，为空时输出缺省值。两个输入应提供兼容的数据类型。',
  binary: '执行所选算术、比较或布尔运算。算术返回数值，比较与逻辑运算返回布尔值。',
  not: '反转布尔条件：真变为假，假变为真。',
  capture: '执行到此处时读取并复制输入，后续使用同一份快照。需要保留修改前的属性时使用。',
  random: '每次执行生成一个包含上下限的随机整数，多条下游连线共享同一结果。',
  rollDie: '让指定单位掷一枚骰子，沿用游戏掷骰规则。每次执行只掷一次，结果可供多处使用。',
  choose: '暂停效果并请玩家从列表中选择一项，收到回答后继续执行。选项不能为空。选项全部是卡片时（填实例 ID 文本、接卡片对象或卡片定义都可以），对局改用卡片专用弹窗：标题用本节点的名称，标题下面显示这个效果所属作品的说明文字（没写说明就不显示），再列出卡面、每个卡面下面写明它来自哪个区域（手牌 / 卡组 / 弃牌堆 / 陷阱 / 旗帜 / 其它玩家手牌 / 正在使用 / 卡片定义）、长按卡面查明细、按「确认选择」提交——待选的卡片可以在任何区域，不要求从手牌栏挑。',
  record: '根据所选结构定义构造一份值，各字段可以连接数据或填写默认值。',
  field: '从结构值中读取指定字段，输出类型跟随结构定义。',
  updateField: '复制结构并替换一个字段，输出新结构，原结构保持原值。',
  list: '按输入顺序创建列表，最多 256 项；调整项数可添加或删除输入端口。',
  collection: '执行列表计数、索引、筛选、映射等操作。需要条件或计算时选择一个输入、一个输出的计算子图。',
  call: '调用作品内的计算子图或执行子图，输入输出随子图签名变化。局部变量互相隔离，不能递归调用。',
  reroute: '原样传递输入数据，用于整理长连线；不会保存快照或改变执行顺序。',
  comment: '为一组逻辑添加解释文字，可配合命名分组和折叠整理画布，不参与结算。',
  'action:damage': '对单位造成伤害，沿用伤害、倒地及相关事件规则。输入是目标对象和伤害量。',
  'action:heal': '按游戏治疗规则恢复单位生命，受生命上限及相关规则约束。',
  'action:change': '对所选属性增加输入量，负值表示减少。胜利数仅适用于玩家；结算沿用对应属性规则。',
  'action:draw': '让玩家抽取指定数量的卡片；抽牌与取牌模式沿用各自的事件及手牌规则。',
  'action:discard': '按游戏规则弃掉玩家指定数量的手牌。要指定某张牌时使用「弃置指定手牌」。',
  'action:giveCard': '根据卡片定义生成一张卡片并交给玩家。输入卡片定义而非手牌实例。',
  'action:transferCard': '将一张实际手牌转交给另一玩家。卡片必须仍在原持有者手中，结算沿用转交规则。',
  'action:discardCard': '弃置一张指定的实际手牌。失效引用或不在手中的卡片不能作为有效手牌操作。',
  'action:move': '将玩家移动到指定格子，沿用效果移动的事件规则。输入地图中的格子对象。',
  'action:battle': '让效果拥有者与目标单位发起战斗，受当前游戏阶段及战斗规则限制。',
  'action:knockOut': '使目标单位直接倒地，按游戏倒地规则处理后续事件。',
  'action:revive': '按复活规则恢复倒地玩家，并设置指定生命值。',
  'action:panel': '将指定格子的当前类型改为所选类型，格子的基础定义保持原值。',
  'action:grantReserve': '给单位授予指定储备定义，使用所填层数和时长，叠加与计时方式由储备定义决定。',
  'action:endReserve': '结束该单位持有的指定同类储备。只结束一个实例时使用「结束指定储备」。',
  'action:consumeReserve': '按层数或时间消耗该单位持有的指定同类储备，沿用同类储备消耗规则。',
  'action:endReserveInstance': '结束指定储备实例，不影响其他同定义实例。实例必须仍然有效。',
  'action:consumeReserveInstance': '按所选方式消耗指定实例的层数或剩余时间，沿用储备消耗与结束规则。',
  'action:passiveModifier': '仅在常驻图中输出单位属性修正，不直接改写基础属性。修正量必须是有限数值。',
  'action:log': '在效果执行记录中写入文字，便于测试和定位逻辑。',
  // FB-032：纯演出节点。措辞保持短句——AI 生成文档的目录要装进提示词，有体积上限。
  'action:notice': '把文字在画面上弹一次提示（与星星、伤害那类弹窗同样式），同时留一条对局日志。不改变任何数值与事件顺序；要长期留档用「记录消息」。',
};
const folders: Record<string, string> = {
  entry: '流程/入口与返回', return: '流程/入口与返回', if: '流程/条件分支', repeat: '流程/循环', while: '流程/循环', forEach: '流程/循环',
  literal: '数值与逻辑/常量', binary: '数值与逻辑/数值', not: '数值与逻辑/逻辑',
  exists: '数值与逻辑/可选值', unwrap: '数值与逻辑/可选值', coalesce: '数值与逻辑/可选值',
  context: '对象/上下文与查找', lookup: '对象/上下文与查找', cast: '对象/类型判断', properties: '对象/属性', property: '对象/属性',
  capture: '变量与结构/变量', variable: '变量与结构/变量', setVariable: '变量与结构/变量',
  record: '变量与结构/结构', field: '变量与结构/结构', updateField: '变量与结构/结构',
  list: '列表/创建', collection: '列表/条件子图', random: '随机与选择/随机', rollDie: '随机与选择/骰子', choose: '随机与选择/玩家选择',
  call: '子图/调用', reroute: '画布整理/连线', comment: '画布整理/注释',
};
export function enrichNodeDefinition(spec: NodeDefinition): void {
  spec.description = descriptions[spec.type] ?? spec.description;
  spec.category = folders[spec.type] ?? spec.category;
  if (spec.type.startsWith('action:')) {
    const op = spec.type.slice(7);
    // FB-024：常驻专用节点独立大类，不与执行节点混排。
    spec.category = op === 'passiveModifier' ? '常驻效果/属性修正' : op === 'restrictDiceFaces' ? '常驻效果/骰子点数限定' : /Reserve/.test(op) ? '储备/修改与消耗' : ['deckToHand', 'deckToDiscard', 'addToDeck', 'shuffleDeck'].includes(op) ? '卡片/卡组操作' : ['draw','discard','giveCard','transferCard','discardCard','setMarker'].includes(op) ? '卡片/手牌操作' : ['move','panel'].includes(op) ? '游戏操作/移动与格子' : op === 'log' || op === 'notice' ? '调试/执行记录' : '游戏操作/单位与战斗';
  }
}
