import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { EffectFlash, GameEvent, PlayerView } from '../shared/types';
import { presentationBattleSides, blocksChoice, enqueuePresentation, hasPresentationRoll, movementStepMs, presentationDuration, PRESENTATION_EXIT_MS, DICE_ROLL_MS, isBannerCue, BANNER_QUEUE_MS, BANNER_DWELL_MS } from './presentationQueue';
// FB-121（真人 2026-11-30 的「展示特效」节点，`DEV-141`）：棋盘层那一次性的特效在这里排——同屏几颗、
// 每颗活多久、什么时候撤，都在 `shared/effectFlashes.ts` 那一份里（那边只出数据与几何）。
// DEV-153（真人 2026-12-05，结构 A2）：这里按 `isCameraFlashKind` 把特效分成**两条通道**——
// 棋盘那十六件照旧（同屏六颗、丢新式）；镜头那四件走 `cameraFlashes`（同屏一颗、替换式），
// 由 `useBoardCameraFx` 驱动镜头，两条通道不互相挤额度。
import { admitCameraFlashes, admitFlashes, flashDurationMs, isCameraFlashKind } from '../shared/effectFlashes';
/** 一颗正在棋盘上播的特效：`expiresAt` 是它该从 DOM 上消失的时刻（按加入那一刻 ＋ 档位时长算好的绝对时间）。 */
export interface BoardFlash { seq: number; flash: EffectFlash; duration: number; expiresAt: number }
export interface BannerCue { seq: number; event: GameEvent; exiting: boolean; bornAt: number }
// FB-079（真人 2026-11-13 22:17）：「减少动画」开关换成「游戏节奏」三档（无 / 快 / 慢），
// 存储与倍数都在 client/presentationPace.ts 那一份里；没选过时按系统「减少动效」偏好落档（跟随系统）。
import { loadPresentationPace, paceDwellScale, savePresentationPace, type PresentationPace } from '../client/presentationPace';

