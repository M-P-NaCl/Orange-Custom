// FB-076（真人 2026-11-13 22:13）：等待室里的「对局设置」。
//   新增三项：开局星星数量、开局手卡数量、场景事件（覆盖地图的对应配置，默认与地图配置一样），
//   并把原有的「思考限时」一起收进这一块面板（思考限时本身仍走现成的 turnTimer 通道，不搬数据）。
// 口径（那条 confirm 里备案过，问真人没答、按推荐项定）：
//   ① 只有房主能改，**开局之后锁死**——与 FB-047「本局内容已经固定」同一条闸门，所以这份设置只在
//      等待室快照里出现，不进对局中的消息面；要改就重开一局。
//   ② 默认值就是改之前的行为：开局星星 0 颗（内置玩家角色 `seed-wanderer` 的 `stars` 本来就是 0，
//      第一章开始每人 +1 星是 `engine/fields.ts` 那条章节开始收入，别把这 1 颗算进这里）、
//      开局手牌 3 张、场景事件照地图作品带的项。
//   ③ 这份对象随房间存档（rooms.json）保存；旧存档没有它 → 读回默认，四个版本号里 APP 与 RULE 不动。
// FB-077（真人 2026-11-13 22:14）去掉玩家角色的「开局星星」属性之后，这一份就是真人席位开局星星的唯一来源。
// FB-089（真人 2026-11-23 10:43）加「卡组数量」、FB-091（同日 10:51）加「游戏节奏」：都是**可选**面，
//   旧存档与旧客户端读不到就走默认（10 张 / 正常），默认值与这两条之前的行为一字不差，
//   因此四个版本号与存档格式一律不动（口径同 FB-076 / FB-078）。
import type { EffectNumber, FieldEvent } from './types';
import { asNumber, storeNumber } from './effectValues';
import { STAR_GOALS, WIN_GOALS } from '../engine/game';

/** FB-089：等待室「卡组数量」的两个取值（每位玩家投入的普通卡片张数）。 */
export const DECK_SIZE_OPTIONS = [10, 20] as const;
export type DeckSizeOption = (typeof DECK_SIZE_OPTIONS)[number];
/** FB-091：等待室「游戏节奏」的取值（与 FB-079 那三档演出节奏是两码事，那条只管动画快慢）。 */
export const TEMPO_OPTIONS = ['normal', 'fast', 'turbo'] as const;
export type MatchTempo = (typeof TEMPO_OPTIONS)[number];

export interface MatchSettings {
  musicAllowed?: boolean;
  /** 本局所有真人席位开局几颗星星（野怪与 Boss 用它们自己作品里的「起始持有星星」，不受这项影响）。 */
  startStars: number;
  /** 开局给每个席位发几张卡。 */
  startHand: number;
  /** 本局要发动的场地事件；null ＝ 照这张地图作品带的项。数组可以为空（＝这局没有任何场地事件）。 */
  fieldEvents: FieldEvent[] | null;
  /** FB-089：每位玩家往公共牌堆投入几张普通卡片（缺省＝10，与这条之前的行为一致）。 */
  deckSize?: DeckSizeOption;
  /** FB-091：本局节奏（缺省＝正常）。高速：非战斗、非卡片／角色效果的星星与抽卡翻倍，跳过 2 级与 4 级；
   *  极速＝高速的全部规则再加「有玩家升到 5 级时，所有不到 3 级的玩家一起升到 3 级」（各自再选 Norma）。 */
  tempo?: MatchTempo;
  /** DEV-205（真人 2026-12-15）：本局是否允许投入起步卡（缺省＝允许）。关闭、或开局手卡数量为 0 时，席位不能带起步卡。 */
  starterAllowed?: boolean;
}

// FB-076 复验加要求（真人 2026-11-14 00:03：「把开局星星数量的上限提升到999」）：上限从我自己定的 20
// 抬到 999。仍然留一个上限是有用的——它拦住手滑打出一万这种会把 Norma 进度条与演出数字搞坏的值，
// 而且越界不是报错，是夹到这个数并回显夹完那一份；下界 0 不变。
export const START_STARS_LIMIT = { min: 0, max: 999 };
export const START_HAND_LIMIT = { min: 0, max: 10 };

export const DEFAULT_MATCH_SETTINGS: MatchSettings = { startStars: 0, startHand: 3, fieldEvents: null, musicAllowed: true, deckSize: 10, tempo: 'normal', starterAllowed: true };

