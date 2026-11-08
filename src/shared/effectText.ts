import { HOOK_LABELS, PANEL_LABELS, RESPONSE_EVENT_LABELS, STAT_LABELS, TURN_SCOPE_LABELS } from './labels';
import type { CardType, Expr, Hook, PassiveEffect, Script, Statement } from './types';
import { displayValue, isInfinite } from './effectValues';
import { cardActivationLabel } from './effectRoots';
import type { ContentLink, ContentLinkKind, ContentLinkPart } from './contentLinks';

import { effectContextLabel } from './effectContext';
import { authoredContentLinks } from './contentLinks';
import type { EffectGraphDocument } from './graph/types';
import { graphEffectText } from './graph/text';

type TextInput = ContentLinkPart | ContentLinkPart[];

/** Legacy statements pin a stored card or reserve by id; show that id as a link into its details. */
function workLink(kind: ContentLinkKind, id: string): ContentLink {
  return { label: id, kind, id };
}

function text(strings: TemplateStringsArray, ...items: TextInput[]): ContentLinkPart[] {
  return strings.flatMap((chunk, index) => index < items.length ? [chunk, items[index]].flat() : [chunk]);
}

function expression(expr: Expr, hook?: Hook, cardType?: CardType): ContentLinkPart[] {
  const e = (value: Expr) => expression(value, hook, cardType);
  switch (expr.op) {
    case 'literal': return [isInfinite(expr.value) || Array.isArray(expr.value) ? displayValue(expr.value)
      : typeof expr.value === 'boolean' ? (expr.value ? '真' : '假') : JSON.stringify(expr.value)];
    case 'variable': return text`变量「${expr.name}」`;
    case 'memory': return text`存储变量「${expr.name}」（缺省为 0）`;
    case 'context': return [effectContextLabel(expr.key, hook, cardType)];
    case 'read': return text`${e(expr.target)}的${STAT_LABELS[expr.stat]}`;
    case 'binary': {
      const op = ({ and: '且', or: '或', '/': '÷（取整）', '%': '取余' } as Record<string,string>)[expr.operator] ?? expr.operator;
      return text`（${e(expr.left)} ${op} ${e(expr.right)}）`;
    }
    case 'not': return text`非（${e(expr.value)}）`;
    case 'random': return text`从 ${e(expr.min)} 至 ${e(expr.max)} 随机取整数（含两端）`;
    case 'reserveLayers': return text`${e(expr.target)} 持有的储备效果「${workLink('reserve', expr.reserveId)}」的总层数（未持有时为 0）`;
    case 'rollDie': return text`让 ${e(expr.target)} 投掷一枚骰子，返回 1–6 的点数，并触发「${HOOK_LABELS.onEffectRoll}」`;
    case 'list': return text`列表［${expr.items.flatMap((item, index) => index ? ['\u3001', ...e(item)] : e(item))}］`;
    case 'length': return text`${e(expr.list)}的长度`;
    case 'at': return text`${e(expr.list)}中索引为 ${e(expr.index)} 的项（从 0 开始）`;
  }
}

