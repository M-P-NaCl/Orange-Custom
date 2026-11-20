import { nodeCategories, nodeMetadata, type NodeMetadata } from '../shared/graph/catalogMetadata';
import { nodeDefinition, nodeDefinitions } from '../shared/graph/registry';
import { createGraph, createNode, type NodeDefinition } from '../shared/graph/types';
import { nodePresets, type NodeCatalogItem } from './nodeCatalog';

/** Pure validation also accepts altered inputs so missing/duplicate metadata can be tested. */
export function nodeCatalogProblems(
  definitions: readonly NodeDefinition[] = nodeDefinitions,
  presets: readonly NodeCatalogItem[] = nodePresets(),
  categories: readonly { id: string; label: string }[] = nodeCategories,
  metadata: readonly NodeMetadata[] = nodeMetadata,
): string[] {
  const problems: string[] = [];
  const duplicate = (values: readonly string[], name: string) => {
    const seen = new Set<string>();
    for (const value of values) { if (seen.has(value)) problems.push(`Duplicate ${name}: ${value}`); seen.add(value); }
  };
  duplicate(categories.map(item => item.id), 'category ID');
  duplicate(definitions.map(item => item.type), 'registered type');
  duplicate(metadata.map(item => item.type), 'node metadata');
  duplicate([...definitions.map(item => item.type), ...presets.map(item => item.key)], 'catalog key');
  const folders = new Map(categories.map(item => [item.id, item.label]));
  const types = new Map(definitions.map(item => [item.type, item]));
  const identities = new Set(['node', 'automatic', 'compatibility', 'return', 'passive']);
  for (const item of categories) if (!item.id || item.label.split('/').some(part => !part.trim())) problems.push(`Invalid category: ${item.id}`);
  for (const item of metadata) {
    if (!types.has(item.type)) problems.push(`Metadata has no registered type: ${item.type}`);
    if (!identities.has(item.identity)) problems.push(`Missing or invalid identity: ${item.type}`);
    if (!folders.has(item.categoryId)) problems.push(`Unknown metadata category: ${item.type}`);
  }
  for (const spec of definitions) {
    const item = metadata.find(item => item.type === spec.type);
    if (!item) problems.push(`Missing node metadata: ${spec.type}`);
    if (!spec.categoryId || !folders.has(spec.categoryId)) problems.push(`Unknown node category: ${spec.type}`);
    else if (item?.categoryId !== spec.categoryId || folders.get(spec.categoryId) !== spec.category) problems.push(`Category mismatch: ${spec.type}`);
  }
  const graph = createGraph('function', '@audit');
  for (const preset of presets) {
    const base = types.get(preset.type);
    if (!base) { problems.push(`Unknown preset type: ${preset.key}`); continue; }
    if (!folders.has(preset.categoryId) || folders.get(preset.categoryId) !== preset.category) problems.push(`Unknown or mismatched preset category: ${preset.key}`);
    if (preset.identity !== 'preset') problems.push(`Missing preset identity: ${preset.key}`);
    for (const [key, value] of Object.entries(preset.config ?? {})) if (!Object.hasOwn(base.config ?? {}, key) || typeof value !== typeof base.config?.[key]) problems.push(`Invalid preset configuration: ${preset.key}.${key}`);
    try { nodeDefinition({ ...createNode(preset.type), config: { ...base.config, ...preset.config } }, graph, { version: 2, graphs: [graph], variables: [], records: [] }); }
    catch (error) { problems.push(`Invalid preset configuration: ${preset.key}: ${String(error)}`); }
  }
  return problems;
}
