import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
// DEV-153（真人 2026-12-05，结构 A2）：镜头特效四件（震屏／推近特写／拉远全图／平移聚焦）的量尺。
import { FLASH_GLIDE_HOLD_SHARE, FLASH_GLIDE_IN_SHARE, FLASH_SHAKE_CYCLES } from '../shared/effectFlashes';

type Point = { x: number; y: number };
type Camera = Point & { zoom: number };
/** 缩放下限：对局里 1 就是「看得见整盘」，所以下限一直是 1；FB-071 的地图编辑器要能退得更远一点。
 *  上限 8 对局与编辑器同一份；DEV-169（真人 2026-12-09）对局那根缩放滑条的 `max` 也读这里，导出共用。 */
export const MAX_ZOOM = 8;

export function useBoardCamera(
  width: number,
  height: number,
  turn?: string,
  target?: Point,
  followKey?: string,
  followMs = 380,
  options: { zoomMin?: number; freeLook?: boolean; origin?: Point; /** FB-086（真人 2026-11-20 15:03）：「全图」开着的时候镜头钉在整盘上，不跟随、也不能平移缩放。 */ locked?: boolean; /** DEV-228（真人 2026-12-22）：一颗镜头特效正在驱动镜头——全图锁定与两段跟随都让开、归这颗特效所有；播完归位、全图照旧钉回整盘。 */ fxOwned?: boolean } = {},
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
  // DEV-228：镜头特效归所有期间——全图锁定（locked）与两段跟随都让开；计时器／effect 那侧读这份 ref。
  const fxOwned = !!options.fxOwned;
  const fxOwnedRef = useRef(fxOwned);
  fxOwnedRef.current = fxOwned;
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
  // DEV-169 第二轮（真人 2026-12-09）：手动缩放（滑条、滚轮、捏合）的最新倍率记在这份 ref 里。
  // 自动锁定玩家（换回合那段、以及「当前玩家」按钮）只在还没有手动调过时才取 1.55 那一档跟随倍率；
  // 调过就一直保留玩家自己的倍率——滑条两端（1 倍整盘与 MAX_ZOOM 封顶）因此顶得到也保得住。
  // 镜头特效（推近／拉远／平移）与范围展示（全图锁定）照旧盖过手动倍率，那两条不算「手动」。
  const manualZoom = useRef<number | undefined>(undefined);

  useEffect(() => {
    const point = focus.current;
    if (turn && point && !locked && !fxOwnedRef.current) setCamera(previous => ({ ...point, zoom: manualZoom.current ?? Math.max(previous.zoom, 1.55) }));
  }, [turn, locked]);

  // FB-006：回合玩家移动期间（followKey 随落脚点变化）全程重新居中，
  // 只移动视野、保留玩家自己调整的缩放；镜头用短时缓动跟上棋子的分步移动。
  useEffect(() => {
    const point = focus.current;
    if (!turn || !followKey || !point || lockedRef.current || fxOwnedRef.current) return;
    const from = { ...cameraRef.current };
    if (Math.abs(from.x - point.x) < 1 && Math.abs(from.y - point.y) < 1) return;
    const duration = Math.max(80, followMs);
    const started = Date.now();
    const timer = setInterval(() => {
      if (lockedRef.current || fxOwnedRef.current) { clearInterval(timer); return; }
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
    // 滚轮与捏合都走这里——两条都是手动，倍率记进 manualZoom（夹进 [zoomMin, MAX_ZOOM] 与镜头同一把尺）。
    manualZoom.current = Math.max(zoomMin, Math.min(MAX_ZOOM, cameraRef.current.zoom * factor));
    setCamera(previous => {
      const zoom = Math.max(zoomMin, Math.min(MAX_ZOOM, previous.zoom * factor));
      const ratio = previous.zoom / zoom;
      return anchor ? { zoom, x: anchor.x + (previous.x - anchor.x) * ratio, y: anchor.y + (previous.y - anchor.y) * ratio } : { ...previous, zoom };
    });
  }

  /** DEV-169（真人 2026-12-09）：只改缩放、不动镜头中心。对局那根缩放滑条与「全图」退出后的倍率
   *  还原都走这里；夹在 `zoomMin`（对局＝1＝看得见整盘）与 MAX_ZOOM 之间，中心原样保留。
   *  两条来源（滑条拖动、全图退出还原）记的都是玩家自己调过的那份，所以一并写进 manualZoom。 */
  function setZoom(zoom: number) {
    const next = Math.max(zoomMin, Math.min(MAX_ZOOM, zoom));
    manualZoom.current = next;
    setCamera(previous => ({ ...previous, zoom: next }));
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

  // ---- DEV-153 镜头特效（震屏／推近特写／拉远全图／平移聚焦四件）----
  // 两种机制分开：**震屏**的偏移是叠在镜头之上的（`fxOffset`，不写进镜头本身）——特效层与棋盘
  // 共用下面那个 viewBox，所以棋盘怎么抖、特效怎么跟；**移动类**（推近／平移／拉远）直接动画镜头，
  // 结束或被打断时**归位到开工那一刻的原点**。两种共用一个计时器——镜头通道同屏只有一颗
  // （`admitCameraFlashes`），新来的必先 `cancelFx` 掉旧的，不存在叠加。
  // 已知取舍（交接里写明）：特效那几段里玩家自己拖动／缩放会被效果盖过去，到期归位一并归位。
  const [fxOffset, setFxOffset] = useState<Point>({ x: 0, y: 0 });
  const fxTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  /** 移动类要归位的原点（glide 开工那一刻捕获）；震屏不动镜头本身，用不上这份。 */
  const fxBase = useRef<(Point & { zoom: number }) | undefined>(undefined);
  function clearFxTimer() { if (fxTimer.current !== undefined) { clearInterval(fxTimer.current); fxTimer.current = undefined; } }
  /** 取消当前镜头特效：停表、震屏偏移清零、移动类归位。**幂等**——没在播时是空操作。
   *  `soft`（DEV-228 自定义特效时间线）：只停表清偏移，**不归位也不清「家」**——镜头留在当前位置，
   *  「家」留给这条时间线结束那次硬归位（cancelFx 缺省）用。 */
  function cancelFx(soft = false) {
    clearFxTimer();
    setFxOffset(zero => (zero.x === 0 && zero.y === 0 ? zero : { x: 0, y: 0 }));
    const base = fxBase.current;
    if (base && !soft) { fxBase.current = undefined; setCamera(previous => ({ ...previous, ...base })); }
  }
  /** 震屏：`FLASH_SHAKE_CYCLES` 次摆动、线性衰减，振幅由强度档定（Board 读 `FLASH_SHAKE_AMPLITUDES`）。 */
  function shake(durationMs: number, amplitude: number, timeline = false) {
    cancelFx(timeline);
    const total = Math.max(80, durationMs), started = Date.now();
    fxTimer.current = setInterval(() => {
      if (lockedRef.current && !fxOwnedRef.current) { clearFxTimer(); setFxOffset({ x: 0, y: 0 }); return; }
      const ratio = Math.min(1, (Date.now() - started) / total);
      const decay = (1 - ratio) ** 2;
      const angle = ratio * Math.PI * 2 * FLASH_SHAKE_CYCLES;
      setFxOffset({ x: Number((Math.sin(angle) * amplitude * decay).toFixed(2)), y: Number((Math.sin(angle * 1.7 + 1.3) * amplitude * 0.6 * decay).toFixed(2)) });
      if (ratio >= 1) { clearFxTimer(); setFxOffset({ x: 0, y: 0 }); }
    }, 25);
  }
  /** 移动类（推近／平移／拉远）：ease-out 滑入 → 停留 → smoothstep 滑回原点；原点开工即捕获，到期或被打断都归位。
   *  `timeline`（DEV-228 自定义特效时间线）：滑入到位就**停在那**（不滑回），且软取消前一颗、连续 glide 共享同一个
   *  「家」；归位交给这条时间线结束那次硬归位。非时间线（展示特效推近／平移／拉远）照旧每颗各归各的位。 */
  function glide(target: Point & { zoom: number }, durationMs: number, holdMs: number, timeline = false) {
    cancelFx(timeline);
    const base = { ...cameraRef.current };
    fxBase.current = timeline && fxBase.current !== undefined ? fxBase.current : base;
    const targetZoom = Math.max(zoomMin, Math.min(MAX_ZOOM, target.zoom));
    const total = Math.max(160, durationMs);
    const inMs = total * FLASH_GLIDE_IN_SHARE, outMs = total * (1 - FLASH_GLIDE_IN_SHARE - FLASH_GLIDE_HOLD_SHARE), hold = Math.max(0, holdMs);
    const started = Date.now();
    const restore = () => { const origin = fxBase.current; if (!origin) return; fxBase.current = undefined; setCamera(previous => ({ ...previous, ...origin })); };
    fxTimer.current = setInterval(() => {
      if (lockedRef.current && !fxOwnedRef.current) { clearFxTimer(); restore(); return; }
      const elapsed = Date.now() - started;
      if (elapsed < inMs) {
        const ratio = 1 - (1 - elapsed / inMs) ** 2; // ease-out，与上面 FB-006 那段跟随同一把尺
        setCamera(previous => ({ x: base.x + (target.x - base.x) * ratio, y: base.y + (target.y - base.y) * ratio, zoom: base.zoom + (targetZoom - base.zoom) * ratio }));
      } else if (timeline) {
        setCamera(() => ({ x: target.x, y: target.y, zoom: targetZoom })); // 时间线：滑到就精确停在这（「家」留在 fxBase 里），后续的震屏／下一颗 glide 软取消接着用。
        clearFxTimer();
      } else if (elapsed < inMs + hold) {
        // 停留那一截什么都不写：玩家这几百毫秒里自己拖动／缩放照常接管。
      } else if (elapsed < inMs + hold + outMs) {
        const ratio = (elapsed - inMs - hold) / outMs;
        const eased = ratio * ratio * (3 - 2 * ratio); // smoothstep：归位那一段两端不顿
        setCamera(previous => ({ x: target.x + (base.x - target.x) * eased, y: target.y + (base.y - target.y) * eased, zoom: targetZoom + (base.zoom - targetZoom) * eased }));
      } else {
        clearFxTimer(); restore();
      }
    }, 25);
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
  // DEV-153：震屏那份偏移叠在镜头中心之上（棋盘与特效层共用这个 viewBox，一起抖）；
  // `viewCenter` 不叠——落点换算读的是镜头本位，特效画在用户坐标里，视图一偏它们自然跟着偏。
  const viewX = camera.x + fxOffset.x, viewY = camera.y + fxOffset.y;
  return {
    svg, scale, setZoom, dragged, pointerDown, pointerMove, setView, fitTo, zoom: camera.zoom,
    // FB-121（DEV-141）：「画面中央」那一档的落点＝当前视野正中，正好就是 viewBox 的中心
    // （镜头跟着棋子时，那颗棋子也就在屏幕正中，所以这一档与中央弹窗看到的是同一个位置）。
    viewCenter: { x: camera.x, y: camera.y },
    pointerEnd: (event: PointerEvent<SVGSVGElement>) => points.current.delete(event.pointerId),
    reset: () => setCamera({ ...center, zoom: 1 }),
    recenter: () => { if (target) setCamera(previous => ({ ...target, zoom: manualZoom.current ?? Math.max(1.55, previous.zoom) })); },
    // DEV-153：镜头特效那三个动作由 `useBoardCameraFx` 按事件驱动（驱动在那一边，量尺在 effectFlashes.ts）。
    shake, glide, cancelFx,
    viewBox: active ? `${viewX - w / 2} ${viewY - h / 2} ${w} ${h}` : `${origin.x} ${origin.y} ${width} ${height}`,
  };
}
