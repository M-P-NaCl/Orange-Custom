import { DEFAULT_REGION, regionPorts } from '../regions';
import { enrichNodeDefinition } from './nodeHelp';
import { tx } from '../text';
import { nodeCategory } from './catalogMetadata';
import { convenienceNodes, variableKits, propertyKits, predicateKits } from './convenience';
import { referenceSignature, sharedSubgraphId } from './sharedSubgraphs';
import { HOOK_LABELS, PANEL_LABELS, STAT_LABELS, EVENT_FIELD_LABELS, DAMAGE_DIRECTION_LABELS, DAMAGE_SCOPES } from '../labels';
// 2026-12-09：「常驻属性修正」的运算清单与「伤害调整」同源（statRules 是口径来源）。
import { STAT_OPERATORS, type StatOperator } from '../statRules';
import { contexts, effectEventParameters, effectContextLabel } from '../effectContext';
import type { EffectGraph, EffectGraphDocument, GraphNode, GraphPort, NodeDefinition, ObjectKind, TypeDescriptor } from './types';
import { t, objectLabels, valueType, requiredType, constantType, constantValueTypes, constantDefault } from './types';
import { displayValue } from '../effectValues';
// DEV-153：端口跟着「落点钉死画面中央」与「读文本的种类」两条口径走，清单只在 effectFlashes.ts 一份。
import { FLASH_TEXT_KINDS, flashAnchorForced } from '../effectFlashes';
// DEV-228 重设计：「自定义特效」的参数数量上限只在 customEffectRuntime.ts 一份。
import { CUSTOM_EFFECT_LIMITS } from '../customEffectRuntime';
import type { EffectFlashKind, Value } from '../types';

export const port = (id: string, label: string, type: TypeDescriptor, value?: GraphPort['default']): GraphPort => ({ id, label, type, ...(value !== undefined ? { default: value } : {}) });
const execIn = port('in', tx('node.exec_in_in'), t.exec), next = port('next', tx('node.exec_in_next'), t.exec), result = (type = t.any) => port('value', tx('node.exec_in_value'), type);
const unit = t.object('unit'), player = t.object('player');
export interface ObjectProperty { id: string; label: string; type: TypeDescriptor }
const props = (items: [string, string, TypeDescriptor][]): ObjectProperty[] => items.map(([id, label, type]) => ({ id, label, type }));
const identity: [string, string, TypeDescriptor][] = [['id', 'ID', t.text], ['name', tx('node.identity_name'), t.text]];
const unitProperties: [string, string, TypeDescriptor][] = [
  ...identity, ['hp', tx('node.unit_properties_hp'), t.number], ['maxHp', tx('node.unit_properties_max_hp'), t.finite], ['handKeep', STAT_LABELS.handKeep, t.finite], ['stars', tx('node.unit_properties_stars'), t.number],
  ...(['atk', 'def', 'evd', 'rec', 'move'] as const).map(key => [key, STAT_LABELS[key], t.number] as [string, string, TypeDescriptor]),
  ...(['atk', 'def', 'evd', 'rec'] as const).map(key => [`base_${key}`, tx('enginegraph.11124', { p0: STAT_LABELS[key] }), t.number] as [string, string, TypeDescriptor]),
  ['character', tx('node.unit_properties_character'), t.object('character')], ['reserves', tx('node.unit_properties_reserves'), t.list(t.object('reserve'))], ['actives', tx('node.unit_properties_actives'), t.list(t.object('active'))],
];
// Unit, player and npc are one merged creature type: every creature reference exposes the same ports,
// fields that do not apply to the actual kind read as null, and the isPlayer / isWild / boss flags mark the difference.
const creatureProperties: [string, string, TypeDescriptor][] = [
  ...unitProperties,
  ['level', tx('node.creature_properties_level'), t.finite], ['wins', tx('node.creature_properties_wins'), t.finite], ['norma', 'Norma', { kind: 'enum', values: ['stars', 'wins'] }], ['ko', tx('node.creature_properties_ko'), t.boolean], ['recovery', tx('node.creature_properties_recovery'), t.number], ['position', tx('node.creature_properties_position'), t.object('panel')], ['home', tx('node.creature_properties_home'), t.object('panel')], ['hand', tx('node.creature_properties_hand'), t.list(t.object('card'))], ['seat', tx('node.creature_properties_seat'), t.finite], ['turns', tx('node.creature_properties_turns'), t.finite], ['usedCard', tx('node.creature_properties_used_card'), t.boolean], ['cardsPlayed', tx('node.creature_properties_cards_played'), t.finite], ['cardUses', tx('node.creature_properties_card_uses'), t.finite],
  ['boss', tx('node.creature_properties_boss'), t.boolean], ['defeats', tx('node.creature_properties_defeats'), t.finite],
  ['isPlayer', tx('node.creature_properties_is_player'), t.boolean], ['isWild', tx('node.creature_properties_is_wild'), t.boolean],
];
export const objectProperties: Record<ObjectKind, ObjectProperty[]> = {
  unit: props(creatureProperties),
  player: props(creatureProperties),
  npc: props(creatureProperties),
  // FB-138：随从实例的属性面——角色信息＋生命＋四属性＋状态＋ko/恢复，外加主人、位置（跟随主人）与它自己的储备。
  // 没有手牌 / 星星 / 等级 / 席位（那些是玩家本体的事；共用手牌那条口径读的是主人的手牌）。
  follower: props([...identity, ['hp', tx('node.unit_properties_hp'), t.number], ['maxHp', tx('node.unit_properties_max_hp'), t.finite], ...(['atk', 'def', 'evd', 'rec'] as const).map(key => [key, STAT_LABELS[key], t.number] as [string, string, TypeDescriptor]), ['character', tx('node.unit_properties_character'), t.object('character')], ['reserves', tx('node.unit_properties_reserves'), t.list(t.object('reserve'))], ['ko', tx('node.creature_properties_ko'), t.boolean], ['recovery', tx('node.creature_properties_recovery'), t.number], ['owner', tx('node.object_properties_owner'), player], ['position', tx('node.creature_properties_position'), t.optional(t.object('panel'))]]),
  character: props([...identity, ['music', tx('music.label'), t.optional(t.music)], ['role', tx('node.object_properties_role'), { kind: 'enum', values: ['player', 'wild', 'boss', 'follower'] }], ['hp', tx('node.object_properties_hp'), t.finite], ['handKeep', STAT_LABELS.handKeep, t.finite], ...(['atk', 'def', 'evd', 'rec'] as const).map(key => [key, STAT_LABELS[key], t.number] as [string, string, TypeDescriptor]), ['hyper', tx('node.object_properties_hyper'), t.optional(t.object('cardDefinition'))], ['cardUses', tx('node.object_properties_card_uses'), t.finite], ['inlineReserves', tx('node.object_properties_inline_reserves'), t.list(t.object('reserveDefinition'))], ['tags', tx('node.object_properties_tags'), t.list(t.text)]]),
  card: props([['id', tx('node.object_properties_id'), t.text], ['definition', tx('node.object_properties_definition'), t.object('cardDefinition')], ['cost', tx('node.object_properties_cost'), t.finite], ['owner', tx('node.object_properties_owner'), t.optional(player)], ['location', tx('node.object_properties_location'), { kind: 'enum', values: ['hand', 'deck', 'discard', 'trap', 'banner', 'field', 'playing'] }], ['panel', tx('node.creature_properties_position'), t.optional(t.object('panel'))], ['generated', tx('node.object_properties_generated'), t.boolean], ['blank', tx('node.object_properties_blank'), t.boolean], ['tags', tx('node.object_properties_tags.2'), t.list(t.text)]]),
  cardDefinition: props([...identity, ['music', tx('music.label'), t.optional(t.music)], ['cardType', tx('node.object_properties_card_type'), { kind: 'enum', values: ['boost', 'battle', 'trap', 'event', 'gift', 'banner', 'field'] }], ['battleUsable', tx('node.object_properties_battle_usable'), t.boolean], ['cost', tx('node.object_properties_cost'), t.finite], ['level', tx('node.creature_properties_level'), t.finite], ['hyper', tx('node.object_properties_hyper.2'), t.boolean], ['starter', tx('node.object_properties_starter'), t.boolean], ['maxCopies', tx('node.object_properties_max_copies'), t.finite], ['inlineReserves', tx('node.object_properties_inline_reserves'), t.list(t.object('reserveDefinition'))], ['tags', tx('node.object_properties_tags'), t.list(t.text)]]),
  panel: props([['id', 'ID', t.text], ['label', tx('node.identity_name'), t.text], ['type', tx('node.object_properties_type'), t.text], ['baseType', tx('node.object_properties_base_type'), t.text], ['exits', tx('node.object_properties_exits'), t.list(t.object('panel'))], ['players', tx('node.object_properties_players'), t.list(player)], ['owners', tx('node.object_properties_owners'), t.list(player)], ['multiplier', tx('node.object_properties_multiplier'), t.finite], ['warpGroup', tx('node.object_properties_warp_group'), t.optional(t.finite)], ['x', tx('node.object_properties_x'), t.finite], ['y', tx('node.object_properties_y'), t.finite]]),
  map: props([...identity, ['music', tx('music.label'), t.optional(t.music)], ['panels', tx('node.object_properties_panels'), t.list(t.object('panel'))], ['wilds', tx('node.object_properties_wilds'), t.list(t.object('character'))], ['boss', tx('node.object_properties_boss'), t.object('character')]]),
  reserve: props([['id', tx('node.object_properties_id'), t.text], ['owner', tx('node.object_properties_owner.2'), unit], ['definition', tx('node.object_properties_definition.2'), t.object('reserveDefinition')], ['layers', tx('node.object_properties_layers'), t.finite], ['remaining', tx('node.object_properties_remaining'), t.number], ['permanent', tx('node.object_properties_permanent'), t.boolean]]),
  reserveDefinition: props([...identity, ['music', tx('music.label'), t.optional(t.music)], ['unit', tx('node.object_properties_unit'), { kind: 'enum', values: ['turn', 'chapter', 'battle', 'eachTurn'] }], ['stacking', tx('node.object_properties_stacking'), { kind: 'enum', values: ['cross', 'stack'] }]]),
  game: props([['chapter', tx('node.object_properties_chapter'), t.finite], ['extraTurn', tx('node.object_properties_extra_turn'), t.boolean], ['currentPlayer', tx('node.object_properties_current_player'), player], ['players', tx('node.object_properties_players.2'), t.list(player)], ['npcs', tx('node.object_properties_npcs'), t.list(t.object('npc'))], ['map', tx('node.object_properties_map'), t.object('map')], ['battle', tx('node.object_properties_battle'), t.optional(t.object('battle'))], ['fieldCard', tx('node.object_properties_field_card'), t.optional(t.object('card'))], ['fieldEvents', tx('node.object_properties_field_events'), t.list(t.text)], ['movement', tx('node.object_properties_movement'), t.finite], ['deckCount', tx('node.object_properties_deck_count'), t.finite], ['discardCount', tx('node.object_properties_discard_count'), t.finite], ['bossActive', tx('node.object_properties_boss_active'), t.boolean]]),
  // DEV-290（真人 2026-12-30）：「玩家星星变化时」新增的事件参数 eventStars（变化后的星星数）是数值档。
  event: props(Object.entries(EVENT_FIELD_LABELS).map(([key, label]): [string, string, TypeDescriptor] => [key, label, ['eventHp', 'eventLevel', 'eventRollTotal', 'eventDiceCount', 'eventStacked', 'eventStars'].includes(key) ? t.number : key === 'eventMethod' ? t.text : t.optional(t.object(key === 'eventCard' ? 'cardDefinition' : key === 'eventCardUid' ? 'card' : key === 'eventFromPanel' ? 'panel' : 'unit'))]).concat([['amount', tx('node.object_properties_amount'), t.number], ['panel', tx('node.object_properties_panel'), t.optional(t.object('panel'))]])),
  battle: props([['attacker', tx('node.object_properties_attacker'), unit], ['defender', tx('node.object_properties_defender'), unit], ['currentAttacker', tx('node.object_properties_current_attacker'), t.optional(unit)], ['strike', tx('node.object_properties_strike'), t.finite], ['attackRoll', tx('node.object_properties_attack_roll'), t.optional(t.number)], ['revealed', tx('node.object_properties_revealed'), t.boolean]]),
  active: props([['id', tx('node.object_properties_id'), t.text], ['definition', tx('node.object_properties_definition'), t.object('activeDefinition')], ['owner', tx('node.object_properties_owner.2'), unit], ['uses', tx('node.object_properties_uses'), t.number], ['cooldown', tx('node.object_properties_cooldown'), t.number], ['usable', tx('node.object_properties_usable'), t.boolean]]),
  activeDefinition: props([...identity, ['activeType', tx('node.object_properties_active_type'), { kind: 'enum', values: ['normal', 'battle'] }], ['icon', tx('node.object_properties_icon'), t.text], ['level', tx('node.creature_properties_level'), t.finite], ['cost', tx('node.object_properties_cost'), t.finite], ['maxUses', tx('node.object_properties_max_uses'), t.number], ['cooldownAmount', tx('node.object_properties_cooldown_amount'), t.number], ['cooldownUnit', tx('node.object_properties_cooldown_unit'), { kind: 'enum', values: ['turn', 'round'] }], ['tags', tx('node.object_properties_tags'), t.list(t.text)]]),
};

