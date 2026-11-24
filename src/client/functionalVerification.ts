// Vite folds this guard to false in production. Only the verification bundle
// and an explicitly opted-in browser context can bypass visual playback.
export function functionalVerification() {
  return import.meta.env.MODE === 'verification'
    && (window as Window & { __FORGE_FUNCTIONAL_VERIFICATION__?: boolean }).__FORGE_FUNCTIONAL_VERIFICATION__ === true;
}
