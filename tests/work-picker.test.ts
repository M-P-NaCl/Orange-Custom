import { describe, expect, it } from 'vitest';
import { workPickerMatchesQuery, workPickerSummaryText, workPickerTabMatches, workPickerTabs } from '../src/shared/workPicker';
import type { CardDefinition, CharacterDefinition, Definition } from '../src/shared/types';

// DEV-188：通用「浏览并选择作品」窗口的展示口径。界面只是把这些函数摊成控件，口径在这里钉住。
// 真人 2026-12-12 拍板的两条：① 卡片的种类拆开，与其它作品类型同级并列，不单独列「卡片」；
// ② 只列候选池里实际存在的种类（「全部」永远在）。FB-143：场地卡也成一档。

function card(id: string, name: string, cardType: CardDefinition['cardType'], extra: Partial<CardDefinition> = {}): CardDefinition {
  return { id, kind: 'card', name, author: '内置', description: '', revision: 1, cardType, cost: 0, level: 1, maxCopies: 3, hyper: false, scripts: [], ...extra } as CardDefinition;
}
function character(id: string, name: string, role: CharacterDefinition['role'] = 'player'): CharacterDefinition {
  return { id, kind: 'character', name, author: '内置', description: '', revision: 1, role, hp: 5, handKeep: 3, cardUses: 1,
    atk: 3, def: 2, evd: 1, rec: 1, stars: 20, scripts: [] } as CharacterDefinition;
}
function map(id: string, name: string): Definition {
  return { id, kind: 'map', name, author: '内置', description: '', revision: 1, panels: [], spawns: {}, wildIds: [], bossId: '', events: [], scripts: [] } as unknown as Definition;
}

const works: Definition[] = [
  card('c-boost', '增益卡', 'boost'),
  card('c-battle', '战斗卡', 'battle'),
  character('h-player', '玩家角色'),
  map('m-1', '地图一'),
];

describe('work picker tabs (DEV-188)', () => {
  it('flattens the card types to the same level as other kinds, with no "card" tab', () => {
    const pool = [...works, card('c-trap', '陷阱卡', 'trap'), card('c-event', '事件卡', 'event'), card('c-gift', '礼物卡', 'gift'), card('c-banner', '旗帜卡', 'banner'), card('c-field', '场地卡', 'field')];
    const tabs = workPickerTabs(pool);
    expect(tabs[0]).toBe('all');
    // 卡片种类各自一页，按 CARD_LABELS 的顺序；没有单独的「卡片」一档。
    expect(tabs).toEqual(['all', 'boost', 'battle', 'trap', 'event', 'gift', 'banner', 'field', 'character', 'map']);
    expect(tabs).not.toContain('card');
  });

  it('only lists kinds the pool actually contains, in the fixed non-card order', () => {
    // 池里只有卡片与角色：页签就只到这两类，地图／储备／全局／子图不出现。
    expect(workPickerTabs([card('c1', '卡', 'boost'), character('h1', '人')])).toEqual(['all', 'boost', 'character']);
    // 「全部」永远在，哪怕池是空的。
    expect(workPickerTabs([])).toEqual(['all']);
  });

  it('matches a card-type tab only cards of that type, and a kind tab only that kind', () => {
    expect(workPickerTabMatches(card('c1', '卡', 'trap'), 'trap')).toBe(true);
    expect(workPickerTabMatches(card('c1', '卡', 'trap'), 'battle')).toBe(false);
    // 卡片种类页签不认非卡片作品——「陷阱」页签下不会出现地图。
    expect(workPickerTabMatches(map('m1', '图'), 'trap')).toBe(false);
    expect(workPickerTabMatches(map('m1', '图'), 'map')).toBe(true);
    expect(workPickerTabMatches(character('h1', '人'), 'all')).toBe(true);
  });
});

describe('work picker search (DEV-188)', () => {
  it('searches name, id, author, tags, description, kind label and the row note', () => {
    const tagged = card('c-tag', '标签卡', 'boost', { author: '阿丙', description: '用于测试', tags: ['近战'] });
    expect(workPickerMatchesQuery(tagged, '标签')).toBe(true);
    expect(workPickerMatchesQuery(tagged, 'C-TAG')).toBe(true); // ID，忽略大小写
    expect(workPickerMatchesQuery(tagged, '阿丙')).toBe(true); // 作者
    expect(workPickerMatchesQuery(tagged, '近战')).toBe(true); // 标签
    expect(workPickerMatchesQuery(tagged, '用于测试')).toBe(true); // 说明
    expect(workPickerMatchesQuery(tagged, '卡片')).toBe(true); // 种类显示名（CARD_LABELS 里增益卡叫「增益卡」…这里用 kind 标签兜底）
    // 行注记（来源内容包、卡内储备的所属作品）也进搜索。
    expect(workPickerMatchesQuery(tagged, '某某内容包', '某某内容包')).toBe(true);
    expect(workPickerMatchesQuery(tagged, '不存在的东西')).toBe(false);
  });

  it('treats a blank query as match-all and trims surrounding whitespace', () => {
    expect(workPickerMatchesQuery(works[0], '')).toBe(true);
    expect(workPickerMatchesQuery(works[0], '   ')).toBe(true);
    expect(workPickerMatchesQuery(works[0], ' 增益 ')).toBe(true);
  });
});

describe('work picker summary (DEV-188)', () => {
  it('says nothing is picked when the selection is empty', () => {
    expect(workPickerSummaryText({ selected: 0, overwrittenSelected: 0, forced: 0, readonlySelected: 0 })).toBe('没有勾选。');
  });

  it('joins the picked / overwritten / forced / readonly parts the way the import panel did', () => {
    const text = workPickerSummaryText({ selected: 3, overwrittenSelected: 1, forced: 2, readonlySelected: 1, target: 'workshop' });
    expect(text).toContain('已勾 3 项');
    expect(text).toContain('其中 1 项会覆盖现有作品');
    expect(text).toContain('2 项因被引用自动勾选');
    expect(text).toContain('1 项为只读');
    expect(text.endsWith('。')).toBe(true);
    // 房间落点的覆盖措辞跟工坊不同档。
    expect(workPickerSummaryText({ selected: 1, overwrittenSelected: 1, forced: 0, readonlySelected: 0, target: 'room' })).toContain('会覆盖房间内正在用的版本');
  });
});
