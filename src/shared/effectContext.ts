import { EVENT_FIELD_LABELS } from './labels';
import { t } from './text';
import type { CardType, Definition, EventField, Expr, Hook } from './types';

export const commonContexts = { self: t('graph.context.self'), chapter: t('graph.context.chapter'), players: t('graph.context.players'), opponents: t('graph.context.opponents'), panels: t('graph.context.panels'), hand: t('graph.context.hand') };
export const contexts = { ...commonContexts, battleOpponent: t('graph.context.battle_opponent'), amount: t('graph.context.amount'), panel: t('graph.context.panel'), cardInstance: t('graph.context.card_instance'), ...EVENT_FIELD_LABELS };

export type ContextKey = Extract<Expr, { op: 'context' }>['key'];
export type EventParameter = readonly [EventField | 'panel' | 'amount', string];
const cardParameters = [
  ['eventCard', t('graph.param.card_event_card')],
  ['eventCardUid', t('graph.param.card_event_card_uid')],
] as const;
const trapParameters = [
  ['eventActor', t('graph.param.trap_event_actor')],
  ['eventTarget', t('graph.param.trap_event_target')],
  ['panel', t('graph.param.trap_panel')],
  ...cardParameters,
] as const;
const eventParameters: Record<Hook, readonly EventParameter[]> = {
  onPlay: [
    ['eventActor', t('graph.param.on_play_event_actor')],
    ['eventCard', t('graph.param.on_play_event_card')],
    ['eventCardUid', t('graph.param.on_play_event_card_uid')],
  ],
  chapterStart: [],
  chapterEnd: [],
  // DEV-133（真人 2026-11-30）：「获得此效果时」——只绑定刚被授予的那一份储备实例（派发时按实例 ID 筛，
  // 见 engine/effects.ts 的 listeners），所以参数里没有「持有者」（那一定是这份效果的 `self`，
  // 入口的「自己」就是），只留授予者与「是否为层数叠加」（0 新获得一份实例／1 在已有实例上叠层刷新）。
  onReserveGain: [
    ['eventActor', t('graph.param.on_reserve_gain_event_actor')],
    ['eventStacked', t('graph.param.on_reserve_gain_event_stacked')],
  ],
  turnStart: [['eventActor', t('graph.param.turn_start_event_actor')]],
  turnEnd: [['eventActor', t('graph.param.turn_end_event_actor')]],
  onDraw: [
    ['eventActor', t('graph.param.on_draw_event_actor')],
    ['eventTarget', t('graph.param.on_draw_event_target')],
    ...cardParameters,
  ],
  // DEV-75（真人 11-19 02:18）：「获得此卡时」——只绑定被拿到手里的那一张实例，所以参数里没有「收卡者」
  // （那一定是这张卡现在的持有者，入口的「自己」就是），只留操作者与这张卡自身。
  // 卡片作品 / 实例两条沿用「使用此卡时」那两条现成词条，进手方式沿用「有玩家获得卡片后」那一条。
  onAcquire: [
    ['eventActor', t('graph.param.on_acquire_event_actor')],
    ['eventCard', t('graph.param.on_play_event_card')],
    ['eventCardUid', t('graph.param.on_play_event_card_uid')],
    ['eventMethod', t('graph.param.on_take_event_method')],
  ],
  onTake: [
    ['eventActor', t('graph.param.on_take_event_actor')],
    ['eventTarget', t('graph.param.on_take_event_target')],
    ...cardParameters,
    ['eventMethod', t('graph.param.on_take_event_method')],
  ],
  onDiscard: [
    ['eventActor', t('graph.param.on_discard_event_actor')],
    ['eventTarget', t('graph.param.on_discard_event_target')],
    ...cardParameters,
  ],
  beforeMove: [
    ['eventActor', t('graph.param.before_move_event_actor')],
    ['eventFromPanel', t('graph.param.before_move_event_from_panel')],
  ],  afterMove: [
    ['eventActor', t('graph.param.before_move_event_actor_2')],
    ['eventTarget', t('graph.param.before_move_event_target')],
    ['panel', t('graph.param.before_move_panel')],
    ['eventFromPanel', t('graph.param.before_move_event_from_panel_2')],
    ['eventMethod', t('graph.param.before_move_event_method')],
  ],
  onLand: [
    ['eventActor', t('graph.param.on_land_event_actor')],
    ['panel', t('graph.param.on_land_panel')],
  ],
  beforeBattle: [
    ['eventActor', t('graph.param.before_battle_event_actor')],
    ['eventTarget', t('graph.param.before_battle_event_target')],
  ],
  afterBattle: [
    ['eventActor', t('graph.param.after_battle_event_actor')],
    ['eventTarget', t('graph.param.after_battle_event_target')],
    ['eventWinner', t('graph.param.after_battle_event_winner')],
  ],
  onDamage: [
    ['eventActor', t('graph.param.on_damage_event_actor')],
    ['eventTarget', t('graph.param.on_damage_event_target')],
    ['amount', t('graph.param.on_damage_amount')],
    ['eventHp', t('graph.param.on_damage_event_hp')],
  ],
  onKO: [
    ['eventActor', t('graph.param.on_ko_event_actor')],
    ['eventTarget', t('graph.param.on_ko_event_target')],
    ['eventHp', t('graph.param.on_ko_event_hp')],
  ],
  onRecover: [
    ['eventActor', t('graph.param.on_recover_event_actor')],
    ['eventTarget', t('graph.param.on_recover_event_target')],
    ['eventHp', t('graph.param.on_recover_event_hp')],
    ['eventMethod', t('graph.param.on_recover_event_method')],
  ],
  onNorma: [
    ['eventActor', t('graph.param.on_norma_event_actor')],
    ['eventLevel', t('graph.param.on_norma_event_level')],
    ['eventMethod', t('graph.param.on_norma_event_method')],
  ],
  onCardPlayed: [
    ['eventActor', t('graph.param.on_card_played_event_actor')],
    ['eventCard', t('graph.param.on_card_played_event_card')],
    ['eventCardUid', t('graph.param.on_card_played_event_card_uid')],
  ],
  onTrap: [
    ['eventActor', t('graph.param.on_trap_event_actor')],
    ['eventTrapOwner', t('graph.param.on_trap_event_trap_owner')],
    ['panel', t('graph.param.on_trap_panel')],
    ['eventCard', t('graph.param.on_trap_event_card')],
    ['eventCardUid', t('graph.param.on_trap_event_card_uid')],
  ],
  onEffectRoll: [
    ['eventActor', t('graph.param.on_effect_roll_event_actor')],
    ['eventTarget', t('graph.param.on_effect_roll_event_target')],
    ['amount', t('graph.param.on_effect_roll_amount')],
    ['eventRollTotal', t('graph.param.on_effect_roll_event_roll_total')],
    ['eventDiceCount', t('graph.param.on_effect_roll_event_dice_count')],
    ['eventMethod', t('graph.param.on_effect_roll_event_method')],
  ],
  // DEV-290（真人 2026-12-30）「玩家星星变化时」：星星真正变了才登记（登记点只有 changeStars 一个漏斗）。
  // 「数量」这一颗就是那笔带符号的变化量（增加为正、减少为负），与伤害事件共用同一颗参数位。
  onStarsChange: [
    ['eventActor', t('graph.param.on_stars_change_event_actor')],
    ['amount', t('graph.param.on_stars_change_amount')],
    ['eventStars', t('graph.param.on_stars_change_event_stars')],
  ],
};
const eventOptionLabels: Partial<Record<Hook | 'trap' | 'battleCard', Partial<Record<keyof typeof contexts, string>>>> = {
  battleCard: { eventTarget: t('graph.param.battle_card_event_target') },
  trap: { eventActor: t('graph.param.trap_event_actor_2'), eventTarget: t('graph.param.trap_event_target_2'), panel: t('graph.param.trap_panel_2') },
  onCardPlayed: { eventActor: t('graph.param.on_card_played_event_actor') },
  onTrap: { eventActor: t('graph.param.on_trap_event_actor_2'), panel: t('graph.param.trap_panel_2') },
  // DEV-75：「获得此卡时」那三颗端口的名字；卡片作品 / 实例两项沿用「使用此卡时」的写法。
  onAcquire: { eventActor: t('graph.param.on_acquire_event_actor_2'), eventCard: t('graph.param.on_play_event_card'), eventCardUid: t('graph.param.on_play_event_card_uid'), eventMethod: t('graph.param.on_take_event_method_2') },
  // DEV-133：「获得此效果时」那两颗端口的名字。
  onReserveGain: { eventActor: t('graph.param.on_reserve_gain_event_actor_2'), eventStacked: t('graph.param.on_reserve_gain_event_stacked_2') },
  onTake: { eventActor: t('graph.param.on_take_event_actor_2'), eventTarget: t('graph.param.on_take_event_target_2'), eventMethod: t('graph.param.on_take_event_method_2') },
  onDamage: { eventActor: t('graph.param.on_damage_event_actor_2'), eventTarget: t('graph.param.on_damage_event_target_2'), amount: t('graph.param.on_damage_amount'), eventHp: t('graph.param.on_damage_event_hp_2') },
  onRecover: { eventTarget: t('graph.param.on_recover_event_target_2'), eventHp: t('graph.param.on_recover_event_hp_2'), eventMethod: t('graph.param.on_recover_event_method_2') },
  afterMove: { panel: t('graph.param.after_move_panel'), eventMethod: t('graph.param.after_move_event_method') },
  onLand: { panel: t('graph.param.after_move_panel') },
  onNorma: { eventMethod: t('graph.param.on_norma_event_method_2') },
  onEffectRoll: { eventActor: t('graph.param.on_effect_roll_event_actor_2'), eventTarget: t('graph.param.on_effect_roll_event_target_2'), amount: t('graph.param.on_effect_roll_amount_2'), eventMethod: t('graph.param.on_effect_roll_event_method_2') },
  // DEV-290：「玩家星星变化时」入口端口的短名（与上面参数表那三条全长措辞同义）。
  onStarsChange: { eventActor: t('graph.param.on_stars_change_event_actor_2'), amount: t('graph.param.on_stars_change_amount_2'), eventStars: t('graph.param.on_stars_change_event_stars_2') },
};

