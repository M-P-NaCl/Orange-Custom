import { acceptsEffectContext, effectContextLabel } from './effectContext';
import { t } from './text';
import { EffectLocationError, type EffectPath } from './effectErrors';
import { walkEffectNodes } from './effectNodes';
import { isInfinite } from './effectValues';
import type { Definition, Expr, Hook, Statement, Value } from './types';

type Kind = 'unknown' | 'finite' | 'number' | '+∞' | '−∞' | 'boolean' | 'text' | 'player' | 'npc' | 'unit' | 'panel' | 'card' | 'cardUid' | 'list';
type Requirement = 'finite' | 'number' | 'duration' | 'player' | 'unit' | 'panel' | 'cardUid' | 'list';
const labels: Record<Requirement, string> = {
  finite: t('engine.input_type_finite'), number: t('engine.input_type_number'), duration: t('engine.input_type_duration'),
  player: t('engine.input_type_player_id'), unit: t('engine.input_type_unit_id'), panel: t('engine.input_type_panel_id'), cardUid: t('engine.input_type_card_uid'), list: t('engine.input_type_list'),
};
const matching: Record<Requirement, readonly Kind[]> = {
  finite: ['finite', 'number'], number: ['finite', 'number', '+∞', '−∞'], duration: ['finite', 'number', '+∞'],
  player: ['text', 'player', 'unit'], unit: ['text', 'player', 'npc', 'unit'],
  panel: ['text', 'panel'], cardUid: ['text', 'cardUid'], list: ['list'],
};
const contextKinds: Partial<Record<Extract<Expr, { op: 'context' }>['key'], Kind>> = {
  chapter: 'finite', players: 'list', opponents: 'list', panels: 'list', hand: 'list', panel: 'panel', layers: 'finite',
  battleOpponent: 'unit', amount: 'number', eventActor: 'unit', eventTarget: 'unit', eventWinner: 'unit', eventTrapOwner: 'player',
  eventCard: 'card', eventCardUid: 'cardUid', eventFromPanel: 'panel', eventMethod: 'text',
  eventHp: 'finite', eventLevel: 'finite', eventRollTotal: 'number', eventDiceCount: 'finite',
  // DEV-133（真人 2026-11-30）：「获得此效果时」那一条的 0／1 标记，与「骰子数量」同档（有限数值）。
  eventStacked: 'finite',
  // DEV-290（真人 2026-12-30）：「玩家星星变化时」变化后的星星数，与「结算后生命」同档（有限数值）。
  eventStars: 'finite',
};
const listItemKinds: Partial<Record<Extract<Expr, { op: 'context' }>['key'], Kind>> = {
  players: 'player', opponents: 'player', panels: 'panel', hand: 'cardUid',
};
const comparison = new Set(['==', '!=', '<', '<=', '>', '>=', 'and', 'or']);
const numericOperators = new Set(['+', '-', '*', '/', '%', '<', '<=', '>', '>=']);

function literalKind(value: Value): Kind {
  if (Array.isArray(value)) return 'list';
  if (isInfinite(value)) return value.infinity === 1 ? '+∞' : '−∞';
  return typeof value === 'number' ? 'finite' : typeof value === 'boolean' ? 'boolean' : 'text';
}

