import { describe, expect, it } from 'vitest';
import { createGame, getPlayerView } from '../src/engine/game';
import { context, expireReserves, stat } from '../src/engine/helpers';
import { executeEffect } from '../src/engine/effects';
import { findReserve } from '../src/engine/reserves';
import { asNumber } from '../src/shared/effectValues';
import {
  parseStatTuneId, skipsReservePopup, STAT_TUNE_STATS, STAT_TUNE_UNITS, statTuneDefinition, statTuneId,
} from '../src/shared/statTuning';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
import type { CardDefinition, Expr, FixableStat, GameState, Hook, Statement } from '../src/shared/types';

/**
 * FB-066（真人 2026-11-13 01:19 提的新需求，全文在反馈表 `cli.mjs show FB-066`）：
 * 「卡片要一个暂时的属性调整就得各自单独做一份储备效果，很不灵活」——新节点「限时属性调整」内部
 * 授予一份引擎自带的合成储备，作者只选属性、幅度与持续时间。四条口径逐条钉：
 * ① 可调属性＝与「属性固定 / 常驻属性修正」同源那七项（FIXABLE_STATS 一份）；
 * ② 计时沿用现成储备的三档（回合 / 章节 / 战斗），持续时间填「永久」则持续到被收掉；
 * ③ 同一属性同一方向重复施加合并成一条（层数相加、剩余时间取最新一次），不同方向各算一行；
 * ④ 面板留一行、不弹储备窗（获得与到期都只写日志）。
 */
function game(): GameState {
  const catalog = toCatalog(samplePack());
  return createGame(catalog, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog) })), 99);
}
/** 一张只挂这段效果的卡片，用 onPlay 直接执行（与 tests/stat-fixes.test.ts 同一套现场写法）。 */
function card(s: GameState, body: Statement[]) {
  s.catalog.cards['fb066-source'] = { ...s.catalog.cards['seed-pocket'], id: 'fb066-source', name: '限时调整', cost: 0, scripts: [{ event: 'onPlay', body }] } as CardDefinition;
  return { sourceId: 'fb066-source', hook: 'onPlay' as Hook, context: context(s, 'u0') };
}
const tune = (stat: FixableStat, amount: number, duration: Expr | number, unit: 'turn' | 'chapter' | 'battle' | 'eachTurn'): Statement => ({
  op: 'adjustStatTimed', target: self, stat, amount: literal(amount),
  duration: typeof duration === 'number' ? literal(duration) : duration, unit,
});

