import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Shovel } from 'lucide-react';
import { CARD_TYPE_ICONS, cardDecorType } from '../src/shared/cardTypeDecor';
import { CARD_TYPE_HUES, HYPER_HUE, STARTER_HUE, workHue } from '../src/shared/cardTypePalette';
import type { CardType } from '../src/shared/types';

// DEV-215（真人 2026-12-17）：在色相之外给七类卡片加按**基础类型**起作用的显示元素——
// 信息行行首的类型字章（CardTypeIcon）＋卡面右下角的默认图标水印（HandCard）。这里钉三层：
// ① 图标表七档齐全、陷阱改铲子；② 字章与水印键取基础类型（Hyper/起步只覆盖颜色、不覆盖形状）；
// ③ 样式落点——水印 88px／浓淡 .10／倾斜 -14°／衬文字下（z-index:-1 且卡面 isolation:isolate），
//    字章与水印颜色都读 --card-h，暗色主题各提一档明度。

const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const dark = readFileSync(new URL('../src/theme-dark.css', import.meta.url), 'utf8');

const TYPES = Object.keys(CARD_TYPE_ICONS) as CardType[];

describe('card type decor (DEV-215)', () => {
  it('has an icon for every card type and swaps the trap icon to the shovel', () => {
    for (const type of TYPES) expect(CARD_TYPE_ICONS[type], `${type} 应有一枚图标`).toBeTruthy();
    // 真人当轮拍板「改成铲子」：陷阱由 Footprints 改 Shovel；其余六档照旧（与色相表同一组七档）。
    expect(CARD_TYPE_ICONS.trap).toBe(Shovel);
    expect([...TYPES].sort()).toEqual([...Object.keys(CARD_TYPE_HUES)].sort());
  });

  it('keys the icon off the base card type whatever hyper or starter, and overrides only the colour', () => {
    for (const type of TYPES) {
      // 图标认基础类型：Hyper/起步卡仍按自己的 cardType 取图标。
      expect(CARD_TYPE_ICONS[cardDecorType({ kind: 'card', cardType: type })!], `${type} 的图标`).toBe(CARD_TYPE_ICONS[type]);
      // 颜色才走覆盖：Hyper 橙、起步青；都不是时按类型色相。
      expect(workHue({ kind: 'card', cardType: type, hyper: true })).toBe(HYPER_HUE);
      expect(workHue({ kind: 'card', cardType: type, starter: true })).toBe(STARTER_HUE);
      expect(workHue({ kind: 'card', cardType: type })).toBe(CARD_TYPE_HUES[type]);
    }
    // 非卡片作品没有卡片图标（字章与水印的落点据此 gating）。
    expect(cardDecorType({ kind: 'map' })).toBeNull();
    expect(cardDecorType({ kind: 'character' })).toBeNull();
    expect(cardDecorType(undefined)).toBeNull();
  });

  it('puts the watermark and the chip in the stylesheet, both reading the hue', () => {
    const wm = styles.match(/\.hand-card-wm\{[^}]*\}/);
    expect(wm, 'styles.css 应有 .hand-card-wm').not.toBeNull();
    expect(wm![0], '水印应是 88px').toMatch(/width:88px;height:88px/);
    expect(wm![0], '水印应很淡（.10）').toMatch(/opacity:\.1/);
    expect(wm![0], '水印应倾斜 -14°').toMatch(/rotate\(-14deg\)/);
    expect(wm![0], '水印颜色应读 --card-h').toMatch(/color:hsl\(var\(--card-h/);
    expect(wm![0], '水印应衬在文字之下').toMatch(/z-index:-1/);
    const chip = styles.match(/\.card-type-icon\{[^}]*\}/);
    expect(chip, 'styles.css 应有 .card-type-icon').not.toBeNull();
    expect(chip![0], '字章颜色应读 --card-h').toMatch(/color:hsl\(var\(--card-h/);
    // z-index:-1 的水印要靠卡面形成层叠上下文才压得住（可用档 opacity 回到 1 时也不沉底）。
    expect(styles, '.hand-card 应 isolation:isolate').toMatch(/\.hand-card\{[^}]*isolation:isolate/);
    // `.small-label-type` 把字章与类型文字拢成一个 flex 子项，space-between 排版照旧。
    expect(styles).toMatch(/\.small-label-type\{display:inline-flex/);
  });

  it('keeps the chip and the watermark readable in the dark theme', () => {
    expect(dark, '暗色字章应提一档明度').toMatch(/html\[data-theme="dark"\] \.card-type-icon\{color:hsl\(var\(--card-h/);
    expect(dark, '暗色水印应提一档明度').toMatch(/html\[data-theme="dark"\] \.hand-card-wm\{color:hsl\(var\(--card-h/);
  });
});