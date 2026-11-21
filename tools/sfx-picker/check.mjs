// Exercises the local decision workflow using isolated data; never edits real decisions.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPickerServer } from './server.mjs';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataRoot = path.join(workspace, '.cache', `sfx-picker-check-${randomUUID()}`);
await mkdir(dataRoot, { recursive: true });
let server = await createPickerServer({ dataRoot });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, executablePath: process.env.SFX_PICKER_BROWSER ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
let checks = 0;
try {
  const catalog = await (await fetch(`${base}/api/catalog`)).json();
  assert.equal(catalog.events.length, 30);
  assert(catalog.events.every(e => e.candidates.length === 4 && new Set(e.candidates).size === 4));
  assert(catalog.assets.every(a => catalog.providers.some(p => p.id === a.provider)));
  checks++;
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  await page.getByRole('heading', { name: catalog.events[0].title, exact: true }).waitFor();
  await page.screenshot({ path: path.join(dataRoot, 'desktop.png'), fullPage: true });
  assert.equal(await page.locator('.candidate').count(), 4); checks++;
  // Browser decoder checks all actual library files, not merely their extensions.
  const decoded = await page.evaluate(async files => {
    const results = [];
    for (let index = 0; index < files.length; index += 8) {
      results.push(...await Promise.all(files.slice(index, index + 8).map(file => new Promise((resolve, reject) => {
        const audio = document.createElement('audio');
        const timeout = setTimeout(() => reject(Error(`Audio load timeout: ${file}`)), 15000);
        audio.onloadedmetadata = () => { clearTimeout(timeout); resolve({ file, duration: audio.duration }); audio.removeAttribute('src'); audio.load(); };
        audio.onerror = () => { clearTimeout(timeout); reject(Error(`Audio decode failed: ${file}`)); };
        audio.src = `/${file}`; audio.load();
      }))));
    }
    return results;
  }, catalog.assets.map(a => a.file));
  assert.equal(decoded.length, catalog.assets.length); assert(decoded.every(a => Number.isFinite(a.duration) && a.duration > 0)); checks++;
  const saveAfter = async action => {
    const saved = page.waitForResponse(r => r.url() === `${base}/api/selection` && r.request().method() === 'PUT');
    await action(); const response = await saved; assert.equal(response.status(), 200); await response.finished();
  };
  await saveAfter(() => page.getByRole('button', { name: '采用备选 A', exact: true }).click());
  await saveAfter(() => page.locator('#note').fill('清晰，保留短尾音。'));
  await page.reload();
  await page.locator('.candidate.selected').waitFor();
  assert.equal(await page.locator('#note').inputValue(), '清晰，保留短尾音。'); checks++;
  await page.getByRole('button', { name: '试听备选 A', exact: true }).click();
  assert.match(await page.locator('#playing-status').textContent(), /正在试听/);
  await page.locator('#stop').click();
  assert.equal(await page.locator('.play.playing').count(), 0); checks++;
  await page.locator('#next').click();
  await saveAfter(() => page.getByRole('button', { name: '采用备选 B', exact: true }).click());
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
  const exportedPath = path.join(dataRoot, 'export.json'); await download.saveAs(exportedPath);
  const exported = JSON.parse(await readFile(exportedPath, 'utf8'));
  assert.equal(exported.totals.selected, 2); assert.equal(exported.selection.selections['01'].note, '清晰，保留短尾音。'); checks++;
  page.once('dialog', dialog => dialog.accept());
  await saveAfter(() => page.locator('#reset').click());
  assert.equal((await (await fetch(`${base}/api/selection`)).json()).selections['01'], undefined);
  await saveAfter(() => page.locator('#import-file').setInputFiles(exportedPath));
  assert.equal((await (await fetch(`${base}/api/selection`)).json()).selections['01'].note, '清晰，保留短尾音。'); checks++;
  await page.locator('#provider').selectOption('tmm');
  const expected = catalog.events[1].candidates.filter(id => catalog.assets.find(a => a.id === id).provider === 'tmm').length;
  assert.equal(await page.locator('.candidate').count(), expected); checks++;
  await page.locator('#provider').selectOption('');
  await page.locator('#search').fill('陷阱');
  assert.equal(await page.locator('#events [data-event]').count(), 2); checks++;
  await page.locator('#search').fill('');
  const current = await (await fetch(`${base}/api/selection`)).json();
  const invalid = structuredClone(current); invalid.selections['01'].assetId = 'not-a-candidate';
  assert.equal((await fetch(`${base}/api/selection`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(invalid) })).status, 400);
  const stale = { ...current, revision: current.revision - 1 };
  assert.equal((await fetch(`${base}/api/selection`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(stale) })).status, 409);
  assert.equal((await fetch(`${base}/api/selection`, { method: 'PUT', headers: { Origin: 'https://example.com', 'Content-Type': 'application/json' }, body: JSON.stringify(current) })).status, 403); checks++;
  const bytes = catalog.assets[0].bytes;
  const range = await fetch(`${base}/${catalog.assets[0].file}`, { headers: { Range: 'bytes=0-31' } });
  assert.equal(range.status, 206); assert.equal((await range.arrayBuffer()).byteLength, 32);
  assert.equal((await fetch(`${base}/${catalog.assets[0].file}`, { headers: { Range: `bytes=${bytes}-` } })).status, 416); checks++;
  // An asset shared across two operations must count once in the package estimate.
  let pair;
  for (const event of catalog.events) {
    const other = catalog.events.find(o => o.id !== event.id && o.candidates.some(id => event.candidates.includes(id)));
    if (other) { pair = [event, other, event.candidates.find(id => other.candidates.includes(id))]; break; }
  }
  assert(pair);
  const shared = structuredClone(current); shared.selections = Object.fromEntries(pair.slice(0, 2).map(e => [e.id, { decision: 'selected', assetId: pair[2], note: '' }]));
  assert.equal((await fetch(`${base}/api/selection`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(shared) })).status, 200);
  await page.reload(); await page.locator('#size').filter({ hasText: 'KiB' }).waitFor();
  const expectedBytes = catalog.assets.find(a => a.id === pair[2]).bytes;
  assert.equal((await page.locator('#size').textContent()).trim(), `${(expectedBytes / 1024).toFixed(1)} KiB`); checks++;
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(dataRoot, 'mobile.png'), fullPage: true }); checks++;
  assert.deepEqual(errors, []);
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  server = await createPickerServer({ dataRoot });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const restored = await (await fetch(`http://127.0.0.1:${server.address().port}/api/selection`)).json();
  assert.equal(Object.keys(restored.selections).length, 2); checks++;
  console.log(JSON.stringify({ checks, decodedAudio: decoded.length, dataRoot, realDecisionsUntouched: true }));
} finally {
  await browser.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
}
