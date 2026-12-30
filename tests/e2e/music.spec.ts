import { test, expect, type Page, type WebSocketRoute } from './fixtures';
import { createGame, getPlayerView } from '../../src/engine/game';
import { defaultDeck, definitions, samplePack, toCatalog } from '../../src/shared/sample';
import { contentHash } from '../../src/shared/content';
import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';
import type { PresentationData, RoomView } from '../../src/shared/types';
import type { Music } from '../../src/shared/music';

const direct: Music = { source: 'direct', url: 'https://media.example.test/map.mp3' };
const youtube: Music = { source: 'youtube', url: 'https://youtu.be/M7lc1UVf-VE' };
const alternate: Music = { source: 'youtube', url: 'https://youtu.be/dQw4w9WgXcQ' };
const soundcloud: Music = { source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' };
async function mocks(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { musicProbe: string[] }; w.musicProbe = [];
    HTMLMediaElement.prototype.play = function () { w.musicProbe.push(`play:${this.src}`); this.dispatchEvent(new Event('playing')); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { w.musicProbe.push(`pause:${this.src}`); };
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.route('https://**/*', async route => {
    const url = route.request().url();
    if (url.includes('youtube.com/iframe_api')) return route.fulfill({ contentType: 'application/javascript', body: `window.YT={Player:class{constructor(el,opts){window.youtubeEvents=opts.events;musicProbe.push('youtube:create');setTimeout(()=>opts.events.onReady(),0)}playVideo(){musicProbe.push('youtube:play');window.youtubeEvents.onStateChange({data:1})}pauseVideo(){window.youtubeEvents.onStateChange({data:2})}destroy(){musicProbe.push('youtube:destroy')}}};window.onYouTubeIframeAPIReady();` });
    if (url.includes('soundcloud.com/player/api.js')) return route.fulfill({ contentType: 'application/javascript', body: `const Events={READY:'ready',PLAY:'play',FINISH:'finish',ERROR:'error'};const Widget=()=>{musicProbe.push('soundcloud:create');return{bind(e,fn){if(e==='ready')setTimeout(fn,0)},unbind(){},play(){musicProbe.push('soundcloud:play')},pause(){musicProbe.push('soundcloud:pause')}}};Widget.Events=Events;window.SC={Widget};` });
    if (url.includes('spotify.com/embed/iframe-api/v1')) return route.fulfill({ contentType: 'application/javascript', body: `window.onSpotifyIframeApiReady({createController(el,opts,cb){musicProbe.push('spotify:create');const f=document.createElement('iframe');f.src='https://open.spotify.com/embed/track/test';el.replaceWith(f);cb({play(){musicProbe.push('spotify:play')},pause(){},destroy(){musicProbe.push('spotify:destroy');f.remove()},addListener(e,fn){if(e==='ready')setTimeout(fn,0)}})}});` });
    return route.fulfill({ contentType: 'text/html', body: '<html><body><button>Platform play</button></body></html>' });
  });
}
async function match(page: Page, allowed = true, initial: Music = youtube) {
  await mocks(page);
  const catalog = toCatalog(samplePack()); catalog.maps['seed-orbit'].music = initial;
  const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: 'P0', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }], 42, 'music-browser', true);
  state.settings = { ...state.settings!, musicAllowed: allowed };
  const view = getPlayerView(state, 'u0');
  const entries = await Promise.all(definitions(catalog).map(async definition => ({ hash: await contentHash(definition), definition })));
  const room: RoomView = { id: 'ABCDEF', name: 'Music', hostId: 'u0', seats: [{ id: 'u0', name: 'P0', characterId: 'seed-wanderer', deck: defaultDeck(catalog), connected: true, ready: true }], mapId: view.mapId, catalog, proposals: [], running: true, game: view };
  let wire: WebSocketRoute;
  const update = () => wire.send(JSON.stringify({ type: 'room', room, catalogHashes: entries.map(e => e.hash) }));
  await page.routeWebSocket('**/guest-room', socket => {
    wire = socket; socket.onMessage(message => {
      const input = JSON.parse(String(message));
      if (input.type === 'hello') socket.send(JSON.stringify({ type: 'welcome', token: 'test', playerId: 'u0', roomId: room.id, rooms: [] }));
      if (input.type === 'catalog') { socket.send(JSON.stringify({ type: 'content', entries })); update(); }
    });
  });
  await page.goto('/guest.html?room=ABCDEF'); await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  const setMusic = (music: Music | null, presentation?: PresentationData) => {
    view.music = music; view.revision++;
    const snapshot = structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
    view.events.push({ seq: (view.events.at(-1)?.seq ?? 0) + 1, chapter: view.chapter, text: 'music', kind: 'info', logHidden: !presentation, snapshot, presentation });
    update();
  };
  const probe = () => page.evaluate(() => (window as unknown as { musicProbe: string[] }).musicProbe);
  return { setMusic, probe, view, update };
}

