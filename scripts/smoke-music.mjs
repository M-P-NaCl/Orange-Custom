// Optional first-party network probe; separate from deterministic CI and all player data.
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

const directory = resolve('.cache', `media-playback-${randomUUID()}`);
mkdirSync(directory, { recursive: true });
await build({ stdin: { contents: `import {mountMusic} from './src/client/musicPlayer'; window.startMusic = (music) => { window.__musicController?.dispose(); window.states=[]; window.__musicController=mountMusic(document.getElementById('player'),music,status=>window.states.push(status)); };`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'browser', format: 'iife', outfile: resolve(directory, 'player.js') });
const server = createServer((request, response) => {
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (request.url === '/player.js') { response.setHeader('Content-Type', 'application/javascript'); response.end(readFileSync(resolve(directory, 'player.js'))); }
  else { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end('<!doctype html><title>Music smoke</title><div id="player" style="width:480px"></div><script src="/player.js"></script>'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
const results = [];
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const failures = [];
  page.on('requestfailed', request => failures.push({ url: request.url(), error: request.failure()?.errorText }));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const sources = [
    { source: 'direct', url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3' },
    { source: 'youtube', url: 'https://youtu.be/M7lc1UVf-VE' },
    { source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' },
    { source: 'bilibili', url: 'https://www.bilibili.com/video/BV1B7411m7LV' },
    { source: 'spotify', url: 'https://open.spotify.com/track/0Lr4kGOYn9l83EjuK6cZFQ' },
    { source: 'netease', url: 'https://music.163.com/song?id=347230' },
  ];
  for (const music of sources) {
    failures.length = 0;
    await page.evaluate(music => window.startMusic(music), music);
    await page.waitForTimeout(8000);
    const frames = [];
    for (const frame of page.frames()) {
      try { frames.push({ url: frame.url(), media: await frame.locator('audio,video').evaluateAll(elements => elements.map(media => ({ paused: media.paused, time: media.currentTime, duration: Number.isFinite(media.duration) ? media.duration : null, loop: media.loop, error: media.error?.code }))) }); } catch { /* A platform can replace a frame during inspection. */ }
    }
    const states = await page.evaluate(() => window.states);
    const result = { source: music.source, states, frames, failures: failures.slice(0, 5), completePlaybackVerified: false, loopVerified: false };
    results.push(result); console.log(JSON.stringify(result));
    await page.screenshot({ path: resolve(directory, `${music.source}.png`) });
  }
  await page.evaluate(() => window.__musicController?.dispose());
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
writeFileSync(resolve(directory, 'results.json'), JSON.stringify(results, null, 2));
console.log(`Evidence: ${directory}`);
