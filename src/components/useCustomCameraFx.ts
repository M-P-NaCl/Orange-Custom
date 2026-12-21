import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CustomCamera } from '../shared/types';
import type { useBoardCamera } from './useBoardCamera';

/**
 * DEV-228 重设计（真人 2026-12-22「一条特效含数个段、按偏移排先后」）：「自定义特效」**镜头段**的
 * 驱动——cue 里带 `camera` 的那些段按各自 `delayMs` 排成一条时间线（与 `useBoardCameraFx` 同一条形状）：
 *
 * ① **替换式**：seq 一变就先 cancel 全部已排段与镜头、再开新的——镜头是移动不是装饰。
 * ② **cue 走了／段空了＝归位**：队列把 customEffect cue 撤下（到点／换局／断线那条 reset）时同样
 *    cancel 全部，镜头不会把上一颗的推近留在下一颗上。
 * ③ **全图锁定期间不播**：`enabled` 由 Board 递（与 `useBoardCameraFx` 同一档判据）。
 *
 * 指令来自脚本返回的段（`customEffectRuntime.ts` 的 `clampCamera` 已夹好）：`shake`＝整盘抖动
 * （振幅×次数、线性衰减）；`glide`＝滑向给定坐标（段自带 x／y 优先、再退 `pointOf`）／缩放乘数／
 * 停留占比后归位。段内 shake 优先于 glide（与展示特效那四件同一条口径）。
 */
export interface CustomCameraSegment { delayMs: number; durationMs: number; camera: CustomCamera; x?: number; y?: number }
export interface CustomCameraCue { seq: number; segments: CustomCameraSegment[] }

export function useCustomCameraFx(
  camera: ReturnType<typeof useBoardCamera>,
  cue: CustomCameraCue | undefined,
  enabled: boolean,
  pointOf: () => { x: number; y: number },
) {
  const activeSeq = useRef<number | undefined>(undefined);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // camera／pointOf 每轮渲染都是新对象或新闭包，计时器那侧要读它们就得走 ref；
  // 判据只钉 cue 的 seq 与 enabled——这两个才是「镜头段来了一颗／不让播了」的真信号。
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const pointRef = useRef(pointOf);
  pointRef.current = pointOf;
  const clearTimers = () => { for (const timer of timers.current) clearTimeout(timer); timers.current = []; };
  useLayoutEffect(() => {
    const driver = cameraRef.current;
    if (!enabled || !cue || !cue.segments.length) {
      if (activeSeq.current !== undefined) { driver.cancelFx(); activeSeq.current = undefined; }
      clearTimers();
      return;
    }
    if (activeSeq.current === cue.seq) return;
    driver.cancelFx();
    clearTimers();
    activeSeq.current = cue.seq;
    const point = pointRef.current();
    for (const segment of cue.segments) {
      timers.current.push(setTimeout(() => {
        if (segment.camera.shake) { driver.shake(segment.durationMs, segment.camera.shake.amplitude); return; }
        const glide = segment.camera.glide;
        if (glide) driver.glide({ x: glide.x ?? segment.x ?? point.x, y: glide.y ?? segment.y ?? point.y, zoom: driver.zoom * (glide.zoom ?? 1) }, segment.durationMs, segment.durationMs * glide.holdShare);
      }, segment.delayMs));
    }
  }, [cue?.seq, enabled]);
  // 卸载（换局重挂棋盘、离开对局页）那颗镜头特效也归位，不把半个推近留在下一块棋盘上。
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer); cameraRef.current.cancelFx(); }, []);
}