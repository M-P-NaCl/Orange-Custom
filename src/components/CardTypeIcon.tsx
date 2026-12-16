import type { CardType } from '../shared/types';
import { CARD_LABELS } from '../shared/labels';
import { CARD_TYPE_ICONS } from '../shared/cardTypeDecor';
import { cardHueStyle } from '../shared/cardTypePalette';

/**
 * DEV-215（真人 2026-12-17）：信息行行首的**类型字章**——一枚小类型图标，悬停 title＝类型名。
 * 落点四处：HandCard 卡面「类型 · 等级 · 费用」行首、WorkPicker 三种模式的行、房间构筑的
 * `.deck-row` 信息行、卡组预设编辑行。颜色走 `--card-h`（Hyper 橙／起步青照旧覆盖颜色），
 * 字形认基础类型；图标与 CardArt、卡面水印读同一份 shared/cardTypeDecor.ts。
 *
 * 字章自带 `cardHueStyle`：构筑行与选择窗口的行容器本身不挂色相（色相只挂在缩略卡图那一块），
 * 字章得自己带上才读得到覆盖后的色相；卡面那一处容器已挂，重挂同值无妨。
 */
export function CardTypeIcon({ card }: { card: { kind: 'card'; cardType: CardType; hyper?: boolean; starter?: boolean } }) {
  const Icon = CARD_TYPE_ICONS[card.cardType];
  return <span className="card-type-icon" title={CARD_LABELS[card.cardType]} style={cardHueStyle(card)}><Icon size={11} strokeWidth={2} /></span>;
}
