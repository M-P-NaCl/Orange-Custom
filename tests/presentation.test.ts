import { playbackSteps } from '../src/components/playbackSteps';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { logEventSource } from '../src/components/MatchLog';
import { enqueuePresentation, blocksChoice, presentationDuration, presentationBattleSides, isBannerCue, BANNER_QUEUE_MS, BANNER_DWELL_MS, pawnFloatFor } from '../src/components/presentationQueue';
// FB-079（真人 2026-11-13 22:17）：三档「游戏节奏」的停留倍数与「慢」的系数。
import { SLOW_PACE_MULTIPLIER, paceDwellScale } from '../src/client/presentationPace';
import { createGame, applyCommand, getPlayerView, advance } from '../src/engine/game';
import { changeStars, context, damageHp, drawCards, healHp, logDiscard, log, moveUnit, presentationOrigin, refreshGiftActives, stat, type HookEvent } from '../src/engine/helpers';
import { capturePresentation } from '../src/shared/presentationState';
import { DEFAULT_REGION } from '../src/shared/regions';
import { executeEffect } from '../src/engine/effects';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
// FB-120 第二轮：动作层的候选就是这张表——加了动作却忘了配套 CSS 豁免，下面那条走查会当场红。
import { DISPLAY_MOTION_LABELS } from '../src/shared/labels';
import type { GameEvent, PresentationData } from '../src/shared/types';

