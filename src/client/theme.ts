import { useCallback, useEffect, useState } from 'react';

/**
 * FB-010：黑夜模式。FB-035 把它扩成三档偏好：跟随系统 / 浅色 / 深色。
 * 偏好名持久化在 localStorage，`<html data-theme>` 驱动 theme-dark.css。
 * 口径与原来一致：没手动选过（或明确选回「跟随系统」）就跟着系统的 prefers-color-scheme，
 * 系统切换时界面同步；选了浅色 / 深色就尊重手动值，不再跟系统跑。
 * 旧版本只写过 'dark' / 'light' 两个值，这里原样读成手动档，不需要迁移。
 */
export type ThemeName = 'light' | 'dark';
export type ThemePreference = 'system' | ThemeName;
const STORAGE_KEY = 'forge-theme';

const systemPrefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function storedPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch { /* 浏览器禁用存储时按「跟随系统」处理 */ }
  return 'system';
}

/** 偏好 + 系统倾向 → 实际生效的主题。 */
export function resolveTheme(preference: ThemePreference, systemDark = systemPrefersDark()): ThemeName {
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
}

export function storedTheme(): ThemeName { return resolveTheme(storedPreference()); }

export function applyTheme(theme: ThemeName) {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme;
}

if (typeof document !== 'undefined') applyTheme(storedTheme());

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => storedPreference());
  const [systemDark, setSystemDark] = useState(() => systemPrefersDark());
  const theme = resolveTheme(preference, systemDark);
  useEffect(() => { applyTheme(theme); }, [theme]);
  // 只有「跟随系统」这一档才跟着系统的深浅色切换走；手动档保持不动。
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(media.matches);
    const change = () => setSystemDark(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const setPreference = useCallback((next: ThemePreference) => {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* 忽略：本轮改动只影响这个标签页 */ }
    setPreferenceState(next);
  }, []);
  // 侧栏 / 访客页底部那个一键切换：点一下就是把当前生效的主题「写死」成手动档。
  const toggle = useCallback(() => setPreference(theme === 'dark' ? 'light' : 'dark'), [theme, setPreference]);
  return { theme, preference, setPreference, toggle };
}
