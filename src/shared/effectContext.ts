import { EVENT_FIELD_LABELS } from './labels';
import type { CardType, Definition, EventField, Expr, Hook } from './types';

export const commonContexts = { self: '效果拥有者', chapter: '当前轮次', players: '所有玩家列表', opponents: '其他玩家列表', panels: '所有格子 ID 列表', hand: '效果拥有者的手牌 ID 列表' };
export const contexts = { ...commonContexts, battleOpponent: '效果拥有者的战斗对手', amount: '事件数值', panel: '触发格子 ID', ...EVENT_FIELD_LABELS };

export type ContextKey = Extract<Expr, { op: 'context' }>['key'];
export type EventParameter = readonly [EventField | 'panel' | 'amount', string];
const cardParameters = [
  ['eventCard', '本次涉及的卡片作品 ID'],
  ['eventCardUid', '本次涉及的卡片实例 ID'],
] as const;
const trapParameters = [
  ['eventActor', '放置这张陷阱的单位'],
  ['eventTarget', '踩中这张陷阱的单位'],
  ['panel', '陷阱被踩中的格子'],
  ...cardParameters,
] as const;
const eventParameters: Record<Hook, readonly EventParameter[]> = {
  onPlay: [
    ['eventActor', '使用此卡的玩家'],
    ['eventCard', '此卡的作品 ID'],
    ['eventCardUid', '此卡的实例 ID'],
  ],
  chapterStart: [],
  chapterEnd: [],
  turnStart: [['eventActor', '刚开始回合的玩家']],
  turnEnd: [['eventActor', '刚结束回合的玩家']],
  onDraw: [
    ['eventActor', '执行抽牌操作的单位'],
    ['eventTarget', '把抽出的牌收入手牌的单位'],
    ...cardParameters,
  ],
  onTake: [
    ['eventActor', '执行抽牌、取牌、给卡或拾取的单位'],
    ['eventTarget', '获得卡片的玩家'],
    ...cardParameters,
    ['eventMethod', '抽牌、取牌、生成、转交或拾取'],
  ],
  onDiscard: [
    ['eventActor', '执行弃牌操作的单位'],
    ['eventTarget', '从手牌中弃掉卡片的玩家'],
    ...cardParameters,
  ],
  beforeMove: [
    ['eventActor', '准备掷骰移动的单位'],
    ['eventFromPanel', '移动开始前所在的格子'],
  ],  afterMove: [
    ['eventActor', '执行移动操作的单位'],
    ['eventTarget', '本次被移动的玩家'],
    ['panel', '移动结算后的落点格子'],
    ['eventFromPanel', '本次移动的起点格子'],
    ['eventMethod', '正常移动或节点移动'],
  ],
  onLand: [
    ['eventActor', '结束移动并停在格子上的单位'],
    ['panel', '该单位停下的格子'],
  ],
  beforeBattle: [
    ['eventActor', '发起这场战斗的单位'],
    ['eventTarget', '在这场战斗中被挑战的单位'],
  ],
  afterBattle: [
    ['eventActor', '这场战斗最初的发起者'],
    ['eventTarget', '这场战斗最初被挑战的单位'],
    ['eventWinner', '唯一存活的参战单位，无胜者时为空'],
  ],
  onDamage: [
    ['eventActor', '造成这次伤害的单位'],
    ['eventTarget', '承受这次伤害的单位'],
    ['amount', '实际扣除的生命'],
    ['eventHp', '扣血后剩余的生命'],
  ],
  onKO: [
    ['eventActor', '造成这次倒地的单位'],
    ['eventTarget', '这次倒地的单位'],
    ['eventHp', '倒地后的生命'],
  ],
  onRecover: [
    ['eventActor', '投掷恢复骰或执行复活节点的单位'],
    ['eventTarget', '从倒地状态恢复的单位'],
    ['eventHp', '复活后的生命'],
    ['eventMethod', '恢复掷骰或节点复活'],
  ],
  onNorma: [
    ['eventActor', '达成 Norma 并升级的玩家'],
    ['eventLevel', '升级后的等级'],
    ['eventMethod', '以星星或胜利数达成'],
  ],
  onCardPlayed: [
    ['eventActor', '用卡或放置陷阱的玩家'],
    ['eventCard', '本次使用的卡片作品 ID'],
    ['eventCardUid', '本次使用的卡片实例 ID'],
  ],
  onTrap: [
    ['eventActor', '本次实际踩中并触发陷阱的玩家'],
    ['eventTrapOwner', '本次被触发的陷阱的放置者'],
    ['panel', '本次陷阱被触发的格子'],
    ['eventCard', '本次触发的陷阱卡作品 ID'],
    ['eventCardUid', '本次触发的陷阱卡实例 ID'],
  ],
  onEffectRoll: [
    ['eventActor', '投掷这次骰子的单位'],
    ['eventTarget', '战斗掷骰时为掷骰者的对手，否则为空文本'],
    ['amount', '修正前的骰点总和'],
    ['eventRollTotal', '应用修正后的总点数'],
    ['eventDiceCount', '本次投掷的骰子枚数'],
    ['eventMethod', '移动、战斗、恢复、格子或节点掷骰'],
  ],
  // FB-020：在手记录事件的入口参数（拥有者即记录者本人，卡片参数是这张在手卡）。
  onHandTookDamage: [
    ['amount', '本次实际扣除的生命'],
    ['eventHp', '扣血后剩余的生命'],
    ...cardParameters,
  ],
  onHandDealtDamage: [
    ['amount', '本次实际扣除的生命'],
    ...cardParameters,
  ],
  onHandDrewCard: cardParameters,
  onHandBattleWon: [
    ['eventTarget', '这场战斗的对手'],
    ...cardParameters,
  ],
  onHandBattleLost: [
    ['eventTarget', '这场战斗的对手'],
    ...cardParameters,
  ],
  onHandTurnEnded: [
    ['eventActor', '刚结束回合的玩家'],
    ...cardParameters,
  ],
};
const eventOptionLabels: Partial<Record<Hook | 'trap' | 'battleCard', Partial<Record<keyof typeof contexts, string>>>> = {
  battleCard: { eventTarget: '用卡者的战斗对手' },
  trap: { eventActor: '陷阱放置者', eventTarget: '踩中陷阱的单位', panel: '陷阱格子 ID' },
  onCardPlayed: { eventActor: '用卡或放置陷阱的玩家' },
  onTrap: { eventActor: '陷阱触发者', panel: '陷阱格子 ID' },
  onTake: { eventActor: '获得卡片的操作者', eventTarget: '收卡者', eventMethod: '获得方式' },
  onDamage: { eventActor: '伤害来源', eventTarget: '受伤单位', amount: '实际扣除的生命', eventHp: '扣血后生命' },
  onRecover: { eventTarget: '复活单位', eventHp: '复活后生命', eventMethod: '复活方式' },
  afterMove: { panel: '落点格子 ID', eventMethod: '移动方式' },
  onLand: { panel: '落点格子 ID' },
  onNorma: { eventMethod: 'Norma 达成方式' },
  onEffectRoll: { eventActor: '掷骰者', eventTarget: '掷骰者的战斗对手', amount: '修正前骰点', eventMethod: '掷骰方式' },
};

