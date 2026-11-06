import { nodeDefinition, nodeDefinitions, outputType } from '../shared/graph/registry';
import type { EffectGraph, EffectGraphDocument, GraphNode, NodeDefinition } from '../shared/graph/types';

/** Incomplete drafts still need a name, ports, and instructions. Compilation stays strict. */
export function nodePresentation(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument): { spec: NodeDefinition; issue?: string } {
  try { const spec = nodeDefinition(node, graph, document); if (node.type.startsWith('kit:')) spec.outputs = spec.outputs.map(p => p.type.kind === 'exec' ? p : { ...p, type: outputType(node, p.id, graph, document) }); return { spec }; }
  catch (error) {
    const base = nodeDefinitions.find(definition => definition.type === node.type);
    const spec: NodeDefinition = base ? structuredClone(base) : { type: node.type, label: node.type, category: '待配置', description: '请检查节点配置。', mode: 'pure', passive: false, inputs: [], outputs: [] };
    return { spec, issue: error instanceof Error ? error.message : '节点配置未完成' };
  }
}