const nodes: NodeDefinition[] = [];
function define(type: string, label: string, mode: NodeDefinition['mode'], inputs: GraphPort[], outputs: GraphPort[], config: Record<string, unknown> = {}, passive = mode === 'pure', description = '') {
  nodes.push({ type, label, ...nodeCategory(type), mode, inputs: mode === 'action' || mode === 'control' ? [execIn, ...inputs] : inputs, outputs: mode === 'action' ? [next, ...outputs] : outputs, config, passive, description: description || label });
}
define('entry', tx('node.define_entry'), 'entry', [], [next], {}, true);
define('return', tx('node.define_return'), 'control', [], [], {}, true);
define('if', tx('node.define_if'), 'control', [port('condition', tx('node.define_condition'), t.boolean, false)], [port('then', tx('node.define_then'), t.exec), port('else', tx('node.define_else'), t.exec), next], {}, true);
define('repeat', tx('node.define_repeat'), 'control', [port('count', tx('node.define_count'), t.finite, 1)], [port('body', tx('node.define_body'), t.exec), next], {}, true);
define('while', tx('node.define_while'), 'control', [port('condition', tx('node.define_condition.2'), t.boolean, false)], [port('condition', tx('node.define_condition.3'), t.exec), port('body', tx('node.define_body'), t.exec), next], {}, true);
define('forEach', tx('node.define_for_each'), 'control', [port('list', tx('node.define_list'), t.list(t.any))], [port('body', tx('node.define_body'), t.exec), next, port('item', tx('node.define_item'), t.any), port('index', tx('node.define_index'), t.finite)], {}, true);
define('literal', tx('node.define_literal'), 'pure', [], [result()], { valueType: 'finite' });
define('context', tx('node.define_context'), 'pure', [], [result(unit)], { key: 'self' });
define('properties', tx('node.define_properties'), 'pure', [port('object', tx('node.define_object'), t.any)], [], {}, true, tx('node.define_.4'));
define('property', tx('node.define_property'), 'pure', [port('object', tx('node.define_.3'), unit)], [result(t.number)], { object: 'unit', property: 'hp' });
define('lookup', tx('node.define_lookup'), 'pure', [port('id', 'ID', t.text, '')], [result(t.optional(unit))], { object: 'unit' });
define('cast', tx('node.define_cast'), 'pure', [port('object', tx('node.define_.3'), unit)], [result(t.optional(player))], { object: 'player' });
// FB-138（真人 2026-12-14）：「获取随从」——纯查询：取「玩家」端口那一位的随从对象，没有（或已失去）给空值。
// 随从是第三种单位：拿到它之后，生命 / 属性 / 储备照旧走「获取属性」与单位端口那一条通道。
define('getFollower', tx('node.define_get_follower'), 'pure', [port('target', tx('node.actions_target'), player)], [result(t.optional(t.object('follower')))], {});
define('exists', tx('node.define_exists'), 'pure', [port('value', tx('node.define_value'), t.any)], [result(t.boolean)]);
define('unwrap', tx('node.define_unwrap'), 'pure', [port('value', tx('node.define_value'), t.any)], [result()], {}, true, tx('node.define_.5'));
define('coalesce', tx('node.define_coalesce'), 'pure', [port('value', tx('node.define_value'), t.any), port('fallback', tx('node.define_coalesce'), t.any, 0)], [result()]);
define('binary', tx('node.define_binary'), 'pure', [port('left', tx('node.define_left'), t.number, 0), port('right', tx('node.define_right'), t.number, 0)], [result(t.number)], { operator: '+' });
define('not', tx('node.define_not'), 'pure', [port('value', tx('node.define_condition'), t.boolean, false)], [result(t.boolean)]);
define('capture', tx('node.define_capture'), 'action', [port('value', tx('node.define_value.2'), t.any, 0)], [result()], {}, true);
define('random', tx('node.define_random'), 'action', [port('min', tx('node.define_min'), t.finite, 1), port('max', tx('node.define_max'), t.finite, 6)], [result(t.finite)]);
define('rollDie', tx('node.define_roll_die'), 'action', [port('target', tx('node.define_target'), unit)], [result(t.finite)]);
// 真人 2026-12-15：「玩家选择」多一颗可选的「操作者」输入——接了就把选择交给那位玩家（选项只下发给他，
// 效果拥有者与其他席位看不到选项）；没接（端口默认空值）照旧由效果拥有者选择，旧作品全是这一档。
define('choose', tx('node.define_choose'), 'action', [port('options', tx('node.define_options'), t.list(t.any)), port('operator', tx('node.define_choose_operator'), t.optional(player), null)], [result()], { label: tx('node.define_label'), optional: false });
// FB-149：「玩家选择（多选）」——choose 的多选版。「下限 / 上限」是两颗可接线的输入端口（与「随机整数」
// 同形，缺省 1 / 256，运行期夹到选项数）；「结果」端口给出的是被选项组成的列表。没有「可选」勾选框——
// 下限为 0 就是「可以不选」（界面给「不选择」，结果＝空列表）；也只有一个「然后」出口（不设已选择 / 未选择分支）。
define('chooseMany', tx('node.define_choose_many'), 'action', [port('options', tx('node.define_options'), t.list(t.any)), port('min', tx('node.define_min'), t.finite, 1), port('max', tx('node.define_max'), t.finite, 256), port('operator', tx('node.define_choose_operator'), t.optional(player), null)], [result(t.list(t.any))], { label: tx('node.define_label') });
// FB-057：「公开列表」——列表对全部席位可见，其中由「选择者」那个输入指定的那个人挑（不接＝纯展示、
// 不阻塞流程）。选择者一侧的表现与「玩家选择」完全一致（卡片选项照样走卡片专用弹窗），别人那份只能看不能选。
define('choosePublic', tx('node.define_choose_public'), 'action', [port('options', tx('node.define_options'), t.list(t.any)), port('target', tx('node.define_choose_public_target'), t.optional(player), null)], [result()], { label: tx('node.define_label') });
// FB-149：「公开列表（多选）」——choosePublic 的多选版：下限 / 上限与「结果＝列表」同 chooseMany；
// 「选择者」端口同口径（不接＝纯展示：全员弹一次、流程不等待，结果写空列表）。
define('choosePublicMany', tx('node.define_choose_public_many'), 'action', [port('options', tx('node.define_options'), t.list(t.any)), port('min', tx('node.define_min'), t.finite, 1), port('max', tx('node.define_max'), t.finite, 256), port('target', tx('node.define_choose_public_target'), t.optional(player), null)], [result(t.list(t.any))], { label: tx('node.define_label') });
// 「展示列表」（真人 2026-12-12）：像「公开列表」，但这份列表只展示给「玩家」端口指定的那一个人，
// 而且只是展示——对方不从中挑选项，按「确认」就继续后续效果。DEV-212（真人 2026-12-16）：
// 「玩家」端口改可选——没接（端口默认空值）默认由效果拥有者来看，与「玩家选择」的「操作者」
// 和「公开列表」的「选择者」统一。没有「结果」数据口，也没有分支出口。
// 默认提示写「请确认」（与「玩家选择」那颗共用的「请选择」分开，真人 2026-12-13 点的）。
define('displayList', tx('node.define_display_list'), 'action', [port('options', tx('node.define_options'), t.list(t.any)), port('target', tx('node.define_display_list_target'), t.optional(player), null)], [], { label: tx('node.define_display_list_label') });
define('variable', tx('node.define_variable'), 'pure', [], [result()], { variableId: '' }, true, tx('node.define_.8'));
define('setVariable', tx('node.define_set_variable'), 'action', [port('value', tx('node.define_value.2'), t.any, 0)], [], { variableId: '' }, true, tx('node.define_.9'));
define('record', tx('node.define_record'), 'pure', [], [result()], { recordId: '' });
define('field', tx('node.define_field'), 'pure', [port('record', tx('node.define_.10'), t.any)], [result()], { recordId: '', field: '' });
define('updateField', tx('node.define_update_field'), 'pure', [port('record', tx('node.define_.10'), t.any), port('value', tx('node.define_value.3'), t.any)], [result()], { recordId: '', field: '' });
define('list', tx('node.define_list.2'), 'pure', [port('item0', tx('node.define_item0'), t.any, 0)], [result(t.list(t.any))], { count: 1, itemType: 'any' });
define('collection', tx('node.define_collection'), 'pure', [port('list', tx('node.define_list'), t.list(t.any))], [result()], { operation: 'length', functionId: '' });
define('call', tx('node.define_call'), 'pure', [], [], { graphId: '' });
define('reroute', tx('node.define_reroute'), 'pure', [port('value', tx('node.define_value.4'), t.any)], [result()]);
define('comment', tx('node.define_comment'), 'pure', [], [], { text: '' });

