import type { Definition } from '../shared/types';
import { Sparkles, Leaf, Swords, Footprints, Gift, Flag, Heart, Orbit, Sun } from 'lucide-react';

export function CardArt({ item, large = false }: { item?: Definition; large?: boolean }) {
  const Icon = item?.kind === 'character' ? Sun : item?.kind === 'map' ? Orbit : item?.kind === 'card' ? ({ boost: Leaf, battle: Swords, trap: Footprints, event: Sparkles, gift: Gift, banner: Flag }[item.cardType]) : Heart;
  return <div className={`card-art art-${item?.kind === 'card' ? item.cardType : item?.kind ?? 'boost'} ${large ? 'large' : ''}`}>
    {item?.image ? <img src={item.image} alt={item.name} /> : <><span className="art-orbit orbit-one" /><span className="art-orbit orbit-two" /><span className="art-star star-one">✦</span><span className="art-star star-two">✧</span><span className="art-dot" /><Icon size={large ? 68 : 38} strokeWidth={1.25} /></>}
  </div>;
}
