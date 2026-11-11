import { useEffect, useState } from 'react';
import { Dice1, Dice2, Dice3, Dice4, Dice5, Dice6 } from 'lucide-react';
import type { EffectNumber } from '../shared/types';
import { displayValue } from '../shared/effectValues';
import { t, tp } from '../shared/text';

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
    <button type="button" className={`cue-roll-button ${rolling ? 'is-rolling' : ''}`} disabled={!waiting} onClick={onRoll} aria-label={waiting ? t('room.ui.s214') : rolling ? t('room.ui.s215') : t('room.ui.s216')}>
      <span className="cue-die" data-face={waiting ? '?' : value} aria-hidden="true">{waiting ? <b>?</b> : dice === 1 ? <Face size={64} strokeWidth={1.5} /> : <b>{rolling ? value * dice : raw}</b>}</span>
      <strong>{waiting ? t('room.ui.s214') : rolling ? t('room.ui.s215') : dice > 1 ? t('roomx.5266', { p0: dice }) : t('room.ui.s216')}</strong>
    </button>
    {/* FB-014：修正后的最终值是主角（大号），原始骰点降为小字注记。 */}
    <div className="dice-result-slot">{!waiting && !rolling && <strong className="cue-result"><span className="cue-result-final">{t('room.ui.jsxp.25', { p0: tp(displayValue(total)) })}</span><span className="cue-result-raw">{dice === 1 ? t('roomx.5277', { p0: raw }) : t('roomx.5278', { p0: raw })}</span></strong>}</div>
  </div>;
}
