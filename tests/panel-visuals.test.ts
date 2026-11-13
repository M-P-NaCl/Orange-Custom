import { describe, expect, it } from 'vitest';
import { panelTypes } from '../src/shared/content';
import { PANEL_LABELS, SEAT_COLORS } from '../src/shared/labels';
import {
  PANEL_ARROW_TEXT,
  PANEL_COLORS,
  PANEL_MOVE_ARROW,
  PANEL_STROKE_DARKEN,
  PANEL_STROKES,
  PANEL_SYMBOLS,
  PANEL_TYPE_ORDER,
  colorDeltaE,
  colorToLab,
  labToColor,
  panelStroke,
  panelVisual,
} from '../src/shared/panelVisuals';
import type { PanelType } from '../src/shared/types';

// FB-072（真人 2026-11-13 21:28 提「优化地图显示」：格子之间要分得开，带移动的格子别再和非移动版本同色同图标）。
// 21:4x 当面选定四条：18 类整套重配 ＋ 每圈同系深色衬环 / 主图标自带箭头 / 只那三对同名重复的 / 图例补全 18 类。
// **23:5x 他复验之后加了两条，判据跟着改**：①「再移动」改青色；② 带移动的版本采用对应非移动版本的颜色，
// 也就是那三对**必须同色**，区分只交给主图标右侧那两道箭头——于是「两两 ΔE ≥ 15」改为只量其余组合，
// 原先那条「三对要拉得比一般更开（≥ 20）」反过来变成「三对必须一模一样」。
// 其余判据不变：填充明度 L* ≥ 55（格子上那颗深绿图标与 FB-051 的黑 ×2 要读得清），
// 衬环比填充暗 15 个明度以上、且在纸面底色上看得见。改任何一个格子颜色都得先过这一关。
const MIN_DELTA_E = 15;
const MIN_DELTA_E_NAMED = 20;
const MIN_FILL_LIGHTNESS = 55;
const MIN_STROKE_DARKNESS = 15;
/** 棋盘纸面色（styles.css 里 .game-page .board-stage .board-legend 那一档浅底），衬环在它上面要比得出来。 */
const PAPER = '#f4f5ea';
/** 真人点名的三对：带移动的格子与它对应的非移动版本（23:5x 起这三对是**同一个颜色**）。 */
const NAMED_PAIRS: [PanelType, PanelType][] = [['bonus', 'moveBonus'], ['drop', 'moveDrop'], ['warp', 'warpMove']];
/** 这对里两边同色，不参与「两两 ΔE」那道判定。 */
const SAME_COLOR_PAIRS = new Set(NAMED_PAIRS.map(([plain, variant]) => [plain, variant].sort().join('|')));

const all = [...panelTypes];

