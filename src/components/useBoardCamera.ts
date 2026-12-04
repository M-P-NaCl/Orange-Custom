import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

type Point = { x: number; y: number };
type Camera = Point & { zoom: number };
/** 缩放下限：对局里 1 就是「看得见整盘」，所以下限一直是 1；FB-071 的地图编辑器要能退得更远一点。 */
const MAX_ZOOM = 8;

export function useBoardCamera(
  width: number,
  height: number,
  turn?: string,
  target?: Point,
  followKey?: string,
  followMs = 380,
  options: { zoomMin?: number; freeLook?: boolean; origin?: Point; /** FB-086（真人 2026-11-20 15:03）：「全图」开着的时候镜头钉在整盘上，不跟随、也不能平移缩放。 */ locked?: boolean } = {},
) {
  const svg = useRef<SVGSVGElement>(null);
  const origin = options.origin ?? { x: 0, y: 0 };
  const center = { x: origin.x + width / 2, y: origin.y + height / 2 };
  const zoomMin = options.zoomMin ?? 1;
  // FB-086：这一条只关对局那侧的「全图」。地图编辑器（`freeLook`）没有这个开关，仍可自由取景。
  const locked = !!options.locked;
  // 解锁后由 turn effect 立即回到当前玩家，不重新启动旧落脚点的缓动。
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const followTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  // FB-092：全图 reset 之后，已启动的跟随动画也必须取消，不能再覆盖整盘视野。
  useEffect(() => {
    if (locked && followTimer.current !== undefined) {
      clearInterval(followTimer.current);
      followTimer.current = undefined;
    }
  }, [locked]);
  // `turn` 是对局镜头（跟着回合玩家走）；FB-071 的地图编辑器没有回合玩家，靠 `freeLook` 只把
  // 滚轮缩放与拖动平移打开，跟随那两段照旧不生效。
  const live = !!turn;
  const active = live || !!options.freeLook;
  const [camera, setCamera] = useState<Camera>({ ...center, zoom: 1 });
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const points = useRef(new Map<number, Point>());
  const dragged = useRef(false);
  const focus = useRef(target);
  focus.current = target;

  useEffect(() => {
    const point = focus.current;
    if (turn && point && !locked) setCamera(previous => ({ ...point, zoom: Math.max(previous.zoom, 1.55) }));
  }, [turn, locked]);

  // FB-006：回合玩家移动期间（followKey 随落脚点变化）全程重新居中，
  // 只移动视野、保留玩家自己调整的缩放；镜头用短时缓动跟上棋子的分步移动。
  useEffect(() => {
    const point = focus.current;
    if (!turn || !followKey || !point || lockedRef.current) return;
    const from = { ...cameraRef.current };
    if (Math.abs(from.x - point.x) < 1 && Math.abs(from.y - point.y) < 1) return;
    const duration = Math.max(80, followMs);
    const started = Date.now();
    const timer = setInterval(() => {
      if (lockedRef.current) { clearInterval(timer); return; }
      const ratio = Math.min(1, (Date.now() - started) / duration);
      const ease = 1 - (1 - ratio) ** 2;
      setCamera(previous => ({ ...previous, x: from.x + (point.x - from.x) * ease, y: from.y + (point.y - from.y) * ease }));
      if (ratio >= 1) clearInterval(timer);
    }, 25);
    followTimer.current = timer;
    return () => {
      clearInterval(timer);
      if (followTimer.current === timer) followTimer.current = undefined;
    };
  }, [followKey, followMs]);

  function scale(factor: number, anchor?: Point) {
    setCamera(previous => {
      const zoom = Math.max(zoomMin, Math.min(MAX_ZOOM, previous.zoom * factor));
      const ratio = previous.zoom / zoom;
      return anchor ? { zoom, x: anchor.x + (previous.x - anchor.x) * ratio, y: anchor.y + (previous.y - anchor.y) * ratio } : { ...previous, zoom };
    });
  }

  /** FB-071：编辑器工具条那三颗按钮与「适应整盘」走这里，`zoom` 与对局那套同口径（1＝看得见整盘）。 */
  function setView(x: number, y: number, zoom: number) {
    setCamera({ x, y, zoom: Math.max(zoomMin, Math.min(MAX_ZOOM, zoom)) });
  }

  /** 把某个包围盒（中心点 + 宽高，单位是棋盘坐标）框进画布，四周留 12% 的边。 */
  function fitTo(box: Point & { width: number; height: number }) {
    const fit = Math.min((width * 0.88) / Math.max(1, box.width), (height * 0.88) / Math.max(1, box.height));
    setView(box.x, box.y, fit);
  }

  useEffect(() => {
    const node = svg.current;
    if (!active || locked || !node) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const matrix = node.getScreenCTM();
      if (!matrix) return;
      event.preventDefault();
      scale(event.deltaY < 0 ? 1.15 : 1 / 1.15, new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [turn, active, locked]);

  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    if (!active || locked || event.button !== 0) return;
    if (!points.current.size) dragged.current = false;
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const previous = points.current.get(event.pointerId);
    const matrix = svg.current?.getScreenCTM();
    if (!previous || !matrix) return;
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    const other = [...points.current].find(([id]) => id !== event.pointerId)?.[1];
    if (!other && !dragged.current && Math.hypot(dx, dy) < 9) return;
    dragged.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (other) {
      const distance = Math.hypot(previous.x - other.x, previous.y - other.y);
      if (distance > 0) scale(Math.hypot(event.clientX - other.x, event.clientY - other.y) / distance,
        new DOMPoint((previous.x + other.x) / 2, (previous.y + other.y) / 2).matrixTransform(matrix.inverse()));
    }
    setCamera(value => ({ ...value, x: value.x - dx / matrix.a / (other ? 2 : 1), y: value.y - dy / matrix.d / (other ? 2 : 1) }));
  }

  const w = width / camera.zoom;
  const h = height / camera.zoom;
  return {
    svg, scale, dragged, pointerDown, pointerMove, setView, fitTo, zoom: camera.zoom,
    // FB-121（DEV-141）：「画面中央」那一档的落点＝当前视野正中，正好就是 viewBox 的中心
    // （镜头跟着棋子时，那颗棋子也就在屏幕正中，所以这一档与中央弹窗看到的是同一个位置）。
    viewCenter: { x: camera.x, y: camera.y },
    pointerEnd: (event: PointerEvent<SVGSVGElement>) => points.current.delete(event.pointerId),
    reset: () => setCamera({ ...center, zoom: 1 }),
    recenter: () => { if (target) setCamera(previous => ({ ...target, zoom: Math.max(1.55, previous.zoom) })); },
    viewBox: active ? `${camera.x - w / 2} ${camera.y - h / 2} ${w} ${h}` : `${origin.x} ${origin.y} ${width} ${height}`,
  };
}
