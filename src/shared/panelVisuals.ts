// FB-072（真人 2026-11-13 21:28 提「优化地图显示」）：格子视觉的单一来源。
// 改前 18 种格子类型的填充与图标是 `Board.tsx` 顶部两行写死的表，三对「带移动」的格子与对应的
// 非移动版本连颜色连图标都一样（奖励／奖励移动都是 #f2d993 ＋ ✦，损失／损失移动 #a9c4df ＋ −，
// 传送／传送移动 #c6b7d4 ＋ ◎），滑行与冰面还共用 #cddfe7；对局下方那块「地图图例」又把其中
// 六种色值另写一遍，改色时容易漏一处。现在整份搬到这里：对局棋盘（`components/Board.tsx`）、
// 概览页随机展示（`HomeShowcase.tsx`）、工坊里的地图预览（`Workshop.tsx`）与新版地图工作区
// （`workshop/MapCanvas.tsx`）四处渲染连同图例都读这一份。
// 口径（真人 2026-11-13 21:4x 当面选定四条）：18 类整套重配、彼此拉开，每格再加一圈同系深色衬环；
// 只有那三对同名重复的格子在主图标右侧挂箭头，再移动／滑行／冰面不挂。
// 「拉开多少算拉开」不靠肉眼，判据（两两 ΔE、填充明度下限、衬环要比填充暗多少）钉在
// `tests/panel-visuals.test.ts`，改任何一个格子颜色都得先过那条用例。23:5x 他复验之后判据跟着换过一次：
// 那三对「带移动 / 非移动」不再要求拉开，而是**必须同色**（区分只靠箭头），两两 ΔE 只量其余组合。
import type { PanelType } from './types';

/** 18 类格子的填充色。全部按作者内容看待：浅色主题与纯深灰主题共用同一份（FB-051 那颗 ×2、
 *  FB-069 那面旗也都是不分主题的口径），所以这里不引 CSS 变量、也不在 theme-dark 里各配一套。
 *
 * 真人 2026-11-13 23:5x 复验 FB-072 时加了两条，这份表照它改：
 *   ①「再移动」格要**青色**（介于蓝与绿之间，#3fc9c0）——它原来是黄绿 #c3d95e，跟「奖励」「家园」那一支
 *      暖黄绿挤在一起，读图时认不出这是「还能再走一段」的格子；
 *   ② **带移动的版本与对应的非移动版本用同一个颜色**（采用非移动版本那一个）：奖励移动＝奖励、
 *      损失移动＝损失、传送移动＝传送。我原来给那三对各配了一个近似色（橙 / 淡紫蓝 / 桃红），本意是
 *      「连颜色也拉开」，但他的读法是反的——同一条血缘本该同色，**区分交给主图标右侧那两道箭头**就够，
 *      近似色反而让「传送」和「传送移动」看着像两种不相干的格子。
 * 所以判据也跟着换：这三对**必须完全同色**（`tests/panel-visuals.test.ts` 直接断言相等），
 * 「两两 ΔE ≥ 15」那条改为**只量其余组合**（合并后 15 个色，最小一对仍在 15 以上）。 */
export const PANEL_COLORS: Record<PanelType, string> = {
  neutral: '#e4ddcd',
  bonus: '#f5d34e',
  // 奖励移动＝奖励同色（FB-072 复验加要求②），靠右侧两道箭头认。
  moveBonus: '#f5d34e',
  draw: '#7fc98c',
  // 再移动：青色一族，与「抽卡」的绿和「损失」的蓝都拉开 ≥ 20（FB-072 复验加要求①）。
  move: '#3fc9c0',
  goo: '#a3ab6a',
  drop: '#7fb2e0',
  moveDrop: '#7fb2e0',
  warp: '#a070cc',
  warpMove: '#a070cc',
  warpNode: '#d7c7ec',
  heal: '#f3aecb',
  encounter: '#e97d4f',
  damage: '#e0605f',
  boss: '#c86c90',
  slide: '#a9d8e6',
  ice: '#e6eef8',
  home: '#f0b269',
};

