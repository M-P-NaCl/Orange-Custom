import type { Page } from './fixtures';

/**
 * FB-103（真人 2026-11-24：「设计上作品图片是以正方形为前提的，但是实际游戏内显示作品图片的比例
 * 并不统一，会根据不同场合发生变化。应当一并规定为 1:1 的显示区域」）——这一份放两处浏览器用例
 * 共用的夹具与量法，免得上面那份 app-* 与 presentation-* 的用例各写一遍。
 *
 * 判据一条：作品图片的**显示区域**必须 1:1。原图那一侧本来就是正方形（工坊那条上传路径
 * `src/workshop/Workshop.tsx` 的 `imageFile()` 会把卡片／角色的图补方，界面上那句提示就是
 * 「压缩为正方形 WebP」），所以区域也是正方形时既不裁也不压扁，一图一形。
 *
 * 两张夹具都是本机 Chromium 现场编出来的 WebP（64×64 与 160×64），不是随手填的字节：
 * 服务端 `src/shared/content.ts` 的 `validImage()` 只认 `data:image/webp;base64,` 这一种形状，
 * 而且要看真实图像尺寸（测「上传长条图 → 入库变正方形」那一步要用得到）。
 */
export const SQUARE_WEBP = 'data:image/webp;base64,UklGRnACAABXRUJQVlA4WAoAAAAgAAAAPwAAPwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggggAAAHAFAJ0BKkAAQAA+bTaYSSQioqEiCACADYllBnBmgCp0beIBWfgByx0dv//3A///ez//ngAA+xYAW7/8xmwOxex1f+O2f+OFIr516M5yCiLwG64Ma8wIQT6d7jyQVNgxN8sOwzIdSwzjtIPve8GdnmmqWkFxG+psGJvlhn5bSZuogAA=';
/** 160×64 的长条图：喂给工坊那颗「导入图片」，看入库那一份会不会被补成正方形。 */
export const WIDE_WEBP = 'data:image/webp;base64,UklGRo4CAABXRUJQVlA4WAoAAAAgAAAAnwAAPwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggoAAAAFAGAJ0BKqAAQAA+bTaZSaQioqEgyACADYlpBoTk/x2phuTuAT30bUOoKTvre5alg+yV8k78/35vyQJAAP7lQ5/UT2Ed+C9f6Fesvvqts+YvZRuQbBs0sOlVAyJ1ZSfc1+k5aJrXGmUZCNFgsoHrOPBpTJKE9aoOJfCM/QoZOvQStDCaQIWbdEkbjpuf+R8quxqGcTK5lckxvQLfzxQAAAA=';

/** 一处作品图片显示区域的实测结果。 */
export type ArtArea = {
  /** 那一块自己的类名（棋盘上那枚棋子写成 image.pawn-portrait）。 */
  area: string;
  /** 往上三层带类名的祖先，够用来说清「这是哪一屏的哪一块」。 */
  inside: string;
  width: number;
  height: number;
  /** 这块区域里现在有没有真的在显示一张图（没有图＝占位图形，也算显示位置）。 */
  hasImage: boolean;
  /** 那张图自己的 object-fit 与原始尺寸，用来看有没有第二处偷偷改成别的 fill 法。 */
  fit: string;
  natural: string;
};

/**
 * 量这一屏里每一处作品图片的显示区域：卡面（`.card-art`，从工坊列表到对局手牌到演出弹窗都走它）、
 * 工坊列表那一行的图框（`.work-card-art`）、演出里那两枚圆头像（`.cue-portrait`）、
 * 棋盘上那枚棋子头（`image.pawn-portrait`）。看不见的那一块（收起的 details 里、hidden 的那份）不计。
 */
export async function artAreas(page: Page): Promise<ArtArea[]> {
  return page.evaluate(() => {
    const out: { area: string; inside: string; width: number; height: number; hasImage: boolean; fit: string; natural: string }[] = [];
    const chainOf = (element: Element) => {
      const parts: string[] = [];
      for (let node = element.parentElement; node && parts.length < 3; node = node.parentElement) {
        const name = typeof node.className === 'string' ? node.className.split(' ')[0] : '';
        if (name) parts.unshift(name);
      }
      return parts.join('>');
    };
    /**
     * 要的是**排版出来的那块**尺寸，不是屏幕上看着的那块：演出里那些弹窗带 `card-reveal` 这类入场动画，
     * 用例把时钟冻在中间，`getBoundingClientRect()` 读回来的是动画中途缩放过的框（实测同一块 144x140 会读成
     * 113x111），所以 HTML 元素一律读 computed 的 width/height（那是布局值，不含 transform）；
     * 棋盘上那枚棋子是 SVG 元素、没有 computed 宽高，才退回 boundingRect（棋盘按比例整体缩放，比值不受影响）。
     */
    const sizeOf = (element: Element) => {
      const style = getComputedStyle(element);
      if (element instanceof HTMLElement) {
        const width = parseFloat(style.width); const height = parseFloat(style.height);
        if (width > 0 && height > 0) return { width, height };
      }
      const box = element.getBoundingClientRect();
      return { width: box.width, height: box.height };
    };
    for (const element of document.querySelectorAll('.card-art, .work-card-art, .cue-portrait, image.pawn-portrait')) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const { width, height } = sizeOf(element);
      if (!width || !height) continue;
      const image = element.matches('image.pawn-portrait') ? element : element.querySelector('img');
      out.push({
        area: element.matches('image.pawn-portrait') ? `image.${element.getAttribute('class') ?? ''}` : String(element.className).split(' ')[0],
        inside: chainOf(element),
        width: Number(width.toFixed(1)),
        height: Number(height.toFixed(1)),
        hasImage: element.matches('image.pawn-portrait') ? true : !!element.querySelector('img'),
        fit: image && image.tagName === 'IMG' ? getComputedStyle(image).objectFit : '',
        natural: image && image.tagName === 'IMG' && (image as HTMLImageElement).naturalWidth
          ? `${(image as HTMLImageElement).naturalWidth}x${(image as HTMLImageElement).naturalHeight}` : '',
      });
    }
    return out;
  });
}

