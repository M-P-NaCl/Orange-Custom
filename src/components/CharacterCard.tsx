import type { CharacterDefinition } from '../shared/types';
import { displayValue } from '../shared/effectValues';
import { CHARACTER_ROLE_LABELS } from '../shared/labels';
import { CardArt } from './CardArt';

/** `withDescription` is off inside the details dialog, which renders the same text with jump links. */
export function CharacterCard({ character, withDescription = true }: { character: CharacterDefinition; withDescription?: boolean }) {
  return <div className="character-card">
    <CardArt item={character} />
    <div className="character-card-info">
      <span className="small-label">{CHARACTER_ROLE_LABELS[character.role]}</span>
      <strong>{character.name}</strong>
      <span className="character-card-stats">HP {character.hp} · ATK {displayValue(character.atk)} · DEF {displayValue(character.def)} · EVD {displayValue(character.evd)} · REC {displayValue(character.rec)}{character.role === 'player' && <> · 手牌上限 {character.handKeep} · 出卡次数 {character.cardUses}</>}</span>
      {withDescription && character.description && <p>{character.description}</p>}
    </div>
  </div>;
}