const target = port('target', tx('node.target_target'), unit), amount = port('amount', tx('node.target_amount'), t.number, 1), count = port('count', tx('node.target_count'), t.finite, 1);
define('action:grantGlobal', tx('global.grant'), 'action', [port('definition', tx('global.kind'), t.object('reserveDefinition')), port('duration', tx('node.actions_duration'), t.number, 1), port('layers', tx('node.object_properties_layers'), t.finite, 1)], [], {}, false, tx('global.node_help'));
define('action:endGlobal', tx('global.end'), 'action', [port('definition', tx('global.kind'), t.object('reserveDefinition'))], [], {}, false, tx('global.node_help'));
define('action:consumeGlobal', tx('global.consume'), 'action', [port('definition', tx('global.kind'), t.object('reserveDefinition')), amount], [], { mode: 'layers' }, false, tx('global.node_help'));
const actions: [string, string, GraphPort[], Record<string, unknown>?][] = [
  ['damage', tx('node.actions_damage'), [target, amount]], ['heal', tx('node.actions_heal'), [target, amount]], ['change', tx('node.actions_change'), [target, amount], { stat: 'stars' }],
  // FB-066（真人 11-13 01:19）：泛用的限时属性调整。属性与计时单位写在节点属性里（就是「属性固定」那七项 +
  // 储备效果那三档），幅度与持续时间走端口；内部授予一份引擎自带的合成储备（shared/statTuning.ts），
  // 所以作者不必为每个能力单独做一份储备效果。它改的是游戏状态，不进常驻图（effectRoots 的 passiveOps 没列它）。
  ['adjustStatTimed', tx('node.actions_adjust_stat_timed'), [target, port('amount', tx('node.actions_amount'), t.finite, 1), port('duration', tx('node.actions_duration'), t.number, 1)], { stat: 'atk', unit: 'turn' }],
  ['draw', tx('node.actions_draw'), [port('target', tx('node.actions_target'), player), count], { mode: 'draw' }],
  ['discard', tx('node.actions_discard'), [port('target', tx('node.actions_target'), player), count]],
  ['giveCard', tx('node.actions_give_card'), [port('target', tx('node.actions_target'), player), port('definition', tx('node.object_properties_definition'), t.object('cardDefinition'))]],
  ['transferCard', tx('node.actions_transfer_card'), [port('card', tx('node.actions_card'), t.object('card')), port('target', tx('node.actions_target.2'), player)]],
  ['discardCard', tx('node.actions_discard_card'), [port('card', tx('node.actions_card'), t.object('card'))]],
  // FB-018：公共牌堆（卡组）的查询与整理。
  ['deckToHand', tx('node.actions_deck_to_hand'), [port('target', tx('node.actions_target'), player), port('cards', tx('node.actions_cards'), t.list(t.object('card')))]],
  ['deckToDiscard', tx('node.actions_deck_to_discard'), [port('target', tx('node.actions_target'), player), port('cards', tx('node.actions_cards'), t.list(t.object('card')))]],
  ['addToDeck', tx('node.actions_add_to_deck'), [port('cards', tx('node.actions_cards.2'), t.optional(t.list(t.object('card'))), null), port('definition', tx('node.object_properties_definition'), t.optional(t.object('cardDefinition')), null)], { position: 'top' }],
  ['shuffleDeck', tx('node.actions_shuffle_deck'), []],
  // FB-020：在手触发记录的手牌标记（写入卡片实例 __marker，手牌区显示）。
  ['setMarker', tx('node.actions_set_marker'), [port('value', tx('node.actions_value'), t.text, '')]],
  ['move', tx('node.actions_move'), [port('target', tx('node.actions_target.3'), player), port('panel', tx('node.actions_panel'), t.object('panel'))]],
  ['battle', tx('node.actions_battle'), [target]], ['knockOut', tx('node.actions_knock_out'), [target]], ['revive', tx('node.actions_revive'), [port('target', tx('node.actions_target.3'), player), port('hp', tx('node.unit_properties_hp'), t.number, 1)]],
  // DEV-73（真人 11-19 提的）：两条流程节点。「结束战斗」中止正在进行的这场战斗，「结束回合」结束当前回合
  // 并一并结束进行中的战斗；都不当场中断，正在处理的效果先结算完（落点见 engine/effects.ts 与 engine/game.ts）。
  ['endBattle', tx('node.actions_end_battle'), []], ['endTurn', tx('node.actions_end_turn'), []],
  ['extraTurn', tx('node.actions_extra_turn'), [port('target', tx('node.actions_target'), player), count]],
  // FB-143（真人 2026-12-16）：「清除场地」——执行节点，没有输入；废弃当前展开的场地，没有场地也不报错。
  ['clearField', tx('node.actions_clear_field'), []],
  // DEV-295（真人 2026-12-31）：「目标检测/升级」——让指定玩家进行一次 Norma 检测，与停在家园格那次一样
  //（读的就是家园分支同一份 tempoNormaGoals／tempoNextLevel）；达成就升级（5 级达成即获胜），Boss 排期、
  // 极速打底、onNorma 事件与 Norma 再选都照家园那条走。「无视目标」（节点属性，默认关）跳过对照、始终视为达成。
  ['normaCheck', tx('node.actions_norma_check'), [port('target', tx('node.actions_target'), player)], { ignoreGoal: false }],
  ['panel', tx('node.actions_panel.2'), [port('panel', tx('node.actions_panel.3'), t.object('panel'))], { panelType: 'neutral' }],
  ['grantReserve', tx('node.actions_grant_reserve'), [target, port('definition', tx('node.object_properties_definition.2'), t.object('reserveDefinition')), port('duration', tx('node.actions_duration'), t.number, 1), port('layers', tx('node.object_properties_layers'), t.finite, 1)]],
  // FB-138（真人 2026-12-14「引入随从功能」）：「随从」三颗动作节点。代替战斗三档（否 / 可选 / 强制）、
  // 两个场合勾选（防守时 / 进攻时，全不勾＝任何涉及他的战斗都算）、共用玩家内容（手牌 / 储备 / 状态全共用）、
  // 可交换、可复活都写在节点属性里——「获得随从」那一刻复制进随从实例，交换不改变它们。
  ['grantFollower', tx('node.actions_grant_follower'), [port('target', tx('node.actions_target'), player), port('definition', tx('node.object_properties_definition.2'), t.object('character'))], { battleMode: 'none', scopeDef: true, scopeAtk: true, share: false, swap: false, revive: true }],
  ['swapFollower', tx('node.actions_swap_follower'), [port('target', tx('node.actions_target'), player)]],
  ['loseFollower', tx('node.actions_lose_follower'), [port('target', tx('node.actions_target'), player)]],
  ['endReserve', tx('node.actions_end_reserve'), [target, port('definition', tx('node.object_properties_definition.2'), t.object('reserveDefinition'))]],
  ['consumeReserve', tx('node.actions_consume_reserve'), [target, port('definition', tx('node.object_properties_definition.2'), t.object('reserveDefinition')), port('amount', tx('node.target_count'), t.finite, 1)], { mode: 'layers' }],
  ['endReserveInstance', tx('node.actions_end_reserve_instance'), [port('reserve', tx('node.unit_properties_reserves'), t.object('reserve'))]],
  ['consumeReserveInstance', tx('node.actions_consume_reserve_instance'), [port('reserve', tx('node.unit_properties_reserves'), t.object('reserve')), port('amount', tx('node.target_count'), t.finite, 1)], { mode: 'layers' }],
  ['passiveModifier', tx('node.actions_passive_modifier'), [target, port('amount', tx('node.actions_amount'), t.finite, 1)], { stat: 'atk', operator: '+' }],
  ['log', tx('node.actions_log'), [port('text', tx('node.actions_text'), t.text, '')]],
  // FB-032：纯演出节点，文字弹一次窗，不进任何规则结算。
  ['playMusic', tx('music.action'), [port('music', tx('music.label'), t.optional(t.music), null)]],
  ['notice', tx('node.actions_notice'), [port('text', tx('node.actions_text'), t.text, '')]],
];
for (const [op, label, inputs, config] of actions) {
  const outputs = op === 'giveCard' ? [port('value', tx('node.actions_give_card_instance'), t.optional(t.object('card')))]
    : op === 'battle' ? [port('success', tx('node.actions_battle_success'), t.exec), port('failure', tx('node.actions_battle_failure'), t.exec), next]
    : [];
  define(`action:${op}`, label, op === 'battle' ? 'control' : 'action', inputs, outputs, config, op === 'passiveModifier', tx('roomx.5255', { p0: label }));
}
// DEV-210（真人 2026-12-16）：「使用卡片」的这颗输入改名「卡片实例」——它本来就收任意区域的卡片实例；
// 「转交指定手牌」「丢弃指定手牌」两颗仍只认手牌，照旧用 node.actions_card（手牌实例）。
define('action:useCard', tx('node.actions_use_card'), 'control',
  [port('card', tx('node.actions_use_card_card'), t.optional(t.object('card')), null)],
  [port('success', tx('node.actions_use_card_success'), t.exec), port('failure', tx('node.actions_use_card_failure'), t.exec), next],
  { requireLevel: true, payCost: true }, false, tx('node.actions_use_card_help'));
