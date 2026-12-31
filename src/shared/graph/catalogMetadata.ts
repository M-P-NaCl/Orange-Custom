import { tx } from '../text';

// Order is explicit and shared by the library, guide and inventory. These IDs are never saved in graphs.
export const nodeCategories = [
  { id: 'flow.entry', label: tx('node.help.folders_entry') },
  { id: 'flow.branch', label: tx('node.help.folders_if') },
  { id: 'flow.switch', label: tx('convenience.property_config_.67') },
  { id: 'flow.loop', label: tx('node.help.folders_repeat') },
  { id: 'values.constant', label: tx('node.help.folders_literal') },
  { id: 'values.number', label: tx('node.help.folders_binary') },
  { id: 'values.logic', label: tx('node.help.folders_not') },
  { id: 'values.optional', label: tx('node.help.folders_exists') },
  { id: 'values.text', label: tx('catalog.text_folder') },
  { id: 'variables.variable', label: tx('node.help.folders_capture') },
  { id: 'variables.record', label: tx('node.help.folders_record') },
  { id: 'lists.create', label: tx('node.help.folders_list') },
  { id: 'lists.query', label: tx('node.help.folders_collection_general') },
  { id: 'lists.property', label: tx('convenience.property_config_') },
  { id: 'lists.callback', label: tx('node.help.folders_collection') },
  { id: 'lists.organize', label: tx('convenience.property_config_.78') },
  { id: 'objects.context', label: tx('node.help.folders_context') },
  { id: 'objects.property', label: tx('node.help.folders_properties') },
  { id: 'objects.type', label: tx('node.help.folders_cast') },
  { id: 'objects.unit', label: tx('convenience.hand_options_.12') },
  { id: 'objects.position', label: tx('convenience.hand_options_.16') },
  { id: 'subgraphs.call', label: tx('node.help.folders_call') },
  { id: 'subgraphs.local', label: tx('workshop.value_5.3') },
  { id: 'subgraphs.template', label: tx('subgraph.template_library') },
  { id: 'random.random', label: tx('node.help.folders_random') },
  { id: 'random.dice', label: tx('node.help.folders_roll_die') },
  { id: 'random.choice', label: tx('node.help.folders_choose') },
  { id: 'game.life', label: tx('node.help.enrich_node_definition_.8') },
  { id: 'game.battle', label: tx('node.help.category_battle') },
  { id: 'game.turn', label: tx('node.help.category_turn') },
  { id: 'game.panel', label: tx('node.help.enrich_node_definition_.6') },
  // FB-143（真人 2026-12-16）：「清除场地」单独一个末级目录——照「伤害调整」（passive.damage）与「随从」两族的先例。
  { id: 'game.field', label: tx('node.help.category_field') },
  { id: 'cards.handQuery', label: tx('convenience.hand_options_') },
  { id: 'cards.handAction', label: tx('node.help.enrich_node_definition_.5') },
  { id: 'cards.deckQuery', label: tx('convenience.property_config_.6') },
  { id: 'cards.deckAction', label: tx('node.help.enrich_node_definition_.4') },
  { id: 'globals.query', label: tx('global.query_category') },
  { id: 'globals.action', label: tx('global.action_category') },
  // FB-138（真人 2026-12-14）：「随从」单独一个大类——查询与操作两档，照「全局效果」那族的先例。
  { id: 'followers.query', label: tx('follower.query_category') },
  { id: 'followers.action', label: tx('follower.action_category') },
  { id: 'reserves.query', label: tx('convenience.reserve_notes_.2') },
  { id: 'reserves.action', label: tx('node.help.enrich_node_definition_.3') },
  { id: 'passive.stat', label: tx('node.help.enrich_node_definition_') },
  { id: 'passive.dice', label: tx('node.help.enrich_node_definition_.2') },
  { id: 'passive.card', label: tx('node.help.category_card_use') },
  // FB-131：「伤害调整」单独一类（调的不是那七项属性，与属性 / 骰子 / 使用卡片三族都不是一回事）。
  { id: 'passive.damage', label: tx('node.help.category_damage') },
  { id: 'actives.action', label: tx('active.kind') },
  { id: 'presentation', label: tx('node.help.category_notice') },
  { id: 'debug.log', label: tx('node.help.enrich_node_definition_.7') },
  { id: 'canvas', label: tx('node.help.folders_reroute') },
] as const;
export type NodeCategoryId = typeof nodeCategories[number]['id'];
export type NodeIdentity = 'node' | 'automatic' | 'compatibility' | 'return' | 'passive';
export interface NodeMetadata { type: string; categoryId: NodeCategoryId; identity: NodeIdentity }

