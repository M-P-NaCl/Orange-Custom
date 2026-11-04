import { useEffect, useRef, useState } from 'react';
import type { GameEvent } from '../shared/types';

const visibleKinds = ['roll', 'card', 'battle', 'norma'];

export function useGamePresentation(events: GameEvent[]) {
  const latest = events.at(-1)?.seq ?? 0;
  const seen = useRef(latest);
  const [queue, setQueue] = useState<GameEvent[]>([]);
  const cue = queue[0];

  useEffect(() => {
    if (latest < seen.current) {
      seen.current = latest;
      setQueue([]);
      return;
    }
    const fresh = events.filter(event => event.seq > seen.current && visibleKinds.includes(event.kind));
    seen.current = latest;
    if (fresh.length) setQueue(previous => previous.length ? [previous[0], ...previous.slice(1).concat(fresh).slice(-3)] : fresh.slice(-4));
  }, [events, latest]);

  useEffect(() => {
    if (!cue) return;
    const timer = setTimeout(() => setQueue(previous => previous.slice(1)), cue.kind === 'battle' ? 420 : 320);
    return () => clearTimeout(timer);
  }, [cue]);
  return cue;
}
