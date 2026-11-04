import { EVENT_FIELD_LABELS, PANEL_LABELS, RESPONSE_EVENT_LABELS, STAT_LABELS, TURN_SCOPE_LABELS } from './labels';
import type { CardType, Expr, PassiveEffect, Script, Statement } from './types';
import { displayValue, isInfinite } from './effectValues';
import { cardActivationLabel } from './effectRoots';
import type { ReserveTextPart } from './reserveLinks';

const contexts: Record<Extract<Expr, {op:'context'}>['key'], string> = {
  self: '效果拥有者', amount: '事件数值', chapter: '当前轮次',
  players: '所有玩家', opponents: '其他玩家', panel: '触发格子 ID', panels: '所有格子 ID', hand: '效果拥有者的手牌 ID', battleOpponent: '战斗对手',
  layers: '当前储备效果实例的层数（无实例时为 0）',
  ...EVENT_FIELD_LABELS,
};

type TextInput = ReserveTextPart | ReserveTextPart[];

function text(strings: TemplateStringsArray, ...items: TextInput[]): ReserveTextPart[] {
  return strings.flatMap((chunk, index) => index < items.length ? [chunk, items[index]].flat() : [chunk]);
}

function expression(expr: Expr): ReserveTextPart[] {
  switch (expr.op) {
    case 'literal': return [isInfinite(expr.value) || Array.isArray(expr.value) ? displayValue(expr.value)
      : typeof expr.value === 'boolean' ? (expr.value ? '真' : '假') : JSON.stringify(expr.value)];
    case 'variable': return text`变量「${expr.name}」`;
    case 'memory': return text`存储变量「${expr.name}」（缺省为 0）`;
    case 'context': return [contexts[expr.key]];
    case 'read': return text`${expression(expr.target)}的${STAT_LABELS[expr.stat]}`;
    case 'binary': {
      const op = ({ and: '且', or: '或', '/': '÷（取整）', '%': '取余' } as Record<string,string>)[expr.operator] ?? expr.operator;
      return text`（${expression(expr.left)} ${op} ${expression(expr.right)}）`;
    }
    case 'not': return text`非（${expression(expr.value)}）`;
    case 'random': return text`从 ${expression(expr.min)} 至 ${expression(expr.max)} 随机取整数（含两端）`;
    case 'reserveLayers': return text`${expression(expr.target)} 持有的储备效果「${{ label: expr.reserveId, reserveId: expr.reserveId }}」的总层数（未持有时为 0）`;
    case 'rollDie': return text`让 ${expression(expr.target)} 投掷一枚骰子，返回 1–6 的点数，并触发「投掷骰子后」`;
    case 'list': return text`列表［${expr.items.flatMap((item, index) => index ? ['\u3001', ...expression(item)] : expression(item))}］`;
    case 'length': return text`${expression(expr.list)}的长度`;
    case 'at': return text`${expression(expr.list)}中索引为 ${expression(expr.index)} 的项（从 0 开始）`;
  }
}