test('single player, stable identity, switches, stop and persisted local toggle', async ({ page }) => {
  const { setMusic, probe, update } = await match(page);
  const musicSwitch = page.getByRole('switch', { name: '播放音乐', exact: true });
  const autoRoll = page.getByRole('switch', { name: '自动掷骰', exact: true });
  const [musicBox, rollBox] = await Promise.all([musicSwitch.boundingBox(), autoRoll.boundingBox()]);
  expect(Math.abs(musicBox!.y + musicBox!.height / 2 - rollBox!.y - rollBox!.height / 2)).toBeLessThan(1);
  await expect.poll(async () => (await probe()).filter(v => v === 'youtube:create').length).toBe(1);
  await expect(page.locator('.game-page > .music-panel')).toHaveCount(1);
  await expect(page.locator('.board-area .music-panel, .game-layout .music-panel')).toHaveCount(0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    const [music, layout, hand, legend] = await Promise.all(['.music-panel', '.game-layout', '.hand-section', '.board-legend'].map(selector => page.locator(selector).boundingBox()));
    for (const preceding of [layout, hand, legend]) expect(music!.y).toBeGreaterThanOrEqual(preceding!.y + preceding!.height);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  update(); setMusic({ ...youtube, url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=42' });
  await expect(page.locator('.music-panel iframe')).toHaveCount(1);
  expect((await probe()).filter(v => v === 'youtube:create').length).toBe(1);
  setMusic(alternate);
  await expect.poll(async () => (await probe()).filter(v => v === 'youtube:create').length).toBe(2);
  const calls = await probe(); expect(calls.indexOf('youtube:destroy')).toBeLessThan(calls.lastIndexOf('youtube:create'));
  await page.evaluate('window.youtubeEvents.onStateChange({data:2})');
  await expect(page.locator('.music-panel')).toContainText('已暂停');
  await page.evaluate('window.youtubeEvents.onStateChange({data:0})');
  setMusic(alternate); await expect(page.locator('.music-panel')).toContainText('播放完毕');
  expect((await probe()).filter(v => v === 'youtube:create').length).toBe(2);
  await musicSwitch.uncheck(); await expect(page.locator('.music-panel')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('forge-music-enabled'))).toBe('false');
  await musicSwitch.check(); await expect(page.locator('.music-panel iframe')).toHaveCount(1);
  setMusic(null); await expect(page.locator('.music-panel')).toHaveCount(0);
});

test('host prohibition and local off load no external players or SDKs', async ({ page }) => {
  const external: string[] = []; page.on('request', request => { if (request.url().startsWith('https://')) external.push(request.url()); });
  const { setMusic } = await match(page, false, youtube);
  await expect(page.getByRole('switch', { name: '播放音乐', exact: true })).toBeDisabled();
  setMusic({ source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' });
  await expect(page.locator('.music-panel')).toHaveCount(0); expect(external).toEqual([]);
});

test('a saved personal off preference loads no external resources, enabling uses latest music', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('forge-music-enabled', 'false'));
  const external: string[] = []; page.on('request', request => { if (request.url().startsWith('https://')) external.push(request.url()); });
  const { setMusic, probe } = await match(page, true, youtube);
  setMusic({ source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' });
  await expect(page.getByRole('switch', { name: '播放音乐', exact: true })).not.toBeChecked();
  await expect(page.locator('.music-panel')).toHaveCount(0); expect(external).toEqual([]);
  await page.getByRole('switch', { name: '播放音乐', exact: true }).check();
  await expect.poll(async () => (await probe()).includes('soundcloud:create')).toBe(true);
  expect(await probe()).not.toContain('youtube:create');
});

test('failed media stops without fallback, and stale SDK loading never creates an old player', async ({ page }) => {
  const { setMusic, probe } = await match(page);
  await expect.poll(async () => (await probe()).includes('youtube:create')).toBe(true);
  await page.evaluate('window.youtubeEvents.onError()');
  await expect(page.locator('.music-panel')).toContainText('音乐加载失败');
  await expect(page.locator('.music-panel iframe')).toHaveCount(0);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }); let requested = false;
  await page.route('**/player/api.js', async route => { requested = true; await gate; await route.fulfill({ contentType: 'application/javascript', body: 'window.SC={Widget:()=>{musicProbe.push("stale:create");return {bind(){},pause(){},unbind(){}}}};window.SC.Widget.Events={};' }); });
  setMusic(soundcloud); await expect.poll(() => requested).toBe(true);
  setMusic(youtube); await expect.poll(async () => (await probe()).filter(v => v === 'youtube:create').length).toBe(2);
  release(); await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 30)));
  expect(await probe()).not.toContain('stale:create');
});

