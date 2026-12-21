import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CustomCamera } from '../shared/types';
import type { useBoardCamera } from './useBoardCamera';

/**
 * DEV-228（真人 2026-12-21「使用脚本或代码进行精细设计的特效用节点」）：「自定义特效」镜头档的
 * 驱动——与 `useBoardCameraFx`（展示特效那四件镜头特效）同一条形状：
 *
 * ① **替换式**：同一时刻只认当前这颗 cue（seq 一变就先 `cancelFx` 再开新的）——镜头是移动不是装饰。
 * ② **cue 走了＝归位**：队列把 customEffect cue 撤下（到点／换局／断线那条 reset）时同样 cancelFx，
 *    镜头不会把上一颗的推近留在下一颗上。
 * ③ **全图锁定期间不播**：`enabled` 由 Board 递（与 `useBoardCameraFx` 同一档判据）。
 *
 * 指令来自 JS 脚本的返回（`customEffectRuntime.ts` 的 `clampCamera` 已夹好）：
 * `shake`＝整盘抖动（振幅×次数、线性衰减）；`glide`＝滑向给定坐标或落点、缩放乘数、停留占比后归位。
 * 脚本没给镜头指令＝镜头不动（这颗 cue 只是队列里占一段停留）。
 */
export interface CustomCameraCue { seq: number; durationMs: number; camera?: CustomCamera }

export function useCustomCameraFx(
  camera: ReturnType<typeof useBoardCamera>,
  cue: CustomCameraCue | undefined,
  enabled: boolean,
  pointOf: () => { x: number; y: number },
) {
  const activeSeq = useRef<number | undefined>(undefined);
  // camera／pointOf 每轮渲染都是新对象或新闭包，计时器那侧要读它们就得走 ref；
  // 判据只钉 cue 的 seq 与 enabled——这两个才是「镜头特效来了一颗／不让播了」的真信号。
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const pointRef = useRef(pointOf);
  pointRef.current = pointOf;
  useLayoutEffect(() => {
    const driver = cameraRef.current;
    if (!enabled || !cue) {
      if (activeSeq.current !== undefined) { driver.cancelFx(); activeSeq.current = undefined; }
      return;
    }
    if (activeSeq.current === cue.seq) return;
    driver.cancelFx();
    activeSeq.current = cue.seq;
    const duration = cue.durationMs;
    if (cue.camera?.shake) {
      driver.shake(duration, cue.camera.shake.amplitude);
      return;
    }
    const glide = cue.camera?.glide;
    if (glide) {
      const point = pointRef.current();
      driver.glide({
        x: glide.x ?? point.x,
        y: glide.y ?? point.y,
        zoom: driver.zoom * (glide.zoom ?? 1),
      }, duration, duration * glide.holdShare);
    }
  }, [cue?.seq, enabled]);
  // 卸载（换局重挂棋盘、离开对局页）那颗镜头特效也归位，不把半个推近留在下一块棋盘上。
  useEffect(() => () => cameraRef.current.cancelFx(), []);
}