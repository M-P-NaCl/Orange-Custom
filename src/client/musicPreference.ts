import { useSyncExternalStore } from 'react';
const key = 'forge-music-enabled';
const changed = 'forge-music-preference';
export function musicEnabled() { try { return localStorage.getItem(key) !== 'false'; } catch { return true; } }
export function setMusicEnabled(value: boolean) { localStorage.setItem(key, String(value)); window.dispatchEvent(new Event(changed)); }
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener); window.addEventListener('storage', listener);
  return () => { window.removeEventListener(changed, listener); window.removeEventListener('storage', listener); };
}
export function useMusicEnabled() { return useSyncExternalStore(subscribe, musicEnabled, () => true); }
