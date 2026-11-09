import { describe, expect, it } from 'vitest';
import { samplePack } from '../src/shared/sample';
import { validatePack } from '../src/shared/content';
import {
  collectWorkFilterOptions, EMPTY_WORK_FILTER, matchesWorkFilter, NO_TAG, sortWorks,
  workFilterConditionCount, workSortValue, type WorkFilter,
} from '../src/shared/workshopQuery';
import type { CardDefinition, CharacterDefinition, Definition } from '../src/shared/types';

// FB-044：作品库的「排序 · 筛选」。界面只是把这些函数摊成控件，口径全在这里钉住。

function card(id: string, name: string, author: string, cardType: CardDefinition['cardType'], level: number, cost: number, tags?: string[]): CardDefinition {
  return { id, kind: 'card', name, author, description: '', revision: 1, cardType, cost, level, maxCopies: 3, hyper: false, tags, scripts: [] } as CardDefinition;
}
function character(id: string, name: string, author: string, stars: number): CharacterDefinition {
  return { id, kind: 'character', name, author, description: '', revision: 1, role: 'player', hp: 5, handKeep: 3, cardUses: 1,
    atk: 3, def: 2, evd: 1, rec: 1, stars, scripts: [] } as CharacterDefinition;
}

const works: Definition[] = [
  card('c-1', '乙丙卡', '阿丙', 'boost', 1, 0),
  card('c-2', '甲子卡', '阿甲', 'battle', 3, 5, ['近战']),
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
    expect(ordered).toContain('阿丁');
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
    // 非卡片作品没有这些字段：一律 -1。
    expect(workSortValue(works.find(item => item.id === 'h-1')!, 'level')).toBe(-1);
  });

  it('filters by card type, level and star cost with or-inside and and-across semantics', () => {
    expect(works.filter(item => matchesWorkFilter(item, merge({ cardTypes: ['battle', 'trap'] }))).map(item => item.id)).toEqual(['c-2', 'c-3']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: [1, 3] }))).map(item => item.id)).toEqual(['c-1', 'c-2']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ stars: [5] }))).map(item => item.id)).toEqual(['c-2', 'c-3']);
    // 组间是「且」：等级 3 且 5 星只剩一张。
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: [3], stars: [5] }))).map(item => item.id)).toEqual(['c-2']);
    // 启用卡片属性筛选后非卡片作品被筛掉（等级 / 星星只有卡片有）。
    expect(works.filter(item => matchesWorkFilter(item, merge({ levels: [1, 2, 3] }))).map(item => item.id)).toEqual(['c-1', 'c-2', 'c-3']);
  });

  it('filters by the tags present in scope plus a no-tag choice', () => {
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: ['近战'] }))).map(item => item.id)).toEqual(['c-2', 'c-3']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: [NO_TAG] }))).map(item => item.id)).toEqual(['c-1', 'h-1']);
    // 标签组内也是「或」，并且与卡片属性组之间是「且」。
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: [NO_TAG, '范围'] }))).map(item => item.id)).toEqual(['c-1', 'c-3', 'h-1']);
    expect(works.filter(item => matchesWorkFilter(item, merge({ tags: ['范围'], levels: [3] }))).length).toBe(0);
  });

  it('collects filter options from the current scope instead of hardcoding them', () => {
    const options = collectWorkFilterOptions(works);
    expect(options.cardTypes).toEqual(['boost', 'battle', 'trap']);
    expect(options.levels).toEqual([1, 2, 3]);
    expect(options.stars).toEqual([0, 5]);
    // 标签按本地中文次序排（不写死拼音次序：浏览器与 Node 的 ICU 都按拼音，这里取同样的比较函数）。
    const tagOrder = ['近战', '范围'].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    expect(options.tags).toEqual(tagOrder);
    // 范围里没有卡片时，卡片那三组条件自然为空（面板据此只给标签筛选）。
    const charactersOnly = collectWorkFilterOptions(works.filter(item => item.kind === 'character'));
    expect(charactersOnly.cardTypes).toEqual([]);
    expect(charactersOnly.tags).toEqual([]);
    // 真包也走得通：内置示例库至少要能采出卡片类型与等级。
    const sample = validatePack(samplePack()).definitions;
    expect(collectWorkFilterOptions(sample).cardTypes.length).toBeGreaterThan(0);
    expect(collectWorkFilterOptions(sample).levels.length).toBeGreaterThan(0);
  });

  it('counts the live conditions for the badge and the clear button', () => {
    expect(workFilterConditionCount(null, EMPTY_WORK_FILTER)).toBe(0);
    expect(workFilterConditionCount({ field: 'name', reverse: false }, EMPTY_WORK_FILTER)).toBe(1);
    expect(workFilterConditionCount({ field: 'stars', reverse: true }, merge({ cardTypes: ['battle', 'trap'], tags: [NO_TAG] }))).toBe(4);
  });
});