test('autoplay rejection leaves a working manual play action', async ({ page }) => {
  const { probe } = await match(page);
  await expect.poll(async () => (await probe()).includes('youtube:create')).toBe(true);
  await page.evaluate('window.youtubeEvents.onAutoplayBlocked()');
  await expect(page.locator('.music-panel')).toContainText('浏览器阻止了自动播放');
  await page.locator('.music-panel').getByRole('button', { name: '播放', exact: true }).click();
  await expect(page.locator('.music-panel')).toContainText('正在播放');
});

test('available sources use native loops only and clean up previous SDK players', async ({ page }) => {
  const { setMusic, probe } = await match(page);
   await expect.poll(async () => (await probe()).includes('youtube:create')).toBe(true);
  const yt = page.locator('.music-player iframe'); await expect(yt).toHaveAttribute('referrerpolicy', 'strict-origin'); await expect(yt).toHaveAttribute('src', /loop=1.*playlist=M7lc1UVf-VE/);
  await page.screenshot({ path: '.cache/music-panel-youtube.png', fullPage: true });
  setMusic({ source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' });
  await expect.poll(async () => (await probe()).includes('soundcloud:create')).toBe(true);
  expect(await probe()).toContain('youtube:destroy'); await expect(page.locator('.music-player iframe')).toHaveAttribute('src', /w.soundcloud.com/);
  setMusic({ source: 'bilibili', url: 'https://www.bilibili.com/video/BV1B7411m7LV' });
  await expect(page.locator('.music-player iframe')).toHaveAttribute('src', /player.bilibili.com.*p=1/);
  setMusic({ source: 'bilibili', url: 'https://www.bilibili.com/video/BV1B7411m7LV?p=2' });
  await expect(page.locator('.music-player iframe')).toHaveAttribute('src', /player.bilibili.com.*bvid=BV1B7411m7LV&p=2/);
  expect(await probe()).toContain('soundcloud:pause');
  setMusic({ source: 'spotify', url: 'https://open.spotify.com/track/0Lr4kGOYn9l83EjuK6cZFQ' });
  await expect.poll(async () => (await probe()).includes('spotify:create')).toBe(true);
  setMusic({ source: 'netease', url: 'https://music.163.com/#/song?id=347230' });
  await expect(page.locator('.music-player iframe')).toHaveAttribute('src', /music.163.com\/outchain\/player\?type=2&id=347230/);
  setMusic({ source: 'netease', url: 'https://music.163.com/#/program?id=2518062432' });
  await expect(page.locator('.music-player iframe')).toHaveAttribute('src', /music.163.com\/outchain\/player\?type=3&id=2518062432/);
  await expect(page.locator('.music-panel a')).toHaveAttribute('href', 'https://music.163.com/program?id=2518062432');
  setMusic({ source: 'netease', url: 'https://music.163.com/dj?id=2066769326' });
  await expect(page.locator('.music-player iframe')).toHaveAttribute('src', /music.163.com\/outchain\/player\?type=3&id=2066769326&auto=1&height=66/);
  await expect(page.locator('.music-panel a')).toHaveAttribute('href', 'https://music.163.com/dj?id=2066769326');
  expect(await probe()).toContain('spotify:destroy'); await expect(page.locator('.music-player iframe')).toHaveCount(1);
});

test('upgrade switches at its presentation after preceding cues', async ({ page }) => {
  const { setMusic, probe } = await match(page, true, soundcloud);
  // 冻结点留两秒余量：高负载下 evaluate→pauseAt 的间隔里虚拟时钟会走过取值那一瞬，pauseAt 就报「Cannot fast-forward to the past」（同 presentation.helpers 的口径）。
  await page.clock.install(); await page.clock.pauseAt(await page.evaluate(() => new Date(Date.now() + 2000)));
  setMusic(soundcloud, { type: 'resource', actor: 'u0', resource: 'stars', delta: 1 });
  await expect(page.locator('.presentation-banner--resource')).toBeVisible();
  setMusic(youtube, { type: 'norma', actor: 'u0', level: 2 });
  expect(await probe()).not.toContain('youtube:create');
  await page.clock.runFor(1200); await expect(page.locator('.presentation-norma')).toBeVisible();
  await expect.poll(async () => (await probe()).includes('youtube:create')).toBe(true);
});

test('workshop preview validates, stops on edit and saves music attributes', async ({ page, request }) => {
  await mocks(page);
  const pack = await (await request.get('/api/library')).json();
  const role = pack.definitions.find((d: { kind: string; role?: string }) => d.kind === 'character' && d.role === 'player');
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: role.name, exact: true }).click();
  const musicSettings = page.locator('details.music-editor');
  await expect(musicSettings).not.toHaveAttribute('open', '');
  await expect(page.getByLabel('音乐来源', { exact: true })).toBeHidden();
  await musicSettings.locator('summary').click();
  await expect(page.getByLabel('音乐来源', { exact: true }).locator('option[value=direct]')).toHaveCount(0);
  await page.getByLabel('音乐来源', { exact: true }).selectOption('soundcloud');
  await page.getByLabel('音乐链接', { exact: true }).fill(soundcloud.url);
  await page.getByRole('button', { name: '试听', exact: true }).click(); await expect(page.locator('.music-panel iframe')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '停止', exact: true })).toHaveClass(/button secondary/);
  await musicSettings.locator('summary').click();
  await expect(page.locator('.music-panel')).toHaveCount(0);
  await musicSettings.locator('summary').click();
  await expect(page.getByRole('button', { name: '试听', exact: true })).toHaveClass(/button secondary/);
  await page.getByRole('button', { name: '试听', exact: true }).click();
  await page.getByLabel('音乐链接', { exact: true }).fill('https://soundcloud.com/forss/another-song'); await expect(page.locator('.music-panel')).toHaveCount(0);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('作品已保存');
  const saved = await (await request.get('/api/library')).json(); expect(saved.definitions.find((d: { id: string }) => d.id === role.id).music).toEqual({ source: 'soundcloud', url: 'https://soundcloud.com/forss/another-song' });
});

