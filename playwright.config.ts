import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export default defineConfig({
  testDir: './tests/e2e', timeout: 45_000, workers: 1, fullyParallel: false,
  globalTeardown: './tests/e2e/teardown.ts',
  use: { baseURL: 'http://127.0.0.1:24666', viewport: { width: 1440, height: 1100 }, launchOptions: { executablePath: existsSync(chrome) ? chrome : existsSync(edge) ? edge : undefined }, screenshot: 'only-on-failure' },
  webServer: { command: 'node dist/server.mjs', url: 'http://127.0.0.1:24666/api/config', reuseExistingServer: false, env: { FORGE_PORT: '24666', FORGE_ROOM_PORT: '24667', FORGE_DATA_DIR: `.cache/e2e-data-${randomUUID()}`, FORGE_CPU_MS: '40' } },
});
