import { Dice5 } from 'lucide-react';
import type { PendingChoice } from '../shared/types';

export function GameActions({ label, own, options, enabled, selectedCard, confirmCard, confirmLabel = '使用卡片', sendChoice }: {
  label: string;
  own: boolean;
  options: PendingChoice['options'];
  enabled: boolean;
  selectedCard?: string;
  confirmCard?: () => void;
  confirmLabel?: string;
  sendChoice: (value: string) => void;
}) {
  return <section className={`action-panel ${own ? 'your-action' : ''}`} aria-label="当前操作">
    <div className="action-heading"><span className="action-indicator">{own ? <Dice5 size={20} /> : '···'}</span>
      <div><small>{own ? '你的选择' : '等待操作'}</small><h3 aria-live="polite">{label}</h3></div>
    </div>
    {own && <div className="action-options">
      {confirmCard && <button type="button" className="button primary" disabled={!selectedCard || !enabled} onClick={confirmCard}>{confirmLabel}</button>}
      {options.map((option) => <button type="button" key={option.value}
        className={`button ${option.primary && !selectedCard ? 'primary' : 'secondary'}`}
        disabled={!enabled} onClick={() => sendChoice(option.value)}>
        {option.value === 'move' || option.value === 'roll' ? <Dice5 size={17} /> : null}{option.label}
      </button>)}
    </div>}
  </section>;
}
