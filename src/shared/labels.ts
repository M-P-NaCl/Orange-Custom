import type { CardDefinition, CardType, CharacterDefinition, ContentKind, EventField, FieldEvent, Hook, PanelType, PassiveTarget } from './types';
export const EVENT_FIELD_LABELS: Record<EventField, string> = {
  eventActor: '事件操作者', eventTarget: '事件作用对象',
  eventCard: '事件卡片 ID', eventCardUid: '事件卡片实例 ID',
  eventFromPanel: '移动起点格子 ID', eventWinner: '战斗胜者', eventTrapOwner: '陷阱放置者',
  eventMethod: '事件方式', eventHp: '结算后生命',
  eventLevel: '完成 Norma 后的等级', eventRollTotal: '修正后骰点', eventDiceCount: '骰子数量',
};
export const CARD_LABELS: Record<CardType, string> = { boost: '增益', battle: '战斗', trap: '陷阱', event: '事件', gift: '礼物', banner: '旗帜' };
/** FB-027：卡片选择弹窗里每个卡面下方的来源标签（引擎只下发区域代码，文案集中在这里）。 */
export const CARD_ZONE_LABELS: Record<import('./types').CardZone, string> = {
  ownHand: '手牌', otherHand: '其它玩家手牌', deck: '卡组', discard: '弃牌堆',
  trap: '陷阱', banner: '旗帜', playing: '正在使用', definition: '卡片定义',
};
export function cardTypeLabel({ cardType, hyper }: Pick<CardDefinition, 'cardType' | 'hyper'>) {
  return hyper ? `Hyper · ${CARD_LABELS[cardType]}` : CARD_LABELS[cardType];
}
export const CONTENT_KIND_LABELS: Record<ContentKind, string> = { card: '卡片', character: '角色', map: '地图', reserve: '储备效果' };
export const CHARACTER_ROLE_LABELS: Record<CharacterDefinition['role'], string> = { player: '玩家角色', wild: '野怪', boss: 'Boss' };
/** Label used when a link or list entry names another work. */
export function contentWorkLabel(definition: { kind: ContentKind; role?: CharacterDefinition['role'] }) {
  return definition.kind === 'character' && definition.role ? CHARACTER_ROLE_LABELS[definition.role] : CONTENT_KIND_LABELS[definition.kind];
}
export const PANEL_LABELS: Record<PanelType, string> = { neutral: '空白', bonus: '奖励', drop: '损失', draw: '抽卡', warp: '传送', encounter: '遭遇', home: '家园', boss: 'Boss', move: '再移动', moveBonus: '奖励移动', moveDrop: '损失移动', slide: '滑行', ice: '冰面', warpMove: '传送移动', warpNode: '传送节点', goo: '黏液', heal: '治疗', damage: '伤害' };
export const HOOK_LABELS: Record<Hook, string> = {
  onPlay: '使用此卡或踩中此陷阱时',
  chapterStart: '轮次开始时', chapterEnd: '轮次结束时',
  turnStart: '有玩家开始回合时', turnEnd: '有玩家结束回合时',
  onDraw: '有玩家抽牌后', onTake: '有玩家获得卡片后', onDiscard: '有玩家弃掉手牌后',
  beforeMove: '玩家选择前进、掷骰前', afterMove: '有玩家移动结算后', onLand: '有玩家停格时',
  beforeBattle: '战斗开始时', afterBattle: '战斗结束时',
  onDamage: '有单位受到伤害后', onKO: '有单位倒地后', onRecover: '有玩家复活后',
  onNorma: '有玩家达成 Norma 并升级后', onCardPlayed: '有玩家用卡或放置陷阱后',
  onTrap: '有玩家踩中陷阱后', onEffectRoll: '有单位掷骰后',
};
export const FIELD_LABELS: Record<FieldEvent, string> = { regeneration: '再生', charity: '慈善', randomWarp: '随机传送', miracle: '奇迹', airRaid: '空袭', battlefield: '战场', mineLayer: '布雷', sprint: '疾行', homeRoulette: '家园轮换', freeze: '冰冻', goo: '黏液', amplify: '强化', backtrack: '逆行', bomber: '炸弹', confusion: '混乱', mystery: '神秘', treasure: '宝藏', spores: '孢子' };
export const STAT_LABELS: Record<string, string> = { hp: '生命', maxHp: '生命上限', stars: '星星', wins: '胜利数', atk: '攻击', def: '防御', evd: '闪避', rec: '恢复', handKeep: '手牌上限', cardUses: '可用卡片次数', diceCount: '骰子数量增加', diceMultiply: '骰子数量倍率', diceFaces: '可投点数限定', level: '等级', position: '所在格子', handSize: '手牌数', move: '移动' };
// FB-021：骰子常驻修正可勾选的投骰场合；不勾选任何一项＝所有场合通用。
export const DICE_PURPOSES = ['格子', '移动', '攻击', '防御', '闪避', '复活', '卡片效果'] as const;
export const SEAT_COLORS = ['#e98349', '#608db1', '#6e9c78', '#bb85aa', '#ccab4c', '#7d83bd', '#52a9a1', '#b37965'];
export const TURN_SCOPE_LABELS = { all: '不限回合', others: '仅其他玩家回合', self: '仅拥有者回合' };
export const RESPONSE_EVENT_LABELS = Object.fromEntries(
  Object.entries(HOOK_LABELS).filter(([hook]) => hook !== 'onPlay'),
) as Record<Exclude<Hook, 'onPlay'>, string>;
export const DURATION_LABELS = { turn: '自身回合', chapter: '轮次', battle: '战斗' };
export const PASSIVE_TARGET_LABELS = { self: '使用者', all: '所有玩家', seat: '特定玩家' };
export function passiveTargetLabel(target?: PassiveTarget) {
  return target?.kind === 'seat' ? `第 ${target.seat} 席玩家` : PASSIVE_TARGET_LABELS[target?.kind ?? 'self'];
}