/** 每类格子中间那颗图标。带箭头的三对不改主图标（血缘要留着），箭头由 `PANEL_MOVE_ARROW` 现挂，
 *  画法见 `components/PanelGlyph.tsx`。 */
export const PANEL_SYMBOLS: Record<PanelType, string> = {
  bonus: '✦', drop: '−', draw: '▤', encounter: '⚔', warp: '◎', home: '⌂', boss: '♛', neutral: '·', move: '»',
  moveBonus: '✦', moveDrop: '−', slide: '›', ice: '❄', warpMove: '◎', warpNode: '◉', goo: '≈', heal: '♡', damage: '↯',
};

/** 要在主图标右侧挂「还会再移动」箭头的三类——真人点名那三对同名重复的（FB-072 第③条选「只那三对」）。 */
export const PANEL_MOVE_ARROW: Partial<Record<PanelType, true>> = { moveBonus: true, moveDrop: true, warpMove: true };

/** 图例里代表「这格还会再移动」的那个字符（格子上画的是 `PanelGlyph` 里那两道箭头，两者同义）。 */
export const PANEL_ARROW_TEXT = '»';

/** 图例与「格子类型」清单的排列顺序：按语义分组（获益 → 损失 → 移动 → 传送 → 战斗 → 中性）。
 *  与 `shared/content.ts` 那份校验用的 `panelTypes` 分开——那是数据面枚举，不参与显示顺序。 */
export const PANEL_TYPE_ORDER: PanelType[] = [
  'bonus', 'moveBonus', 'draw', 'heal',
  'drop', 'moveDrop', 'damage',
  'move', 'slide', 'ice', 'goo',
  'warp', 'warpMove', 'warpNode',
  'encounter', 'boss',
  'home', 'neutral',
];

/** 衬环比填充暗多少个明度（CIE L*）。真人 2026-11-13 21:4x 选的是「同系深色描边」，
 *  这里不手填 18 个 hex，而是从填充现推，免得日后改了填充忘了改描边。 */
export const PANEL_STROKE_DARKEN = 20;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** sRGB hex → CIE L*a*b*（D65）。只为现推衬环与单测算色差用，手写、无第三方依赖。 */
export function colorToLab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(n => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIE L*a*b*（D65）→ sRGB hex。超出色域的分量直接夹住，所以很暗或很艳的颜色推出来会略偏灰，不影响判读。 */
export function labToColor([l, a, b]: [number, number, number]): string {
  const fy = (l + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const finv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const x = finv(fx) * 0.95047, y = finv(fy), z = finv(fz) * 1.08883;
  return `#${[3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z]
    .map(n => (n <= 0.0031308 ? 12.92 * Math.max(0, n) : 1.055 * Math.max(0, n) ** (1 / 2.4) - 0.055))
    .map(n => Math.round(clamp01(n) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** 两个颜色在人眼下的差别（CIE76 ΔE）。单测用它钉「任意两类格子至少差多少」。 */
export function colorDeltaE(one: string, other: string): number {
  const [l1, a1, b1] = colorToLab(one), [l2, a2, b2] = colorToLab(other);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** 与填充同色相、暗 `PANEL_STROKE_DARKEN` 个明度的那一支：格子内圈衬环的颜色（FB-072）。
 *  家园格在对局里填的是那位玩家的席位色（FB-006 起就这样），衬环也走这个函数现推，两边同一条口径。 */
export function panelStroke(color: string): string {
  const [l, a, b] = colorToLab(color);
  return labToColor([Math.max(12, l - PANEL_STROKE_DARKEN), a * 1.15, b * 1.15]);
}

export const PANEL_STROKES: Record<PanelType, string> = Object.fromEntries(
  (Object.keys(PANEL_COLORS) as PanelType[]).map(type => [type, panelStroke(PANEL_COLORS[type])]),
) as Record<PanelType, string>;

/** 一次取全：填充、衬环、主图标、要不要挂箭头。两条渲染路径与图例都从这里拿，不再各写一遍。 */
export function panelVisual(type: PanelType) {
  return { fill: PANEL_COLORS[type], stroke: PANEL_STROKES[type], symbol: PANEL_SYMBOLS[type], arrow: !!PANEL_MOVE_ARROW[type] };
}
