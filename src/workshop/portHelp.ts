import { effectEventParameters } from '../shared/effectContext';
import { t } from '../shared/text';
import type { EffectGraph, GraphPort } from '../shared/graph/types';

type Direction = 'inputs' | 'outputs';
type PortNotes = Record<string, string>;

const reserveQuery = { target: t('port.reserve_query_target'), definition: t('port.reserve_query_definition') };
const handFilter = { player: t('port.hand_filter_player'), definition: t('port.hand_filter_definition'), minCost: t('port.hand_filter_min_cost'), maxCost: t('port.hand_filter_max_cost') };
const bounds = { min: t('port.bounds_min'), max: t('port.bounds_max') };

const inputs: Record<string, PortNotes> = {
  if: { condition: t('port.if_condition') },
  repeat: { count: t('port.repeat_count') },
  while: { condition: t('port.while_condition') },
  forEach: { list: t('port.for_each_list') },
  properties: { object: t('port.properties_object') },
  property: { object: t('port.property_object') },
  lookup: { id: t('port.lookup_id') },
  cast: { object: t('port.cast_object') },
  exists: { value: t('port.exists_value') },
  unwrap: { value: t('port.unwrap_value') },
  coalesce: { value: t('port.coalesce_value'), fallback: t('port.coalesce_fallback') },
  binary: { left: t('port.binary_left'), right: t('port.binary_right') },
  not: { value: t('port.not_value') },
  capture: { value: t('port.capture_value') },
  random: { min: t('port.random_min'), max: t('port.random_max') },
  rollDie: { target: t('port.roll_die_target') },
  // 真人 2026-12-15：「操作者」输入——由这位玩家来选择（没接＝效果拥有者）。
  choose: { options: t('port.choose_options'), operator: t('port.choose_operator') },
  // 「展示列表」（真人 2026-12-12）：只给「玩家」端口指定的那一个人看，对方只按「确认」不挑选。
  displayList: { options: t('port.display_list_options'), target: t('port.display_list_target') },
  setVariable: { value: t('port.set_variable_value') },
  field: { record: t('port.field_record') },
  updateField: { record: t('port.update_field_record'), value: t('port.update_field_value') },
  collection: { list: t('port.collection_list'), index: t('port.collection_index'), value: t('port.collection_value') },
  reroute: { value: t('port.reroute_value') },
  'action:damage': { target: t('port.reroute_target'), amount: t('port.reroute_amount') },
  'action:heal': { target: t('port.reroute_target.2'), amount: t('port.reroute_amount.2') },
  'action:change': { target: t('port.reroute_target.3'), amount: t('port.reroute_amount.3') },
  'action:draw': { target: t('port.reroute_target.4'), count: t('port.reroute_count') },
  'action:discard': { target: t('port.reroute_target.5'), count: t('port.reroute_count.2') },
  'action:giveCard': { target: t('port.reroute_target.6'), definition: t('port.reroute_definition') },
  'action:transferCard': { card: t('port.reroute_card'), target: t('port.reroute_target.7') },
  'action:discardCard': { card: t('port.reroute_card.2') },
  'action:move': { target: t('port.reroute_target.8'), panel: t('port.reroute_panel') },
  'action:battle': { target: t('port.reroute_target.9') },
  'action:knockOut': { target: t('port.reroute_target.10') },
  'action:revive': { target: t('port.reroute_target.11'), hp: t('port.reroute_hp') },
  'action:panel': { panel: t('port.reroute_panel.2') },
  'action:grantReserve': { target: t('port.reroute_target.12'), definition: t('port.reroute_definition.2'), duration: t('port.reroute_duration'), layers: t('port.reroute_layers') },
  // FB-138（真人 2026-12-14）：「随从」四颗节点的端口说明。
  getFollower: { target: t('port.reroute_target.23') },
  'action:grantFollower': { target: t('port.reroute_target.24'), definition: t('port.reroute_definition.6') },
  'action:swapFollower': { target: t('port.reroute_target.25') },
  'action:loseFollower': { target: t('port.reroute_target.26') },
  'action:endReserve': { target: t('port.reroute_target.13'), definition: t('port.reroute_definition.3') },
  'action:consumeReserve': { target: t('port.reroute_target.14'), definition: t('port.reroute_definition.4'), amount: t('port.reroute_amount.4') },
  'action:endReserveInstance': { reserve: t('port.reroute_reserve') },
  'action:consumeReserveInstance': { reserve: t('port.reroute_reserve.2'), amount: t('port.reroute_amount.5') },
  'action:passiveModifier': { target: t('port.reroute_target.15'), amount: t('port.reroute_amount.6') },
  // DEV-141（FB-121）：三个端口都是可选的，留空那一条口径要写出来（挂在谁身上／落在哪一格）。
  'action:showEffect': { target: t('port.show_effect_target'), panel: t('port.show_effect_panel'), text: t('port.show_effect_text') },
  'action:log': { text: t('port.reroute_text') },
  'kit:reserveLayers': reserveQuery,
  'kit:hasReserve': { ...reserveQuery, minimum: t('port.reroute_minimum') },
  'kit:reserveInstances': reserveQuery,
  'kit:reserveTime': reserveQuery,
  'kit:filterHand': handFilter,
  'kit:countHand': handFilter,
  'kit:hasCard': { player: t('port.hand_filter_player'), definition: t('port.reroute_definition.5'), minimum: t('port.reroute_minimum.2') },
  'kit:unitKind': { target: t('port.reroute_target.16') },
  'kit:otherPlayers': { player: t('port.reroute_player') },
  'kit:samePanel': { origin: t('port.reroute_origin') },
  'kit:opponent': { target: t('port.reroute_target.17') },
  'kit:health': { target: t('port.reroute_target.18') },
  'kit:compareUnits': { left: t('port.reroute_left'), right: t('port.reroute_right') },
  'kit:filterProperty': { list: t('port.reroute_list'), compare: t('port.reroute_compare') },
  'kit:sortProperty': { list: t('port.reroute_list.2') },
  'kit:extremeProperty': { list: t('port.reroute_list.3') },
  'kit:aggregateProperty': { list: t('port.reroute_list.4') },
  'kit:randomItem': { list: t('port.reroute_list.5') },
  'kit:weightedChoice': { list: t('port.reroute_list.6'), weights: t('port.reroute_weights') },
  'kit:chance': { percent: t('port.reroute_percent') },
  'kit:rollMany': { target: t('port.reroute_target.19'), count: t('port.reroute_count.3') },
  'kit:increment': { amount: t('port.reroute_amount.7') },
  'kit:counter': { amount: t('port.reroute_amount.8'), threshold: t('port.reroute_threshold') },
  'kit:clamp': { value: t('port.reroute_value.2'), ...bounds },
  'kit:toFinite': { value: t('port.reroute_value.3'), posInf: t('port.reroute_pos_inf'), negInf: t('port.reroute_neg_inf') },
  'kit:safeDivide': { numerator: t('port.reroute_numerator'), denominator: t('port.reroute_denominator'), fallback: t('port.reroute_fallback') },
  'kit:nonempty': { list: t('port.reroute_list.7') },
  'kit:whenPresent': { value: t('port.reroute_value.4') },
  // 真人 2026-12-15：与「玩家选择」共用「操作者」端口的说明。
  'kit:chooseOrOnly': { list: t('port.reroute_list.8'), operator: t('port.choose_operator') },
  'kit:inRange': { value: t('port.reroute_value.5'), ...bounds },
  'kit:rangeSwitch': { value: t('port.reroute_value.6') },
  'kit:enumSwitch': { value: t('port.reroute_value.7') },
  'kit:scale': { base: t('port.reroute_base'), percent: t('port.reroute_percent.2') },
  'kit:exclude': { list: t('port.reroute_list.9'), excluded: t('port.reroute_excluded') },
  'kit:slice': { list: t('port.reroute_list.10'), count: t('port.reroute_count.4') },
  // DEV-209：「插入列表」——「索引」不接（空值）＝加入尾部，这条口径要写在端口说明里。
  'kit:insert': { list: t('port.reroute_list.16'), item: t('port.reroute_insert_item'), index: t('port.reroute_insert_index') },
  'kit:quantify': { list: t('port.reroute_list.11') },
  'kit:partition': { list: t('port.reroute_list.12') },
  'kit:uniqueProperty': { list: t('port.reroute_list.13') },
  'kit:reserveBonus': { ...reserveQuery, perLayer: t('port.reroute_per_layer'), cap: t('port.reroute_cap') },
  'kit:shortfall': { current: t('port.reroute_current'), target: t('port.reroute_target.20') },
  'legacy:read': { target: t('port.reroute_target.21') },
  'legacy:reserveLayers': { target: t('port.reroute_target.22') },
  'legacy:length': { list: t('port.reroute_list.14') },
  'legacy:at': { list: t('port.reroute_list.15'), index: t('port.collection_index') },
  'legacy:set': { value: t('port.reroute_value.8') },
  'legacy:remember': { value: t('port.reroute_value.9') },
  'legacy:while': { condition: t('port.reroute_condition') },
};

