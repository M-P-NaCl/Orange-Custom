import type { ComponentPropsWithoutRef } from 'react';
import type { ActiveDefinition, CardDefinition } from '../shared/types';
import { cardTypeLabel } from '../shared/labels';
import { blankHyperBadge, isBlankHyperDefinition } from '../shared/blankHyper';
import { isHiddenCard } from '../shared/hiddenCard';
import { CardArt } from './CardArt';
// FB-109（真人 2026-11-25 01:21）：整张卡面的背景按种类上色（比卡图那一块再浅一档），
// 色相表在 shared/cardTypePalette.ts，深浅在 styles.css 的 `.hand-card` 那一条。
import { cardHueStyle } from '../shared/cardTypePalette';
// DEV-215（真人 2026-12-17）：信息行行首的类型字章＋卡面右下角的默认图标水印。
// 图标读 shared/cardTypeDecor.ts 一处（陷阱改 Shovel）；字章与水印都认**基础类型**，
// 颜色走 `--card-h`（Hyper 橙／起步青照旧覆盖颜色，形状不跟着覆盖）。
import { CARD_TYPE_ICONS } from '../shared/cardTypeDecor';
import { CardTypeIcon } from './CardTypeIcon';
import { CardTags } from './CardTags';
import { FlavorText } from './FlavorText';
import { NameRuby } from './NameRuby';
import { CardText } from './CardText';
// DEV-243（B1）：卡面说明之后单开的一块——这件礼物卡附加的独立主动效果一览（口径见 ActiveFaceBlock）。
import { ActiveFaceBlock } from './ActiveFaceBlock';
// 动态费用（真人 2026-11-19）：卡面那枚星数由 shared/cardCost.ts 一处决定——局内有现算值就用它，
// 局外（工坊实时预览、首页随机作品、卡片选择弹窗）读不到就写「不定」，不拿占位数字冒充费用。
// 真人 2026-11-20 又加一条显示口径：只要这张卡开的是动态费用，这一枚数（不管是具体数字还是「不定」）
// 一律排**斜体**，让人一眼看出它不是卡面那格写死的数（判定同一条：`isDynamicCostCard`，样式是 `.cost-dynamic`）。
import { cardCostText, isDynamicCostCard } from '../shared/cardCost';
import { t } from '../shared/text';

export function HandCard({ card, selected, marker, showFlavor = false, showRuby = false, showTags = false, resolvedCost, generated, actives, onInspectActive, className, ...props }: ComponentPropsWithoutRef<'button'> & {
  card: CardDefinition; selected?: boolean; marker?: string; showFlavor?: boolean;
  /** 作品名注音只在完整卡面上显示（缩略卡面与卡片选择弹窗都不给，口径见 shared/types.ts）。 */
  showRuby?: boolean;
  /** 卡片标签排在卡图正下方，完整卡面都给（手牌「展开」档、工坊实时预览与卡片选择弹窗，DEV-211 起），口径见 CardTags。 */
  showTags?: boolean;
  /**
   * 引擎随视图下发的**此刻费用**（动态费用作品必须由它顶上，见 shared/cardCost.ts 的 cardCostText）。
   * 不传＝这里没有对局状态可读：普通卡照 `cost` 那格显示，动态卡写「不定」。
   */
  resolvedCost?: number;
  /**
   * FB-147（真人 2026-12-21）：这份卡面对应的是**被生成**的卡片实例（「生成卡片」节点发的卡、沙盒放进手牌的那张草稿卡）。
   * 卡面最外层边框改虚线——只有 GameHand 传它；卡片选择弹窗与定义级预览（工坊实时预览等）照旧。
   */
  generated?: boolean;
  /** DEV-243（B1）：这件作品附加的独立主动效果（调用方按 activeIds 解析好后送进来）；有就在卡面说明后单开一块。 */
  actives?: ActiveDefinition[];
  /** DEV-247：卡面那块主动效果一览的每一行长按（右键／键盘 ContextMenu 同一档）打开它的明细；
   *  调用方送（手牌栏等），不送就仍是纯展示。 */
  onInspectActive?: (def: ActiveDefinition) => void;
}) {
  // FB-052：卡组里那张空白 Hyper 卡数值跟着本席位的 Hyper 卡走，但卡面必须看得出来它还没变成成品卡。
  const blankHyper = isBlankHyperDefinition(card);
  // FB-073（真人 2026-11-13 21:55）：场地事件「混乱」期间这张卡只是占位卡面，
  // 那行「类型 · 等级 · 费用」写的是占位值（增益卡 · LV.1 · ✦0），读起来像这张卡真是 0 费用的 1 级增益卡——
  // 真人要的是别显示。整行去掉，卡面另按暗牌处理（虚线框、插图压灰，与 FB-052 那张空白 Hyper 卡一档做法）。
  const hidden = isHiddenCard(card);
  // DEV-215：水印取基础类型的默认图标（有没有卡图都加）；隐藏卡跳过——与 FB-073「别读成真卡」同一档。
  const WatermarkIcon = CARD_TYPE_ICONS[card.cardType];
  return <button type="button" className={`hand-card ${className ?? ''} ${selected ? 'selected' : ''} ${marker ? 'has-marker' : ''} ${blankHyper ? 'is-blank-hyper' : ''} ${hidden ? 'is-hidden-card' : ''} ${generated ? 'is-generated' : ''}`} style={cardHueStyle(card)} {...props}>
    {/* 卡图与贴在它正下方的那一列标签同属左边那一竖条（真人 2026-11-19 01:46 要的位置）；
        宽度仍由 `.hand-card-media` 上那几条规则给（44 / 72 / 75px），标签因此在窄条里截断。 */}
    <span className="hand-card-media">
      <CardArt item={card} />
      {showTags && !hidden && <CardTags tags={card.tags} />}
    </span>
    {/* DEV-215：默认图标水印钉在卡面右下角（88px、很淡、倾斜 -14°、衬在文字下）。
        排在文字列**之前**，文字列仍是 `div:last-child`（`.hand-card>div:last-child` 那条靠它定位）。 */}
    {!hidden && <span className="hand-card-wm" aria-hidden="true"><WatermarkIcon size={88} strokeWidth={1.6} /></span>}
    <div>{!hidden && <span className="small-label"><span className="small-label-type"><CardTypeIcon card={card} />{cardTypeLabel(card)} · LV.{card.level}</span><b>✦ <span className={isDynamicCostCard(card) ? 'cost-dynamic' : undefined}>{cardCostText(card, resolvedCost)}</span></b></span>}
      <h3><NameRuby text={showRuby && !hidden ? card.nameRuby : undefined} />{card.name}</h3><p><CardText text={card.description} /></p>
      {showFlavor && !hidden && <FlavorText text={card.flavorText} />}
      {!hidden && <ActiveFaceBlock actives={actives ?? []} source="gift" onInspect={onInspectActive} />}
      {marker && <span className="hand-card-marker" title={t('room.ui.s239')}>{marker}</span>}
      {blankHyper && <span className="blank-hyper-badge">{blankHyperBadge()}</span>}
      {selected && <span className="use-card-label">{t('room.ui.jsx.19')}</span>}
    </div>
  </button>;
}
