import { test, expect, type Page, type WebSocketRoute } from './fixtures';
import { readFileSync, mkdirSync } from 'node:fs';
import { createGame, getPlayerView } from '../../src/engine/game';
import { contentHash } from '../../src/shared/content';
import { defaultDeck, definitions, samplePack, toCatalog } from '../../src/shared/sample';
import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';
import { selectedSounds, type SoundAction } from '../../src/client/selectedSounds';
import type { PresentationData, RoomView } from '../../src/shared/types';

const credits = JSON.parse(readFileSync('public/sfx/credits.json', 'utf8')) as { assets: { file: string; bytes: number; duration: number }[] };
const bytes = (action: SoundAction) => credits.assets.find(a => a.file === selectedSounds[action])!.bytes;
async function setup(page: Page, { spectator = false, manual = false, disabled = false } = {}) {
  await page.addInitScript(({ manual, disabled }) => {
    localStorage.setItem('forge-presentation-pace', manual ? 'fast' : 'none');
    localStorage.setItem('forge-auto-roll', String(!manual));
    if (disabled) localStorage.setItem('forge-sound-enabled', 'false');
    const probe = { starts: [] as { bytes: number; volume: number }[], stops: 0 };
    Object.assign(window, { soundProbe: probe });
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: class {
      state = 'running'; destination = {}; currentTime = 0;
      master = { value: 0, setValueAtTime(value: number) { this.value = value; } };
      createGain() { return { gain: this.master, connect() {} }; }
      createBufferSource() {
        const master = this.master;
        const source = { buffer: { bytes: 0 }, onended: undefined, connect() {}, disconnect() {}, start() { probe.starts.push({ bytes: source.buffer.bytes, volume: master.value }); }, stop() { probe.stops++; } };
        return source;
      }
      decodeAudioData(data: ArrayBuffer) { return Promise.resolve({ bytes: data.byteLength }); }
      resume() { return Promise.resolve(); }
      close() { this.state = 'closed'; return Promise.resolve(); }
    } });
  }, { manual, disabled });
  const catalog = toCatalog(samplePack());
  const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: 'Sound player', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }], 42, 'sound-browser', true);
  const viewer = spectator ? 'watcher' : 'u0';
  const view = getPlayerView(state, viewer);
  const entries = await Promise.all(definitions(catalog).map(async definition => ({ hash: await contentHash(definition), definition })));
  const room: RoomView = { id: 'ABCDEF', name: 'Sound room', hostId: 'u0', spectator, seats: [{ id: 'u0', name: 'Sound player', characterId: 'seed-wanderer', deck: defaultDeck(catalog), connected: true, ready: true }], mapId: view.mapId, catalog, proposals: [], running: true, game: view };
  let wire: WebSocketRoute;
  const update = () => wire.send(JSON.stringify({ type: 'room', room, catalogHashes: entries.map(e => e.hash) }));
  await page.routeWebSocket('**/guest-room', socket => {
    wire = socket;
    socket.onMessage(message => {
      const input = JSON.parse(String(message));
      if (input.type === 'hello') socket.send(JSON.stringify({ type: 'welcome', token: 'test', playerId: viewer, roomId: room.id, rooms: [] }));
      if (input.type === 'catalog') { socket.send(JSON.stringify({ type: 'content', entries })); update(); }
    });
  });
  await page.goto('/guest.html?room=ABCDEF');
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  const emit = (items: PresentationData[]) => {
    for (const presentation of items) {
      const seq = (view.events.at(-1)?.seq ?? 0) + 1;
      const snapshot = structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
      view.events.push({ seq, chapter: view.chapter, kind: 'info', text: 'sound test', presentation, snapshot });
    }
    view.revision++; update();
  };
  const probe = () => page.evaluate(() => (window as unknown as { soundProbe: { starts: { bytes: number; volume: number }[]; stops: number } }).soundProbe);
  const clear = () => page.evaluate(() => { (window as unknown as { soundProbe: { starts: unknown[] } }).soundProbe.starts = []; });
  // The initial own-choice notification is separate from each scenario below.
  await page.waitForTimeout(150);
  await clear();
  return { view, room, update, emit, probe, clear, close: () => wire.close() };
}

test('all 22 shipped assets have audio MIME and decode as the actual chosen OGG files', async ({ page, request }) => {
  await page.goto('/');
  for (const asset of credits.assets) {
    const response = await request.get(`/sfx/${asset.file}`);
    expect(response.headers()['content-type']).toBe('audio/ogg');
    expect((await response.body()).length).toBe(asset.bytes);
  }
  const durations = await page.evaluate(async files => {
    const context = new AudioContext();
    try { return await Promise.all(files.map(async file => context.decodeAudioData(await (await fetch(`/sfx/${file}`)).arrayBuffer()).then(buffer => buffer.duration))); }
    finally { await context.close(); }
  }, credits.assets.map(a => a.file));
  // Vorbis container duration includes encoder padding that browsers may trim.
  durations.forEach((duration, index) => expect(Math.abs(duration - credits.assets[index].duration)).toBeLessThan(0.05));
});

