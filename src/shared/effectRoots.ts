import type { CardType, Definition, Expr, Hook, PassiveEffect, PassiveTarget, Statement } from './types';
import { t } from './text';
import { walkEffectNodes } from './effectNodes';
import { EffectLocationError, type EffectPath } from './effectErrors';
import { validateEffectInputs } from './effectInputs';

export function effectRoots(definition: Definition) {
  const sustainedCard = definition.kind === 'card' && (definition.cardType === 'gift' || definition.cardType === 'banner');
  return {
    activation: definition.kind === 'card',
    // FB-020（第三轮返工）：标准事件入口对所有作品开放。普通卡片的事件图只在手牌期间以「只读记录」模式
    // 执行（写卡片实例记录 / 设置标记 / 日志，不能改变游戏状态），GIFT / BANNER 与其余作品照常全功率。
    event: true,
    passive: definition.kind === 'character' || definition.kind === 'reserve' || sustainedCard,
  };
}

/** FB-020：该作品的标准事件订阅是否为「在手只读记录」模式（普通卡片，非 GIFT / BANNER）。 */
export function isRecordOnlyCard(definition: Definition) {
  return definition.kind === 'card' && definition.cardType !== 'gift' && definition.cardType !== 'banner';
}

// FB-024：只在「常驻生效」图里有意义的专用节点（执行时要求常驻上下文，放进事件 / 子图必然报错）。
// 注意不能用 spec.passive 判定——「保存值」等共享节点同样带 passive 标记但两类图都可用。
export const passiveOnlyNodeTypes = ['action:passiveModifier', 'action:restrictDiceFaces'];

export function cardActivationLabel(cardType?: CardType) {
  return cardType === 'trap' ? t('engine.plain_12') : t('engine.plain_13');
}

export function hasOwnTurn(definition: Definition) {
  return definition.kind !== 'map' && (definition.kind !== 'character' || definition.role === 'player');
}

export function acceptsEffectHook(definition: Definition, hook: Hook) {
  const roots = effectRoots(definition);
  return hook === 'onPlay' ? roots.activation : roots.event;
}

export const passiveStats = ['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses', 'diceCount', 'diceMultiply', 'diceFaces'] as const;

export function passiveRecipient(target?: PassiveTarget): Expr | 'all' {
  if (target?.kind === 'all') return 'all';
  if (target?.kind === 'seat') return {
    op: 'at', list: { op: 'context', key: 'players' }, index: { op: 'literal', value: target.seat - 1 },
  };
  return { op: 'context', key: 'self' };
}

export function passiveProgram(definition: Definition): PassiveEffect | undefined {
  if (definition.passiveEffect) {
    const { target, body, id } = definition.passiveEffect;
    if (!target) return definition.passiveEffect;
    const upgraded = structuredClone(body);
    walkEffectNodes(upgraded, node => {
      if (node.op === 'passiveModifier') node.target ??= passiveRecipient(target);
    });
    return { body: upgraded, id };
  }
  if (!definition.passive && !definition.passiveTarget) return;
  const body: Statement[] = passiveStats.flatMap(stat => {
    const value = definition.passive?.[stat];
    return value ? [{ op: 'passiveModifier', stat, amount: { op: 'literal', value }, target: passiveRecipient(definition.passiveTarget) }] : [];
  });
  return { body };
}

const passiveOps = new Set([
  'graph',
  'passiveModifier', 'restrictDiceFaces', 'set', 'if', 'repeat', 'while', 'forEach',
  'literal', 'variable', 'memory', 'read', 'context', 'binary', 'not', 'reserveLayers', 'list', 'length', 'at',
]);
const passiveContexts = new Set(['self', 'chapter', 'players', 'opponents', 'panels', 'hand', 'layers']);

export function acceptsPassiveNode(node: Statement | Expr) {
  return passiveOps.has(node.op) && (node.op !== 'context' || passiveContexts.has(node.key));
}

export function validateEffectPlacement(definition: Pick<Definition, 'id' | 'scripts' | 'passiveEffect'>) {
  function check(body: Statement[], parentPath: EffectPath, passive: boolean) {
    walkEffectNodes(body, (node, path) => {
      if (passive ? acceptsPassiveNode(node) : node.op !== 'passiveModifier') return;
      throw new EffectLocationError(passive ? t('engine.plain_14') : t('engine.plain_15'), {
        definitionId: definition.id, blockId: node.id, path: [...parentPath, ...path],
      });
    });
  }
  definition.scripts.forEach((script, index) => check(script.body, ['scripts', index, 'body'], false));
  if (definition.passiveEffect) check(definition.passiveEffect.body, ['passiveEffect', 'body'], true);
}

export function validateEffectRoots(definition: Definition) {
  const roots = effectRoots(definition);
  const index = definition.scripts.findIndex(script => !acceptsEffectHook(definition, script.event));
  if (index >= 0) {
    throw new EffectLocationError(`「${definition.name}」包含此作品类型不允许的效果入口，请在节点页移除。`, {
      definitionId: definition.id, blockId: definition.scripts[index].id, path: ['scripts', index],
    });
  }
  if (!roots.passive && (definition.passiveEffect || definition.passive || definition.passiveTarget)) {
    throw new EffectLocationError(`「${definition.name}」不支持常驻效果，请在节点页移除常驻节点。`, {
      definitionId: definition.id, blockId: definition.passiveEffect?.id, path: [definition.passiveEffect ? 'passiveEffect' : 'passive'],
    });
  }
  validateEffectProgram(definition);
  if (definition.kind === 'card') for (const reserve of definition.inlineReserves ?? []) validateEffectRoots(reserve);
}

export function validateEffectProgram(definition: Definition) {
  validateEffectPlacement(definition);
  definition.scripts.forEach((script, index) => {
    if (script.turnScope === 'self' && !hasOwnTurn(definition)) {
      throw new EffectLocationError(t('engine.plain_16'), {
        definitionId: definition.id, blockId: script.id, path: ['scripts', index],
      });
    }
    validateEffectInputs(definition, script.body, ['scripts', index, 'body'], script.event);
  });
  if (definition.passiveEffect) validateEffectInputs(definition, definition.passiveEffect.body, ['passiveEffect', 'body']);
}
