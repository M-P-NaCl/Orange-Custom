import { useEffect, useLayoutEffect, useRef } from 'react';
import type { EffectFlash } from '../shared/types';
import { FLASH_GLIDE_HOLD_SHARE, FLASH_PUNCH_ZOOMS, FLASH_SHAKE_AMPLITUDES } from '../shared/effectFlashes';
import type { useBoardCamera } from './useBoardCamera';
import type { BoardFlash } from './useGamePresentation';

/**
 * DEV-153（真人 2026-12-05，结构 A2）：「展示特效」节点那四件**镜头特效**的驱动——
 * 震屏／推近特写／拉远全图／平移聚焦。它们与棋盘那十六件走的是同一条 `GameEvent.fx` 通道、
 * 同一套档位与退让梯子，差别只在界面这侧分了两条道（`useGamePresentation` 里按 `isCameraFlashKind` 分流）：
 * 棋盘通道同屏六颗、丢新式、每颗画在棋盘层；**镜头通道同屏一颗、替换式、画面上什么都不出现**——
 * 驱动的是 `useBoardCamera` 的 shake／glide 两个动作。
 *
 * 三条口径：
 * ① **替换式**：通道里只会有最新那颗（`admitCameraFlashes`），所以这里只看 `flashes[0]`；
 *    seq 一变就先 `cancelFx`（旧那颗当场归位）再开新那颗——镜头是「移动」不是「装饰」，叠着只会打架。
 * ② **列表变空＝归位**：到点消失（`expiresAt`）或换局／断线那条 reset 把列表清空时，同样 cancelFx——
 *    镜头不会把上一局的推近留在这一局。
 * ③ **全图期间也播、播完归位**（DEV-228 真人 2026-12-22）：`enabled` 由 Board 递（`!!game && !cameraTools`，
 *    不再卡 `!wholeBoard`）；这颗特效归镜头所有时 `useBoardCamera` 把全图锁定与两段跟随都让开（fxOwned），
 *    glide 到期归位到开工原点、全图照旧钉回整盘。
 *
 * 落点解析（挂在单位／落在格子／画面中央 → 棋盘坐标）不在这边重跑：Board 把 `flashPlacement`
 * 的 x／y 当 `pointOf` 递进来，与棋盘那十六件读的是同一份退让结果。整盘中心（拉远全图用）
 * 同样由 Board 现给——那边手里才有 `mapBoardLayout` 那一份。
 */
export function useBoardCameraFx(
  camera: ReturnType<typeof useBoardCamera>,
  flashes: readonly BoardFlash[],
  enabled: boolean,
  pointOf: (flash: EffectFlash) => { x: number; y: number },
  boardCenter: { x: number; y: number },
) {
  const activeSeq = useRef<number | undefined>(undefined);
  // camera／pointOf／boardCenter 每轮渲染都是新对象或新闭包，计时器那侧要读它们就得走 ref；
  // 判据只钉 flashes／enabled 两样——这两个才是「镜头特效来了一颗／不让播了」的真信号。
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const pointRef = useRef(pointOf);
  pointRef.current = pointOf;
  const centerRef = useRef(boardCenter);
  centerRef.current = boardCenter;
  useLayoutEffect(() => {
    const current = flashes[0];
    const driver = cameraRef.current;
    if (!enabled || !current) {
      if (activeSeq.current !== undefined) { driver.cancelFx(); activeSeq.current = undefined; }
      return;
    }
    if (activeSeq.current === current.seq) return;
    driver.cancelFx();
    activeSeq.current = current.seq;
    const power = current.flash.power;
    const hold = current.duration * FLASH_GLIDE_HOLD_SHARE;
    switch (current.flash.kind) {
      case 'shake': driver.shake(current.duration, FLASH_SHAKE_AMPLITUDES[power]); break;
      case 'punchIn': driver.glide({ ...pointRef.current(current.flash), zoom: driver.zoom * FLASH_PUNCH_ZOOMS[power] }, current.duration, hold); break;
      // 平移聚焦：只挪镜头不动缩放（zoom 原样递回去，glide 里 clamp 也是原样）。
      case 'panTo': driver.glide({ ...pointRef.current(current.flash), zoom: driver.zoom }, current.duration, hold); break;
      // 拉远全图：镜头中心挪到整盘正中、缩放归 1（＝「全图」那颗按钮的取景），停留后归位。
      case 'zoomOut': driver.glide({ ...centerRef.current, zoom: 1 }, current.duration, hold); break;
    }
  }, [flashes, enabled]);
  // 卸载（换局重挂棋盘、离开对局页）那颗镜头特效也归位，不把半个推近留在下一块棋盘上。
  useEffect(() => () => cameraRef.current.cancelFx(), []);
}