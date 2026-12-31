// FB-089（真人 2026-11-23 10:43：「给房间增加“卡组数量”设置……20张卡的情况下，每个卡组的空白hyper卡会变为
// 每个玩家投入4张」）与 FB-091（同日 10:51：「当设置为后者时，玩家通过战斗和卡片/角色效果以外的方式获得星星
// 以及抽卡的数量变为2倍，并且，跳过2级与4级。完成1/3级目标的时候直接升级为3/5级。（BOSS在有玩家达到5级时出现）」）
// 在引擎那一侧的回归。
//
// 这一波要钉住的两件事：
//   ① 不传这两项时与改之前**一字不差**——10 张、每人 2 张空白 Hyper、正常节奏；
//   ② 高速只翻「战斗与卡片／角色效果以外」那几条途径（章节开始收入、奖励格、经过奖励、星星拾取、抽卡格、慈善），
//      开局发牌、掉星与卡片／角色效果里的加星都不跟着翻。
import { describe, expect, it } from 'vitest';
import { advance, applyCommand, createGame, recoveryTarget, STAR_GOALS } from '../src/engine/game';
import { DEFAULT_MATCH_SETTINGS, blankHyperCount, matchDeckSize, matchTempo, tempoBossLevel, tempoDrawCount, tempoNormaGoals, tempoNextLevel, tempoStarGain } from '../src/shared/matchSettings';
import { BLANK_HYPER_ID } from '../src/shared/blankHyper';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import type { GameState } from '../src/shared/types';

// 内置那份内容只有 5 张普通卡片、每张 3 份（共 15 份），凑不出 20 张卡组，所以这份测试自己的目录把携带上限抬到
// 4 份（5 × 4 ＝ 20）。抬的是 `toCatalog` 现生成的那份对象，作品库与别的测试不受影响。
const baseCatalog = () => toCatalog(samplePack());
const bigCatalog = () => {
  const catalog = toCatalog(samplePack());
  for (const card of Object.values(catalog.cards)) if (!card.hyper) card.maxCopies = 4;
  return catalog;
};

const game = (catalog = baseCatalog(), settings = DEFAULT_MATCH_SETTINGS, seats = 2, seed = 99) => createGame(
  catalog, 'seed-orbit',
  Array.from({ length: seats }, (_, index) => ({ id: `u${index}`, name: `旅人${index}`, characterId: `seed-wanderer`, deck: defaultDeck(catalog, [], matchDeckSize(settings)) })),
  seed, 'tempo-test', false, settings,
);

/**
 * 只跑一步：把当前席位挪到某一类格子（或某个格子 ID）上，跑完这一步交回星星变化与抽到的张数。
 * `advance` 只在「没有待答、没结束、还有任务」时才推进（见 game.ts 那条 while），
 * 所以这里把上一轮留下的 pending／ended 一并清掉，不然这一步压根不会开始；
 * 席位按 ID 找回（有些格子会顺手把回合推进去），免得读错人。
 */
function runOnce(s: GameState, task: { type: 'panel'; panel: string } | { type: 'land' }) {
  const actor = s.players[s.turn].id;
  const before = s.players.find(player => player.id === actor)!;
  const starsBefore = Number(before.stars); const handBefore = before.hand.length;
  const state = advance({ ...s, pending: undefined, ended: false, tasks: [task] });
  const after = state.players.find(player => player.id === actor)!;
  return { state, stars: Number(after.stars) - starsBefore, drew: after.hand.length - handBefore };
}

/**
 * 把当前席位挪到本局这张地图上第一格某类格子，然后跑这一步。
 * 得排掉各位的家园格：`panelType` 会先把「谁的出生点」判成 home（game.ts 那条判定），
 * 于是找到的第一格 bonus 很可能其实是某人的家，跑出来的是「未达到 Norma」而不是星星收入。
 */
function runPanel(s: GameState, type: string) {
  const me = s.players[s.turn];
  const homes = new Set(s.players.map(player => player.home));
  const panel = s.catalog.maps[s.mapId].panels.find(item => item.type === type && !homes.has(item.id));
  if (!panel) throw new Error(`这张地图找不到不是任何人家园的 ${type} 格`);
  me.position = panel.id;
  return runOnce(s, { type: 'panel', panel: panel.id });
}

