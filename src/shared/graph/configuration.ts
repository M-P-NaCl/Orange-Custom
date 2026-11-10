import { nodeDefinition, nodeDefinitions, objectProperties } from './registry';
import { objectLabels, type EffectGraphDocument, type EffectGraph, type GraphNode, type ObjectKind, type NodeDefinition } from './types';
import { PANEL_LABELS, STAT_LABELS } from '../labels';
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
    stat: (node.type.endsWith(':passiveModifier') ? ['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses', 'diceCount', 'diceMultiply'] : node.type.endsWith(':change') ? ['hp', 'maxHp', 'handKeep', 'stars', 'wins'] : ['hp', 'maxHp', 'handKeep', 'cardUses', 'stars', 'wins', 'atk', 'def', 'evd', 'rec', 'move']).map(v => [v, STAT_LABELS[v as keyof typeof STAT_LABELS] ?? v]),
    mode: node.type.includes('draw') ? [['draw', t('graph.option.mode_draw')], ['take', t('graph.option.mode_take')]] : [['layers', t('graph.option.mode_layers')], ['duration', t('graph.option.mode_duration')]],
    // FB-018：「加入卡组」的放置位置。
    position: [['top', t('graph.option.position_top')], ['bottom', t('graph.option.position_bottom')]],
    property: (objectProperties[String(node.config.object ?? 'unit') as ObjectKind] ?? []).map(p => [p.id, p.label]),
    field: document.records.find(r => r.id === node.config.recordId)?.fields.map(f => [f.id, f.label]) ?? [],
  };
  const labels: Record<string, string> = { cardType: t('graph.field_label.card_type'), hyper: t('graph.field_label.hyper'), excludeKO: t('graph.field_label.exclude_ko'), excludeSelf: t('graph.field_label.exclude_self'), descending: t('graph.field_label.descending'), highest: t('graph.field_label.highest'), reset: t('graph.field_label.reset'), end: t('graph.field_label.end'), includeMin: t('graph.field_label.include_min'), includeMax: t('graph.field_label.include_max'), rounding: t('graph.field_label.rounding'), ranges: t('graph.field_label.ranges'), cases: t('graph.field_label.cases'), object: t('graph.field_label.object'), property: t('graph.field_label.property'), key: t('graph.field_label.key'), valueType: t('graph.field_label.value_type'), operator: t('graph.field_label.operator'), variableId: t('graph.field_label.variable_id'), recordId: t('graph.field_label.record_id'), graphId: t('graph.field_label.graph_id'), functionId: t('graph.field_label.function_id'), operation: t('graph.field_label.operation'), field: t('graph.field_label.field'), count: t('graph.field_label.count'), stat: t('graph.field_label.stat'), mode: t('graph.field_label.mode'), label: t('graph.field_label.label'), text: t('graph.field_label.text'), name: t('graph.field_label.name'), reserveId: t('graph.field_label.reserve_id'), cardId: t('graph.field_label.card_id'), panelType: t('graph.field_label.panel_type'), turnScope: t('graph.field_label.turn_scope') };
  const { spec, issue } = configurationPresentation(node, graph, document);
  Object.assign(options, spec.configOptions);
  const config = { ...spec.config, ...node.config };
  return { options, labels, spec, issue, config };
}