define('action:useActive', tx('node.actions_use_active'), 'control',
  [port('active', tx('node.actions_use_active'), t.optional(t.object('active')), null)],
  [port('success', tx('node.actions_use_active_success'), t.exec), port('failure', tx('node.actions_use_active_failure'), t.exec), next],
  { requireLevel: true, payCost: true }, false, tx('node.actions_use_active_help'));
define('action:setActiveUses', tx('node.actions_set_active_uses'), 'action',
  [port('target', tx('node.target_target'), t.object('active')), port('amount', tx('node.target_amount'), t.finite, 1)],
  [result()], { mode: 'set', infinite: false }, false, tx('node.actions_set_active_uses_help'));
define('action:setActiveCooldown', tx('node.actions_set_active_cooldown'), 'action',
  [port('target', tx('node.target_target'), t.object('active')), port('amount', tx('node.target_amount'), t.finite, 1)],
  [result()], {}, false, tx('node.actions_set_active_cooldown_help'));
define('action:setActiveUsable', tx('node.actions_set_active_usable'), 'action',
  [port('target', tx('node.target_target'), t.object('active')), port('value', tx('node.define_value.2'), t.boolean, true)],
  [result()], {}, false, tx('node.actions_set_active_usable_help'));
define('action:activeUses', tx('node.actions_active_uses'), 'action',
  [port('target', tx('node.target_target'), t.object('active'))],
  [result(t.number)], {}, true, tx('node.actions_active_uses_help'));
define('action:activeCooldown', tx('node.actions_active_cooldown'), 'action',
  [port('target', tx('node.target_target'), t.object('active'))],
  [result(t.number)], {}, true, tx('node.actions_active_cooldown_help'));
define('action:activeUsable', tx('node.actions_active_usable'), 'action',
  [port('target', tx('node.target_target'), t.object('active'))],
  [result(t.boolean)], {}, true, tx('node.actions_active_usable_help'));
// DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」——一次性纯展示的执行节点，与「弹窗提示」「播放音乐」同一个目录。
// 四个档位（种类／强度／配色／落点）都是节点属性里的代码，取值清单与那条退让梯子只在
// `shared/effectFlashes.ts` 写一份；三个端口按「落点」与「种类」动态给（见下面 nodeDefinition 那一段）。
// `passive = false`：常驻图每一次被读都会闪一下，那正是这一族要避免的——一次性特效就该由执行图诱发。
define('action:showEffect', tx('node.actions_show_effect'), 'action', [
  port('target', tx('node.target_target'), t.optional(unit), null),
  port('panel', tx('node.actions_panel.3'), t.optional(t.object('panel')), null),
  port('text', tx('node.actions_text'), t.text, ''),
], [], { effect: 'burst', power: 'normal', tone: 'seat', anchor: 'unit' }, false, tx('node.help.desc_show_effect'));
// DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法」）：
// 「自定义特效」——自足节点，不借展示特效的档位与退让梯子。「参数数量」（paramCount，0–8）驱动
// 任意值输入端口（见下面 nodeDefinition 那一段动态生成 param0…；要几颗就填几颗、不需要就填 0，
// 每颗必需——无缺省值，未接线由通用「缺少输入」诊断点名）。三段代码（css／markup／script）是 config
// 里的字符串（编辑器里是多行代码框，口径全在 shared/customEffectRuntime.ts）。落点／颜色／范围全进
// 脚本返回的 steps，节点上不再存这些档位。`passive = false`：常驻图每被读一次就闪一下——一次性特效
// 由执行图诱发（与 showEffect 同一条口径）。
define('action:customEffect', tx('node.actions_custom_effect'), 'action', [], [], { paramCount: 0, css: '', markup: '', script: '' }, false, tx('node.help.desc_custom_effect'));
// FB-021（复验改进）：点数限定独立成节点——不吃「修正数值」输入，节点里只见场合与点数勾选框。
define('action:restrictDiceFaces', tx('node.actions_action_restrict_dice_faces'), 'action', [port('target', tx('node.target_target'), unit)], [], { faces: [], purposes: [] }, true, tx('node.actions_'));
// FB-056：两条「使用卡片」常驻节点（真人 2026-11-12 04:16 提的 FB-056）。
// 条件都写死在节点属性里（数值 -1 表示不限、标签是逗号分隔文本），没有表达式端口；
// 判定、合并口径与措辞都在 src/shared/cardUseRules.ts，引擎与界面共用一份。
// 「卡片条件」（真人 2026-12-09）：`conditionGraphId` 指向本作品的一张计算子图
//（1 进卡片实例、1 出布尔，true＝满足筛选）；空串＝没有这一条。形状校验在编译器，运行兜底在 engine/cardConditions.ts。
define('action:restrictCardUse', tx('node.actions_restrict_card_use'), 'action', [port('target', tx('node.target_target'), unit)], [], { mode: 'cannot', cardType: 'all', hyper: 'all', costMin: -1, costMax: -1, levelMin: -1, levelMax: -1, tags: '', tagMode: 'any', conditionGraphId: '' }, true, tx('node.actions_restrict_card_use_help'));
define('action:adjustCardCost', tx('node.actions_adjust_card_cost'), 'action', [port('target', tx('node.target_target'), unit), port('amount', tx('node.actions_amount'), t.finite, 1)], [], { mode: 'add', conditionGraphId: '' }, true, tx('node.actions_adjust_card_cost_help'));
// FB-058（真人 11-12 18:16）：常驻「属性固定」。端口与「常驻属性修正」同款（对象 + 数值），
// 区别是它不参与累加：生效期间那一项属性直接就是这个数，结算排在属性修正之后（判定与措辞见 shared/statFixes.ts）。
// 「属性」是节点属性里的下拉（七项，走 configuration.ts 的 stat 一组），骰子三项不在候选里。
define('action:fixStat', tx('node.actions_fix_stat'), 'action', [port('target', tx('node.target_target'), unit), port('amount', tx('node.actions_amount'), t.finite, 1)], [], { stat: 'atk' }, true, tx('node.actions_fix_stat_help'));
// FB-131（真人 2026-12-05）：常驻「伤害调整」。端口与「使用费用修正」「属性固定」同款（对象 + 数值，
// 数值端口可接任意运算表达式，也给「下限 / 上限」提供界限值）；方向 / 运算 / 范围勾选写在节点属性里
// （判定、合并顺序与措辞见 shared/damageRules.ts）。`passive = true`：只在常驻图里出现，
// 收件人口径与那几条一致（默认只影响拥有者自己，「对象」端口可以改压谁）。
define('action:adjustDamage', tx('node.actions_adjust_damage'), 'action', [port('target', tx('node.target_target'), unit), port('amount', tx('node.actions_amount'), t.finite, 1)], [], { direction: 'dealt', operator: '+', scopes: [] }, true, tx('node.actions_adjust_damage_help'));
define('selectArea', tx('region.title'), 'action', regionPorts({...DEFAULT_REGION}), [port('units', tx('region.units'), t.list(unit)), port('panels', tx('region.panels'), t.list(t.object('panel')))], {...DEFAULT_REGION}, false, tx('region.help'));
nodes.push(...convenienceNodes);
nodes.forEach(enrichNodeDefinition);
export const nodeDefinitions = nodes;

// Old expressions stay explicit, editable nodes. Their evaluation order is preserved by the migration compiler.
const legacyInputs: Record<string, string[]> = { read: ['target'], reserveLayers: ['target'], random: ['min', 'max'], rollDie: ['target'], binary: ['left', 'right'], not: ['value'], length: ['list'], at: ['list', 'index'], set: ['value'], remember: ['value'], if: ['condition'], repeat: ['count'], while: ['condition'], forEach: ['list'], // 真人 2026-12-15：旧语句迁移成节点时「操作者」也要有端口可接（旧语句没有这个字段＝不接，照旧由效果拥有者选择）。
  choose: ['options', 'operator'], displayList: ['options', 'target'], grantReserve: ['target', 'duration', 'layers'], consumeReserve: ['target', 'amount'], endReserve: ['target'], revive: ['target', 'hp'], knockOut: ['target'], battle: ['target'], transferCard: ['target', 'card'], change: ['target', 'amount'], heal: ['target', 'amount'], damage: ['target', 'amount'], draw: ['target', 'count'], giveCard: ['target'], discard: ['target', 'count'], move: ['target', 'panel'], panel: ['panel'], passiveModifier: ['target', 'amount'], // DEV-141（FB-121）：旧版语句里的「展示特效」三个表达式端口（种类／强度／配色／落点是普通字段，不走端口）。
  showEffect: ['target', 'panel', 'text'], // FB-138（真人 2026-12-14）：「随从」三颗语句的「目标」端口（其余字段是普通 config，不走端口）。
  // DEV-228 重设计：「自定义特效」不再走固定三端口——它的输入端口由「参数数量」动态生成（见下面
  // nodeDefinition 那一段），旧语句通道里那颗 legacy:customEffect 没有端口可接，视为需重配。
  grantFollower: ['target'], swapFollower: ['target'], loseFollower: ['target'] };
