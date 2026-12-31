// FB-076（真人 2026-11-13 22:13：「房间……新增一个用于设置的模块或弹窗……开局星星数量、开局手卡数量、
// 场景事件（覆盖地图的对应配置，默认和地图配置一样）」）与 FB-077（22:14：「去掉角色的『开局星星』的属性，
// 对应功能要由房间设置以及角色效果来实现」）的回归。
// 这份测试钉三件事：
//   ① 不传设置时**行为与改之前一字不差**（开局 0 颗星、3 张手牌、场地事件照地图作品的 events）；
//   ② 覆盖确实生效，而且只改**那份状态自己的地图副本**，不牵连作品库与别人的局；
//   ③ 玩家角色的开局星星不再来自角色属性，但野怪与 Boss 的「起始持有星星」照旧来自它们自己的作品。
import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game';
import { DEFAULT_MATCH_SETTINGS, START_HAND_LIMIT, START_STARS_LIMIT, matchSettingsFieldEvents, matchStarterAllowed, normalizeMatchSettings, roomMatchSettings } from '../src/shared/matchSettings';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';

const catalog = toCatalog(samplePack());
const mapEvents = [...catalog.maps['seed-orbit'].events];
const seats = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `u${index}`, name: `旅人${index}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog) }));
// 真实席位少于 4 时引擎会补 CPU 席位；这里用 2 个真人席位，补进来的 CPU 同样吃这份设置（口径就是「所有席位」）。
const game = (settings?: Parameters<typeof createGame>[6]) => createGame(catalog, 'seed-orbit', seats(2), 99, 'local', false, settings);

describe('FB-076 对局设置', () => {
  // createGame 末尾会把第一章开始跑完，而 fields.ts 那条「章节开始」给每人 level + floor(章节 / 5) ＝ 1 星，
  // 所以这里读到的开局星星是「设置那份 + 1」。这条 +1 改之前也在（内置玩家角色本来 0 星、开局显示 1 星），
  // 别把它算进「开局星星数量」那一项里。
  const starsAfterChapterStart = (startStars: number) => startStars + 1;

  it('keeps the old opening when nobody changes the settings', () => {
    const s = game();
    // 0 颗星：内置玩家角色原本就没这条属性；第一章开始每人 +1 星是 fields.ts 那条章节开始收入。
    expect(s.players.map(player => player.stars)).toEqual(s.players.map(() => starsAfterChapterStart(DEFAULT_MATCH_SETTINGS.startStars)));
    expect(s.players.map(player => player.hand.length)).toEqual(s.players.map(() => DEFAULT_MATCH_SETTINGS.startHand));
    expect(s.catalog.maps['seed-orbit'].events).toEqual(mapEvents);
    expect(s.settings).toEqual(DEFAULT_MATCH_SETTINGS);
  });

  it('applies the host settings to every seat, including the CPU seats filled in', () => {
    const s = game({ startStars: 5, startHand: 1, fieldEvents: ['sprint', 'mineLayer'] });
    expect(s.players.length).toBeGreaterThan(2);
    expect(s.players.map(player => player.stars)).toEqual(s.players.map(() => starsAfterChapterStart(5)));
    expect(s.players.map(player => player.hand.length)).toEqual(s.players.map(() => 1));
    expect(s.catalog.maps['seed-orbit'].events).toEqual(['sprint', 'mineLayer']);
    // 覆盖只写进这份状态里的地图副本，作品库那份不动（同一个房间重开一局、别人的局都不受影响）。
    expect(catalog.maps['seed-orbit'].events).toEqual(mapEvents);
    expect(s.settings).toEqual({ startStars: 5, startHand: 1, fieldEvents: ['sprint', 'mineLayer'] });
  });

  it('treats an empty field-event list as a match with no field events at all', () => {
    // 这条区分是 FB-076 的口径：null ＝ 照地图，[] ＝ 这局不发动任何场地事件。
    const cleared = game({ ...DEFAULT_MATCH_SETTINGS, fieldEvents: [] });
    expect(cleared.catalog.maps['seed-orbit'].events).toEqual([]);
    expect(cleared.activeFieldEvents).toEqual([]);
  });

  it('deals no cards without a "zero cards" log line when the opening hand is zero', () => {
    const s = game({ ...DEFAULT_MATCH_SETTINGS, startHand: 0 });
    expect(s.players.every(player => player.hand.length === 0)).toBe(true);
    expect(s.events.some(event => event.text.includes('0 张'))).toBe(false);
  });

  it('still takes the wild and boss stars from their own works (FB-077)', () => {
    // FB-077 只去掉玩家角色那条「开局星星」；野怪与 Boss 那条改名「起始持有星星」，仍读作品。
    const s = game({ startStars: 9, startHand: 3, fieldEvents: null });
    const wild = s.npcs.find(npc => !npc.boss); const boss = s.npcs.find(npc => npc.boss);
    expect(wild?.stars).toBe(catalog.characters[wild!.characterId].stars);
    expect(boss?.stars).toBe(catalog.characters[boss!.characterId].stars);
    expect(wild?.stars).not.toBe(9);
  });
});

describe('FB-076 那份设置的收口', () => {
  it('clamps out-of-range numbers and falls back for anything it cannot read', () => {
    // 星星上限 999 是真人 2026-11-14 00:03 抬的（「把开局星星数量的上限提升到999」，原先是我自己定的 20）。
    // FB-089 / FB-091 之后这份还带 deckSize 与 tempo 两条：认不出的一律退回 10 张／正常（＝改之前的行为）。
    expect(normalizeMatchSettings({ startStars: 1000, startHand: -5 })).toEqual({ musicAllowed: true, startStars: START_STARS_LIMIT.max, startHand: 0, fieldEvents: null, deckSize: 10, tempo: 'normal', starterAllowed: true });
    expect(normalizeMatchSettings({ startStars: 1.7, startHand: 'x' })).toEqual({ musicAllowed: true, startStars: 1, startHand: DEFAULT_MATCH_SETTINGS.startHand, fieldEvents: null, deckSize: 10, tempo: 'normal', starterAllowed: true });
    expect(normalizeMatchSettings(undefined)).toEqual(DEFAULT_MATCH_SETTINGS);
    expect(normalizeMatchSettings('nope')).toEqual(DEFAULT_MATCH_SETTINGS);
    // 极速（真人 2026-12-30）：认得第三档；认不出的（旧客户端、手改）仍退回正常。
    expect(normalizeMatchSettings({ startStars: 0, startHand: 3, tempo: 'turbo' }).tempo).toBe('turbo');
    expect(normalizeMatchSettings({ startStars: 0, startHand: 3, tempo: 'warp' }).tempo).toBe('normal');
    // DEV-205：「允许使用起步卡」只认这一颗开关；关掉、或开局手卡 0 张都不能投（matchStarterAllowed 同源）。
    expect(normalizeMatchSettings({ starterAllowed: false }).starterAllowed).toBe(false);
    expect(matchStarterAllowed({ starterAllowed: false, startHand: 3 })).toBe(false);
    expect(matchStarterAllowed({ starterAllowed: true, startHand: 0 })).toBe(false);
    expect(matchStarterAllowed({ starterAllowed: true, startHand: 3 })).toBe(true);
    // 旧存档与旧客户端不带这两条 → 一律「允许」（＝这条之前的行为）。
    expect(matchStarterAllowed(undefined)).toBe(true);
    expect(matchStarterAllowed({ startHand: 3 })).toBe(true);
    // 名单去重但**不拦陌生名字**：认不出的那一项由服务端按场景事件枚举报错，不在这里静默吞掉。
    expect(normalizeMatchSettings({ fieldEvents: ['sprint', 'sprint', 'whatever'] }).fieldEvents).toEqual(['sprint', 'whatever']);
  });

  it('shows the map picks until the host overrides them', () => {
    expect(matchSettingsFieldEvents(undefined, mapEvents)).toEqual(mapEvents);
    expect(matchSettingsFieldEvents({ ...DEFAULT_MATCH_SETTINGS, fieldEvents: null }, mapEvents)).toEqual(mapEvents);
    expect(matchSettingsFieldEvents({ ...DEFAULT_MATCH_SETTINGS, fieldEvents: [] }, mapEvents)).toEqual([]);
    // 回显那份也不会改到传进来的对象（界面直接拿它渲染）。
    const settings = roomMatchSettings(undefined);
    expect(settings).toEqual(DEFAULT_MATCH_SETTINGS);
    settings.startStars = 7;
    expect(roomMatchSettings(undefined).startStars).toBe(DEFAULT_MATCH_SETTINGS.startStars);
  });
});