describe('FB-072 格子配色表', () => {
  it('18 类一类不缺不多，且每类都有填充、衬环与图标', () => {
    expect(Object.keys(PANEL_COLORS).sort()).toEqual([...all].sort());
    expect(Object.keys(PANEL_SYMBOLS).sort()).toEqual([...all].sort());
    expect(Object.keys(PANEL_STROKES).sort()).toEqual([...all].sort());
    for (const type of all) {
      expect(PANEL_COLORS[type]).toMatch(/^#[0-9a-f]{6}$/);
      expect(PANEL_STROKES[type]).toMatch(/^#[0-9a-f]{6}$/);
      expect(PANEL_SYMBOLS[type]).toBeTruthy();
    }
  });

  it('除开那三对刻意同色的，任意两类格子的填充色都拉得开（ΔE ≥ 15）', () => {
    const closest: { a: PanelType; b: PanelType; d: number }[] = [];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        // 真人 2026-11-13 23:5x：带移动的版本采用非移动版本的颜色，这三对同色是**要求**不是失误。
        if (SAME_COLOR_PAIRS.has([a, b].sort().join('|'))) continue;
        const d = colorDeltaE(PANEL_COLORS[a], PANEL_COLORS[b]);
        closest.push({ a, b, d });
        expect(d, `${a} ↔ ${b} 只差 ${d.toFixed(1)} ΔE，格子分不出来`).toBeGreaterThanOrEqual(MIN_DELTA_E);
      }
    }
    closest.sort((x, y) => x.d - y.d);
    // 最接近的一对至少还在阈值上，别哪天改一个色就悄悄跌破。
    expect(closest[0].d).toBeGreaterThanOrEqual(MIN_DELTA_E);
  });

  it('三对「带移动 vs 非移动」用的是同一个颜色，区分全靠右侧那两道箭头（复验加要求②）', () => {
    for (const [plain, variant] of NAMED_PAIRS) {
      expect(PANEL_COLORS[variant], `${variant} 该采用 ${plain} 现在的颜色`).toBe(PANEL_COLORS[plain]);
      // 衬环是从填充现推的，同色必然同衬环；这里点一次，免得哪天有人给带移动的那一支另配一圈。
      expect(PANEL_STROKES[variant]).toBe(PANEL_STROKES[plain]);
      const a = panelVisual(plain), b = panelVisual(variant);
      expect(a.arrow, `${plain} 不该挂箭头`).toBe(false);
      expect(b.arrow, `${variant} 没挂箭头，同色之后就分不出来了`).toBe(true);
      expect(b.symbol).toBe(a.symbol);
    }
  });

  it('「再移动」是青色一族，与抽卡的绿、损失的蓝、滑行的淡蓝都拉得开（复验加要求①）', () => {
    const [, a, b] = colorToLab(PANEL_COLORS.move);
    // Lab 里的「介于蓝与绿之间」就是 a* 与 b* 都为负（既偏绿又偏蓝）；只在原来的黄绿上调亮度不算改过。
    expect(a, '再移动不偏绿，不像青色').toBeLessThan(0);
    expect(b, '再移动不偏蓝，不像青色').toBeLessThan(0);
    for (const neighbour of ['draw', 'drop', 'slide'] as PanelType[]) {
      const d = colorDeltaE(PANEL_COLORS.move, PANEL_COLORS[neighbour]);
      expect(d, `再移动与 ${neighbour} 只差 ${d.toFixed(1)} ΔE`).toBeGreaterThanOrEqual(MIN_DELTA_E_NAMED);
    }
    expect(colorToLab(PANEL_COLORS.move)[0]).toBeGreaterThanOrEqual(MIN_FILL_LIGHTNESS);
  });

  it('填充都够亮，格子上那颗深绿图标与 FB-051 的黑 ×2 才读得清', () => {
    for (const type of all) {
      const [lightness] = colorToLab(PANEL_COLORS[type]);
      expect(lightness, `${type} 的填充太暗`).toBeGreaterThanOrEqual(MIN_FILL_LIGHTNESS);
    }
  });

  it('衬环是同色相里暗一档的那一支，且在纸面底色上比得出来', () => {
    for (const type of all) {
      const [fillL] = colorToLab(PANEL_COLORS[type]);
      const [strokeL] = colorToLab(PANEL_STROKES[type]);
      expect(fillL - strokeL, `${type} 的衬环不够暗`).toBeGreaterThanOrEqual(MIN_STROKE_DARKNESS);
      expect(colorDeltaE(PANEL_STROKES[type], PAPER), `${type} 的衬环压在纸面上看不出来`).toBeGreaterThanOrEqual(25);
    }
    // 衬环是从填充现推的，不是第二张手填的表——改填充就不会忘改衬环。
    for (const type of all) expect(PANEL_STROKES[type]).toBe(panelStroke(PANEL_COLORS[type]));
    expect(PANEL_STROKE_DARKEN).toBeGreaterThan(MIN_STROKE_DARKNESS);
  });

  it('Lab ↔ sRGB 往返稳定，席位色也能现推衬环', () => {
    for (const type of all) {
      const lab = colorToLab(PANEL_COLORS[type]);
      const [l2, a2, b2] = colorToLab(labToColor(lab));
      expect(Math.abs(l2 - lab[0])).toBeLessThan(1.2);
      expect(Math.abs(a2 - lab[1])).toBeLessThan(1.6);
      expect(Math.abs(b2 - lab[2])).toBeLessThan(1.6);
    }
    // 家园格在对局里填的是席位色（FB-006 起的口径），衬环照同一条函数现推。
    for (const color of SEAT_COLORS) {
      const seat = colorToLab(color)[0], ring = colorToLab(panelStroke(color))[0];
      expect(seat - ring, `${color} 推不出够暗的衬环`).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('FB-072 带移动的格子', () => {
  it('只有真人点名那三对挂箭头，再移动 / 滑行 / 冰面不挂', () => {
    expect(Object.keys(PANEL_MOVE_ARROW).sort()).toEqual(['moveBonus', 'moveDrop', 'warpMove']);
    for (const type of ['move', 'slide', 'ice', 'warpNode', 'goo'] as PanelType[]) expect(PANEL_MOVE_ARROW[type]).toBeFalsy();
  });

  it('挂了箭头的三类与对应的非移动版本，图标读法不再相同', () => {
    for (const [plain, variant] of NAMED_PAIRS) {
      const a = panelVisual(plain), b = panelVisual(variant);
      expect(b.arrow).toBe(true);
      expect(a.arrow).toBe(false);
      // 主图标保留同一种（血缘还在），区分靠箭头 ＋ 颜色两样。
      expect(b.symbol).toBe(a.symbol);
      expect(`${b.symbol}${b.arrow ? PANEL_ARROW_TEXT : ''}`).not.toBe(`${a.symbol}${a.arrow ? PANEL_ARROW_TEXT : ''}`);
    }
  });

  it('不挂箭头的 15 类彼此主图标互不相同（滑行与冰面以前共用一个填充色，现在也各是一个色）', () => {
    const plain = all.filter(type => !PANEL_MOVE_ARROW[type]);
    expect(new Set(plain.map(type => PANEL_SYMBOLS[type])).size).toBe(plain.length);
    expect(colorDeltaE(PANEL_COLORS.slide, PANEL_COLORS.ice)).toBeGreaterThanOrEqual(MIN_DELTA_E);
    expect(PANEL_SYMBOLS.slide).not.toBe(PANEL_SYMBOLS.ice);
  });
});

describe('FB-072 图例补全 18 类', () => {
  it('图例顺序覆盖 18 类，一类一次，一类都不漏', () => {
    expect([...PANEL_TYPE_ORDER].sort()).toEqual([...all].sort());
    expect(new Set(PANEL_TYPE_ORDER).size).toBe(all.length);
  });

  it('图例每一行都有中文名（走 common.panel.*，不再另写一份）', () => {
    for (const type of PANEL_TYPE_ORDER) {
      expect(PANEL_LABELS[type], `${type} 没有中文名，图例那行会空`).toBeTruthy();
      expect(PANEL_LABELS[type]).not.toContain(type);
    }
  });

  it('图例那 18 行的色块与棋盘完全同源（面板名就叫 PANEL_COLORS）', () => {
    for (const type of PANEL_TYPE_ORDER) {
      const visual = panelVisual(type);
      expect(visual.fill).toBe(PANEL_COLORS[type]);
      expect(visual.stroke).toBe(PANEL_STROKES[type]);
      expect(visual.symbol).toBe(PANEL_SYMBOLS[type]);
    }
  });
});
