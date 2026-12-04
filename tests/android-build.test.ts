import { expect, test } from 'vitest';
// @ts-expect-error Plain ESM build helper shared with the release command.
import { versionCode } from '../scripts/android/common.mjs';
test('Android versions order previews, stable releases and later versions without overflow', () => {
  expect(versionCode('0.1.1-preview.18')).toBe(1010018);
  expect(versionCode('0.1.1-preview.19')).toBeGreaterThan(versionCode('0.1.1-preview.18'));
  expect(versionCode('0.1.1')).toBeGreaterThan(versionCode('0.1.1-preview.9998'));
  expect(versionCode('0.1.2-preview.1')).toBeGreaterThan(versionCode('0.1.1'));
  for(const invalid of ['1.0.0-preview.0','1.0.0-preview.9999','0.100.0','0.0.100','21.1.0','1.0.0-other.1']) expect(()=>versionCode(invalid)).toThrow();
});