export const legacyExpressions = new Set(['literal', 'variable', 'memory', 'context', 'read', 'reserveLayers', 'random', 'rollDie', 'binary', 'not', 'list', 'length', 'at']);
export function nodeDefinition(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument): NodeDefinition {
  if (node.type.startsWith('legacy:')) {
    const op = node.type.slice(7), pure = legacyExpressions.has(op);
    if (!pure && !['scope', 'set', 'remember', 'if', 'repeat', 'while', 'forEach', 'choose', 'choosePublic', 'displayList', 'log', 'showEffect', 'customEffect', ...actions.map(a => a[0])].includes(op)) throw new Error(tx('enginegraph.11125', { p0: op }));
    const name = op === 'literal' ? tx('enginegraph.11126', { p0: displayValue(node.config.value as Value) }) : op === 'context' ? contexts[node.config.key as keyof typeof contexts] ?? String(node.config.key) : op === 'read' ? tx('enginegraph.11127', { p0: STAT_LABELS[String(node.config.stat)] }) : nodes.find(n => n.type === op || n.type === `action:${op}`)?.label ?? ({ memory: tx('engine.s81'), set: tx('engine.s82'), remember: tx('engine.s83'), reserveLayers: tx('engine.s84'), length: tx('engine.s85'), at: tx('engine.s86'), scope: tx('engine.s87') } as Record<string, string>)[op] ?? op;
    const inputLabels: Record<string, string> = { target: tx('node.node_definition_target'), amount: tx('node.target_amount'), value: tx('node.define_value.2'), condition: tx('node.define_condition'), count: tx('node.node_definition_count'), list: tx('node.define_list'), index: tx('node.define_index'), min: tx('node.define_min'), max: tx('node.define_max'), left: tx('node.define_left'), right: tx('node.define_right'), options: tx('node.define_options'), // 真人 2026-12-15：legacy:choose 的「操作者」端口名与节点库那颗同名。
    operator: tx('node.define_choose_operator'), duration: tx('node.actions_duration'), layers: tx('node.object_properties_layers'), hp: tx('node.unit_properties_hp'), card: tx('node.creature_properties_hand'), panel: tx('node.actions_panel.3') };
    const inputs = (op === 'list' ? Array.from({ length: Number(node.config.count ?? 0) }, (_, i) => `item${i}`) : legacyInputs[op] ?? []).map(key => port(key, inputLabels[key] ?? key, t.any));
    return { type: node.type, label: `${name}`, category: tx('engine.s88'), description: tx('engine.s89'), mode: pure ? 'pure' : 'action', passive: pure ? !['random', 'rollDie'].includes(op) : ['set', 'if', 'repeat', 'while', 'forEach', 'passiveModifier'].includes(op), inputs: pure ? inputs : [execIn, ...inputs], outputs: pure ? [result()] : [next, ...(['if'].includes(op) ? ['then', 'else'] : ['repeat', 'while', 'forEach', 'scope'].includes(op) ? ['body'] : []).map(key => port(key, key, t.exec))] };
  }
  const original = nodes.find(n => n.type === node.type);
  if (!original) throw new Error(tx('enginegraph.11128', { p0: node.type }));
  const definition = structuredClone(original);
  if (node.type === 'selectArea') definition.inputs = [execIn, ...regionPorts(node.config)];
  if (node.type === 'action:useCard') {
    for (const key of ['requireLevel', 'payCost']) {
      if (Object.hasOwn(node.config, key) && typeof node.config[key] !== 'boolean') throw new Error(tx('node.node_definition_.11'));
    }
  }
  // DEV-295：「目标检测/升级」的「无视目标」——与「玩家选择」的「可选」「使用卡片」那两枚同款守卫：
  // 手改的 JSON 里真写了非布尔就当场点名，不悄悄当没勾。
  if (node.type === 'action:normaCheck' && Object.hasOwn(node.config, 'ignoreGoal') && typeof node.config.ignoreGoal !== 'boolean') throw new Error(tx('node.node_definition_.11'));
  // 「玩家选择」的「可选」（节点属性里新增的那一项）：勾上之后玩家能在不选择任何选项的状态下完成这次选择，
  // 节点随之多出「已选择 / 未选择 / 然后」三个执行出口——两条分支各自走完再接回「然后」（与「使用卡片」
  // 「进入战斗」同一口径），「结果」数据口照旧（没选时给出的是空值）。旧作品没有这个 config 键，
  // 读回来就是「必须选一项、答完走然后」，端口与从前一模一样。
  if (node.type === 'choose') {
    if (Object.hasOwn(node.config, 'optional') && typeof node.config.optional !== 'boolean') throw new Error(tx('node.node_definition_.11'));
    if (node.config.optional === true) definition.outputs = [port('chosen', tx('node.define_choose_chosen'), t.exec), port('skipped', tx('node.define_choose_skipped'), t.exec), next, result()];
  }
  // DEV-141（FB-121）：端口跟着「落点」与「特效种类」两档动态给——选了「画面中央」还挂着一个
  // 「目标单位」输入口只会让作者多绕一条线，文字档之外那个「文本」输入口也一样没用。
  // 与 selectArea／list 那两条「按 config 改端口」的做法同一形状，所以旧作品一字不动也不会受影响。
  // DEV-153：落点钉死画面中央的种类（全屏八件＋震屏／拉远全图）两条落点端口都不给；
  // 「文本」端口改读 `FLASH_TEXT_KINDS`（棋盘的文字飘升与全屏的大字横幅都读它）。
  if (node.type === 'action:showEffect') {
    const anchor = String(node.config.anchor ?? 'unit'), kind = String(node.config.effect ?? 'burst');
    const forced = flashAnchorForced(kind as EffectFlashKind);
    definition.inputs = definition.inputs.filter(input => input.id === 'in'
      || input.id === 'target' && anchor === 'unit' && !forced
      || input.id === 'panel' && anchor === 'panel' && !forced
      || input.id === 'text' && FLASH_TEXT_KINDS.includes(kind as EffectFlashKind));
  }
  // DEV-228 重设计：「自定义特效」按「参数数量」动态生成任意值输入端口（param0…）——要几颗就填几颗、
  // 不需要就填 0；每颗必需（无缺省值，未接线由通用「缺少输入」诊断点名）。取值不对当场点名。
  if (node.type === 'action:customEffect') {
    const config = { ...definition.config, ...node.config };
    const count = config.paramCount === undefined ? 0 : Number(config.paramCount);
    if (!Number.isInteger(count) || count < 0 || count > CUSTOM_EFFECT_LIMITS.paramMax) throw new Error(tx('node.node_definition_'));
    definition.inputs = [execIn, ...Array.from({ length: count }, (_, i) => port(`param${i}`, tx('graph.port_label.param', { p0: i + 1 }), t.any))];
  }
  const choices: Record<string, [string, readonly string[]]> = {
    // FB-067：算法表里多一项 'concat'（文本拼接），其余取值与今天一致。
    binary: ['operator', ['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'contains', 'concat']],
    literal: ['valueType', constantValueTypes],
    // 真人 2026-11-28：创建列表的项目类型也走那张常量类型表，只是多一项「任意」＝不限制（旧作品没有这一项，读出来就是它）。
    list: ['itemType', ['any', ...constantValueTypes]],
    context: ['key', ['self', 'game', 'event', 'reserve', 'battle']],
    collection: ['operation', ['length', 'at', 'contains', 'unique', 'filter', 'map', 'find', 'count', 'sum', 'sort']],
    'action:draw': ['mode', ['draw', 'take']], 'action:consumeReserve': ['mode', ['layers', 'duration']],
    'action:consumeReserveInstance': ['mode', ['layers', 'duration']], 'action:panel': ['panelType', Object.keys(PANEL_LABELS)],
    // FB-138：「获得随从」的「代替战斗」三档（否 / 可选 / 强制）——候选与措辞在 graphNode.ts 同源。
    'action:grantFollower': ['battleMode', ['none', 'optional', 'forced']],
  };
  const choice = choices[node.type];
  if (choice && node.config[choice[0]] !== undefined && !choice[1].includes(String(node.config[choice[0]]))) throw new Error(tx('node.node_definition_'));
  if (node.type === 'context' && node.config.key === 'event' && graph.kind !== 'event') throw new Error(tx('node.node_definition_.2'));
  if (node.type === 'action:change' && node.config.stat === 'wins') definition.inputs = definition.inputs.map(p => p.id === 'target' ? { ...p, type: player } : p);
  // 2026-12-09：「常驻属性修正」与「伤害调整」共用同一套七种运算的下拉候选（下限 / 上限沿用同一组词条），
  // 两颗节点的取值守卫都读这一份，免得候选在两处各写一套漂开。
  const operatorOptions = (): [string, string][] => [['+', '+'], ['-', '−'], ['*', '×'], ['/', '÷'], ['%', '%'], ['min', tx('graph.option.damage_min')], ['max', tx('graph.option.damage_max')]];
  // 「伤害调整」的两颗下拉（方向 / 七种运算）与范围勾选在节点属性里——
  // 候选与措辞同源（方向表 DAMAGE_DIRECTION_LABELS、运算就是算法表那套数值运算），取值不对当场点名。
  if (node.type === 'action:adjustDamage') {
    const config = { ...definition.config, ...node.config };
    if (!['dealt', 'received'].includes(String(config.direction)) || !['+', '-', '*', '/', '%', 'min', 'max'].includes(String(config.operator))) throw new Error(tx('node.node_definition_'));
    if (config.scopes !== undefined && (!Array.isArray(config.scopes) || config.scopes.some(scope => !(DAMAGE_SCOPES as readonly string[]).includes(String(scope))))) throw new Error(tx('node.node_definition_'));
    definition.configOptions = {
      direction: Object.entries(DAMAGE_DIRECTION_LABELS),
      operator: operatorOptions(),
    };
  }
  // 2026-12-09：「常驻属性修正」的「运算」下拉——候选与措辞与「伤害调整」同源（statRules 那七种），
  // 取值不对当场点名；旧作品的 diceMultiply 属性值照旧收（载入迁移会把它们改写成 diceCount ＋ ×）。
  if (node.type === 'action:passiveModifier') {
    const config = { ...definition.config, ...node.config };
    if (!['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses', 'diceCount', 'diceMultiply'].includes(String(config.stat))
      || !STAT_OPERATORS.includes(String(config.operator ?? '+') as StatOperator)) throw new Error(tx('node.node_definition_'));
    definition.configOptions = { operator: operatorOptions() };
  }
  // FB-138：「获得随从」的「代替战斗」下拉与场合 / 共用 / 可交换 / 可复活四个勾选——
  // 候选与措辞同源（graph.option.follower_battle_* 那组词条），布尔档不对当场点名（与 kit: 那批同一句报错）。
  if (node.type === 'action:grantFollower') {
    const config = { ...definition.config, ...node.config };
    for (const key of ['scopeDef', 'scopeAtk', 'share', 'swap', 'revive']) if (typeof config[key] !== 'boolean') throw new Error(tx('node.node_definition_.11'));
    definition.configOptions = { battleMode: [['none', tx('graph.option.follower_battle_none')], ['optional', tx('graph.option.follower_battle_optional')], ['forced', tx('graph.option.follower_battle_forced')]] };
  }

  if (node.type === 'properties') { const type = propertyInputType(node, graph, document); definition.outputs = propertyPorts(type, document); definition.label = type.kind === 'object' ? tx('enginegraph.11152', { p0: objectLabels[type.object] }) : type.kind === 'record' ? tx('enginegraph.11152', { p0: document.records.find(r => r.id === type.id)?.name ?? tx('engine.s90') }) : tx('node.define_properties'); }
  if (node.type === 'entry') definition.outputs = [next, ...graph.inputs, ...(['event', 'passive'].includes(graph.kind) ? [port('self', tx('node.node_definition_self'), unit), port('game', tx('node.node_definition_game'), t.object('game'))] : []), ...(graph.kind === 'event' && graph.hook ? [port('event', tx('node.node_definition_event'), t.object('event')), ...effectEventParameters(graph.hook).map(([key]) => port(key, effectContextLabel(key, graph.hook), objectProperties.event.find(p => p.id === key)?.type ?? t.any))] : [])];
  if (node.type === 'return') definition.inputs = [execIn, ...graph.outputs];
  if (node.type === 'literal') definition.outputs = [result(constantType(node.config.valueType))];
  if (node.type === 'context') {
    const key = String(node.config.key ?? 'self');
    definition.label = ({ self: tx('node.node_definition_self'), game: tx('node.node_definition_game'), event: tx('node.node_definition_event'), reserve: tx('node.node_definition_reserve'), battle: tx('node.object_properties_battle'), cardInstance: tx('node.node_definition_card_instance') } as Record<string, string>)[key] ?? contexts[key as keyof typeof contexts] ?? key;
    definition.outputs = [result(key === 'game' || key === 'event' ? t.object(key) : key === 'reserve' || key === 'battle' ? t.optional(t.object(key)) : key === 'cardInstance' ? t.text : unit)];
  }
  if (['property', 'lookup', 'cast'].includes(node.type)) {
    const kind = String(node.config.object ?? 'unit') as ObjectKind;
    if (!objectProperties[kind]) throw new Error(tx('node.node_definition_.3'));
    if (node.type === 'property') {
      const property = objectProperties[kind].find(p => p.id === node.config.property);
      if (!property) throw new Error(tx('node.node_definition_.4'));
      definition.inputs = [port('object', objectLabels[kind], t.object(kind))]; definition.outputs = [result(property.type)]; definition.label = `${objectLabels[kind]} · ${property.label}`;
    } else definition.outputs = [result(t.optional(t.object(kind)))];
  }
  if (node.type === 'binary') {
    const operator = String(node.config.operator ?? '+');
    // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：文本拼接不另开「数值 / 文本」那种并行模式，
    // 就是这张算法下拉里多出来的一项（'concat'）：两个输入收任意值、按界面显示读法转成文本再首尾相连，输出一段文本。
    definition.configOptions = {
      operator: [...['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'contains'].map(value => [value, value] as [string, string]), ['concat', tx('node.binary_text_op_concat')]],
    };
    const inputType = ['concat', '==', '!=', 'contains'].includes(operator) ? t.any : ['and', 'or'].includes(operator) ? t.boolean : t.number;
    definition.inputs = [port('left', tx('node.define_left'), inputType, 0), port('right', tx('node.define_right'), inputType, 0)];
    definition.outputs = [result(operator === 'concat' ? t.text : ['==', '!=', '>', '<', '>=', '<=', 'and', 'or', 'contains'].includes(operator) ? t.boolean : t.number)];
    definition.label = operator === 'concat' ? tx('enginegraph.binary_text_concat') : operator === 'contains' ? tx('engine.s91') : tx('enginegraph.11129', { p0: operator });
  }
  if (node.type === 'variable' || node.type === 'setVariable') {
    const variable = document.variables.find(v => v.id === node.config.variableId);
    if (!variable) throw new Error(node.config.variableId ? tx('node.node_definition_.5') : tx('node.node_definition_.6'));
    definition.label = node.type === 'variable' ? tx('enginegraph.11127', { p0: variable.name }) : tx('enginegraph.11153', { p0: variable.name });
    definition.passive = node.type === 'variable' || variable.scope === 'local';
    if (node.type === 'variable') definition.outputs = [result(variable.type)];
    else definition.inputs = [execIn, port('value', tx('node.define_value.2'), variable.type, variable.default)];
  }
  if (['record', 'field', 'updateField'].includes(node.type)) {
    const record = document.records.find(r => r.id === node.config.recordId);
    if (!record) throw new Error(tx('node.node_definition_.7'));
    const type: TypeDescriptor = { kind: 'record', id: record.id };
    const field = record.fields.find(f => f.id === node.config.field);
    if (node.type === 'record') { definition.inputs = record.fields; definition.outputs = [result(type)]; }
    else {
      if (!field) throw new Error(tx('node.node_definition_.8'));
      definition.inputs = [port('record', record.name, type), ...(node.type === 'updateField' ? [port('value', field.label, field.type, field.default)] : [])];
      definition.outputs = [result(node.type === 'field' ? field.type : type)];
    }
  }
  if (node.type === 'list') {
    // 项目类型写在节点属性里（真人 2026-11-28：以前每个项目都是「任意值」，所以手动填写只能填出数字，
    // 也没法拼一串作品定义）。选了具体类型就给每个项目同样的端口类型与默认值；
    // 定义类的项目没有默认值＝没填，编译期点名「缺少输入」，不当成 0。
    const itemType = constantType(node.config.itemType);
    definition.inputs = Array.from({ length: Math.max(0, Math.min(256, Number(node.config.count ?? 1))) }, (_, i) => port(`item${i}`, tx('enginegraph.11113', { p0: i + 1 }), itemType, itemType.kind === 'object' ? undefined : constantDefault(itemType)));
    // 「任意」的输出仍按第 1 项实际填的值现推（见 outputType），所以旧作品的列表照常连得出去。
    if (itemType.kind !== 'any') definition.outputs = [result(t.list(itemType))];
  }
  if (node.type === 'collection') {
    const operation = String(node.config.operation ?? 'length');
    if (['at', 'contains'].includes(operation)) definition.inputs.push(port(operation === 'at' ? 'index' : 'value', operation === 'at' ? tx('node.define_index') : tx('node.node_definition_.9'), operation === 'at' ? t.finite : t.any, 0));
    const fn = sharedSubgraphId(node) ? referenceSignature(node) : document.graphs.find(g => g.id === node.config.functionId);
    definition.outputs = [result(operation === 'sum' ? t.number : operation === 'length' || operation === 'count' ? t.finite : operation === 'contains' ? t.boolean : operation === 'at' || operation === 'find' ? t.optional(t.any) : operation === 'map' ? t.list(fn?.outputs[0]?.type ?? t.any) : t.list(t.any))];
  }
  if (node.type === 'call') {
    const fn = sharedSubgraphId(node) ? referenceSignature(node) : document.graphs.find(g => g.id === node.config.graphId);
    if (!fn || !['function', 'procedure'].includes(fn.kind)) throw new Error(tx('node.node_definition_.10'));
    definition.mode = fn.kind === 'function' ? 'pure' : 'action'; definition.passive = fn.kind === 'function';
    definition.inputs = [...(fn.kind === 'procedure' ? [execIn] : []), ...fn.inputs];
    definition.outputs = [...(fn.kind === 'procedure' ? [next] : []), ...fn.outputs]; definition.label = tx('enginegraph.11130', { p0: fn.name });
  }
  if (node.type.startsWith('kit:')) {
    const config = { ...definition.config, ...node.config };
    for (const [key, options] of Object.entries(definition.configOptions ?? {})) if (!options.some(([id]) => id === config[key])) throw new Error(tx('node.node_definition_'));
    for (const [key, value] of Object.entries(definition.config ?? {})) if (typeof value === 'boolean' && typeof config[key] !== 'boolean') throw new Error(tx('node.node_definition_.11'));
    if (node.type === 'kit:compareUnits' && !objectProperties.unit.some(p => p.id === config.property && ['number','finite'].includes(p.type.kind))) throw new Error(tx('node.node_definition_.12'));
    if (variableKits.has(node.type)) {
      const variable = document.variables.find(v => v.id === config.variableId);
      if (!variable) throw new Error(tx('node.node_definition_.6'));
      if (node.type === 'kit:firstTime' ? variable.type.kind !== 'boolean' : !['number', 'finite'].includes(variable.type.kind)) throw new Error(tx('node.node_definition_.13'));
      definition.passive = variable.scope === 'local';
    }
    if (propertyKits.has(node.type)) {
      const kind = String(config.object) as ObjectKind;
      const property = objectProperties[kind]?.find(p => p.id === config.property);
      if (!property) throw new Error(tx('node.node_definition_.4'));
      if ((node.type === 'kit:sortProperty' || node.type === 'kit:filterProperty' && !['==', '!=', 'contains', 'notContains'].includes(String(config.operator))) && !['number','finite','text','enum'].includes(property.type.kind)) throw new Error(tx('node.node_definition_.14'));
      if (node.type === 'kit:filterProperty' && ['contains', 'notContains'].includes(String(config.operator)) && !['list','text'].includes(property.type.kind)) throw new Error(tx('node.node_definition_.15'));
      if (['kit:aggregateProperty', 'kit:extremeProperty'].includes(node.type) && !['number','finite'].includes(property.type.kind)) throw new Error(tx('node.node_definition_.16'));
      if (node.type === 'kit:filterProperty' && ['contains','notContains'].includes(String(config.operator))) definition.inputs = definition.inputs.map(p => p.id === 'compare' ? { ...p, type: t.text, default: '' } : p);
      else
      definition.inputs = definition.inputs.map(p => p.id === 'list' ? { ...p, type: t.list(t.object(kind)) } : p.id === 'compare' ? { ...p, type: property.type, default: property.type.kind === 'boolean' ? false : property.type.kind === 'text' ? '' : property.type.kind === 'enum' ? property.type.values[0] : property.type.kind === 'optional' ? null : property.type.kind === 'list' ? [] : property.type.kind === 'object' ? undefined : 0 } : p);
    }
    if (predicateKits.has(node.type)) {
      const fn = sharedSubgraphId(node) ? referenceSignature(node) : document.graphs.find(g => g.id === config.functionId);
      if (!fn || fn.kind !== 'function' || fn.inputs.length !== 1 || fn.outputs.length !== 1 || fn.outputs[0].type.kind !== 'boolean') throw new Error(tx('node.node_definition_.17'));
      definition.inputs = definition.inputs.map(p => p.id === 'list' ? { ...p, type: t.list(fn.inputs[0].type) } : p);
    }
    if (['kit:whenPresent', 'kit:chooseOrOnly'].includes(node.type)) definition.outputRegions = { value: ['then'] };
    if (['kit:rangeSwitch', 'kit:enumSwitch'].includes(node.type)) {
      const values = config[node.type === 'kit:rangeSwitch' ? 'ranges' : 'cases'];
      if (!Array.isArray(values) || values.length > 16 || values.some(v => node.type === 'kit:rangeSwitch' ? !v || !Number.isFinite(v.min) || !Number.isFinite(v.max) || v.min > v.max : typeof v !== 'string') || node.type === 'kit:enumSwitch' && new Set(values).size !== values.length) throw new Error(tx('node.node_definition_.18'));
      definition.outputs = [...values.map((v, i) => port(`case${i}`, node.type === 'kit:rangeSwitch' ? String(v.label || `${v.min}–${v.max}`) : v, t.exec)), port('otherwise', tx('engine.s92'), t.exec), next];
    }
  }
  return definition;
}
export function graphTitle(graph: EffectGraph) { return graph.name || (graph.hook ? HOOK_LABELS[graph.hook] : graph.kind === 'passive' ? tx('node.graph_title_') : tx('node.define_.11')); }

export function outputType(node: GraphNode, output: string, graph: EffectGraph, document: EffectGraphDocument, visited = new Set<string>()): TypeDescriptor {
  if (visited.has(node.id)) return t.any;
  visited.add(node.id);
  const inputType = (key: string): TypeDescriptor => {
    const edge = graph.edges.find(e => e.target === node.id && e.targetPort === key && e.kind === 'data');
    const source = edge && graph.nodes.find(n => n.id === edge.source);
    if (source && edge) return outputType(source, edge.sourcePort, graph, document, visited);
    const value = Object.hasOwn(node.values, key) ? node.values[key] : nodeDefinition(node, graph, document).inputs.find(p => p.id === key)?.default;
    return value !== undefined ? valueType(value) : t.any;
  };
  if (node.type === 'kit:whenPresent' && output === 'value') return requiredType(inputType('value'));
  if (['kit:randomItem','kit:weightedChoice','kit:chooseOrOnly'].includes(node.type) && output === 'value') { const list = inputType('list'); const item = list.kind === 'list' ? list.item : t.any; return node.type === 'kit:chooseOrOnly' ? item : t.optional(item); }
  if (['kit:filterProperty','kit:sortProperty','kit:extremeProperty','kit:exclude','kit:slice','kit:insert','kit:partition','kit:uniqueProperty'].includes(node.type) && ['value','items','matching','remaining'].includes(output)) return inputType('list');
  if (node.type === 'properties') { const type = propertyInputType(node, graph, document, visited); return propertyPorts(type, document).find(p => p.id === output)?.type ?? t.any; }
  if (['capture', 'reroute'].includes(node.type)) return inputType('value');
  if (node.type === 'unwrap' || node.type === 'coalesce') { const type = inputType('value'); return type.kind === 'optional' ? type.item : type; }
  if (node.type === 'list') { const itemType = constantType(node.config.itemType); return t.list(itemType.kind === 'any' ? inputType('item0') : itemType); }
  if (node.type === 'forEach' && output === 'item' || ['choose', 'choosePublic'].includes(node.type) && output === 'value') { const type = inputType(['choose', 'choosePublic'].includes(node.type) ? 'options' : 'list'); return type.kind === 'list' ? type.item : t.any; }
  // FB-149：两颗多选节点的「结果」是被选项组成的列表（元素类型仍按「选项」那条现推）。
  if (['chooseMany', 'choosePublicMany'].includes(node.type) && output === 'value') { const type = inputType('options'); return type.kind === 'list' ? t.list(type.item) : t.list(t.any); }
  if (node.type === 'collection') {
    const type = inputType('list'), item = type.kind === 'list' ? type.item : t.any;
    if (['at', 'find'].includes(String(node.config.operation))) return t.optional(item);
    if (['filter', 'sort', 'unique'].includes(String(node.config.operation))) return t.list(item);
  }
  return nodeDefinition(node, graph, document).outputs.find(p => p.id === output)?.type ?? t.any;
}

/** Infer from the connection, never from a cached author-selected type. */
export function propertyInputType(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument, visited = new Set<string>()): TypeDescriptor {
  const edge = graph.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === 'object');
  const source = edge && graph.nodes.find(n => n.id === edge.source);
  try { return requiredType(source && edge ? outputType(source, edge.sourcePort, graph, document, new Set([...visited, node.id])) : Object.hasOwn(node.values, 'object') ? valueType(node.values.object) : t.any); } catch { return t.any; }
}
export function propertyPorts(type: TypeDescriptor, document: EffectGraphDocument): GraphPort[] {
  return type.kind === 'object' ? (objectProperties[type.object] ?? []).filter(p => (type.alternatives ?? []).every(kind => objectProperties[kind]?.some(other => other.id === p.id && JSON.stringify(other.type) === JSON.stringify(p.type)))) : type.kind === 'record' ? document.records.find(r => r.id === type.id)?.fields ?? [] : [];
}
