import type { NodeDefinition } from './types';
import { t } from '../text';

// Shared by the inspector and guide; folders never affect saved node identifiers.
const descriptions: Record<string, string> = {
  entry: t('node.help.descriptions_entry'),
  return: t('node.help.descriptions_return'),
  if: t('node.help.descriptions_if'),
  repeat: t('node.help.descriptions_repeat'),
  while: t('node.help.descriptions_while'),
  forEach: t('node.help.descriptions_for_each'),
  literal: t('node.help.descriptions_literal'),
  context: t('node.help.descriptions_context'),
  property: t('node.help.descriptions_property'),
  lookup: t('node.help.descriptions_lookup'),
  cast: t('node.help.descriptions_cast'),
  exists: t('node.help.descriptions_exists'),
  coalesce: t('node.help.descriptions_coalesce'),
  binary: t('node.help.descriptions_binary'),
  not: t('node.help.descriptions_not'),
  capture: t('node.help.descriptions_capture'),
  random: t('node.help.descriptions_random'),
  rollDie: t('node.help.descriptions_roll_die'),
  choose: t('node.help.descriptions_choose'),
  // FB-057：「公开列表」——列表全员可见、由指定的那个人选；不接选择者就是纯展示。
  choosePublic: t('node.help.desc_choose_public'),
  record: t('node.help.descriptions_record'),
  field: t('node.help.descriptions_field'),
  updateField: t('node.help.descriptions_update_field'),
  list: t('node.help.descriptions_list'),
  collection: t('node.help.descriptions_collection'),
  call: t('node.help.descriptions_call'),
  reroute: t('node.help.descriptions_reroute'),
  comment: t('node.help.descriptions_comment'),
  'action:damage': t('node.help.descriptions_'),
  'action:heal': t('node.help.descriptions_.2'),
  'action:change': t('node.help.descriptions_.3'),
  'action:draw': t('node.help.descriptions_.4'),
  'action:discard': t('node.help.descriptions_.5'),
  'action:giveCard': t('node.help.descriptions_.6'),
  'action:transferCard': t('node.help.descriptions_.7'),
  'action:discardCard': t('node.help.descriptions_.8'),
  'action:move': t('node.help.descriptions_.9'),
  'action:battle': t('node.help.descriptions_.10'),
  'action:knockOut': t('node.help.descriptions_.11'),
  'action:revive': t('node.help.descriptions_.12'),
  'action:panel': t('node.help.descriptions_.13'),
  'action:grantReserve': t('node.help.descriptions_.14'),
  'action:endReserve': t('node.help.descriptions_.15'),
  'action:consumeReserve': t('node.help.descriptions_.16'),
  'action:endReserveInstance': t('node.help.descriptions_.17'),
  'action:consumeReserveInstance': t('node.help.descriptions_.18'),
  'action:passiveModifier': t('node.help.descriptions_.19'),
  // FB-056：两条「使用卡片」常驻节点。措辞按 FB-024 的教训压到最短——这份目录要整份塞进 AI 提示词，有体积上限。
  'action:restrictCardUse': t('node.help.desc_restrict_card_use'),
  'action:adjustCardCost': t('node.help.desc_adjust_card_cost'),
  // FB-058：常驻「属性固定」——只在常驻图里把一项属性钉死，结算排在属性修正之后。
  'action:fixStat': t('node.help.desc_fix_stat'),
  'action:log': t('node.help.descriptions_.20'),
  // FB-032：纯演出节点。措辞保持短句——AI 生成文档的目录要装进提示词，有体积上限。
  'action:notice': t('node.help.descriptions_.21'),
  // FB-066（真人 11-13 01:19）：泛用的限时属性调整（内部走引擎自带的储备，见 shared/statTuning.ts）。
  'action:adjustStatTimed': t('node.help.descriptions_adjust_stat_timed'),
  // DEV-73（真人 11-19）：两条「中止当前流程」的节点。都不当场生效，正在处理的效果先结算完。
  'action:endBattle': t('node.help.desc_end_battle'),
  'action:endTurn': t('node.help.desc_end_turn'),
};
const folders: Record<string, string> = {
  entry: t('node.help.folders_entry'), return: t('node.help.folders_entry'), if: t('node.help.folders_if'), repeat: t('node.help.folders_repeat'), while: t('node.help.folders_repeat'), forEach: t('node.help.folders_repeat'),
  literal: t('node.help.folders_literal'), binary: t('node.help.folders_binary'), not: t('node.help.folders_not'),
  exists: t('node.help.folders_exists'), unwrap: t('node.help.folders_exists'), coalesce: t('node.help.folders_exists'),
  context: t('node.help.folders_context'), lookup: t('node.help.folders_context'), cast: t('node.help.folders_cast'), properties: t('node.help.folders_properties'), property: t('node.help.folders_properties'),
  capture: t('node.help.folders_capture'), variable: t('node.help.folders_capture'), setVariable: t('node.help.folders_capture'),
  record: t('node.help.folders_record'), field: t('node.help.folders_record'), updateField: t('node.help.folders_record'),
  list: t('node.help.folders_list'), collection: t('node.help.folders_collection'), random: t('node.help.folders_random'), rollDie: t('node.help.folders_roll_die'), choose: t('node.help.folders_choose'), choosePublic: t('node.help.folders_choose'),
  call: t('node.help.folders_call'), reroute: t('node.help.folders_reroute'), comment: t('node.help.folders_comment'),
};
export function enrichNodeDefinition(spec: NodeDefinition): void {
  spec.description = descriptions[spec.type] ?? spec.description;
  spec.category = folders[spec.type] ?? spec.category;
  if (spec.type.startsWith('action:')) {
    const op = spec.type.slice(7);
    // FB-024：常驻专用节点独立大类，不与执行节点混排。
    spec.category = op === 'passiveModifier' ? t('node.help.enrich_node_definition_') : op === 'restrictDiceFaces' ? t('node.help.enrich_node_definition_.2') : op === 'fixStat' ? t('node.help.category_stat_fix') : op === 'restrictCardUse' || op === 'adjustCardCost' ? t('node.help.category_card_use') : /Reserve/.test(op) ? t('node.help.enrich_node_definition_.3') : ['deckToHand', 'deckToDiscard', 'addToDeck', 'shuffleDeck'].includes(op) ? t('node.help.enrich_node_definition_.4') : ['draw','discard','giveCard','transferCard','discardCard','useCard','setMarker'].includes(op) ? t('node.help.enrich_node_definition_.5') : ['move','panel'].includes(op) ? t('node.help.enrich_node_definition_.6') : op === 'log' || op === 'notice' ? t('node.help.enrich_node_definition_.7') : t('node.help.enrich_node_definition_.8');
  }
}
