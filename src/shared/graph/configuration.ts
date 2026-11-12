import { nodeDefinition, nodeDefinitions, objectProperties } from './registry';
import { objectLabels, type EffectGraphDocument, type EffectGraph, type GraphNode, type ObjectKind, type NodeDefinition } from './types';
import { PANEL_LABELS, STAT_LABELS, CARD_LABELS } from '../labels';
// FB-058：「属性固定」可钉的属性清单与 zod 校验同源（shared/statFixes.ts），这里只负责把它翻成下拉项。
import { FIXABLE_STATS } from '../statFixes';
import { t } from '../text';
function configurationPresentation(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) { try { return { spec: nodeDefinition(node, graph, document), issue: undefined as string | undefined }; } catch (error) { const spec: NodeDefinition = nodeDefinitions.find(n => n.type === node.type) ?? { type:node.type,label:node.type,category:t('graph.fallback.category'),description:t('graph.fallback.description'),mode:'pure',passive:false,inputs:[],outputs:[] }; return { spec, issue: error instanceof Error ? error.message : t('graph.fallback.issue') }; } }
export function nodeConfigFields(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) {
  const options: Record<string, [string, string][]> = {
    panelType: Object.entries(PANEL_LABELS),
    object: Object.entries(objectLabels), operator: ['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or'].map(v => [v, v]),
        key: node.type === 'context' ? [['self', t('graph.option.context_self')], ['game', t('graph.option.context_game')], ['event', t('graph.option.context_event')], ['reserve', t('graph.option.context_reserve')], ['battle', t('graph.option.context_battle')], ['cardInstance', t('graph.option.context_card_instance')]] : [],
    valueType: [['number', t('graph.option.value_type_number')], ['finite', t('graph.option.value_type_finite')], ['boolean', t('graph.option.value_type_boolean')], ['text', t('graph.option.value_type_text')]],
    variableId: document.variables.map(v => [v.id, v.name]), recordId: document.records.map(r => [r.id, r.name]),
    graphId: document.graphs.filter(g => ['function', 'procedure'].includes(g.kind) && g.id !== graph.id).map(g => [g.id, g.name]), functionId: document.graphs.filter(g => g.kind === 'function' && g.id !== graph.id).map(g => [g.id, g.name]),
    operation: [['length', t('graph.option.operation_length')], ['at', t('graph.option.operation_at')], ['contains', t('graph.option.operation_contains')], ['unique', t('graph.option.operation_unique')], ['filter', t('graph.option.operation_filter')], ['map', t('graph.option.operation_map')], ['find', t('graph.option.operation_find')], ['count', t('graph.option.operation_count')], ['sum', t('graph.option.operation_sum')], ['sort', t('graph.option.operation_sort')]],
    stat: (node.type.endsWith(':passiveModifier') ? ['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses', 'diceCount', 'diceMultiply'] : node.type.endsWith(':fixStat') ? FIXABLE_STATS : node.type.endsWith(':change') ? ['hp', 'maxHp', 'handKeep', 'stars', 'wins'] : ['hp', 'maxHp', 'handKeep', 'cardUses', 'stars', 'wins', 'atk', 'def', 'evd', 'rec', 'move']).map(v => [v, STAT_LABELS[v as keyof typeof STAT_LABELS] ?? v]),
    mode: node.type === 'action:restrictCardUse' ? [['cannot', t('graph.option.card_mode_cannot')], ['canOnly', t('graph.option.card_mode_can_only')]] : node.type === 'action:adjustCardCost' ? [['add', t('graph.option.card_cost_add')], ['multiply', t('graph.option.card_cost_multiply')]] : node.type.includes('draw') ? [['draw', t('graph.option.mode_draw')], ['take', t('graph.option.mode_take')]] : [['layers', t('graph.option.mode_layers')], ['duration', t('graph.option.mode_duration')]],
    // FB-056：「使用卡片限制」的几颗下拉；费用与等级用数字输入框（-1 是不限），标签是逗号分隔的文本框。
    cardType: node.type === 'action:restrictCardUse' ? [['all', t('graph.option.card_type_all')], ...Object.entries(CARD_LABELS)] : [],
    hyper: node.type === 'action:restrictCardUse' ? [['all', t('graph.option.card_type_all')], ['yes', t('graph.option.hyper_yes')], ['no', t('graph.option.hyper_no')]] : [],
    tagMode: node.type === 'action:restrictCardUse' ? [['any', t('graph.option.tag_mode_any')], ['all', t('graph.option.tag_mode_all')]] : [],
    // FB-018：「加入卡组」的放置位置。
    position: [['top', t('graph.option.position_top')], ['bottom', t('graph.option.position_bottom')]],
    property: (objectProperties[String(node.config.object ?? 'unit') as ObjectKind] ?? []).map(p => [p.id, p.label]),
    field: document.records.find(r => r.id === node.config.recordId)?.fields.map(f => [f.id, f.label]) ?? [],
  };
  const labels: Record<string, string> = { cardType: t('graph.field_label.card_type'), hyper: t('graph.field_label.hyper'), excludeKO: t('graph.field_label.exclude_ko'), excludeSelf: t('graph.field_label.exclude_self'), descending: t('graph.field_label.descending'), highest: t('graph.field_label.highest'), reset: t('graph.field_label.reset'), end: t('graph.field_label.end'), includeMin: t('graph.field_label.include_min'), includeMax: t('graph.field_label.include_max'), rounding: t('graph.field_label.rounding'), ranges: t('graph.field_label.ranges'), cases: t('graph.field_label.cases'), object: t('graph.field_label.object'), property: t('graph.field_label.property'), key: t('graph.field_label.key'), valueType: t('graph.field_label.value_type'), operator: t('graph.field_label.operator'), variableId: t('graph.field_label.variable_id'), recordId: t('graph.field_label.record_id'), graphId: t('graph.field_label.graph_id'), functionId: t('graph.field_label.function_id'), operation: t('graph.field_label.operation'), field: t('graph.field_label.field'), count: t('graph.field_label.count'), stat: t('graph.field_label.stat'), mode: t('graph.field_label.mode'), costMin: t('graph.field_label.cost_min'), costMax: t('graph.field_label.cost_max'), levelMin: t('graph.field_label.level_min'), levelMax: t('graph.field_label.level_max'), tags: t('graph.field_label.tags'), tagMode: t('graph.field_label.tag_mode'), label: t('graph.field_label.label'), text: t('graph.field_label.text'), name: t('graph.field_label.name'), reserveId: t('graph.field_label.reserve_id'), cardId: t('graph.field_label.card_id'), panelType: t('graph.field_label.panel_type'), turnScope: t('graph.field_label.turn_scope') };
  const { spec, issue } = configurationPresentation(node, graph, document);
  Object.assign(options, spec.configOptions);
  const config = { ...spec.config, ...node.config };
  // FB-056：这两条常驻节点的 mode 换成语义具体的字段名（共用的「方式」在这两个节点上看不出在选什么）。
  if (node.type === 'action:restrictCardUse') labels.mode = t('graph.field_label.card_use_mode');
  if (node.type === 'action:adjustCardCost') labels.mode = t('graph.field_label.cost_mode');
  // FB-058：这颗节点上的「属性」写全一点（共用的两个字在那儿看不出是「要固定的那一项」）。
  if (node.type === 'action:fixStat') labels.stat = t('graph.field_label.stat_fix');
  return { options, labels, spec, issue, config };
}

