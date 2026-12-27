import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cueSound, SoundCursor } from '../src/client/gameSounds';
import { selectedSounds } from '../src/client/selectedSounds';
import { SoundPlayer } from '../src/client/soundPlayer';
import { setSoundEnabled, setSoundVolume } from '../src/client/soundPreference';
import { samplePack, toCatalog } from '../src/shared/sample';
import type { GameEvent, PresentationData } from '../src/shared/types';

const catalog = toCatalog(samplePack());
const game = { catalog, you: 'u0' };
const sound = (presentation: PresentationData) => cueSound({ seq: 1, kind: 'info', text: '', chapter: 1, presentation } as GameEvent, game);

describe('selected game sounds', () => {
  it('ships exactly the chosen independent files, with attribution and checked bytes', () => {
    const credits = JSON.parse(readFileSync('public/sfx/credits.json', 'utf8'));
    const files = readdirSync('public/sfx').filter(name => name.endsWith('.ogg'));
    expect(files).toHaveLength(22);
    expect(new Set(Object.values(selectedSounds).filter(Boolean))).toEqual(new Set(files));
    expect(credits.audioBytes).toBe(186938);
    for (const asset of credits.assets) {
      const bytes = readFileSync(`public/sfx/${asset.file}`);
      expect(bytes.length).toBe(asset.bytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.audioSha256);
      expect(asset.author && asset.terms).toBeTruthy();
    }
    expect(Object.entries(selectedSounds).filter(([, value]) => value === null).map(([key]) => key)).toEqual(['lose', 'step', 'reserveConsume', 'select', 'confirm', 'cancel']);
  });
  it('uses trap activation rather than ordinary card sound and hides no card identity', () => {
    const trap = Object.values(catalog.cards).find(c => c.cardType === 'trap')!;
    const card = Object.values(catalog.cards).find(c => c.cardType !== 'trap')!;
    expect(sound({ type: 'card', actor: 'u0', cardId: trap.id })).toBe('trapTrigger');
    expect(sound({ type: 'card', actor: 'u0', cardId: card.id })).toBe('card');
    expect(sound({ type: 'trapPlaced', actor: 'u0', text: '' })).toBe('trapPlace');
  });
  it('routes the active-use banner through the ordinary card sound', () => {
    expect(sound({ type: 'activeUse', actor: 'u0', name: '探针' })).toBe('card');
  });
  it('distinguishes successful defense/evasion and actual damage without double impact', () => {
    expect(sound({ type: 'defend', actor: 'u0', target: 'u1', raw: 4, total: 4 })).toBe('block');
    expect(sound({ type: 'evade', actor: 'u0', target: 'u1', raw: 6, total: 6 })).toBe('evade');
    for (const type of ['attack', 'defend', 'evade'] as const) expect(sound({ type, actor: 'u0', target: 'u1', damage: { target: 'u0', amount: 2 } })).toBe('hurt');
    expect(sound({ type: 'attack', actor: 'u0', target: 'u1' })).toBeUndefined();
  });
  it('routes signed resources, empty changes, merged card runs, reserve lifecycle and winners', () => {
    expect(sound({ type: 'resource', actor: 'u0', resource: 'hp', delta: -2 })).toBe('hurt');
    expect(sound({ type: 'resource', actor: 'u0', resource: 'hp', delta: 2 })).toBe('heal');
    expect(sound({ type: 'resource', actor: 'u0', resource: 'stars', delta: -2 })).toBe('starsLose');
    expect(sound({ type: 'resource', actor: 'u0', resource: 'stars', delta: 2 })).toBe('starsGain');
    expect(sound({ type: 'resource', actor: 'u0', resource: 'stars', delta: 0 })).toBeUndefined();
    expect(sound({ type: 'discard', actor: 'u0', count: 3 })).toBe('discard');
    expect(sound({ type: 'draw', actor: 'u0', count: 0 })).toBeUndefined();
    for (const action of ['end', 'expire'] as const) expect(sound({ type: 'reserve', actor: 'u0', reserveId: 'r', name: '', action })).toBe('reserveEnd');
    expect(sound({ type: 'victory', actor: 'u0' })).toBe('win');
    expect(sound({ type: 'victory', actor: 'u1' })).toBe('lose');
  });
});

