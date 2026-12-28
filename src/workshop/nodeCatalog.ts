import { tx } from '../shared/text';
import { categoryLabel, compareCategories, metadataFor, nodeLibraryVisible, type NodeCategoryId, type NodeIdentity } from '../shared/graph/catalogMetadata';
import { nodeDefinitions, nodeDefinition } from '../shared/graph/registry';
import { nodePlacementProblems, recordNodeProblem } from '../shared/graph/placement';
import { recordSubgraphSafe } from '../shared/graph/sharedSubgraphs';
import { isRecordOnlyEvent } from '../shared/effectRoots';
import { createNode, type EffectGraph, type EffectGraphDocument } from '../shared/graph/types';
import { templateDisplayName, templateEntry, type SubgraphTemplate } from '../shared/graph/subgraphTemplates';
import type { Catalog, Definition } from '../shared/types';

export interface NodeCatalogItem {
  key: string; type: string; label: string; category: string;
  categoryId: NodeCategoryId; identity: NodeIdentity | 'preset' | 'localCall' | 'templateCall'; targetName?: string;
  config?: Record<string, unknown>; keywords?: string; disabledReason?: string;
}

/** These are insertion recipes, not additional registered node types. */
export function nodePresets(): NodeCatalogItem[] {
  const collection = (operation: string, label: string, keywords: string): NodeCatalogItem => ({
    key: `preset:collection:${operation}`, type: 'collection', label,
    categoryId: 'lists.query', category: categoryLabel('lists.query'), identity: 'preset', config: { operation, functionId: '' }, keywords,
  });
  return [
    { key: 'preset:concat', type: 'binary', label: tx('catalog.concat'), categoryId: 'values.text', category: categoryLabel('values.text'), identity: 'preset', config: { operator: 'concat' }, keywords: tx('catalog.concat_keywords') },
    collection('length', tx('catalog.length'), tx('catalog.length_keywords')),
    collection('at', tx('catalog.at'), tx('catalog.at_keywords')),
    collection('contains', tx('catalog.contains'), tx('catalog.contains_keywords')),
    collection('unique', tx('catalog.unique'), tx('catalog.unique_keywords')),
    collection('filter', tx('catalog.filter'), tx('catalog.filter_keywords')),
    collection('map', tx('catalog.map'), tx('catalog.map_keywords')),
    collection('find', tx('catalog.find'), tx('catalog.find_keywords')),
    collection('count', tx('catalog.count'), tx('catalog.count_keywords')),
    collection('sum', tx('catalog.sum'), tx('catalog.sum_keywords')),
    collection('sort', tx('catalog.sort'), tx('catalog.sort_keywords')),
  ];
}

export function matchesNodeSearch(item: Pick<NodeCatalogItem, 'type' | 'label' | 'category' | 'keywords'>, search: string, description = ''): boolean {
  const normalize = (text: string) => text.trim().toLowerCase().replaceAll(tx('catalog.old_deck'), tx('catalog.deck'));
  let aliases = item.keywords ?? '';
  if (item.type === 'kit:deckTop') aliases += ` ${tx('catalog.deck_top_aliases')}`;
  if (item.type === 'kit:discardTop') aliases += ` ${tx('catalog.discard_top_aliases')}`;
  return normalize(`${item.label} ${item.category} ${description} ${aliases}`).includes(normalize(search));
}

export interface GraphGuideContext { definitionId: string; document: EffectGraphDocument; graphId?: string }
export interface NodeCatalogContext {
  definition: Definition; document: EffectGraphDocument; graph?: EffectGraph;
  templates?: readonly SubgraphTemplate[]; catalog?: Catalog;
}

export function createNodeCatalog(document?: EffectGraphDocument, graph?: EffectGraph, templates: readonly SubgraphTemplate[] = [], includeHidden = false): NodeCatalogItem[] {
  const nodes: NodeCatalogItem[] = nodeDefinitions.filter(spec => includeHidden || nodeLibraryVisible(spec.type, graph?.kind)).map(spec => ({
    key: spec.type, label: spec.label, ...metadataFor(spec.type), category: categoryLabel(metadataFor(spec.type).categoryId), config: spec.config,
  }));
  nodes.push(...nodePresets());
  for (const target of document?.graphs ?? []) if (['function', 'procedure'].includes(target.kind) && target.id !== graph?.id) nodes.push({
    key: target.id, type: 'call', label: target.name, targetName: target.name, identity: 'localCall', categoryId: 'subgraphs.local', category: categoryLabel('subgraphs.local'), config: { graphId: target.id },
  });
  for (const template of templates) if (['function', 'procedure'].includes(templateEntry(template).kind)) nodes.push({
    key: template.id, type: 'call', label: templateDisplayName(template), targetName: templateDisplayName(template), identity: 'templateCall', categoryId: 'subgraphs.template', category: categoryLabel('subgraphs.template'), config: { templateId: template.id },
  });
  return nodes.sort(compareCategories);
}

export function nodeInsertionProblem(item: Pick<NodeCatalogItem, 'type' | 'config'>, { definition, document, graph, templates = [], catalog }: NodeCatalogContext): string | undefined {
  if (!graph) return;
  const template = templates.find(candidate => candidate.id === item.config?.templateId);
  const preview = template ? { ...templateEntry(template), id: '@template' } : undefined;
  const schema = preview ? { ...document, graphs: [...document.graphs, preview] } : document;
  const base = nodeDefinitions.find(candidate => candidate.type === item.type);
  if (!base) return;
  const node = { ...createNode(item.type), config: { ...base.config, ...item.config, ...(preview ? { graphId: preview.id } : {}) } };
  let spec = base;
  try { spec = nodeDefinition(node, graph, schema); } catch { /* Unconfigured variable, record or call stays addable. */ }
  const placement = nodePlacementProblems(node, spec, graph, definition)[0];
  if (placement) return placement;
  if (graph.kind === 'event' && isRecordOnlyEvent(definition, graph.hook, graph)) {
    const problem = recordNodeProblem(item.type);
    if (problem) return problem;
    if (item.type === 'call') {
      const target = template ? templateEntry(template) : document.graphs.find(candidate => candidate.id === item.config?.graphId);
      if (target) {
        const owner = { ...definition, effectGraph: template?.document ?? schema } as Definition;
        try { if (!recordSubgraphSafe({ work: owner, graph: target }, catalog ?? { subgraphs: {} })) return tx('subgraph.record_only'); }
        catch { /* Missing references remain compiler diagnostics. */ }
      }
    }
  }
}

export function catalogIdentityText(item: NodeCatalogItem): string {
  switch (item.identity) {
    case 'automatic': return tx('catalog.identity_automatic');
    case 'compatibility': return tx('catalog.identity_compatibility');
    case 'return': return tx('catalog.identity_return');
    case 'passive': return tx('catalog.identity_passive');
    case 'preset': return tx('catalog.identity_preset', { type: item.type, config: JSON.stringify(item.config) });
    case 'localCall': return tx('catalog.identity_local_call', { name: item.targetName ?? item.label });
    case 'templateCall': return tx('catalog.identity_template_call', { name: item.targetName ?? item.label });
    default: return tx('catalog.identity_node');
  }
}
