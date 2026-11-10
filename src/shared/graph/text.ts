import type { EffectGraphDocument, EffectGraph, GraphNode } from './types';
import { t } from '../text';
import { nodeDefinition } from './registry';
import { contentLinkMarkup, definitionReferenceKind } from '../contentLinks';
import { displayValue } from '../effectValues';

export function graphEffectText(document: EffectGraphDocument, graphId: string): string {
  const graph = document.graphs.find(g => g.id === graphId); if (!graph) return t('engine.plain_74');
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const next = (id: string, port = 'next') => graph.edges.find(e => e.kind === 'exec' && e.source === id && e.sourcePort === port)?.target;
  function value(node: GraphNode, port: string, depth = 0): string {
    if (depth > 12) return '…';
    const edge = graph!.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === port);
    if (edge) {
      const source = nodes.get(edge.source); if (!source) return t('engine.plain_75');
      const spec = nodeDefinition(source, graph!, document);
      if (source.type === 'literal') return displayValue(source.values.value ?? 0);
      if (source.type === 'properties') return t('enginegraph.11150', { p0: value(source, 'object', depth + 1), p1: spec.outputs.find(p => p.id === edge.sourcePort)?.label ?? edge.sourcePort });
      if (source.type === 'property') return t('enginegraph.11150', { p0: value(source, 'object', depth + 1), p1: spec.label.split(' · ')[1] });
      if (source.type === 'binary') return `（${value(source, 'left', depth + 1)} ${String(source.config.operator)} ${value(source, 'right', depth + 1)}）`;
      return source.label ?? (source.type === 'entry' ? spec.outputs.find(p => p.id === edge.sourcePort)?.label ?? t('engine.plain_76') : spec.label);
    }
    const input = nodeDefinition(node, graph!, document).inputs.find(p => p.id === port);
    const constant = Object.hasOwn(node.values, port) ? node.values[port] : input?.default;
    // A constant that pins a stored work becomes a details link for that kind of work.
    if (constant && typeof constant === 'object' && '$ref' in constant && typeof constant.id === 'string') {
      const kind = definitionReferenceKind(constant.$ref);
      if (kind) return contentLinkMarkup(kind, constant.id, constant.id);
    }
    return constant === undefined ? t('engine.plain_77') : displayValue(constant);
  }
  const lines: string[] = [], visited = new Set<string>();
  function walk(start: string | undefined, depth: number) {
    let cursor = start;
    while (cursor && lines.length < 300) {
      if (visited.has(cursor)) { lines.push(t('engine.plain_78')); return; } visited.add(cursor);
      const node = nodes.get(cursor); if (!node) return;
      const spec = nodeDefinition(node, graph!, document), prefix = '　'.repeat(depth);
      const inputs = spec.inputs.filter(p => p.type.kind !== 'exec').map(p => `${p.label}：${value(node, p.id)}`).join('；');
      if (node.type !== 'entry') lines.push(`${prefix}${node.label ?? spec.label}${inputs ? `（${inputs}）` : ''}`);
      for (const port of spec.outputs.filter(p => p.type.kind === 'exec' && p.id !== 'next')) {
        if (!next(node.id, port.id)) continue;
        lines.push(`${prefix} ${port.label}：`); walk(next(node.id, port.id), depth + 1);
      }
      cursor = next(node.id);
    }
  }
  walk(graph.nodes.find(n => n.type === 'entry')?.id, 0);
  return lines.join('\n') || t('engine.plain_79');
}
