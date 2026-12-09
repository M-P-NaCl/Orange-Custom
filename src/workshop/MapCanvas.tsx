import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
// FB-072（真人 2026-11-13 21:28）：格子的颜色、图标与那圈同系深色衬环都改读 `shared/panelVisuals.ts`
// 那一份（改前从这里 import `Board.tsx` 的两行写死表），于是工坊这块画布与对局棋盘永远同一个配色。
import { PANEL_COLORS, PANEL_STROKES } from '../shared/panelVisuals';
// FB-080 + 01:2x 复验加要求：那颗 ×2 的位置与白色胶囊跟对局棋盘共用同一份常量。
import { DOUBLE_MARK_PILL, DOUBLE_MARK_POSITION } from '../shared/tileMarkers';
import { PanelGlyph } from '../components/PanelGlyph';
import { BoardTitle } from '../components/BoardTitle';
import { FIELD_LABELS, PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { MAP_COORDINATE_LIMITS, MAP_TITLE_RADIUS, withinMapBounds } from '../shared/mapLayout';
import { t, tp } from '../shared/text';
import type { FieldEvent, MapBackground, MapPlacementBounds, MapPoint, Panel, PanelType } from '../shared/types';
// DEV-173（真人 2026-12-09）：背景图片的加载与渲染与对局棋盘同一份（components/MapBackground.tsx），
// 棋盘矩形也由 MapEditor 传 mapBoardLayout 的同一块——所以编辑器里预览到的就是局内会看到的。
// DEV-174（真人同日第二轮：「纯文本控制位置大小太难操作」）：画布上直接操作背景——虚线框拖＝移动、
// 四角手柄拖＝等比缩放；图片加载读的是同一只缓存 hook（不会第二次拉图），几何读同一份
// shared/mapBackground.ts，拖拽先出预览（bgPreview）、抬手才经 onBackgroundChange 落进编辑器撤销栈。
import { MapBackgroundLayer, useBackgroundImage } from '../components/MapBackground';
import { BACKGROUND_SCALE_MAX, BACKGROUND_SCALE_MIN, backgroundGeometry, normalizeBackground, type MapBoardRect } from '../shared/mapBackground';

export type Point = MapPoint;
export type Route = { from: string; to: string };
export type MapTool = 'select' | 'place' | 'route' | 'spawn' | 'check' | 'settings';
type Camera = Point & { scale: number };
/** DEV-174：一次背景拖拽的起手记录。move＝起手那份配置；scale＝起手配置＋缩放锚点（对角那一角）与起始对角向量。 */
type BackgroundGesture = { mode: 'move' | 'scale'; start: MapBackground; scale: number; anchor?: Point; diag?: Point };
type Gesture = {
  pointer: number; kind: 'pan' | 'move' | 'box' | 'click' | 'bg-move' | 'bg-scale'; start: Point; screen: Point;
  camera: Camera; id?: string; route?: Route; additive: boolean; temporary: boolean; moved: boolean; bg?: BackgroundGesture;
};
/** DEV-174：四角手柄的命名与「对角」——拖哪一角，锚在对面那一角（等比缩放不跑位）。 */
const CORNERS = { nw: { fx: 0, fy: 0 }, ne: { fx: 1, fy: 0 }, sw: { fx: 0, fy: 1 }, se: { fx: 1, fy: 1 } } as const;
type Corner = keyof typeof CORNERS;
const OPPOSITE_CORNER: Record<Corner, Corner> = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' };
function cornerPoint(corner: Corner, rect: { x: number; y: number; width: number; height: number }): Point {
  const ratio = CORNERS[corner];
  return { x: rect.x + ratio.fx * rect.width, y: rect.y + ratio.fy * rect.height };
}
interface Props {
  panels: Panel[];
  bounds: Readonly<MapPlacementBounds>;
  title: { name: string; position: Point; picking: boolean };
  /** FB-075（真人 2026-11-13 22:10）：这张地图配的场地事件，写在中央圆盘下面那两行，作者一边排格子一边看得见。 */
  events?: FieldEvent[];
  /** DEV-173：地图背景图片的配置与棋盘矩形（`mapBoardLayout` 的结果）。缺省＝没有背景。 */
  background?: MapBackground;
  backgroundLayout?: MapBoardRect;
  /** DEV-174：画布拖拽背景落盘（抬手那一次，整份新配置）。不传＝画布不出背景虚线框（只读作品即如此）。 */
  onBackgroundChange?: (background: MapBackground) => void;
  tool: MapTool;
  pan: boolean;
  snap: boolean;
  brush: PanelType;
  selected: ReadonlySet<string>;
  source?: string;
  route?: Route;
  seats?: string[];
  focus?: Point;
  onClick: (point: Point, id?: string, route?: Route, additive?: boolean) => void;
  onBox: (ids: string[], additive: boolean) => void;
  onMove: (ids: ReadonlySet<string>, delta: Point) => void;
  onInspect: (id: string) => void;
  focusEpoch: number;
  resetEpoch: number;
  readOnly: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export function snapPoint(point: Point, snap: boolean): Point {
  const step = snap ? 24 : 1;
  return { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step };
}

export function canPlace(panels: Panel[], point: Point, bounds: Readonly<MapPlacementBounds>) {
  return withinMapBounds(point, bounds)
    && !panels.some(panel => Math.abs(panel.x - point.x) < 36 && Math.abs(panel.y - point.y) < 36);
}

function moveDelta(point: Point, snap: boolean, panels: Panel[], bounds: Readonly<MapPlacementBounds>) {
  const delta = snapPoint(point, snap);
  return {
    x: clamp(delta.x, bounds.left - Math.min(...panels.map(panel => panel.x)), bounds.right - Math.max(...panels.map(panel => panel.x))),
    y: clamp(delta.y, bounds.top - Math.min(...panels.map(panel => panel.y)), bounds.bottom - Math.max(...panels.map(panel => panel.y))),
  };
}

/**
 * DEV-174：拖框移动背景的预览值。偏移加上拖拽增量；网格吸附开着时按**绝对位置**吸附到 24 格距
 * （与「在图上放置标题」同一把尺），再换算回相对棋盘矩形左上角的偏移。
 */
function backgroundMovePreview(start: MapBackground, delta: Point, layout: MapBoardRect | undefined, snap: boolean): MapBackground {
  let x = start.offsetX + delta.x;
  let y = start.offsetY + delta.y;
  if (snap && layout) {
    const snapped = snapPoint({ x: layout.left + x, y: layout.top + y }, true);
    x = snapped.x - layout.left;
    y = snapped.y - layout.top;
  }
  return { ...start, offsetX: x, offsetY: y };
}

/**
 * DEV-174：拖角缩放背景的预览值。指针在「起始对角向量」上的投影除以向量长度就是缩放倍率，
 * 乘起手倍率后夹进 1%–1000%（锚在对角那一角，所以缩放不跑位）。平铺时同一套——缩的是平铺格。
 */
function backgroundScalePreview(gesture: BackgroundGesture, point: Point): MapBackground {
  const { anchor, diag, start, scale } = gesture;
  if (!anchor || !diag) return start;
  const length = diag.x * diag.x + diag.y * diag.y;
  if (!length) return start;
  const factor = ((point.x - anchor.x) * diag.x + (point.y - anchor.y) * diag.y) / length;
  return { ...start, scale: clamp(scale * factor, BACKGROUND_SCALE_MIN, BACKGROUND_SCALE_MAX) };
}

function routePath(from: Point, to: Point, reverse: boolean) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (!distance) return `M ${from.x + 12} ${from.y - 17} C ${from.x + 45} ${from.y - 58}, ${from.x - 45} ${from.y - 58}, ${from.x - 12} ${from.y - 17}`;
  const x = dx / distance;
  const y = dy / distance;
  const inset = Math.min(24, distance * 0.4);
  const lane = reverse ? 8 : 0;
  return `M ${from.x + x * inset - y * lane} ${from.y + y * inset + x * lane} L ${to.x - x * inset - y * lane} ${to.y - y * inset + x * lane}`;
}

export function MapCanvas(props: Props) {
  const { panels, bounds, title, events, background, backgroundLayout, tool, pan, snap, brush, selected, source, route, seats } = props;
  const svg = useRef<SVGSVGElement>(null);
  const prefix = useId();
  const [size, setSize] = useState({ x: 1, y: 1 });
  const [camera, setCamera] = useState<Camera>({ x: 450, y: 380, scale: 1 });
  const [preview, setPreview] = useState<{ kind: 'box' | 'move'; start: Point; end: Point; ids?: ReadonlySet<string> }>();
  const [hover, setHover] = useState<Point>();
  const gesture = useRef<Gesture | undefined>(undefined);
  const previewRef = useRef<typeof preview>(undefined);
  const space = useRef(false);
  const fitted = useRef<number | undefined>(undefined);
  const editable = tool !== 'settings' || title.picking;
  // DEV-174：背景拖拽的预览（拖的时候画这一份、抬手落盘；ref 与 state 并放是 finish 里读得到最后一份）。
  const [bgPreview, setBgPreview] = useState<MapBackground>();
  const bgPreviewRef = useRef<MapBackground | undefined>(undefined);
  // DEV-174：背景虚线框与四角手柄只在「地图设置」里、图片加载出来后出现。图片读的是对局那一侧
  // 同一只缓存 hook（不会第二次拉图）；几何读同一份 backgroundGeometry——框就是局内背景的那一块。
  const bgEntry = useBackgroundImage(background?.url);
  const bgNatural = bgEntry?.status === 'ready' ? { width: bgEntry.width, height: bgEntry.height } : undefined;
  const shownBackground = bgPreview ?? background;
  const shownConfig = shownBackground ? normalizeBackground(shownBackground) : undefined;
  const shownGeometry = shownConfig && bgNatural && backgroundLayout ? backgroundGeometry(shownConfig, bgNatural, backgroundLayout) : undefined;
  const bgInteractive = tool === 'settings' && !title.picking && !props.readOnly && !!props.onBackgroundChange && !!shownGeometry && !!shownBackground;
  const frameRect = shownGeometry ? { x: shownGeometry.x, y: shownGeometry.y, width: shownGeometry.width, height: shownGeometry.height } : undefined;
  // 手柄按镜头缩放反算：任何倍率下屏幕上都是约 12px 的一小方，抓得住也看不炸。
  // DEV-174 追加：背景很小（虚线框比手柄还小）时，手柄收进框的 2.5 分之一以内——四颗才不会把整块框
  // 盖住（探针实测过：带下限时亚像素精度仍会盖住小框的中央，拖移动抓到的是手柄）。小背景的缩放
  // 走「缩放（%）」那一格；框大起来之后手柄自己恢复 12px。
  const handleSize = frameRect
    ? Math.min(12 / camera.scale, Math.min(frameRect.width, frameRect.height) / 2.5)
    : 12 / camera.scale;

  useLayoutEffect(() => {
    const node = svg.current!;
    const measure = () => {
      const { width, height } = node.getBoundingClientRect();
      if (width && height) setSize({ x: width, y: height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  function fit() {
    const xs = panels.length ? panels.map(panel => panel.x) : [300, 600];
    const ys = panels.length ? panels.map(panel => panel.y) : [230, 530];
    const left = Math.min(...xs, title.position.x - MAP_TITLE_RADIUS);
    const right = Math.max(...xs, title.position.x + MAP_TITLE_RADIUS);
    const top = Math.min(...ys, title.position.y - MAP_TITLE_RADIUS);
    const bottom = Math.max(...ys, title.position.y + MAP_TITLE_RADIUS);
    setCamera({ x: (left + right) / 2, y: (top + bottom) / 2,
      scale: clamp(Math.min(size.x / (right - left + 130), size.y / (bottom - top + 130)), 0.06, 1.5) });
  }

  useLayoutEffect(() => {
    if (size.x <= 1 || fitted.current === props.resetEpoch) return;
    fitted.current = props.resetEpoch;
    fit();
  }, [size, props.resetEpoch]);

  useEffect(() => {
    if (props.focus) setCamera(previous => ({ ...previous, ...props.focus }));
  }, [props.focusEpoch]);

  function zoom(factor: number, anchor?: Point) {
    if (gesture.current) return;
    setCamera(previous => {
      const scale = clamp(previous.scale * factor, 0.06, 4);
      const ratio = previous.scale / scale;
      return anchor ? { scale, x: anchor.x + (previous.x - anchor.x) * ratio, y: anchor.y + (previous.y - anchor.y) * ratio } : { ...previous, scale };
    });
  }

  useEffect(() => {
    const node = svg.current!;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const matrix = node.getScreenCTM();
      if (!matrix) return;
      event.preventDefault();
      zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()));
    };
    const release = (event: KeyboardEvent) => { if (event.code === 'Space') space.current = false; };
    const blur = () => { space.current = false; };
    node.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keyup', release);
    window.addEventListener('blur', blur);
    return () => {
      node.removeEventListener('wheel', wheel);
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', blur);
    };
  }, []);

  function world(event: PointerEvent<SVGSVGElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: camera.x + (event.clientX - rect.left - size.x / 2) / camera.scale, y: camera.y + (event.clientY - rect.top - size.y / 2) / camera.scale };
  }

  function begin(event: PointerEvent<SVGSVGElement>) {
    if (gesture.current || (event.button !== 0 && event.button !== 1)) return;
    const target = event.target as Element;
    const id = target.closest('[data-panel]')?.getAttribute('data-panel') ?? undefined;
    const line = target.closest<SVGGElement>('[data-from]');
    const hit = line ? { from: line.dataset.from!, to: line.dataset.to! } : undefined;
    const temporary = space.current || event.button === 1;
    const startPoint = world(event);
    // DEV-174：「地图设置」里背景可抓——按在四角手柄上＝缩放（锚在对角），按在虚线框内（或框外
    // 24px 的抓取带里，小背景也抓得住）＝移动。按住空格／中键的临时平移照旧优先。
    const bgHandle = bgInteractive && !temporary ? target.closest('[data-bg-handle]')?.getAttribute('data-bg-handle') as Corner | undefined : undefined;
    const bgGrab = bgInteractive && !temporary && !bgHandle && frameRect
      && startPoint.x >= frameRect.x - 24 / camera.scale && startPoint.x <= frameRect.x + frameRect.width + 24 / camera.scale
      && startPoint.y >= frameRect.y - 24 / camera.scale && startPoint.y <= frameRect.y + frameRect.height + 24 / camera.scale;
    const bg = bgHandle && frameRect && shownBackground
      ? (() => {
        const anchor = cornerPoint(OPPOSITE_CORNER[bgHandle], frameRect);
        const corner = cornerPoint(bgHandle, frameRect);
        return { mode: 'scale' as const, start: normalizeBackground(shownBackground), scale: shownConfig!.scale, anchor, diag: { x: corner.x - anchor.x, y: corner.y - anchor.y } };
      })()
      : bgGrab && shownBackground ? { mode: 'move' as const, start: normalizeBackground(shownBackground), scale: shownConfig!.scale } : undefined;
    const kind = bgHandle ? 'bg-scale' : bgGrab ? 'bg-move' : temporary || !editable ? 'pan' : id && tool === 'select' && !props.readOnly && !event.shiftKey ? 'move'
      : id || (hit && tool === 'route') || tool === 'place' ? 'click' : tool === 'select' && !pan ? 'box' : 'pan';
    gesture.current = {
      pointer: event.pointerId, kind, start: startPoint, screen: { x: event.clientX, y: event.clientY },
      camera, id, route: hit, temporary, additive: event.shiftKey, moved: false, bg,
    };
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const current = gesture.current;
    if (!current) {
      if (tool === 'place' || tool === 'route' || title.picking) setHover(world(event));
      return;
    }
    if (current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.screen.x, dy = event.clientY - current.screen.y;
    if (!current.moved && Math.hypot(dx, dy) < 5) return;
    current.moved = true;
    const offset = { x: dx / current.camera.scale, y: dy / current.camera.scale };
    // DEV-174：背景拖拽只出预览（画布当场跟着走），抬手那一次才落盘。
    if ((current.kind === 'bg-move' || current.kind === 'bg-scale') && current.bg) {
      const next = current.kind === 'bg-move'
        ? backgroundMovePreview(current.bg.start, offset, backgroundLayout, snap)
        : backgroundScalePreview(current.bg, world(event));
      bgPreviewRef.current = next;
      setBgPreview(next);
      return;
    }
    if (current.kind === 'pan') setCamera({ ...current.camera, x: current.camera.x - offset.x, y: current.camera.y - offset.y });
    if (current.kind === 'box') {
      previewRef.current = { kind: 'box', start: current.start, end: world(event) };
      setPreview(previewRef.current);
    }
    if (current.kind === 'move' && current.id) {
      const ids = selected.has(current.id) ? selected : new Set([current.id]);
      previewRef.current = { kind: 'move', start: current.start, end: moveDelta(offset, snap, panels.filter(panel => ids.has(panel.id)), bounds), ids };
      setPreview(previewRef.current);
    }
  }

  function finish(pointer: number, cancelled: boolean) {
    const current = gesture.current;
    if (!current || current.pointer !== pointer) return;
    gesture.current = undefined;
    const finalPreview = previewRef.current;
    previewRef.current = undefined;
    if (svg.current?.hasPointerCapture(pointer)) svg.current.releasePointerCapture(pointer);
    setPreview(undefined);
    setHover(undefined);
    // DEV-174：背景拖拽抬手——预览那一份经 onBackgroundChange 落进编辑器（commit／撤销栈）；
    // Esc 取消（cancelled）或没真拖动（moved 为假）就丢掉预览，地图里那一条不动。
    if (current.kind === 'bg-move' || current.kind === 'bg-scale') {
      const preview = bgPreviewRef.current;
      bgPreviewRef.current = undefined;
      setBgPreview(undefined);
      if (!cancelled && current.moved && preview) props.onBackgroundChange?.(preview);
      return;
    }
    if (cancelled) { setCamera(current.camera); return; }
    if (!current.moved && !current.temporary && editable) props.onClick(current.start, current.id, current.route, current.additive);
    if (finalPreview?.kind === 'move' && finalPreview.ids && (finalPreview.end.x || finalPreview.end.y)) props.onMove(finalPreview.ids, finalPreview.end);
    if (finalPreview?.kind === 'box') {
      const { start, end } = finalPreview;
      props.onBox(panels.filter(panel => panel.x >= Math.min(start.x, end.x) && panel.x <= Math.max(start.x, end.x)
        && panel.y >= Math.min(start.y, end.y) && panel.y <= Math.max(start.y, end.y)).map(panel => panel.id), current.additive);
    }
  }

  const width = size.x / camera.scale, height = size.y / camera.scale;
  const positions = new Map(panels.map(panel => [panel.id, preview?.kind === 'move' && preview.ids?.has(panel.id)
    ? { x: panel.x + preview.end.x, y: panel.y + preview.end.y } : panel]));
  const byId = new Map(panels.map(panel => [panel.id, panel]));
  const brushPoint = tool === 'place' && hover && !gesture.current ? snapPoint(hover, snap) : undefined;
  const routeStart = tool === 'route' && source ? positions.get(source) : undefined;
  const titlePreview = title.picking && hover && !gesture.current ? snapPoint(hover, snap) : undefined;

  return <div className="map-editor-canvas map-stage">
    <svg ref={svg} className="map-workspace-svg" tabIndex={0} aria-label={t('workshop.map.canvas_label')} data-tool={tool} data-title-picking={title.picking}
      viewBox={`${camera.x - width / 2} ${camera.y - height / 2} ${width} ${height}`}
      onPointerDown={begin} onPointerMove={move} onPointerUp={event => finish(event.pointerId, false)}
      onPointerCancel={event => finish(event.pointerId, true)} onLostPointerCapture={event => finish(event.pointerId, true)}
      onPointerLeave={() => setHover(undefined)}
      onContextMenu={event => {
        const id = (event.target as Element).closest('[data-panel]')?.getAttribute('data-panel');
        if (id) { event.preventDefault(); props.onInspect(id); }
      }}
      onKeyDown={event => {
        if (event.code === 'Space') { event.preventDefault(); space.current = true; setHover(undefined); }
        if (event.key === 'Escape' && gesture.current) {
          event.stopPropagation();
          finish(gesture.current.pointer, true);
        }
      }}>
      <defs>
        <pattern id={`${prefix}-grid`} width="24" height="24" patternUnits="userSpaceOnUse"><circle r="1.2" className="map-grid-dot" /></pattern>
        {/* DEV-176：箭头与对局棋盘同一套（样式在 styles.css，两处共用）——追记二起与线同构：
            白晕圈三角垫底＋深色三角在上面；markerUnits 改 userSpaceOnUse（高亮线 3 宽时箭头不再跟着变大）。
            viewBox 留一圈半边给晕圈；refX＝黑三角尖头（顶在顶点上，与改前同位）。
            追记三（真人：「头又有些太大了，稍微再小一点」）：整枚 ×0.8（27.5→22，scale 2.5→2）。 */}
        <marker id={`${prefix}-arrow`} viewBox="-1.5 -1.5 11 11" refX="7.5" refY="4" markerWidth="22" markerHeight="22" markerUnits="userSpaceOnUse" orient="auto">
          <path className="board-route-arrow-halo" d="M 0 0 L 8 4 L 0 8 Z" />
          <path className="board-route-arrow" d="M 0.5 0.5 L 7.5 4 L 0.5 7.5 Z" />
        </marker>
      </defs>
      {/* DEV-173：背景图片画在网格点阵之下、与对局棋盘同一组件同一几何（棋盘矩形由 MapEditor 传
          mapBoardLayout 的同一块）。作者在这里预览到的缩放／平铺／位置就是局内会看到的。 */}
      {background && backgroundLayout && <MapBackgroundLayer background={shownBackground} layout={backgroundLayout} />}
      <rect x={camera.x - width / 2} y={camera.y - height / 2} width={width} height={height} fill={`url(#${prefix}-grid)`} />
      <rect className="map-placement-bounds" x={bounds.left} y={bounds.top} width={bounds.right - bounds.left} height={bounds.bottom - bounds.top} />
      {panels.flatMap(panel => [...new Set(panel.exits)].map(to => {
        const target = byId.get(to);
        if (!target) return null;
        const path = routePath(positions.get(panel.id)!, positions.get(to)!, target.exits.includes(panel.id));
        return <g key={JSON.stringify([panel.id, to])} data-from={panel.id} data-to={to}
          className={route?.from === panel.id && route.to === to || source === panel.id ? 'map-route highlighted' : 'map-route'}>
          {/* DEV-176：连线压得住背景图——先垫晕圈（styles.css 的 board-route-halo，与对局棋盘同一套），
              线身仍走 .map-route-line（含高亮与深色档），箭头走黑实心＋白描边。 */}
          <path className="board-route-halo" d={path} />
          <path className="map-route-line" d={path} markerEnd={`url(#${prefix}-arrow)`} />
          {tool === 'route' && <path className="map-route-hit" d={path} />}
        </g>;
      }))}
      {tool === 'settings' && <g className="map-title-preview" pointerEvents="none">
        <BoardTitle name={title.name} position={title.position} chapter={1}
          /* FB-075（真人 2026-11-13 22:10）：作者在「地图设置」里挪标题位置时，就能在这块预览里看到
             这张地图带了哪些场地事件（编辑态没有对局，全按未生效画）。
             FB-100（dev 2026-11-23 18:33：「场景事件超过4个时地图上只会显示4个」）：原来这一行「牌堆 XX 张」是这边
             在**固定** y（标题下方 43）另画的一条，与清单第二行（y=35）撞在一起——五个以上的事件里，第二行看着就是
             花的一团，于是「只装得下四个」。现在这条文案交给 BoardTitle 一起排：有清单时它自己把那行挪到清单之下
             （两行清单挪到 58），这边不再画第二处，两处也不会再各算一遍位置。 */
          events={(events ?? []).map(event => ({ label: FIELD_LABELS[event], active: false }))}
          deckText={t('workshop.map.title_deck_preview')}
          eventsFullLabel={(events ?? []).map(event => FIELD_LABELS[event]).join(t('validate.list_separator'))} />
      </g>}
      {panels.map(panel => {
        const point = positions.get(panel.id)!;
        const assigned = seats?.indexOf(panel.id) ?? -1;
        const active = tool === 'select' ? (preview?.ids ?? selected).has(panel.id) : source === panel.id;
        return <g key={panel.id} data-panel={panel.id} className={`board-panel map-tile${active ? ' selected' : ''}`}
          aria-label={`${panel.id} · ${PANEL_LABELS[panel.type]}`} transform={`translate(${point.x} ${point.y})`}>
          <title>{panel.label || `${panel.id} · ${PANEL_LABELS[panel.type]}`}</title>
          <rect className="panel-body" x="-20" y="-20" width="40" height="40" rx="9" fill={PANEL_COLORS[panel.type]} />
          {/* FB-072：往里 4 像素的同系深色衬环（与对局棋盘那圈同一条推导口径）。往里留 4 而不是 5，
              是为了让下沿那一条不压格子边；格子 ID 在 y=13，正好停在衬环上沿之外。
              FB-080（真人 2026-11-14 00:44）之后这一带只剩 ID 一行——那颗 ×2 按他这条挪到左上角
              （对局那边是为了给右下角那张标记 grid 让位，这边虽然没有 grid，同一个标记摆在同一个角更好认）。
              选中描边、出生点徽标、多选框都不在这一带。 */}
          <rect className="panel-tint-ring" x="-16" y="-16" width="32" height="32" rx="7" fill="none" stroke={PANEL_STROKES[panel.type]} strokeWidth="2" />
          <PanelGlyph type={panel.type} y={3} fontSize={19} className="map-tile-symbol" />
          <text className="map-tile-id" y="13">{panel.id.length > 8 ? `${panel.id.slice(0, 7)}…` : panel.id}</text>
          {panel.multiplier === 2 && <>
            <rect className="board-double-bed" x={DOUBLE_MARK_PILL.x} y={DOUBLE_MARK_PILL.y} width={DOUBLE_MARK_PILL.width} height={DOUBLE_MARK_PILL.height} rx={DOUBLE_MARK_PILL.rx} />
            <text className="board-double-mark" x={DOUBLE_MARK_POSITION.x} y={DOUBLE_MARK_POSITION.y} fontSize="9" fontWeight="700" fill="#000" textAnchor="middle">×2</text>
          </>}
          {assigned >= 0 && <g className="map-spawn-seat"><circle cx="20" cy="-20" r="10" fill={SEAT_COLORS[assigned]} />
            <text x="20" y="-16">{assigned + 1}</text></g>}
        </g>;
      })}
      {/* DEV-174：背景的直接操作——虚线框（拖＝移动，开网格吸附时按格距吸附）＋四角手柄（拖＝等比缩放，
          锚在对角）。画在格子之上才抓得到压在背景下的格子那一带；手柄尺寸按镜头反算（屏上恒约 12px），
          框外 24px 是抓取带，小背景也抓得住。只在「地图设置」里、图片加载出来后出现；拖的时候
          框跟着预览走（bgPreview），抬手才落盘。平铺时框代表**一格**平铺格——拖它＝挪相位、拖角＝改格大小。 */}
      {bgInteractive && frameRect && <g className="map-background-frame">
        <rect data-bg-frame className="map-bg-frame-rect" x={frameRect.x} y={frameRect.y} width={frameRect.width} height={frameRect.height} />
        {(Object.keys(CORNERS) as Corner[]).map(corner => {
          const point = cornerPoint(corner, frameRect);
          return <rect key={corner} data-bg-handle={corner} className={`map-bg-handle map-bg-handle-${corner}`}
            x={point.x - handleSize / 2} y={point.y - handleSize / 2} width={handleSize} height={handleSize} />;
        })}
      </g>}
      {brushPoint && canPlace(panels, brushPoint, bounds) && <rect className="map-gesture" x={brushPoint.x - 20} y={brushPoint.y - 20}
        width="40" height="40" rx="9" fill={PANEL_COLORS[brush]} />}
      {routeStart && hover && !gesture.current && <path className="map-gesture" fill="none" d={routePath(routeStart, hover, false)} markerEnd={`url(#${prefix}-arrow)`} />}
      {titlePreview && withinMapBounds(titlePreview, MAP_COORDINATE_LIMITS) &&
        <circle className="map-gesture" fill="none" cx={titlePreview.x} cy={titlePreview.y} r={MAP_TITLE_RADIUS} />}
      {preview?.kind === 'box' && <rect className="map-gesture map-box" x={Math.min(preview.start.x, preview.end.x)}
        y={Math.min(preview.start.y, preview.end.y)} width={Math.abs(preview.start.x - preview.end.x)} height={Math.abs(preview.start.y - preview.end.y)} />}
    </svg>
    <div className="map-zoom-tools">
      <button className="button secondary" onClick={() => zoom(0.8)} aria-label={t('workshop.map.zoom_out')}>−</button>
      <output className="map-zoom-readout">{tp(Math.round(camera.scale * 100))}%</output>
      <button className="button secondary" onClick={() => zoom(1.25)} aria-label={t('workshop.map.zoom_in')}>+</button>
      <button className="button secondary" onClick={fit}>{t('workshop.map.zoom_fit')}</button>
    </div>
  </div>;
}
