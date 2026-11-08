import { enrichNodeDefinition } from './nodeHelp';
import { convenienceNodes, variableKits, propertyKits, predicateKits } from './convenience';
import { HOOK_LABELS, PANEL_LABELS, STAT_LABELS, EVENT_FIELD_LABELS } from '../labels';
import { contexts, effectEventParameters, effectContextLabel } from '../effectContext';
import type { EffectGraph, EffectGraphDocument, GraphNode, GraphPort, NodeDefinition, ObjectKind, TypeDescriptor } from './types';
import { t, objectLabels, valueType, requiredType } from './types';
import { displayValue } from '../effectValues';
import type { Value } from '../types';

export const port = (id: string, label: string, type: TypeDescriptor, value?: GraphPort['default']): GraphPort => ({ id, label, type, ...(value !== undefined ? { default: value } : {}) });
const execIn = port('in', '执行', t.exec), next = port('next', '然后', t.exec), result = (type = t.any) => port('value', '结果', type);
const unit = t.object('unit'), player = t.object('player');
export interface ObjectProperty { id: string; label: string; type: TypeDescriptor }
const props = (items: [string, string, TypeDescriptor][]): ObjectProperty[] => items.map(([id, label, type]) => ({ id, label, type }));
const identity: [string, string, TypeDescriptor][] = [['id', 'ID', t.text], ['name', '名称', t.text]];
const unitProperties: [string, string, TypeDescriptor][] = [
  ...identity, ['hp', '生命', t.number], ['maxHp', '生命上限', t.finite], ['handKeep', STAT_LABELS.handKeep, t.finite], ['stars', '星星', t.number],
  ...(['atk', 'def', 'evd', 'rec', 'move'] as const).map(key => [key, STAT_LABELS[key], t.number] as [string, string, TypeDescriptor]),
  ...(['atk', 'def', 'evd', 'rec'] as const).map(key => [`base_${key}`, `基础${STAT_LABELS[key]}`, t.number] as [string, string, TypeDescriptor]),
  ['character', '角色定义', t.object('character')], ['reserves', '储备实例', t.list(t.object('reserve'))],
];
// Unit, player and npc are one merged creature type: every creature reference exposes the same ports,
// fields that do not apply to the actual kind read as null, and the isPlayer / isWild / boss flags mark the difference.
const creatureProperties: [string, string, TypeDescriptor][] = [
  ...unitProperties,
  ['level', '等级', t.finite], ['wins', '胜利数', t.finite], ['norma', 'Norma', { kind: 'enum', values: ['stars', 'wins'] }], ['ko', '已倒地', t.boolean], ['recovery', '恢复值', t.number], ['position', '所在格子', t.object('panel')], ['home', '基地', t.object('panel')], ['hand', '手牌', t.list(t.object('card'))], ['seat', '席位（从 0 开始）', t.finite], ['turns', '回合数', t.finite], ['usedCard', '本回合已用卡', t.boolean], ['cardsPlayed', '本回合已用卡次数', t.finite], ['cardUses', '可用卡片次数（当前上限）', t.finite],
  ['boss', '是 Boss', t.boolean], ['defeats', '被击败次数', t.finite],
  ['isPlayer', '是玩家', t.boolean], ['isWild', '是野怪（不含 Boss）', t.boolean],
];
export const objectProperties: Record<ObjectKind, ObjectProperty[]> = {
  unit: props(creatureProperties),
  player: props(creatureProperties),
  npc: props(creatureProperties),
  character: props([...identity, ['role', '角色类型', { kind: 'enum', values: ['player', 'wild', 'boss'] }], ['hp', '基础生命上限', t.finite], ['handKeep', STAT_LABELS.handKeep, t.finite], ...(['atk', 'def', 'evd', 'rec'] as const).map(key => [key, STAT_LABELS[key], t.number] as [string, string, TypeDescriptor]), ['hyper', 'Hyper 定义', t.optional(t.object('cardDefinition'))], ['cardUses', '可用卡片次数', t.finite], ['tags', '标签', t.list(t.text)]]),
  card: props([['id', '实例 ID', t.text], ['definition', '卡片定义', t.object('cardDefinition')], ['owner', '持有者', t.optional(player)], ['location', '所在区域', { kind: 'enum', values: ['hand', 'deck', 'discard', 'trap', 'banner'] }], ['panel', '所在格子', t.optional(t.object('panel'))], ['generated', '效果生成', t.boolean], ['blank', '空白 Hyper', t.boolean], ['tags', '标签（取自定义）', t.list(t.text)]]),
  cardDefinition: props([...identity, ['cardType', '卡片类型', { kind: 'enum', values: ['boost', 'battle', 'trap', 'event', 'gift', 'banner'] }], ['cost', '费用', t.finite], ['level', '等级', t.finite], ['hyper', '是 Hyper', t.boolean], ['maxCopies', '携带上限', t.finite], ['inlineReserves', '卡内储备定义', t.list(t.object('reserveDefinition'))], ['tags', '标签', t.list(t.text)]]),
  panel: props([['id', 'ID', t.text], ['label', '名称', t.text], ['type', '当前类型', t.text], ['baseType', '基础类型', t.text], ['exits', '出口', t.list(t.object('panel'))], ['players', '所在玩家', t.list(player)], ['owners', '基地归属玩家', t.list(player)], ['multiplier', '倍率', t.finite], ['warpGroup', '传送组', t.optional(t.finite)], ['x', '横坐标', t.finite], ['y', '纵坐标', t.finite]]),
  map: props([...identity, ['panels', '全部格子', t.list(t.object('panel'))], ['wilds', '野怪定义', t.list(t.object('character'))], ['boss', 'Boss 定义', t.object('character')]]),
  reserve: props([['id', '实例 ID', t.text], ['owner', '拥有者', unit], ['definition', '储备定义', t.object('reserveDefinition')], ['layers', '层数', t.finite], ['remaining', '剩余时间', t.number], ['permanent', '永久', t.boolean]]),
  reserveDefinition: props([...identity, ['unit', '计时单位', { kind: 'enum', values: ['turn', 'chapter', 'battle'] }], ['stacking', '叠加方式', { kind: 'enum', values: ['cross', 'stack'] }]]),
  game: props([['chapter', '当前轮次', t.finite], ['currentPlayer', '当前玩家', player], ['players', '玩家列表', t.list(player)], ['npcs', '野怪与 Boss', t.list(t.object('npc'))], ['map', '当前地图', t.object('map')], ['battle', '当前战斗', t.optional(t.object('battle'))], ['fieldEvents', '场地事件', t.list(t.text)], ['movement', '剩余移动点', t.finite], ['deckCount', '剩余卡组张数', t.finite], ['discardCount', '弃牌堆张数', t.finite], ['bossActive', 'Boss 已出现', t.boolean]]),
  event: props(Object.entries(EVENT_FIELD_LABELS).map(([key, label]): [string, string, TypeDescriptor] => [key, label, ['eventHp', 'eventLevel', 'eventRollTotal', 'eventDiceCount'].includes(key) ? t.number : key === 'eventMethod' ? t.text : t.optional(t.object(key === 'eventCard' ? 'cardDefinition' : key === 'eventCardUid' ? 'card' : key === 'eventFromPanel' ? 'panel' : 'unit'))]).concat([['amount', '事件数值', t.number], ['panel', '触发格子', t.optional(t.object('panel'))]])),
  battle: props([['attacker', '攻击方', unit], ['defender', '防御方', unit], ['currentAttacker', '当前攻击者', t.optional(unit)], ['strike', '当前攻击序号', t.finite], ['attackRoll', '攻击掷骰', t.optional(t.number)], ['revealed', '防御选择已公开', t.boolean]]),
};

