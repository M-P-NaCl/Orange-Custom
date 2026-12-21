import { Dice5 } from 'lucide-react';
import type { PendingChoice } from '../shared/types';
import { CHOICE_SKIP_VALUE } from '../shared/types';
import { t } from '../shared/text';

export function GameActions({ label, own, options, enabled, selectedCard, confirmCard, confirmLabel = t('room.ui.value_4'), openCardPicker, openDialogLabel, hint, sendChoice, optional, displayOnly }: {
  label: string;
  own: boolean;
  options: PendingChoice['options'];
  enabled: boolean;
  selectedCard?: string;
  confirmCard?: () => void;
  confirmLabel?: string;
  /** FB-025：卡片专用选择弹窗被「稍后再选」收起后，操作坞用它重新打开。 */
  openCardPicker?: () => void;
  /** FB-149：重新打开那颗按钮的文字——多选窗口（选项不一定都是卡片）写「打开选择」，缺省仍是「选择卡片」。 */
  openDialogLabel?: string;
  /** FB-031：需要点棋盘选方向 / 传送目的地时，操作坞这里补一句提示，免得玩家只盯着按钮。 */
  hint?: string;
  sendChoice: (value: string) => void;
  /** 「玩家选择」设为「可选」：给一枚「不选择」，提交跳过哨兵（引擎据此走「未选择」出口、变量写空值）。 */
  optional?: boolean;
  /** 「展示列表」：这份列表只给本人看、只展示不挑选——选项只列内容，另给一枚「确认」继续后续效果。 */
  displayOnly?: boolean;
}) {
  const hintText = hint ?? (displayOnly ? t('room.ui.display_list_hint') : undefined);
  return <section className={`action-panel ${own ? 'your-action' : ''}`} aria-label={t('room.ui.s230')}>
    <div className="action-heading"><span className="action-indicator">{own ? <Dice5 size={20} /> : '···'}</span>
      <div><small>{own ? t('room.ui.s231') : t('room.ui.s232')}</small><h3 aria-live="polite">{label}</h3></div>
    </div>
    {own && <div className="action-options">
      {confirmCard && <button type="button" className="button primary" disabled={!selectedCard || !enabled} onClick={confirmCard}>{confirmLabel}</button>}
      {openCardPicker && <button type="button" className="button primary" disabled={!enabled} onClick={openCardPicker}>{openDialogLabel ?? t('room.ui.jsx.10')}</button>}
      {displayOnly
        // 「展示列表」：选项只列内容（点不动），另给一枚「确认」——按下提交跳过哨兵，引擎据此继续后续效果。
        ? <><button type="button" className="button primary" disabled={!enabled} onClick={() => sendChoice(CHOICE_SKIP_VALUE)}>{t('room.ui.choice_confirm')}</button>
          {options.map((option) => <button type="button" key={option.value} className="button secondary choice-display-option" disabled
            title={t('room.ui.display_list_hint')}>{option.value === 'move' || option.value === 'roll' ? <Dice5 size={17} /> : null}{option.label}</button>)}</>
        : <>
          {options.map((option) => <button type="button" key={option.value}
            className={`button ${option.primary && !selectedCard ? 'primary' : 'secondary'}`}
            disabled={!enabled} onClick={() => sendChoice(option.value)}>
            {option.value === 'move' || option.value === 'roll' ? <Dice5 size={17} /> : null}{option.label}
          </button>)}
          {optional && <button type="button" className="button secondary choice-skip" disabled={!enabled} onClick={() => sendChoice(CHOICE_SKIP_VALUE)}>{t('room.ui.choice_skip')}</button>}
        </>}
    </div>}
    {own && hintText && <p className="action-hint">{hintText}</p>}
  </section>;
}
