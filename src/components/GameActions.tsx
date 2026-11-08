import { Dice5 } from 'lucide-react';
import type { PendingChoice } from '../shared/types';

export function GameActions({ label, own, options, enabled, selectedCard, confirmCard, confirmLabel = '使用卡片', openCardPicker, hint, sendChoice }: {
  label: string;
  own: boolean;
  options: PendingChoice['options'];
  enabled: boolean;
  selectedCard?: string;
  confirmCard?: () => void;
  confirmLabel?: string;
  /** FB-025：卡片专用选择弹窗被「稍后再选」收起后，操作坞用它重新打开。 */
  openCardPicker?: () => void;
  /** FB-031：需要点棋盘选方向 / 传送目的地时，操作坞这里补一句提示，免得玩家只盯着按钮。 */
  hint?: string;
  sendChoice: (value: string) => void;
}) {
  return <section className={`action-panel ${own ? 'your-action' : ''}`} aria-label="当前操作">
    <div className="action-heading"><span className="action-indicator">{own ? <Dice5 size={20} /> : '···'}</span>
      <div><small>{own ? '你的选择' : '等待操作'}</small><h3 aria-live="polite">{label}</h3></div>
    </div>
    {own && <div className="action-options">
      {confirmCard && <button type="button" className="button primary" disabled={!selectedCard || !enabled} onClick={confirmCard}>{confirmLabel}</button>}
      {openCardPicker && <button type="button" className="button primary" disabled={!enabled} onClick={openCardPicker}>选择卡片</button>}
      {options.map((option) => <button type="button" key={option.value}
        className={`button ${option.primary && !selectedCard ? 'primary' : 'secondary'}`}
        disabled={!enabled} onClick={() => sendChoice(option.value)}>
        {option.value === 'move' || option.value === 'roll' ? <Dice5 size={17} /> : null}{option.label}
      </button>)}
    </div>}
    {own && hint && <p className="action-hint">{hint}</p>}
  </section>;
}