const nodes: NodeDefinition[] = [];
function define(type: string, label: string, category: string, mode: NodeDefinition['mode'], inputs: GraphPort[], outputs: GraphPort[], config: Record<string, unknown> = {}, passive = mode === 'pure', description = '') {
  nodes.push({ type, label, category, mode, inputs: mode === 'action' || mode === 'control' ? [execIn, ...inputs] : inputs, outputs: mode === 'action' ? [next, ...outputs] : outputs, config, passive, description: description || label });
}
define('entry', '入口', '流程', 'entry', [], [next], {}, true);
define('return', '返回 / 完成', '流程', 'control', [], [], {}, true);
define('if', '条件分支', '流程', 'control', [port('condition', '条件', t.boolean, false)], [port('then', '成立', t.exec), port('else', '不成立', t.exec), next], {}, true);
define('repeat', '重复次数', '流程', 'control', [port('count', '次数', t.finite, 1)], [port('body', '循环体', t.exec), next], {}, true);
define('while', '条件循环', '流程', 'control', [port('condition', '继续条件', t.boolean, false)], [port('condition', '检查前', t.exec), port('body', '循环体', t.exec), next], {}, true);
define('forEach', '逐项遍历', '流程', 'control', [port('list', '列表', t.list(t.any))], [port('body', '循环体', t.exec), next, port('item', '当前项', t.any), port('index', '索引', t.finite)], {}, true);
define('literal', '常量', '数据', 'pure', [], [result()], { valueType: 'finite' });
define('context', '上下文对象', '对象', 'pure', [], [result(unit)], { key: 'self' });
define('properties', '获取属性', '对象', 'pure', [port('object', '类型实例', t.any)], [], {}, true, '连接对象或结构实例后显示其全部属性。连接可选实例时自动插入取值节点，为空时执行报错；输入类型变化会断开旧输出连线。单位、玩家与野怪已统合为同一套属性端口：不适用的属性读为空值，需要按类型分支时使用「是玩家」「是野怪」「是 Boss」或「判断 / 转换对象类型」。');
define('property', '读取对象属性', '对象', 'pure', [port('object', '对象', unit)], [result(t.number)], { object: 'unit', property: 'hp' });
define('lookup', '按 ID 查找对象', '对象', 'pure', [port('id', 'ID', t.text, '')], [result(t.optional(unit))], { object: 'unit' });
define('cast', '判断 / 转换对象类型', '对象', 'pure', [port('object', '对象', unit)], [result(t.optional(player))], { object: 'player' });
define('exists', '存在', '数据', 'pure', [port('value', '可选值', t.any)], [result(t.boolean)]);
define('unwrap', '取出可选值（为空时报错）', '数据', 'pure', [port('value', '可选值', t.any)], [result()], {}, true, '将可选值转换为必需值：有值时原样输出；为空时报告错误并回滚本次效果，不会自动跳过或提供默认值。希望空值走其他逻辑时，先使用「存在」和条件分支；需要备用值时使用「缺省值」。可选输出连接必填输入时会自动插入此节点。');
define('coalesce', '缺省值', '数据', 'pure', [port('value', '可选值', t.any), port('fallback', '缺省值', t.any, 0)], [result()]);
define('binary', '计算 / 比较', '数据', 'pure', [port('left', '左值', t.number, 0), port('right', '右值', t.number, 0)], [result(t.number)], { operator: '+' });
define('not', '取反', '数据', 'pure', [port('value', '条件', t.boolean, false)], [result(t.boolean)]);
define('capture', '保存值', '变量', 'action', [port('value', '值', t.any, 0)], [result()], {}, true);
define('random', '随机整数', '操作', 'action', [port('min', '下限', t.finite, 1), port('max', '上限', t.finite, 6)], [result(t.finite)]);
define('rollDie', '投掷一枚骰子', '操作', 'action', [port('target', '掷骰单位', unit)], [result(t.finite)]);
define('choose', '玩家选择', '操作', 'action', [port('options', '选项', t.list(t.any))], [result()], { label: '请选择' });
define('variable', '读取变量', '变量', 'pure', [], [result()], { variableId: '' }, true, '读取所选变量的当前值。在右侧选择变量；尚无变量时，先在左侧「变量」面板新建。');
define('setVariable', '写入变量', '变量', 'action', [port('value', '值', t.any, 0)], [], { variableId: '' }, true, '沿执行线将输入值写入所选变量。先在左侧「变量」面板创建变量，再在右侧选择；输入类型跟随变量类型。');
define('record', '构造结构', '结构', 'pure', [], [result()], { recordId: '' });
define('field', '读取结构字段', '结构', 'pure', [port('record', '结构', t.any)], [result()], { recordId: '', field: '' });
define('updateField', '更新结构字段', '结构', 'pure', [port('record', '结构', t.any), port('value', '新值', t.any)], [result()], { recordId: '', field: '' });
define('list', '创建列表', '列表', 'pure', [port('item0', '第 1 项', t.any, 0)], [result(t.list(t.any))], { count: 1 });
define('collection', '列表查询', '列表', 'pure', [port('list', '列表', t.list(t.any))], [result()], { operation: 'length', functionId: '' });
define('call', '调用子图', '子图', 'pure', [], [], { graphId: '' });
define('reroute', '转接点', '整理', 'pure', [port('value', '输入', t.any)], [result()]);
define('comment', '注释 / 分组', '整理', 'pure', [], [], { text: '' });

