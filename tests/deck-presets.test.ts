// FB-088（真人 2026-11-23 10:41：「增加“卡组预设”功能……使玩家可以预先准备10张由自己制作的卡片准备的卡组，
// 进入房间时可以一键设置好本局的卡组」）与 FB-089（同日 10:43：20 张那一档「需要选择2个预设……
// 如果只选择了一个，或是2个预设中存在合计超出投入上限的卡片，将会减到合规数量之后，清空卡组并只投入
// 正规的数量」）的数据层回归；FB-090（同日 10:47）那条「投入量为 0 的卡片不进卡组构筑候选」也钉在这里，
// 因为两处用的是同一条判据（作品上那一格「卡组携带上限」）。
import { describe, expect, it } from 'vitest';
import {
  DECK_PRESET_CARDS, DECK_PRESET_LIMIT, DECK_PRESET_NAME_LIMIT, DECK_PRESET_STORAGE_KEY,
  applyDeckPresets, deckPresetCardState, deckPresetIssueCounts, deckPresetLimitOf, deckPresetShortfall, loadDeckPresets, normalizeDeckPresets, saveDeckPresets,
  type DeckPreset,
} from '../src/shared/deckPresets';
import { samplePack, toCatalog } from '../src/shared/sample';

const catalog = toCatalog(samplePack());
const normal = Object.values(catalog.cards).filter(card => !card.hyper && card.maxCopies > 0);
const hyper = Object.values(catalog.cards).find(card => card.hyper)!;
const preset = (name: string, cards: string[]): DeckPreset => ({ id: `preset-${name}`, name, cards });

// 一台假的站点数据：单测跑在 node 里，本机没有 localStorage，读写都得走这一份（也顺手验损坏数据）。
const fakeStorage = (initial: string | null = null) => {
  const bag = new Map<string, string>();
  if (initial !== null) bag.set(DECK_PRESET_STORAGE_KEY, initial);
  return { getItem: (key: string) => bag.get(key) ?? null, setItem: (key: string, value: string) => { bag.set(key, value); }, dump: () => bag.get(DECK_PRESET_STORAGE_KEY) };
};

describe('FB-088 预设本身的数据形状', () => {
  it('drops entries it cannot read and clamps the ones it keeps', () => {
    const messy = [
      preset('甲', normal.slice(0, 3).map(card => card.id)),
      { id: '乙', name: '  有空格的名字  ', cards: [...Array.from({ length: DECK_PRESET_CARDS + 3 }, () => normal[0].id), 42, ''] },
      { id: '丙', cards: ['x'] },
      { name: '没有 ID', cards: ['x'] },
      null,
      preset('甲', ['dup']),
    ] as unknown as unknown[];
    const kept = normalizeDeckPresets(messy);
    // 最后那条「甲」与第一条同一个 ID（这个测试里的 ID 由名字派生），按 ID 重复只留先出现的那一份。
    expect(kept.map(item => item.id)).toEqual(['preset-甲', '乙']);
    // 名字两边去空格、裁到上限；卡片裁到 10 张，非字符串那两条直接掉。
    expect(kept[1].name).toBe('有空格的名字');
    expect(kept[1].cards.length).toBe(DECK_PRESET_CARDS);
    // 空 cards 不是错（新建的预设就是空的），缺 ID 或名字空的整条丢。
    expect(kept.some(item => item.name === '没有 ID')).toBe(false);
  });

  it('caps the list at the storage limit instead of growing forever', () => {
    const many = Array.from({ length: DECK_PRESET_LIMIT + 6 }, (_, index) => preset(`p${index}`, [normal[0].id]));
    expect(normalizeDeckPresets(many).length).toBe(DECK_PRESET_LIMIT);
  });

  it('reads back what it wrote and shrugs off broken site data', () => {
    const storage = fakeStorage();
    expect(loadDeckPresets(storage)).toEqual([]);
    const saved = [preset('我的卡组 1', normal.slice(0, 4).map(card => card.id))];
    expect(saveDeckPresets(saved, storage)).toBe(true);
    expect(loadDeckPresets(storage)).toEqual(saved);
    // 名字太长的写进去就被夹短（界面输入框已经限了，这里是第二道，防手改站点数据）。
    saveDeckPresets([preset('很'.repeat(DECK_PRESET_NAME_LIMIT + 10), [])], storage);
    expect(loadDeckPresets(storage)[0].name.length).toBe(DECK_PRESET_NAME_LIMIT);
    // 站点数据被别的程序写坏／写成半截 JSON：交回空清单，不让界面整块崩掉。
    expect(loadDeckPresets(fakeStorage('not json'))).toEqual([]);
    expect(loadDeckPresets(fakeStorage('{"not":"an array"}'))).toEqual([]);
    // 没有站点数据的环境（无痕被浏览器拒了、或者压根不在浏览器里）：读空、写失败而不是抛错。
    expect(loadDeckPresets(undefined)).toEqual([]);
    expect(saveDeckPresets(saved, undefined)).toBe(false);
  });
});

