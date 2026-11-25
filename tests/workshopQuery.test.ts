import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/shared/sample';
import { validatePack } from '../src/shared/content';
import {
  collectWorkFilterOptions, EMPTY_WORK_FILTER, matchesWorkFilter, NO_TAG, sortWorks,
  workFilterConditionCount, workRangeHint, workRangeMatches, workSortValue, type WorkFilter,
} from '../src/shared/workshopQuery';
import type { CardDefinition, CharacterDefinition, Definition } from '../src/shared/types';

// FB-044：作品库的「排序 · 筛选」。界面只是把这些函数摊成控件，口径在这里钉住。
// 2026-11-10 返工：等级与星星改成上下限（含）区间；新增按作者筛（操作同标签）。

function card(id: string, name: string, author: string, cardType: CardDefinition['cardType'], level: number, cost: number, tags?: string[]): CardDefinition {
  return { id, kind: 'card', name, author, description: '', revision: 1, cardType, cost, level, maxCopies: 3, hyper: false, tags, scripts: [] } as CardDefinition;
}
function character(id: string, name: string, author: string, stars: number): CharacterDefinition {
  return { id, kind: 'character', name, author, description: '', revision: 1, role: 'player', hp: 5, handKeep: 3, cardUses: 1,
    atk: 3, def: 2, evd: 1, rec: 1, stars, scripts: [] } as CharacterDefinition;
}

const works: Definition[] = [
  card('c-1', '乙丙卡', '阿丙', 'boost', 1, 0),
  card('c-2', '甲子卡', '阿丙', 'battle', 3, 5, ['近战']),
  card('c-3', '丙丁卡', '阿丁', 'trap', 2, 5, ['范围', '近战']),
  character('h-1', '丁角色', '阿丁', 20),
];

const merge = (patch: Partial<WorkFilter>): WorkFilter => ({ ...EMPTY_WORK_FILTER, ...patch });

