import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CustomCamera } from '../shared/types';
import type { useBoardCamera } from './useBoardCamera';

/**
 * DEV-228 重设计（真人 2026-12-22「一条特效含数个段、按偏移排先后」）：「自定义特效」**镜头段**的
 * 驱动——cue 里带 `camera` 的那些段按各自 `delayMs` 排成一条时间线（与 `useBoardCameraFx` 同一条形状）：
 *
 * ① **时间线内是串行的、镜头停在段上**（DEV-228 真人 2026-12-22「震屏时还会回到回合玩家」）：一条 cue 里的各段
 *    按 delayMs 依次驱动——glide 滑到目标就**停在那**（timeline hold、不滑回），shake **软取消**前一颗（镜头留在
 *    当前位置接着抖、不被拉回开工原点）；连续 glide 共享同一个「家」。所以「推近到某格再震屏」是停在某格上震。
 * ② **cue 一变／走了＝硬归位**：seq 一变（新 cue 顶掉旧 cue）或队列把 customEffect cue 撤下（到点／换局／断线
 *    那条 reset）时硬 cancel——归位到这条时间线开工前的镜头（「家」），镜头不会把上一颗的推近留在下一颗上。
 * ③ **全图期间也播、播完归位**（DEV-228 真人 2026-12-22）：`enabled` 由 Board 递（与 `useBoardCameraFx` 同一档判据，
 *    不再卡 `!wholeBoard`）；这颗特效归镜头所有时 `useBoardCamera` 把全图锁定与两段跟随都让开（fxOwned），
 *    播完硬归位、全图照旧钉回整盘。
 *
 * 指令来自脚本返回的段（`customEffectRuntime.ts` 的 `clampCamera` 已夹好）：`shake`＝整盘抖动
 * （振幅×次数、线性衰减）；`glide`＝滑向给定坐标（段自带 x／y 优先、再退 `pointOf`）／缩放乘数／停留占比。
 * 段内 shake 优先于 glide（与展示特效那四件同一条口径）。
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
        if (segment.camera.shake) { driver.shake(segment.durationMs, segment.camera.shake.amplitude, true); return; }
        const glide = segment.camera.glide;
        if (glide) driver.glide({ x: glide.x ?? segment.x ?? point.x, y: glide.y ?? segment.y ?? point.y, zoom: driver.zoom * (glide.zoom ?? 1) }, segment.durationMs, segment.durationMs * glide.holdShare, true);
      }, segment.delayMs));
    }
  }, [cue?.seq, enabled]);
  // 卸载（换局重挂棋盘、离开对局页）那颗镜头特效也归位，不把半个推近留在下一块棋盘上。
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer); cameraRef.current.cancelFx(); }, []);
}