describe('sound playback cursor', () => {
  it('ignores initial history, deduplicates roll/result phases, allows subsequent events', () => {
    const cursor = new SoundCursor('g', 10, 1, true);
    expect(cursor.cue(10, 'result')).toBe(false);
    cursor.observe('g', 11, 2, true);
    expect(cursor.cue(11, 'dice')).toBe(true); expect(cursor.cue(11, 'dice')).toBe(false);
    expect(cursor.cue(11, 'result')).toBe(true); expect(cursor.cue(11, 'result')).toBe(false);
    expect(cursor.once('prompt:a')).toBe(true); expect(cursor.once('prompt:a')).toBe(false);
    expect(cursor.once('timer:a:100')).toBe(true); expect(cursor.once('timer:a:100')).toBe(false);
  });
  it('does not replay hidden/reconnection history and resets safely for a new game or rewind', () => {
    const cursor = new SoundCursor('g', 10, 1, true);
    cursor.observe('g', 12, 2, false); cursor.observe('g', 15, 3, false); cursor.observe('g', 15, 3, true);
    expect(cursor.cue(12, 'result')).toBe(false); expect(cursor.cue(15, 'dice')).toBe(false);
    cursor.observe('g', 16, 4, true); expect(cursor.cue(16, 'result')).toBe(true);
    cursor.observe('new', 5, 1, true); expect(cursor.cue(5, 'result')).toBe(false);
    cursor.observe('new', 6, 2, true); expect(cursor.cue(6, 'result')).toBe(true);
    cursor.observe('new', 3, 1, true); expect(cursor.cue(3, 'result')).toBe(false); expect(cursor.cue(4, 'result')).toBe(true);
  });
});

describe('local sound player', () => {
  let now: number, hidden: boolean, started: string[], stopped: number, filters: string[], storage: Map<string, string>;
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  beforeEach(() => {
    now = 1000; hidden = false; started = []; stopped = 0; filters = []; storage = new Map();
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const doc = Object.assign(new EventTarget(), { get hidden() { return hidden; } });
    Object.defineProperty(doc, 'hidden', { get: () => hidden });
    vi.stubGlobal('document', doc); vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer })));
    vi.stubGlobal('AudioContext', class {
      state = 'running'; currentTime = 0; destination = {};
      createGain() { return { gain: { value: 0, setValueAtTime() {} }, connect() {} }; }
      createBiquadFilter() { const node = { type: '', frequency: { value: 0 }, gain: { value: 0 }, connect() {}, disconnect() {} }; filters.push('filter'); return node; }
      createBufferSource() { const source = { buffer: null as unknown, connect() {}, disconnect() {}, start() { started.push(String(source.buffer)); }, stop() { stopped++; }, onended: null }; return source; }
      async decodeAudioData(data: ArrayBuffer) { return new TextDecoder().decode(data); }
      async resume() {} async close() { this.state = 'closed'; }
    });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('deduplicates shared files, preserves the chosen timbre, and handles StrictMode remount', async () => {
    const player = new SoundPlayer(); player.mount(); player.dispose(); player.mount();
    player.play('card'); await flush(); now += 100; player.play('heal'); await flush();
    expect(started).toHaveLength(2); expect(fetch).toHaveBeenCalledTimes(1); expect(filters).toHaveLength(0);
    player.dispose();
  });
  it('loads nothing for user-muted operations or a disabled/zero-volume player', async () => {
    const player = new SoundPlayer(); player.mount();
    player.play('step'); player.play('lose'); player.play('confirm'); await flush();
    setSoundEnabled(false); player.play('card'); setSoundEnabled(true); setSoundVolume(0); player.play('heal'); await flush();
    expect(fetch).not.toHaveBeenCalled(); expect(started).toEqual([]); player.dispose();
  });
  it('stops voices on mute and background, drops pending old clips instead of catching up', async () => {
    const player = new SoundPlayer(); player.mount(); player.play('hurt'); await flush();
    expect(started).toHaveLength(1); setSoundEnabled(false); expect(stopped).toBe(1);
    setSoundEnabled(true); player.play('card', () => false); await flush(); expect(started).toHaveLength(1);
    now += 100; player.play('heal'); hidden = true; document.dispatchEvent(new Event('visibilitychange')); await flush();
    expect(started).toHaveLength(1); player.dispose();
  });
  it('drops slow downloads, tolerates load failures, and does not delay game logic', async () => {
    const player = new SoundPlayer(); player.mount();
    player.play('card'); now += 1000; await flush(); expect(started).toEqual([]);
    vi.mocked(fetch).mockRejectedValueOnce(Error('offline')); player.play('boss'); await flush();
    expect(started).toEqual([]); player.dispose();
  });
});