test('grouped cues play chosen draw/discard/card files once, trap placement and activation stay distinct', async ({ page }) => {
  const { emit, probe, view } = await setup(page);
  const card = Object.values(view.catalog.cards).find(c => c.cardType !== 'trap')!;
  emit([{ type: 'draw', actor: 'u0', count: 3 }, { type: 'discard', actor: 'u0', count: 2 }, { type: 'card', actor: 'u0', cardId: card.id }]);
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('draw'), bytes('discard'), bytes('card')]);
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  // DEV-250：「使用主动效果」横幅与使用卡片同一音效（`card` 那条 OGG）。
  emit([{ type: 'activeUse', actor: 'u0', name: '探针' }]);
  await expect.poll(async () => (await probe()).starts.slice(-1).map(s => s.bytes)).toEqual([bytes('card')]);
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  const trap = Object.values(view.catalog.cards).find(c => c.cardType === 'trap')!;
  emit([{ type: 'trapPlaced', actor: 'u0', text: 'placed' }, { type: 'card', actor: 'u0', cardId: trap.id }]);
  await expect.poll(async () => (await probe()).starts.slice(-2).map(s => s.bytes)).toEqual([bytes('trapPlace'), bytes('trapTrigger')]);
});

test('manual dice wait silently, roll starts on click, and defense resolves with the chosen result sound', async ({ page }) => {
  const { emit, probe } = await setup(page, { manual: true });
  emit([{ type: 'defend', actor: 'u0', target: 'u1', raw: 6, total: 6 }]);
  await expect(page.locator('.cue-roll-button')).toBeEnabled();
  expect((await probe()).starts).toEqual([]);
  await page.locator('.cue-roll-button').click();
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('dice')]);
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('dice'), bytes('block')]);
  await expect(page.locator('.cue-result')).toBeVisible();
});

test('six silent decisions remain silent; damage never also plays successful block', async ({ page }) => {
  const { emit, probe } = await setup(page);
  emit([{ type: 'move', actor: 'u0', path: ['p0', 'p1'], method: 'walk' }, { type: 'reserve', actor: 'u0', reserveId: 'x', name: 'test', action: 'consume' }, { type: 'defend', actor: 'u0', target: 'u1', damage: { target: 'u0', amount: 2 } }]);
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('hurt')]);
  expect(selectedSounds.lose).toBeNull(); expect(selectedSounds.select).toBeNull(); expect(selectedSounds.confirm).toBeNull(); expect(selectedSounds.cancel).toBeNull();
});

test('personal switch and volume persist independently of BGM; disabled sounds fetch no files', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', req => { if (req.url().includes('/sfx/')) requests.push(req.url()); });
  const { emit, probe } = await setup(page, { disabled: true });
  emit([{ type: 'resource', actor: 'u0', resource: 'hp', delta: 2 }]);
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  expect(requests).toEqual([]); expect((await probe()).starts).toEqual([]);
  await page.getByRole('switch', { name: '播放音效', exact: true }).check();
  await page.getByRole('slider', { name: '音效音量', exact: true }).evaluate(element => { const input = element as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '25'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  emit([{ type: 'resource', actor: 'u0', resource: 'hp', delta: 1 }]);
  await expect.poll(async () => (await probe()).starts.map(s => s.volume)).toEqual([0.25]);
  expect(await page.evaluate(() => localStorage.getItem('forge-music-enabled'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('forge-sound-volume'))).toBe('0.25');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/dev101-sound-mobile.png', fullPage: true });
});

test('background visual catch-up remains silent; fresh foreground events sound normally', async ({ page }) => {
  const { emit, probe } = await setup(page);
  const hidden = (value: boolean) => page.evaluate(next => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => next }); document.dispatchEvent(new Event('visibilitychange')); }, value);
  await hidden(true);
  emit([{ type: 'resource', actor: 'u0', resource: 'hp', delta: 2 }]);
  await page.waitForTimeout(100);
  await hidden(false);
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  expect((await probe()).starts).toEqual([]);
  emit([{ type: 'resource', actor: 'u0', resource: 'hp', delta: 1 }]);
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('heal')]);
});

test('own pending choices and urgent deadline notify once; ordinary snapshots do not repeat them', async ({ page }) => {
  const { view, room, update, probe } = await setup(page);
  view.pending = { ...view.pending!, id: 'new-human-choice' };
  room.pendingTimer = { deadline: Date.now() + 8000 };
  view.revision++; update();
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('yourTurn'), bytes('timer')]);
  view.revision++; update(); await page.waitForTimeout(1100);
  expect((await probe()).starts).toHaveLength(2);
});

test('spectators hear public results without private prompt or deadline reminders', async ({ page }) => {
  const { emit, room, update, probe } = await setup(page, { spectator: true });
  room.pendingTimer = { deadline: Date.now() + 8000 }; update();
  emit([{ type: 'resource', actor: 'u0', resource: 'stars', delta: 2 }]);
  await expect.poll(async () => (await probe()).starts.map(s => s.bytes)).toEqual([bytes('starsGain')]);
});
