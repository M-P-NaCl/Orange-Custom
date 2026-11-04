import type { ComponentPropsWithoutRef } from 'react';
import type { CardDefinition } from '../shared/types';
import { CARD_LABELS } from '../shared/labels';
import { CardArt } from './CardArt';
import { authoredReserveLinks } from '../shared/reserveLinks';

export function HandCard({ card, selected, className, ...props }: ComponentPropsWithoutRef<'button'> & { card: CardDefinition; selected?: boolean }) {
  return <button type="button" className={`hand-card ${className ?? ''} ${selected ? 'selected' : ''}`} {...props}>
    <CardArt item={card} />
    <div><span className="small-label">{CARD_LABELS[card.cardType]} · LV.{card.level}<b>✦ {card.cost}</b></span>
      <h3>{card.name}</h3><p>{authoredReserveLinks(card.description).map(part => typeof part === 'string' ? part : part.label).join('')}</p>
      {selected && <span className="use-card-label">已选中</span>}
    </div>
  </button>;
}
