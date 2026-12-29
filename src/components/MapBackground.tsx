import { useEffect, useId, useState } from 'react';
import type { FieldBackground, MapBackground } from '../shared/types';
import { backgroundGeometry, fieldBackgroundGeometry, normalizeBackground, type FieldBackgroundRect, type MapBoardRect } from '../shared/mapBackground';

/**
 * DEV-173（真人 2026-12-09）：地图「背景图片」的**加载与渲染**一处收口。
 *
 * 作品文件只存链接与摆放参数（`shared/types.ts` 的 `MapBackground`），图片本身运行时按 `url` 加载：
 * - `useBackgroundImage(url)` 带一份**模块级缓存**——同一张图在地图编辑器、对局棋盘、等待室选图、
 *   工坊地图预览与首页展示同时挂着也只拉一次；加载完成／失败的结果对所有订阅者广播。
 *   失败不自动重试（换一条链接即重拉）；`ready` 之前与失败时两处都静默不画。
 * - `<MapBackgroundLayer>` 把 `shared/mapBackground.ts` 算好的几何画进当前 SVG：
 *   平铺＝`<pattern>`＋覆盖棋盘矩形的 `<rect>`；单张＝一个 `<image>`。
 *   整层不吃指针、不进读屏——纯背景。对局棋盘（`Board.tsx`）与编辑器画布（`MapCanvas.tsx`）
 *   渲染的是这一份，所以「对局内的显示与编辑期间相同」。
 *
 * DEV-174（真人 2026-12-09 第二轮）的简单调整也在这一层画、同一份生效：
 * - `opacity`：整层（图片＋蒙版）包在一圈 `<g opacity>` 里——「整体透明度」对两支同义；
 * - `tint`：普通覆盖——单张蒙版矩形与图片同框，平铺蒙版矩形盖满棋盘矩形；强度 0–1，缺省 0.5。
 * （同一波加过的 `brightness` 亮度在 DEV-175 移除：真人复验「没有反应……必要性不大」。）
 */

export type BackgroundImageStatus = 'none' | 'loading' | 'ready' | 'error';
interface CacheEntry { status: BackgroundImageStatus; width: number; height: number }
const cache = new Map<string, CacheEntry>();
const listeners = new Map<string, Set<(entry: CacheEntry) => void>>();

function resolve(url: string, entry: CacheEntry) {
  cache.set(url, entry);
  listeners.get(url)?.forEach(notify => notify(entry));
}

/** 按链接取图片的加载状态与原始尺寸；`url` 为空即「没有背景」。 */
export function useBackgroundImage(url?: string): CacheEntry | undefined {
  const [entry, setEntry] = useState<CacheEntry | undefined>(() => (url ? cache.get(url) : undefined));
  useEffect(() => {
    if (!url) { setEntry(undefined); return undefined; }
    const existing = cache.get(url);
    setEntry(existing);
    let set = listeners.get(url);
    if (!set) { set = new Set(); listeners.set(url, set); }
    const notify = (next: CacheEntry) => setEntry(next);
    set.add(notify);
    if (!existing) {
      cache.set(url, { status: 'loading', width: 0, height: 0 });
      const image = new Image();
      image.onload = () => resolve(url, { status: 'ready', width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => resolve(url, { status: 'error', width: 0, height: 0 });
      image.src = url;
    }
    return () => { set.delete(notify); };
  }, [url]);
  return entry;
}

interface Props {
  /** 地图那条背景配置；缺省＝没有背景（整层不画）。 */
  background?: MapBackground;
  /** 棋盘矩形（`mapBoardLayout(map)` 的结果）——对局与编辑器传的是同一份。 */
  layout: MapBoardRect;
}

/** 背景图层：加载完成后按几何画进当前 SVG；加载中／失败／没有配置都不画任何东西。 */
export function MapBackgroundLayer({ background, layout }: Props) {
  const entry = useBackgroundImage(background?.url);
  const prefix = useId();
  if (!background || !entry || entry.status !== 'ready') return null;
  const config = normalizeBackground(background);
  const geometry = backgroundGeometry(config, { width: entry.width, height: entry.height }, layout);
  if (!geometry) return null;
  // DEV-174：整层（图片＋蒙版）的不透明度；两支同一档。
  const opacity = config.opacity ?? 1;
  const tint = config.tint;
  if (geometry.kind === 'tile') {
    const boardWidth = layout.right - layout.left, boardHeight = layout.bottom - layout.top;
    return <>
      <defs>
        <pattern id={`${prefix}-background`} patternUnits="userSpaceOnUse" x={geometry.x} y={geometry.y} width={geometry.width} height={geometry.height}>
          <image href={background.url} width={geometry.width} height={geometry.height} />
        </pattern>
      </defs>
      <g className="map-background-layer" opacity={opacity}>
        <rect className="map-background" data-background="tile" x={layout.left} y={layout.top} width={boardWidth} height={boardHeight}
          fill={`url(#${prefix}-background)`} pointerEvents="none" aria-hidden />
        {tint && <rect className="map-background-tint" x={layout.left} y={layout.top} width={boardWidth} height={boardHeight}
          fill={tint.color} opacity={tint.opacity} pointerEvents="none" aria-hidden />}
      </g>
    </>;
  }
  return <>
    <g className="map-background-layer" opacity={opacity}>
      <image className="map-background" data-background="single" href={background.url}
        x={geometry.x} y={geometry.y} width={geometry.width} height={geometry.height}
        preserveAspectRatio="none" pointerEvents="none" aria-hidden />
      {tint && <rect className="map-background-tint" x={geometry.x} y={geometry.y} width={geometry.width} height={geometry.height}
        fill={tint.color} opacity={tint.opacity} pointerEvents="none" aria-hidden />}
    </g>
  </>;
}
/**
 * FB-143：场地卡的背景图片层。按 `rect`（棋盘显示区域 `viewRect`）等比 cover 铺满、居中裁切，
 * 不随地图拖动；层级高于地图背景、低于棋盘内容。加载中／失败／没有配置都不画任何东西。
 */
export function FieldBackgroundLayer({ background, rect }: { background?: FieldBackground; rect: FieldBackgroundRect }) {
  const entry = useBackgroundImage(background?.url);
  if (!background || !entry || entry.status !== 'ready') return null;
  const geometry = fieldBackgroundGeometry(background, { width: entry.width, height: entry.height }, rect);
  if (!geometry) return null;
  return <g className="field-background-layer">
    <image className="field-background" data-field-background="cover" href={background.url}
      x={geometry.x} y={geometry.y} width={geometry.width} height={geometry.height}
      preserveAspectRatio="none" pointerEvents="none" aria-hidden />
    {background.tint && <rect className="field-background-tint" x={geometry.x} y={geometry.y}
      width={geometry.width} height={geometry.height} fill={background.tint.color}
      opacity={background.tint.opacity} pointerEvents="none" aria-hidden />}
  </g>;
}
