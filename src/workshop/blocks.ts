import * as Blockly from 'blockly';
import 'blockly/blocks';
import * as zh from 'blockly/msg/zh-hans';
import { PANEL_LABELS, PASSIVE_TARGET_LABELS, RESPONSE_EVENT_LABELS, STAT_LABELS, TURN_SCOPE_LABELS } from '../shared/labels';
import type { CardType, Definition, Expr, Hook, PanelType, PassiveTarget, Script, Statement, Stat, TurnScope } from '../shared/types';
import { cardActivationLabel, effectRoots } from '../shared/effectRoots';
import { isInfinite } from '../shared/effectValues';
import { EffectLocationError } from '../shared/effectErrors';
import { addListTypeHints, addTypeHints } from './blockTypeHints';

Blockly.setLocale(zh as unknown as Record<string, string>);
Blockly.Extensions.register('forge_type_hints', addTypeHints);
addListTypeHints();
const dropdown = (name: string, options: Record<string, string>) => ({ type: 'field_dropdown', name, options: Object.entries(options).map(([value, label]) => [label, value]) });
const input = (name: string) => ({ type: 'input_value', name });
const field = (name: string, text: string) => ({ type: 'field_input', name, text });
const line = (name: string) => ({ type: 'input_statement', name });
const numberField = (name: string, value: number, min: number, max: number) => ({ type: 'field_number', name, value, min, max, precision: 1 });
const passiveStats = ['atk', 'def', 'eva', 'rec', 'move'] as const;
const expr = { output: null, colour: '#648b7b' }; const stmt = { previousStatement: null, nextStatement: null, colour: '#b98a50' };
const contexts = { self: '效果拥有者', target: '目标', eventPlayer: '触发事件的单位', amount: '事件数值', chapter: '当前章节', players: '所有玩家列表', opponents: '其他玩家列表', panel: '触发格子 ID', panels: '所有格子 ID 列表', hand: '自己的手牌 ID 列表', battleOpponent: '战斗对手' };
Blockly.defineBlocksWithJsonArray([
  { type: 'f_event', message0: '在 %1 回合内，当 %2 时 %3 %4', args0: [dropdown('SCOPE', TURN_SCOPE_LABELS), dropdown('EVENT', RESPONSE_EVENT_LABELS), { type: 'input_dummy' }, line('BODY')], colour: '#d28d42', tooltip: '回合范围以事件发生时的当前回合玩家为准。地图没有自己的回合。' },
  { type: 'f_card_activation', message0: '%1 %2', args0: [{ type: 'field_label_serializable', name: 'LABEL', text: cardActivationLabel() }, line('BODY')], colour: '#d28d42' },
  { type: 'f_passive', message0: '常驻生效 对象 %1 · 特定玩家席位 %2', args0: [dropdown('TARGET', PASSIVE_TARGET_LABELS), numberField('SEAT', 1, 1, 8)],
    message1: '攻击 %1 防御 %2 闪避 %3 恢复 %4 移动 %5', args1: passiveStats.map(stat => numberField(stat, 0, -1000000, 1000000)), colour: '#658ca9' },
  { type: 'f_number', message0: '%1', args0: [{ type: 'field_number', name: 'VALUE', value: 1, min: -1000000, max: 1000000, precision: 1 }], ...expr },
  { type: 'f_infinity', message0: '%1', args0: [dropdown('SIGN', { positive: '无穷大（∞）', negative: '负无穷（−∞）' })], ...expr },
  { type: 'f_text', message0: '文本 %1', args0: [field('VALUE', 'p0')], ...expr },
  { type: 'f_bool', message0: '%1', args0: [dropdown('VALUE', { true: '真', false: '假' })], ...expr },
  { type: 'f_context', message0: '%1', args0: [dropdown('KEY', contexts)], ...expr, colour: '#658ca9' },
  { type: 'f_current_reserve_layers', message0: '当前储备效果实例的层数', ...expr, colour: '#658ca9' },
  { type: 'f_variable', message0: '变量 %1', args0: [field('NAME', '目标')], ...expr, colour: '#a37ca5' },
  { type: 'f_memory', message0: '存储变量 %1（默认 0）', args0: [field('NAME', '计数')], ...expr, colour: '#a37ca5' },
  { type: 'f_read', message0: '%1 的 %2', args0: [input('TARGET'), dropdown('STAT', STAT_LABELS)], ...expr, colour: '#658ca9' },
  { type: 'f_binary', message0: '%1 %2 %3', args0: [input('LEFT'), dropdown('OP', { '+': '+', '-': '−', '*': '×', '/': '÷（取整）', '%': '余数', '==': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥', and: '并且', or: '或者' }), input('RIGHT')], inputsInline: true, ...expr },
  { type: 'f_not', message0: '不满足 %1', args0: [input('VALUE')], ...expr },
  { type: 'f_random', message0: '随机整数 %1 至 %2', args0: [input('MIN'), input('MAX')], inputsInline: true, ...expr },
  { type: 'f_roll_die', message0: '让 %1 投掷骰子并取点数（1–6）', args0: [input('TARGET')], ...expr },
  { type: 'f_reserve_layers', message0: '%1 持有的储备效果 %2 的总层数', args0: [input('TARGET'), field('RESERVE', '')], ...expr },
  { type: 'f_length', message0: '%1 的长度', args0: [input('LIST')], ...expr },
  { type: 'f_at', message0: '%1 第 %2 项（从 0 开始）', args0: [input('LIST'), input('INDEX')], ...expr },
  { type: 'f_set', message0: '将变量 %1 设为 %2', args0: [field('NAME', '目标'), input('VALUE')], ...stmt, colour: '#a37ca5' },
  { type: 'f_remember', message0: '保存存储变量 %1 为 %2', args0: [field('NAME', '计数'), input('VALUE')], ...stmt, colour: '#a37ca5' },
  { type: 'f_revive', message0: '复活 %1 恢复至 %2 点生命', args0: [input('TARGET'), input('HP')], ...stmt },
  { type: 'f_knock_out', message0: '让 %1 直接倒下', args0: [input('TARGET')], ...stmt },
  { type: 'f_grant_reserve', message0: '给 %1 储备效果 ID %2，持续 %3，增加 %4 层', args0: [input('TARGET'), field('RESERVE', ''), input('DURATION'), input('LAYERS')], ...stmt },
  { type: 'f_end_reserve', message0: '结束 %1 身上的储备效果 ID %2', args0: [input('TARGET'), field('RESERVE', '')], ...stmt },
  { type: 'f_consume_reserve', message0: '消耗 %1 的储备效果 ID %2 的 %3 %4', args0: [input('TARGET'), field('RESERVE', ''), input('AMOUNT'), dropdown('MODE', { layers: '层', duration: '个计时单位' })], ...stmt },
  { type: 'f_battle', message0: '与 %1 发起战斗', args0: [input('TARGET')], ...stmt },
  { type: 'f_transfer', message0: '将自己的手牌 %1 转交给 %2', args0: [input('CARD'), input('TARGET')], ...stmt },
  { type: 'f_change', message0: '直接让 %1 的 %2 加上 %3', args0: [input('TARGET'), dropdown('STAT', { hp: 'HP', stars: '星星', wins: '胜利数', maxHp: '生命上限' }), input('AMOUNT')], tooltip: '负数为减少。直接修改 HP 可超过生命上限，且不触发伤害事件。', ...stmt },
  { type: 'f_heal', message0: '为 %1 恢复 %2 HP', args0: [input('TARGET'), input('AMOUNT')], tooltip: '最多恢复至生命上限。已有的超额 HP 不会因此减少。', ...stmt },
  { type: 'f_damage', message0: '对 %1 造成 %2 点伤害', args0: [input('TARGET'), input('AMOUNT')], tooltip: '实际扣除 HP 时触发「受到伤害时」。', ...stmt },
  { type: 'f_draw', message0: '让 %1 %2 %3 张卡片', args0: [input('TARGET'), dropdown('MODE', { draw: '从牌堆顶抽取', take: '从牌堆取得（不触发抽牌）' }), input('COUNT')], ...stmt },
  { type: 'f_give', message0: '让 %1 获得新卡片 ID %2', args0: [input('TARGET'), field('CARD', 'seed-pocket')], ...stmt },
  { type: 'f_discard', message0: '让 %1 弃掉手牌前 %2 张', args0: [input('TARGET'), input('COUNT')], ...stmt },
  { type: 'f_move', message0: '将 %1 移至格子 %2', args0: [input('TARGET'), input('PANEL')], ...stmt },
  { type: 'f_panel', message0: '将格子 %1 改为 %2', args0: [input('PANEL'), dropdown('TYPE', PANEL_LABELS)], ...stmt },
  { type: 'f_if', message0: '如果 %1 %2 则 %3 否则 %4', args0: [input('CONDITION'), { type: 'input_dummy' }, line('THEN'), line('ELSE')], ...stmt, colour: '#648b7b' },
  { type: 'f_repeat', message0: '重复 %1 次 %2 %3', args0: [input('COUNT'), { type: 'input_dummy' }, line('BODY')], ...stmt, colour: '#648b7b' },
  { type: 'f_while', message0: '当 %1 时重复 %2 %3', args0: [input('CONDITION'), { type: 'input_dummy' }, line('BODY')], ...stmt, colour: '#648b7b' },
  { type: 'f_for', message0: '遍历 %1 每项存为 %2 %3 %4', args0: [input('LIST'), field('NAME', '伙伴'), { type: 'input_dummy' }, line('BODY')], ...stmt, colour: '#648b7b' },
  { type: 'f_choose', message0: '从 %1 中选择，存为 %2 提示 %3', args0: [input('OPTIONS'), field('NAME', '目标'), field('LABEL', '请选择一名目标')], ...stmt, colour: '#658ca9' },
  { type: 'f_log', message0: '显示消息 %1', args0: [field('TEXT', '灵感正在发生！')], ...stmt },
].map(block => ({ ...block, extensions: ['forge_type_hints'] })));
const shadow = (type: string, fields?: Record<string, unknown>) => ({ shadow: { type, fields } });
const me = shadow('f_context', { KEY: 'self' }); const num = shadow('f_number', { VALUE: 1 });
const tool = (type: string, inputs?: Record<string, unknown>) => ({ kind: 'block', type, inputs });
const operationCategories = [
  { kind: 'category', name: '储备效果', colour: '#b98a50', contents: [
    tool('f_grant_reserve', { TARGET: me, DURATION: num, LAYERS: num }),
    tool('f_end_reserve', { TARGET: me }),
    tool('f_consume_reserve', { TARGET: me, AMOUNT: num }),
    tool('f_reserve_layers', { TARGET: me }),
  ] },
  { kind: 'category', name: '游戏操作', colour: '#b98a50', contents: [tool('f_change', { TARGET: me, AMOUNT: num }), tool('f_heal', { TARGET: me, AMOUNT: num }), tool('f_damage', { TARGET: shadow('f_context', { KEY: 'target' }), AMOUNT: num }), tool('f_draw', { TARGET: me, COUNT: num }), tool('f_give', { TARGET: me }), tool('f_discard', { TARGET: me, COUNT: num }), tool('f_knock_out', { TARGET: me }), tool('f_revive', { TARGET: me, HP: num }), tool('f_battle', { TARGET: shadow('f_context', { KEY: 'target' }) }), tool('f_transfer', { CARD: shadow('f_variable', { NAME: '卡片' }), TARGET: shadow('f_context', { KEY: 'target' }) }), tool('f_move', { TARGET: me, PANEL: shadow('f_text') }), tool('f_panel', { PANEL: shadow('f_text') }), tool('f_log')] },
  { kind: 'category', name: '单位与选择', colour: '#658ca9', contents: [tool('f_context'), tool('f_read', { TARGET: me }), tool('f_choose', { OPTIONS: shadow('f_context', { KEY: 'players' }) })] },
  { kind: 'category', name: '逻辑与循环', colour: '#648b7b', contents: [tool('f_if', { CONDITION: shadow('f_bool') }), tool('f_repeat', { COUNT: num }), tool('f_while', { CONDITION: shadow('f_bool') }), tool('f_for', { LIST: shadow('f_context', { KEY: 'players' }) }), tool('f_binary', { LEFT: num, RIGHT: num }), tool('f_not', { VALUE: shadow('f_bool') }), tool('f_bool')] },
  { kind: 'category', name: '数值与列表', colour: '#648b7b', contents: [tool('f_number'), tool('f_infinity'), tool('f_text'), tool('f_roll_die', { TARGET: me }), tool('f_random', { MIN: num, MAX: shadow('f_number', { VALUE: 6 }) }), tool('lists_create_with'), tool('f_length'), tool('f_at', { INDEX: shadow('f_number', { VALUE: 0 }) })] },
  { kind: 'category', name: '变量', colour: '#a37ca5', contents: [tool('f_set', { VALUE: num }), tool('f_variable'), tool('f_remember', { VALUE: num }), tool('f_memory')] },
];
export function definitionToolbox(definition: Definition) {
  const roots = effectRoots(definition);
  const entryBlocks = [
    ...(definition.kind === 'card' ? [{ ...tool('f_card_activation'), fields: { LABEL: cardActivationLabel(definition.cardType) } }] : []),
    ...(roots.event ? [tool('f_event')] : []),
  ];
  return { kind: 'categoryToolbox', contents: [
    { kind: 'category', name: '效果入口', colour: '#d28d42', contents: entryBlocks },
    ...(roots.passive ? [{ kind: 'category', name: '常驻效果', colour: '#658ca9', contents: [tool('f_passive')] }] : []),
    ...operationCategories.map(category => category.name === '储备效果' && definition.kind === 'reserve'
      ? { ...category, contents: [...category.contents, tool('f_current_reserve_layers')] }
      : category),
  ] };
}
function required(block: Blockly.Block, name: string) { const input = block.getInputTargetBlock(name); if (!input) throw new EffectLocationError(`「${block.toString()}」的 ${name} 尚未连接`, { blockId: block.id }); return input; }
function expression(b: Blockly.Block): Expr {
  const id = b.id; const f = (n: string) => String(b.getFieldValue(n)); const e = (n: string) => expression(required(b, n));
  switch (b.type) {
    case 'f_number': return { op: 'literal', value: Number(f('VALUE')), id };
    case 'f_infinity': return { op: 'literal', value: { infinity: f('SIGN') === 'negative' ? -1 : 1 }, id };
    case 'f_text': return { op: 'literal', value: f('VALUE'), id };
    case 'f_bool': return { op: 'literal', value: f('VALUE') === 'true', id };
    case 'f_context': return { op: 'context', key: f('KEY') as Extract<Expr, { op: 'context' }>['key'], id };
    case 'f_current_reserve_layers': return { op: 'context', key: 'layers', id };
    case 'f_variable': return { op: 'variable', name: f('NAME'), id };
    case 'f_memory': return { op: 'memory', name: f('NAME'), id };
    case 'f_read': return { op: 'read', target: e('TARGET'), stat: f('STAT') as Stat, id };
    case 'f_binary': return { op: 'binary', operator: f('OP') as Extract<Expr, { op: 'binary' }>['operator'], left: e('LEFT'), right: e('RIGHT'), id };
    case 'f_not': return { op: 'not', value: e('VALUE'), id };
    case 'f_random': return { op: 'random', min: e('MIN'), max: e('MAX'), id };
    case 'f_roll_die': return { op: 'rollDie', target: e('TARGET'), id };
    case 'f_reserve_layers': return { op: 'reserveLayers', target: e('TARGET'), reserveId: f('RESERVE').trim(), id };
    case 'f_length': return { op: 'length', list: e('LIST'), id };
    case 'f_at': return { op: 'at', list: e('LIST'), index: e('INDEX'), id };
    case 'lists_create_with': return { op: 'list', items: b.inputList.filter(i => i.name.startsWith('ADD')).map(i => e(i.name)), id };
    default: throw new EffectLocationError(`不支持的表达式积木：${b.type}`, { blockId: b.id });
  }
}
function chain(start: Blockly.Block | null): Statement[] {
  const result: Statement[] = []; let b = start;
  while (b) {
    if (!b.isEnabled()) { b = b.getNextBlock(); continue; }
    const id = b.id; const f = (n: string) => String(b!.getFieldValue(n)); const e = (n: string) => expression(required(b!, n)); const body = (n: string) => chain(b!.getInputTargetBlock(n));
    switch (b.type) {
      case 'f_grant_reserve': result.push({ op: 'grantReserve', target: e('TARGET'), reserveId: f('RESERVE').trim(), duration: e('DURATION'), layers: e('LAYERS'), id }); break;
      case 'f_end_reserve': result.push({ op: 'endReserve', target: e('TARGET'), reserveId: f('RESERVE').trim(), id }); break;
      case 'f_consume_reserve': result.push({ op: 'consumeReserve', target: e('TARGET'), reserveId: f('RESERVE').trim(), mode: f('MODE') === 'duration' ? 'duration' : 'layers', amount: e('AMOUNT'), id }); break;
      case 'f_set': result.push({ op: 'set', name: f('NAME'), value: e('VALUE'), id }); break;
      case 'f_remember': result.push({ op: 'remember', name: f('NAME'), value: e('VALUE'), id }); break;
      case 'f_revive': result.push({ op: 'revive', target: e('TARGET'), hp: e('HP'), id }); break;
      case 'f_knock_out': result.push({ op: 'knockOut', target: e('TARGET'), id }); break;
      case 'f_battle': result.push({ op: 'battle', target: e('TARGET'), id }); break;
      case 'f_transfer': result.push({ op: 'transferCard', target: e('TARGET'), card: e('CARD'), id }); break;
      case 'f_change': result.push({ op: 'change', target: e('TARGET'), stat: f('STAT') as 'hp', amount: e('AMOUNT'), id }); break;
      case 'f_heal': result.push({ op: 'heal', target: e('TARGET'), amount: e('AMOUNT'), id }); break;
      case 'f_damage': result.push({ op: 'damage', target: e('TARGET'), amount: e('AMOUNT'), id }); break;
      case 'f_draw': result.push({ op: 'draw', target: e('TARGET'), mode: f('MODE') as 'draw', count: e('COUNT'), id }); break;
      case 'f_give': result.push({ op: 'giveCard', target: e('TARGET'), cardId: f('CARD'), id }); break;
      case 'f_discard': result.push({ op: 'discard', target: e('TARGET'), count: e('COUNT'), id }); break;
      case 'f_move': result.push({ op: 'move', target: e('TARGET'), panel: e('PANEL'), id }); break;
      case 'f_panel': result.push({ op: 'panel', panel: e('PANEL'), panelType: f('TYPE') as PanelType, id }); break;
      case 'f_if': result.push({ op: 'if', condition: e('CONDITION'), then: body('THEN'), else: body('ELSE'), id }); break;
      case 'f_repeat': result.push({ op: 'repeat', count: e('COUNT'), body: body('BODY'), id }); break;
      case 'f_while': result.push({ op: 'while', condition: e('CONDITION'), body: body('BODY'), id }); break;
      case 'f_for': result.push({ op: 'forEach', list: e('LIST'), name: f('NAME'), body: body('BODY'), id }); break;
      case 'f_choose': result.push({ op: 'choose', options: e('OPTIONS'), name: f('NAME'), label: f('LABEL'), id }); break;
      case 'f_log': result.push({ op: 'log', text: f('TEXT'), id }); break;
      default: throw new EffectLocationError(`不支持的操作积木：${b.type}`, { blockId: b.id });
    }
    b = b.getNextBlock();
  }
  return result;
}
function compileEvent(block: Blockly.Block): Script {
  if (block.type === 'f_card_activation') return { id: block.id, event: 'onPlay', body: chain(block.getInputTargetBlock('BODY')) };
  const event = block.getFieldValue('EVENT') as Hook;
  const scope = block.getFieldValue('SCOPE') as TurnScope;
  return { id: block.id, event, body: chain(block.getInputTargetBlock('BODY')), ...(scope !== 'all' ? { turnScope: scope } : {}) };
}
export function compileWorkspace(workspace: Blockly.Workspace): Script[] {
  return workspace.getTopBlocks(true).filter(b => (b.type === 'f_event' || b.type === 'f_card_activation') && b.isEnabled()).map(compileEvent);
}
function compilePassive(blocks: Blockly.Block[]) {
  if (blocks.length > 1) throw new EffectLocationError('每个作品或储备效果只能有一个「常驻生效」积木', { blockId: blocks[1].id });
  const block = blocks[0];
  if (!block) return { passive: undefined, passiveTarget: undefined };
  const kind = block.getFieldValue('TARGET') as PassiveTarget['kind'];
  const passiveTarget: PassiveTarget = kind === 'seat' ? { kind, seat: Number(block.getFieldValue('SEAT')) } : { kind };
  const passive = Object.fromEntries(passiveStats.map(key => [key, Number(block.getFieldValue(key))]).filter(([, amount]) => amount !== 0));
  return { passive, passiveTarget };
}
export function compileDefinitionWorkspace(workspace: Blockly.Workspace, definition: Definition) {
  const roots = workspace.getTopBlocks(true).filter(block => block.isEnabled());
  const passive = roots.filter(block => block.type === 'f_passive');
  const allowed = effectRoots(definition);
  const activation = roots.find(block => block.type === 'f_card_activation');
  const event = roots.find(block => block.type === 'f_event');
  if (!allowed.activation && activation) throw new EffectLocationError('只有卡片可以使用用卡／陷阱入口', { blockId: activation.id });
  if (!allowed.event && event) throw new EffectLocationError('此卡只允许用卡／陷阱入口，GIFT 和 BANNER 才能响应事件', { blockId: event.id });
  if (passive.length && !allowed.passive) {
    throw new EffectLocationError('常驻积木可用于角色、GIFT、BANNER 或储备效果', { blockId: passive[0].id });
  }
  return { scripts: compileWorkspace(workspace), ...compilePassive(passive) };
}
type B = { type: string; id?: string; fields?: Record<string, unknown>; inputs?: Record<string, { block: B }>; next?: { block: B }; extraState?: unknown; x?: number; y?: number };
function exprBlock(e: Expr): B {
  const base = { id: e.id }; const wrap = (type: string, fields: Record<string, unknown> = {}, inputs: Record<string, Expr> = {}): B => ({ ...base, type, fields, inputs: Object.fromEntries(Object.entries(inputs).map(([k,v]) => [k,{ block: exprBlock(v) }])) });
  switch (e.op) {
    case 'literal':
      if (isInfinite(e.value)) return wrap('f_infinity', { SIGN: e.value.infinity === 1 ? 'positive' : 'negative' });
      if (Array.isArray(e.value)) return exprBlock({ op: 'list', items: e.value.map(value => ({ op: 'literal', value })) });
      return wrap(typeof e.value === 'number' ? 'f_number' : typeof e.value === 'boolean' ? 'f_bool' : 'f_text', { VALUE: typeof e.value === 'boolean' ? String(e.value) : e.value });
    case 'context': return e.key === 'layers' ? wrap('f_current_reserve_layers') : wrap('f_context', { KEY: e.key });
    case 'variable': return wrap('f_variable', { NAME: e.name });
    case 'memory': return wrap('f_memory', { NAME: e.name });
    case 'read': return wrap('f_read', { STAT: e.stat }, { TARGET: e.target });
    case 'binary': return wrap('f_binary', { OP: e.operator }, { LEFT: e.left, RIGHT: e.right });
    case 'not': return wrap('f_not', {}, { VALUE: e.value });
    case 'random': return wrap('f_random', {}, { MIN: e.min, MAX: e.max });
    case 'rollDie': return wrap('f_roll_die', {}, { TARGET: e.target });
    case 'reserveLayers': return wrap('f_reserve_layers', { RESERVE: e.reserveId }, { TARGET: e.target });
    case 'length': return wrap('f_length', {}, { LIST: e.list });
    case 'at': return wrap('f_at', {}, { LIST: e.list, INDEX: e.index });
    case 'list': return { ...wrap('lists_create_with', {}, Object.fromEntries(e.items.map((v,i) => [`ADD${i}`, v]))), extraState: { itemCount: e.items.length } };
  }
}
function stmtBlocks(nodes: Statement[]): B | undefined {
  const node = nodes[0]; if (!node) return;
  const fields: Record<string, unknown> = {}; const inputs: Record<string, { block: B }> = {};
  const ex = (key: string, expr: Expr) => inputs[key] = { block: exprBlock(expr) };
  const body = (key: string, nodes: Statement[]) => { const block = stmtBlocks(nodes); if (block) inputs[key] = { block }; };
  let type = '';
  switch (node.op) {
    case 'grantReserve': type = 'f_grant_reserve'; fields.RESERVE = node.reserveId; ex('TARGET', node.target); ex('DURATION', node.duration); ex('LAYERS', node.layers); break;
    case 'endReserve': type = 'f_end_reserve'; fields.RESERVE = node.reserveId; ex('TARGET', node.target); break;
    case 'consumeReserve': type = 'f_consume_reserve'; fields.RESERVE = node.reserveId; fields.MODE = node.mode; ex('TARGET', node.target); ex('AMOUNT', node.amount); break;
    case 'set': type = 'f_set'; fields.NAME = node.name; ex('VALUE', node.value); break;
    case 'remember': type = 'f_remember'; fields.NAME = node.name; ex('VALUE', node.value); break;
    case 'revive': type = 'f_revive'; ex('TARGET', node.target); ex('HP', node.hp); break;
    case 'knockOut': type = 'f_knock_out'; ex('TARGET', node.target); break;
    case 'battle': type = 'f_battle'; ex('TARGET', node.target); break;
    case 'transferCard': type = 'f_transfer'; ex('TARGET', node.target); ex('CARD', node.card); break;
    case 'change': type = 'f_change'; fields.STAT = node.stat; ex('TARGET', node.target); ex('AMOUNT', node.amount); break;
    case 'heal': case 'damage': type = node.op === 'heal' ? 'f_heal' : 'f_damage'; ex('TARGET', node.target); ex('AMOUNT', node.amount); break;
    case 'draw': type = 'f_draw'; fields.MODE = node.mode; ex('TARGET', node.target); ex('COUNT', node.count); break;
    case 'giveCard': type = 'f_give'; fields.CARD = node.cardId; ex('TARGET', node.target); break;
    case 'discard': type = 'f_discard'; ex('TARGET', node.target); ex('COUNT', node.count); break;
    case 'move': type = 'f_move'; ex('TARGET', node.target); ex('PANEL', node.panel); break;
    case 'panel': type = 'f_panel'; fields.TYPE = node.panelType; ex('PANEL', node.panel); break;
    case 'if': type = 'f_if'; ex('CONDITION', node.condition); body('THEN', node.then); body('ELSE', node.else); break;
    case 'repeat': type = 'f_repeat'; ex('COUNT', node.count); body('BODY', node.body); break;
    case 'while': type = 'f_while'; ex('CONDITION', node.condition); body('BODY', node.body); break;
    case 'forEach': type = 'f_for'; fields.NAME = node.name; ex('LIST', node.list); body('BODY', node.body); break;
    case 'choose': type = 'f_choose'; fields.NAME = node.name; fields.LABEL = node.label; ex('OPTIONS', node.options); break;
    case 'log': type = 'f_log'; fields.TEXT = node.text; break;
  }
  const next = stmtBlocks(nodes.slice(1));
  return { type, id: node.id, fields, inputs, ...(next ? { next: { block: next } } : {}) };
}
export function scriptsToWorkspace(scripts: Script[], cardType?: CardType): Record<string, unknown> {
  return rootWorkspace(scripts.map(script => eventBlock(script, cardType)));
}
function eventBlock(script: Script, cardType?: CardType): B {
  const body = stmtBlocks(script.body);
  if (script.event === 'onPlay') return { id: script.id, type: 'f_card_activation', fields: { LABEL: cardActivationLabel(cardType) }, inputs: body ? { BODY: { block: body } } : {} };
  return { id: script.id, type: 'f_event', fields: { EVENT: script.event, SCOPE: script.turnScope ?? 'all' }, inputs: body ? { BODY: { block: body } } : {} };
}
function rootWorkspace(roots: B[]): Record<string, unknown> {
  return { blocks: { languageVersion: 0, blocks: roots.map((root, index) => ({ ...root, x: 30 + index * 50, y: 35 + index * 220 })) } };
}
function passiveBlock(definition: Definition): B[] {
  if (!definition.passive && !definition.passiveTarget) return [];
  const target = definition.passiveTarget;
  return [{ type: 'f_passive', fields: { ...definition.passive, TARGET: target?.kind ?? 'self', SEAT: target?.kind === 'seat' ? target.seat : 1 } }];
}
export function definitionToWorkspace(definition: Definition): Record<string, unknown> {
  const roots = definition.scripts.map(script => eventBlock(script, definition.kind === 'card' ? definition.cardType : undefined));
  roots.push(...passiveBlock(definition));
  return rootWorkspace(roots);
}
export { Blockly };
