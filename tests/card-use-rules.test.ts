import { describe, expect, it } from 'vitest';
import { advance, applyCommand, createGame, getPlayerView } from '../src/engine/game';
import { cardPassiveRules } from '../src/engine/helpers';
import {
  cardMatchesUseFilter, cardUseFilterIsEmpty, cardUseFilterSummary, cardUseRestriction, effectiveCardCost, emptyCardPassiveRules, usableInBattle,
  type CardPassiveRules,
} from '../src/shared/cardUseRules';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import type { CardDefinition, GameState, Statement } from '../src/shared/types';

/**
 * FB-056：常驻节点「使用卡片限制」与「使用费用修正」。
 * 前半截钉判定层那几条真人拍死的口径（空条件、先加后乘、多条「只能」取并集）；
 * 后半截钉引擎接线：出卡候选、实扣的星、以及随视图下发给界面的那份修正后费用——
 * 三处必须同源，不能出现「列表里有这张、点下去才发现扣错星」。
 */
function game(): GameState {
  const c = toCatalog(samplePack());
  return createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
}
const definition = (over: Partial<CardDefinition>): CardDefinition => ({
  id: 'probe', kind: 'card', name: '探针卡', description: '', author: '', revision: 1,
  cardType: 'battle', cost: 3, level: 1, maxCopies: 2, hyper: false, scripts: [], tags: [],
  ...over,
} as CardDefinition);
const rules = (partial: Partial<CardPassiveRules>): CardPassiveRules => ({ restrictions: [], adjustments: [], ...partial });
const source = { sourceId: 'giver', sourceName: '限制作' };

