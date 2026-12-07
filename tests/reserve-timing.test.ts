import { describe, expect, it } from 'vitest';
import { advance, createGame } from '../src/engine/game';
import { expire, expireReserves } from '../src/engine/helpers';
import { grantReserve } from '../src/engine/reserves';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { validatePack } from '../src/shared/content';
import type { DurationUnit, GameState, ReserveDefinition } from '../src/shared/types';

function game() {
  const catalog = toCatalog(samplePack());
  const s = createGame(catalog, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `P${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog) })), 99);
  s.pending = undefined;
  s.tasks = [];
  return s;
}
function definition(s: GameState, unit: DurationUnit, stacking: 'stack' | 'cross' = 'cross') {
  const def: ReserveDefinition = { id: `${unit}-${stacking}`, kind: 'reserve', name: unit, author: '', description: '', revision: 1, unit, stacking, scripts: [] };
  (s.catalog.reserves ??= {})[def.id] = def;
  return def;
}
function start(s: GameState, turn: number, chapter = s.chapter) {
  s.pending = undefined;
  s.turn = turn;
  s.chapter = chapter;
  s.tasks = [{ type: 'turnStart' }];
  return advance(s);
}

describe('reserve duration timing', () => {
  it('ticks turn and eachTurn durations during extra turns but skips chapter duration', () => {
    let s = game();
    s.turnOrder = ['u0', 'u1', 'u2', 'u3'];
    s.turn = 0;
    grantReserve(s, definition(s, 'turn'), 'u0', 2, 1);
    grantReserve(s, definition(s, 'eachTurn'), 'u1', 2, 1);
    grantReserve(s, definition(s, 'chapter'), 'u2', 2, 1);
    s.chapter = 2;
    s.reserves!.find(reserve => reserve.definitionId === 'chapter-cross')!.chapterTick = { chapter: 2, player: 'u0' };
    s.extraTurns = { u0: 1 };
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect(s.extraTurn).toBe(true);
    expect(s.chapter).toBe(2);
    expect(s.reserves?.map(reserve => reserve.remaining)).toEqual([1, 1, 2]);
    s.pending = undefined;
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect(s.players[s.turn].id).toBe('u1');
    expect(s.extraTurn).toBe(false);
    expect(s.reserves?.map(reserve => reserve.remaining)).toEqual([2]);
  });
  it.each([0, 1, 3])('counts full rounds from granting seat %i, independently of owner and global boundaries', seat => {
    let s = game();
    s.turn = seat;
    grantReserve(s, definition(s, 'chapter'), 'u2', 2, 1);
    const chapter = s.chapter;
    for (let step = 1; step <= 8; step++) {
      const absolute = seat + step;
      s = start(s, absolute % 4, chapter + Math.floor(absolute / 4));
      expect(s.reserves?.[0]?.remaining).toBe(step < 4 ? 2 : step < 8 ? 1 : undefined);
      // Persist and restore mid-round without losing the granting seat.
      s = JSON.parse(JSON.stringify(s));
    }
  });

  it('does not consume a chapter-start grant on the immediately following turn start', () => {
    const s = game();
    grantReserve(s, definition(s, 'chapter'), 'u0', 1, 1);
    start(s, 0);
    expect(s.reserves?.[0]?.remaining).toBe(1);
    start(s, 0, s.chapter + 1);
    expect(s.reserves).toEqual([]);
  });

  it('refreshes stack timing and keeps crossed instances on independent schedules', () => {
    const s = game();
    const stack = definition(s, 'chapter', 'stack');
    const cross = definition(s, 'chapter');
    s.turn = 1;
    grantReserve(s, stack, 'u0', 1, 1);
    grantReserve(s, cross, 'u0', 1, 1);
    s.turn = 2;
    grantReserve(s, stack, 'u0', 2, 2);
    grantReserve(s, cross, 'u0', 1, 1);
    start(s, 1, s.chapter + 1);
    expect(s.reserves?.map(r => [r.definitionId, r.remaining, r.layers])).toEqual([[stack.id, 2, 3], [cross.id, 1, 1]]);
    start(s, 2);
    expect(s.reserves?.map(r => [r.definitionId, r.remaining, r.layers])).toEqual([[stack.id, 1, 3]]);
  });

  it('consumes eachTurn on any turn end, preserves own-turn timing and permanent duration', () => {
    const s = game();
    grantReserve(s, definition(s, 'eachTurn'), 'u2', 2, 1);
    grantReserve(s, definition(s, 'turn'), 'u2', 1, 1);
    grantReserve(s, definition(s, 'battle'), 'u2', 1, 1);
    grantReserve(s, definition(s, 'eachTurn'), 'u2', 'permanent', 1);
    expire(s, 'turn', 'u0');
    expect(s.reserves?.map(r => r.remaining)).toEqual([1, 1, 1, 'permanent']);
    expire(s, 'turn', 'u1');
    expect(s.reserves?.map(r => r.remaining)).toEqual([1, 1, 'permanent']);
    expire(s, 'turn', 'u2');
    expireReserves(s, 'battle');
    expect(s.reserves?.map(r => r.remaining)).toEqual(['permanent']);
  });

  it('expires before turnStart hooks and supports a downed granting seat', () => {
    let s = game();
    const def = definition(s, 'chapter');
    def.scripts = [{ event: 'turnStart', body: [{ op: 'log', text: 'timing-listener' }] }];
    s.turn = 1;
    grantReserve(s, def, 'u1', 1, 1);
    s.players[1].ko = true;
    s = start(s, 1, s.chapter + 1);
    expect(s.reserves).toEqual([]);
    expect(s.events.some(e => e.text.includes('timing-listener'))).toBe(false);
    expect(s.pending?.kind).toBe('recover');
  });

  it('consumes a one-turn effect at the current turn end through the task loop', () => {
    let s = game();
    // FB-095 之后先手与走位是抽的；这条测的是「一回合」那份储备在该回合结束时消耗，
    // 所以把出手次序钉回席位顺序（2 号位后面该轮到 3 号位）。
    s.turnOrder = s.players.map(p => p.id);
    s.turn = 2;
    grantReserve(s, definition(s, 'eachTurn'), 'u0', 1, 1);
    grantReserve(s, definition(s, 'chapter'), 'u0', 1, 1);
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect(s.turn).toBe(3);
    expect(s.reserves?.map(r => r.definitionId)).toEqual(['chapter-cross']);
    expect(s.events.some(e => e.presentation?.type === 'reserve' && e.presentation.action === 'expire')).toBe(true);
  });

  it('starts legacy saved timers from the resumed current seat', () => {
    const s = game();
    const def = definition(s, 'chapter');
    s.turn = 2;
    s.reserves = [{ id: 'legacy', definitionId: def.id, owner: 'u0', layers: 1, remaining: 1 }];
    advance(s);
    expect(s.reserves[0].chapterTick).toEqual({ chapter: s.chapter + 1, player: 'u2' });
    start(s, 0, s.chapter + 1);
    expect(s.reserves[0].remaining).toBe(1);
    start(s, 2);
    expect(s.reserves).toEqual([]);
  });

  it('accepts the new unit in standalone and inline content', () => {
    const s = game();
    const def = definition(s, 'eachTurn');
    const pack = samplePack();
    pack.definitions.push(def);
    const card = pack.definitions.find(d => d.kind === 'card')!;
    if (card.kind === 'card') card.inlineReserves = [{ ...def, id: 'inline-each-turn' }];
    expect(validatePack(pack).definitions).toContainEqual(expect.objectContaining({ id: def.id, unit: 'eachTurn' }));
  });
});