const clampTo = (value: unknown, limit: { min: number; max: number }, fallback: number) => {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : NaN;
  return Number.isFinite(n) ? Math.min(limit.max, Math.max(limit.min, n)) : fallback;
};

/** FB-089：这份设置里每位玩家投入几张卡；读不出来（旧存档、旧客户端）就是 10 张。 */
export function matchDeckSize(settings: Pick<MatchSettings, 'deckSize'> | undefined): DeckSizeOption {
  return settings?.deckSize === 20 ? 20 : 10;
}

/** FB-091：这份设置里的对局节奏；读不出来就是「正常」，也就是这两条之前的行为。 */
export function matchTempo(settings: Pick<MatchSettings, 'tempo'> | undefined): MatchTempo {
  return settings?.tempo === 'fast' ? 'fast' : settings?.tempo === 'turbo' ? 'turbo' : 'normal';
}

/** FB-091：高速这一档。极速另走 `isTurboTempo`，两者的共同点见 `tempoFastOrTurbo`。 */
export function isFastTempo(settings: Pick<MatchSettings, 'tempo'> | undefined) { return matchTempo(settings) === 'fast'; }
/** 极速这一档（真人 2026-12-30 追加：高速之上再有一档）。 */
export function isTurboTempo(settings: Pick<MatchSettings, 'tempo'> | undefined) { return matchTempo(settings) === 'turbo'; }
/** 高速与极速共用的判据：翻倍、跳 2／4 级、Boss 5 级这几条两档一致。 */
export function tempoFastOrTurbo(settings: Pick<MatchSettings, 'tempo'> | undefined) { const tempo = matchTempo(settings); return tempo === 'fast' || tempo === 'turbo'; }

/**
 * DEV-205：这一局能不能投入起步卡。房主关了「允许使用起步卡」、或开局手卡数量为 0，都不能
 * （起步卡要占 1 个起始手卡位，0 张起手就没有它的位置）；读不出来（旧存档、旧客户端）＝能，
 * 也就是这条之前的行为。引擎、服务端与界面三处都读这一份，不再各写一遍。
 */
export function matchStarterAllowed(settings: Pick<MatchSettings, 'starterAllowed' | 'startHand'> | undefined): boolean {
  return settings?.starterAllowed !== false && (settings?.startHand ?? DEFAULT_MATCH_SETTINGS.startHand) > 0;
}

/**
 * FB-089：每席往公共牌堆塞几张空白 Hyper（`engine/game.ts` 那两处都读这一份）。
 * 10 张那一档仍是原来的 2 张；20 张按他这条变 4 张——比例都是「每 5 张投入换 1 张」。
 */
export function blankHyperCount(deckSize: number) { return Math.max(2, Math.round(deckSize / 5)); }

/**
 * FB-091：高速与极速节奏下「战斗与卡片／角色效果以外」的星星收入翻倍。
 * 只放大**进账**（amount > 0），掉星不动；0 与负数原样交回，调用处不必再判符号。
 */
export function tempoStarGain(settings: Pick<MatchSettings, 'tempo'> | undefined, amount: number) {
  return tempoFastOrTurbo(settings) && amount > 0 ? amount * 2 : amount;
}

/** FB-091：高速与极速节奏下「战斗与卡片／角色效果以外」的抽卡张数翻倍（与场地事件的「奇迹」这类加倍叠乘）。 */
export function tempoDrawCount(settings: Pick<MatchSettings, 'tempo'> | undefined, count: number) {
  return tempoFastOrTurbo(settings) && count > 0 ? count * 2 : count;
}

/**
 * FB-091：高速与极速那一档从 1 级直接上 3 级、3 级直接上 5 级（跳过 2 级与 4 级），
 * 正常那一档仍是 +1 级。5 级到底，不再往上跳（到了 5 级再达成目标是获胜，不走这里）。
 */
export function tempoNextLevel(settings: Pick<MatchSettings, 'tempo'> | undefined, level: number) {
  return tempoFastOrTurbo(settings) ? Math.min(5, level + 2) : level + 1;
}

/**
 * FB-091：Boss 从哪一级开始排进下一章。正常是 4 级（改之前的行为），高速与极速因为跳过了 4 级，
 * 按他这条改成「有玩家达到 5 级时出现」。
 */
