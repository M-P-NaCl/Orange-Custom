import { useLayoutEffect, useRef, useState } from 'react';
import type { GameEvent, PlayerView } from '../shared/types';
import { cueSound, SoundCursor } from '../client/gameSounds';
import { SoundPlayer } from '../client/soundPlayer';
import { hasPresentationRoll } from './presentationQueue';

export function useGameSounds({ incoming, game, cue, online, hidden, waitingForRoll, rolling, canAct, timerLeft, deadline }: {
  incoming: PlayerView; game: PlayerView; cue?: GameEvent; online: boolean; hidden: boolean;
  waitingForRoll: boolean; rolling: boolean; canAct: boolean; timerLeft?: number; deadline?: number;
}) {
  const [player] = useState(() => new SoundPlayer());
  const [cursor] = useState(() => new SoundCursor(incoming.id, incoming.events.at(-1)?.seq ?? 0, incoming.revision, online && !hidden));
  const current = useRef({ active: false, canAct, seq: cue?.seq, choice: game.pending?.id });
  useLayoutEffect(() => { player.mount(); return () => player.dispose(); }, [player]);
  useLayoutEffect(() => {
    const active = online && !hidden;
    const reset = cursor.observe(incoming.id, incoming.events.at(-1)?.seq ?? 0, incoming.revision, active);
    current.current = { active, canAct, seq: cue?.seq, choice: game.pending?.id };
    if (reset || !active) player.stop();
    const promptKey = game.pending && `prompt:${game.pending.id}`;
    const timerKey = game.pending && deadline !== undefined && `timer:${game.pending.id}:${deadline}`;
    if (!active || reset) {
      if (incoming.pending) cursor.once(`prompt:${incoming.pending.id}`);
      if (incoming.pending && deadline !== undefined && deadline - Date.now() <= 10_000) cursor.once(`timer:${incoming.pending.id}:${deadline}`);
    }
    if (!active) return;
    const sameCue = () => current.current.active && current.current.seq === cue?.seq;
    if (cue && hasPresentationRoll(cue) && !waitingForRoll && cursor.cue(cue.seq, 'dice')) player.play('dice', sameCue);
    if (cue && !waitingForRoll && !rolling && cursor.cue(cue.seq, 'result')) {
      const sound = cueSound(cue, game);
      if (sound) player.play(sound, sameCue);
    }
    const human = game.players.find(p => p.id === game.you);
    if (!canAct || !human || human.cpu || human.disconnected || game.pending?.actor !== human.id) return;
    const sameChoice = () => current.current.active && current.current.canAct && current.current.choice === game.pending?.id;
    if (promptKey && cursor.once(promptKey)) player.play('yourTurn', sameChoice);
    if (timerKey && timerLeft !== undefined && timerLeft > 0 && timerLeft <= 10 && cursor.once(timerKey)) player.play('timer', sameChoice);
  }, [incoming, game, cue, online, hidden, waitingForRoll, rolling, canAct, timerLeft, deadline, player, cursor]);
}