const outputs: Record<string, PortNotes> = {
  entry: { next: t('port.entry_next') },
  if: { then: t('port.if_then'), else: t('port.if_else') },
  while: { condition: t('port.while_condition.2') },
  forEach: { item: t('port.for_each_item'), index: t('port.for_each_index') },
  literal: { value: t('port.literal_value') },
  context: { value: t('port.context_value') },
  property: { value: t('port.property_value') },
  lookup: { value: t('port.lookup_value') },
  cast: { value: t('port.cast_value') },
  exists: { value: t('port.exists_value.2') },
  'action:giveCard': { value: t('port.give_card_instance') },
  unwrap: { value: t('port.unwrap_value.2') },
  coalesce: { value: t('port.coalesce_value.2') },
  binary: { value: t('port.binary_value') },
  not: { value: t('port.not_value.2') },
  capture: { value: t('port.capture_value.2') },
  random: { value: t('port.random_value') },
  rollDie: { value: t('port.roll_die_value') },
  choose: { value: t('port.choose_value'), chosen: t('port.choose_chosen'), skipped: t('port.choose_skipped') },
  variable: { value: t('port.variable_value') },
  record: { value: t('port.record_value') },
  field: { value: t('port.field_value') },
  updateField: { value: t('port.update_field_value.2') },
  list: { value: t('port.list_value') },
  reroute: { value: t('port.reroute_value.10') },
  'kit:reserveLayers': { value: t('port.reroute_value.11') },
  // FB-138：「获取随从」的结果端口（result() 那族统一叫 value）。
  getFollower: { value: t('port.reroute_value.44') },
  'kit:hasReserve': { value: t('port.reroute_value.12') },
  'kit:reserveInstances': { value: t('port.reroute_value.13') },
  'kit:reserveTime': { min: t('port.reroute_min'), max: t('port.reroute_max'), permanent: t('port.reroute_permanent') },
  'kit:filterHand': { value: t('port.reroute_value.14') },
  'kit:countHand': { value: t('port.reroute_value.15') },
  'kit:hasCard': { value: t('port.reroute_value.16') },
  'kit:unitKind': { isPlayer: t('port.reroute_is_player'), isWild: t('port.reroute_is_wild'), isBoss: t('port.reroute_is_boss'), isFollower: t('port.reroute_is_follower'), player: t('port.reroute_player.2'), wild: t('port.reroute_wild'), boss: t('port.reroute_boss'), follower: t('port.reroute_follower') },
  'kit:otherPlayers': { value: t('port.reroute_value.17') },
  'kit:samePanel': { value: t('port.reroute_value.18') },
  'kit:opponent': { value: t('port.reroute_value.19') },
  'kit:health': { hp: t('port.reroute_hp.2'), maxHp: t('port.reroute_max_hp'), missing: t('port.reroute_missing'), excess: t('port.reroute_excess'), percent: t('port.reroute_percent.3'), full: t('port.reroute_full') },
  'kit:compareUnits': { difference: t('port.reroute_difference'), greater: t('port.reroute_greater'), equal: t('port.reroute_equal'), less: t('port.reroute_less') },
  'kit:filterProperty': { value: t('port.reroute_value.20') },
  'kit:sortProperty': { value: t('port.reroute_value.21') },
  'kit:extremeProperty': { extreme: t('port.reroute_extreme'), items: t('port.reroute_items') },
  'kit:aggregateProperty': { sum: t('port.reroute_sum'), min: t('port.reroute_min.2'), max: t('port.reroute_max.2') },
  'kit:randomItem': { value: t('port.reroute_value.22') },
  'kit:weightedChoice': { value: t('port.reroute_value.23') },
  'kit:chance': { then: t('port.reroute_then'), else: t('port.reroute_else'), success: t('port.reroute_success') },
  'kit:rollMany': { sum: t('port.reroute_sum.2'), rolls: t('port.reroute_rolls') },
  'kit:increment': { before: t('port.reroute_before'), value: t('port.reroute_value.24') },
  'kit:counter': { then: t('port.reroute_then.2'), else: t('port.reroute_else.2'), total: t('port.reroute_total'), value: t('port.reroute_value.25'), reached: t('port.reroute_reached') },
  'kit:clamp': { value: t('port.reroute_value.26') },
  'kit:toFinite': { value: t('port.reroute_value.27') },
  'kit:safeDivide': { value: t('port.reroute_value.28') },
  'kit:nonempty': { then: t('port.reroute_then.3'), else: t('port.reroute_else.3'), count: t('port.reroute_count.5') },
  'kit:whenPresent': { then: t('port.reroute_then.4'), else: t('port.reroute_else.4'), value: t('port.reroute_value.29') },
  'kit:chooseOrOnly': { then: t('port.reroute_then.5'), else: t('port.reroute_else.5'), value: t('port.reroute_value.30') },
  'kit:inRange': { value: t('port.reroute_value.31') },
  'kit:rangeSwitch': { otherwise: t('port.reroute_otherwise') },
  'kit:enumSwitch': { otherwise: t('port.reroute_otherwise.2') },
  'kit:scale': { value: t('port.reroute_value.32') },
  'kit:exclude': { value: t('port.reroute_value.33') },
  'kit:slice': { value: t('port.reroute_value.34') },
  'kit:insert': { value: t('port.reroute_value.45') },
  'kit:quantify': { any: t('port.reroute_any'), all: t('port.reroute_all') },
  'kit:partition': { matching: t('port.reroute_matching'), remaining: t('port.reroute_remaining') },
  'kit:uniqueProperty': { value: t('port.reroute_value.35') },
  'kit:reserveBonus': { value: t('port.reroute_value.36') },
  'kit:shortfall': { value: t('port.reroute_value.37') },
  'kit:firstTime': { then: t('port.reroute_then.6'), else: t('port.reroute_else.6'), first: t('port.reroute_first') },
  'legacy:read': { value: t('port.reroute_value.38') },
  'legacy:reserveLayers': { value: t('port.reroute_value.39') },
  'legacy:length': { value: t('port.reroute_value.40') },
  'legacy:at': { value: t('port.reroute_value.41') },
  'legacy:memory': { value: t('port.reroute_value.42') },
  'legacy:context': { value: t('port.reroute_value.43') },
};

