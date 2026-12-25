import type { CSSProperties } from 'react';
import type { CardType, ContentKind } from './types';

/**
 * FB-109（真人 2026-11-25 01:21：卡片种类之间"区分度不是很高"，点名七档颜色：
 * 增益-绿、事件-蓝、陷阱-紫、礼物-粉、战斗-黄、旗帜-红、hyper-与具体类型无关一律橙色；
 * 并要求"在各种需要显示卡面的地方的背景处也增加颜色区分（但此处要保证可读性，颜色需要明显更浅）"）：
 * 种类 → 色相写在这**一处**，浅到不同的三档（卡图那一块、卡面四周的背景、深色主题）全部写在 CSS 里
 * （`src/styles.css` 的 `.card-art` / `.hand-card` / `.work-card` / `.home-showcase-art` / `.cue-card-face` 与
 * `src/theme-dark.css`），所以色相只有一个作者，明度配方也只有一个作者。
 *
 * 为什么用色相变量而不是把 hex 摊回样式表：改之前 `.art-*` 那八条各自写着两组 hex，
 * 卡面四周又是一份暖白（`.hand-card{background:#fffdf8}`），同一个种类在不同落点读到的深浅互不相干，
 * 这正是"区分度不高"的来源；改成一份色相 + 每处各取一档明度，种类之间拉开、同一处仍可读完。
 *
 * 一条不改的口径（FB-010）：卡片插画与棋盘是"实物"内容，不参与主题换色；
 * 卡图那一块没有插画时露出的就是这里的底色，所以它在深色主题里仍按浅色档显示（深色主题只换四周）。
 */

/** 真人点名的七档，色相取每档名字中间那段（绿 140、蓝 212、紫 272、粉 328、黄 50、红 356、橙 30）。 */
/** FB-143：场地卡是深绿色，色相取 120（落在绿色段 90–170，与增益 140 夹角 20 ≥ 18）。 */
export const CARD_TYPE_HUES: Record<CardType, number> = {
  boost: 140,
  event: 212,
  trap: 272,
  gift: 328,
  battle: 50,
  banner: 356,
  field: 120,
};

/** Hyper 卡不看种类，一律橙色（真人："hyper-与具体类型无关一律橙色"）。空白 Hyper 也算 Hyper 卡。 */
export const HYPER_HUE = 30;

/** DEV-205（真人 2026-12-15）：起步卡也不看种类，一律青色（真人点名「青色（蓝与绿之间）」，取 176）。 */
export const STARTER_HUE = 176;

/** 卡片以外的作品沿用改之前那两个绿灰底就近的色相；储备与计算子图留在原来那档暖色相。 */
export const WORK_KIND_HUES: Record<Exclude<ContentKind, 'card'>, number> = {
  character: 96,
  map: 84,
  reserve: 44,
  global: 190,
  subgraph: 44,
  active: 44,
};

/** 没有种类可认时（缺定义、只读到一件作品的片段）用的底色相，就是改之前 `.card-art` 那格暖色。 */
export const NEUTRAL_HUE = 44;

/** 读色相要的信息只有种类标签这一格：卡片作品给 cardType / hyper / starter，别的作品只给 kind 就够。 */
export type HueSource = { kind: ContentKind; cardType?: CardType; hyper?: boolean; starter?: boolean };

/** 一件作品该用哪个色相：卡片看种类，起步卡与 Hyper 优先（两者互斥，先后无所谓）；别的作品看种类标签；读不到走中性那一格。 */
export function workHue(definition?: HueSource | null): number {
  if (!definition) return NEUTRAL_HUE;
  if (definition.kind !== 'card') return WORK_KIND_HUES[definition.kind as Exclude<ContentKind, 'card'>] ?? NEUTRAL_HUE;
  if (definition.starter) return STARTER_HUE;
  if (definition.hyper) return HYPER_HUE;
  return CARD_TYPE_HUES[definition.cardType as CardType] ?? NEUTRAL_HUE;
}

/** 挂在卡面容器（或卡图那一块）上的色相，容器内所有落点都靠 CSS 变量继承读它。 */
export function cardHueStyle(definition?: HueSource | null): CSSProperties {
  return { '--card-h': String(workHue(definition)) } as CSSProperties;
}