function statements(body: Statement[], depth: number, hook?: Hook, cardType?: CardType, graph?: EffectGraphDocument): ContentLinkPart[][] {
  const prefix = '　'.repeat(depth);
  const nested = (nodes: Statement[]) => statements(nodes, depth + 1, hook, cardType, graph);
  const e = (value: Expr) => expression(value, hook, cardType);
  return body.flatMap<ContentLinkPart[]>(node => {
    const line = (strings: TemplateStringsArray, ...items: TextInput[]) => [prefix, ...text(strings, ...items)];
    switch (node.op) {
      case 'graph': return [[prefix, ...authoredContentLinks(graph ? graphEffectText(graph, node.graphId) : '节点能力（打开节点图查看对象、条件与操作）')]];
      case 'passiveModifier': {
        const who = node.target === 'all' ? '所有玩家' : e(node.target ?? { op: 'context', key: 'self' });
        const scope = Array.isArray(node.purposes) && node.purposes.length ? `（仅「${node.purposes.join('」「')}」场合的投掷）` : '';
        if (node.stat === 'diceFaces') return [line`限定 ${who} ${scope}只能掷出 ${node.faces?.length ? node.faces.join('、') : '（尚未勾选点数）'} 点；同时存在多个点数限定时，以最后结算到的一个为准。`];
        if (node.stat === 'diceMultiply') return [line`将 ${who} ${scope}每次投掷的骰子数量乘 ${e(node.amount)}（多个倍率相乘，骰子数最少 1 枚、最多 12 枚）。`];
        if (node.stat === 'diceCount') return [line`将 ${who} ${scope}每次投掷的骰子数量增加 ${e(node.amount)}（负值为减少，最少 1 枚）。`];
        return [line`将 ${who} 的${STAT_LABELS[node.stat]}常驻加上 ${e(node.amount)}。`];
      }
      case 'restrictDiceFaces': {
        const who = node.target === 'all' ? '所有玩家' : e(node.target ?? { op: 'context', key: 'self' });
        const scope = Array.isArray(node.purposes) && node.purposes.length ? `（仅「${node.purposes.join('」「')}」场合的投掷）` : '';
        return [line`限定 ${who} ${scope}只能掷出 ${node.faces?.length ? node.faces.join('、') : '（尚未勾选点数）'} 点；同时存在多个点数限定时，以最后结算到的一个为准。`];
      }
      case 'grantReserve': return [line`使 ${e(node.target)} 获得储备效果「${workLink('reserve', node.reserveId)}」，持续 ${e(node.duration)} 个该效果的计时单位，增加 ${e(node.layers)} 层。`];
      case 'endReserve': return [line`结束 ${e(node.target)} 身上所有「${workLink('reserve', node.reserveId)}」储备效果实例。`];
      case 'consumeReserve': return [line`消耗 ${e(node.target)} 的「${workLink('reserve', node.reserveId)}」储备效果 ${e(node.amount)} ${node.mode === 'layers' ? '层' : '个计时单位（跳过永久实例）'}，从最早获得的实例开始扣除；没有可消耗的实例时跳过。`];
      case 'set': return [line`将变量「${node.name}」设为 ${e(node.value)}。`];
      case 'remember': return [node.scope === 'card' ? line`将 ${e(node.value)} 写入这张卡的卡片记录「${node.name}」。` : line`将 ${e(node.value)} 写入存储变量「${node.name}」。`];
      case 'setMarker': return [line`把 ${e(node.value)} 作为标记显示在持有者的这张手牌上（FB-020，随实例记录保存）。`];
      case 'revive': return [line`若 ${e(node.target)} 已倒地，将其复活并设为 ${e(node.hp)} HP（受生命上限约束）。`];
      case 'knockOut': return [line`若 ${e(node.target)} 尚未倒地，将其 HP 设为 0 并触发倒地事件。此操作无伤害事件和战斗奖励。`];
      case 'battle': return [line`安排效果拥有者与 ${e(node.target)} 战斗。`];
      case 'transferCard': return [line`从拥有者的手牌中，将实例 ID 为 ${e(node.card)} 的卡转交给 ${e(node.target)}。`];
      case 'change': {
        if (node.stat === 'hp') return [line`直接将 ${e(node.target)} 的 HP 加上 ${e(node.amount)}。正值可超过生命上限，负值不触发伤害事件。`];
        const cap = node.stat === 'maxHp' || node.stat === 'handKeep' ? '，修正持续 1,000,000 轮' : '';
        return [line`将 ${e(node.target)} 的${STAT_LABELS[node.stat]}加上 ${e(node.amount)}（负值为减少）${cap}。`];
      }
      case 'heal': return [line`为 ${e(node.target)} 恢复 ${e(node.amount)} HP，最多恢复至生命上限。`];
      case 'damage': return [line`对 ${e(node.target)} 造成 ${e(node.amount)} 点伤害。实际扣除 HP 时触发伤害事件。`];
      case 'draw': return [line`让 ${e(node.target)} ${node.mode === 'draw' ? '从牌堆顶抽取' : '从牌堆顶直接取得（只触发获得卡片事件）'} ${e(node.count)} 张卡。`];
      case 'giveCard': return [line`为 ${e(node.target)} 生成一张卡片「${workLink('card', node.cardId)}」。`];
      case 'discard': return [line`让 ${e(node.target)} 弃掉手牌前 ${e(node.count)} 张。`];
      case 'deckToHand': return [line`从卡组取出列表 ${e(node.cards)} 中的卡片，按列表顺序加入 ${e(node.target)} 的手牌（视为获得卡片，不走抽牌事件）。`];
      case 'deckToDiscard': return [line`从卡组取出列表 ${e(node.cards)} 中的卡片放入弃牌堆，并为 ${e(node.target)} 触发弃牌事件。`];
      case 'addToDeck': {
        const where = node.position === 'bottom' ? '卡组底部' : '卡组顶部（下一张先被抽到）';
        if (node.cards === undefined) return [line`将一张新生成的「${workLink('card', node.cardId ?? '')}」卡片放到${where}。`];
        if (node.cardId === undefined) return [line`将列表 ${e(node.cards)} 中的卡片移动到${where}。`];
        return [line`将列表 ${e(node.cards)} 中的卡片，连同一张新生成的「${workLink('card', node.cardId)}」，移动到${where}。`];
      }
      case 'shuffleDeck': return [line`把整个卡组重新洗切。`];
      case 'move': return [line`将 ${e(node.target)} 移到格子 ${e(node.panel)}，触发移动结算事件。`];
      case 'panel': return [line`将格子 ${e(node.panel)} 的类型改为「${PANEL_LABELS[node.panelType]}」。`];
      case 'if': return [line`如果 ${e(node.condition)}：`, ...nested(node.then), ...(node.else.length ? [line`否则：`, ...nested(node.else)] : [])];
      case 'repeat': return [line`重复 ${e(node.count)} 次：`, ...nested(node.body)];
      case 'while': return [line`当 ${e(node.condition)} 成立时，重复：`, ...nested(node.body)];
      case 'forEach': return [line`依次遍历 ${e(node.list)}，将每项设为变量「${node.name}」：`, ...nested(node.body)];
      case 'choose': return [line`让效果拥有者从 ${e(node.options)} 中选择一项，存入变量「${node.name}」。提示：${JSON.stringify(node.label)}。`];
      case 'log': return [line`显示日志 ${JSON.stringify(node.text)}。`];
      // FB-032：「弹窗提示」只出画面、不进结算，措辞里写明，免得作者以为它会改状态。
      case 'notice': return [line`在画面上弹一次提示 ${JSON.stringify(node.text)}（只影响显示，不改变任何数值或事件顺序）。`];
    }
  });
}

