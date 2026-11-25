import type { CSSProperties } from 'react';

/**
 * FB-104（真人 2026-11-25 01:09：「让不同的标签显示不同颜色……方式不限，例如通过什么算法把标签的字符串
 * 得到什么颜色一类的，不必追求一一对应，大部分时候很难重复就好。另外，注意控制颜色范围，不要出现可视性太差的颜色」）：
 * 标签胶囊的颜色只由**标签文字**决定，这台浏览器、这个房间、对局里看到的都是同一颗色。
 *
 * 口径：
 * - 这里只出**色相**（0–359 的整数），饱和度与明度一律写在 CSS 里（`src/styles.css` 的 `.tag-chips em`
 *   与 `src/theme-dark.css` 的深色档各一套配方），这样"控制颜色范围"这件事只有一个作者，
 *   换主题也不会把配色拆开重配一遍。
 * - 算法是 FNV-1a 32 位哈希取模 360：不加表、不查数据库，两个不相关的标签撞上同一色相的机会是 1/360，
 *   与真人说的"不必追求一一对应"一致；同一串文字永远算出同一个数，所以改名才换色、刷新不换色。
 * - 大小写与首尾空白不算新标签（`#战斗` 与 `#战斗 ` 在界面上是同一条），所以先 trim + 小写再哈希。
 *   作品上的标签入库前已经 trim（`shared/content.ts` 的标签校验），这里只是让悬停与列表两处口径一致。
 * - 色相落在 0–359 全环上，不再往 CSS 里那几档预设色靠，免得"看起来只有五个颜色"。
 *   可读性由 CSS 的饱和度／明度上下限保证：浅底配深字、深底配浅字，两套主题都写在样式里。
 */
export const TAG_HUE_RANGE = 360;

/** 一串标签文字 → 色相（0–359）。空串也给得出一个数，不至于没有底色。 */
export function tagHue(tag: string | undefined | null): number {
  const text = (tag ?? '').trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % TAG_HUE_RANGE;
}

/** 挂在标签胶囊上的那一格自定义属性，CSS 用 `hsl(var(--tag-h) …)` 读它。 */
export function tagChipStyle(tag: string | undefined | null): CSSProperties {
  return { '--tag-h': String(tagHue(tag)) } as CSSProperties;
}
