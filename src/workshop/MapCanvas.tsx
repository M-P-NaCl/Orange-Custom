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
import type { FieldEvent, MapPlacementBounds, MapPoint, Panel, PanelType } from '../shared/types';

export type Point = MapPoint;
export type Route = { from: string; to: string };
export type MapTool = 'select' | 'place' | 'route' | 'spawn' | 'check' | 'settings';
type Camera = Point & { scale: number };
type Gesture = {
  pointer: number; kind: 'pan' | 'move' | 'box' | 'click'; start: Point; screen: Point;
  camera: Camera; id?: string; route?: Route; additive: boolean; temporary: boolean; moved: boolean;
};
interface Props {
  panels: Panel[];
  bounds: Readonly<MapPlacementBounds>;
  title: { name: string; position: Point; picking: boolean };
  /** FB-075（真人 2026-11-13 22:10）：这张地图配的场地事件，写在中央圆盘下面那两行，作者一边排格子一边看得见。 */
  events?: FieldEvent[];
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
  const { panels, bounds, title, events, tool, pan, snap, brush, selected, source, route, seats } = props;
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
    const kind = temporary || !editable ? 'pan' : id && tool === 'select' && !props.readOnly && !event.shiftKey ? 'move'
      : id || (hit && tool === 'route') || tool === 'place' ? 'click' : tool === 'select' && !pan ? 'box' : 'pan';
    gesture.current = {
      pointer: event.pointerId, kind, start: world(event), screen: { x: event.clientX, y: event.clientY },
      camera, id, route: hit, temporary, additive: event.shiftKey, moved: false,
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
        <marker id={`${prefix}-arrow`} markerWidth="8" markerHeight="8" viewBox="0 0 8 8" refX="7" refY="4" orient="auto">
          <path d="M1 1 7 4 1 7" fill="none" stroke="context-stroke" strokeWidth="1.5" />
        </marker>
      </defs>
      <rect x={camera.x - width / 2} y={camera.y - height / 2} width={width} height={height} fill={`url(#${prefix}-grid)`} />
      <rect className="map-placement-bounds" x={bounds.left} y={bounds.top} width={bounds.right - bounds.left} height={bounds.bottom - bounds.top} />
      {panels.flatMap(panel => [...new Set(panel.exits)].map(to => {
        const target = byId.get(to);
        if (!target) return null;
        const path = routePath(positions.get(panel.id)!, positions.get(to)!, target.exits.includes(panel.id));
        return <g key={JSON.stringify([panel.id, to])} data-from={panel.id} data-to={to}
          className={route?.from === panel.id && route.to === to || source === panel.id ? 'map-route highlighted' : 'map-route'}>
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