export function effectTextParts(scripts: Script[], cardType?: CardType, passive?: PassiveEffect, graph?: EffectGraphDocument): ContentLinkPart[] {
  const playLabel = cardActivationLabel(cardType);
  // FB-020（第三轮）：普通卡片（非 GIFT / BANNER）的标准事件只在其处于手牌期间以只读记录模式执行，明细里逐段标注。
  const handOnly = cardType !== undefined && cardType !== 'gift' && cardType !== 'banner';
  if (!scripts.length && !passive) return ['没有效果节点。'];
  const parts = scripts.flatMap((script, index): ContentLinkPart[] => {
    let heading = playLabel;
    if (script.event !== 'onPlay') {
      const event = RESPONSE_EVENT_LABELS[script.event];
      const scope = script.turnScope && script.turnScope !== 'all' ? `（${TURN_SCOPE_LABELS[script.turnScope]}）` : '';
      heading = handOnly ? `${event}（在手期间只记录，不改变游戏状态）${scope}` : `${event}${scope}`;
    }
    return [
      index ? '\n\n' : '',
      `${heading}：`,
      ...(script.body.length ? statements(script.body, 1, script.event, cardType, graph).flatMap(line => ['\n', ...line]) : ['\n　无操作。']),
    ];
  });
  if (passive) parts.push(
    scripts.length ? '\n\n' : '',
    '常驻生效',
    ...(passive.body.length ? statements(passive.body, 1, undefined, undefined, graph).flatMap(line => ['\n', ...line]) : ['\n　无操作。']),
  );
  return parts;
}

export function effectText(scripts: Script[], cardType?: CardType, passive?: PassiveEffect, graph?: EffectGraphDocument): string {
  return effectTextParts(scripts, cardType, passive, graph).map(part => typeof part === 'string' ? part : part.label).join('');
}