export function effectEventParameters(hook: Hook, cardType?: CardType): readonly EventParameter[] {
  if (hook === 'onPlay' && cardType === 'trap') return trapParameters;
  if (hook === 'onPlay' && cardType === 'battle') {
    return [...eventParameters.onPlay, ['eventTarget', t('graph.param.on_effect_roll_event_target_3')]];
  }
  return eventParameters[hook];
}

export function effectContextLabel(key: ContextKey, hook?: Hook, cardType?: CardType) {
  if (key === 'layers') return t('graph.param.on_effect_roll_1');
  const variant = hook === 'onPlay' && cardType === 'trap' ? 'trap'
    : hook === 'onPlay' && cardType === 'battle' ? 'battleCard' : hook;
  return (variant && eventOptionLabels[variant]?.[key]) ?? contexts[key];
}

const battleResponses = new Set<Hook>([
  'beforeBattle', 'afterBattle', 'onDamage', 'onKO', 'onRecover', 'onDraw', 'onTake', 'onDiscard',
  // DEV-290：星星变化在战斗里也会发生（击倒抢星那一笔），与伤害／倒地同档认「战斗对手」。
  'afterMove', 'onCardPlayed', 'onEffectRoll', 'onStarsChange',
]);

export function allowsBattleOpponent(hook?: Hook, cardType?: CardType) {
  return hook === 'onPlay' ? cardType === 'battle' : !!hook && battleResponses.has(hook);
}

