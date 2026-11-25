import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TAG_HUE_RANGE, tagChipStyle, tagHue } from '../src/shared/tagPalette';

// FB-104（真人 2026-11-25 01:09：「让不同的标签显示不同颜色……不必追求一一对应，大部分时候很难重复就好。
// 另外，注意控制颜色范围，不要出现可视性太差的颜色」）。
// 色相这条链在这里钉两件事：① 算法稳定、散得开；② 「可视性太差」由 CSS 那一处配方钉死（浅底＋深字），
// 所以这里连着读一眼 styles.css，免得以后有人在样式里把明度调平、算法这边看不见。

const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('tag chips take a stable colour from the tag text (FB-104)', () => {
  it('is deterministic and stays inside the hue wheel', () => {
    for (const tag of ['战斗', '范围', '增益', '近战-远程', 'Trap', '']) {
      const hue = tagHue(tag);
      expect(Number.isInteger(hue)).toBe(true);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(TAG_HUE_RANGE);
      // 同一串文字每次算出来都同一个数：刷新、换页、别人那端看到的都是同一颗色。
      expect(tagHue(tag)).toBe(hue);
    }
  });

  it('treats blanks and letter case as the same tag so a chip does not change colour on its own', () => {
    expect(tagHue('  Trap ')).toBe(tagHue('trap'));
    expect(tagHue('TRAP')).toBe(tagHue('trap'));
    expect(tagHue(undefined)).toBe(tagHue(''));
    expect(tagHue(null)).toBe(tagHue(''));
  });

  it('spreads unrelated tags across the wheel instead of reusing a handful of presets', () => {
    const samples = Array.from({ length: 240 }, (_, index) => `标签${index}`);
    const hues = samples.map(tagHue);
    // 240 串标签至少散到 150 个不同色相（完全随机分布的期望在 180 上下；只有几档预设色的话这里会掉到个位数）。
    expect(new Set(hues).size).toBeGreaterThanOrEqual(150);
    // 相邻两项撞色的次数应该接近随机水平（1/360），不能是「同一种前缀就同一种颜色」。
    const neighbours = hues.filter((hue, index) => index > 0 && hue === hues[index - 1]).length;
    expect(neighbours).toBeLessThan(samples.length / 40);
    // 中文与 ASCII 混着用也不会整段落到同一档。
    expect(new Set(['战斗', '陷阱', '礼物', '旗帜', 'boost', 'trap', 'gift'].map(tagHue)).size).toBeGreaterThanOrEqual(6);
  });

  it('hands the hue to CSS as a custom property, not as a colour', () => {
    const style = tagChipStyle('战斗') as Record<string, string>;
    expect(style['--tag-h']).toBe(String(tagHue('战斗')));
    expect(Object.keys(style)).toEqual(['--tag-h']);
  });

  it('keeps readability in one stylesheet author: pale fill, dark ink, any hue', () => {
    const rule = styles.match(/\.tag-chips em\{([^}]*)\}/)?.[1] ?? '';
    const fill = rule.match(/background:hsl\(var\(--tag-h,\d+\)\s+(\d+)%\s+(\d+)%\)/);
    const ink = rule.match(/color:hsl\(var\(--tag-h,\d+\)\s+(\d+)%\s+(\d+)%\)/);
    expect(fill, '胶囊底色按 --tag-h 上色').not.toBeNull();
    expect(ink, '胶囊文字色按同一格色相上色').not.toBeNull();
    // 「不要出现可视性太差的颜色」：底色明度 ≥85、文字明度 ≤35，任何色相都差 50 个明度点以上；
    // 饱和度封顶 60%，免得某一档色相本身刺眼。
    expect(Number(fill![2])).toBeGreaterThanOrEqual(85);
    expect(Number(fill![2])).toBeLessThanOrEqual(97);
    expect(Number(ink![2])).toBeLessThanOrEqual(35);
    expect(Number(fill![1])).toBeLessThanOrEqual(60);
    expect(Number(ink![1])).toBeLessThanOrEqual(60);
  });
});
