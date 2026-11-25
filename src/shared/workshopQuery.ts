import type { CardType, Definition } from './types';
import { CARD_LABELS } from './labels';
import { t } from './text';

// FB-044：作品库排序与筛选的口径都在这里，界面（`src/workshop/WorkshopFilters.tsx`）与
// 作品库列表（`src/workshop/Workshop.tsx`）共用同一份，单测也直接钉这几个函数。
//
// 口径（与反馈表 FB-044 的 confirm 一致；2026-11-10 返工后加了②③）：
// ① 排序默认「无」，保持现在的导入顺序；名称 / 作者按 zh-CN 拼音，卡片类型按 CARD_LABELS 顺序，
//    等级取 card.level，星星取 card.cost（卡面上那枚星星就是使用费用，明细行写「费用 N 星」）。
// ② 等级与星星用**上下限（含）**筛，不再把出现过的值列成一串复选框——作品一多就是十几个勾，
//    既看不出筛了什么也容易漏勾（真人 2026-11-10 11:37 的返工意见）。下限与上限之间是「且」；
//    填反了（下限 > 上限）当作还没填好：这一条不生效，面板里另给一句说明。
// ③ 筛选同组之间是「或」（卡片类型、作者、标签各一组），不同组之间是「且」；
//    作者一组的用法与标签一致（可输入文字筛候选），标签一组另有「无标签」。
// ④ FB-108（真人 2026-11-25 01:19：「在工坊的筛选条件中新增“只读/非只读”」）：只读按作品上的 locked 标记判
//    （FB-040 不知道密码只读导入、FB-047「加入我的工坊」都写它），一行三选一：不限 / 只读 / 非只读；
//    与其他组之间同样是「且」。只读只参与筛选，不参与排序。

/** 标签筛选里代表「没有打任何标签」的那一项；真实标签至少 1 字，不会与它撞上。 */
export const NO_TAG = '\u0000';

export type WorkSortField = 'name' | 'author' | 'cardType' | 'level' | 'stars';
export interface WorkSort { field: WorkSortField; reverse: boolean }
/** 上下限（含）；留空的一端＝不限。min > max 视为写错，不参与筛选。 */
export interface WorkRange { min?: number; max?: number }
/** FB-108：只读那一行的三格取值（'any' = 这一条等于没填）。 */
export type WorkReadOnly = 'any' | 'readOnly' | 'editable';
export const WORK_READ_ONLY_CHOICES: WorkReadOnly[] = ['any', 'readOnly', 'editable'];
export interface WorkFilter { cardTypes: CardType[]; levels: WorkRange; stars: WorkRange; authors: string[]; tags: string[]; readOnly: WorkReadOnly }
export interface WorkFilterOptions { cardTypes: CardType[]; levels: number[]; stars: number[]; authors: string[]; tags: string[] }

export const EMPTY_WORK_FILTER: WorkFilter = { cardTypes: [], levels: {}, stars: {}, authors: [], tags: [], readOnly: 'any' };
export const WORK_SORT_LABELS: Record<WorkSortField, string> = { name: t('engine.s93'), author: t('engine.s94'), cardType: t('engine.s95'), level: t('engine.s96'), stars: t('engine.s97') };
/** 只有「卡片」标签页能用的三项排序依据（别的作品没有这些字段）。 */
export const CARD_ONLY_SORTS: WorkSortField[] = ['cardType', 'level', 'stars'];

export function workRangeActive(range: WorkRange) {
  return range.min !== undefined || range.max !== undefined;
}
/** 下限 > 上限：视为还没填好，既不生效也不计数。 */
export function workRangeInvalid(range: WorkRange) {
  return range.min !== undefined && range.max !== undefined && range.min > range.max;
}
export function workFilterIsEmpty(filter: WorkFilter) {
  return !filter.cardTypes.length && !filter.authors.length && !filter.tags.length
    && !workRangeActive(filter.levels) && !workRangeActive(filter.stars) && !workReadOnlyActive(filter.readOnly);
}

/** 面板上那枚徽标要报「生效了几项」：上下限各算一条，作者 / 标签按选了几条算，排序算一条。 */
export function workFilterConditionCount(sort: WorkSort | null, filter: WorkFilter) {
  const bounds = (range: WorkRange) => workRangeInvalid(range) ? 0
    : (range.min !== undefined ? 1 : 0) + (range.max !== undefined ? 1 : 0);
  return (sort ? 1 : 0) + filter.cardTypes.length + filter.authors.length + filter.tags.length
    + bounds(filter.levels) + bounds(filter.stars) + (workReadOnlyActive(filter.readOnly) ? 1 : 0);
}