describe('FB-089 卡组数量', () => {
  it('reads ten and normal when the settings do not carry the new keys', () => {
    // 旧房间存档、旧客户端都没有这两条：一律退回改之前的行为。
    expect(matchDeckSize(undefined)).toBe(10);
    expect(matchDeckSize({})).toBe(10);
    expect(matchDeckSize({ deckSize: 15 as unknown as 10 })).toBe(10);
    expect(matchTempo(undefined)).toBe('normal');
    expect(matchTempo({ tempo: 'warp' as unknown as 'fast' })).toBe('normal');
    expect(matchTempo({ tempo: 'turbo' })).toBe('turbo');
    expect(blankHyperCount(10)).toBe(2);
    expect(blankHyperCount(20)).toBe(4);
  });

  it('seats twenty per player and doubles the blank Hyper cards in the shared deck', () => {
    // 开局发牌也是从这张公共牌堆里抽，所以这里把「开局手卡数量」设成 0，牌堆张数才等于投入张数。
    const catalog = bigCatalog();
    const steady = game(catalog, { ...DEFAULT_MATCH_SETTINGS, startHand: 0 });
    const roomy = game(catalog, { ...DEFAULT_MATCH_SETTINGS, deckSize: 20, startHand: 0 });
    // 2 真人 ＋ 2 补位 CPU（CPU 也按房主那一档凑卡组）＝ 四席：每席 10＋2 → 48，每席 20＋4 → 96。
    expect(steady.deck.length).toBe(4 * (10 + 2));
    expect(roomy.deck.length).toBe(4 * (20 + 4));
    const blanks = (s: GameState) => s.deck.filter(card => card.definitionId === BLANK_HYPER_ID).length;
    expect(blanks(steady)).toBe(4 * 2);
    expect(blanks(roomy)).toBe(4 * 4);
  });

  it('refuses a deck that is not exactly the size the room asked for', () => {
    const catalog = bigCatalog();
    // 这一档要 20 张而真人只带 10 张 → 当场点名，不静默少给（补位 CPU 反正也凑得出 20 张）。
    expect(() => createGame(
      catalog, 'seed-orbit',
      [{ id: 'u0', name: '甲', characterId: 'seed-wanderer', deck: defaultDeck(catalog, [], 10) }],
      99, 'tempo-test', false, { ...DEFAULT_MATCH_SETTINGS, deckSize: 20 },
    )).toThrow(/恰好 20 张/);
    // 10 张那一档没被这条改动惊动：带 20 张仍旧报「恰好 10 张」。
    expect(() => createGame(
      catalog, 'seed-orbit',
      [{ id: 'u0', name: '甲', characterId: 'seed-wanderer', deck: defaultDeck(catalog, [], 20) }],
      99, 'tempo-test', false,
    )).toThrow(/恰好 10 张/);
  });
});

