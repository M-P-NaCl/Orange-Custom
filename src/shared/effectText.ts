import { HOOK_LABELS, PANEL_LABELS, STAT_LABELS } from './labels';
import type { CardType, Expr, Script, Statement } from './types';

const contexts: Record<Extract<Expr, {op:'context'}>['key'], string> = {
  self: '效果拥有者', target: '目标', eventPlayer: '触发事件的单位', amount: '事件数值', chapter: '当前章节',
  players: '所有玩家', opponents: '其他玩家', panel: '触发格子 ID', panels: '所有格子 ID', hand: '拥有者的手牌 ID', battleOpponent: '战斗对手',
};
const units = { turn: '回合', chapter: '章节', battle: '场战斗' };

function expression(expr: Expr): string {
  switch (expr.op) {
    case 'literal': return typeof expr.value === 'boolean' ? (expr.value ? '真' : '假') : JSON.stringify(expr.value);
    case 'variable': return `变量「${expr.name}」`;
    case 'memory': return `存储变量「${expr.name}」（缺省为 0）`;
    case 'context': return contexts[expr.key];
    case 'read': return `${expression(expr.target)}的${STAT_LABELS[expr.stat]}`;
    case 'binary': {
      const op = ({ and: '且', or: '或', '/': '÷（取整）', '%': '取余' } as Record<string,string>)[expr.operator] ?? expr.operator;
      return `（${expression(expr.left)} ${op} ${expression(expr.right)}）`;
    }
    case 'not': return `非（${expression(expr.value)}）`;
    case 'random': return `从 ${expression(expr.min)} 至 ${expression(expr.max)} 随机取整数（含两端）`;
    case 'list': return `列表［${expr.items.map(expression).join('、')}］`;
    case 'length': return `${expression(expr.list)}的长度`;
    case 'at': return `${expression(expr.list)}中索引为 ${expression(expr.index)} 的项（从 0 开始）`;
  }
}

function statements(body: Statement[], depth: number): string[] {
  const prefix = '　'.repeat(depth);
  const nested = (nodes: Statement[]) => statements(nodes, depth + 1);
  const e = expression;
  return body.flatMap(node => {
    const line = (text: string) => `${prefix}${text}`;
    switch (node.op) {
      case 'set': return [line(`将变量「${node.name}」设为 ${e(node.value)}。`)];
      case 'remember': return [line(`将 ${e(node.value)} 写入存储变量「${node.name}」。`)];
      case 'activate': return [line(`启用此作品的持续事件，持续 ${e(node.duration)} ${units[node.unit]}。`)];
      case 'revive': return [line(`若 ${e(node.target)} 已倒地，将其复活并设为 ${e(node.hp)} HP（受生命上限约束）。`)];
      case 'battle': return [line(`安排效果拥有者与 ${e(node.target)} 战斗。`)];
      case 'transferCard': return [line(`从拥有者的手牌中，将 ID 为 ${e(node.card)} 的卡转交给 ${e(node.target)}。`)];
      case 'change': {
        if (node.stat === 'hp') return [line(`直接将 ${e(node.target)} 的 HP 加上 ${e(node.amount)}。正值可超过生命上限，负值不触发伤害事件。`)];
        const cap = node.stat === 'maxHp' ? '，修正持续 1,000,000 章节' : '';
        return [line(`将 ${e(node.target)} 的${STAT_LABELS[node.stat]}加上 ${e(node.amount)}（负值为减少）${cap}。`)];
      }
      case 'heal': return [line(`为 ${e(node.target)} 恢复 ${e(node.amount)} HP，最多恢复至生命上限。`)];
      case 'damage': return [line(`对 ${e(node.target)} 造成 ${e(node.amount)} 点伤害。实际扣除 HP 时触发伤害事件。`)];
      case 'draw': return [line(`让 ${e(node.target)} ${node.mode === 'draw' ? '从牌堆顶抽取' : '从牌堆取得（不触发抽牌事件）'} ${e(node.count)} 张卡。`)];
      case 'giveCard': return [line(`为 ${e(node.target)} 生成一张卡片「${node.cardId}」。`)];
      case 'discard': return [line(`让 ${e(node.target)} 弃掉手牌前 ${e(node.count)} 张。`)];
      case 'move': return [line(`将 ${e(node.target)} 移到格子 ${e(node.panel)}，触发移动后事件。`)];
      case 'panel': return [line(`将格子 ${e(node.panel)} 的类型改为「${PANEL_LABELS[node.panelType]}」。`)];
      case 'status': return [line(`将 ${e(node.target)} 的${STAT_LABELS[node.stat]}加上 ${e(node.amount)}，持续 ${e(node.duration)} ${units[node.unit]}。`)];
      case 'if': return [line(`如果 ${e(node.condition)}：`), ...nested(node.then), ...(node.else.length ? [line('否则：'), ...nested(node.else)] : [])];
      case 'repeat': return [line(`重复 ${e(node.count)} 次：`), ...nested(node.body)];
      case 'while': return [line(`当 ${e(node.condition)} 成立时，重复：`), ...nested(node.body)];
      case 'forEach': return [line(`依次遍历 ${e(node.list)}，将每项设为变量「${node.name}」：`), ...nested(node.body)];
      case 'choose': return [line(`让效果拥有者从 ${e(node.options)} 中选择一项，存入变量「${node.name}」。提示：${JSON.stringify(node.label)}。`)];
      case 'log': return [line(`显示日志 ${JSON.stringify(node.text)}。`)];
    }
  });
}

export function effectText(scripts: Script[], cardType?: CardType): string {
  const playLabel = cardType === 'trap' ? '此陷阱触发时' : cardType ? '使用此卡时' : HOOK_LABELS.onPlay;
  return scripts.length ? scripts.map(script => [
    `${script.event === 'onPlay' ? playLabel : HOOK_LABELS[script.event]}：`,
    ...statements(script.body, 1),
    ...(script.body.length ? [] : ['　无操作。']),
  ].join('\n')).join('\n\n') : '没有效果积木。';
}
