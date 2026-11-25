import type { ComponentPropsWithoutRef } from 'react';
import type { CardDefinition } from '../shared/types';
import { cardTypeLabel } from '../shared/labels';
import { blankHyperBadge, isBlankHyperDefinition } from '../shared/blankHyper';
import { isHiddenCard } from '../shared/hiddenCard';
import { CardArt } from './CardArt';
// FB-109（真人 2026-11-25 01:21）：整张卡面的背景按种类上色（比卡图那一块再浅一档），
// 色相表在 shared/cardTypePalette.ts，深浅在 styles.css 的 `.hand-card` 那一条。
import { cardHueStyle } from '../shared/cardTypePalette';
import { CardTags } from './CardTags';
import { FlavorText } from './FlavorText';
import { NameRuby } from './NameRuby';
import { authoredReserveLinks } from '../shared/reserveLinks';
// 动态费用（真人 2026-11-19）：卡面那枚星数由 shared/cardCost.ts 一处决定——局内有现算值就用它，
// 局外（工坊实时预览、首页随机作品、卡片选择弹窗）读不到就写「不定」，不拿占位数字冒充费用。
// 真人 2026-11-20 又加一条显示口径：只要这张卡开的是动态费用，这一枚数（不管是具体数字还是「不定」）
// 一律排**斜体**，让人一眼看出它不是卡面那格写死的数（判定同一条：`isDynamicCostCard`，样式是 `.cost-dynamic`）。
import { cardCostText, isDynamicCostCard } from '../shared/cardCost';
import { t } from '../shared/text';

export function HandCard({ card, selected, marker, showFlavor = false, showRuby = false, showTags = false, resolvedCost, className, ...props }: ComponentPropsWithoutRef<'button'> & {
  card: CardDefinition; selected?: boolean; marker?: string; showFlavor?: boolean;
  /** 作品名注音只在完整卡面上显示（缩略卡面与卡片选择弹窗都不给，口径见 shared/types.ts）。 */
  showRuby?: boolean;
  /** 卡片标签排在卡图正下方，也只有完整卡面给（手牌「展开」档与工坊实时预览），口径见 CardTags。 */
  showTags?: boolean;
  /**
   * 引擎随视图下发的**此刻费用**（动态费用作品必须由它顶上，见 shared/cardCost.ts 的 cardCostText）。
   * 不传＝这里没有对局状态可读：普通卡照 `cost` 那格显示，动态卡写「不定」。
   */
  resolvedCost?: number;
}) {
  // FB-052：卡组里那张空白 Hyper 卡数值跟着本席位的 Hyper 卡走，但卡面必须看得出来它还没变成成品卡。
  const blankHyper = isBlankHyperDefinition(card);
  // FB-073（真人 2026-11-13 21:55）：场地事件「混乱」期间这张卡只是占位卡面，
  // 那行「类型 · 等级 · 费用」写的是占位值（增益卡 · LV.1 · ✦0），读起来像这张卡真是 0 费用的 1 级增益卡——
  // 真人要的是别显示。整行去掉，卡面另按暗牌处理（虚线框、插图压灰，与 FB-052 那张空白 Hyper 卡一档做法）。
  const hidden = isHiddenCard(card);
  return <button type="button" className={`hand-card ${className ?? ''} ${selected ? 'selected' : ''} ${marker ? 'has-marker' : ''} ${blankHyper ? 'is-blank-hyper' : ''} ${hidden ? 'is-hidden-card' : ''}`} style={cardHueStyle(card)} {...props}>
    {/* 卡图与贴在它正下方的那一列标签同属左边那一竖条（真人 2026-11-19 01:46 要的位置）；
        宽度仍由 `.hand-card-media` 上那几条规则给（44 / 72 / 75px），标签因此在窄条里截断。 */}
    <span className="hand-card-media">
      <CardArt item={card} />
      {showTags && !hidden && <CardTags tags={card.tags} />}
    </span>
    <div>{!hidden && <span className="small-label">{cardTypeLabel(card)} · LV.{card.level}<b>✦ <span className={isDynamicCostCard(card) ? 'cost-dynamic' : undefined}>{cardCostText(card, resolvedCost)}</span></b></span>}
      <h3><NameRuby text={showRuby && !hidden ? card.nameRuby : undefined} />{card.name}</h3><p>{authoredReserveLinks(card.description).map(part => typeof part === 'string' ? part : part.label).join('')}</p>
      {showFlavor && !hidden && <FlavorText text={card.flavorText} />}
      {marker && <span className="hand-card-marker" title={t('room.ui.s239')}>{marker}</span>}
      {blankHyper && <span className="blank-hyper-badge">{blankHyperBadge()}</span>}
      {selected && <span className="use-card-label">{t('room.ui.jsx.19')}</span>}
    </div>
  </button>;
}
