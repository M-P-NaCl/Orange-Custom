import type { Definition } from '../types';
import { supportsInlineReserves } from '../inlineReserves';
import { graphId, type EffectGraphDocument } from './types';
import { migrateLegacyEffects } from './migration';

/** Card-local types and functions travel inside each inline definition for standalone execution. */
export function shareGraphLibrary(document: EffectGraphDocument, shared: EffectGraphDocument): EffectGraphDocument {
  const functions = shared.graphs.filter(g => g.kind === 'function' || g.kind === 'procedure');
  const localVariables = shared.variables.filter(v => v.scope === 'local');
  const roots = structuredClone(document.graphs.filter(g => g.kind !== 'function' && g.kind !== 'procedure'));
  const occupied = new Set(functions.flatMap(g => [g.id, ...g.nodes.map(n => n.id)]));
  for (const graph of roots) {
    if (occupied.has(graph.id)) graph.id = graphId('g');
    occupied.add(graph.id);
    const renamed = new Map<string, string>();
    for (const node of graph.nodes) { if (occupied.has(node.id)) { const previous = node.id; node.id = graphId(); renamed.set(previous, node.id); } occupied.add(node.id); }
    for (const node of graph.nodes) if (node.group) node.group = renamed.get(node.group) ?? node.group;
    for (const edge of graph.edges) { edge.source = renamed.get(edge.source) ?? edge.source; edge.target = renamed.get(edge.target) ?? edge.target; }
  }
  return { ...document, graphs: [...roots, ...structuredClone(functions)], records: structuredClone(shared.records), variables: [...document.variables.filter(v => v.scope !== 'local'), ...structuredClone(localVariables)] };
}
/**
 * 作品主图编辑后，把子图 / 结构 / local 变量同步给它携带的每一张卡内储备。
 * FB-054：卡片与角色都有这个容器，函数名里的 card 是历史叫法，判定按 `supportsInlineReserves` 走。
 */
export function synchronizeCardLibrary(definition: Definition, edited: EffectGraphDocument): Definition {
  if (!supportsInlineReserves(definition)) return definition;
  return { ...definition,
    effectGraph: shareGraphLibrary(migrateLegacyEffects(definition).document, edited),
    inlineReserves: definition.inlineReserves?.map(r => ({ ...r, effectGraph: shareGraphLibrary(migrateLegacyEffects(r).document, edited) })),
  };
}