export function validateEffectInputs(definition: Definition, body: Statement[], parentPath: EffectPath, hook?: Hook) {
  const selfKind = definition.kind === 'character' && definition.role !== 'player' ? 'npc'
    : definition.kind === 'card' || definition.kind === 'character' ? 'player' : 'unit';
  const fail = (node: Statement | Expr, path: EffectPath, message: string): never => {
    throw new EffectLocationError(message, { definitionId: definition.id, blockId: node.id, path: [...parentPath, ...path] });
  };
  function kind(expr: Expr): Kind {
    switch (expr.op) {
      case 'literal': return literalKind(expr.value);
      case 'context': return expr.key === 'self' ? selfKind : contextKinds[expr.key] ?? 'unknown';
      case 'read':
        if (expr.stat === 'position') return 'panel';
        return ['atk', 'def', 'evd', 'rec'].includes(expr.stat) ? 'number' : 'finite';
      // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：'concat'（文本拼接）输出一段文本，其余与今天一致。
      case 'binary': return expr.operator === 'concat' ? 'text' : comparison.has(expr.operator) ? 'boolean' : 'number';
      case 'not': return 'boolean';
      case 'length': case 'random': case 'rollDie': case 'reserveLayers': return 'finite';
      case 'list': return 'list';
      case 'at': {
        const index = expr.index.op === 'literal' && typeof expr.index.value === 'number' ? expr.index.value : undefined;
        if (expr.list.op === 'context') return listItemKinds[expr.list.key] ?? 'unknown';
        if (index !== undefined && expr.list.op === 'list' && expr.list.items[index]) return kind(expr.list.items[index]);
        if (index !== undefined && expr.list.op === 'literal' && Array.isArray(expr.list.value) && index in expr.list.value) return literalKind(expr.list.value[index]);
        return 'unknown';
      }
      case 'memory': case 'variable': return 'unknown';
    }
  }
  walkEffectNodes(body, (node, path) => {
    const requireInput = (name: string, value: Expr, required: Requirement) => {
      const actual = kind(value);
      if (actual === 'unknown' || matching[required].includes(actual)) return;
      fail(value.id ? value : node, [...path, name], t('enginegraph.11149', { p0: labels[required] }));
    };
    switch (node.op) {
      case 'context': {
        if (!acceptsEffectContext(node.key, definition, hook)) {
          fail(node, path, t('enginegraph.11120', { p0: effectContextLabel(node.key, hook, definition.kind === 'card' ? definition.cardType : undefined) }));
        }
        break;
      }
      case 'binary':
        // FB-067：'concat' 两个输入收任意值（按界面显示读法转文本），不进这条数值检查；其余照旧。
        if (numericOperators.has(node.operator)) {
          requireInput('left', node.left, 'number');
          requireInput('right', node.right, 'number');
        }
        break;
      case 'random':
        requireInput('min', node.min, 'finite');
        requireInput('max', node.max, 'finite');
        break;
      case 'length': case 'at':
        requireInput('list', node.list, 'list');
        if (node.op === 'at') requireInput('index', node.index, 'finite');
        break;
      case 'forEach': requireInput('list', node.list, 'list'); break;
      case 'choose': {
        requireInput('options', node.options, 'list');
        const options = node.options;
        const entries: readonly Expr[] | undefined = options.op === 'list' ? options.items
          : options.op === 'literal' && Array.isArray(options.value) ? options.value.map(value => ({ op: 'literal', value }) as const)
          : undefined;
        if (entries) {
          if (!entries.length) fail(node, path, t('engine.input_choices_empty'));
          const nested = entries.findIndex(entry => kind(entry) === 'list');
          if (nested >= 0) {
            const entry = entries[nested];
            fail(entry.id ? entry : node, [...path, 'options', 'items', nested], t('engine.input_choices_nested_list'));
          }
        }
        break;
      }
      case 'passiveModifier':
        if (node.target && node.target !== 'all') requireInput('target', node.target, 'unit');
        requireInput('amount', node.amount, 'finite');
        break;
      // FB-058：「属性固定」的输入要求与常驻属性修正完全一样（收件人可是单位、固定数值必须有限），
      // 区别只在结算位置：固定值不参与加减，直接顶掉那笔合计（见 shared/statFixes.ts）。
      case 'fixStat':
        if (node.target && node.target !== 'all') requireInput('target', node.target, 'unit');
        requireInput('amount', node.amount, 'finite');
        break;
      // FB-131：「伤害调整」同一族（收件人可是单位、数值必须有限）；方向 / 运算 / 范围
      // 都写死在节点属性里，没有端口可查（见 shared/damageRules.ts）。
      case 'adjustDamage':
        if (node.target && node.target !== 'all') requireInput('target', node.target, 'unit');
        requireInput('amount', node.amount, 'finite');
        break;
      case 'grantReserve':
        requireInput('target', node.target, 'unit');
        requireInput('duration', node.duration, 'duration');
        requireInput('layers', node.layers, 'finite');
        break;
      case 'consumeReserve':
        requireInput('target', node.target, 'unit');
        requireInput('amount', node.amount, 'finite');
        break;
      case 'read': case 'rollDie': case 'endReserve': case 'reserveLayers': case 'knockOut':
        requireInput('target', node.target, 'unit');
        break;
      case 'battle':
        if (selfKind === 'npc') fail(node, path, t('engine.input_battle_needs_player'));
        requireInput('target', node.target, 'unit');
        break;
      case 'transferCard':
        if (selfKind === 'npc') fail(node, path, t('engine.input_transfer_needs_player'));
        requireInput('target', node.target, 'player');
        requireInput('card', node.card, 'cardUid');
        break;
      case 'change':
        requireInput('target', node.target, node.stat === 'wins' ? 'player' : 'unit');
        requireInput('amount', node.amount, node.stat === 'hp' || node.stat === 'stars' ? 'number' : 'finite');
        break;
      case 'heal': case 'damage':
        requireInput('target', node.target, 'unit');
        requireInput('amount', node.amount, 'number');
        break;
      case 'revive':
        requireInput('target', node.target, 'player');
        requireInput('hp', node.hp, 'number');
        break;
      case 'draw': case 'discard':
        requireInput('target', node.target, 'player');
        requireInput('count', node.count, 'finite');
        break;
      case 'giveCard': requireInput('target', node.target, 'player'); break;
      case 'move':
        requireInput('target', node.target, 'player');
        requireInput('panel', node.panel, 'panel');
        break;
      case 'panel': requireInput('panel', node.panel, 'panel'); break;
      case 'repeat': requireInput('count', node.count, 'finite'); break;
    }
  });
}