export function useGamePresentation(game: PlayerView, online: boolean, hidden: boolean, sandbox: boolean, disabled = false) {
  const latest = game.events.at(-1)?.seq ?? 0;
  const cursor = useRef({ id: game.id, map: game.mapId, seq: latest, online, hidden, active: online && !hidden, revision: game.revision, events: game.events });
  const [observedSeq, setObservedSeq] = useState(latest);
  const awaitingSnapshot = useRef(false);
  const [battleWindow, setBattleWindow] = useState<{ id: string; attacker: string; defender: string } | undefined>(() => game.battle ? { id: `${game.id}:live`, attacker: game.battle.attacker, defender: game.battle.defender } : undefined);
  const [queue, setQueue] = useState<GameEvent[]>([]);
  // FB-121（真人 2026-11-30 的 FB-121，`DEV-141`）：棋盘层那几颗一次性特效。它们**不进上面的队列**——
  // 队列里每一项都要占一段弹窗停留、还会被 `blocksChoice` 按住玩家的待选择，而这条要的是「不产生等待」
  // （口径与为什么这么做写在 `shared/types.ts` 的 `EffectFlash`）。这里只当它们随视图到位即播。
  const [boardFlashes, setBoardFlashes] = useState<BoardFlash[]>([]);
  // DEV-153：镜头通道（震屏／推近特写／拉远全图／平移聚焦）。同屏**一颗**、新来的替换旧的
  // （`admitCameraFlashes`）——镜头是移动不是装饰，叠着只会打架；到点或换局同样撤下，镜头归位。
  const [cameraFlashes, setCameraFlashes] = useState<BoardFlash[]>([]);
  const [banners, setBanners] = useState<BannerCue[]>([]);
  const [moveProgress, setMoveProgress] = useState<{ seq: number; step: number }>();
  const [exitingSeq, setExitingSeq] = useState<number>();
  const [rolledSeq, setRolledSeq] = useState<number>();
  const [rollStartedSeq, setRollStartedSeq] = useState<number>();
  const [autoRoll, setAutoRoll] = useState(() => localStorage.getItem('forge-auto-roll') === 'true');
  const [paceChoice, setPaceChoice] = useState<PresentationPace | undefined>(loadPresentationPace);
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  // 没在这台浏览器上选过一次之前，跟着系统的「减少动效」偏好落档：系统要就落「无」，否则落「快」。
  const pace: PresentationPace = paceChoice ?? (systemReduced ? 'none' : 'fast');
  const reduceMotion = disabled || pace === 'none';
  const dwellScale = paceDwellScale(pace);
  const setPace = useCallback((value: PresentationPace) => setPaceChoice(value), []);
  const cue = queue[0];
  const diceCue = hasPresentationRoll(cue);
  // FB-009：CPU 接管（思考超时）或掉线代打的席位，骰子演出不再等待手动点击——
  // 服务端正替这个席位出招，停在「点击掷骰」只会把该客户端的确认卡住、连带阻塞后续 CPU 操作。
  const cueActor = diceCue ? game.players.find(player => player.id === cue?.presentation?.actor) : undefined;
  // In the sandbox, `you` follows the next choice, even while the previous player's roll is queued.
  const manualSeat = cueActor && (sandbox || cueActor.id === game.you) && !cueActor.cpu && !cueActor.disconnected;
  const waitingForRoll = !!manualSeat && !autoRoll && rollStartedSeq !== cue?.seq && rolledSeq !== cue?.seq;
  const rolling = !reduceMotion && diceCue && !waitingForRoll && rolledSeq !== cue?.seq;
  useLayoutEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  // FB-079：只在真人真的点过某一档之后才落盘——没点过就一直跟着系统走。
  useLayoutEffect(() => { if (paceChoice) savePresentationPace(paceChoice); }, [paceChoice]);
  useLayoutEffect(() => { localStorage.setItem('forge-auto-roll', String(autoRoll)); }, [autoRoll]);
  useLayoutEffect(() => {
    const previous = cursor.current;
    const active = online && !hidden;
    // 只有真正的断线才需要等待重连快照；切走标签页只是暂停演出，
    // 若也置位，切回后的第一次新事件会被当作「断线期间已解决」直接跳过弹窗（FB-002）。
    if (!online) awaitingSnapshot.current = true;
    const reconnectSnapshot = active && awaitingSnapshot.current && previous.events !== game.events;
    if (reconnectSnapshot) awaitingSnapshot.current = false;
    const reset = reconnectSnapshot || previous.id !== game.id || previous.map !== game.mapId || latest < previous.seq
      || game.revision < previous.revision || !active || previous.active !== active;
    setObservedSeq(latest);
    cursor.current = { id: game.id, map: game.mapId, seq: latest, online, hidden, active, revision: game.revision, events: game.events };
    if (reset || disabled) { setQueue([]); setBoardFlashes([]); setCameraFlashes([]); setBanners([]); setBattleWindow(game.battle ? { id: `${game.id}:live`, attacker: game.battle.attacker, defender: game.battle.defender } : undefined); setMoveProgress(undefined); setRolledSeq(undefined); setRollStartedSeq(undefined); setExitingSeq(undefined); return; }
    const fresh = game.events.filter(event => event.seq > previous.seq);
    if (fresh.length) setQueue(current => enqueuePresentation(current, fresh));
    // FB-121：⑦ 那条「切后台、断线重连、换局都不补播」就落在这个分支顺序上——上面那条 reset（断线／切走／
    // 换局／版本回退）把游标直接推到最新，那段事件此后不会再作为 fresh 回来，所以特效一颗都不补；
    // 反过来正常走到的每一步（含逐帧回放时一帧一帧补进视图的那些）都当场播一次。
    // 节奏拨到「无」（或系统减少动效、或本机验证关掉演出）时整条不播：一次性特效没有「停了还读得清」的要求。
    if (fresh.length && !reduceMotion) {
      const incoming = fresh.filter(event => event.fx);
      // DEV-153：镜头特效分流。棋盘通道照旧「丢新式」（admitFlashes：满六颗丢新的）；
      // 镜头通道「替换式」（admitCameraFlashes：只留最新一颗，旧的由 useBoardCameraFx 归位）。
      const cameraIncoming = incoming.filter(event => isCameraFlashKind((event.fx as EffectFlash).kind));
      const boardIncoming = incoming.filter(event => !isCameraFlashKind((event.fx as EffectFlash).kind));
      const toBoardFlash = (event: GameEvent): BoardFlash => {
        const flash = event.fx as EffectFlash;
        const duration = flashDurationMs(flash.power);
        return { seq: event.seq, flash, duration, expiresAt: Date.now() + duration };
      };
      if (boardIncoming.length) setBoardFlashes(current => {
        // 同屏最多 `FLASH_CONCURRENCY` 颗，多出来的**直接丢**而不是排队积压：装饰不该排到下一次行动前面（⑦）。
        // 这条上限本身在 `admitFlashes` 里，单测钉它（那条判据见 tests/effect-flashes.test.ts）。
        return [...current, ...admitFlashes(boardIncoming, current.length).map(toBoardFlash)];
      });
      if (cameraIncoming.length) setCameraFlashes(admitCameraFlashes(cameraIncoming.map(toBoardFlash)));
    }
  }, [game.id, game.mapId, game.revision, game.events, game.you, latest, online, hidden, disabled]);
  // FB-121：到点就把那颗特效从棋盘上撤掉。`expiresAt` 是**绝对时刻**，所以列表一变重新排一遍计时器也不会
  // 把先来那几颗的寿命续长（每轮都只等「离它该消失还剩多久」）。
  useLayoutEffect(() => {
    if (!boardFlashes.length) return;
    const now = Date.now();
    const timers = boardFlashes.map(item => setTimeout(() => {
      setBoardFlashes(current => current.filter(flash => flash.seq !== item.seq));
    }, Math.max(0, item.expiresAt - now)));
    return () => timers.forEach(clearTimeout);
  }, [boardFlashes]);
  // DEV-153：镜头通道同一把尺——到点把那一条从列表撤下；`useBoardCameraFx` 看见列表变空或 seq
  // 变了就把镜头归位（cancelFx）。**归位在驱动那侧，不在这里**：这边只管「什么时候该撤下」。
  useLayoutEffect(() => {
    if (!cameraFlashes.length) return;
    const now = Date.now();
    const timers = cameraFlashes.map(item => setTimeout(() => {
      setCameraFlashes(current => current.filter(flash => flash.seq !== item.seq));
    }, Math.max(0, item.expiresAt - now)));
    return () => timers.forEach(clearTimeout);
  }, [cameraFlashes]);
  useLayoutEffect(() => {
    const data = cue?.presentation;
    const pair = presentationBattleSides(game, cue);
    if (pair) setBattleWindow(previous => previous && previous.attacker === pair.attacker && previous.defender === pair.defender
      && data?.type !== 'battle' ? previous : { ...pair, id: `${game.id}:${cue!.seq}` });
    else if (data && ['turn', 'move', 'norma', 'victory', 'boss'].includes(data.type)) setBattleWindow(undefined);
  }, [cue, game.id]);
  useLayoutEffect(() => {
    if (!cue || !isBannerCue(cue) || (cue.presentation?.type === 'resource' && cue.presentation.resource === 'hp' && cue.presentation.delta <= 0 && battleWindow)) return;
    setBanners(prev => prev.some(banner => banner.seq === cue.seq) ? prev : [...prev, { seq: cue.seq, event: cue, exiting: false, bornAt: Date.now() }].slice(-5));
  }, [cue, battleWindow]);
  useLayoutEffect(() => {
    if (!banners.length) return;
    const timers = banners.flatMap(banner => [
      ...(banner.exiting ? [] : [setTimeout(() => setBanners(prev => prev.map(item => item.seq === banner.seq ? { ...item, exiting: true } : item)), Math.max(0, BANNER_DWELL_MS - 200 - (Date.now() - banner.bornAt)))]),
      setTimeout(() => setBanners(prev => prev.filter(item => item.seq !== banner.seq)), Math.max(0, BANNER_DWELL_MS - (Date.now() - banner.bornAt))),
    ]);
    return () => timers.forEach(clearTimeout);
  }, [banners]);
  useLayoutEffect(() => {
    const data = cue?.presentation;
    if (!cue || data?.type !== 'move' || reduceMotion) return;
    const timers = data.path.slice(1).map((_, index) => setTimeout(() => {
      setMoveProgress({ seq: cue.seq, step: index + 1 });
    }, data.method === 'warp' ? 420 : 32 + index * movementStepMs(data)));
    return () => timers.forEach(clearTimeout);
  }, [cue, reduceMotion]);
  useLayoutEffect(() => {
    if (!cue || !diceCue || waitingForRoll) return;
    setRollStartedSeq(cue.seq);
    if (!rolling) return;
    const timer = setTimeout(() => setRolledSeq(cue.seq), DICE_ROLL_MS);
    return () => clearTimeout(timer);
  }, [cue, diceCue, waitingForRoll, rolling, reduceMotion]);
  useLayoutEffect(() => {
    if (!cue) return;
    setExitingSeq(undefined);
    if (isBannerCue(cue) && !(cue.presentation?.type === 'resource' && cue.presentation.resource === 'hp' && cue.presentation.delta <= 0 && battleWindow)) {
      const queueTimer = setTimeout(() => setQueue(current => current[0]?.seq === cue.seq ? current.slice(1) : current), BANNER_QUEUE_MS);
      return () => clearTimeout(queueTimer);
    }
    if (waitingForRoll || rolling) return;
    // area 没有中央弹窗，范围叠加层由队列定时器直接撤除，不额外附加退场兜底。
    const exitDuration = reduceMotion
      || cue.presentation?.type === 'move'
      || cue.presentation?.type === 'area'
      || (battleWindow && !['battleEnd', 'ko'].includes(cue.presentation?.type ?? '')) ? 0 : PRESENTATION_EXIT_MS;
    const duration = presentationDuration(cue, reduceMotion, dwellScale);
    const exitTimer = setTimeout(() => setExitingSeq(cue.seq), Math.max(0, duration - exitDuration));
    const finishTimer = setTimeout(() => {
      if (cue.presentation?.type === 'battleEnd') setBattleWindow(undefined);
      setQueue(current => current[0]?.seq === cue.seq ? current.slice(1) : current);
    }, duration + (exitDuration ? 200 : 0));
    return () => { clearTimeout(exitTimer); clearTimeout(finishTimer); };
  }, [cue, reduceMotion, dwellScale, waitingForRoll, rolling, battleWindow]);
  const finishExit = useCallback((seq: number) => {
    if (cue?.seq === seq && cue.presentation?.type === 'battleEnd') setBattleWindow(undefined);
    setQueue(current => current[0]?.seq === seq ? current.slice(1) : current);
  }, [cue]);
  const roll = useCallback(() => {
    if (cue && waitingForRoll && online) { setRollStartedSeq(cue.seq); }
  }, [cue, waitingForRoll, online]);
  // Hold each pawn at its earliest unplayed step, even when the server has
  // already resolved the whole route in the same snapshot as the dice roll.
  const boardPositions: Record<string, string> = {};
  if (!reduceMotion && cursor.current.id === game.id) {
    const unplayed = [...queue, ...game.events.filter(event => event.seq > cursor.current.seq)];
    for (const event of unplayed) {
      const data = event.presentation;
      if (data?.type !== 'move' || boardPositions[data.actor]) continue;
      const step = event.seq === cue?.seq && moveProgress?.seq === event.seq ? moveProgress.step : 0;
      boardPositions[data.actor] = data.path[Math.min(step, data.path.length - 1)];
    }
  }
  return { observedSeq, battleWindow: battleWindow ?? (cue && presentationBattleSides(game, cue) ? { ...presentationBattleSides(game, cue)!, id: `${game.id}:${cue.seq}` } : undefined), finishExit, boardPositions, boardFlashes, cameraFlashes, banners, cue, exiting: !!cue && exitingSeq === cue.seq, waitingForRoll, rolling, roll,
    busy: waitingForRoll || rolling || blocksChoice(cue),
    autoRoll, setAutoRoll, setPace, pace, followsSystem: paceChoice === undefined, dwellScale, reduceMotion, systemReduced };
}