describe('workshop sorting and filtering (FB-044)', () => {
  it('sorts by name and author with the local Chinese collation, and reverses on request', () => {
    const nameOrder = works.map(item => item.name).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    expect(sortWorks(works, { field: 'name', reverse: false }).map(item => item.name)).toEqual(nameOrder);
    expect(sortWorks(works, { field: 'name', reverse: true }).map(item => item.name)).toEqual([...nameOrder].reverse());
    // 只钉「同作者的挨在一起」：中文排序在浏览器与 Node 两端的 ICU 下都按拼音，但不在断言里写死那个次序。
    const ordered = sortWorks(works, { field: 'author', reverse: false }).map(item => item.author);
    expect(ordered.filter(author => author === '阿丁')).toHaveLength(2);
    expect(ordered.join(',')).toMatch(/阿丁,阿丁/);
    // 没有 sort（默认「不排序」）时保持导入顺序，这条是老行为，不能被排序改动影响。
    expect(sortWorks(works, null).map(item => item.id)).toEqual(works.map(item => item.id));
  });

  it('sorts cards by type, level and star cost, taking stars from the card cost', () => {
    // 卡片类型按 CARD_LABELS 的口径排（增益 → 战斗 → 陷阱）；没有这些字段的非卡片作品排在按值升序的一端。
    expect(sortWorks(works, { field: 'cardType', reverse: false }).map(item => item.id)).toEqual(['h-1', 'c-1', 'c-2', 'c-3']);
    expect(sortWorks(works, { field: 'cardType', reverse: true }).map(item => item.id)).toEqual(['c-3', 'c-2', 'c-1', 'h-1']);
    expect(sortWorks(works, { field: 'level', reverse: true }).map(item => item.id)).toEqual(['c-2', 'c-3', 'c-1', 'h-1']);
    // 「星星」取 card.cost：c-3 与 c-2 同为 5 星，按名称给稳定次序，不会每次改条件就跳位。
    expect(sortWorks(works, { field: 'stars', reverse: false }).map(item => item.id)).toEqual(['h-1', 'c-1', 'c-3', 'c-2']);
    expect(workSortValue(works.find(item => item.id === 'c-3')!, 'stars')).toBe(5);
    // 非卡片作品没有这些字段：一律 -1（角色自己的 stars 不参与，要按角色星星排序请另开一条）。
    expect(workSortValue(works.find(item => item.id === 'h-1')!, 'level')).toBe(-1);
  });

  it('filters level and star cost by inclusive bounds instead of a checkbox list', () => {
    // 上下限都含端点：等级 1–2 只剩这两张。
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: { min: 1, max: 2 } }))).map(item => item.id)).toEqual(['c-1', 'c-3']);
    // 只填一端＝另一端不限。
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: { min: 2 } }))).map(item => item.id)).toEqual(['c-2', 'c-3']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ stars: { max: 0 } }))).map(item => item.id)).toEqual(['c-1']);
    expect(workRangeMatches(5, { min: 5, max: 5 })).toBe(true);
    expect(workRangeMatches(4, { min: 5, max: 5 })).toBe(false);
    expect(workRangeMatches(6, { min: 5, max: 5 })).toBe(false);
    // 填反了（下限 > 上限）视为还没填好：这一条不生效，也不顺手把非卡片作品筛掉（面板里另有说明）。
    expect(works.filter(item => matchesWorkFilter(item, merge({ stars: { min: 5, max: 1 } }))).map(item => item.id)).toEqual(works.map(item => item.id));
    // 组间仍是「且」：等级 3 且正好 5 星只剩一张。
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: { min: 3, max: 3 }, stars: { min: 5, max: 5 } }))).map(item => item.id)).toEqual(['c-2']);
    // 卡片类型组内是「或」。
    expect(works.filter(item => matchesWorkFilter(item, merge({ cardTypes: ['battle', 'trap'] }))).map(item => item.id)).toEqual(['c-2', 'c-3']);
    // 启用卡片属性（类型 / 等级 / 星星任一组）后非卡片作品被筛掉——它们没有这些字段。
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: { min: 1 } }))).map(item => item.id)).toEqual(['c-1', 'c-2', 'c-3']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ cardTypes: ['boost'] }))).map(item => item.id)).toEqual(['c-1']);
  });

  it('filters by author exactly like it filters by tags', () => {
    expect(works.filter(item => matchesWorkFilter(item, merge({ authors: ['阿丁'] }))).map(item => item.id)).toEqual(['c-3', 'h-1']);
    // 作者组内是「或」，与标签组之间是「且」。
    expect(works.filter(item => matchesWorkFilter(item, merge({ authors: ['阿丙', '阿丁'] }))).length).toBe(4);
    expect(works.filter(item => matchesWorkFilter(item, merge({ authors: ['阿丙'], tags: ['近战'] }))).map(item => item.id)).toEqual(['c-2']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ authors: ['没有这个人'] }))).length).toBe(0);
  });

  it('filters by the tags present in scope plus a no-tag choice', () => {
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: ['近战'] }))).map(item => item.id)).toEqual(['c-2', 'c-3']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: [NO_TAG] }))).map(item => item.id)).toEqual(['c-1', 'h-1']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: [NO_TAG, '范围'] }))).map(item => item.id)).toEqual(['c-1', 'c-3', 'h-1']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: ['范围'], levels: { min: 3, max: 3 } }))).length).toBe(0);
  });

  // FB-108（真人 2026-11-25 01:19：「在工坊的筛选条件中新增“只读/非只读”」）：只读按作品上的 locked 标记判，
  // 一行三选一，与其他组之间同样是「且」；「不限」这一格等于没填，不生效也不计数。
  it('filters by read-only state (FB-108)', () => {
    const locked = { ...card('c-locked', '只读卡', '阿戊', 'boost', 1, 0), locked: true } as CardDefinition;
    const lockedTagged = { ...card('c-locked-tag', '只读带标签卡', '阿戊', 'trap', 2, 5, ['范围']), locked: true } as CardDefinition;
    const pool = [...works, locked, lockedTagged];
    // 只读：只剩两件带 locked 的；非只读：把它们都筛走，其余照旧（没写 locked = 可编辑）。
    expect(pool.filter(item => matchesWorkFilter(item, merge({ readOnly: 'readOnly' }))).map(item => item.id)).toEqual(['c-locked', 'c-locked-tag']);
    expect(pool.filter(item => matchesWorkFilter(item, merge({ readOnly: 'editable' }))).map(item => item.id)).toEqual(works.map(item => item.id));
    // 「不限」与没填一样：一条都不筛走，也不进「已生效几项」。
    expect(pool.filter(item => matchesWorkFilter(item, merge({ readOnly: 'any' }))).length).toBe(pool.length);
    expect(pool.filter(item => matchesWorkFilter(item, EMPTY_WORK_FILTER)).length).toBe(pool.length);
    expect(workFilterConditionCount(null, EMPTY_WORK_FILTER)).toBe(0);
    expect(workFilterConditionCount(null, merge({ readOnly: 'any' }))).toBe(0);
    expect(workFilterConditionCount(null, merge({ readOnly: 'readOnly' }))).toBe(1);
    // 组间是「且」：只读 + 标签；卡片属性那三组一启用仍会把非卡片作品筛掉，只读这条不改变这一点。
    expect(pool.filter(item => matchesWorkFilter(item, merge({ readOnly: 'readOnly', tags: ['范围'] }))).map(item => item.id)).toEqual(['c-locked-tag']);
    expect(pool.filter(item => matchesWorkFilter(item, merge({ readOnly: 'editable', authors: ['阿戊'] }))).length).toBe(0);
    // 只读这条单独用不会把角色筛掉（它不是卡片属性条件）。
    expect(pool.filter(item => matchesWorkFilter(item, merge({ readOnly: 'editable' }))).map(item => item.id)).toContain('h-1');
  });

  it('collects filter options from the current scope instead of hardcoding them', () => {
    const options = collectWorkFilterOptions(works);
    expect(options.cardTypes).toEqual(['boost', 'battle', 'trap']);
    expect(options.levels).toEqual([1, 2, 3]);
    expect(options.stars).toEqual([0, 5]);
    // 作者列成列表（中文次序不写死，只钉「同一集合、与同一比较函数一致」）；等级 / 星星留着给数字输入挂悬停提示。
    expect(options.authors).toEqual(['阿丙', '阿丁'].sort((a, b) => a.localeCompare(b, 'zh-CN')));
    expect(options.authors).toEqual([...options.authors].sort((a, b) => a.localeCompare(b, 'zh-CN')));
    const tagOrder = ['近战', '范围'].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    expect(options.tags).toEqual(tagOrder);
    expect(workRangeHint(options.stars, '的星星')).toContain('0 / 5');
    // 范围里没有卡片时，卡片那几组条件自然为空（面板据此只给作者与标签）。
    const charactersOnly = collectWorkFilterOptions(works.filter(item => item.kind === 'character'));
    expect(charactersOnly.cardTypes).toEqual([]);
    expect(charactersOnly.levels).toEqual([]);
    expect(charactersOnly.authors).toEqual(['阿丁']);
    expect(charactersOnly.tags).toEqual([]);
    // 真包也走得通：内置示例库至少要能采出卡片类型、等级与作者。
    const sample = validatePack(samplePack()).definitions;
    const sampleOptions = collectWorkFilterOptions(sample);
    expect(sampleOptions.cardTypes.length).toBeGreaterThan(0);
    expect(sampleOptions.levels.length).toBeGreaterThan(0);
    expect(sampleOptions.authors.length).toBeGreaterThan(0);
  });

  it('counts the live conditions for the badge and the clear button', () => {
    expect(workFilterConditionCount(null, EMPTY_WORK_FILTER)).toBe(0);
    expect(workFilterConditionCount({ field: 'name', reverse: false }, EMPTY_WORK_FILTER)).toBe(1);
    // 上下限各算一条；作者与标签按选了几条算。
    expect(workFilterConditionCount(null, merge({ levels: { min: 1, max: 3 }, authors: ['阿丁'], tags: [NO_TAG] }))).toBe(4);
    // 写反的区间不计数（它也不生效）。
    expect(workFilterConditionCount(null, merge({ stars: { min: 5, max: 1 } }))).toBe(0);
    expect(workFilterConditionCount({ field: 'stars', reverse: true }, merge({ cardTypes: ['battle', 'trap'], tags: [NO_TAG] }))).toBe(4);
  });
});