describe('card use restrictions and cost adjustments (FB-056)', () => {
  it('opens the battle card window only to battle cards and cards marked battleUsable', () => {
    // 卡片属性「可以在战斗中使用」（battleUsable）：非战斗卡要勾上才进那份候选；战斗卡不看这一条
    // （它的类型本来就要求在战斗里用）。这一条不改卡片类型，也不改待机的出卡候选（game.ts 的 usableCards）。
    expect(usableInBattle(definition({ cardType: 'battle' }))).toBe(true);
    expect(usableInBattle(definition({ cardType: 'battle', battleUsable: false }))).toBe(true);
    expect(usableInBattle(definition({ cardType: 'boost' }))).toBe(false);
    expect(usableInBattle(definition({ cardType: 'boost', battleUsable: true }))).toBe(true);
    // 陷阱、旗帜这类也认这一条：它们进得了战斗窗口，落点仍按自己的类型（引擎那两条用例钉在 tests/engine.test.ts）。
    expect(usableInBattle(definition({ cardType: 'trap', battleUsable: true }))).toBe(true);
    expect(usableInBattle(definition({ cardType: 'banner', battleUsable: true }))).toBe(true);
    // 旧作品没有这个字段，答「不能在战斗里用」，与改前一字不差。
    expect(usableInBattle({ cardType: 'event' })).toBe(false);
  });

  it('treats an empty condition as nothing-blocks for cannot and blocks-all for canOnly', () => {
    const boost = definition({ cardType: 'boost' });
    expect(cardUseFilterIsEmpty({})).toBe(true);
    expect(cardMatchesUseFilter(boost, {})).toBe(false);
    // 「不能」+ 空条件：谁都没被排除，等于没这条限制。
    expect(cardUseRestriction(rules({ restrictions: [{ mode: 'cannot', ...source }] }), boost)).toBeUndefined();
    // 「只能」+ 空条件：命中集为空，一张都不能用（真人 2026-11-12 拍的另一半）。
    expect(cardUseRestriction(rules({ restrictions: [{ mode: 'canOnly', ...source }] }), boost)?.mode).toBe('canOnly');
  });

  it('matches the filter fields reused from the work-browser picker', () => {
    const boost = definition({ cardType: 'boost', cost: 2, level: 2, hyper: true, tags: ['新', '限定'] });
    expect(cardMatchesUseFilter(boost, { cardType: 'boost' })).toBe(true);
    expect(cardMatchesUseFilter(boost, { cardType: 'trap' })).toBe(false);
    expect(cardMatchesUseFilter(boost, { hyper: 'yes' })).toBe(true);
    expect(cardMatchesUseFilter(boost, { hyper: 'no' })).toBe(false);
    // -1 是不限；0 是真实数值，不算不限。
    expect(cardMatchesUseFilter(boost, { costMin: -1, costMax: -1, levelMin: 1, levelMax: 2 })).toBe(true);
    expect(cardMatchesUseFilter(boost, { costMin: 0, costMax: 3 })).toBe(true);
    expect(cardMatchesUseFilter(boost, { costMax: 1 })).toBe(false);
    expect(cardMatchesUseFilter(boost, { levelMin: 3 })).toBe(false);
    // 标签：含任一 / 含全部两种算法，'#' 前缀、逗号与空格分隔都认。
    expect(cardMatchesUseFilter(boost, { tags: '#新, 别的' })).toBe(true);
    expect(cardMatchesUseFilter(boost, { tags: '新，别的', tagMode: 'any' })).toBe(true);
    expect(cardMatchesUseFilter(boost, { tags: '新,别的', tagMode: 'all' })).toBe(false);
    expect(cardMatchesUseFilter(boost, { tags: '新,限定', tagMode: 'all' })).toBe(true);
    // 各组条件是「且」的关系：类型对上了但区间不认，仍算不命中。
    expect(cardMatchesUseFilter(boost, { cardType: 'boost', costMin: 5 })).toBe(false);
  });

  it('unions every canOnly rule and rejects on any cannot rule', () => {
    const both = rules({ restrictions: [
      { mode: 'canOnly', cardType: 'boost', ...source },
      { mode: 'canOnly', cardType: 'trap', ...source },
    ] });
    expect(cardUseRestriction(both, definition({ cardType: 'boost' }))).toBeUndefined();
    expect(cardUseRestriction(both, definition({ cardType: 'trap' }))).toBeUndefined();
    expect(cardUseRestriction(both, definition({ cardType: 'gift' }))?.mode).toBe('canOnly');
    const mixed = rules({ restrictions: [
      { mode: 'canOnly', cardType: 'boost', ...source },
      { mode: 'cannot', cardType: 'boost', tags: '限定', tagMode: 'any', ...source },
    ] });
    // 同一张卡既被放开又被排除时，排除赢（限制比放开更保守）。
    expect(cardUseRestriction(mixed, definition({ cardType: 'boost', tags: ['限定'] }))?.mode).toBe('cannot');
    expect(cardUseRestriction(mixed, definition({ cardType: 'boost' }))?.mode).toBeUndefined();
  });

  it('merges several cost adjustments by adding first, then multiplying each, flooring and clamping at zero', () => {
    // 3 - 1 + 2 = 4 → ×2 → ×0.5 = 4（先累加再加乘，FB-021 骰子那套风格）。
    const merged = rules({ adjustments: [
      { mode: 'add', amount: -1, ...source },
      { mode: 'add', amount: 2, ...source },
      { mode: 'multiply', amount: 2, ...source },
      { mode: 'multiply', amount: 0.5, ...source },
    ] });
    expect(effectiveCardCost(3, merged)).toBe(4);
    // 向下取整：1 × 1.5 = 1.5 → 1。
    expect(effectiveCardCost(1, rules({ adjustments: [{ mode: 'multiply', amount: 1.5, ...source }] }))).toBe(1);
    // 负加值不会扣成负数。
    expect(effectiveCardCost(2, rules({ adjustments: [{ mode: 'add', amount: -5, ...source }] }))).toBe(0);
    // 倍率 0＝免费；倍率为负这种没意义的输入不参与，免得把费用乘成负数。
    expect(effectiveCardCost(4, rules({ adjustments: [{ mode: 'multiply', amount: 0, ...source }] }))).toBe(0);
    expect(effectiveCardCost(4, rules({ adjustments: [{ mode: 'multiply', amount: -2, ...source }] }))).toBe(4);
    // 没有修正时原样返回，且不动调用方传进来的规则集。
    const untouched = rules({ adjustments: [] });
    expect(effectiveCardCost(6, untouched)).toBe(6);
    expect(untouched.adjustments).toEqual([]);
    expect(effectiveCardCost(6, emptyCardPassiveRules())).toBe(6);
  });

  it('writes one readable line for the details panel instead of dumping the raw config', () => {
    const cannot = cardUseFilterSummary({ cardType: 'boost', costMin: 1, costMax: -1, tags: '新,限定' });
    expect(cannot).toContain('增益');
    expect(cannot).toContain('费用 1–·');
    expect(cannot).toContain('新、限定');
    expect(cardUseFilterSummary({})).toContain('没填任何条件');
    // 明细句子由 effectText 拼：主语是表达式片段，条件摘要则由判定层给，两边共用一份。
    expect(cardUseFilterSummary({ cardType: 'trap' })).toContain('陷阱');
  });

  it('collects the rules only for the seat that reads them and feeds candidates, stars and the view from one source', () => {
    const s = game();
    // 用一张只在 u0 手里的 GIFT 当来源：常驻修正是按「读它的那个席位」收口的，四人共用角色卡时要能区分开。
    s.catalog.cards['fb056-gift'] = {
      ...s.catalog.cards['seed-pocket'], id: 'fb056-gift', name: '限制作', cardType: 'gift', cost: 0,
      passiveEffect: { target: { kind: 'self' }, body: [
        { op: 'restrictCardUse', mode: 'cannot', cardType: 'boost', costMin: 5 },
        { op: 'adjustCardCost', mode: 'add', amount: literal(2) },
        { op: 'adjustCardCost', mode: 'multiply', amount: literal(2) },
      ] as Statement[] },
    };
    // seed-rest 是费用 5 的增益卡（要被压住），seed-pocket 是费用 0 的增益卡（要放开，用来测费用合并）。
    s.players[0].hand = [
      { uid: 'gift-card', definitionId: 'fb056-gift' },
      { uid: 'probe-costly', definitionId: 'seed-rest' },
      { uid: 'probe-cheap', definitionId: 'seed-pocket' },
    ];
    s.players[1].hand = [{ uid: 'other-cheap', definitionId: 'seed-pocket' }];
    s.players[0].stars = 30;

    const mine = cardPassiveRules(s, 'u0');
    expect(mine.restrictions).toHaveLength(1);
    expect(mine.restrictions[0].sourceName).toBe('限制作');
    expect(mine.adjustments.map(item => [item.mode, item.amount])).toEqual([['add', 2], ['multiply', 2]]);
    // 别人手里没这张 GIFT，一条规则都不该收到（限制只压读它的那个席位）。
    expect(cardPassiveRules(s, 'u1')).toEqual(emptyCardPassiveRules());

    const cheap = s.catalog.cards['seed-pocket'], pricey = s.catalog.cards['seed-rest'];
    // 「不能用费用 ≥5 的增益卡」：贵的这张被压住，便宜的那张照常。
    expect(cardUseRestriction(mine, pricey)?.sourceName).toBe('限制作');
    expect(cardUseRestriction(mine, cheap)).toBeUndefined();
    // 费用：先累加（+2）再逐条乘（×2），(0+2)×2=4；若先乘后加会得 2，这条就是钉顺序的。
    const cost = effectiveCardCost(cheap.cost, mine);
    expect(cost).toBe(4);

    s.pending = undefined;
    s.tasks = [{ type: 'standby' }];
    const prompted = advance(s);
    expect(prompted.pending?.kind).toBe('standby');
    const offered = (prompted.pending?.options ?? []).map(option => option.value);
    expect(offered).toContain('probe-cheap');
    expect(offered).not.toContain('probe-costly');

    const me = getPlayerView(prompted, 'u0').players.find(player => player.id === 'u0')!;
    expect(me.cardCosts?.[cheap.id]).toEqual({ cost, from: '限制作' });
    expect(me.cardBlocked?.[pricey.id]).toBe('限制作');
    // 别人看自己的手牌不受这份规则影响。
    const other = getPlayerView(prompted, 'u1').players.find(player => player.id === 'u1')!;
    expect(other.cardCosts).toEqual({});
    expect(other.cardBlocked).toEqual({});

    // 真打出这张卡：扣的星就是修正后的数（seed-pocket 自己还会送 5 星，故终点是 30 - 4 + 5）。
    const played = applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'probe-cheap' });
    expect(played.players.find(player => player.id === 'u0')!.stars).toBe(30 - cost + 5);
    // 被限制那张即便硬发命令也进不了选项（界面不给点，服务端也不放行）。
    expect(() => applyCommand(prompted, 'u0', { id: 'test', choiceId: prompted.pending!.id, value: 'probe-costly' })).toThrow();
  });

  it('lets a fractional multiplier actually multiply instead of being truncated to zero (FB-056 复验返工)', () => {
    // 真人 11-12 15:29 把这条打回：「使用乘法试图降低费用时（尝试的情况是乘 0.33333），费用会直接变为 0」。
    // 根因不在合并口径，而在读「修正数值」的那一步用了通用的 numeric()——它 Math.trunc 成整数，
    // 0.33333 一进门就被压成 0，于是任何倍率都变成「乘 0」。口径要的是只在最后一步向下取整。
    const s = game();
    s.catalog.cards['fb056-fraction'] = {
      ...s.catalog.cards['seed-pocket'], id: 'fb056-fraction', name: '打折作', cardType: 'gift', cost: 0,
      passiveEffect: { target: { kind: 'self' }, body: [
        { op: 'adjustCardCost', mode: 'multiply', amount: literal(0.33333) },
      ] as Statement[] },
    };
    s.players[0].hand = [{ uid: 'fraction-gift', definitionId: 'fb056-fraction' }, { uid: 'probe-dear', definitionId: 'seed-rest' }];
    const rules = cardPassiveRules(s, 'u0');
    // 收集到的必须是作者写的那个原值，而不是被截断后的 0。
    expect(rules.adjustments.map(item => item.amount)).toEqual([0.33333]);
    // 费用 5 × 0.33333 = 1.66665 → 向下取整成 1 星（打回前这里是 0）。
    expect(effectiveCardCost(5, rules)).toBe(1);
    const me = getPlayerView(s, 'u0').players.find(player => player.id === 'u0')!;
    expect(me.cardCosts?.['seed-rest']).toEqual({ cost: 1, from: '打折作' });
    // 加值同理：-0.5 也按原值参与（5 - 0.5 = 4.5 → 4 星），不会被截成「减 0」。
    s.catalog.cards['fb056-fraction'].passiveEffect = {
      target: { kind: 'self' }, body: [{ op: 'adjustCardCost', mode: 'add', amount: literal(-0.5) }],
    } as NonNullable<CardDefinition['passiveEffect']>;
    expect(cardPassiveRules(s, 'u0').adjustments.map(item => item.amount)).toEqual([-0.5]);
    expect(effectiveCardCost(5, cardPassiveRules(s, 'u0'))).toBe(4);
  });

  it('snaps binary float dust without turning a genuine fraction into a whole star', () => {
    // 0.1 这种小数在二进制里乘十次会得到 0.9999999999999999，向下取整就白少一星——那是浮点噪声，不是口径。
    const noisy = rules({ adjustments: [
      { mode: 'add', amount: 1, ...source },
      { mode: 'multiply', amount: 0.1, ...source },
      { mode: 'multiply', amount: 10, ...source },
    ] });
    expect(9 + 1).toBe(10);
    expect(effectiveCardCost(9, noisy)).toBe(10);
    // 但真的差着一星不会被糊过去：0.33333 乘在费用 3 上就是 0.99999，按真人拍的向下取整仍是 0 星。
    expect(effectiveCardCost(3, rules({ adjustments: [{ mode: 'multiply', amount: 0.33333, ...source }] }))).toBe(0);
    expect(effectiveCardCost(6, rules({ adjustments: [{ mode: 'multiply', amount: 0.5, ...source }] }))).toBe(3);
    // 负倍率这种没意义的写法不参与（口径：只会压价不会倒贴）。
    expect(effectiveCardCost(4, rules({ adjustments: [{ mode: 'multiply', amount: -2, ...source }] }))).toBe(4);
  });
});
