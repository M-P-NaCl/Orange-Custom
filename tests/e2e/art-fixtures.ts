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