export function acceptsEffectContext(key: ContextKey, definition: Definition, hook?: Hook) {
  const cardType = definition.kind === 'card' ? definition.cardType : undefined;
  // 「可以在战斗中使用」的非战斗卡在战斗窗口里就是当战斗卡打出，所以「使用卡片时」这一入口也认战斗那两头。
  // 新式节点图本来就能读「上下文 → 攻击者 / 防御者」（任何作品都能读，见 shared/graph/registry.ts 的 battle），
  // 这里补的是旧式语句与旧图 lowering 这一条通道：不改卡片类型，只在 onPlay 这一个入口放行。
  const playedAsBattleCard = hook === 'onPlay' && definition.kind === 'card' && !!definition.battleUsable;
  if (key === 'layers') return (definition.kind === 'reserve' || definition.kind === 'global');
  // FB-020：卡片记录图 / onPlay 用「这张卡片实例」与事件参数（如被抽到的卡实例 ID）比对相关性。
  if (key === 'cardInstance') return definition.kind === 'card';
  if (key === 'battleOpponent') return allowsBattleOpponent(hook, cardType) || playedAsBattleCard;
  return Object.hasOwn(commonContexts, key) || !!hook && (
    effectEventParameters(hook, cardType).some(([parameter]) => parameter === key)
    // 战斗卡的「使用卡片时」多出来的那一个「用卡者在这场战斗中的对手」（词表里的 eventTarget）同样放开。
    || playedAsBattleCard && key === 'eventTarget'
  );
}