const target = port('target', '目标单位', unit), amount = port('amount', '数值', t.number, 1), count = port('count', '数量', t.finite, 1);
const actions: [string, string, GraphPort[], Record<string, unknown>?][] = [
  ['damage', '造成伤害', [target, amount]], ['heal', '治疗', [target, amount]], ['change', '调整属性', [target, amount], { stat: 'stars' }],
  ['draw', '抽牌 / 取牌', [port('target', '目标玩家', player), count], { mode: 'draw' }],
  ['discard', '弃掉若干手牌', [port('target', '目标玩家', player), count]],
  ['giveCard', '生成卡片', [port('target', '目标玩家', player), port('definition', '卡片定义', t.object('cardDefinition'))]],
  ['transferCard', '转交指定手牌', [port('card', '手牌实例', t.object('card')), port('target', '接收玩家', player)]],
  ['discardCard', '弃置指定手牌', [port('card', '手牌实例', t.object('card'))]],
  // FB-018：公共牌堆（卡组）的查询与整理。
  ['deckToHand', '将卡组卡片加入手牌', [port('target', '目标玩家', player), port('cards', '卡组卡片列表', t.list(t.object('card')))]],
  ['deckToDiscard', '将卡组卡片弃置', [port('target', '目标玩家', player), port('cards', '卡组卡片列表', t.list(t.object('card')))]],
  ['addToDeck', '加入卡组', [port('cards', '卡片列表', t.optional(t.list(t.object('card'))), null), port('definition', '卡片定义', t.optional(t.object('cardDefinition')), null)], { position: 'top' }],
  ['shuffleDeck', '洗切卡组', []],
  // FB-020：在手触发记录的手牌标记（写入卡片实例 __marker，手牌区显示）。
  ['setMarker', '设置手牌标记', [port('value', '标记文本', t.text, '')]],
  ['move', '移动玩家', [port('target', '玩家', player), port('panel', '目的格子', t.object('panel'))]],
  ['battle', '发起战斗', [target]], ['knockOut', '直接倒地', [target]], ['revive', '复活', [port('target', '玩家', player), port('hp', '生命', t.number, 1)]],
  ['panel', '修改格子', [port('panel', '格子', t.object('panel'))], { panelType: 'neutral' }],
  ['grantReserve', '授予储备', [target, port('definition', '储备定义', t.object('reserveDefinition')), port('duration', '时长', t.number, 1), port('layers', '层数', t.finite, 1)]],
  ['endReserve', '结束同类储备', [target, port('definition', '储备定义', t.object('reserveDefinition'))]],
  ['consumeReserve', '消耗同类储备', [target, port('definition', '储备定义', t.object('reserveDefinition')), port('amount', '数量', t.finite, 1)], { mode: 'layers' }],
  ['endReserveInstance', '结束指定储备', [port('reserve', '储备实例', t.object('reserve'))]],
  ['consumeReserveInstance', '消耗指定储备', [port('reserve', '储备实例', t.object('reserve')), port('amount', '数量', t.finite, 1)], { mode: 'layers' }],
  ['passiveModifier', '常驻属性修正', [target, port('amount', '修正', t.finite, 1)], { stat: 'atk' }],
  ['log', '记录消息', [port('text', '文字', t.text, '')]],
  // FB-032：纯演出节点，文字弹一次窗，不进任何规则结算。
  ['notice', '弹窗提示', [port('text', '文字', t.text, '')]],
];
for (const [op, label, inputs, config] of actions) define(`action:${op}`, label, '游戏操作', 'action', inputs, [], config, op === 'passiveModifier', `${label}。按游戏规则结算，事件顺序与同名规则操作一致。`);
// FB-021（复验改进）：点数限定独立成节点——不吃「修正数值」输入，节点里只见场合与点数勾选框。
define('action:restrictDiceFaces', '限制骰子点数', '随机与选择/骰子', 'action', [port('target', '目标单位', unit)], [], { faces: [], purposes: [] }, true, '常驻生效：限定该单位每次投掷只能投出勾选的点数（至少勾选一个）。可限定只对勾选的投掷场合计入，全不选＝所有场合通用；同时存在多个点数限定时，以最后结算到的一个为准。');
nodes.push(...convenienceNodes);
nodes.forEach(enrichNodeDefinition);
export const nodeDefinitions = nodes;

