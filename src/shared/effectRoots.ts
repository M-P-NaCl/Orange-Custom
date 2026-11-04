import type { CardType, Definition, Hook } from './types';
import { EffectLocationError } from './effectErrors';

export function effectRoots(definition: Definition) {
  const sustainedCard = definition.kind === 'card' && (definition.cardType === 'gift' || definition.cardType === 'banner');
  return {
    activation: definition.kind === 'card',
    event: definition.kind !== 'card' || sustainedCard,
    passive: definition.kind === 'character' || definition.kind === 'reserve' || sustainedCard,
  };
}

export function cardActivationLabel(cardType?: CardType) {
  return cardType === 'trap' ? '触发此陷阱时' : '使用此卡时';
}

export function acceptsEffectHook(definition: Definition, hook: Hook) {
  const roots = effectRoots(definition);
  return hook === 'onPlay' ? roots.activation : roots.event;
}

export function validateEffectRoots(definition: Definition) {
  const roots = effectRoots(definition);
  const index = definition.scripts.findIndex(script => !acceptsEffectHook(definition, script.event));
  if (index >= 0) {
    throw new EffectLocationError(`「${definition.name}」包含此作品类型不允许的效果入口，请在积木页移除。`, {
      definitionId: definition.id, blockId: definition.scripts[index].id, path: ['scripts', index],
    });
  }
  if (!roots.passive && (definition.passive || definition.passiveTarget)) {
    throw new EffectLocationError(`「${definition.name}」不支持常驻效果，请在积木页移除常驻积木。`, {
      definitionId: definition.id, path: ['passive'],
    });
  }
  if (definition.kind === 'card') for (const reserve of definition.inlineReserves ?? []) validateEffectRoots(reserve);
}