function statements(body: Statement[], depth: number): ReserveTextPart[][] {
  const prefix = '　'.repeat(depth);
  const nested = (nodes: Statement[]) => statements(nodes, depth + 1);
  const e = expression;
  return body.flatMap<ReserveTextPart[]>(node => {
    const line = (strings: TemplateStringsArray, ...items: TextInput[]) => [prefix, ...text(strings, ...items)];
    switch (node.op) {
      case 'passiveModifier': return [line`将 ${node.target === 'all' ? '所有玩家' : e(node.target ?? { op: 'context', key: 'self' })} 的${STAT_LABELS[node.stat]}常驻加上 ${e(node.amount)}。`];
      case 'grantReserve': return [line`使 ${e(node.target)} 获得储备效果「${{ label: node.reserveId, reserveId: node.reserveId }}」，持续 ${e(node.duration)} 个该效果的计时单位，增加 ${e(node.layers)} 层。`];
      case 'endReserve': return [line`结束 ${e(node.target)} 身上所有「${{ label: node.reserveId, reserveId: node.reserveId }}」储备效果实例。`];
      case 'consumeReserve': return [line`消耗 ${e(node.target)} 的「${{ label: node.reserveId, reserveId: node.reserveId }}」储备效果 ${e(node.amount)} ${node.mode === 'layers' ? '层' : '个计时单位（跳过永久实例）'}，从最早获得的实例开始扣除；没有可消耗的实例时跳过。`];
      case 'set': return [line`将变量「${node.name}」设为 ${e(node.value)}。`];
      case 'remember': return [line`将 ${e(node.value)} 写入存储变量「${node.name}」。`];
      case 'revive': return [line`若 ${e(node.target)} 已倒地，将其复活并设为 ${e(node.hp)} HP（受生命上限约束）。`];
      case 'knockOut': return [line`若 ${e(node.target)} 尚未倒地，将其 HP 设为 0 并触发倒地事件。此操作无伤害事件和战斗奖励。`];
      case 'battle': return [line`安排效果拥有者与 ${e(node.target)} 战斗。`];
      case 'transferCard': return [line`从拥有者的手牌中，将 ID 为 ${e(node.card)} 的卡转交给 ${e(node.target)}。`];
      case 'change': {
        if (node.stat === 'hp') return [line`直接将 ${e(node.target)} 的 HP 加上 ${e(node.amount)}。正值可超过生命上限，负值不触发伤害事件。`];
        const cap = node.stat === 'maxHp' ? '，修正持续 1,000,000 轮' : '';
        return [line`将 ${e(node.target)} 的${STAT_LABELS[node.stat]}加上 ${e(node.amount)}（负值为减少）${cap}。`];
      }
      case 'heal': return [line`为 ${e(node.target)} 恢复 ${e(node.amount)} HP，最多恢复至生命上限。`];
      case 'damage': return [line`对 ${e(node.target)} 造成 ${e(node.amount)} 点伤害。实际扣除 HP 时触发伤害事件。`];
      case 'draw': return [line`让 ${e(node.target)} ${node.mode === 'draw' ? '从牌堆顶抽取' : '从牌堆取得（不触发抽牌事件）'} ${e(node.count)} 张卡。`];
      case 'giveCard': return [line`为 ${e(node.target)} 生成一张卡片「${node.cardId}」。`];
      case 'discard': return [line`让 ${e(node.target)} 弃掉手牌前 ${e(node.count)} 张。`];
      case 'move': return [line`将 ${e(node.target)} 移到格子 ${e(node.panel)}，触发移动后事件。`];
      case 'panel': return [line`将格子 ${e(node.panel)} 的类型改为「${PANEL_LABELS[node.panelType]}」。`];
      case 'if': return [line`如果 ${e(node.condition)}：`, ...nested(node.then), ...(node.else.length ? [line`否则：`, ...nested(node.else)] : [])];
      case 'repeat': return [line`重复 ${e(node.count)} 次：`, ...nested(node.body)];
      case 'while': return [line`当 ${e(node.condition)} 成立时，重复：`, ...nested(node.body)];
      case 'forEach': return [line`依次遍历 ${e(node.list)}，将每项设为变量「${node.name}」：`, ...nested(node.body)];
      case 'choose': return [line`让效果拥有者从 ${e(node.options)} 中选择一项，存入变量「${node.name}」。提示：${JSON.stringify(node.label)}。`];
      case 'log': return [line`显示日志 ${JSON.stringify(node.text)}。`];
    }
  });
}

export function effectTextParts(scripts: Script[], cardType?: CardType, passive?: PassiveEffect): ReserveTextPart[] {
  const playLabel = cardActivationLabel(cardType);
  if (!scripts.length && !passive) return ['没有效果积木。'];
  const parts = scripts.flatMap((script, index): ReserveTextPart[] => {
    let heading = playLabel;
    if (script.event !== 'onPlay') {
      const event = RESPONSE_EVENT_LABELS[script.event];
      heading = `在${TURN_SCOPE_LABELS[script.turnScope ?? 'all']}回合内，${event.endsWith('时') ? '当' : ''}${event}`;
    }
    return [
      index ? '\n\n' : '',
      `${heading}：`,
      ...(script.body.length ? statements(script.body, 1).flatMap(line => ['\n', ...line]) : ['\n　无操作。']),
    ];
  });
  if (passive) parts.push(
    scripts.length ? '\n\n' : '',
    '常驻生效',
    ...(passive.body.length ? statements(passive.body, 1).flatMap(line => ['\n', ...line]) : ['\n　无操作。']),
  );
  return parts;
}

export function effectText(scripts: Script[], cardType?: CardType, passive?: PassiveEffect): string {
  return effectTextParts(scripts, cardType, passive).map(part => typeof part === 'string' ? part : part.label).join('');
}
