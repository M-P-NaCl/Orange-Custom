import type { CharacterDefinition } from '../shared/types';
import { displayValue } from '../shared/effectValues';
import { CardArt } from './CardArt';

const roleLabel = { player: '玩家角色', wild: '野怪', boss: 'Boss' };

export function CharacterCard({ character }: { character: CharacterDefinition }) {
  return <div className="character-card">
    <CardArt item={character} />
    <div className="character-card-info">
      <span className="small-label">{roleLabel[character.role]}</span>
      <strong>{character.name}</strong>
      <span className="character-card-stats">HP {character.hp} · ATK {displayValue(character.atk)} · DEF {displayValue(character.def)} · EVD {displayValue(character.evd)} · REC {displayValue(character.rec)}{character.role === 'player' && <> · 手牌上限 {character.handKeep}</>}</span>
      {character.description && <p>{character.description}</p>}
    </div>
  </div>;
}
