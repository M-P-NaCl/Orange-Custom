import { describe, expect, it } from 'vitest';
import { advance, createGame, getPlayerView } from '../src/engine/game';
import { passiveStatFixes, stat } from '../src/engine/helpers';
import { evaluatePassiveModifier, evaluatePassiveStatFixes } from '../src/engine/effects';
import { pinnedStatValue, emptyStatFixes, FIXABLE_STATS, isFixableStat } from '../src/shared/statFixes';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import { context } from '../src/engine/helpers';
import type { CardDefinition, GameState, PassiveEffect, Statement } from '../src/shared/types';

/**
 * FB-058（真人 2026-11-12 18:16 提的新需求）：常驻生效效果节点「属性固定」。
 * 他给的三条口径逐条钉：
 * ① 作用范围与「常驻属性修正」一致（那七项属性）；
 * ② 生效期间把指定属性固定为对应数量，结算排在属性修正之后（不会被属性修正再改变）；
 * ③ 同一个属性被复数个该效果影响时，以最晚的一个为准（同「骰子点数固定」）。
 * 前半截钉判定层（statFixes.ts），后半截钉引擎接线——读数、视图、来源消失后的回落。
 */
function game(): GameState {
  const c = toCatalog(samplePack());
  return createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
}
/** 一件只在指定人手里、带这份常驻图的 GIFT：常驻规则的收件人按「读它的那个席位」收口。 */
function gift(s: GameState, id: string, name: string, body: Statement[], hand: number = 0, definitionId: string = 'seed-pocket') {
  s.catalog.cards[id] = { ...s.catalog.cards[definitionId], id, name, cardType: 'gift', cost: 0, passiveEffect: { target: { kind: 'self' }, body } } as CardDefinition;
  s.players[hand].hand = [{ uid: `${id}-card`, definitionId: id }, ...(s.players[hand].hand ?? [])];
  return id;
}

