import type { ActiveDefinition, CharacterDefinition } from '../shared/types';
import { t, tp } from '../shared/text';
import { displayValue } from '../shared/effectValues';
import { CHARACTER_ROLE_LABELS } from '../shared/labels';
import { CardArt } from './CardArt';
// DEV-216（真人 2026-12-17）：角色卡面的标签——与卡片卡面同一档（卡图正下方那一竖条，口径见 CardTags）。
import { CardTags } from './CardTags';
import { FlavorText } from './FlavorText';
import { NameRuby } from './NameRuby';
import { CardText } from './CardText';
// DEV-243（B1）：角色卡面说明之后单开的一块——这个角色附加的独立主动效果一览（口径见 ActiveFaceBlock）。
import { ActiveFaceBlock } from './ActiveFaceBlock';

/** `withDescription` is off inside the details dialog, which renders the same text with jump links. */
export function CharacterCard({ character, withDescription = true, showFlavor = false, showRuby = false, showTags = false, actives, onInspectActive }: {
  character: CharacterDefinition; withDescription?: boolean; showFlavor?: boolean;
  /** 作品名注音：完整卡面才给。明细里嵌的这一份不给——那边标题上方已经有同一行注音了。 */
  showRuby?: boolean;
  /**
   * 标签排在卡图正下方（DEV-216，真人 2026-12-17）：与卡片卡面同一档，给两处预览——
   * 工坊「作品属性」的角色实时预览与等待室「你的角色」那张角色卡。作品明细与随从明细里
   * 嵌的那两份照旧不给（明细上方本来就有一排标签胶囊，与 `showRuby` 同一档）。
   */
  showTags?: boolean;
  /** DEV-243（B1）：这个角色附加的独立主动效果（调用方按 activeIds 解析好后送进来）；有就在卡面说明后单开一块。 */
  actives?: ActiveDefinition[];
  /** DEV-247：卡面那块主动效果一览的每一行长按（右键／键盘 ContextMenu 同一档）打开它的明细；
   *  调用方送（等待室「你的角色」那处），不送就仍是纯展示。 */
  onInspectActive?: (def: ActiveDefinition) => void;
}) {
  return <div className="character-card">
    {/* DEV-216：角色卡图与正下方那列标签同属左边那一竖条（与 HandCard 的 `.hand-card-media` 同一档；
        宽度仍由 `.character-card` 网格的第一列 76px 给，标签因此在窄条里截断）。 */}
    <span className="character-card-media">
      <CardArt item={character} />
      {showTags && <CardTags tags={character.tags} />}
    </span>
    <div className="character-card-info">
      <span className="small-label">{CHARACTER_ROLE_LABELS[character.role]}</span>
      <strong><NameRuby text={showRuby ? character.nameRuby : undefined} />{character.name}</strong>
      <span className="character-card-stats">HP {character.hp} · ATK {displayValue(character.atk)} · DEF {displayValue(character.def)} · EVD {displayValue(character.evd)} · REC {displayValue(character.rec)}{character.role === 'player' && <>{t('room.ui.jsxp.29', { p0: tp(character.handKeep), p1: tp(character.cardUses) })}</>}</span>
      {withDescription && character.description && <p><CardText text={character.description} /></p>}
      {showFlavor && <FlavorText text={character.flavorText} />}
      <ActiveFaceBlock actives={actives ?? []} source="character" onInspect={onInspectActive} />
    </div>
  </div>;
}
