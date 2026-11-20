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
import type { FieldEvent } from './types';

export interface MatchSettings {
  musicAllowed?: boolean;
  /** 本局所有真人席位开局几颗星星（野怪与 Boss 用它们自己作品里的「起始持有星星」，不受这项影响）。 */
  startStars: number;
  /** 开局给每个席位发几张卡。 */
  startHand: number;
  /** 本局要发动的场地事件；null ＝ 照这张地图作品带的项。数组可以为空（＝这局没有任何场地事件）。 */
  fieldEvents: FieldEvent[] | null;
}

// FB-076 复验加要求（真人 2026-11-14 00:03：「把开局星星数量的上限提升到999」）：上限从我自己定的 20
// 抬到 999。仍然留一个上限是有用的——它拦住手滑打出一万这种会把 Norma 进度条与演出数字搞坏的值，
// 而且越界不是报错，是夹到这个数并回显夹完那一份；下界 0 不变。
export const START_STARS_LIMIT = { min: 0, max: 999 };
export const START_HAND_LIMIT = { min: 0, max: 10 };

export const DEFAULT_MATCH_SETTINGS: MatchSettings = { startStars: 0, startHand: 3, fieldEvents: null, musicAllowed: true };

const clampTo = (value: unknown, limit: { min: number; max: number }, fallback: number) => {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : NaN;
  return Number.isFinite(n) ? Math.min(limit.max, Math.max(limit.min, n)) : fallback;
};

/** 服务端收下这份设置、以及读旧存档时都走这里：认不出的值一律退回默认，不抛错也不留半个字段。 */
export function normalizeMatchSettings(input: unknown): MatchSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<MatchSettings>;
  return {
    musicAllowed: raw.musicAllowed !== false,
    startStars: clampTo(raw.startStars, START_STARS_LIMIT, DEFAULT_MATCH_SETTINGS.startStars),
    startHand: clampTo(raw.startHand, START_HAND_LIMIT, DEFAULT_MATCH_SETTINGS.startHand),
    // 没给这个键（旧存档、旧客户端）才是「照地图」；给了就按清单走，空数组是「这局不要场地事件」，两件事不能混。
    fieldEvents: Array.isArray(raw.fieldEvents) ? [...new Set(raw.fieldEvents.filter(event => typeof event === 'string'))] as FieldEvent[] : null,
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