describe('FB-091 高速节奏：翻倍的那几条与不翻的那几条', () => {
  const fast = { ...DEFAULT_MATCH_SETTINGS, tempo: 'fast' as const };

  it('doubles the chapter income and nothing else at the opening', () => {
    // 章节开始收入 ＝ level + floor(章节 / 5) ＝ 1 星，属于「战斗与卡片／角色效果以外」→ 高速给 2 星。
    expect(game().players.every(player => player.stars === 1)).toBe(true);
    expect(game(baseCatalog(), fast).players.every(player => player.stars === 2)).toBe(true);
    // 开局发牌走的是「对局设置」里那份「开局手卡数量」，不是抽卡：两档都按写的张数发，不跟着翻。
    expect(game(baseCatalog(), fast).players.every(player => player.hand.length === DEFAULT_MATCH_SETTINGS.startHand)).toBe(true);
  });

  it('draws twice as many cards on a draw panel', () => {
    expect(runPanel(game(), 'draw').drew).toBe(1);
    expect(runPanel(game(baseCatalog(), fast), 'draw').drew).toBe(2);
  });

  it('doubles a star pickup and never a star loss', () => {
    // 踩格拾取星星给的是「当前轮次」那颗数（第一章＝1 颗），这条确定性强，不用跟掷骰较劲。
    const pickup = (settings: typeof DEFAULT_MATCH_SETTINGS) => {
      const s = game(baseCatalog(), settings);
      const me = s.players[s.turn];
      s.pickups = [{ panel: me.position, kind: 'stars' }];
      return runOnce(s, { type: 'land' }).stars;
    };
    expect(pickup(DEFAULT_MATCH_SETTINGS)).toBe(1);
    expect(pickup(fast)).toBe(2);
    // 掉星不是「获得星星」：同一颗骰子两档扣走的一样多（拿 12 个种子找一个非零的结果，免得这条空转）。
    const loss = (settings: typeof DEFAULT_MATCH_SETTINGS, seedOffset: number) => runPanel(game(baseCatalog(), settings, 2, 99 + seedOffset), 'drop').stars;
    let seedOffset = -1;
    for (let index = 0; index < 12; index++) { if (loss(DEFAULT_MATCH_SETTINGS, index) !== 0) { seedOffset = index; break; } }
    expect(seedOffset).toBeGreaterThanOrEqual(0);
    expect(loss(fast, seedOffset)).toBe(loss(DEFAULT_MATCH_SETTINGS, seedOffset));
  });

  it('pays a bonus panel exactly twice', () => {
    // 同一份种子、同一条流程，只比节奏这一处：掷骰一致，差的正是那一道翻倍。
    const gain = (settings: typeof DEFAULT_MATCH_SETTINGS, seedOffset: number) => runPanel(game(baseCatalog(), settings, 2, 99 + seedOffset), 'bonus').stars;
    let seedOffset = -1;
    for (let index = 0; index < 12; index++) { if (gain(DEFAULT_MATCH_SETTINGS, index) > 0) { seedOffset = index; break; } }
    expect(seedOffset).toBeGreaterThanOrEqual(0);
    expect(gain(fast, seedOffset)).toBe(gain(DEFAULT_MATCH_SETTINGS, seedOffset) * 2);
  });

  it('skips levels 2 and 4 and brings the boss in at level 5', () => {
    const levelUp = (s: GameState, stars: number) => {
      const me = s.players[s.turn];
      me.stars = stars; me.norma = 'stars';
      return runOnce(s, { type: 'panel', panel: me.home }).state;
    };
    // 正常：1 级达成 → 2 级（这条之前一直是 +1 级）。
    const steady = game();
    expect(levelUp(steady, STAR_GOALS[0]).players[steady.turn].level).toBe(2);
    // 高速：1 级达成 → 3 级（跳过 2 级），这一刻还没到 Boss 那一档。
    const quick = game(baseCatalog(), fast);
    const toThree = levelUp(quick, STAR_GOALS[0]);
    expect(toThree.players[toThree.turn].level).toBe(3);
    expect(toThree.bossScheduled).toBe(false);
    expect(toThree.pending?.kind).toBe('norma');
    // 3 级达成 → 5 级（跳过 4 级），Boss 就在这一步排进下一章（他写的「BOSS在有玩家达到5级时出现」）。
    const toFive = levelUp(toThree, STAR_GOALS[2]);
    expect(toFive.players[toFive.turn].level).toBe(5);
    expect(toFive.bossScheduled).toBe(true);
    // 5 级达成就是获胜，不会再往上跳一档。
    const won = levelUp(toFive, STAR_GOALS[4]);
    expect(won.players[won.turn].level).toBe(5);
    expect(won.ended).toBe(true);
  });

  it('keeps the doubling rules in one place so the call sites cannot drift', () => {
    // 只有正数（进账）翻，掉星与零原样交回；张数同理。
    expect(tempoStarGain(fast, 7)).toBe(14);
    expect(tempoStarGain(fast, -7)).toBe(-7);
    expect(tempoStarGain(fast, 0)).toBe(0);
    expect(tempoStarGain(DEFAULT_MATCH_SETTINGS, 7)).toBe(7);
    expect(tempoDrawCount(fast, 2)).toBe(4);
    expect(tempoDrawCount(DEFAULT_MATCH_SETTINGS, 2)).toBe(2);
    // 跳档与 Boss 那一档：正常 +1／4 级起，高速 +2（不越过 5 级）／5 级起。
    expect(tempoNextLevel(fast, 1)).toBe(3);
    expect(tempoNextLevel(fast, 3)).toBe(5);
    expect(tempoNextLevel(fast, 4)).toBe(5);
    expect(tempoNextLevel(DEFAULT_MATCH_SETTINGS, 1)).toBe(2);
    expect(tempoBossLevel(fast)).toBe(5);
    expect(tempoBossLevel(DEFAULT_MATCH_SETTINGS)).toBe(4);
  });
});

