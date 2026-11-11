import type { ComponentPropsWithoutRef } from 'react';
import type { CardDefinition } from '../shared/types';
import { cardTypeLabel } from '../shared/labels';
import { CardArt } from './CardArt';
import { authoredReserveLinks } from '../shared/reserveLinks';
import { t } from '../shared/text';

export function HandCard({ card, selected, marker, className, ...props }: ComponentPropsWithoutRef<'button'> & { card: CardDefinition; selected?: boolean; marker?: string }) {
  return <button type="button" className={`hand-card ${className ?? ''} ${selected ? 'selected' : ''} ${marker ? 'has-marker' : ''}`} {...props}>
    <CardArt item={card} />
    <div><span className="small-label">{cardTypeLabel(card)} · LV.{card.level}<b>✦ {card.cost}</b></span>
      <h3>{card.name}</h3><p>{authoredReserveLinks(card.description).map(part => typeof part === 'string' ? part : part.label).join('')}</p>
      {marker && <span className="hand-card-marker" title={t('room.ui.s239')}>{marker}</span>}
      {selected && <span className="use-card-label">{t('room.ui.jsx.19')}</span>}
    </div>
  </button>;
}
