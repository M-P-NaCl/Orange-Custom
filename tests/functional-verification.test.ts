import { afterEach, expect, it, vi } from 'vitest';
import { functionalVerification } from '../src/client/functionalVerification';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it('only the verification build and an opted-in context can bypass visual playback', () => {
  vi.stubGlobal('window', { __FORGE_FUNCTIONAL_VERIFICATION__: true });
  vi.stubEnv('MODE', 'production');
  expect(functionalVerification()).toBe(false);
  vi.stubEnv('MODE', 'verification');
  expect(functionalVerification()).toBe(true);
  vi.stubGlobal('window', {});
  expect(functionalVerification()).toBe(false);
});
