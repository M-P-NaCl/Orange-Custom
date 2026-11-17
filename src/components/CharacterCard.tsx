import type { CharacterDefinition } from '../shared/types';
import { t, tp } from '../shared/text';
import { displayValue } from '../shared/effectValues';
import { CHARACTER_ROLE_LABELS } from '../shared/labels';
import { CardArt } from './CardArt';
import { FlavorText } from './FlavorText';

/** `withDescription` is off inside the details dialog, which renders the same text with jump links. */
export function CharacterCard({ character, withDescription = true, showFlavor = false }: {
  character: CharacterDefinition; withDescription?: boolean; showFlavor?: boolean;
}) {
  return <div className="character-card">
    <CardArt item={character} />
    <div className="character-card-info">
      <span className="small-label">{CHARACTER_ROLE_LABELS[character.role]}</span>
      <strong>{character.name}</strong>
      <span className="character-card-stats">HP {character.hp} · ATK {displayValue(character.atk)} · DEF {displayValue(character.def)} · EVD {displayValue(character.evd)} · REC {displayValue(character.rec)}{character.role === 'player' && <>{t('room.ui.jsxp.29', { p0: tp(character.handKeep), p1: tp(character.cardUses) })}</>}</span>
      {withDescription && character.description && <p>{character.description}</p>}
      {showFlavor && <FlavorText text={character.flavorText} />}
    </div>
  </div>;
}
