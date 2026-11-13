// FB-079（真人 2026-11-13 22:17）：把「减少动画」那颗开关换成「游戏节奏」三档——无 / 快 / 慢。
//   无 ＝ 原来的关闭动画（弹窗一闪即走、棋子不是一步一步挪）
//   快 ＝ 现在的默认演出节奏（FB-002 / FB-008 / FB-065 那几档时长）
//   慢 ＝ 弹窗停留时间放大到 1.5 倍（棋盘上走格子那一段不放大：那是移动演出，不是弹窗）
// 这台浏览器的选择存在 `forge-presentation-pace`；从没选过时按系统「减少动效」偏好落档（跟随系统那行
// 说明会写清落在哪一档），选过一次之后就固定下来，刷新与重开都还在——与 FB-035 那套配色同一条口径。
export type PresentationPace = 'none' | 'fast' | 'slow';

/** 「慢」这一档把弹窗停留乘的倍数（真人原话「增加至1.5倍」）。 */
export const SLOW_PACE_MULTIPLIER = 1.5;

const PACE_KEY = 'forge-presentation-pace';

/** 读这台浏览器选过的节奏；没选过返回 undefined（由调用方按系统偏好落档，并且不落盘）。 */
export function loadPresentationPace(): PresentationPace | undefined {
  const saved = localStorage.getItem(PACE_KEY);
  if (saved === 'none' || saved === 'fast' || saved === 'slow') return saved;
  // 迁一次旧键：上一版这台浏览器存的是「减少动画」三态偏好（forge-motion-preference），
  // 再早是一个布尔键 forge-reduced-motion。认不出来就当没选过，让系统偏好重新落档。
  const legacy = localStorage.getItem('forge-motion-preference');
  if (legacy === 'reduced') return 'none';
  if (legacy === 'full') return 'fast';
  if (localStorage.getItem('forge-reduced-motion') === 'true') return 'none';
  return undefined;
}

export function savePresentationPace(pace: PresentationPace) { localStorage.setItem(PACE_KEY, pace); }

/** 弹窗停留时长按节奏缩放：只有「慢」这一档放大，走格子的移动演出不在这里（调用方自己排除）。 */
export function paceDwellScale(pace: PresentationPace) { return pace === 'slow' ? SLOW_PACE_MULTIPLIER : 1; }
