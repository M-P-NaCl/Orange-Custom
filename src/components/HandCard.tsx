import type { ComponentPropsWithoutRef } from 'react';
import type { CardDefinition } from '../shared/types';
import { cardTypeLabel } from '../shared/labels';
import { blankHyperBadge, isBlankHyperDefinition } from '../shared/blankHyper';
import { CardArt } from './CardArt';
import { authoredReserveLinks } from '../shared/reserveLinks';
import { t } from '../shared/text';

export function HandCard({ card, selected, marker, className, ...props }: ComponentPropsWithoutRef<'button'> & { card: CardDefinition; selected?: boolean; marker?: string }) {
  // FB-052：卡组里那张空白 Hyper 卡数值跟着本席位的 Hyper 卡走，但卡面必须看得出来它还没变成成品卡。
  const blankHyper = isBlankHyperDefinition(card);
  return <button type="button" className={`hand-card ${className ?? ''} ${selected ? 'selected' : ''} ${marker ? 'has-marker' : ''} ${blankHyper ? 'is-blank-hyper' : ''}`} {...props}>
    <CardArt item={card} />
    <div><span className="small-label">{cardTypeLabel(card)} · LV.{card.level}<b>✦ {card.cost}</b></span>
      <h3>{card.name}</h3><p>{authoredReserveLinks(card.description).map(part => typeof part === 'string' ? part : part.label).join('')}</p>
      {marker && <span className="hand-card-marker" title={t('room.ui.s239')}>{marker}</span>}
      {blankHyper && <span className="blank-hyper-badge">{blankHyperBadge()}</span>}
      {selected && <span className="use-card-label">{t('room.ui.jsx.19')}</span>}
    </div>
  </button>;
}