describe('FB-058 passive stat fix', () => {
  it('keeps the fixable scope identical to the passive modifier scope', () => {
    // 与常驻属性修正在 stat() 里作用的那七项一致；骰子三项另有 FB-021 的合并口径，不参与固定。
    expect(FIXABLE_STATS).toEqual(['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses']);
    expect(isFixableStat('atk')).toBe(true);
    expect(isFixableStat('diceCount')).toBe(false);
    expect(isFixableStat('hp')).toBe(false);
    // 没钉这条属性时答 undefined（不能把「合计」当成固定值交回结算，否则没挂固定的属性也会被改写）。
    const fixes = emptyStatFixes();
    expect(pinnedStatValue(fixes, 'atk')).toBeUndefined();
    expect(Object.keys(fixes)).toEqual([]);
    expect(pinnedStatValue({ atk: 7 }, 'atk')).toBe(7);
    // 不在固定范围的属性一律答 undefined（hp / stars / 骰子三项都走各自的结算路径）。
    expect(pinnedStatValue({ atk: 7 } as never, 'hp')).toBeUndefined();
    expect(pinnedStatValue({ diceCount: 4 } as never, 'move')).toBeUndefined();
  });

  it('fixes the reading after passive modifiers and statuses, per seat', () => {
    const s = game();
    // 基础手牌上限 3，另给一条 +1 的临时状态修正：没有固定时读出 4。
    s.players[0].statuses = [{ id: 'st-1', sourceId: 'somewhere', sourcePlayer: 'u1', stat: 'handKeep', amount: 1, remaining: 3, unit: 'turn' }];
    expect(stat(s, 'u0', 'handKeep')).toBe(4);
    gift(s, 'fb058-hands', '固定手牌', [{ op: 'fixStat', stat: 'handKeep', amount: literal(2) }] as Statement[]);
    // ② 固定排在属性修正之后：状态修正与（下面的）常驻加值都不再改变它，也不是四则——直接就是这个数。
    expect(stat(s, 'u0', 'handKeep')).toBe(2);
    expect(passiveStatFixes(s, 'u0')).toEqual({ handKeep: 2 });
    // 另一件作品挂 +5 的常驻加值：加值照常参与合计，但读数仍是那个固定值
    // （这正是真人要的「结算在属性修正之后、不会再被属性修正改变」）。
    gift(s, 'fb058-plus', '加值作', [{ op: 'passiveModifier', stat: 'handKeep', amount: literal(5) }] as Statement[]);
    expect(stat(s, 'u0', 'handKeep')).toBe(2);
    // 同一件作品里既钉固定又挂加值也一样：固定赢（这条同时兜住「一条来源里两条语句各自收集」的接线）。
    s.catalog.cards['fb058-plus'].passiveEffect = {
      target: { kind: 'self' },
      body: [{ op: 'fixStat', stat: 'handKeep', amount: literal(2) }, { op: 'passiveModifier', stat: 'handKeep', amount: literal(5) }] as Statement[],
    } as PassiveEffect;
    expect(stat(s, 'u0', 'handKeep')).toBe(2);
    // 撤掉钉住那条（只剩 +5 的加值与 +1 的状态），读数立刻回到合计口径：3 + 5 + 1 = 9。
    s.players[0].hand = s.players[0].hand.filter(card => card.definitionId !== 'fb058-hands');
    s.catalog.cards['fb058-plus'].passiveEffect = { target: { kind: 'self' }, body: [{ op: 'passiveModifier', stat: 'handKeep', amount: literal(5) }] } as PassiveEffect;
    expect(passiveStatFixes(s, 'u0')).toEqual(emptyStatFixes());
    expect(stat(s, 'u0', 'handKeep')).toBe(9);
    // ① 只压读它的那个席位：u1 手里没有这两件作品，一处固定都收不到。
    s.players[0].hand = [{ uid: 'gift-a', definitionId: 'fb058-hands' }, ...s.players[0].hand];
    expect(passiveStatFixes(s, 'u1')).toEqual(emptyStatFixes());
    expect(stat(s, 'u1', 'handKeep')).toBe(3);
    // 随视图下发给界面的也是同一个数（侧栏那个「保留张数」不能与结算口径两套）。
    const view = getPlayerView(s, 'u0').players.find(player => player.id === 'u0')!;
    expect(view.handKeep).toBe(2);
    // 「禁用作品」这条调试开关按来源整份撤：钉住那份一禁用就没了（只剩另一件的 +5 加值与 +1 状态 → 9）。
    s.disabled = ['fb058-hands'];
    expect(passiveStatFixes(s, 'u0')).toEqual(emptyStatFixes());
    expect(stat(s, 'u0', 'handKeep')).toBe(9);
    // 一条来源里同时挂固定与加值时，禁用它两条一起没（这里把两件都禁用：只剩 +1 的状态 → 4）。
    s.disabled = ['fb058-hands', 'fb058-plus'];
    expect(passiveStatFixes(s, 'u0')).toEqual(emptyStatFixes());
    expect(stat(s, 'u0', 'handKeep')).toBe(4);
    // 作品不在手里时同样回落（这里只剩 +5 的加值与 +1 的状态）。
    s.disabled = [];
    s.players[0].hand = s.players[0].hand.filter(card => card.definitionId !== 'fb058-hands');
    expect(stat(s, 'u0', 'handKeep')).toBe(9);
  });

  it('lets the last settled fix win when several works pin the same stat', () => {
    const s = game();
    // ③ 真人那条「以最晚的一个为准（同骰子点数固定）」：不累加、不取最大，后结算的那条覆盖前一条。
    // 常驻来源按手牌顺序遍历，所以这里把手牌顺序写死，不靠 helper 的插入次序。
    gift(s, 'fb058-first', '先结算的固定', [{ op: 'fixStat', stat: 'atk', amount: literal(3) }] as Statement[]);
    gift(s, 'fb058-second', '后结算的固定', [{ op: 'fixStat', stat: 'atk', amount: literal(5) }] as Statement[]);
    s.players[0].hand = [{ uid: 'a', definitionId: 'fb058-second' }, { uid: 'b', definitionId: 'fb058-first' }];
    expect(passiveStatFixes(s, 'u0')).toEqual({ atk: 3 });
    expect(stat(s, 'u0', 'atk')).toBe(3);
    // 把两份顺序调过来就是另一个数——钉住「以最晚结算到的为准」，而不是「谁大谁生效」。
    s.players[0].hand = [{ uid: 'b', definitionId: 'fb058-first' }, { uid: 'a', definitionId: 'fb058-second' }];
    expect(passiveStatFixes(s, 'u0')).toEqual({ atk: 5 });
    expect(stat(s, 'u0', 'atk')).toBe(5);
    // 同一件作品里两条先后钉同一个属性也是同样口径：图里后执行的那条赢。
    s.catalog.cards['fb058-first'].passiveEffect = {
      target: { kind: 'self' },
      body: [{ op: 'fixStat', stat: 'atk', amount: literal(5) }, { op: 'fixStat', stat: 'atk', amount: literal(1) }] as Statement[],
    } as PassiveEffect;
    s.players[0].hand = [{ uid: 'b', definitionId: 'fb058-first' }];
    expect(passiveStatFixes(s, 'u0')).toEqual({ atk: 1 });
    expect(stat(s, 'u0', 'atk')).toBe(1);
    // 不同属性互不干扰，各钉各的。
    gift(s, 'fb058-def', '钉防御', [{ op: 'fixStat', stat: 'def', amount: literal(2) }] as Statement[]);
    expect(stat(s, 'u0', 'atk')).toBe(1);
    expect(stat(s, 'u0', 'def')).toBe(2);
  });

  it('still applies the existing stat bounds instead of trusting the raw fixed value', () => {
    const s = game();
    // 固定不会绕过原有规则造出界外数值：攻防躲上限 9、恢复至少 1、手牌上限与可用卡片次数至少 0（可用卡片次数上限 64）。
    gift(s, 'fb058-huge', '钉大的', [
      { op: 'fixStat', stat: 'atk', amount: literal(500) },
      { op: 'fixStat', stat: 'rec', amount: literal(0) },
      { op: 'fixStat', stat: 'cardUses', amount: literal(999) },
    ] as Statement[]);
    expect(stat(s, 'u0', 'atk')).toBe(9);
    expect(stat(s, 'u0', 'rec')).toBe(1);
    expect(stat(s, 'u0', 'cardUses')).toBe(64);
    // 手牌上限的 0 下限照常兜住：钉负数按 0 结算（钉 0 本身就是 0，不再被顶回 1）。
    s.catalog.cards['fb058-huge'].passiveEffect = { target: { kind: 'self' }, body: [{ op: 'fixStat', stat: 'handKeep', amount: literal(-2) }] } as PassiveEffect;
    expect(stat(s, 'u0', 'handKeep')).toBe(0);
    // 回合结束按这个上限弃牌的既有流程不受影响（能推进到投骰，且没抛错）。
    s.tasks = [{ type: 'standby' }];
    expect(advance(s).pending?.kind).toBe('standby');
  });

  it('reads the pinned value where the view and the battle read it', () => {
    const s = game();
    gift(s, 'fb058-atk', '钉战斗', [{ op: 'fixStat', stat: 'atk', amount: literal(4) }] as Statement[]);
    const me = getPlayerView(s, 'u0').players.find(player => player.id === 'u0')!;
    // 战斗窗口那份属性是服务端结算下发的（FB-013 口径），固定值要一起进去。
    expect(me.combat!.atk).toBe(4);
    // 「获取属性 → 攻击」这条读数（非只读图）同样看到固定值。
    expect(stat(s, 'u0', 'atk')).toBe(4);
  });

  it('keeps passive-graph queries reading the pre-fix value so the fix cannot recurse', () => {
    const s = game();
    // 与 FB-056 写在说明书里的那句同一条口径：常驻查询读的是修正（含固定）之前的值。
    const program: PassiveEffect = { body: [{ op: 'fixStat', stat: 'atk', amount: { op: 'read', target: { op: 'context', key: 'self' }, stat: 'atk' } }] as unknown as Statement[] };
    expect(evaluatePassiveStatFixes(s, 'fb058-self', program, context(s, 'u0'), 'u0', true)).toEqual({ atk: 0 });
    // 固定之后再看这条属性，读到的就是那个固定值（角色攻击本来是 0，这里钉成 6）。
    const pinned: PassiveEffect = { body: [{ op: 'fixStat', stat: 'atk', amount: literal(6) }] as Statement[] };
    s.catalog.characters['seed-wanderer'].passiveEffect = pinned;
    expect(stat(s, 'u0', 'atk')).toBe(6);
    // 常驻图里的属性查询仍然读固定之前（否则这条「+固定值」会把自己越滚越大）。
    expect(evaluatePassiveModifier(s, 'probe', { body: [{ op: 'passiveModifier', stat: 'atk', amount: { op: 'read', target: { op: 'context', key: 'self' }, stat: 'atk' } }] as unknown as Statement[] }, context(s, 'u0'), 'atk', 'u0', true)).toBe(0);
  });

  it('treats a broken passive graph as no fix at all instead of breaking the game', () => {
    const s = game();
    // 收件人指向一个不存在的单位：这条收集是只读查询，出错就当这份作品这次没贡献固定。
    const broken: PassiveEffect = { body: [{ op: 'fixStat', stat: 'atk', amount: literal(3), target: { op: 'literal', value: 'no-such-unit' } }] as Statement[] };
    expect(evaluatePassiveStatFixes(s, 'fb058-broken', broken, context(s, 'u0'), 'u0', true)).toEqual(emptyStatFixes());
    // 固定数值写成非有限（表达式除零这类）也整体作废，不会把属性钉成 NaN。
    const nanish: PassiveEffect = { body: [{ op: 'fixStat', stat: 'atk', amount: { op: 'binary', operator: '/', left: literal(1), right: literal(0) } }] as Statement[] };
    expect(evaluatePassiveStatFixes(s, 'fb058-nan', nanish, context(s, 'u0'), 'u0', true)).toEqual(emptyStatFixes());
    expect(stat(s, 'u0', 'atk')).toBe(0);
  });
});
