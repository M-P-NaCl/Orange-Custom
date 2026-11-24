import { defineConfig } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
// @ts-expect-error Registry is also consumed by the Node verification planner.
import { GROUPS, fileOf, validateRegistry } from './scripts/verify/registry.mjs';
validateRegistry(readdirSync('tests/e2e', { recursive: true }).filter((p): p is string => typeof p === 'string').map(p => `tests/e2e/${p.replaceAll('\\', '/')}`));
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const selected: { group: string; smoke?: boolean }[] = process.env.FORGE_VERIFY_SELECTION
  ? JSON.parse(process.env.FORGE_VERIFY_SELECTION) : Object.keys(GROUPS).map(group => ({ group }));
for (const { group } of selected) if (!GROUPS[group]) throw new Error(`Unknown E2E group: ${group}`);
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export default defineConfig({
  testDir: './tests/e2e', timeout: 45_000, workers: 1, fullyParallel: false, retries: 0,
  reporter: [['list'], ['./tests/e2e/reporter.ts']],
  testMatch: selected.map(({ group }) => fileOf(group).split('/').at(-1)!),
  grep: new RegExp(selected.map(({ group, smoke }) => `${escape(group)}\\.spec\\.ts${smoke ? '.*@smoke' : ''}`).join('|')),
  use: { viewport: { width: 1440, height: 1100 }, launchOptions: { executablePath: existsSync(chrome) ? chrome : existsSync(edge) ? edge : undefined }, screenshot: 'only-on-failure' },
  // The fixture owns one service, port pair and data directory per worker.
});
