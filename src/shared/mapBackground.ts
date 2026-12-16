import type { FieldBackground, MapBackground } from './types';

/**
 * DEV-173（真人 2026-12-09）：地图「背景图片」的**纯几何**。作品文件只存一条配置（链接＋缩放＋平铺＋位置），
 * 图片本身由对局与编辑器各自在运行时按 `url` 加载（`components/MapBackground.tsx` 那只缓存 hook）。
 *
 * 摆放只算一次、两处共用：`Board.tsx`（对局棋盘）与 `MapCanvas.tsx`（地图编辑器画布）都拿
 * `mapBoardLayout(map)` 那块棋盘矩形进来，走这一份算出同一组数字——所以「对局内的显示与编辑期间相同」
 * 不靠两套界面各自对齐，而是同一函数、同一矩形、同一组件。
 *
 * 口径（与 `types.ts` 的 `MapBackground` 注释同一份）：
 * - `scale` 是相对图片**原始尺寸**的等比缩放（`BACKGROUND_SCALE_MIN`–`BACKGROUND_SCALE_MAX`）；
 * - `tile`＝平铺满棋盘矩形，`offsetX/Y` 是平铺格的相位偏移（整格周期内任意相移，可为负）；
 * - 不平铺＝只摆一张，`offsetX/Y` 是图片左上角相对棋盘矩形左上角的偏移（可为负、可摆到棋盘外）。
 * 图片原始尺寸还没加载出来（或加载失败）时 `backgroundGeometry` 返回 `undefined`，两处都不画。
 */

/** 缩放的合法区间：1% – 1000%（与编辑器里那根百分比输入同一把尺）。 */
export const BACKGROUND_SCALE_MIN = 0.01;
export const BACKGROUND_SCALE_MAX = 10;
/** 棋盘矩形（`mapBoardLayout` 的返回里与摆放有关的那部分）。 */
export interface MapBoardRect { left: number; top: number; right: number; bottom: number }
/** 平铺那一支：pattern 的格宽高与格原点（棋盘矩形坐标）。 */
export interface TileGeometry { kind: 'tile'; width: number; height: number; x: number; y: number }
/** 单张那一支：图片落在棋盘矩形坐标里的位置与尺寸。 */
export interface SingleGeometry { kind: 'single'; x: number; y: number; width: number; height: number }
export type BackgroundGeometry = TileGeometry | SingleGeometry;

/**
 * 链接的收口：只收 `http(s)://…` 或以 `/` 开头的绝对路径（「网络连接」口径；同源的相对资源也走后者）。
 * data: URL 不收——作品图那一套 data URL 是另一条通道（`ContentBase.image`）。
 */
export function isValidBackgroundUrl(value: string) {
  return /^https?:\/\/\S+$/i.test(value) || /^\/\S*$/.test(value);
}

/** DEV-174：颜色蒙版强度的缺省值（勾选蒙版却没给强度时按这一档）。 */
export const BACKGROUND_TINT_DEFAULT_OPACITY = 0.5;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** 有限数才收，否则落缺省——草稿（用户输到一半）与拖拽（算到一半）都过这一道。 */
const finite = (value: number | undefined, fallback: number) => (Number.isFinite(value) ? (value as number) : fallback);

/** 缺省补全＋夹取：保存路径（zod 已收过一遍）与编辑器草稿（用户输入到一半、画布拖拽算到一半）都过这一道。 */
export function normalizeBackground(input: MapBackground): MapBackground {
  const scale = Number.isFinite(input.scale) ? Math.min(BACKGROUND_SCALE_MAX, Math.max(BACKGROUND_SCALE_MIN, input.scale)) : 1;
  return {
    url: input.url,
    scale,
    tile: !!input.tile,
    offsetX: Number.isFinite(input.offsetX) ? input.offsetX : 0,
    offsetY: Number.isFinite(input.offsetY) ? input.offsetY : 0,
    opacity: clamp01(finite(input.opacity, 1)),
    tint: input.tint
      ? { color: input.tint.color, opacity: clamp01(finite(input.tint.opacity, BACKGROUND_TINT_DEFAULT_OPACITY)) }
      : undefined,
  };
}

/** 平铺格的尺寸＝图片原始尺寸 × 缩放（等比）。 */
export function backgroundTileSize(natural: { width: number; height: number }, scale: number) {
  return { width: natural.width * scale, height: natural.height * scale };
}

/**
 * 把一条背景配置换成可直接画的几何。`natural` 是图片原始尺寸（还没加载出来就传 undefined）；
 * `layout` 是棋盘矩形（`mapBoardLayout(map)`）。两支的偏移都相对棋盘矩形左上角。
 */
export function backgroundGeometry(
  background: MapBackground,
  natural: { width: number; height: number } | undefined,
  layout: MapBoardRect,
): BackgroundGeometry | undefined {
  if (!natural || !(natural.width > 0) || !(natural.height > 0)) return undefined;
  const config = normalizeBackground(background);
  const size = backgroundTileSize(natural, config.scale);
  const x = layout.left + config.offsetX;
  const y = layout.top + config.offsetY;
  return config.tile ? { kind: 'tile', ...size, x, y } : { kind: 'single', x, y, ...size };
}
/**
 * FB-143：场地背景的几何。`rect` 是棋盘实际显示区域（`Board.tsx` 的 `viewRect`），不是棋盘矩形——
 * 场地背景铺满整个游戏显示区域、不随地图拖动。等比放大到长边贴合（cover），居中裁切：
 * scale = max(rect.width / natural.width, rect.height / natural.height)。
 */
export interface FieldBackgroundRect { x: number; y: number; width: number; height: number }
export function fieldBackgroundGeometry(
  background: FieldBackground,
  natural: { width: number; height: number } | undefined,
  rect: FieldBackgroundRect,
): FieldBackgroundRect | undefined {
  if (!natural || !(natural.width > 0) || !(natural.height > 0) || !(rect.width > 0) || !(rect.height > 0)) return undefined;
  const scale = Math.max(rect.width / natural.width, rect.height / natural.height);
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  const width = round(natural.width * scale);
  const height = round(natural.height * scale);
  return { x: round(rect.x + (rect.width - width) / 2), y: round(rect.y + (rect.height - height) / 2), width, height };
}
