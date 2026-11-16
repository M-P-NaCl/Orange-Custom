import { tx } from '../text';
import { graphDocumentSchema } from './compiler';
import { validateSubgraphTemplate, type SubgraphTemplate } from './subgraphTemplates';
import type { EffectGraphDocument } from './types';

export type GraphFile =
  | { kind: 'snapshot'; name: string; sourceName?: string; document: EffectGraphDocument }
  | { kind: 'subgraph'; template: SubgraphTemplate }
  | { kind: 'subgraphs'; name: string; templates: SubgraphTemplate[] };

export function encodeGraphFile(file: GraphFile) {
  return JSON.stringify({ format: 'orange-node-graph', version: 1, ...file });
}

export function decodeGraphFile(text: string, fallbackName: string): GraphFile {
  const value = JSON.parse(text);
  const withSource = (template: SubgraphTemplate, source: string) => {
    const sourceName = source.trim().slice(0, 80);
    return !template.sourceName && sourceName && sourceName !== template.name ? { ...template, sourceName } : template;
  };
  if (value?.format === 'orange-node-graph') {
    if (value.version === 1 && value.kind === 'subgraphs' && typeof value.name === 'string' &&
        Array.isArray(value.templates) && value.templates.length > 0 && value.templates.length <= 128) {
      return { kind: 'subgraphs', name: value.name, templates: value.templates.map((template: unknown) => withSource(validateSubgraphTemplate(template), value.name)) };
    }
    if (value.version === 1 && value.kind === 'subgraph') return { kind: 'subgraph', template: withSource(validateSubgraphTemplate(value.template), fallbackName) };
    if (value.version === 1 && value.kind === 'snapshot' && typeof value.name === 'string') {
      const sourceName = typeof value.sourceName === 'string' ? value.sourceName.trim().slice(0, 80) : '';
      return { kind: 'snapshot', name: value.name, ...(sourceName ? { sourceName } : {}), document: graphDocumentSchema.parse(value.document) as EffectGraphDocument };
    }
    throw new Error(tx('subgraph.file_unsupported'));
  }
  return { kind: 'snapshot', name: fallbackName, document: graphDocumentSchema.parse(value) as EffectGraphDocument };
}