export function tempoBossLevel(settings: Pick<MatchSettings, 'tempo'> | undefined) {
  return tempoFastOrTurbo(settings) ? 5 : 4;
}

/**
 * 极速的 Norma 目标（真人 2026-12-30：「升级的目标变为相当于原本 1 升 2、2 升 3、4 升 5 的份量」）。
 * 极速的链是高速那条（1→3、3→5、5 级获胜），所以三段各取原游戏对应档的份量：
 * 1 级达成（上 3 级）＝原 1→2 的 10 星／0 胜；3 级达成（上 5 级）＝原 2→3 的 30 星／2 胜；
 * 5 级达成（获胜）＝原 4→5 的 120 星／9 胜。2 级与 4 级在极速里走不到，2／4 级这一档只是兜底。
 * 正常与高速一律沿用 `STAR_GOALS`／`WIN_GOALS` 原数（引擎与界面各读这一处，不再各写一份）。
 */
export const TURBO_NORMA_GOALS = { 1: { stars: 10, wins: 0 }, 3: { stars: 30, wins: 2 }, 5: { stars: 120, wins: 9 } } as const;
/** 这一档这一级的 Norma 目标（星星／胜利数两档）；正常与高速读原表，极速读 `TURBO_NORMA_GOALS`。 */
export function tempoNormaGoals(settings: Pick<MatchSettings, 'tempo'> | undefined, level: number) {
  if (!isTurboTempo(settings)) return { stars: STAR_GOALS[level - 1], wins: WIN_GOALS[level - 1] };
  const turbo: { stars: number; wins: number } | undefined = (TURBO_NORMA_GOALS as Record<number, { stars: number; wins: number } | undefined>)[level];
  return turbo ?? { stars: STAR_GOALS[level - 1], wins: WIN_GOALS[level - 1] };
}

/**
 * 极速（真人 2026-12-31）：所有角色的 REC −1。恢复目标、角色明细与属性修正读的都是这份减量后的基础值；
 * 下限 1 与恢复骰 [1, 6] 的收口一致，无穷照旧是无穷。正常与高速原样交回。
 */
export function tempoRec(settings: Pick<MatchSettings, 'tempo'> | undefined, rec: EffectNumber): EffectNumber {
  return isTurboTempo(settings) ? storeNumber(Math.max(1, asNumber(rec) - 1)) : rec;
}

/** 服务端收下这份设置、以及读旧存档时都走这里：认不出的值一律退回默认，不抛错也不留半个字段。 */
export function normalizeMatchSettings(input: unknown): MatchSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<MatchSettings>;
  return {
    musicAllowed: raw.musicAllowed !== false,
    startStars: clampTo(raw.startStars, START_STARS_LIMIT, DEFAULT_MATCH_SETTINGS.startStars),
    startHand: clampTo(raw.startHand, START_HAND_LIMIT, DEFAULT_MATCH_SETTINGS.startHand),
    // 没给这个键（旧存档、旧客户端）才是「照地图」；给了就按清单走，空数组是「这局不要场地事件」，两件事不能混。
    fieldEvents: Array.isArray(raw.fieldEvents) ? [...new Set(raw.fieldEvents.filter(event => typeof event === 'string'))] as FieldEvent[] : null,
    // FB-089 / FB-091：只认这两份枚举里的取值，别的（旧客户端不带、旧存档缺、手改出一个 15）一律退回默认，
    // 判据与引擎、界面读的那两处同源（matchDeckSize / matchTempo）。
    deckSize: matchDeckSize(raw),
    tempo: matchTempo(raw),
    // DEV-205：只认这一颗开关；旧存档与旧客户端不带（＝允许），判据与 matchStarterAllowed 同源。
    starterAllowed: raw.starterAllowed !== false,
  };
}

/** 面板上那份候选与勾选状态：房主没覆盖过时显示这张地图带的项（默认勾着），覆盖过就按覆盖的清单画。 */
export function matchSettingsFieldEvents(settings: MatchSettings | undefined, mapEvents: FieldEvent[]) {
  const chosen = settings?.fieldEvents;
  return chosen === null || chosen === undefined ? [...mapEvents] : chosen;
}

/** 等待室里给房主回显的那份；没有就交回默认，界面不需要再判 undefined。 */
export function roomMatchSettings(settings: MatchSettings | undefined): MatchSettings {
  return settings ? normalizeMatchSettings(settings) : { ...DEFAULT_MATCH_SETTINGS };
}
