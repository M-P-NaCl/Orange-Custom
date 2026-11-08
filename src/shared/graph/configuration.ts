import { nodeDefinition, nodeDefinitions, objectProperties } from './registry';
import { objectLabels, type EffectGraphDocument, type EffectGraph, type GraphNode, type ObjectKind, type NodeDefinition } from './types';
import { PANEL_LABELS, STAT_LABELS } from '../labels';
function configurationPresentation(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) { try { return { spec: nodeDefinition(node, graph, document), issue: undefined as string | undefined }; } catch (error) { const spec: NodeDefinition = nodeDefinitions.find(n => n.type === node.type) ?? { type:node.type,label:node.type,category:'待配置',description:'请检查节点配置。',mode:'pure',passive:false,inputs:[],outputs:[] }; return { spec, issue: error instanceof Error ? error.message : '配置无效' }; } }
export function nodeConfigFields(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) {
  const options: Record<string, [string, string][]> = {
    panelType: Object.entries(PANEL_LABELS),
    object: Object.entries(objectLabels), operator: ['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or'].map(v => [v, v]),
    key: node.type === 'context' ? [['self', '效果拥有者'], ['game', '对局'], ['event', '本次事件'], ['reserve', '当前储备实例'], ['battle', '当前战斗'], ['cardInstance', '这张卡片实例 ID']] : [],
    valueType: [['number', '数值（支持 ∞）'], ['finite', '有限数值'], ['boolean', '布尔'], ['text', '文本']],
    variableId: document.variables.map(v => [v.id, v.name]), recordId: document.records.map(r => [r.id, r.name]),
    graphId: document.graphs.filter(g => ['function', 'procedure'].includes(g.kind) && g.id !== graph.id).map(g => [g.id, g.name]), functionId: document.graphs.filter(g => g.kind === 'function' && g.id !== graph.id).map(g => [g.id, g.name]),
    operation: [['length', '长度'], ['at', '索引项'], ['contains', '包含'], ['unique', '去重'], ['filter', '筛选'], ['map', '映射'], ['find', '查找'], ['count', '条件计数'], ['sum', '求和'], ['sort', '稳定排序']],
    stat: (node.type.endsWith(':passiveModifier') ? ['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses', 'diceCount', 'diceMultiply'] : node.type.endsWith(':change') ? ['hp', 'maxHp', 'handKeep', 'stars', 'wins'] : ['hp', 'maxHp', 'handKeep', 'cardUses', 'stars', 'wins', 'atk', 'def', 'evd', 'rec', 'move']).map(v => [v, STAT_LABELS[v as keyof typeof STAT_LABELS] ?? v]),
    mode: node.type.includes('draw') ? [['draw', '抽牌'], ['take', '取牌']] : [['layers', '层数'], ['duration', '时间']],
    // FB-018：「加入卡组」的放置位置。
    position: [['top', '牌堆顶部（下次先抽到）'], ['bottom', '牌堆底部']],
    property: (objectProperties[String(node.config.object ?? 'unit') as ObjectKind] ?? []).map(p => [p.id, p.label]),
    field: document.records.find(r => r.id === node.config.recordId)?.fields.map(f => [f.id, f.label]) ?? [],
  };
  const labels: Record<string, string> = { cardType: '卡片类型', hyper: 'Hyper 条件', excludeKO: '排除倒地玩家', excludeSelf: '排除自身', descending: '降序', highest: '取最大值', reset: '达到阈值后', end: '从末尾取', includeMin: '包含下限', includeMax: '包含上限', rounding: '取整方式', ranges: '数值区间', cases: '枚举分支', object: '对象类型', property: '属性', key: '上下文', valueType: '常量类型', operator: '运算', variableId: '变量', recordId: '结构', graphId: '子图', functionId: '计算子图', operation: '查询方式', field: '字段', count: '项数', stat: '属性', mode: '方式', label: '选择提示', text: '注释内容', name: '变量名', reserveId: '储备定义 ID', cardId: '卡片定义 ID', panelType: '格子类型', turnScope: '回合范围' };
  const { spec, issue } = configurationPresentation(node, graph, document);
  Object.assign(options, spec.configOptions);
  const config = { ...spec.config, ...node.config };
  return { options, labels, spec, issue, config };
}

