import type { CardType, Definition, Expr, Hook, PassiveEffect, PassiveTarget, Script, Statement } from './types';
import { t } from './text';
import { walkEffectNodes } from './effectNodes';
import { EffectLocationError, type EffectPath } from './effectErrors';
import { validateEffectInputs } from './effectInputs';
import { inlineReservesOf } from './inlineReserves';
import { nodeMetadata } from './graph/catalogMetadata';
import type { EffectGraph, GraphTriggerLocation } from './graph/types';

export function effectRoots(definition: Definition) {
  const sustainedCard = definition.kind === 'card' && (definition.cardType === 'gift' || definition.cardType === 'banner' || definition.cardType === 'field');
  return {
    activation: definition.kind === 'card' || definition.kind === 'active',
    // FB-020（第三轮返工）：标准事件入口对所有作品开放。普通卡片的事件图只在手牌期间以「只读记录」模式
    // 执行（写卡片实例记录 / 设置标记 / 日志，不能改变游戏状态），GIFT / BANNER 与其余作品照常全功率。
    event: definition.kind !== 'subgraph',
    passive: definition.kind === 'character' || (definition.kind === 'reserve' || definition.kind === 'global') || sustainedCard,
  };
}

/** FB-020：该作品的标准事件订阅是否为「在手只读记录」模式（普通卡片，非 GIFT / BANNER / FIELD）。 */
export function isRecordOnlyCard(definition: Definition) {
  return definition.kind === 'card' && definition.cardType !== 'gift' && definition.cardType !== 'banner' && definition.cardType !== 'field';
}

/** 旧图没有该字段时一律按“场上”处理，保持既有作品行为。 */
export function graphTriggerLocation(graph?: EffectGraph): GraphTriggerLocation {
  return graph?.triggerLocation ?? 'field';
}

export function supportsGraphTriggerLocation(definition: Definition) {
  return definition.kind === 'card' && (definition.cardType === 'banner' || definition.cardType === 'field');
}

export function allowsMultipleEventGraphs(definition: Definition, hook: Hook) {
  return !!hook && supportsGraphTriggerLocation(definition) && hook !== 'onPlay' && hook !== 'onAcquire';
}

export function eventGraphsForHook(definition: Definition, hook: Hook): EffectGraph[] {
  return definition.effectGraph?.graphs.filter(graph => graph.kind === 'event' && graph.hook === hook) ?? [];
}

export function eventGraphForScript(definition: Definition, script: Script): EffectGraph | undefined {
  const graphs = eventGraphsForHook(definition, script.event);
  const graphId = script.body.find((node): node is Extract<Statement, { op: 'graph' }> => node.op === 'graph')?.graphId;
  return graphs.find(graph => graph.id === script.id || graph.id === graphId || graph.nodes.some(node => node.id === script.id)) ?? graphs[0];
}

/**
 * DEV-75（真人 11-19 02:18）：这件作品的这个事件入口是否按「只读记录」执行。
 * 口径与普通卡片那条一致（只能写卡片记录 / 设置手牌标记 / 日志 / 弹窗提示），但多覆盖一种情形：
 * **手牌里的 BANNER 订阅「获得此卡时」也只读**。FB-062 定的是「还没插到地图上的旗子不能在手心里改血、
 * 扣星、移动」，而真人这一波要的是「获得此卡时能即时把标记写好」——标记与记录本来就是只读那一档的东西，
 * 所以这里给旗帜卡开的只是「能听见、只能记」，不是全功率。GIFT 照旧全功率，onPlay 照旧全功率。
 * 编译器（shared/graph/compiler.ts）、共享子图调用检查（shared/graph/sharedSubgraphs.ts）与引擎派发
 * （engine/effects.ts 的 listeners）三处都读这一条判定，免得界面放行、跑起来才报错。
 */
export function isRecordOnlyEvent(definition: Definition, hook?: Hook, graph?: EffectGraph) {
  if (!hook || hook === 'onPlay') return false;
  if (isRecordOnlyCard(definition)) return true;
  if (!supportsGraphTriggerLocation(definition)) return false;
  // onAcquire 是既有的卡片专属只读入口，不因新的位置设置改变。
  if (hook === 'onAcquire') return true;
  // 标准事件图可分别选择手牌只读记录或场上全功率响应；缺字段按场上。
  return graphTriggerLocation(graph) === 'hand';
}

// FB-024：只在「常驻生效」图里有意义的专用节点（执行时要求常驻上下文，放进事件 / 子图必然报错）。
// 注意不能用 spec.passive 判定——「保存值」等共享节点同样带 passive 标记但两类图都可用。
export const passiveOnlyNodeTypes = nodeMetadata.filter(item => item.identity === 'passive').map(item => item.type);

export function cardActivationLabel(cardType?: CardType) {
  return cardType === 'trap' ? t('engine.plain_12') : cardType === 'field' ? t('engine.plain_13_field') : t('engine.plain_13');
}

export function hasOwnTurn(definition: Definition) {
  return definition.kind !== 'global' && definition.kind !== 'map' && (definition.kind !== 'character' || definition.role === 'player');
}

export function acceptsEffectHook(definition: Definition, hook: Hook) {
  // DEV-75：「获得此卡时」绑的是这一张卡片实例（引擎派发时按实例 ID 筛，见 engine/effects.ts 的 listeners），
  // 所以只有**卡片本体**能订阅：角色、地图、独立储备效果与卡内储备都没有「这张卡」可绑——
  // 卡内储备那份实例是发给玩家的，不随这张卡走。
  if (hook === 'onAcquire') return definition.kind === 'card';
  // DEV-133（真人 2026-11-30）：「获得此效果时」绑的是**刚被授予的那一份储备实例**（引擎派发时按实例 ID 筛，
  // 见 engine/effects.ts 的 listeners），所以只有储备效果本体能订阅。独立储备与卡内储备都是 `kind === 'reserve'`，
  // 两边同一条口径；卡片、角色与地图身上没有「这一份效果」，下拉里根本不列这一条。
  if (hook === 'onReserveGain') return (definition.kind === 'reserve' || definition.kind === 'global');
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
      // FB-056：两条新常驻语句同样吃这份「收件人」默认值，作者不用在节点上再连一遍「获取属性 → 玩家」。
      // FB-058：「属性固定」也走这一条——它的作用范围就该和常驻属性修正一致，收件人口径不能另立一套。
      if (node.op === 'passiveModifier' || node.op === 'restrictCardUse' || node.op === 'adjustCardCost' || node.op === 'fixStat' || node.op === 'adjustDamage') node.target ??= passiveRecipient(target);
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
  'passiveModifier', 'restrictDiceFaces', 'restrictCardUse', 'adjustCardCost', 'fixStat', 'adjustDamage', 'set', 'if', 'repeat', 'while', 'forEach',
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
    throw new EffectLocationError(t('roomx.5269', { p0: definition.name }), {
      definitionId: definition.id, blockId: definition.scripts[index].id, path: ['scripts', index],
    });
  }
  if (!roots.passive && (definition.passiveEffect || definition.passive || definition.passiveTarget)) {
    throw new EffectLocationError(t('roomx.5270', { p0: definition.name }), {
      definitionId: definition.id, blockId: definition.passiveEffect?.id, path: [definition.passiveEffect ? 'passiveEffect' : 'passive'],
    });
  }
  validateEffectProgram(definition);
  // FB-054：卡内储备这个容器卡片与角色都有，内层那一份的事件入口与常驻入口同样要校验。
  for (const reserve of inlineReservesOf(definition)) validateEffectRoots(reserve);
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
