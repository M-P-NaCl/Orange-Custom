import { useLayoutEffect, useRef, useState } from 'react';
import type { PlayerView } from '../shared/types';
import { presentationFields } from '../shared/presentationState';
import { playbackSteps, type PlaybackView } from './playbackSteps';
import { useGamePresentation } from './useGamePresentation';

export function useSynchronizedPresentation(incoming: PlayerView, online: boolean) {
  const [game, setGame] = useState<PlaybackView>(incoming);
  const [hidden, setHidden] = useState(document.hidden);
  const received = useRef(incoming);
  const pending = useRef<PlaybackView[]>([]);
  const [generation, setGeneration] = useState(0);
  const wasOnline = useRef(online);
  const presentation = useGamePresentation(game, online && !hidden);
  useLayoutEffect(() => {
    const change = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  useLayoutEffect(() => {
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
    if (presentation.cue || presentation.observedSeq !== (game.events.at(-1)?.seq ?? 0)) return;
    const next = pending.current.shift();
    if (next) setGame(next);
  }, [game, incoming, presentation.cue, presentation.observedSeq, generation]);
  useLayoutEffect(() => {
    const resolution = game.presentationResolution;
    if (!resolution || presentation.cue?.seq !== resolution.seq || presentation.rolling || presentation.waitingForRoll) return;
    const state = resolution.state ? Object.fromEntries(presentationFields.map(key => [key, resolution.state![key]])) : {};
    setGame(current => current === game ? { ...current, ...state, presentationResolution: undefined } : current);
  }, [game, presentation.cue, presentation.rolling, presentation.waitingForRoll]);
  const logEvents = game.presentationResolution ? game.events.filter(event => !game.presentationResolution!.hiddenSeqs.includes(event.seq)) : game.events;
  const caughtUp = game === incoming && pending.current.length === 0;
  return { game, logEvents, presentation, hidden, ready: caughtUp && !presentation.cue, caughtUp };
}
