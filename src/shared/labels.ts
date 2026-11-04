import type { CardDefinition, CardType, FieldEvent, Hook, PanelType, PassiveTarget } from './types';
export const CARD_LABELS: Record<CardType, string> = { boost: '增益', battle: '战斗', trap: '陷阱', event: '事件', gift: '礼物', banner: '旗帜' };
export function cardTypeLabel({ cardType, hyper }: Pick<CardDefinition, 'cardType' | 'hyper'>) {
  return hyper ? `Hyper · ${CARD_LABELS[cardType]}` : CARD_LABELS[cardType];
}
export const PANEL_LABELS: Record<PanelType, string> = { neutral: '空白', bonus: '奖励', drop: '损失', draw: '抽卡', warp: '传送', encounter: '遭遇', home: '家园', boss: 'Boss', move: '再移动', moveBonus: '奖励移动', moveDrop: '损失移动', slide: '滑行', ice: '冰面', warpMove: '传送移动', warpNode: '传送节点', goo: '黏液', heal: '治疗', damage: '伤害' };
export const HOOK_LABELS: Record<Hook, string> = { onPlay: '使用卡片时 / 陷阱触发时', chapterStart: '章节开始时', chapterEnd: '章节结束时', turnStart: '回合开始时', turnEnd: '回合结束时', onDraw: '从牌堆顶抽牌时', onTake: '取得卡片时（非抽牌）', onDiscard: '弃牌时', beforeMove: '移动前', afterMove: '移动后', onLand: '停在格子时', beforeBattle: '战斗开始时', afterBattle: '战斗结束时', onDamage: '受到伤害时', onKO: '倒地时', onRecover: '复活时', onNorma: '完成 Norma 时', onCardPlayed: '使用任意卡片后', onTrap: '任意陷阱触发后', onEffectRoll: '效果骰掷出后' };
export const FIELD_LABELS: Record<FieldEvent, string> = { regeneration: '再生', charity: '慈善', randomWarp: '随机传送', miracle: '奇迹', airRaid: '空袭', battlefield: '战场', mineLayer: '布雷', sprint: '疾行', homeRoulette: '家园轮换', freeze: '冰冻', goo: '黏液', amplify: '强化', backtrack: '逆行', bomber: '炸弹', confusion: '混乱', mystery: '神秘', treasure: '宝藏', spores: '孢子' };
export const STAT_LABELS: Record<string, string> = { hp: '生命', maxHp: '生命上限', stars: '星星', wins: '胜利数', atk: '攻击', def: '防御', eva: '闪避', rec: '恢复', level: '等级', position: '所在格子', handSize: '手牌数', move: '移动' };
export const SEAT_COLORS = ['#e98349', '#608db1', '#6e9c78', '#bb85aa', '#ccab4c', '#7d83bd', '#52a9a1', '#b37965'];
export const TURN_SCOPE_LABELS = { all: '每个', others: '其他玩家', self: '自己' };
const responsePhrases: Partial<Record<string, string>> = {
  afterMove: '移动完成', onCardPlayed: '任意卡片使用完成', onTrap: '任意陷阱触发完成', onEffectRoll: '效果骰掷出',
};
export const RESPONSE_EVENT_LABELS = Object.fromEntries(
  Object.entries(HOOK_LABELS).filter(([hook]) => hook !== 'onPlay').map(([hook, label]) => [hook, responsePhrases[hook] ?? label.replace(/时(?=（|$)/, '')]),
) as Record<Exclude<Hook, 'onPlay'>, string>;
export const DURATION_LABELS = { turn: '自身回合', chapter: '章节', battle: '战斗' };
export const PASSIVE_TARGET_LABELS = { self: '使用者', all: '所有玩家', seat: '特定玩家' };
export function passiveTargetLabel(target?: PassiveTarget) {
  return target?.kind === 'seat' ? `第 ${target.seat} 席玩家` : PASSIVE_TARGET_LABELS[target?.kind ?? 'self'];
}
