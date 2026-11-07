import { useCallback, useEffect, useState } from 'react';

/**
 * FB-010：黑夜模式。主题名持久化在 localStorage，`<html data-theme>` 驱动 theme-dark.css；
 * 未手动选择时跟随系统 prefers-color-scheme，并在系统切换时同步（已被手动选择则尊重手动值）。
 */
export type ThemeName = 'light' | 'dark';
const STORAGE_KEY = 'forge-theme';

const systemPrefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function storedTheme(): ThemeName {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* 浏览器禁用存储时退回浅色 */ }
  return systemPrefersDark() ? 'dark' : 'light';
}

export function applyTheme(theme: ThemeName) {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme;
}

if (typeof document !== 'undefined') applyTheme(storedTheme());

export function useTheme() {
  const [theme, setTheme] = useState<ThemeName>(() => storedTheme());
  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const change = () => {
      let manual = null;
      try { manual = localStorage.getItem(STORAGE_KEY); } catch { /* 忽略 */ }
      if (manual !== 'dark' && manual !== 'light') setTheme(media.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const toggle = useCallback(() => setTheme(previous => {
    const next: ThemeName = previous === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* 忽略 */ }
    return next;
  }), []);
  return { theme, toggle };
}
