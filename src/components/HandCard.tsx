import type { ComponentPropsWithoutRef } from 'react';
import type { CardDefinition } from '../shared/types';
import { cardTypeLabel } from '../shared/labels';
import { blankHyperBadge, isBlankHyperDefinition } from '../shared/blankHyper';
import { isHiddenCard } from '../shared/hiddenCard';
import { CardArt } from './CardArt';
import { FlavorText } from './FlavorText';
import { NameRuby } from './NameRuby';
import { authoredReserveLinks } from '../shared/reserveLinks';
import { t } from '../shared/text';

export function HandCard({ card, selected, marker, showFlavor = false, showRuby = false, className, ...props }: ComponentPropsWithoutRef<'button'> & {
  card: CardDefinition; selected?: boolean; marker?: string; showFlavor?: boolean;
  /** 作品名注音只在完整卡面上显示（缩略卡面与卡片选择弹窗都不给，口径见 shared/types.ts）。 */
  showRuby?: boolean;
}) {
  // FB-052：卡组里那张空白 Hyper 卡数值跟着本席位的 Hyper 卡走，但卡面必须看得出来它还没变成成品卡。
  const blankHyper = isBlankHyperDefinition(card);
  // FB-073（真人 2026-11-13 21:55）：场地事件「混乱」期间这张卡只是占位卡面，
  // 那行「类型 · 等级 · 费用」写的是占位值（增益卡 · LV.1 · ✦0），读起来像这张卡真是 0 费用的 1 级增益卡——
  // 真人要的是别显示。整行去掉，卡面另按暗牌处理（虚线框、插图压灰，与 FB-052 那张空白 Hyper 卡一档做法）。
  const hidden = isHiddenCard(card);
  return <button type="button" className={`hand-card ${className ?? ''} ${selected ? 'selected' : ''} ${marker ? 'has-marker' : ''} ${blankHyper ? 'is-blank-hyper' : ''} ${hidden ? 'is-hidden-card' : ''}`} {...props}>
    <CardArt item={card} />
    <div>{!hidden && <span className="small-label">{cardTypeLabel(card)} · LV.{card.level}<b>✦ {card.cost}</b></span>}
      <h3><NameRuby text={showRuby && !hidden ? card.nameRuby : undefined} />{card.name}</h3><p>{authoredReserveLinks(card.description).map(part => typeof part === 'string' ? part : part.label).join('')}</p>
      {showFlavor && !hidden && <FlavorText text={card.flavorText} />}
      {marker && <span className="hand-card-marker" title={t('room.ui.s239')}>{marker}</span>}
      {blankHyper && <span className="blank-hyper-badge">{blankHyperBadge()}</span>}
      {selected && <span className="use-card-label">{t('room.ui.jsx.19')}</span>}
    </div>
  </button>;
}
