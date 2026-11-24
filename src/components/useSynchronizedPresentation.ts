import { useLayoutEffect, useRef, useState } from 'react';
import type { PlayerView } from '../shared/types';
import { presentationFields } from '../shared/presentationState';
import { playbackSteps, type PlaybackView } from './playbackSteps';
import { useGamePresentation } from './useGamePresentation';
import { functionalVerification } from '../client/functionalVerification';

export function useSynchronizedPresentation(incoming: PlayerView, online: boolean, sandbox: boolean) {
  const functional = functionalVerification();
  const [game, setGame] = useState<PlaybackView>(incoming);
  const [hidden, setHidden] = useState(document.hidden);
  const received = useRef(incoming);
  const pending = useRef<PlaybackView[]>([]);
  const [generation, setGeneration] = useState(0);
  const wasOnline = useRef(online);
  const presentation = useGamePresentation(functional ? incoming : game, online, hidden, sandbox, functional);
  useLayoutEffect(() => {
    const change = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  // FB-002/FB-008：切走标签页（或最小化）期间事件仍会到达，但当时不做演出；
  // 旧行为是切回后完全静默，直到下一次行动才恢复——观战端看起来像「信息不刷新」。
  // 现在切回前台时补播切走期间最近的几步演出（最多 8 条事件），随后照常追上实时。
  const hiddenRef = useRef(hidden);
  const hiddenAt = useRef<{ id: string; seq: number } | undefined>(undefined);
  useLayoutEffect(() => {
    if (functional) return;
    const wasHidden = hiddenRef.current;
    hiddenRef.current = hidden;
    if (!wasHidden && hidden) {
      // FB-041（就是 FB-002 那条偶发的根因）：标记要取「画面此刻停在第几步」（game），不是「服务端最新到第几步」
      // （incoming）。切走那一下常与一条新事件挤进同一次提交（真人快速切标签页、观战端刚收到包就切走），
      // 用 incoming 记会把这条也算成「已经看过」，切回来就没得补播。已反证：换回旧写法同一条用例单跑立刻红。
      hiddenAt.current = { id: incoming.id, seq: game.events.at(-1)?.seq ?? 0 };
      return;
    }
    if (wasHidden && !hidden) {
      const mark = hiddenAt.current; hiddenAt.current = undefined;
      if (!mark || !online || mark.id !== incoming.id) return;
      const missed = incoming.events.filter(event => event.seq > mark.seq).slice(-8);
      if (!missed.length) return;
      const from = (missed[0]?.seq ?? 1) - 1;
      const base = { ...incoming, events: incoming.events.filter(event => event.seq <= from) } as PlaybackView;
      pending.current = playbackSteps(base, incoming);
      setGame(base); setGeneration(value => value + 1);
    }
  }, [hidden, incoming, online]);
  useLayoutEffect(() => {
    if (functional) { received.current = incoming; pending.current = []; return; }
    const previous = received.current;
    const reset = !online || !wasOnline.current || hidden || previous.id !== incoming.id
      || incoming.revision < previous.revision || (incoming.events.at(-1)?.seq ?? 0) < (previous.events.at(-1)?.seq ?? 0);
    wasOnline.current = online;
    if (reset) {
      received.current = incoming; pending.current = []; setGame(incoming); setGeneration(value => value + 1);
    } else if (previous !== incoming) {
      received.current = incoming;
      pending.current.push(...playbackSteps(previous, incoming));
      setGeneration(value => value + 1);
    }
  }, [incoming, online, hidden]);
  useLayoutEffect(() => {
    if (functional) return;
    if (presentation.cue || presentation.observedSeq !== (game.events.at(-1)?.seq ?? 0)) return;
    const next = pending.current.shift();
    if (next) setGame(next);
  }, [game, incoming, presentation.cue, presentation.observedSeq, generation]);
  useLayoutEffect(() => {
    if (functional) return;
    const resolution = game.presentationResolution;
    if (!resolution || presentation.cue?.seq !== resolution.seq || presentation.rolling || presentation.waitingForRoll) return;
    const state = resolution.state ? Object.fromEntries(presentationFields.map(key => [key, resolution.state![key]])) : {};
    setGame(current => current === game ? { ...current, ...state, presentationResolution: undefined } : current);
  }, [game, presentation.cue, presentation.rolling, presentation.waitingForRoll]);
  const logEvents = game.presentationResolution ? game.events.filter(event => !game.presentationResolution!.hiddenSeqs.includes(event.seq)) : game.events;
  const caughtUp = game === incoming && pending.current.length === 0;
  if (functional) return { game: incoming as PlaybackView, logEvents: incoming.events, presentation, hidden, ready: online, caughtUp: true };
  return { game, logEvents, presentation, hidden, ready: caughtUp && !presentation.cue, caughtUp };
}