const event = (seq: number, presentation?: PresentationData): GameEvent => ({ seq, kind: 'info', chapter: 1, text: 'test', presentation });
function scene() {
  const catalog = toCatalog(samplePack());
  return createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }]);
}
describe('presentation queue', () => {
  it('labels log entries with the same source text the popups use (FB-033)', () => {
    const s = scene();
    const origin = presentationOrigin(s, 'seed-brave');
    expect(origin).toBeTruthy();
    // 演出里已经带来源的事件：日志直接用同一份文案，两边不会各写一套。
    const cue: GameEvent = { seq: 1, chapter: 1, kind: 'info', text: '星星 +2', presentation: { type: 'resource', actor: 'u0', resource: 'stars', delta: 2, source: origin } };
    expect(logEventSource(cue, s.catalog)).toBe(origin);
    // 没有演出数据的条目按 sourceId 反查作品名兜一条；两处都没有就不显示来源行。
    expect(logEventSource({ ...cue, presentation: undefined, sourceId: 'seed-brave' }, s.catalog)).toBe(origin);
    expect(logEventSource({ ...cue, presentation: undefined }, s.catalog)).toBeUndefined();
    expect(logEventSource({ ...cue, presentation: undefined, sourceId: 'no-such-work' }, s.catalog)).toBeUndefined();
    // DEV-249：主动效果也是一类可署名来源——日志兜底那条与弹窗的 presentationOrigin 同一把查法。
    (s.catalog.actives ??= {})['probe-a'] = { id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' } as never;
    expect(logEventSource({ ...cue, presentation: undefined, sourceId: 'probe-a' }, s.catalog)).toBe('主动效果「探针」');
  });
  it('gives the author notice time to read and never squeezes out the dice cue (FB-032)', () => {
    const short = event(1, { type: 'notice', actor: 'u0', text: '小心陷阱' });
    const long = event(2, { type: 'notice', actor: 'u0', text: `这${'么'.repeat(40)}长` });
    expect(presentationDuration(long, false)).toBeGreaterThan(presentationDuration(short, false));
    expect(presentationDuration(long, false)).toBeLessThanOrEqual(3_200);
    // 作者弹得再多，骰子弹窗也不能被挤掉（FB-002 的口径：提示弹窗与星星同档，先让路）。
    const queue = enqueuePresentation([], [
      event(3, { type: 'roll', actor: 'u0', purpose: '前进', raw: 3, total: 5, dice: 1 }),
      ...Array.from({ length: 9 }, (_, index) => event(10 + index, { type: 'notice', actor: `u${index}`, text: `提示 ${index}` })),
    ]);
    expect(queue).toHaveLength(7);
    expect(queue.some(item => item.presentation?.type === 'roll')).toBe(true);
    expect(queue.filter(item => item.presentation?.type === 'notice')).toHaveLength(6);
  });
  it('keeps initiative on the left through defense and counterattacks after the live battle is gone', () => {
    const start = event(1, { type: 'battle', actor: 'first', target: 'second' });
    const history = { events: [start], battle: undefined };
    for (const type of ['attack', 'defend', 'evade'] as const) {
      const cue = event(2, { type, actor: 'second', target: 'first', raw: 3, total: 3 });
      expect(presentationBattleSides(history, cue)).toEqual({ attacker: 'first', defender: 'second' });
      cue.presentation = { type, actor: 'second', target: 'first', battle: { attacker: 'first', defender: 'second' } };
      expect(presentationBattleSides({ events: [], battle: undefined }, cue)).toEqual({ attacker: 'first', defender: 'second' });
    }
    expect(presentationBattleSides(history, start)).toEqual({ attacker: 'first', defender: 'second' });
  });

  it('groups contiguous waiting steps without changing a playing route or joining across warps', () => {
    const roll = event(1, { type: 'roll', actor: 'u0', raw: 2, total: 2, dice: 1, purpose: '前进' });
    const a = event(2, { type: 'move', actor: 'u0', path: ['a', 'b'], method: 'walk' });
    const b = event(3, { type: 'move', actor: 'u0', path: ['b', 'c'], method: 'walk' });
    const warp = event(4, { type: 'move', actor: 'u0', path: ['c', 'z'], method: 'warp' });
    const queue = enqueuePresentation([roll], [a, b, warp]);
    expect(queue).toHaveLength(3);
    expect(queue[1].presentation).toMatchObject({ path: ['a', 'b', 'c'], method: 'walk' });
    expect(queue[2]).toBe(warp);
    expect(enqueuePresentation([a], [b])[0]).toBe(a);
    expect(presentationDuration(queue[1], false)).toBe(960);
    expect(presentationDuration(warp, false)).toBe(960);
    expect(presentationDuration(warp, true)).toBe(0);
  });

  it('ignores script chatter, supports legacy cues and deduplicates updates', () => {
    const cue = event(2, { type: 'turn', actor: 'u0' });
    expect(enqueuePresentation([], [event(1), cue, cue])).toEqual([cue]);
    expect(enqueuePresentation([cue], [cue])).toEqual([cue]);
    expect(enqueuePresentation([], [{ ...event(3), kind: 'roll' }])).toHaveLength(1);
    expect(enqueuePresentation([], [{ ...event(4), kind: 'card', sourceId: 'private' }])).toHaveLength(0);
  });
  it('folds a card activation cue together with its star cost into one step', () => {
    const s = scene(); s.capturePresentation = true;
    const p = s.players[0];
    p.stars = 20;
    const before = getPlayerView(s, 'u0');
    changeStars(p, -5, s);
    const costSeq = s.events.at(-1)!.seq;
    log(s, '使用了', 'card', { presentation: { type: 'card', actor: p.id, cardId: 'seed-brave' } });
    const steps = playbackSteps(before, getPlayerView(s, 'u0'));
    expect(steps).toHaveLength(2);
    expect(steps[0].events.at(-1)?.presentation).toMatchObject({ type: 'card', cardId: 'seed-brave', cost: 5 });
    // 日志仍逐条保留，只是星星消耗不再作为独立演出出现。
    const cost = steps[0].events.find(item => item.seq === costSeq)!;
    expect(cost.text).toContain('星星');
    expect(cost.presentation).toBeUndefined();
    // 没有费用（或费用为 0）的出卡与陷阱触发保持原样。
    const other = getPlayerView(s, 'u0');
    log(s, '放置的陷阱已触发', 'card', { presentation: { type: 'card', actor: 'u1', cardId: 'seed-trip' } });
    const plain = playbackSteps(other, getPlayerView(s, 'u0'))[0].events.at(-1)!.presentation;
    expect(plain).toEqual({ type: 'card', actor: 'u1', cardId: 'seed-trip' });
  });
  it('folds a star cost across invisible logs (music, field, refresh) into the card cue', () => {
    // 扣星与出卡之间只隔无演出数据的日志（音乐切换 / 换场地 / 洗牌）：相邻性按最后一条带演出数据的事件算。
    const s = scene(); s.capturePresentation = true;
    const p = s.players[0]; p.stars = 20;
    const before = getPlayerView(s, 'u0');
    changeStars(p, -5, s);
    log(s, '音乐选择已更新', 'info');
    log(s, '使用了', 'card', { presentation: { type: 'card', actor: p.id, cardId: 'seed-brave' } });
    const steps = playbackSteps(before, getPlayerView(s, 'u0'));
    expect(steps).toHaveLength(2);
    expect(steps[0].events.at(-1)?.presentation).toMatchObject({ type: 'card', cardId: 'seed-brave', cost: 5 });
    // 一条带演出数据的事件隔在中间就不再并：费用仍单独弹。
    const other = scene(); other.capturePresentation = true;
    const q = other.players[0]; q.stars = 20;
    const base = getPlayerView(other, 'u0');
    changeStars(q, -5, other);
    log(other, '抽牌', 'card', { presentation: { type: 'draw', actor: q.id, count: 1 } });
    log(other, '使用了', 'card', { presentation: { type: 'card', actor: q.id, cardId: 'seed-brave' } });
    const broken = playbackSteps(base, getPlayerView(other, 'u0'));
    expect(broken).toHaveLength(4);
    expect(broken[0].events.at(-1)?.presentation).toMatchObject({ type: 'resource', resource: 'stars', delta: -5 });
    expect(broken[2].events.at(-1)?.presentation).toEqual({ type: 'card', actor: q.id, cardId: 'seed-brave' });
  });
  // DEV-246：演出快照的玩家也带主动效果——逐帧回放（playbackSteps）用快照玩家覆盖 `players` 之后，
  // 手牌栏不会在演出期间把礼物卡附加的主动效果闪掉（那个「使用卡片／移动期间临时消失、追平才回来」）。
  it('keeps gift actives on every playback step so the hand bar does not flicker (DEV-246)', () => {
    const catalog = toCatalog(samplePack());
    (catalog.actives ??= {})['probe-a'] = { id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' } as never;
    catalog.cards['probe-gift'] = { id: 'probe-gift', kind: 'card', name: '探针礼物', description: '', author: 'a', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], activeIds: ['probe-a'] } as never;
    const s = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog, ['probe-gift']) }]);
    s.players[0].hand = [{ uid: 'g1', definitionId: 'probe-gift', generated: true }];
    refreshGiftActives(s, 'u0');
    s.capturePresentation = true;
    const before = getPlayerView(s, 'u0');
    log(s, '使用了', 'card', { presentation: { type: 'card', actor: 'u0', cardId: 'seed-brave' } });
    const steps = playbackSteps(before, getPlayerView(s, 'u0'));
    expect(steps.length).toBeGreaterThan(1);
    for (const step of steps) {
      const me = step.players.find(p => p.id === 'u0')!;
      expect(me.actives?.some(a => a.definitionId === 'probe-a'), '回放步里 u0 的主动效果不该丢').toBe(true);
    }
  });
  it('keeps a music card and a field card cost inside the card cue (engine order)', () => {
    // 真引擎顺序：扣星 →（音乐切换日志）→ 出卡；场地卡无音乐时同样隔一条音乐日志。
    const song = { source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' } as const;
    const musicScene = scene(); musicScene.capturePresentation = true;
    const mp = musicScene.players[0]; mp.stars = 20;
    musicScene.catalog.cards['seed-pocket'].music = song;
    mp.hand.push({ uid: 'music-card', definitionId: 'seed-pocket' });
    const beforeMusic = getPlayerView(musicScene, 'u0');
    const played = executeEffect(musicScene, { sourceId: 'seed-pocket', hook: 'onPlay', context: context(musicScene, 'u0'), cardUid: 'music-card', cost: 5, discard: true }, [], true).state;
    const musicSteps = playbackSteps(beforeMusic, getPlayerView(played, 'u0'));
    expect(musicSteps[0].events.at(-1)?.presentation).toMatchObject({ type: 'card', cardId: 'seed-pocket', cost: 5 });
    const fieldScene = scene(); fieldScene.capturePresentation = true;
    const fp = fieldScene.players[0]; fp.stars = 20;
    fieldScene.catalog.cards['probe-field'] = { id: 'probe-field', kind: 'card', name: '场地', description: '', author: 'x', revision: 1, scripts: [], cardType: 'field', cost: 5, level: 1, maxCopies: 1, hyper: false } as never;
    fp.hand.push({ uid: 'field-card', definitionId: 'probe-field' });
    const beforeField = getPlayerView(fieldScene, 'u0');
    const unfolded = executeEffect(fieldScene, { sourceId: 'probe-field', hook: 'onPlay', context: context(fieldScene, 'u0'), cardUid: 'field-card', cost: 5, discard: true, place: 'field' }, [], true).state;
    const fieldSteps = playbackSteps(beforeField, getPlayerView(unfolded, 'u0'));
    expect(fieldSteps).toHaveLength(2);
    expect(fieldSteps[0].events.at(-1)?.presentation).toMatchObject({ type: 'card', cardId: 'probe-field', cost: 5 });
  });
  it('announces a batch discard as one hidden cue carrying the actual count', () => {
    const s = scene(); s.capturePresentation = true;
    s.catalog.cards['test-discard'] = { ...s.catalog.cards['seed-pocket'], id: 'test-discard', name: '测试弃牌', cost: 0, scripts: [{ event: 'onPlay', body: [{ op: 'discard', target: self, count: literal(2) }] }] };
    const p = s.players[0];
    p.hand = [{ uid: 'd1', definitionId: 'seed-brave' }, { uid: 'd2', definitionId: 'seed-pocket' }, { uid: 'd3', definitionId: 'seed-rest' }];
    const before = getPlayerView(s, 'u0');
    const played = executeEffect(s, { sourceId: 'test-discard', hook: 'onPlay', context: context(s, p.id) }).state;
    const fresh = played.events.filter(event => event.seq > (before.events.at(-1)?.seq ?? 0));
    const lines = fresh.filter(event => event.presentation?.type === 'discard');
    // 与抽牌同为暗牌：一次弃牌只发一条，只公布张数；FB-004 后带上触发它的作品来源。
    expect(lines).toHaveLength(1);
    expect(lines[0].presentation).toEqual({ type: 'discard', actor: 'u0', count: 2, source: '卡片「测试弃牌」' });
    expect(lines[0].text).toContain('丢弃了 2 张卡片');
    for (const id of ['seed-brave', 'seed-pocket']) {
      const name = played.catalog.cards[id].name;
      expect(fresh.some(event => (event.text ?? '').includes(name))).toBe(false);
    }
  });
  it('folds adjacent discards by one seat into a single cue', () => {
    const s = scene(); s.capturePresentation = true;
    const before = getPlayerView(s, 'u0');
    logDiscard(s, 'u0', 1);
    logDiscard(s, 'u0', 2);
    const steps = playbackSteps(before, getPlayerView(s, 'u0'));
    expect(steps[0].events.at(-1)?.presentation).toMatchObject({ type: 'discard', actor: 'u0', count: 3 });
    expect(steps[0].events.filter(item => item.presentation?.type === 'discard')).toHaveLength(1);
    // 日志仍逐条保留。
    expect(steps[0].events.filter(item => (item.text ?? '').includes('丢弃了'))).toHaveLength(2);
  });
  it('bounds waiting cues and preserves playing cue and climaxes', () => {
    const first = event(1, { type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
    const win = event(2, { type: 'victory', actor: 'u0' });
    const queue = enqueuePresentation([first, win], Array.from({ length: 40 }, (_, i) => event(i + 3, { type: 'draw', actor: 'u0', count: 1 })));
    expect(queue).toHaveLength(7);
    expect(queue[0]).toBe(first);
    expect(queue).toContain(win);
  });
  it('never trims dice cues out of an overflowing queue (FB-002)', () => {
    // 事件密集时队列按优先级裁剪，但掷骰弹窗不能被丢掉——
    // 之前骰子弹窗被裁后状态直接结算，表现为「骰子没弹窗却自动投出」。
    const head = event(1, { type: 'move', actor: 'u0', path: ['a', 'b'], method: 'walk' });
    const dice = event(200, { type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
    const battleDice = event(201, { type: 'attack', actor: 'u0', target: 'npc-wild', raw: 5, total: 6, battle: { attacker: 'u0', defender: 'npc-wild' } });
    const crowd = Array.from({ length: 14 }, (_, i) => event(i + 20, { type: 'card', actor: 'u0', cardId: `bulk-${i}` }));
    const queue = enqueuePresentation([head], [...crowd, dice, battleDice]);
    expect(queue.length).toBeLessThanOrEqual(7);
    expect(queue[0]).toBe(head);
    expect(queue.some(item => item.seq === 200)).toBe(true);
    expect(queue.some(item => item.seq === 201)).toBe(true);
  });
  it('merges pending resource changes, using their actual bounded deltas', () => {
    const queue = enqueuePresentation([], [event(1, { type: 'turn', actor: 'u0' }),
      event(2, { type: 'resource', actor: 'u0', resource: 'stars', delta: -2 }),
      event(3, { type: 'resource', actor: 'u0', resource: 'stars', delta: 5 })]);
    expect(queue).toHaveLength(2);
    expect(queue[1].presentation).toMatchObject({ delta: 3 });
  });
  it('only blocks key cues and uses shorter static hints in reduced mode', () => {
    const roll = event(1, { type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 8, dice: 1 });
    expect(blocksChoice(roll)).toBe(true);
    expect(blocksChoice(event(2, { type: 'resource', actor: 'u0', resource: 'hp', delta: -2 }))).toBe(false);
    expect(blocksChoice()).toBe(false);
    expect(presentationDuration(roll, false)).toBe(1350);
    expect(presentationDuration(roll, true)).toBe(1000);
    expect(presentationDuration(event(3, { type: 'norma', actor: 'u0', level: 3 }), false)).toBe(2050);
  });
  it('scales only the popup dwell for the slow presentation pace (FB-079)', () => {
    // 真人 2026-11-13 22:17：「关闭动画」那颗开关换成「游戏节奏」（无 / 快 / 慢），慢＝弹窗停留放大到 1.5 倍。
    const roll = event(1, { type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 8, dice: 1 });
    const norma = event(2, { type: 'norma', actor: 'u0', level: 3 });
    const warp = event(3, { type: 'move', actor: 'u0', path: ['p0', 'p1', 'p2'], method: 'warp' });
    const walk = event(4, { type: 'move', actor: 'u0', path: ['p0', 'p1', 'p2'], method: 'walk' });
    expect(paceDwellScale('fast')).toBe(1);
    expect(paceDwellScale('none')).toBe(1);
    expect(paceDwellScale('slow')).toBe(SLOW_PACE_MULTIPLIER);
    expect(presentationDuration(roll, false, paceDwellScale('slow'))).toBe(Math.round(1350 * 1.5));
    expect(presentationDuration(norma, false, paceDwellScale('slow'))).toBe(Math.round(2050 * 1.5));
    // 棋盘上走格子那一段不按节奏放大——那是移动演出，不是弹窗；「无」仍是原来的 1000 毫秒 / 移动 0。
    expect(presentationDuration(walk, false, paceDwellScale('slow'))).toBe(presentationDuration(walk, false));
    expect(presentationDuration(warp, false, paceDwellScale('slow'))).toBe(960);
    expect(presentationDuration(roll, true, paceDwellScale('none'))).toBe(1000);
    expect(presentationDuration(walk, true)).toBe(0);
    // 不传第三个参数就是原来的时长：FB-032 / FB-057 / FB-065 那些口径一个都没动。
    expect(presentationDuration(roll, false)).toBe(1350);
  });
  it('uses the requested area durations for none, fast and slow (2026-12-28)', () => {
    const area = event(1, { type: 'area', actor: 'u0', region: { ...DEFAULT_REGION, x: 450, y: 380, angle: 0, size: 180, aperture: 120, width: 48 } });
    expect(presentationDuration(area, true, paceDwellScale('none'))).toBe(750);
    expect(presentationDuration(area, false, paceDwellScale('fast'))).toBe(1000);
    expect(presentationDuration(area, false, paceDwellScale('slow'))).toBe(1750);
  });
  it('runs the common draw / discard / reserve popups on the same clock as stars and HP (FB-065)', () => {
    // 真人 11-13 01:18：这三类一局里最常见，整体时长与星星、HP 那档统一。
    const resource = event(1, { type: 'resource', actor: 'u0', resource: 'stars', delta: 2 });
    for (const cue of [
      event(2, { type: 'draw', actor: 'u0', count: 2 }),
      event(3, { type: 'discard', actor: 'u0', count: 1 }),
      event(4, { type: 'reserve', actor: 'u0', reserveId: 'seed-reserve', name: '加速', action: 'gain', amount: 1 }),
    ]) {
      expect(presentationDuration(cue, false)).toBe(presentationDuration(resource, false));
      expect(presentationDuration(cue, true)).toBe(700);
    }
    // 掷骰与结算级没被这条顺手带快；挡不挡选择仍按原口径（横条类型一律不挡，含 reserve）。
    expect(presentationDuration(event(5, { type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 8, dice: 1 }), false)).toBe(1350);
    expect(presentationDuration(event(6, { type: 'norma', actor: 'u0', level: 3 }), false)).toBe(2050);
    expect(blocksChoice(event(7, { type: 'draw', actor: 'u0', count: 1 }))).toBe(false);
    expect(blocksChoice(event(8, { type: 'reserve', actor: 'u0', reserveId: 'r', name: 'n', action: 'gain' }))).toBe(false);
    // 出场动画与停留时长同源：这三类共用的暗牌背要在 800 毫秒里走完（600ms + 180ms，与 .cue-resource 同款）。
    const css = readFileSync(new URL('../src/components/game-presentation.css', import.meta.url), 'utf8');
    expect(css).toContain('animation: draw-flight 600ms ease-out 180ms both');
    expect(css).toContain('animation: discard-flight 600ms ease-out 180ms both');
    expect(css).not.toContain('draw-flight 650ms');
    expect(css).not.toContain('discard-flight 650ms');
  });
  it('keeps the seven banner types on the fixed 700ms queue clock and never blocks choice (DEV-234)', () => {
    const cues = [
      event(1, { type: 'resource', actor: 'u0', resource: 'hp', delta: -2 }),
      event(2, { type: 'draw', actor: 'u0', count: 1 }),
      event(3, { type: 'discard', actor: 'u0', count: 1 }),
      event(4, { type: 'cardTransfer', actor: 'u0', from: 'u1' }),
      event(5, { type: 'cardGenerated', actor: 'u0', count: 1 }),
      event(6, { type: 'reserve', actor: 'u0', reserveId: 'r', name: 'n', action: 'gain' }),
      event(7, { type: 'fieldEvent', actor: '', event: '疾行', name: '疾行', text: '疾行' }),
    ];
    for (const cue of cues) {
      expect(isBannerCue(cue)).toBe(true);
      expect(presentationDuration(cue, false)).toBe(BANNER_QUEUE_MS);
      expect(presentationDuration(cue, true)).toBe(BANNER_QUEUE_MS);
      expect(presentationDuration(cue, false, 1.5)).toBe(BANNER_QUEUE_MS);
      expect(blocksChoice(cue)).toBe(false);
    }
    expect(BANNER_QUEUE_MS).toBe(700);
    expect(BANNER_DWELL_MS).toBe(3200);
    expect(isBannerCue(event(8, { type: 'card', actor: 'u0', cardId: 'seed-brave' }))).toBe(false);
    expect(isBannerCue(event(9, { type: 'notice', actor: 'u0', text: '提示' }))).toBe(false);
    const css = readFileSync(new URL('../src/components/game-presentation.css', import.meta.url), 'utf8');
    expect(css).toContain('.presentation-banner-stack{position:absolute;top:92px;right:10px');
    expect(css).toContain('animation:banner-shrink 3200ms linear both');
  });
  it('floats banner events above the pawn with icon and colour by kind and direction (DEV-240)', () => {
    expect(pawnFloatFor(event(1, { type: 'resource', actor: 'u0', resource: 'stars', delta: 2 }))).toMatchObject({ actorId: 'u0', kind: 'stars', direction: 'gain', text: '+2 ✦' });
    expect(pawnFloatFor(event(2, { type: 'resource', actor: 'u0', resource: 'hp', delta: -2 }))).toMatchObject({ kind: 'hp', direction: 'loss', text: '-2 ♥' });
    expect(pawnFloatFor(event(3, { type: 'draw', actor: 'u0', count: 2 }))).toMatchObject({ kind: 'card', direction: 'gain', text: '+2 🂡' });
    expect(pawnFloatFor(event(4, { type: 'cardTransfer', actor: 'u0', from: 'u1' }))).toMatchObject({ kind: 'card', direction: 'gain', text: '+1 🂡' });
    expect(pawnFloatFor(event(5, { type: 'cardGenerated', actor: 'u0', count: 3 }))).toMatchObject({ kind: 'card', direction: 'gain', text: '+3 🂡' });
    expect(pawnFloatFor(event(6, { type: 'discard', actor: 'u0', count: 2 }))).toMatchObject({ kind: 'card', direction: 'loss', text: '-2 🂡' });
    expect(pawnFloatFor(event(7, { type: 'reserve', actor: 'u0', reserveId: 'r', name: '加速', action: 'gain' }))).toMatchObject({ kind: 'reserve', direction: 'gain', text: '+⚑ 加速' });
    expect(pawnFloatFor(event(8, { type: 'reserve', actor: 'u0', reserveId: 'r', name: '加速', action: 'consume', amount: 1 }))).toMatchObject({ kind: 'reserve', direction: 'loss', text: '-⚑ 加速 ×1' });
    expect(pawnFloatFor(event(9, { type: 'fieldEvent', actor: '', event: '疾行', name: '疾行', text: '疾行' }))).toBeUndefined();
    expect(pawnFloatFor(event(10, { type: 'card', actor: 'u0', cardId: 'seed-brave' }))).toBeUndefined();
    const css = readFileSync(new URL('../src/components/game-presentation.css', import.meta.url), 'utf8');
    expect(css).toContain('.pawn-float { font-size: 27px');
    expect(css).toContain('stroke-width: 5px');
    expect(css).toContain('.pawn-float--stars.gain { fill: #f3c038');
    expect(css).toContain('.pawn-float--card.loss { fill: #111');
  });
  it('keeps the held-work display badges looping through every motion gate (FB-120)', () => {
    // FB-120（真人 2026-11-30 那句「该功能不影响游戏节奏，暂不加开关」，并确认连系统「减少动效」也不压）：
    // 这三条循环动画要在 CSS 里点名走过三道全局闸门——游戏节奏「无」档那条 `.motion-reduced *`、
    // styles.css 里 `prefers-reduced-motion` 那条 `*:not(.full-motion)…`、以及本地验证夹具注入的 `*{animation:none!important}`。
    // 靠的是「更高权重 ＋ !important」，**不是把闸门删掉**：闸门本身必须还在，别的演出照旧受它管。
    const css = readFileSync(new URL('../src/components/game-presentation.css', import.meta.url), 'utf8');
    // 载体自带的四条：入场、光环那圈呼吸、环绕整圈自转与飘落三颗错相位下坠（后两条是第二轮那两档粒子载体）。
    for (const rule of [
      '.board-svg .board-pawn .pawn-display { animation: display-in 220ms ease-out !important; }',
      '.board-svg .board-pawn .pawn-display-ring { animation: display-breathe 3200ms ease-in-out infinite alternate !important; }',
      '.board-svg .board-pawn .pawn-display-orbit { animation: display-orbit-spin 24000ms linear infinite !important; }',
      '.board-svg .board-pawn .pawn-display-falling .pawn-display-particle { animation-name: display-fall !important; animation-duration: 1900ms !important; animation-timing-function: linear !important; animation-iteration-count: infinite !important; animation-delay: var(--display-fall-delay, 0s) !important; }',
    ]) expect(css).toContain(rule);
    // 动作层：`labels.ts` 里列了几个动作，CSS 就必须有几条「三级权重＋!important」的豁免——
    // 少一条就会被本地验证夹具那句 `*{animation:none!important}` 压成 none，浏览器里根本不会动。
    // 「擦除高光」是唯一不挂类、而是画一条 `.pawn-display-wipe` 光带的动作（带子要跟着本体走），所以单独钉它。
    for (const motion of Object.keys(DISPLAY_MOTION_LABELS).filter(name => name !== 'wipe')) {
      expect(css, `动作 ${motion} 缺一条穿过减动效闸门的豁免`).toMatch(
        new RegExp(`\\.board-svg \\.board-pawn \\.pawn-display-act-${motion} \\{ animation: [^}]+!important; \\}`),
      );
    }
    expect(css).toContain('.board-svg .board-pawn .pawn-display-wipe { animation: display-wipe 2400ms ease-in-out infinite !important; }');
    for (const name of ['@keyframes display-in', '@keyframes display-bob', '@keyframes display-breathe',
      '@keyframes display-orbit-spin', '@keyframes display-fall', '@keyframes display-sway', '@keyframes display-scale',
      '@keyframes display-blink', '@keyframes display-tremble', '@keyframes display-spin', '@keyframes display-wipe']) expect(css).toContain(name);
    // 飘落那三颗的相位：delay 只能走自定义属性 `--display-fall-delay`——本地验证夹具注入的是
    // `*{animation:none!important}`（shorthand，会把内联的 `animation-delay` 抹平），custom property 它动不着。
    const fallRule = css.match(/\.pawn-display-falling \.pawn-display-particle \{[^}]+\}/)?.[0] ?? '';
    expect(fallRule).toContain('animation-name: display-fall !important');
    expect(fallRule, 'delay 必须走 var(--display-fall-delay)，写死或写成 shorthand 都会把三份相位压平')
      .toContain('animation-delay: var(--display-fall-delay, 0s) !important');
    const sandbox = readFileSync(new URL('../src/components/Board.tsx', import.meta.url), 'utf8');
    expect(sandbox, 'Board 得把三份相位写进那个自定义属性').toContain("'--display-fall-delay'");
    // 环绕那一整圈绕的是**棋子中心**：CSS 的 fill-box 绕包围盒中心，三颗等分点的盒中心不在圆心会抖，
    // 所以 Board 补了一圈不可见的 guide 把盒子撑成正圆——两边都得在，缺一个就转成偏心。
    expect(css).toContain('.pawn-display-orbit, .pawn-display-orbit-particles { transform-box: fill-box; transform-origin: center; }');
    const board = readFileSync(new URL('../src/components/Board.tsx', import.meta.url), 'utf8');
    expect(board).toContain('pawn-display-orbit-guide');
    // 图像档不垫底板（真人 13:4x 那句），底板只在 marker.plate 时画。
    expect(board).toContain('{marker.plate && (marker.shape === \'circle\'');
    // 闸门只是多让开自定义特效那一层（DEV-228 的 `.board-fx-custom`），这一族照旧被它压住、点名放出来。
    expect(css).toContain('.motion-reduced *:not(.board-fx-custom):not(.board-fx-custom *), .motion-reduced .board-pawn { animation: none !important; transition: none !important; }');
    expect(css).toContain('@keyframes pawn-breathe');
    const global = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    expect(global).toContain('@media(prefers-reduced-motion:reduce){*:not(.full-motion):not(.full-motion *)');
    // 静态画法也成立：四档形态本体照 FB-080 那套「白底垫底＋内容带深描边」，动画停掉一样读得出，
    // 所以 theme-dark 不必给棋盘这一族补色（与 `.tile-marker-*` 同一条口径）。
    expect(css).toContain('.pawn-display-bed { fill: #ffffff; fill-opacity: .9; stroke: #141410; stroke-width: .9; }');
    expect(readFileSync(new URL('../src/theme-dark.css', import.meta.url), 'utf8')).not.toContain('.pawn-display');
  });
  it('plays the node-triggered one-shot flashes on the board layer, with no popup and no wait (FB-121)', () => {
    // FB-121（真人 2026-11-30 的「展示特效」节点，DEV-141）：四件套画在棋盘层，**不进演出队列**，
    // 所以它与 FB-120 那族常驻徽标在 CSS 里要的豁免是同一类（三级权重＋!important），
    // 但理由不同：那边是「循环动画不许被闸门掐掉」，这边是「正常播放时不许被本地验证夹具冻在 0 帧」——
    // 这一族在节奏「无」下整条都不播（闸门在 useGamePresentation 里，那颗特效压根不收进来）。
    const css = readFileSync(new URL('../src/components/game-presentation.css', import.meta.url), 'utf8');
    for (const rule of [
      '.board-fx-overlay .board-fx .board-fx-core { animation: fx-core var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-rays { animation: fx-rays var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-ring { animation: fx-ring var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-word { animation: fx-lift var(--fx-duration, 780ms) ease-out both !important; }',
      // DEV-152 追加六件：同一口径的豁免，缺一件就会被三道全局闸门压成 animation:none（等于没播）。
      '.board-fx-overlay .board-fx .board-fx-ring-in { animation: fx-ring-in var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-tile { animation: fx-tile var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-starburst { animation: fx-starburst var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-vortex { animation: fx-vortex var(--fx-duration, 780ms) ease-in both !important; }',
      '.board-fx-overlay .board-fx .board-fx-beam { animation: fx-beam var(--fx-duration, 780ms) ease-out both !important; }',
      // DEV-153 全屏八件：同一口径的豁免，缺一件就会被三道全局闸门压成 animation:none（等于没播）。
      '.board-fx-overlay .board-fx .board-fx-screen { animation: fx-screen-flash var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-shockwave { animation: fx-shockwave var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-sweep { animation: fx-sweep var(--fx-duration, 780ms) ease-in-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-vignette-rect { animation: fx-vignette var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-edge { animation: fx-edge-run var(--fx-duration, 780ms) linear both !important; }',
      '.board-fx-overlay .board-fx .board-fx-impact-line { animation: fx-impact-draw var(--fx-duration, 780ms) ease-out both !important; }',
      '.board-fx-overlay .board-fx .board-fx-banner-word { animation: fx-banner-sweep var(--fx-duration, 780ms) ease-in-out both !important; }',
    ]) expect(css, `缺一颗：${rule.slice(0, 44)}`).toContain(rule);
    // 光点上浮那五颗：时长与相位都必须走自定义属性——shorthand 上的 !important 会把内联的
    // animation-delay／duration 一并抹平（FB-120 那次实测三颗一起掉），自定义属性它动不着。
    const pointRule = css.match(/\.board-fx-overlay \.board-fx \.board-fx-point \{[^}]+\}/)?.[0] ?? '';
    expect(pointRule).toContain('animation-name: fx-lift !important');
    expect(pointRule, '五颗的时长要按档位分，写死就丢了「强度」那一档').toContain('animation-duration: var(--fx-point-duration, var(--fx-duration, 780ms)) !important');
    expect(pointRule, '五颗的相位只能走 var(--fx-point-delay)').toContain('animation-delay: var(--fx-point-delay, 0s) !important');
    // DEV-152 落星雨那四颗：与光点上浮同一组自定义属性、同一把长手写法（方向相反的 fx-rain-fall）。
    const rainRule = css.match(/\.board-fx-overlay \.board-fx \.board-fx-rain-star \{[^}]+\}/)?.[0] ?? '';
    expect(rainRule).toContain('animation-name: fx-rain-fall !important');
    expect(rainRule).toContain('animation-duration: var(--fx-point-duration, var(--fx-duration, 780ms)) !important');
    expect(rainRule).toContain('animation-delay: var(--fx-point-delay, 0s) !important');
    // DEV-153 全屏星雨那十四颗：与落星雨同一组自定义属性、同一把长手写（方向是落穿整盘）。
    const stormRule = css.match(/\.board-fx-overlay \.board-fx \.board-fx-storm-fall \{[^}]+\}/)?.[0] ?? '';
    expect(stormRule).toContain('animation-name: fx-storm-fall !important');
    expect(stormRule).toContain('animation-duration: var(--fx-point-duration, var(--fx-duration, 780ms)) !important');
    expect(stormRule).toContain('animation-delay: var(--fx-point-delay, 0s) !important');
    for (const name of ['@keyframes fx-core', '@keyframes fx-rays', '@keyframes fx-ring', '@keyframes fx-lift', '@keyframes fx-ring-in', '@keyframes fx-tile', '@keyframes fx-starburst', '@keyframes fx-vortex', '@keyframes fx-beam', '@keyframes fx-rain-fall', '@keyframes fx-screen-flash', '@keyframes fx-shockwave', '@keyframes fx-sweep', '@keyframes fx-vignette', '@keyframes fx-edge-run', '@keyframes fx-impact-draw', '@keyframes fx-banner-sweep', '@keyframes fx-storm-fall']) expect(css).toContain(name);
    // Board 那边得真把这几份数据写进自定义属性，否则上面那些 var() 全落到兜底值上，档位就白分了。
    const board = readFileSync(new URL('../src/components/Board.tsx', import.meta.url), 'utf8');
    for (const prop of ["'--fx-duration'", "'--fx-point-delay'", "'--fx-point-duration'", "'--fx-lift'", "'--fx-color'",
      // DEV-153：全屏八件的落距／行程／起讫横坐标／冲击波倍数也得现写，写死就丢掉了「罩住整盘」那一档。
      "'--fx-shock-scale'", "'--fx-sweep-travel'", "'--fx-storm-drop'", "'--fx-banner-from'", "'--fx-banner-to'"]) {
      expect(board, `Board 没把 ${prop} 写进去`).toContain(prop);
    }
    // 颜色只有 `--fx-color` 一个出口（席位色由 Board 现取、其余六个是 effectFlashes 里 FLASH_TONE_COLORS 的定值），
    // 所以深色主题不用给这一族补色——与 FB-120 那颗徽标、FB-080 那些格子标记同一口径。
    expect(css).toContain('.board-fx-core circle, .board-fx-point, .board-fx-word text { fill: var(--fx-color); }');
    expect(css).toContain('.board-fx-rays line, .board-fx-ring circle { stroke: var(--fx-color); }');
    // DEV-152：新增几件的颜色也走同一个出口（填充与描边各一条）。
    expect(css).toContain('.board-fx-tile, .board-fx-rain-star, .board-fx-starburst, .board-fx-beam { fill: var(--fx-color); }');
    expect(css).toContain('.board-fx-ring-in circle, .board-fx-vortex { stroke: var(--fx-color); }');
    // DEV-153：全屏八件的颜色也走同一个出口——填充三条、描边三条、渐变 stop 两条（stop 挂在各颗自己的
    // <defs> 里，自定义属性沿 DOM 树继承才读得到每颗的颜色）。
    expect(css).toContain('.board-fx-screen, .board-fx-storm-star, .board-fx-banner-word { fill: var(--fx-color); }');
    expect(css).toContain('.board-fx-shockwave, .board-fx-edge, .board-fx-impact-line { stroke: var(--fx-color); }');
    expect(css).toContain('.board-fx-sweep-grad stop, .board-fx-vignette-grad stop { stop-color: var(--fx-color); }');
    expect(readFileSync(new URL('../src/theme-dark.css', import.meta.url), 'utf8')).not.toContain('.board-fx');
    // 层级（真人 2026-12-01 00:29「希望仅在弹窗之下」＋同日 00:50「不要盖过工具条」）：特效不再是棋盘 svg 里
    // 的一组——一张 svg 是一个整体绘制层，里面画得再靠后也压不过 svg 外面那些界面块（镜头工具条 2、
    // 「你的选择」那块行动面板与手牌 4），所以它必须是与棋盘同格的独立一层，压在它们之上，只让中央弹窗
    // 与倒地遮罩更高。这几个数字写死在这里：特效 5 < 中央弹窗 6 < 倒地遮罩 7，都在它们之下的是 2／4。
    expect(css).toContain('.game-page .board-stage > .board-fx-overlay {');
    // DEV-230（真人 2026-12-22「对局中地图的显示范围会变、临时的缩放跟着变」）：地图与特效层改跨**首行之下的
    // 全部行**（`2 / 1 / -1 / -1`）、高度钉 `min(431px, 100%)`（431＝默认桌面布局里「设计好的」地图区域，
    // 矮视口跟着网格区）、`align-self: start` 钉在网格区顶部——网格区每个视口一个定值，界面那一堆的
    // 高矮不再动地图。特效层与地图（game-stage.css 的 `.board-svg` 那条）必须一比一同源。
    expect(css).toContain('grid-area: 2 / 1 / -1 / -1; position: relative; z-index: 5; overflow: hidden;');
    expect(css).toContain('height: min(431px, 100%); min-height: 0; padding: 0; align-self: start;');
    expect(css).toContain('.game-presentation { position: absolute; z-index: 7;');
    expect(css).toContain('.ko-overlay { position: absolute; inset: 0; z-index: 8;');
    const stageCss = readFileSync(new URL('../src/components/game-stage.css', import.meta.url), 'utf8');
    // DEV-230：演出台改**出流**——absolute＋inset 0（仍然铺满第 2 行那个网格区，位置尺寸与原来一样），
    // 高弹窗不再撑大第 2 行（地图钉在网格区顶部，见上）；超出网格区的部分走 `overflow: visible`
    // 画在行动坞上面（z 7 ＞ 4）。地图 `.board-svg` 与特效层同一条规则：跨首行下全部行＋钉高度＋钉顶。
    expect(stageCss).toContain('position: absolute; inset: 0; z-index: 7; grid-area: 2 / 1 / 3 / -1;');
    expect(stageCss).toContain('grid-area: 2 / 1 / -1 / -1;');
    expect(stageCss).toContain('height: min(431px, 100%); min-height: 0; padding: 0; align-self: start;');
    // 同日 00:50 真人补的那句「不要盖过工具条」：右上角那排镜头按钮回到特效之上（6＞5），
    // 弹窗与遮罩再往上各一档（7、8）——这四个数是一条阶梯，动一个就得同时改判据。
    expect(stageCss).toContain('grid-area: 1 / 2; z-index: 6;');
    // 窄屏与超宽屏那三档高度必须同时给棋盘与特效层：两层是靠同一个 viewBox ＋ 同一个矩形框对位的，
    // 少写一处就是特效画歪（这一条在浏览器判据里另有一处实测对齐）。
    for (const height of ['390px', '340px', '560px']) {
      expect(css, `${height} 那一档只给了棋盘高度，特效层会跟棋盘比例不一致`)
        .toContain(`.board-stage > .board-svg, .board-stage > .board-fx-overlay { height: ${height}; }`);
    }
    expect(board).toContain('className="board-fx-overlay" viewBox={camera.viewBox}');
    expect(board.indexOf('board-fx-overlay'), '特效层整块必须在棋盘 svg 收尾之后，不是在 svg 里面')
      .toBeGreaterThan(board.indexOf('</svg>'));
    // 这条不走中央弹窗：演出队列里不该多出一种 'fx'，弹窗那侧也不该多一个分支。
    const queue = readFileSync(new URL('../src/components/presentationQueue.ts', import.meta.url), 'utf8');
    expect(queue).not.toContain("'fx'");
    const cue = readFileSync(new URL('../src/components/GamePresentation.tsx', import.meta.url), 'utf8');
    expect(cue).not.toContain('board-fx');
    // 排特效与「不补播」的闸门都在 hook 里（不是 CSS 里偷偷藏），并且 Play 只把这一份递给棋盘。
    const hook = readFileSync(new URL('../src/components/useGamePresentation.ts', import.meta.url), 'utf8');
    expect(hook).toContain('if (fresh.length && !reduceMotion)');
    expect(hook).toContain('setQueue([]); setBoardFlashes([])');
    expect(hook).toContain('FLASH_CONCURRENCY');
    const play = readFileSync(new URL('../src/components/Play.tsx', import.meta.url), 'utf8');
    expect(play).toContain('flashes={presentation.boardFlashes}');
    // 三道全局闸门只多让开自定义特效那一层（DEV-228 的 `.board-fx-custom`），这一族照旧被点名压住（与 FB-120 那条同一判据）。
    expect(css).toContain('.motion-reduced *:not(.board-fx-custom):not(.board-fx-custom *), .motion-reduced .board-pawn { animation: none !important; transition: none !important; }');
    expect(readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')).toContain('@media(prefers-reduced-motion:reduce){*:not(.full-motion):not(.full-motion *)');
  });
});
describe('board camera and app chrome', () => {
  it('keeps the whole-map lock (FB-086) and the collapsible left menu (FB-085) wired', () => {
    // 这两条的行为都在真浏览器里钉：FB-086 见 tests/e2e/presentation.spec.ts「the whole-map switch…」，
    // FB-085 与那颗「全图」的实际拖不动 / 滚轮不动见 tests/e2e/app.spec.ts。这里只钉接线本身还在，
    // 免得哪天把「全图」改回一次性取景、或把图标条那套尺寸当冗余样式删掉，浏览器套件才发现。
    const hook = readFileSync(new URL('../src/components/useBoardCamera.ts', import.meta.url), 'utf8');
    // 三段闸门：换回合不居中、走格子不跟随、滚轮与拖动都不接；前两段还让开一颗正在驱动的镜头特效
    // （DEV-228 的 fxOwned——特效归镜头所有时不被拉回玩家，见 tests/e2e/presentation-data.spec.ts 的推近再震屏那条）。
    expect(hook).toContain('if (turn && point && !locked && !fxOwnedRef.current)');
    expect(hook).toContain('if (!turn || !followKey || !point || lockedRef.current || fxOwnedRef.current) return;');
    expect(hook).toContain('if (!active || locked || !node) return;');
    expect(hook).toContain('if (!active || locked || event.button !== 0) return;');
    const board = readFileSync(new URL('../src/components/Board.tsx', import.meta.url), 'utf8');
    // 这三条闸门仍挂在同一颗开关上，只是那一层现在叫 `wholeBoard`：玩家自己按的「全图」与范围展示
    // 自动带上的那一侧（真人 2026-11-25「希望在展示区域期间，将镜头切换至全图」）合成一个值，
    // 镜头那边始终只有一份 `locked`，没有第二套模式。
    expect(board).toContain('const wholeBoard = !cameraTools && (overview || (!!autoOverview && !autoDismissed));');
    expect(board).toContain('locked: wholeBoard');
    expect(board).toContain('aria-pressed={wholeBoard}');
    // DEV-169（真人 2026-12-09）：缩放那两颗按钮换成滑条，「全图」期间变灰的 `disabled` 挪到滑条上。
    expect(board).toContain('disabled={wholeBoard}');
    expect(hook).toContain('function setZoom');
    // DEV-169 第二轮：手动缩放记进 manualZoom；自动锁定玩家（turn 那段与 recenter）只在没有手动值时
    // 才取 1.55 跟随档，调过就保留玩家自己的倍率（真人 2026-12-09：「保留手动缩放的结果」）。
    expect(hook).toContain('manualZoom.current = Math.max(zoomMin, Math.min(MAX_ZOOM, cameraRef.current.zoom * factor));');
    expect(hook).toContain('zoom: manualZoom.current ?? Math.max(previous.zoom, 1.55)');
    expect(hook).toContain('zoom: manualZoom.current ?? Math.max(1.55, previous.zoom)');
    // 进「看整盘」那一刻复位取景＝与那颗按钮同一个动作，同时把未锁定时一直跟着玩家镜头的
    // `playerZoom` 快照进 `overviewZoom`；退出时镜头那段 `locked` 变化先回到棋子，这一边排在它之后
    // 把倍率原样还原（真人要「切回玩家镜头保留放大倍率」）。
    expect(board).toContain('if (!wholeBoard) playerZoom.current = camera.zoom;');
    expect(board).toContain('overviewZoom.current = playerZoom.current; camera.reset();');
    expect(board).toContain('camera.setZoom(overviewZoom.current); overviewZoom.current = undefined;');
    expect(board).toContain('useEffect(() => { setOverview(false); overviewZoom.current = undefined; }, [matchId]);');
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    // 宽屏手动收起那一档与窄屏 ≤900px 的自动图标栏必须是同一套尺寸（78px / 同一套内边距），
    // 两处分开写迟早漂；窄屏那颗按钮不出现也钉在这里。
    expect(css).toContain('.app-shell.nav-collapsed .sidebar{width:78px;padding:28px 11px 18px}');
    expect(css).toContain('@media(max-width:900px){.sidebar-collapse{display:none}}');
    expect(css).toContain('.game-page .board-camera .button[aria-pressed="true"]');
    // DEV-176：背景图之上连线压得住——晕圈／线身／箭头三件套在 styles.css 一处（对局与编辑器共用），
    // 晕圈只比线身宽一圈多一点（突出但不肥胖），箭头黑实心＋白描边。
    expect(css).toContain('.board-route-halo{fill:none;stroke:#fff;stroke-width:4.5');
    expect(css).toContain('.board-route-line{fill:none;stroke:#55606d;stroke-width:2');
    // 追记二：箭头与线同构——白晕圈三角垫底＋深色三角，不再描边勾白圈。
    expect(css).toContain('.board-route-arrow{fill:#232a33}');
    expect(css).toContain('.board-route-arrow-halo{fill:#fff}');
    // 滑条的排布与「全图期间变灰」那条禁用样式在 game-stage.css（原来钉 `.button:disabled` 那一条
    // 随两颗按钮下线，这里改钉滑条的）。第三轮：自绘轨道＋滑块（appearance:none）两端顶到，
    // 填色那截走 Board 写进去的 `--zoom-fill`。
    const stage = readFileSync(new URL('../src/components/game-stage.css', import.meta.url), 'utf8');
    expect(stage).toContain('.game-page .board-stage > .board-camera .zoom-slider input[type="range"]:disabled { opacity: .45; cursor: default; }');
    expect(stage).toContain('-webkit-appearance: none; appearance: none;');
    expect(stage).toContain('var(--zoom-fill, 0%)');
    expect(board).toContain("'--zoom-fill'");
    const shell = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    expect(shell).toContain("navCollapsed ? 'nav-collapsed' : ''");
    expect(shell).toContain('<button type="button" className="sidebar-collapse"');
    // 当面定的口径：这条**不落本机**（FB-079 的动画三档与音乐开关才写 localStorage），刷新回到展开。
    expect(shell).not.toContain('localStorage.setItem');
  });
});
describe('public presentation facts', () => {
  it('keeps a discarded card private, exactly like drawing cards', () => {
    const s = scene(); s.capturePresentation = true;
    const p = s.players[0];
    p.hand = [{ uid: 'keep1', definitionId: 'seed-brave' }, { uid: 'keep2', definitionId: 'seed-pocket' }];
    s.pending = { id: 'choice-1', actor: 'u0', kind: 'discard', label: '手牌 2/1，选择一张丢弃', options: [{ value: 'keep1', label: s.catalog.cards['seed-brave'].name }, { value: 'keep2', label: s.catalog.cards['seed-pocket'].name }] };
    const next = applyCommand(s, 'u0', { id: 'cmd-1', choiceId: 'choice-1', value: 'keep1' });
    const cue = next.events.filter(event => event.presentation?.type === 'discard').at(-1);
    expect(cue?.presentation).toEqual({ type: 'discard', actor: 'u0', count: 1, source: '回合结束弃牌' });
    expect(cue?.card).toBeUndefined();
    // 别的席位只看得到「弃了几张」与来源类别，事件文本里不含卡名。
    const other = getPlayerView(next, 'cpu-2').events.filter(event => event.presentation?.type === 'discard').at(-1);
    expect(other?.presentation).toEqual({ type: 'discard', actor: 'u0', count: 1, source: '回合结束弃牌' });
    expect(other?.text).toContain('丢弃了 1 张卡片');
    for (const id of ['seed-brave', 'seed-pocket']) expect((other?.text ?? '').includes(next.catalog.cards[id].name)).toBe(false);
  });
  it('sends current combat values to the duel panel and into every presentation snapshot', () => {
    const s = scene();
    const p = s.players[0]; const character = s.catalog.characters[p.characterId];
    const fresh = getPlayerView(s, 'u0');
    expect(fresh.players[0].combat).toEqual({ maxHp: character.hp, atk: character.atk, def: character.def, evd: character.evd, rec: character.rec });
    expect(fresh.npcs[0].combat?.atk).toBe(stat(s, fresh.npcs[0].id, 'atk'));
    // 状态修正与常驻修正都只由服务端结算后下发。
    p.statuses.push({ id: 'st-1', sourceId: 'any', sourcePlayer: p.id, stat: 'atk', amount: 2, remaining: 2, unit: 'turn' });
    character.passive = { def: 1 };
    expect(getPlayerView(s, 'u0').players[0].combat).toMatchObject({ atk: 2, def: 1 });
    // FB-013：事件快照里的战斗属性与实时视图一致（含常驻修正），战斗窗口逐帧演出时数值随能力变化。
    s.capturePresentation = true;
    log(s, '快照', 'info');
    expect(s.events.at(-1)!.snapshot!.players[0].combat).toMatchObject({ atk: 2, def: 1, maxHp: 5 });
    // 战斗卡通过战斗期储备生效：战斗中打出的快照要反映 +1 攻击。
    s.catalog.reserves ??= {};
    s.catalog.reserves['fb13-reserve'] = { id: 'fb13-reserve', kind: 'reserve', name: '战斗攻击', description: '', author: '', revision: 1, stacking: 'stack', unit: 'battle', scripts: [], passive: { atk: 1 } };
    s.reserves = [...(s.reserves ?? []), { id: 'fb13-instance', definitionId: 'fb13-reserve', owner: p.id, remaining: 1, layers: 1 }];
    log(s, '战斗内', 'info');
    expect(s.events.at(-1)!.snapshot!.players[0].combat?.atk).toBe(3);
    // 不传战斗结算回调的旧调用方仍退回「基础值 + 状态修正」近似。
    expect(capturePresentation(s).players[0].combat?.atk).toBe(2);
  });
  it('labels resource and draw cues with their origin (FB-004)', () => {
    const s = scene();
    const p = s.players[0];
    changeStars(p, 3, s, '场地事件「空袭」');
    expect(s.events.at(-1)!.presentation).toMatchObject({ type: 'resource', resource: 'stars', delta: 3, source: '场地事件「空袭」' });
    p.hp = 3;
    healHp(s, p.id, 1, '格子「治疗」');
    expect(s.events.at(-1)!.presentation).toMatchObject({ type: 'resource', resource: 'hp', delta: 1, source: '格子「治疗」' });
    damageHp(s, p.id, 1, p.id, [], false, '场地事件「炸弹」');
    expect(s.events.at(-1)!.presentation).toMatchObject({ type: 'resource', resource: 'hp', delta: -1, source: '场地事件「炸弹」' });
    // FB-033 复验返工：伤害的来源只在 presentation.source 里给一份，日志下面那条来源胶囊用它，
    // 正文里不再重复一遍，否则同一条日志会出现两处来源。
    expect(s.events.at(-1)!.text).toBe('测试玩家 受到 1 点伤害');
    expect(s.events.at(-1)!.text).not.toContain('场地事件');
    drawCards(s, p.id, 1, 'draw', [], p.id, '场地事件「慈善」');
    expect(s.events.at(-1)!.presentation).toMatchObject({ type: 'draw', count: 1, source: '场地事件「慈善」' });
    // 卡片 / 储备等作品来源由 presentationOrigin 统一命名；事件钩子与未知 ID 不产出标签。
    expect(presentationOrigin(s, 'seed-brave')).toBe(`卡片「${s.catalog.cards['seed-brave'].name}」`);
    expect(presentationOrigin(s, p.characterId)).toBe(`玩家角色「${s.catalog.characters[p.characterId].name}」`);
    expect(presentationOrigin(s, s.mapId)).toBe(`地图「${s.catalog.maps[s.mapId].name}」`);
    // DEV-249：主动效果也是一类可署名来源（catalog.actives）——不认它时来源标签为空，押在来源上的演出整条不弹。
    (s.catalog.actives ??= {})['probe-a'] = { id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' } as never;
    expect(presentationOrigin(s, 'probe-a')).toBe('主动效果「探针」');
    expect(presentationOrigin(s, '__hook')).toBeUndefined();
    expect(presentationOrigin(s, 'missing-id')).toBeUndefined();
    // 不带来源的旧路径（战斗伤害、出卡费用）保持原样。
    changeStars(p, -2, s);
    expect(s.events.at(-1)!.presentation).not.toHaveProperty('source');
  });
  it('shows a damage that lands on 0 as damage, with a 0-delta resource cue (DEV-289)', () => {
    const s = scene();
    const p = s.players[0];
    p.hp = 10;
    damageHp(s, p.id, 0, p.id, [], false, '场地事件「测试」');
    const cue = s.events.at(-1)!;
    expect(cue.text).toBe('测试玩家 受到 0 点伤害');
    expect(cue.presentation).toMatchObject({ type: 'resource', resource: 'hp', delta: 0, source: '场地事件「测试」' });
    // 浮字按 loss 一侧（与负数伤害同档），读作「0 ♥」、不带符号——0 点伤害不归治疗。
    expect(pawnFloatFor(cue)).toMatchObject({ actorId: p.id, kind: 'hp', direction: 'loss', text: '0 ♥' });
  });
  it('attributes a trap activation cue to the player who stepped on it, not the owner', () => {
    const catalog = toCatalog(samplePack());
    const s = createGame(catalog, 'seed-orbit', [
      { id: 'u0', name: '埋设者', characterId: 'seed-wanderer', deck: defaultDeck(catalog) },
      { id: 'u1', name: '踩中者', characterId: 'seed-wanderer', deck: defaultDeck(catalog) },
    ], 42);
    s.traps = [{ card: { uid: 'tr0', definitionId: 'seed-trip' }, panel: s.players[1].position, owner: 'u0', hidden: true }];
    s.pending = undefined; s.turn = 1; s.tasks = [{ type: 'land' }];
    const next = advance(s);
    const cue = next.events.filter(event => event.presentation?.type === 'card').at(-1);
    expect(cue?.presentation).toMatchObject({ type: 'card', actor: 'u1', cardId: 'seed-trip' });
    // 日志文字仍说明是谁放置的陷阱被触发；演出与高亮归踩中者。
    expect(cue?.text).toContain('埋设者 放置的陷阱已触发');
  });
  it('combines a combat roll and damage while deferring HP until reveal and retaining KO separately', () => {
    const s = scene(); s.capturePresentation = true;
    s.battle = { attacker: 'cpu-2', defender: 'u0', choices: {}, revealed: true, strike: 0 };
    const before = getPlayerView(s, 'u0');
    log(s, '防御掷骰', 'battle', { presentation: { type: 'defend', actor: 'u0', target: 'cpu-2', raw: 2, total: 2, battle: { attacker: 'cpu-2', defender: 'u0' } } });
    damageHp(s, 'u0', 4, 'cpu-2', [], true);
    const steps = playbackSteps(before, getPlayerView(s, 'u0'));
    expect(steps).toHaveLength(2);
    expect(steps[0].players[0].hp).toBe(5);
    expect(steps[0].events.at(-1)?.presentation).toMatchObject({ type: 'defend', damage: { target: 'u0', amount: 4 } });
    expect(steps[0].presentationResolution?.state?.players[0].hp).toBe(1);
    const hurt = getPlayerView(s, 'u0');
    log(s, '防御掷骰', 'battle', { presentation: { type: 'defend', actor: 'u0', target: 'cpu-2', raw: 1, total: 1 } });
    damageHp(s, 'u0', 4, 'cpu-2', [], true);
    expect(playbackSteps(hurt, getPlayerView(s, 'u0')).some(step => step.events.at(-1)?.presentation?.type === 'ko')).toBe(true);
  });

  it('plays every step of the queue with the roster already in move order (FB-095 追加)', () => {
    // 真人 2026-11-23 18:22：「目前游戏开局后，第一个玩家完成回合后，玩家列表部分会更改显示顺序，应当一开始就是实际的顺序」。
    // 这里钉的是**演出每一步**那一份名单：界面在演出队列跑完之前一份一份读的就是它们（`playbackSteps` 用事件带的
    // 快照覆盖 `players` 与 `turn`），所以快照排席位顺序、实时视图排出手次序的话，列表会在最后一步整体跳一次——
    // 开局那一串发牌与首个回合的演出最长，看着就正好是「第一位玩家走完这一手之后才换顺序」。
    const catalog = toCatalog(samplePack());
    const seats = ['u0', 'u1', 'u2', 'u3'].map(id => ({ id, name: `玩家${id}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: true }));
    const s = createGame(catalog, 'seed-orbit', seats, 42, 'local', true);
    s.turnOrder = ['u2', 'u0', 'u3', 'u1'];
    s.turn = s.players.findIndex(p => p.id === 'u1');
    log(s, '演出中的一步', 'info');                     // 这条日志带着一份演出快照（上面把 capturePresentation 开着）
    const before = getPlayerView({ ...s, events: s.events.slice(0, -1) }, 'u0');
    const next = getPlayerView(s, 'u0');
    const steps = playbackSteps(before, next);
    const order = next.players.map(p => p.id);
    expect(order, '实时视图那份名单按出手次序排').toEqual(['u2', 'u0', 'u3', 'u1']);
    for (const [index, step] of steps.entries()) {
      expect(step.players.map(p => p.id), `演出第 ${index + 1} 步的名单顺序不该与实时视图不同`).toEqual(order);
      expect(step.players[step.turn]?.id, `演出第 ${index + 1} 步的 turn 指的必须还是当前行动者`).toBe('u1');
    }
  });

  it('replays status and logs at their own event and removes private hands from every snapshot', () => {
    const s = scene(); s.capturePresentation = true;
    const before = getPlayerView(s, 'u0');
    damageHp(s, 'u0', 2, 'u0', []);
    const damageSeq = s.events.at(-1)!.seq;
    healHp(s, 'u0', 1);
    const next = getPlayerView(s, 'u0');
    const steps = playbackSteps(before, next);
    const damage = steps.find(step => step.events.at(-1)?.seq === damageSeq)!;
    expect(damage.players[0].hp).toBe(3);
    expect(damage.events.some(event => event.text.includes('恢复了'))).toBe(false);
    expect(steps.at(-1)).toBe(next);
    expect(next.players[0].hp).toBe(4);
    expect(damage.pending?.id).toBe(before.pending?.id);
    const withOldBattle = { ...before, battle: { attacker: 'u0', defender: 'cpu-2', choices: {}, revealed: true, strike: 0 } };
    const serialized = JSON.parse(JSON.stringify(next));
    expect(playbackSteps(withOldBattle, serialized)[0].battle).toBeUndefined();
    const other = getPlayerView(s, 'cpu-2');
    for (const event of other.events) if (event.snapshot) {
      expect(event.snapshot.players.find(p => p.id === 'u0')!.hand).toEqual([]);
      expect(event.snapshot.players.find(p => p.id === 'cpu-2')!.hand.length).toBeGreaterThan(0);
      expect('catalog' in event.snapshot).toBe(false);
      expect('events' in event.snapshot).toBe(false);
    }
  });

  it('emits an explicit closing cue only after both sides finish the battle', () => {
    let s = scene();
    s.pending = undefined; s.tasks = [{ type: 'beginBattle', player: 'u0', target: 'cpu-2' }];
    s = advance(s);
    for (let index = 0; index < 12 && s.battle && s.pending; index++) {
      const pending = s.pending;
      const value = pending.kind === 'battleCard' ? 'skip' : pending.kind === 'defense' ? 'def' : pending.options[0].value;
      s = applyCommand(s, pending.actor, { id: `battle-${index}`, choiceId: pending.id, value });
    }
    expect(s.battle).toBeUndefined();
    const ends = s.events.filter(event => event.presentation?.type === 'battleEnd');
    expect(ends).toHaveLength(1);
    expect(ends[0].presentation).toMatchObject({ battle: { attacker: 'u0', defender: 'cpu-2' } });
  });

  it('records actual ordered movement and distinguishes warps', () => {
    let s = scene();
    const start = s.players[0].position;
    s = applyCommand(s, s.pending!.actor, { id: 'route', choiceId: s.pending!.id, value: 'move' });
    const moves = s.events.flatMap(event => event.presentation?.type === 'move' ? [event.presentation] : []);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves[0].path[0]).toBe(start);
    for (let index = 0; index < moves.length; index++) {
      const move = moves[index];
      if (move.method === 'walk') expect(s.catalog.maps[s.mapId].panels.find(p => p.id === move.path[0])!.exits).toContain(move.path[1]);
      if (index > 0) expect(move.path[0]).toBe(moves[index - 1].path.at(-1));
    }
    expect(moves.at(-1)!.path.at(-1)).toBe(s.players[0].position);
    const destination = s.catalog.maps[s.mapId].panels.find(panel => panel.id !== s.players[0].position)!.id;
    moveUnit(s, s.players[0], destination, 'warp');
    expect(s.events.at(-1)?.presentation).toMatchObject({ type: 'move', method: 'warp', path: [moves.at(-1)!.path.at(-1), destination] });
  });

  it('reports actual multi-dice totals and combat participants', () => {
    let s = scene();
    s.activeFieldEvents.push('sprint');
    s = applyCommand(s, s.pending!.actor, { id: 'move', choiceId: s.pending!.id, value: 'move' });
    const roll = s.events.find(e => e.presentation?.type === 'roll')!.presentation;
    expect(roll).toMatchObject({ type: 'roll', actor: 'u0', dice: 2, purpose: '前进' });
    if (roll?.type === 'roll') { expect(roll.raw).toBeGreaterThanOrEqual(2); expect(roll.raw).toBeLessThanOrEqual(12); expect(roll.total).toBe(roll.raw); }
    s.pending = undefined; s.tasks = [{ type: 'beginBattle', player: 'u0', target: 'cpu-2' }];
    s = advance(s);
    expect(s.events.some(e => e.presentation?.type === 'battle' && e.presentation.target === 'cpu-2')).toBe(true);
  });
  it('uses real resource deltas and includes damage, healing and KO', () => {
    const s = scene(); const p = s.players[0]; const hooks: HookEvent[] = [];
    p.stars = 2; changeStars(p, -10, s);
    expect(s.events.at(-1)?.presentation).toMatchObject({ type: 'resource', resource: 'stars', delta: -2 });
    p.hp = 2; healHp(s, p.id, 1);
    expect(s.events.at(-1)?.presentation).toMatchObject({ resource: 'hp', delta: 1 });
    damageHp(s, p.id, 50, p.id, hooks);
    expect(s.events.filter(e => e.presentation?.type === 'resource').at(-1)?.presentation).toMatchObject({ resource: 'hp', delta: -3 });
    expect(s.events.at(-1)?.presentation).toMatchObject({ type: 'ko', actor: p.id });
  });
  it('does not expose drawn card identity or an untriggered trap', () => {
    const s = scene(); const p = s.players[0]; const before = s.events.at(-1)!.seq;
    drawCards(s, p.id, 2, 'draw', []);
    const fresh = getPlayerView(s, 'cpu-2').events.filter(e => e.seq > before);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].presentation).toEqual({ type: 'draw', actor: p.id, count: 2 });
    expect(getPlayerView(s, 'cpu-2').players[0].hand).toEqual([]);
    const trap = Object.values(s.catalog.cards).find(c => c.cardType === 'trap')!;
    p.hand.push({ uid: 'test-trap', definitionId: trap.id });
    const placed = executeEffect(s, { sourceId: trap.id, hook: 'onPlay', context: { self: p.id, target: p.id, eventPlayer: p.id, amount: 0, panel: p.position }, cardUid: 'test-trap', place: 'trap' }).state;
    expect(placed.events.filter(e => e.seq > s.events.at(-1)!.seq).some(e => e.presentation?.type === 'card')).toBe(false);
    expect(getPlayerView(placed, 'cpu-2').traps.at(-1)).toEqual({ panel: p.position });
    expect(getPlayerView(placed, p.id).traps.at(-1)).toEqual({ panel: p.position });
    expect(placed.events.filter(e => e.seq > s.events.at(-1)!.seq).every(e => !e.card && !(e.text ?? '').includes(trap.name))).toBe(true);
  });
});