// Old expressions stay explicit, editable nodes. Their evaluation order is preserved by the migration compiler.
const legacyInputs: Record<string, string[]> = { read: ['target'], reserveLayers: ['target'], random: ['min', 'max'], rollDie: ['target'], binary: ['left', 'right'], not: ['value'], length: ['list'], at: ['list', 'index'], set: ['value'], remember: ['value'], if: ['condition'], repeat: ['count'], while: ['condition'], forEach: ['list'], choose: ['options'], grantReserve: ['target', 'duration', 'layers'], consumeReserve: ['target', 'amount'], endReserve: ['target'], revive: ['target', 'hp'], knockOut: ['target'], battle: ['target'], transferCard: ['target', 'card'], change: ['target', 'amount'], heal: ['target', 'amount'], damage: ['target', 'amount'], draw: ['target', 'count'], giveCard: ['target'], discard: ['target', 'count'], move: ['target', 'panel'], panel: ['panel'], passiveModifier: ['target', 'amount'] };
export const legacyExpressions = new Set(['literal', 'variable', 'memory', 'context', 'read', 'reserveLayers', 'random', 'rollDie', 'binary', 'not', 'list', 'length', 'at']);
export function nodeDefinition(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument): NodeDefinition {
  if (node.type.startsWith('legacy:')) {
    const op = node.type.slice(7), pure = legacyExpressions.has(op);
    if (!pure && !['scope', 'set', 'remember', 'if', 'repeat', 'while', 'forEach', 'choose', 'log', ...actions.map(a => a[0])].includes(op)) throw new Error(`未知旧版操作：${op}`);
    const name = op === 'literal' ? `常量 · ${displayValue(node.config.value as Value)}` : op === 'context' ? contexts[node.config.key as keyof typeof contexts] ?? String(node.config.key) : op === 'read' ? `读取 · ${STAT_LABELS[String(node.config.stat)]}` : nodes.find(n => n.type === op || n.type === `action:${op}`)?.label ?? ({ memory: '存储变量', set: '设置变量', remember: '写入存储', reserveLayers: '储备总层数', length: '列表长度', at: '列表项', scope: '回合范围' } as Record<string, string>)[op] ?? op;
    const inputLabels: Record<string, string> = { target: '目标', amount: '数值', value: '值', condition: '条件', count: '次数 / 数量', list: '列表', index: '索引', min: '下限', max: '上限', left: '左值', right: '右值', options: '选项', duration: '时长', layers: '层数', hp: '生命', card: '手牌', panel: '格子' };
    const inputs = (op === 'list' ? Array.from({ length: Number(node.config.count ?? 0) }, (_, i) => `item${i}`) : legacyInputs[op] ?? []).map(key => port(key, inputLabels[key] ?? key, t.any));
    return { type: node.type, label: `${name}`, category: '旧作兼容', description: '迁移节点保留旧版的输入求值顺序。可逐步替换为类型化对象节点。', mode: pure ? 'pure' : 'action', passive: pure ? !['random', 'rollDie'].includes(op) : ['set', 'if', 'repeat', 'while', 'forEach', 'passiveModifier'].includes(op), inputs: pure ? inputs : [execIn, ...inputs], outputs: pure ? [result()] : [next, ...(['if'].includes(op) ? ['then', 'else'] : ['repeat', 'while', 'forEach', 'scope'].includes(op) ? ['body'] : []).map(key => port(key, key, t.exec))] };
  }
  const original = nodes.find(n => n.type === node.type);
  if (!original) throw new Error(`未知节点：${node.type}`);
  const definition = structuredClone(original);
  const choices: Record<string, [string, readonly string[]]> = {
    binary: ['operator', ['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'contains']],
    literal: ['valueType', ['finite', 'number', 'boolean', 'text']],
    context: ['key', ['self', 'game', 'event', 'reserve', 'battle']],
    collection: ['operation', ['length', 'at', 'contains', 'unique', 'filter', 'map', 'find', 'count', 'sum', 'sort']],
    'action:draw': ['mode', ['draw', 'take']], 'action:consumeReserve': ['mode', ['layers', 'duration']],
    'action:consumeReserveInstance': ['mode', ['layers', 'duration']], 'action:panel': ['panelType', Object.keys(PANEL_LABELS)],
  };
  const choice = choices[node.type];
  if (choice && node.config[choice[0]] !== undefined && !choice[1].includes(String(node.config[choice[0]]))) throw new Error('节点选项无效');
  if (node.type === 'context' && node.config.key === 'event' && graph.kind !== 'event') throw new Error('本次事件仅在事件图中可用');
  if (node.type === 'action:change' && node.config.stat === 'wins') definition.inputs = definition.inputs.map(p => p.id === 'target' ? { ...p, type: player } : p);

  if (node.type === 'properties') { const type = propertyInputType(node, graph, document); definition.outputs = propertyPorts(type, document); definition.label = `获取属性${type.kind === 'object' ? ` · ${objectLabels[type.object]}` : type.kind === 'record' ? ` · ${document.records.find(r => r.id === type.id)?.name ?? '结构'}` : ''}`; }
  if (node.type === 'entry') definition.outputs = [next, ...graph.inputs, ...(['event', 'passive'].includes(graph.kind) ? [port('self', '效果拥有者', unit), port('game', '对局', t.object('game'))] : []), ...(graph.kind === 'event' && graph.hook ? [port('event', '本次事件', t.object('event')), ...effectEventParameters(graph.hook).map(([key]) => port(key, effectContextLabel(key, graph.hook), objectProperties.event.find(p => p.id === key)?.type ?? t.any))] : [])];
  if (node.type === 'return') definition.inputs = [execIn, ...graph.outputs];
  if (node.type === 'literal') definition.outputs = [result(({ number: t.number, finite: t.finite, boolean: t.boolean, text: t.text } as Record<string, TypeDescriptor>)[String(node.config.valueType)] ?? t.any)];
  if (node.type === 'context') {
    const key = String(node.config.key ?? 'self');
    definition.label = ({ self: '效果拥有者', game: '对局', event: '本次事件', reserve: '当前储备实例', battle: '当前战斗', cardInstance: '这张卡片实例 ID' } as Record<string, string>)[key] ?? contexts[key as keyof typeof contexts] ?? key;
    definition.outputs = [result(key === 'game' || key === 'event' ? t.object(key) : key === 'reserve' || key === 'battle' ? t.optional(t.object(key)) : key === 'cardInstance' ? t.text : unit)];
  }
  if (['property', 'lookup', 'cast'].includes(node.type)) {
    const kind = String(node.config.object ?? 'unit') as ObjectKind;
    if (!objectProperties[kind]) throw new Error('未知对象类型');
    if (node.type === 'property') {
      const property = objectProperties[kind].find(p => p.id === node.config.property);
      if (!property) throw new Error('请选择有效属性');
      definition.inputs = [port('object', objectLabels[kind], t.object(kind))]; definition.outputs = [result(property.type)]; definition.label = `${objectLabels[kind]} · ${property.label}`;
    } else definition.outputs = [result(t.optional(t.object(kind)))];
  }
  if (node.type === 'binary') {
    const operator = String(node.config.operator ?? '+');
    const inputType = ['==', '!=', 'contains'].includes(operator) ? t.any : ['and', 'or'].includes(operator) ? t.boolean : t.number;
    definition.inputs = [port('left', '左值', inputType, 0), port('right', '右值', inputType, 0)];
    definition.outputs = [result(['==', '!=', '>', '<', '>=', '<=', 'and', 'or', 'contains'].includes(operator) ? t.boolean : t.number)];
    definition.label = operator === 'contains' ? '包含？（列表含值 / 文本含子串）' : `计算 ${operator}`;
  }
  if (node.type === 'variable' || node.type === 'setVariable') {
    const variable = document.variables.find(v => v.id === node.config.variableId);
    if (!variable) throw new Error(node.config.variableId ? '所选变量已不存在，请重新选择变量' : '请选择变量');
    definition.label = `${node.type === 'variable' ? '读取' : '写入'} · ${variable.name}`;
    definition.passive = node.type === 'variable' || variable.scope === 'local';
    if (node.type === 'variable') definition.outputs = [result(variable.type)];
    else definition.inputs = [execIn, port('value', '值', variable.type, variable.default)];
  }
  if (['record', 'field', 'updateField'].includes(node.type)) {
    const record = document.records.find(r => r.id === node.config.recordId);
    if (!record) throw new Error('请选择结构');
    const type: TypeDescriptor = { kind: 'record', id: record.id };
    const field = record.fields.find(f => f.id === node.config.field);
    if (node.type === 'record') { definition.inputs = record.fields; definition.outputs = [result(type)]; }
    else {
      if (!field) throw new Error('请选择结构字段');
      definition.inputs = [port('record', record.name, type), ...(node.type === 'updateField' ? [port('value', field.label, field.type, field.default)] : [])];
      definition.outputs = [result(node.type === 'field' ? field.type : type)];
    }
  }
  if (node.type === 'list') definition.inputs = Array.from({ length: Math.max(0, Math.min(256, Number(node.config.count ?? 1))) }, (_, i) => port(`item${i}`, `第 ${i + 1} 项`, t.any, 0));
  if (node.type === 'collection') {
    const operation = String(node.config.operation ?? 'length');
    if (['at', 'contains'].includes(operation)) definition.inputs.push(port(operation === 'at' ? 'index' : 'value', operation === 'at' ? '索引' : '查找值', operation === 'at' ? t.finite : t.any, 0));
    const fn = document.graphs.find(g => g.id === node.config.functionId);
    definition.outputs = [result(operation === 'sum' ? t.number : operation === 'length' || operation === 'count' ? t.finite : operation === 'contains' ? t.boolean : operation === 'at' || operation === 'find' ? t.optional(t.any) : operation === 'map' ? t.list(fn?.outputs[0]?.type ?? t.any) : t.list(t.any))];
  }
  if (node.type === 'call') {
    const fn = document.graphs.find(g => g.id === node.config.graphId);
    if (!fn || !['function', 'procedure'].includes(fn.kind)) throw new Error('请选择子图');
    definition.mode = fn.kind === 'function' ? 'pure' : 'action'; definition.passive = fn.kind === 'function';
    definition.inputs = [...(fn.kind === 'procedure' ? [execIn] : []), ...fn.inputs];
    definition.outputs = [...(fn.kind === 'procedure' ? [next] : []), ...fn.outputs]; definition.label = `调用 · ${fn.name}`;
  }
  if (node.type.startsWith('kit:')) {
    const config = { ...definition.config, ...node.config };
    for (const [key, options] of Object.entries(definition.configOptions ?? {})) if (!options.some(([id]) => id === config[key])) throw new Error('节点选项无效');
    for (const [key, value] of Object.entries(definition.config ?? {})) if (typeof value === 'boolean' && typeof config[key] !== 'boolean') throw new Error('开关配置必须为布尔值');
    if (node.type === 'kit:compareUnits' && !objectProperties.unit.some(p => p.id === config.property && ['number','finite'].includes(p.type.kind))) throw new Error('请选择单位的数值属性');
    if (variableKits.has(node.type)) {
      const variable = document.variables.find(v => v.id === config.variableId);
      if (!variable) throw new Error('请选择变量');
      if (node.type === 'kit:firstTime' ? variable.type.kind !== 'boolean' : !['number', 'finite'].includes(variable.type.kind)) throw new Error('变量类型不适用于此节点');
      definition.passive = variable.scope === 'local';
    }
    if (propertyKits.has(node.type)) {
      const kind = String(config.object) as ObjectKind;
      const property = objectProperties[kind]?.find(p => p.id === config.property);
      if (!property) throw new Error('请选择有效属性');
      if ((node.type === 'kit:sortProperty' || node.type === 'kit:filterProperty' && !['==', '!=', 'contains', 'notContains'].includes(String(config.operator))) && !['number','finite','text','enum'].includes(property.type.kind)) throw new Error('排序和大小比较需要数值或文本属性');
      if (node.type === 'kit:filterProperty' && ['contains', 'notContains'].includes(String(config.operator)) && !['list','text'].includes(property.type.kind)) throw new Error('「包含」筛选需要列表或文本属性');
      if (['kit:aggregateProperty', 'kit:extremeProperty'].includes(node.type) && !['number','finite'].includes(property.type.kind)) throw new Error('请选择数值属性');
      if (node.type === 'kit:filterProperty' && ['contains','notContains'].includes(String(config.operator))) definition.inputs = definition.inputs.map(p => p.id === 'compare' ? { ...p, type: t.text, default: '' } : p);
      else
      definition.inputs = definition.inputs.map(p => p.id === 'list' ? { ...p, type: t.list(t.object(kind)) } : p.id === 'compare' ? { ...p, type: property.type, default: property.type.kind === 'boolean' ? false : property.type.kind === 'text' ? '' : property.type.kind === 'enum' ? property.type.values[0] : property.type.kind === 'optional' ? null : property.type.kind === 'list' ? [] : property.type.kind === 'object' ? undefined : 0 } : p);
    }
    if (predicateKits.has(node.type)) {
      const fn = document.graphs.find(g => g.id === config.functionId);
      if (!fn || fn.kind !== 'function' || fn.inputs.length !== 1 || fn.outputs.length !== 1 || fn.outputs[0].type.kind !== 'boolean') throw new Error('请选择一个输入、一个布尔输出的计算子图');
      definition.inputs = definition.inputs.map(p => p.id === 'list' ? { ...p, type: t.list(fn.inputs[0].type) } : p);
    }
    if (['kit:whenPresent', 'kit:chooseOrOnly'].includes(node.type)) definition.outputRegions = { value: ['then'] };
    if (['kit:rangeSwitch', 'kit:enumSwitch'].includes(node.type)) {
      const values = config[node.type === 'kit:rangeSwitch' ? 'ranges' : 'cases'];
      if (!Array.isArray(values) || values.length > 16 || values.some(v => node.type === 'kit:rangeSwitch' ? !v || !Number.isFinite(v.min) || !Number.isFinite(v.max) || v.min > v.max : typeof v !== 'string') || node.type === 'kit:enumSwitch' && new Set(values).size !== values.length) throw new Error('最多 16 个有效且不重复的分支');
      definition.outputs = [...values.map((v, i) => port(`case${i}`, node.type === 'kit:rangeSwitch' ? String(v.label || `${v.min}–${v.max}`) : v, t.exec)), port('otherwise', '其他', t.exec), next];
    }
  }
  return definition;
}
export function graphTitle(graph: EffectGraph) { return graph.name || (graph.hook ? HOOK_LABELS[graph.hook] : graph.kind === 'passive' ? '常驻生效' : '子图'); }

export function outputType(node: GraphNode, output: string, graph: EffectGraph, document: EffectGraphDocument, visited = new Set<string>()): TypeDescriptor {
  if (visited.has(node.id)) return t.any;
  visited.add(node.id);
  const inputType = (key: string): TypeDescriptor => {
    const edge = graph.edges.find(e => e.target === node.id && e.targetPort === key && e.kind === 'data');
    const source = edge && graph.nodes.find(n => n.id === edge.source);
    if (source && edge) return outputType(source, edge.sourcePort, graph, document, visited);
    const value = Object.hasOwn(node.values, key) ? node.values[key] : nodeDefinition(node, graph, document).inputs.find(p => p.id === key)?.default;
    return value !== undefined ? valueType(value) : t.any;
  };
  if (node.type === 'kit:whenPresent' && output === 'value') return requiredType(inputType('value'));
  if (['kit:randomItem','kit:weightedChoice','kit:chooseOrOnly'].includes(node.type) && output === 'value') { const list = inputType('list'); const item = list.kind === 'list' ? list.item : t.any; return node.type === 'kit:chooseOrOnly' ? item : t.optional(item); }
  if (['kit:filterProperty','kit:sortProperty','kit:extremeProperty','kit:exclude','kit:slice','kit:partition','kit:uniqueProperty'].includes(node.type) && ['value','items','matching','remaining'].includes(output)) return inputType('list');
  if (node.type === 'properties') { const type = propertyInputType(node, graph, document, visited); return propertyPorts(type, document).find(p => p.id === output)?.type ?? t.any; }
  if (['capture', 'reroute'].includes(node.type)) return inputType('value');
  if (node.type === 'unwrap' || node.type === 'coalesce') { const type = inputType('value'); return type.kind === 'optional' ? type.item : type; }
  if (node.type === 'list') return t.list(inputType('item0'));
  if (node.type === 'forEach' && output === 'item' || node.type === 'choose' && output === 'value') { const type = inputType(node.type === 'choose' ? 'options' : 'list'); return type.kind === 'list' ? type.item : t.any; }
  if (node.type === 'collection') {
    const type = inputType('list'), item = type.kind === 'list' ? type.item : t.any;
    if (['at', 'find'].includes(String(node.config.operation))) return t.optional(item);
    if (['filter', 'sort', 'unique'].includes(String(node.config.operation))) return t.list(item);
  }
  return nodeDefinition(node, graph, document).outputs.find(p => p.id === output)?.type ?? t.any;
}

/** Infer from the connection, never from a cached author-selected type. */
export function propertyInputType(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument, visited = new Set<string>()): TypeDescriptor {
  const edge = graph.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === 'object');
  const source = edge && graph.nodes.find(n => n.id === edge.source);
  try { return requiredType(source && edge ? outputType(source, edge.sourcePort, graph, document, new Set([...visited, node.id])) : Object.hasOwn(node.values, 'object') ? valueType(node.values.object) : t.any); } catch { return t.any; }
}
export function propertyPorts(type: TypeDescriptor, document: EffectGraphDocument): GraphPort[] {
  return type.kind === 'object' ? objectProperties[type.object] ?? [] : type.kind === 'record' ? document.records.find(r => r.id === type.id)?.fields ?? [] : [];
}