test('settings persist the same personal music preference', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '设置', exact: true }).click();
  const toggle = page.getByRole('switch', { name: '播放音乐', exact: true });
  await expect(toggle).toBeChecked(); await toggle.uncheck();
  await page.reload(); await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByRole('switch', { name: '播放音乐', exact: true })).not.toBeChecked();
});

test('retained direct configurations never load media or expose an original-site action', async ({ page, request }) => {
  const external: string[] = []; page.on('request', request => { if (request.url().startsWith('https://')) external.push(request.url()); });
  const { setMusic } = await match(page, true, direct);
  await expect(page.locator('.music-panel')).toContainText('该音乐来源暂未开放');
  await expect(page.locator('.music-panel audio, .music-panel video, .music-panel iframe')).toHaveCount(0);
  await expect(page.locator('.music-panel a')).toHaveCount(0);
  setMusic({ ...direct, url: 'https://media.example.test/role.mp3' });
  await expect(page.locator('.music-panel')).toContainText('该音乐来源暂未开放');
  expect(external).toEqual([]);
  const { hostKey } = await (await request.get('/api/config')).json();
  const pack = await (await request.get('/api/library')).json();
  const role = pack.definitions.find((d: { kind: string; role?: string }) => d.kind === 'character' && d.role === 'player');
  role.music = direct;
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: pack });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: role.name, exact: true }).click();
  await page.locator('details.music-editor > summary').click();
  await expect(page.getByLabel('音乐来源', { exact: true })).toHaveValue('unavailable');
  await expect(page.getByRole('button', { name: '试听', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('作品已保存');
  const saved = await (await request.get('/api/library')).json();
  expect(saved.definitions.find((d: { id: string }) => d.id === role.id).music).toEqual(direct);
  expect(external).toEqual([]);
});

test('fullscreen hides the music panel without unmounting playback', async ({ page }) => {
  const { probe } = await match(page);
  await expect.poll(async () => (await probe()).includes('youtube:create')).toBe(true);
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('fullscreen fallback')); };
  });
  await page.getByRole('button', { name: '全屏视图', exact: true }).click();
  const root = page.locator('.game-page');
  await expect(root).toHaveClass(/fullscreen-view/);
  const panel = page.locator('.game-page > .music-panel');
  await expect(panel).toHaveCount(1);
  await expect(panel).toBeHidden();
  expect((await probe()).filter(value => value === 'youtube:create')).toHaveLength(1);
});
