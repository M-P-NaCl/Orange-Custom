import type { Definition } from '../types';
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
export function synchronizeCardLibrary(definition: Definition, edited: EffectGraphDocument): Definition {
  if (definition.kind !== 'card') return definition;
  return { ...definition,
    effectGraph: shareGraphLibrary(migrateLegacyEffects(definition).document, edited),
    inlineReserves: definition.inlineReserves?.map(r => ({ ...r, effectGraph: shareGraphLibrary(migrateLegacyEffects(r).document, edited) })),
  };
}