describe('FB-090 一张卡能不能编进卡组', () => {
  it('says zero for hyper cards, blocked cards and works that cannot be carried', () => {
    expect(deckPresetLimitOf(catalog, normal[0].id)).toBe(normal[0].maxCopies);
    expect(deckPresetLimitOf(catalog, hyper.id)).toBe(0);
    expect(deckPresetLimitOf(catalog, 'no-such-card')).toBe(0);
    expect(deckPresetLimitOf(catalog, normal[1].id, [normal[1].id])).toBe(0);
    // DEV-205：起步卡占独立起步槽（每副只能投 1 张），也进不了预设——与 Hyper 卡同一条 blocked。
    const starter = Object.values(catalog.cards).find(card => card.starter)!;
    expect(deckPresetLimitOf(catalog, starter.id)).toBe(0);
    expect(deckPresetCardState(catalog, starter.id)).toBe('blocked');
    // 作者在工坊把「卡组携带上限」写成 0（只能靠效果进手的那种）＝ 不能编入卡组，与等待室隐藏它同一条判据。
    const zeroCopy = { ...catalog, cards: { ...catalog.cards, [normal[0].id]: { ...normal[0], maxCopies: 0 } } };
    expect(deckPresetLimitOf(zeroCopy, normal[0].id)).toBe(0);
  });
});

describe('FB-088 参加者的预设里有作品没上传到这间房（真人 2026-11-23 12:23：要提醒「作品未上传」）', () => {
  it('tells 未上传 apart from 这局用不了', () => {
    expect(deckPresetCardState(catalog, normal[0].id)).toBe('ready');
    // 房间目录里压根查不到＝这位参加者本机有、房主没上传到房间（多人局里最常见的撞车处）。
    expect(deckPresetCardState(catalog, '某件房里没有的作品')).toBe('missing');
    // 房里有、但这局不能作为构筑卡：Hyper、脚本失效被禁用、作者把携带上限写成 0——三种都算 blocked。
    expect(deckPresetCardState(catalog, hyper.id)).toBe('blocked');
    expect(deckPresetCardState(catalog, normal[1].id, [normal[1].id])).toBe('blocked');
    const zeroCopy = { ...catalog, cards: { ...catalog.cards, [normal[0].id]: { ...normal[0], maxCopies: 0 } } };
    expect(deckPresetCardState(zeroCopy, normal[0].id)).toBe('blocked');
  });

  it('counts them per preset so the picker can label a row before anyone applies it', () => {
    const mixed = preset('混着来', ['没上传A', '没上传A', hyper.id, normal[0].id]);
    expect(deckPresetIssueCounts(mixed, catalog)).toEqual({ missing: 2, blocked: 1 });
    expect(deckPresetIssueCounts(preset('都齐', [normal[0].id]), catalog)).toEqual({ missing: 0, blocked: 0 });
    expect(deckPresetIssueCounts(undefined, catalog)).toEqual({ missing: 0, blocked: 0 });
  });

  it('reports why each card got left out, grouped by that reason', () => {
    const options = { size: 20, maxCopiesOf: (id: string) => deckPresetLimitOf(catalog, id), stateOf: (id: string) => deckPresetCardState(catalog, id) };
    const a = preset('甲', ['没上传的甲', hyper.id, normal[0].id, normal[0].id]);
    const shortfall = deckPresetShortfall([a], options);
    expect(shortfall.applied).toEqual([normal[0].id, normal[0].id]);
    // 界面那两句话（「作品未上传：…」「这间房里有、但这局用不了：…」）就靠这两条 reason 分开。
    expect(shortfall.dropped).toEqual([
      { id: '没上传的甲', count: 1, reason: 'missing' },
      { id: hyper.id, count: 1, reason: 'blocked' },
    ]);
    expect(shortfall.unfilled).toBe(18);
  });

  it('still calls the 17 / 20 case a plain over-limit drop when the caller passes no reason', () => {
    const shared = normal[0];
    const limitOf = (id: string) => (id === shared.id ? 3 : 4);
    const both = [shared.id, shared.id, shared.id, normal[1].id, normal[1].id, normal[2].id, normal[2].id, normal[3].id, normal[3].id, normal[4].id];
    // 不传 stateOf（概览页那种没有房间上下文的调用）就一律算「撞上限」，界面那句仍是「少投 N 张」。
    expect(deckPresetShortfall([preset('甲', both), preset('乙', both)], { size: 20, maxCopiesOf: limitOf }).dropped)
      .toEqual([{ id: shared.id, count: 3, reason: 'limit' }]);
  });
});