const collectionResults: PortNotes = {
  length: t('port.reroute_count.5'),
  at: t('port.collection_results_at'),
  contains: t('port.collection_results_contains'),
  unique: t('port.collection_results_unique'),
  filter: t('port.collection_results_filter'),
  map: t('port.collection_results_map'),
  find: t('port.collection_results_find'),
  count: t('port.collection_results_count'),
  sum: t('port.collection_results_sum'),
  sort: t('port.collection_results_sort'),
};

export function portHelp(type: string, direction: Direction, port: GraphPort, config: Record<string, unknown>, graph: EffectGraph): string {
  const { id, label } = port;
  const input = direction === 'inputs';
  const legacy = type.startsWith('legacy:');
  const op = legacy ? type.slice(7) : type;

  if (port.type.kind === 'exec') {
    if (id === 'in') return type === 'return' ? t('port.port_help_') : t('port.port_help_.2');
    if (id === 'next') return outputs[op]?.next ?? t('port.port_help_.3');
    if (id === 'body') return op === 'forEach' ? t('port.port_help_.4') : op === 'scope' ? t('port.port_help_.5') : t('port.port_help_.6');
    if (id.startsWith('case')) return op === 'kit:rangeSwitch' ? t('workshopx.9273', { p0: label }) : t('workshopx.9274', { p0: label });
  } else {
    if (op === 'entry') {
      if (graph.kind === 'event' || graph.kind === 'passive') {
        if (id === 'self') return t('port.port_help_.7');
        if (id === 'game') return t('port.port_help_.8');
      }
      if (graph.kind === 'event' && graph.hook) {
        if (id === 'event') return t('port.port_help_.9');
        const eventNote = effectEventParameters(graph.hook).find(([key]) => key === id)?.[1];
        // 事件参数说明取自字典（graph.param.*），那几句写给「效果说明」看，用词与端口悬停不同：
        // 三个搜索词都是字典原文里的字样（数据不是文案，按 /g 统一处理，空文本原本只替换首处），
        // 换过去的三个说法已词条化。
        if (eventNote) return t('workshopx.9319', { p0: eventNote.replace(/作品 ID/g, t('workshopx.9316')).replace(/实例 ID/g, t('workshopx.9317')).replace(/空文本/g, t('workshopx.9318')) });
      }
      return t('enginegraph.11114', { p0: label });
    }
    if (op === 'return') return t('enginegraph.11115', { p0: label });
    if (op === 'call') return input ? t('workshopx.9275', { p0: label }) : t('workshopx.9276', { p0: label });
    if (op === 'record' && input) return t('enginegraph.11116', { p0: label });
    if (op === 'properties' && !input) return t('enginegraph.11117', { p0: label });
    if (op === 'list' && input) return t('enginegraph.11118', { p0: Number(id.slice(4)) + 1 });
    if (op === 'collection' && !input) {
      const operation = String(config.operation ?? 'length');
      if (Object.hasOwn(collectionResults, operation)) return collectionResults[operation];
    }
  }

  const notes = input ? inputs : outputs;
  const nodeNotes = notes[type] ?? (legacy ? notes[op] ?? notes[`action:${op}`] : undefined);
  if (nodeNotes && Object.hasOwn(nodeNotes, id)) return nodeNotes[id];
  return input ? t('workshopx.9277', { p0: label }) : t('workshopx.9278', { p0: label });
}
