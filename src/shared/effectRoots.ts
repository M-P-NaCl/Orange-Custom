import type { CardType, Definition, Expr, Hook, PassiveEffect, PassiveTarget, Statement } from './types';
import { walkEffectNodes } from './effectNodes';
import { EffectLocationError, type EffectPath } from './effectErrors';
import { validateEffectInputs } from './effectInputs';

// FB-020：六个在手记录事件（卡片在自己手牌期间监听；执行时只允许记录 / 标记 / 日志类操作）。
export const handTriggerHooks = ['onHandTookDamage', 'onHandDealtDamage', 'onHandDrewCard', 'onHandBattleWon', 'onHandBattleLost', 'onHandTurnEnded'] as const;
export type HandTriggerHook = typeof handTriggerHooks[number];
export function isHandTriggerHook(hook: Hook): hook is HandTriggerHook { return (handTriggerHooks as readonly string[]).includes(hook); }

export function effectRoots(definition: Definition) {
  const sustainedCard = definition.kind === 'card' && (definition.cardType === 'gift' || definition.cardType === 'banner');
  return {
    activation: definition.kind === 'card',
    event: definition.kind !== 'card' || sustainedCard,
    // FB-020：在手记录事件对所有卡片开放（普通卡正是这条反馈要补的口子）。
    handEvent: definition.kind === 'card',
    passive: definition.kind === 'character' || definition.kind === 'reserve' || sustainedCard,
  };
}

export function cardActivationLabel(cardType?: CardType) {
  return cardType === 'trap' ? '有玩家踩中此陷阱时' : '使用此卡时';
}

export function hasOwnTurn(definition: Definition) {
  return definition.kind !== 'map' && (definition.kind !== 'character' || definition.role === 'player');
}

export function acceptsEffectHook(definition: Definition, hook: Hook) {
  const roots = effectRoots(definition);
  if (isHandTriggerHook(hook)) return roots.handEvent;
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
      throw new EffectLocationError(passive ? '此节点不能用于「常驻生效」' : '「常驻修正」节点只能用于「常驻生效」', {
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
      throw new EffectLocationError('此作品没有自己的回合，请选择「不限回合」', {
        definitionId: definition.id, blockId: script.id, path: ['scripts', index],
      });
    }
    validateEffectInputs(definition, script.body, ['scripts', index, 'body'], script.event);
  });
  if (definition.passiveEffect) validateEffectInputs(definition, definition.passiveEffect.body, ['passiveEffect', 'body']);
}