export function effectEventParameters(hook: Hook, cardType?: CardType): readonly EventParameter[] {
  if (hook === 'onPlay' && cardType === 'trap') return trapParameters;
  if (hook === 'onPlay' && cardType === 'battle') {
    return [...eventParameters.onPlay, ['eventTarget', '用卡者在这场战斗中的对手']];
  }
  return eventParameters[hook];
}

export function effectContextLabel(key: ContextKey, hook?: Hook, cardType?: CardType) {
  if (key === 'layers') return '当前储备效果实例的层数';
  const variant = hook === 'onPlay' && cardType === 'trap' ? 'trap'
    : hook === 'onPlay' && cardType === 'battle' ? 'battleCard' : hook;
  return (variant && eventOptionLabels[variant]?.[key]) ?? contexts[key];
}

const battleResponses = new Set<Hook>([
  'beforeBattle', 'afterBattle', 'onDamage', 'onKO', 'onRecover', 'onDraw', 'onTake', 'onDiscard',
  'afterMove', 'onCardPlayed', 'onEffectRoll',
]);

export function allowsBattleOpponent(hook?: Hook, cardType?: CardType) {
  return hook === 'onPlay' ? cardType === 'battle' : !!hook && battleResponses.has(hook);
}

export function acceptsEffectContext(key: ContextKey, definition: Definition, hook?: Hook) {
  const cardType = definition.kind === 'card' ? definition.cardType : undefined;
  if (key === 'layers') return definition.kind === 'reserve';
  if (key === 'battleOpponent') return allowsBattleOpponent(hook, cardType);
  return Object.hasOwn(commonContexts, key) || !!hook && effectEventParameters(hook, cardType).some(([parameter]) => parameter === key);
}