const groupedTypes: Record<NodeCategoryId, readonly string[]> = {
  'flow.entry': ['entry', 'return'],
  'flow.branch': ['if', 'kit:nonempty', 'kit:whenPresent'],
  'flow.switch': ['kit:rangeSwitch', 'kit:enumSwitch'],
  'flow.loop': ['repeat', 'while', 'forEach'],
  'values.constant': ['literal'],
  'values.number': ['binary', 'kit:clamp', 'kit:safeDivide', 'kit:toFinite', 'kit:scale', 'kit:shortfall'],
  'values.logic': ['not', 'kit:inRange'],
  'values.optional': ['exists', 'unwrap', 'coalesce'],
  'values.text': [],
  'variables.variable': ['capture', 'variable', 'setVariable', 'kit:increment', 'kit:counter', 'kit:firstTime'],
  'variables.record': ['record', 'field', 'updateField'],
  'lists.create': ['list'],
  'lists.query': ['collection'],
  'lists.property': ['kit:filterProperty', 'kit:sortProperty', 'kit:extremeProperty', 'kit:aggregateProperty', 'kit:uniqueProperty'],
  'lists.callback': ['kit:quantify', 'kit:partition'],
  'lists.organize': ['kit:exclude', 'kit:slice', 'kit:insert'],
  'objects.context': ['context', 'lookup'],
  'objects.property': ['properties', 'property'],
  'objects.type': ['cast'],
  'objects.unit': ['kit:unitKind', 'kit:opponent', 'kit:health', 'kit:compareUnits'],
  'objects.position': ['kit:otherPlayers', 'kit:samePanel', 'selectArea'],
  'subgraphs.call': ['call'],
  'subgraphs.local': [],
  'subgraphs.template': [],
  'random.random': ['random', 'kit:randomItem', 'kit:weightedChoice', 'kit:chance'],
  'random.dice': ['rollDie', 'kit:rollMany'],
  'random.choice': ['choose', 'chooseMany', 'choosePublic', 'choosePublicMany', 'displayList', 'kit:chooseOrOnly'],
  // DEV-295（真人 2026-12-31）：「目标检测/升级」升的是等级（角色属性），与生命／属性那族同目录。
  'game.life': ['action:damage', 'action:heal', 'action:change', 'action:adjustStatTimed', 'action:knockOut', 'action:revive', 'action:normaCheck'],
  'game.battle': ['action:battle', 'action:endBattle'],
  'game.turn': ['action:endTurn', 'action:extraTurn'],
  'game.panel': ['action:move', 'action:panel'],
  'game.field': ['action:clearField'],
  'cards.handQuery': ['kit:filterHand', 'kit:countHand', 'kit:hasCard'],
  'cards.handAction': ['action:draw', 'action:discard', 'action:giveCard', 'action:transferCard', 'action:discardCard', 'action:setMarker', 'action:useCard'],
  'actives.action': ['action:useActive', 'action:setActiveUses', 'action:setActiveCooldown', 'action:setActiveUsable', 'action:activeUses', 'action:activeCooldown', 'action:activeUsable'],
  'cards.deckQuery': ['kit:deckTop', 'kit:discardTop'],
  'cards.deckAction': ['action:deckToHand', 'action:deckToDiscard', 'action:addToDeck', 'action:shuffleDeck'],
  'globals.query': ['kit:globalInstances', 'kit:globalLayers'],
  'globals.action': ['action:grantGlobal', 'action:endGlobal', 'action:consumeGlobal'],
  'followers.query': ['getFollower'],
  'followers.action': ['action:grantFollower', 'action:swapFollower', 'action:loseFollower'],
  'reserves.query': ['kit:reserveLayers', 'kit:hasReserve', 'kit:reserveInstances', 'kit:reserveTime', 'kit:reserveBonus'],
  'reserves.action': ['action:grantReserve', 'action:endReserve', 'action:consumeReserve', 'action:endReserveInstance', 'action:consumeReserveInstance'],
  'passive.stat': ['action:passiveModifier', 'action:fixStat'],
  'passive.dice': ['action:restrictDiceFaces'],
  'passive.card': ['action:restrictCardUse', 'action:adjustCardCost'],
  'passive.damage': ['action:adjustDamage'],
  // DEV-141（FB-121）：「展示特效」与这两颗同属「只往外发布、不改结算」那一目录。
  // DEV-228：「自定义特效」同档收进同一目录（演出与提示第四颗）。
  'presentation': ['action:notice', 'action:playMusic', 'action:showEffect', 'action:customEffect'],
  'debug.log': ['action:log'],
  'canvas': ['reroute', 'comment'],
};
const passiveTypes = new Set(['action:passiveModifier', 'action:restrictDiceFaces', 'action:restrictCardUse', 'action:adjustCardCost', 'action:fixStat', 'action:adjustDamage']);
export const nodeMetadata: NodeMetadata[] = nodeCategories.flatMap(category => groupedTypes[category.id].map(type => ({
  type, categoryId: category.id, identity: type === 'entry' ? 'automatic' : type === 'return' ? 'return' : passiveTypes.has(type) ? 'passive' : 'node',
})));
const byType = new Map(nodeMetadata.map(item => [item.type, item]));
if (byType.size !== nodeMetadata.length) throw new Error('Duplicate node metadata type');

export function metadataFor(type: string): NodeMetadata {
  const metadata = byType.get(type);
  if (!metadata) throw new Error(`Missing node metadata: ${type}`);
  return metadata;
}
export function categoryLabel(id: NodeCategoryId): string {
  const category = nodeCategories.find(item => item.id === id);
  if (!category) throw new Error(`Missing node category: ${id}`);
  return category.label;
}
export function nodeCategory(type: string) {
  const { categoryId } = metadataFor(type);
  return { categoryId, category: categoryLabel(categoryId) };
}
export function compareCategories(a: { categoryId: NodeCategoryId }, b: { categoryId: NodeCategoryId }): number {
  return nodeCategories.findIndex(item => item.id === a.categoryId) - nodeCategories.findIndex(item => item.id === b.categoryId);
}
export function nodeLibraryVisible(type: string, kind?: string): boolean {
  const identity = metadataFor(type).identity;
  return identity !== 'automatic' && identity !== 'compatibility' && (identity !== 'return' || kind === 'function' || kind === 'procedure') && (identity !== 'passive' || kind === 'passive');
}