/** 拼一条失败信息：把这一屏量到的每一块都列出来，红的时候不必再跑一遍才知道是谁歪了。 */
const describe = (areas: ArtArea[]) => areas.map(item => `${item.area}${item.inside ? ` in ${item.inside}` : ''} ${item.width}x${item.height} 比例 ${(item.width / item.height).toFixed(3)}${item.hasImage ? ` 原图 ${item.natural || '?'} fit ${item.fit || '-'}` : ' 占位图形'}`).join(' ｜ ');

/**
 * 一处显示位置合不合格，返回**话**（不合格才有条目，合格返回空数组）。
 * 两条判据：① 显示区域要 1:1，宽高差在 0.6px 以内；② 真在显示图片的那一块，图的铺法要走同一份口径
 * （`contain`，圆头像那种自己裁成圆的除外）——同一张图在一处裁一刀、在另一处留白边，正是这条反馈的另一半。
 * 调用方把各屏的条目攒到一起再断一次，一次就能看完「哪些场合各不相同」那张清单，不用一趟一趟撞。
 */
export function artAreaProblems(areas: ArtArea[], where: string, atLeast = 1): string[] {
  if (areas.length < atLeast) return [`${where}｜这一屏至少要有 ${atLeast} 处作品图片显示位置，一处都没量到＝渲染没走到：${describe(areas)}`];
  const problems: string[] = [];
  for (const item of areas) {
    const spot = `${where}｜${item.area}${item.inside ? `（在 ${item.inside} 里）` : ''}`;
    if (Math.abs(item.width - item.height) >= 0.6) problems.push(`${spot} ${item.width}x${item.height}＝比例 ${(item.width / item.height).toFixed(3)}，不是 1:1`);
    if (item.hasImage && item.area === 'card-art' && item.fit !== 'contain') problems.push(`${spot} 那张图的铺法是 ${item.fit || '没写'}，与「1:1 区域 + 正方形原图＝不裁不压扁」不一致`);
  }
  return problems;
}

/* ==========================================================================
   FB-104 / FB-109（真人 2026-11-25 01:09 与 01:21）两条都是颜色反馈，判据得能量：
   「不同标签显示不同颜色」「不同种类卡片拉开差距」用色相角距离量，
   「不要出现可视性太差的颜色」「背景处的颜色要明显更浅」用 WCAG 对比度与明度差量。
   这四条小工具放这一份里，免得 app-library / app-workshop / app-sandbox 各写一遍。
   ========================================================================== */

/** 'rgb(233, 240, 220)' / 'rgba(1,2,3,.5)' / '#344439' → [r,g,b]。 */
export function parseRgb(color: string): [number, number, number] {
  const rgb = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = color.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!hex) throw new Error(`读不懂这个颜色：${color}`);
  const digits = hex[1].length === 3 ? [...hex[1]].map(char => char + char) : hex[1].match(/../g) ?? [];
  return [parseInt(digits[0], 16), parseInt(digits[1], 16), parseInt(digits[2], 16)];
}

/** sRGB → 色相（0–360，灰＝NaN）、饱和度与明度（0–100）。 */
export function rgbToHsl([r, g, b]: [number, number, number]): { hue: number; saturation: number; lightness: number } {
  const scale = r / 255, green = g / 255, blue = b / 255;
  const max = Math.max(scale, green, blue), min = Math.min(scale, green, blue), delta = max - min;
  const lightness = (max + min) / 2;
  if (!delta) return { hue: Number.NaN, saturation: 0, lightness: lightness * 100 };
  const saturation = delta / (lightness > 0.5 ? 2 - max - min : max + min);
  const segment = max === scale ? ((green - blue) / delta + (green < blue ? 6 : 0))
    : max === green ? (blue - scale) / delta + 2 : (scale - green) / delta + 4;
  return { hue: segment * 60, saturation: saturation * 100, lightness: lightness * 100 };
}

/** WCAG 2.1 相对亮度（对比度分母那一项）。 */
export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => { const s = value / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** 前景对背景的对比度（1–21）。正文至少要 4.5 才算「看得清」。 */
export function contrastRatio(foreground: string, background: string): number {
  const one = relativeLuminance(parseRgb(foreground)), two = relativeLuminance(parseRgb(background));
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** 两个色相在色环上的最短夹角（0–180）。灰（读不出色相）返回 NaN。 */
export function hueGap(left: number, right: number): number {
  if (Number.isNaN(left) || Number.isNaN(right)) return Number.NaN;
  const raw = Math.abs(left - right);
  return Math.min(raw, 360 - raw);
}

/** 落在哪一段颜色里（真人 01:21 点名了绿／蓝／紫／粉／黄／红／橙七档，红那一档跨 0）。 */
export function hueInBand(hue: number, from: number, to: number): boolean {
  if (Number.isNaN(hue)) return false;
  return from <= to ? hue >= from && hue <= to : hue >= from || hue <= to;
}
