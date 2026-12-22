import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { mkdirSync, createWriteStream, existsSync } from 'node:fs';
import { resolve } from 'node:path';
export type { Page, WebSocketRoute } from '@playwright/test';
export { expect };

type Service = { local: string; room: string; dataDir: string };
export function localURL() {
  if (!process.env.FORGE_E2E_LOCAL_URL) throw new Error('E2E service fixture is not running');
  return process.env.FORGE_E2E_LOCAL_URL;
}
export function roomURL() {
  if (!process.env.FORGE_E2E_ROOM_URL) throw new Error('E2E service fixture is not running');
  return process.env.FORGE_E2E_ROOM_URL;
}
async function reservePort(host = '127.0.0.1') {
  const reservation = createServer();
  await new Promise<void>((done, reject) => { reservation.once('error', reject); reservation.listen(0, host, done); });
  const port = (reservation.address() as { port: number }).port;
  let released = false;
  return { port, release: () => {
    if (released) return Promise.resolve();
    released = true;
    return new Promise<void>((done, reject) => reservation.close(error => error ? reject(error) : done()));
  } };
}
export const test = base.extend<{}, { service: Service; nativePresentation: boolean }>({
  nativePresentation: [false, { scope: 'worker', option: true }],
  browser: [async ({ browser, nativePresentation }, use) => {
    if (nativePresentation) { await use(browser); return; }
    const original = browser.newContext;
    browser.newContext = async options => {
      const context = await original.call(browser, { ...options, reducedMotion: 'reduce' });
      await context.addInitScript(() => {
        (window as Window & { __FORGE_FUNCTIONAL_VERIFICATION__?: boolean }).__FORGE_FUNCTIONAL_VERIFICATION__ = true;
        // Use supported player preferences, including for manually created contexts
        // and pages. Presentation-specific projects never install this script.
        try {
          localStorage.setItem('forge-presentation-pace', 'none');
          localStorage.setItem('forge-auto-roll', 'true');
          localStorage.setItem('forge-sound-enabled', 'false');
          localStorage.setItem('forge-music-enabled', 'false');
        } catch { /* about:blank has no persistent origin */ }
        document.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.dataset.functionalVerification = 'true';
          // 自定义特效（DEV-228「每个特效体都要能控制动画」）不吃这道夹具闸门——它是作者用代码设计的一次性特效，
          // 功能性验证下也照播照动；`:not(.board-fx-custom)` 连同 `:not(.board-fx-custom *)` 把特效根与里面的形状让出去。
          style.textContent = '*:not(.board-fx-custom):not(.board-fx-custom *),*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}';
          document.head.appendChild(style);
        }, { once: true });
      });
      return context;
    };
    try { await use(browser); } finally { browser.newContext = original; }
  }, { scope: 'worker' }],
  service: [async ({ nativePresentation }, use, workerInfo) => {
    if (!existsSync('.cache/verify/client/index.html') || !existsSync('dist/server.mjs'))
      throw new Error('Run npm.cmd run verify to build the isolated verification client before browser tests');
    const dataDir = resolve(`.cache/e2e-data-${randomUUID()}-w${workerInfo.workerIndex}`);
    mkdirSync(dataDir, { recursive: true });
    let running: ReturnType<typeof spawn> | undefined;
    const log = createWriteStream(`${dataDir}/server.log`);
    try {
      let service: Service | undefined;
      // Reserve both ports together. Retry the small close/listen race without touching other services.
      for (let attempt = 0; attempt < 5; attempt++) {
        const local = await reservePort(), room = await reservePort('0.0.0.0');
        await local.release();
        const child = spawn(process.execPath, ['dist/server.mjs'], {
          windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
          // Keep real synchronization acknowledgements. With pace=none they arrive
          // promptly; bypassing this gate lets CPU packets outrun functional views.
          env: { ...process.env, FORGE_PORT: String(local.port), FORGE_ROOM_PORT: String(room.port), FORGE_DATA_DIR: dataDir, FORGE_CPU_MS: '40', FORGE_PRESENTATION_HOLD_MS: '12000', FORGE_CLIENT_DIR: resolve('.cache/verify/client') },
        });
        running = child;
        child.stdout!.pipe(log, { end: false }); child.stderr!.pipe(log, { end: false });
        let spawnError: Error | undefined;
        child.once('error', error => { spawnError = error; });
        const url = `http://127.0.0.1:${local.port}`;
        const deadline = Date.now() + 20_000;
        while (Date.now() < deadline && child.exitCode === null && !spawnError) {
          try {
            const response = await fetch(`${url}/api/config`, { signal: AbortSignal.timeout(500) });
            const config = await response.json();
            if (response.ok && config.roomPort === room.port) {
              // The product normally binds this listener lazily. Keep its lease
              // until the service is ready, then bind immediately through the real
              // authenticated endpoint, before browser sockets can steal the port.
              await room.release();
              const opened = await fetch(`${url}/api/host`, { method: 'POST', headers: { 'X-Forge-Key': config.hostKey }, signal: AbortSignal.timeout(3000) });
              if (opened.ok) service = { local: url, room: `http://127.0.0.1:${room.port}`, dataDir };
              break;
            }
          } catch { /* Wait for this child to listen. */ }
          await new Promise(done => setTimeout(done, 50));
        }
        await room.release();
        if (spawnError) { running = undefined; throw spawnError; }
        if (service) break;
        child.kill();
        await new Promise<void>(done => { if (child.exitCode !== null) done(); else child.once('exit', () => done()); });
      }
      if (!service) throw new Error(`Isolated E2E server failed to start; see ${dataDir}/server.log`);
      process.env.FORGE_E2E_LOCAL_URL = service.local;
      process.env.FORGE_E2E_ROOM_URL = service.room;
      await use(service);
    } finally {
      delete process.env.FORGE_E2E_LOCAL_URL; delete process.env.FORGE_E2E_ROOM_URL;
      if (running && running.exitCode === null) {
        const child = running;
        child.kill();
        await new Promise<void>(done => { if (child.exitCode !== null) done(); else child.once('exit', () => done()); });
      }
      log.end();
    }
  }, { scope: 'worker', auto: true, timeout: 120_000 }],
  baseURL: async ({ service }, use) => { await use(service.local); },
});
