import { expect, test } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error Plain ESM release helper shared with the packaging commands.
import { archiveOldReleases, order, planArchive } from '../scripts/release-archive.mjs';

const names = (...files: string[]) => files.map(name => ({ name }));

test('release versions order previews below the stable release of the same version', () => {
  expect(order('0.1.1-preview.20')).toBeLessThan(order('0.1.1-preview.21'));
  expect(order('0.1.0')).toBeLessThan(order('0.1.1-preview.1'));
  expect(order('0.1.2-preview.1')).toBeGreaterThan(order('0.1.1'));
  expect(() => order('1.0.0-other.1')).toThrow();
});

test('planning keeps the newest three versions and moves every older artifact, sidecar included', () => {
  const entries = names(
    'OrangeCustom-0.1.1-preview.21-win-x64.zip', 'OrangeCustom-0.1.1-preview.21-win-x64.zip.sha256',
    'OrangeCustom-0.1.1-preview.21-android-arm64-v8a.apk', 'OrangeCustom-0.1.1-preview.21-android-arm64-v8a.apk.sha256',
    'OrangeCustom-0.1.1-preview.21-android-arm64-v8a.apk.json', 'OrangeCustom-0.1.1-preview.21-release.json',
    'OrangeCustom-0.1.1-preview.20-win-x64.zip', 'OrangeCustom-0.1.1-preview.19-win-x64.zip',
    'OrangeCustom-0.1.1-preview.18-win-x64.zip', 'OrangeCustom-0.1.1-preview.18-win-x64.zip.sha256',
    'OrangeCustom-0.1.0-win-x64.zip', 'README.md',
  );
  const plan = planArchive(entries, 3);
  expect(plan.retained).toEqual(['0.1.1-preview.21', '0.1.1-preview.20', '0.1.1-preview.19']);
  expect(plan.archived).toBe('0.1.1-preview.19');
  // 未匹配的任何文件都不动（README 与别的非产物条目）。
  expect(plan.moves.map((move: { file: string }) => move.file)).toEqual([
    'OrangeCustom-0.1.1-preview.18-win-x64.zip', 'OrangeCustom-0.1.1-preview.18-win-x64.zip.sha256',
    'OrangeCustom-0.1.0-win-x64.zip',
  ]);
  expect(plan.moves.map((move: { version: string }) => move.version)).toEqual(['0.1.1-preview.18', '0.1.1-preview.18', '0.1.0']);
  // 少于三份版本时一份都不搬。
  expect(planArchive(names('OrangeCustom-0.1.1-preview.21-win-x64.zip', 'OrangeCustom-0.1.1-preview.20-win-x64.zip'), 3).moves).toEqual([]);
});

test('archiving moves the older files into previous/ and leaves unpacked directories alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-archive-'));
  for (const name of [
    'OrangeCustom-0.1.1-preview.21-win-x64.zip', 'OrangeCustom-0.1.1-preview.20-win-x64.zip',
    'OrangeCustom-0.1.1-preview.19-win-x64.zip', 'OrangeCustom-0.1.1-preview.18-win-x64.zip',
    'OrangeCustom-0.1.1-preview.18-win-x64.zip.sha256',
  ]) writeFileSync(join(dir, name), name);
  mkdirSync(join(dir, 'OrangeCustom-0.1.1-preview.18-win-x64'));
  writeFileSync(join(dir, 'OrangeCustom-0.1.1-preview.18-win-x64', 'README.md'), 'README.md');
  const logged: string[] = [];
  const plan = archiveOldReleases({ releaseDir: dir, log: (message: string) => logged.push(message) });
  expect(plan.moves).toHaveLength(2);
  expect(readdirSync(dir).sort()).toEqual([
    'OrangeCustom-0.1.1-preview.18-win-x64', 'OrangeCustom-0.1.1-preview.19-win-x64.zip',
    'OrangeCustom-0.1.1-preview.20-win-x64.zip', 'OrangeCustom-0.1.1-preview.21-win-x64.zip', 'previous',
  ]);
  expect(readdirSync(join(dir, 'previous')).sort()).toEqual([
    'OrangeCustom-0.1.1-preview.18-win-x64.zip', 'OrangeCustom-0.1.1-preview.18-win-x64.zip.sha256',
  ]);
  // 搬走的是同一份字节，解压目录里的东西一个字没动。
  expect(readFileSync(join(dir, 'previous', 'OrangeCustom-0.1.1-preview.18-win-x64.zip'), 'utf8')).toBe('OrangeCustom-0.1.1-preview.18-win-x64.zip');
  expect(readFileSync(join(dir, 'OrangeCustom-0.1.1-preview.18-win-x64', 'README.md'), 'utf8')).toBe('README.md');
  expect(logged).toHaveLength(1);
  // 再跑一次是空操作。
  expect(archiveOldReleases({ releaseDir: dir, log: () => {} }).moves).toEqual([]);
});