describe('FB-066 泛用的限时属性调整（内部走引擎自带的储备）', () => {
  it('合成定义的清单与判定', () => {
    // ① 属性范围与「属性固定」同源那七项，骰子三项不参与；② 单位就是现成储备那三档。
    expect([...STAT_TUNE_STATS]).toEqual(['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses']);
    expect([...STAT_TUNE_UNITS]).toEqual(['turn', 'chapter', 'battle', 'eachTurn']);
    const id = statTuneId('atk', 'up', 'turn');
    expect(id).toBe('__tune:atk:up:turn');
    expect(parseStatTuneId(id)).toEqual({ stat: 'atk', direction: 'up', unit: 'turn' });
    // 任何一段取值不对、或者根本不是这个形式都答 undefined（作者写死的普通作品 ID 不会被当成内部储备）。
    expect(parseStatTuneId('__tune:hp:up:turn')).toBeUndefined();
    expect(parseStatTuneId('__tune:atk:up:eternal')).toBeUndefined();
    expect(parseStatTuneId('__tune:atk:sideways:turn')).toBeUndefined();
    expect(parseStatTuneId('seed-pocket')).toBeUndefined();
    // 面板与明细都要能从 ID 查到这份定义（findReserve 是那条唯一的通道）。
    const definition = findReserve(game().catalog, id)!;
    expect(definition.name).toBe('攻击提升');
    expect(definition.kind).toBe('reserve');
    expect(definition.unit).toBe('turn');
    // ③ 同方向重复施加合并成一条：stacking 必须是 stack（grantReserve 里那条合并写法）。
    expect(definition.stacking).toBe('stack');
    // 层数就是调整量，所以这份定义每层只写 ±1。
    expect(definition.passive).toEqual({ atk: 1 });
    expect(findReserve(game().catalog, statTuneId('atk', 'down', 'battle'))!.name).toBe('攻击降低');
    expect(statTuneDefinition('__tune:def:down:chapter')!.passive).toEqual({ def: -1 });
    // 同一个 ID 每次答同一份对象，免得面板与日志两边读到两个名字。
    expect(statTuneDefinition(id)).toBe(definition);
    // ④ 这类内部储备不弹储备窗；作者自己做的储备效果照旧弹。
    expect(skipsReservePopup(id)).toBe(true);
    expect(skipsReservePopup('seed-pocket')).toBe(false);
  });

  it('① 读数按层数改，两个回合后自己到期，全程不弹储备窗', () => {
    const s = game();
    expect(asNumber(stat(s, 'u0', 'atk'))).toBe(0);
    const run = executeEffect(s, card(s, [tune('atk', 2, 2, 'turn')]));
    expect(run.trace.error).toBeUndefined();
    expect(asNumber(stat(run.state, 'u0', 'atk'))).toBe(2);
    // 面板那一行看得到：视图下发这条实例，名字与计时单位都从合成定义读。
    const row = getPlayerView(run.state, 'u0').reserves?.[0];
    expect(row?.definitionId).toBe('__tune:atk:up:turn');
    expect(row?.owner).toBe('u0');
    expect(row?.layers).toBe(2);
    expect(row?.remaining).toBe(2);
    // 日志写一行「谁的哪项属性提高几、持续几个回合」，但没有演出（真人：这类储备可以不做弹窗演出）。
    const gain = run.state.events.filter(event => event.text.includes('攻击提高 2')).at(-1);
    expect(gain?.text).toContain('自身回合计时');
    expect(gain?.presentation).toBeUndefined();
    // 到期：剩余时间一轮一轮往下走，层数不变，所以读数在消失之前一直是那个数（与作者自制储备同一条口径）。
    let next = run.state;
    expireReserves(next, 'turn', 'u0');
    expect(asNumber(stat(next, 'u0', 'atk'))).toBe(2);
    expect(next.reserves).toHaveLength(1);
    expireReserves(next, 'turn', 'u0');
    expect(asNumber(stat(next, 'u0', 'atk'))).toBe(0);
    expect(next.reserves).toHaveLength(0);
    const expired = next.events.filter(event => event.text.includes('攻击提升')).at(-1);
    expect(expired?.presentation).toBeUndefined();
  });

  it('② 三档计时各走各的，永久要到时被收掉', () => {
    const s = game();
    // 按章节计时的一条不会被回合结束带走（沿用现成 expireReserves 对 definition.unit 的判定）。
    const chapter = executeEffect(s, card(s, [tune('handKeep', 1, 1, 'chapter')]));
    expect(chapter.trace.error).toBeUndefined();
    expect(chapter.state.reserves?.[0].definitionId).toBe('__tune:handKeep:up:chapter');
    expect(stat(chapter.state, 'u0', 'handKeep')).toBe(4);
    expireReserves(chapter.state, 'turn', 'u0');
    expect(stat(chapter.state, 'u0', 'handKeep')).toBe(4);
    chapter.state.chapter++;
    expireReserves(chapter.state, 'chapter', 'u0');
    expect(stat(chapter.state, 'u0', 'handKeep')).toBe(3);
    const turnState = game();
    const eachTurn = executeEffect(turnState, card(turnState, [tune('atk', 2, 1, 'eachTurn')]));
    expect(eachTurn.trace.error).toBeUndefined();
    expect(stat(eachTurn.state, 'u0', 'atk')).toBe(2);
    expireReserves(eachTurn.state, 'eachTurn');
    expect(stat(eachTurn.state, 'u0', 'atk')).toBe(0);
    // 「永久」＝持续时间那一路给无穷大，与「授予储备」同一种写法（真人 11-13 确认沿用现成三档 + 永久）。
    // 注意现场只建一次：activation 里的 context 与作品都取自那份状态，跨状态用会报「效果来源不存在」。
    const foreverState = game();
    const forever = executeEffect(foreverState, card(foreverState, [tune('cardUses', 2, { op: 'literal', value: { infinity: 1 } }, 'turn')]));
    expect(forever.trace.error).toBeUndefined();
    expect(forever.state.reserves?.[0].remaining).toBe('permanent');
    expireReserves(forever.state, 'turn', 'u0');
    expireReserves(forever.state, 'turn', 'u0');
    // 基础「可用卡片次数」1，加两层就是 3；永久这条不会被回合结束带走。
    expect(stat(forever.state, 'u0', 'cardUses')).toBe(3);
  });

  it('③ 同一属性同一方向合并成一条，不同方向各算一行', () => {
    const s = game();
    const twice = executeEffect(s, card(s, [tune('atk', 2, 3, 'turn'), tune('atk', 3, 1, 'turn')]));
    expect(twice.trace.error).toBeUndefined();
    const up = twice.state.reserves?.filter(effect => effect.definitionId === '__tune:atk:up:turn');
    expect(up).toHaveLength(1);
    expect(up?.[0].layers).toBe(5);
    // 剩余时间取最新一次（grantReserve 里 stack 那条合并写法就是这个口径），不是相加也不是取长。
    expect(up?.[0].remaining).toBe(1);
    expect(asNumber(stat(twice.state, 'u0', 'atk'))).toBe(5);
    // 反方向是另一份定义：面板上两行、层数不互抵，读数才是两者相加的结果。
    const down = executeEffect(twice.state, card(twice.state, [tune('atk', -1, 2, 'turn')]));
    const rows = down.state.reserves?.filter(effect => effect.definitionId.startsWith('__tune:atk:')).map(effect => `${effect.definitionId}:${effect.layers}`).sort();
    expect(rows).toEqual(['__tune:atk:down:turn:1', '__tune:atk:up:turn:5']);
    expect(asNumber(stat(down.state, 'u0', 'atk'))).toBe(4);
  });

  it('幅度算成 0 什么都不改，只留一行说明', () => {
    const s = game();
    const zero = executeEffect(s, card(s, [tune('atk', 0, 2, 'turn')]));
    expect(zero.trace.error).toBeUndefined();
    expect(zero.state.reserves ?? []).toHaveLength(0);
    expect(asNumber(stat(zero.state, 'u0', 'atk'))).toBe(0);
    expect(zero.state.events.some(event => event.text.includes('攻击没有变化'))).toBe(true);
  });

  it('这份内部储备不进作品库、导出与目录，也不跟着作品失效消失', () => {
    const s = game();
    const run = executeEffect(s, card(s, [tune('atk', 2, 2, 'turn')]));
    // 不在 catalog 的任何一格里：作品库、.ojpack 导出、「查找作品 ID」与节点常量下拉都看不见它。
    expect(run.state.catalog.reserves?.['__tune:atk:up:turn']).toBeUndefined();
    expect(Object.values(run.state.catalog.cards).some(work => work.id === '__tune:atk:up:turn')).toBe(false);
    // 但按 ID 现合成就能读到名字，所以存档、面板与日志都不会回落成 ID（与 FB-052 空白 Hyper 同一条口径）。
    expect(findReserve(run.state.catalog, '__tune:atk:up:turn')?.name).toBe('攻击提升');
    // 挂它的作品整个失效后，这条储备仍留在身上（ReserveInstance 不记来源作品），要收掉只能等时间到或走实例操作——
    // 与作者自制的独立储备同一条口径，本波不给它另开一条清理规则。
    const cloned = structuredClone(run.state);
    cloned.disabled.push('fb066-source');
    expect(asNumber(stat(cloned, 'u0', 'atk'))).toBe(2);
  });
});
