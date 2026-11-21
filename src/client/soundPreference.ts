import { useSyncExternalStore } from 'react';
import { DEFAULT_SOUND_VOLUME } from './selectedSounds';

export const SOUND_PREFERENCE_EVENT = 'forge-sound-preference';
let fallbackEnabled = true, fallbackVolume = DEFAULT_SOUND_VOLUME;
export function soundEnabled() {
  try { return localStorage.getItem('forge-sound-enabled') !== 'false'; } catch { return fallbackEnabled; }
}
export function soundVolume() {
  try {
    const raw = localStorage.getItem('forge-sound-volume');
    const value = raw === null ? DEFAULT_SOUND_VOLUME : Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : DEFAULT_SOUND_VOLUME;
  } catch { return fallbackVolume; }
}
export function setSoundEnabled(value: boolean) {
  fallbackEnabled = value;
  try { localStorage.setItem('forge-sound-enabled', String(value)); } catch { /* Browser storage can be disabled. */ }
  window.dispatchEvent(new Event(SOUND_PREFERENCE_EVENT));
}
export function setSoundVolume(value: number) {
  fallbackVolume = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : DEFAULT_SOUND_VOLUME;
  try { localStorage.setItem('forge-sound-volume', String(fallbackVolume)); } catch { /* Keep the session preference. */ }
  window.dispatchEvent(new Event(SOUND_PREFERENCE_EVENT));
}
function subscribe(listener: () => void) {
  window.addEventListener(SOUND_PREFERENCE_EVENT, listener); window.addEventListener('storage', listener);
  return () => { window.removeEventListener(SOUND_PREFERENCE_EVENT, listener); window.removeEventListener('storage', listener); };
}
export function useSoundPreference() {
  const enabled = useSyncExternalStore(subscribe, soundEnabled, () => true);
  const volume = useSyncExternalStore(subscribe, soundVolume, () => DEFAULT_SOUND_VOLUME);
  return { enabled, volume };
}