/** FB-108：只读那一行有没有真的在筛（'any' 与没填一样，都不生效、也不计数）。 */
export function workReadOnlyActive(readOnly: WorkReadOnly | undefined) {
  return readOnly === 'readOnly' || readOnly === 'editable';
}

/** 作品卡面上那枚星星就是使用费用，所以「按星星排序」与「按星星筛选」都取 card.cost。 */
export function workSortValue(definition: Definition, field: WorkSortField): string | number {
  if (field === 'name') return definition.name;
  if (field === 'author') return definition.author || '';
  // 卡片类型 / 等级 / 星星只有卡片有：非卡片在这里统一记 -1，排到一端。
  if (definition.kind !== 'card') return -1;
  if (field === 'cardType') return (Object.keys(CARD_LABELS) as CardType[]).indexOf(definition.cardType);
  if (field === 'level') return definition.level;
  return definition.cost;
}

/** 上下限（含）判定：一端留空即不限；写反的区间不参与筛选。 */
export function workRangeMatches(value: number, range: WorkRange) {
  if (workRangeInvalid(range)) return true;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

export function matchesWorkFilter(definition: Definition, filter: WorkFilter) {
  const isCard = definition.kind === 'card';
  // 只有真正生效的卡片属性条件才会把非卡片作品筛掉：写反的区间（下限 > 上限）不生效，也就不该顺手把角色 / 地图清掉。
  const cardAttributeOn = filter.cardTypes.length > 0
    || (workRangeActive(filter.levels) && !workRangeInvalid(filter.levels))
    || (workRangeActive(filter.stars) && !workRangeInvalid(filter.stars));
  if (cardAttributeOn && !isCard) return false;
  if (filter.cardTypes.length && !filter.cardTypes.includes((definition as { cardType: CardType }).cardType)) return false;
  if (isCard) {
    const card = definition as { level: number; cost: number };
    if (!workRangeMatches(card.level, filter.levels)) return false;
    if (!workRangeMatches(card.cost, filter.stars)) return false;
  }
  if (filter.authors.length && !filter.authors.includes(definition.author || '')) return false;
  if (filter.tags.length) {
    const tags = definition.tags ?? [];
    if (!filter.tags.some(tag => tag === NO_TAG ? tags.length === 0 : tags.includes(tag))) return false;
  }
  // FB-108：只读按 locked 判（undefined = 可编辑）；「不限」这一格等于没填，不参与判定。
  if (workReadOnlyActive(filter.readOnly) && !!definition.locked !== (filter.readOnly === 'readOnly')) return false;
  return true;
}

export function sortWorks(items: Definition[], sort: WorkSort | null) {
  if (!sort) return items;
  const factor = sort.reverse ? -1 : 1;
  return [...items].sort((left, right) => {
    const a = workSortValue(left, sort.field);
    const b = workSortValue(right, sort.field);
    const base = typeof a === 'string' || typeof b === 'string'
      ? String(a ?? '').localeCompare(String(b ?? ''), 'zh-CN')
      : Number(a) - Number(b);
    // 同值时按名称给出确定次序，避免每改一个条件整屏顺序就跳一次。
    return (base || left.name.localeCompare(right.name, 'zh-CN')) * factor;
  });
}

/**
 * 可筛条件从当前范围内的作品里现采：等级与星星只用来给两个数字输入挂悬停提示
 * （「这个范围里出现过 1 / 2 级、0 / 5 / 10 星」），作者与标签摊成可勾选的列表。
 */
export function collectWorkFilterOptions(items: Definition[]): WorkFilterOptions {
  const cardTypes = new Set<CardType>();
  const levels = new Set<number>();
  const stars = new Set<number>();
  const authors = new Set<string>();
  const tags = new Set<string>();
  for (const item of items) {
    if (item.author) authors.add(item.author);
    for (const tag of item.tags ?? []) tags.add(tag);
    if (item.kind !== 'card') continue;
    cardTypes.add(item.cardType);
    levels.add(item.level);
    stars.add(item.cost);
  }
  return {
    cardTypes: (Object.keys(CARD_LABELS) as CardType[]).filter(type => cardTypes.has(type)),
    levels: [...levels].sort((a, b) => a - b),
    stars: [...stars].sort((a, b) => a - b),
    authors: [...authors].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    tags: [...tags].sort((a, b) => a.localeCompare(b, 'zh-CN')),
  };
}

/** 悬停与行下提示用的那句「这个范围里出现过哪些值」，比让使用者猜数字好一些。 */
export function workRangeHint(values: number[], unit: string) {
  if (!values.length) return t('enginegraph.11121', { p0: unit });
  const shown = values.slice(0, 8).join(' / ');
  return t('enginegraph.11151', { p0: unit, p1: shown, p2: values.length > 8 ? '…' : '' });
}
