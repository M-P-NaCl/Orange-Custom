import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { mkdirSync, createWriteStream } from 'node:fs';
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
async function reservePort() {
  const reservation = createServer();
  await new Promise<void>((done, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', done); });
  const port = (reservation.address() as { port: number }).port;
  return { port, release: () => new Promise<void>((done, reject) => reservation.close(error => error ? reject(error) : done())) };
}
export const test = base.extend<{}, { service: Service }>({
  service: [async ({}, use, workerInfo) => {
    const dataDir = resolve(`.cache/e2e-data-${randomUUID()}-w${workerInfo.workerIndex}`);
    mkdirSync(dataDir, { recursive: true });
    let running: ReturnType<typeof spawn> | undefined;
    const log = createWriteStream(`${dataDir}/server.log`);
    try {
      let service: Service | undefined;
      // Reserve both ports together. Retry the small close/listen race without touching other services.
      for (let attempt = 0; attempt < 5; attempt++) {
        const local = await reservePort(), room = await reservePort();
        await Promise.all([local.release(), room.release()]);
        const child = spawn(process.execPath, ['dist/server.mjs'], {
          windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, FORGE_PORT: String(local.port), FORGE_ROOM_PORT: String(room.port), FORGE_DATA_DIR: dataDir, FORGE_CPU_MS: '40' },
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
            if (response.ok && config.roomPort === room.port) { service = { local: url, room: `http://127.0.0.1:${room.port}`, dataDir }; break; }
          } catch { /* Wait for this child to listen. */ }
          await new Promise(done => setTimeout(done, 50));
        }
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