describe('FB-091 极速节奏：高速的全部规则＋改目标＋打底', () => {
  const turbo = { ...DEFAULT_MATCH_SETTINGS, tempo: 'turbo' as const };

  it('keeps the fast tempo rules: doubling, level skips and the boss at 5', () => {
    // 翻倍、跳 2／4 级与 Boss 5 级都照高速这一档（真人 2026-12-30：「在快速模式的基础上」）。
    expect(game(baseCatalog(), turbo).players.every(player => player.stars === 2)).toBe(true);
    expect(runPanel(game(baseCatalog(), turbo), 'draw').drew).toBe(2);
    expect(tempoStarGain(turbo, 7)).toBe(14);
    expect(tempoDrawCount(turbo, 2)).toBe(4);
    expect(tempoNextLevel(turbo, 1)).toBe(3);
    expect(tempoNextLevel(turbo, 3)).toBe(5);
    expect(tempoBossLevel(turbo)).toBe(5);
  });

  it('shifts the Norma goals to the 1→2 / 2→3 / 4→5 portions', () => {
    // 极速的链是 1→3、3→5、5 级获胜，三段各取原游戏对应档的份量（真人原话「相当于原本 1 升 2、2 升 3、4 升 5 的份量」）。
    expect(tempoNormaGoals(turbo, 1)).toEqual({ stars: 10, wins: 0 });
    expect(tempoNormaGoals(turbo, 3)).toEqual({ stars: 30, wins: 2 });
    expect(tempoNormaGoals(turbo, 5)).toEqual({ stars: 120, wins: 9 });
    // 正常与高速一律沿用原表。
    expect(tempoNormaGoals(DEFAULT_MATCH_SETTINGS, 3)).toEqual({ stars: 70, wins: 5 });
    expect(tempoNormaGoals({ ...DEFAULT_MATCH_SETTINGS, tempo: 'fast' }, 3)).toEqual({ stars: 70, wins: 5 });
  });

  it('lifts every player below level 3 to 3 when someone reaches 5, each choosing Norma in seat order', () => {
    const s = game(baseCatalog(), turbo);
    const u0 = s.players[0]; const u1 = s.players[1];
    // u0 在 3 级、30 星（原 2 升 3 的份量）达成；u1 留在 1 级。
    u0.level = 3; u0.stars = 30; u0.norma = 'stars'; u0.position = u0.home;
    const state = runOnce(s, { type: 'panel', panel: u0.home }).state;
    // 达成者升到 5 级、Boss 排进下一章；留在 1 级的 u1 被打底抬到 3 级。
    expect(state.players[0].level).toBe(5);
    expect(state.players[1].level).toBe(3);
    expect(state.bossScheduled).toBe(true);
    // 先问达成者（5 级：120 星／9 胜），再按席位顺序问被抬的 u1（3 级：30 星／2 胜）。
    expect(state.pending?.kind).toBe('norma');
    expect(state.pending?.actor).toBe('u0');
    expect(state.pending?.options.map(option => option.label)).toEqual(['120 颗星星', '9 胜利数']);
    let next = applyCommand(state, 'u0', { id: 'x', choiceId: state.pending!.id, value: 'stars' });
    expect(next.players[0].norma).toBe('stars');
    expect(next.pending?.actor).toBe('u1');
    expect(next.pending?.options.map(option => option.label)).toEqual(['30 颗星星', '2 胜利数']);
    next = applyCommand(next, 'u1', { id: 'x', choiceId: next.pending!.id, value: 'wins' });
    expect(next.players[1].norma).toBe('wins');
  });

  it('wins at level 5 with the shifted goal — first to check at home, 119 stars is not enough', () => {
    const s = game(baseCatalog(), turbo);
    const u0 = s.players[0];
    u0.level = 5; u0.stars = 120; u0.norma = 'stars'; u0.position = u0.home;
    const state = runOnce(s, { type: 'panel', panel: u0.home }).state;
    expect(state.winner).toBe('u0');
    expect(state.ended).toBe(true);
    // 119 星不够（5 级目标是 120）：不获胜、也不弹 Norma，只留一条「未达到」。
    const near = game(baseCatalog(), turbo);
    near.players[0].level = 5; near.players[0].stars = 119; near.players[0].norma = 'stars'; near.players[0].position = near.players[0].home;
    const nearState = runOnce(near, { type: 'panel', panel: near.players[0].home }).state;
    expect(nearState.ended).toBe(false);
    expect(nearState.pending).toBeUndefined();
  });

  it('lowers every character REC by one in turbo', () => {
    // 内置玩家角色 REC 5 → 4：恢复目标读的是减量后的那份；正常与高速照旧 5。
    const turboGame = game(baseCatalog(), turbo);
    expect(turboGame.players.every(player => player.recovery === 4)).toBe(true);
    expect(recoveryTarget(turboGame.players[0].recovery)).toBe(4);
    const normal = game(baseCatalog());
    expect(normal.players.every(player => player.recovery === 5)).toBe(true);
    expect(recoveryTarget(normal.players[0].recovery)).toBe(5);
  });
});
