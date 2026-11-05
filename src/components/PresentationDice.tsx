import { useEffect, useState } from 'react';
import { Dice1, Dice2, Dice3, Dice4, Dice5, Dice6 } from 'lucide-react';
import type { EffectNumber } from '../shared/types';
import { displayValue } from '../shared/effectValues';

const faces = [Dice1, Dice2, Dice3, Dice4, Dice5, Dice6];
export function PresentationDice({ waiting, rolling, raw, total, dice = 1, onRoll, rollId }: {
  rollId?: number; waiting: boolean; rolling: boolean; raw: number; total: EffectNumber; dice?: number; onRoll: () => void;
}) {
  const [flash, setFlash] = useState(1);
  useEffect(() => {
    if (!rolling) return;
    // Cosmetic randomness only; the final face always comes from the engine.
    const timer = setInterval(() => setFlash(previous => {
      const next = 1 + Math.floor(Math.random() * 5);
      return (previous - 1 + next) % 6 + 1;
    }), 80);
    return () => clearInterval(timer);
  }, [rolling, rollId]);
  const value = rolling ? flash : raw;
  const Face = faces[(value - 1) % 6] ?? Dice5;
  return <div className="fixed-dice">
    <button type="button" className={`cue-roll-button ${rolling ? 'is-rolling' : ''}`} disabled={!waiting} onClick={onRoll} aria-label={waiting ? '点击掷骰' : rolling ? '投掷中…' : '掷骰结果'}>
      <span className="cue-die" data-face={waiting ? '?' : value} aria-hidden="true">{waiting ? <b>?</b> : dice === 1 ? <Face size={64} strokeWidth={1.5} /> : <b>{rolling ? value * dice : raw}</b>}</span>
      <strong>{waiting ? '点击掷骰' : rolling ? '投掷中…' : dice > 1 ? `${dice} 骰合计` : '掷骰结果'}</strong>
    </button>
    <div className="dice-result-slot">{!waiting && !rolling && <strong className="cue-result">{dice === 1 ? `骰点 ${raw}` : `合计 ${raw}`}<span>最终值 {displayValue(total)}</span></strong>}</div>
  </div>;
}
