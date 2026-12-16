import type { LucideIcon } from 'lucide-react';
import { Leaf, Swords, Shovel, Sparkles, Gift, Flag, Map as FieldIcon } from 'lucide-react';
import type { CardType } from './types';

/**
 * DEV-215（真人 2026-12-17）：每种卡片类型的**默认图标**只写在这**一处**。
 * 三个落点都读它：卡图那一块的默认图标（components/CardArt.tsx）、卡面右下角的水印
 * （components/HandCard.tsx）、信息行的类型字章（components/CardTypeIcon.tsx）——改一处三处同变。
 *
 * 陷阱卡由 Footprints 改 **Shovel（铲子）**（真人当轮拍板「改成铲子」：挖坑陷阱，与陷阱装饰的
 * 「虚线陷阱环」也搭）；其余六档照旧。图标只认**基础类型**：Hyper 与起步卡仍按自己的 `cardType`
 * 取图标（颜色由 shared/cardTypePalette.ts 的色相表覆盖成橙／青，形状不跟着覆盖）。
 */
export const CARD_TYPE_ICONS: Record<CardType, LucideIcon> = {
  boost: Leaf,
  battle: Swords,
  trap: Shovel,
  event: Sparkles,
  gift: Gift,
  banner: Flag,
  field: FieldIcon,
};

/** 这件作品该按哪一档取图标：卡片按基础 `cardType`；别的作品没有卡片图标（返回 null，落点各自处理）。 */
export function cardDecorType(definition?: { kind: string; cardType?: CardType } | null): CardType | null {
  return definition?.kind === 'card' ? definition.cardType ?? null : null;
}
