import type { Definition } from '../shared/types';
import { Heart, Orbit, Sun } from 'lucide-react';
// DEV-215（真人 2026-12-17）：七档默认图标挪进 shared/cardTypeDecor.ts 一处（陷阱改 Shovel），
// 卡图、卡面水印、信息行字章三处读同一份表；这里只管「角色／地图／兜底」那三件非卡片图标。
import { CARD_TYPE_ICONS } from '../shared/cardTypeDecor';
// FB-109（真人 2026-11-25 01:21）：这块底的色相从 shared/cardTypePalette.ts 那一份表来，
// 写在 style 上的 `--card-h` 里；深浅三档（卡图这一块 / 卡面四周 / 深色主题）在 CSS 里各取一档。
// `art-*` 那几个类名从此只管标出这是哪一种作品（方便读 DOM 与写用例），不再带颜色——
// 改之前八条 `.art-*` 各写两组 hex、卡面四周又另写一份暖白，同一种类在不同落点深浅互不相干，
// 正是那条反馈说的"区分度不是很高"。
import { cardHueStyle } from '../shared/cardTypePalette';

/** 卡图那一块的身份标记：起步卡一律 starter（DEV-205，青色）、Hyper 一律 hyper（真人："hyper-与具体类型无关一律橙色"），其余按种类／作品类型。 */
function artIdentity(item?: Definition) {
  if (!item) return 'boost';
  return item.kind === 'card' ? (item.starter ? 'starter' : item.hyper ? 'hyper' : item.cardType) : item.kind;
}

export function CardArt({ item, large = false }: { item?: Definition; large?: boolean }) {
  const Icon = item?.kind === 'character' ? Sun : item?.kind === 'map' ? Orbit : item?.kind === 'card' ? CARD_TYPE_ICONS[item.cardType] : Heart;
  return <div className={`card-art art-${artIdentity(item)} ${large ? 'large' : ''}`.trim()} style={cardHueStyle(item)}>
    {item?.image ? <img src={item.image} alt={item.name} /> : <><span className="art-orbit orbit-one" /><span className="art-orbit orbit-two" /><span className="art-star star-one">✦</span><span className="art-star star-two">✧</span><span className="art-dot" /><Icon size={large ? 68 : 38} strokeWidth={1.25} /></>}
  </div>;
}