describe('FB-089 把预设拼成本局卡组', () => {
  const size10 = { size: 10, maxCopiesOf: (id: string) => deckPresetLimitOf(catalog, id) };
  const ten = (offset: number, each = 2) => {
    const cards: string[] = [];
    for (let copy = 0; copy < each; copy++) for (let index = 0; index < 5; index++) cards.push(normal[(index + offset) % 5].id);
    return cards.slice(0, DECK_PRESET_CARDS);
  };

  it('fills exactly ten in a ten-card room and leaves the rest empty in a twenty-card room', () => {
    const one = preset('甲', ten(0));
    expect(applyDeckPresets([one], size10)).toEqual(one.cards);
    // 他举的第一个例子：20 张那一档只挑了一份预设 → 10 / 20，不自动补。
    const inTwenty = applyDeckPresets([one], { ...size10, size: 20 });
    expect(inTwenty.length).toBe(10);
    expect(deckPresetShortfall([one], { ...size10, size: 20 }).unfilled).toBe(10);
  });

  it('trims the copies that exceed a card limit instead of failing', () => {
    // 他举的第二个例子：两份预设各带 3 张同一张卡，而那张最多带 3 份 → 这一张只进 3 份，整副 17 / 20。
    const shared = normal[0];
    const limitOf = (id: string) => (id === shared.id ? 3 : 4);
    const a = preset('甲', [shared.id, shared.id, shared.id, normal[1].id, normal[1].id, normal[2].id, normal[2].id, normal[3].id, normal[3].id, normal[4].id]);
    const b = preset('乙', [shared.id, shared.id, shared.id, normal[1].id, normal[1].id, normal[2].id, normal[2].id, normal[3].id, normal[3].id, normal[4].id]);
    const { applied, dropped } = deckPresetShortfall([a, b], { size: 20, maxCopiesOf: limitOf });
    expect(applied.length).toBe(17);
    expect(applied.filter(id => id === shared.id).length).toBe(3);
    // 没传 stateOf 时，少投一律记成「撞每张上限／牌位」那一种（界面上那句还是「少投 N 张」）。
    expect(dropped).toEqual([{ id: shared.id, count: 3, reason: 'limit' }]);
  });

  it('skips cards this match cannot use and never runs past the deck slots', () => {
    const blocked = preset('有失效卡', [hyper.id, 'gone', normal[0].id, normal[0].id]);
    expect(applyDeckPresets([blocked], size10)).toEqual([normal[0].id, normal[0].id]);
    // 两份各自合规、合起来仍撞每张上限：按预设顺序先到的先占位，后面的少投。
    const heavy = (offset: number) => preset(`重${offset}`, Array.from({ length: 4 }, () => normal[offset].id));
    const stacked = applyDeckPresets([heavy(0), heavy(0)], { size: 20, maxCopiesOf: id => (id === normal[0].id ? 5 : 4) });
    expect(stacked.filter(id => id === normal[0].id).length).toBe(5);
    // 牌位只有 20，两份共 20 张正好满；再来第三份也不会有第 21 张。
    const cap = { size: 20, maxCopiesOf: () => 10 };
    const three = [preset('一', Array.from({ length: 10 }, () => normal[0].id)), preset('二', Array.from({ length: 10 }, () => normal[1].id)), preset('三', Array.from({ length: 10 }, () => normal[2].id))];
    expect(applyDeckPresets(three, cap).length).toBe(20);
  });

  it('applies nothing when no preset is picked so the lobby can keep the hand-built deck', () => {
    expect(applyDeckPresets([], size10)).toEqual([]);
    expect(deckPresetShortfall([], size10)).toEqual({ applied: [], dropped: [], unfilled: 10 });
  });
});
