import { z } from 'zod';
import { tx } from '../text';
import type { Catalog, ContentPack, Definition, Hook } from '../types';
import { supportsInlineReserves, inlineReservesOf } from '../inlineReserves';
import { graphDocumentSchema, requireCompiledGraph } from './compiler';
import { cloneGraphDocument } from './editing';
import { copySubgraphDocument, localizeSharedSubgraphs } from './subgraphEditing';
import { sharedSubgraphId, sharedSubgraphDependencies } from './sharedSubgraphs';
import { createGraph, createNode, graphId, type EffectGraphDocument } from './types';

export interface SubgraphTemplate {
  id: string;
  name: string;
  sourceName?: string;
  displayName?: string;
  entryGraphId: string;
  document: EffectGraphDocument;
}

const templateId = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
export const subgraphTemplateNameLimit = 80;
const templateName = z.string().trim().max(subgraphTemplateNameLimit);
export const subgraphTemplateRenameSchema = z.object({ id: templateId, displayName: templateName });

const templateSchema = z.object({
  id: templateId,
  name: templateName.min(1),
  sourceName: z.string().trim().min(1).max(80).optional(),
  displayName: templateName.min(1).optional(),
  entryGraphId: z.string().min(1).max(100),
  document: graphDocumentSchema,
});

export function validateSubgraphTemplate(input: unknown): SubgraphTemplate {
  const template = templateSchema.parse(input) as SubgraphTemplate;
  const entry = templateEntry(template);
  if (!entry || template.document.graphs.some(graph => graph.id !== entry.id && graph.kind !== 'function' && graph.kind !== 'procedure')) throw new Error(tx('subgraph.invalid_entry'));
  const root = entry.kind === 'event' || entry.kind === 'passive';
  if (!root && template.document.variables.some(variable => variable.scope !== 'local')) throw new Error(tx('subgraph.scope'));
  if (sharedSubgraphDependencies(template.document).length) throw new Error(tx('subgraph.template_external'));
  requireCompiledGraph(template.document, templateOwner(template));
  return template;
}

/**
 * 模板按自身入口校验时用哪一副「作品形状」：储备专属事件（以及声明了储备变量的根模板）按储备效果校验，
 * 其余按 GIFT 卡——模板脱离原作品，订阅与摆放的判据都跟这一副走（FB-142 的模板编辑面也用它挂 GraphEditor）。
 */
export function templateOwner(template: Pick<SubgraphTemplate, 'id' | 'name' | 'entryGraphId' | 'document'>): Definition {
  const entry = templateEntry(template);
  const root = entry.kind === 'event' || entry.kind === 'passive';
  const meta = { id: template.id, name: template.name, author: '', description: '', revision: 1, scripts: [] };
  return root && entry.hook !== 'onReserveGain' && !template.document.variables.some(variable => variable.scope === 'reserve')
    ? { ...meta, kind: 'card', cardType: 'gift', cost: 0, level: 1, maxCopies: 0, hyper: false }
    : { ...meta, kind: 'reserve', unit: 'turn', stacking: 'stack' };
}

/**
 * FB-142：模板编辑面把这份定义递给 GraphEditor。计算／执行入口用「子图作品」那一副（公开入口受保护）；
 * 事件／常驻入口用 `templateOwner` 那一副（订阅与摆放判据跟校验同一份）。两种都带上 `entryGraphId`——
 * GraphEditor 按它保护入口图（画布先落在它上面、那颗图删不掉）。
 */
export function templateDefinition(template: SubgraphTemplate): Definition {
  const owner = templateOwner(template);
  const entry = templateEntry(template);
  return entry.kind === 'function' || entry.kind === 'procedure'
    ? { ...owner, kind: 'subgraph', entryGraphId: template.entryGraphId, effectGraph: template.document }
    : { ...owner, effectGraph: template.document, entryGraphId: template.entryGraphId } as Definition;
}

export type SubgraphTemplateKind = 'function' | 'procedure' | 'event' | 'passive';

/** FB-142（真人：「希望能够直接创建模板」）：不经过实际作品，直接造一颗新模板。
 * 计算／执行子图带「入口 → 返回」接好的起手骨架；事件根（带触发时机）与常驻根只带入口节点。
 * 参数与输出由作者在签名面板里加。 */
export function newSubgraphTemplate(kind: SubgraphTemplateKind, hook?: Hook, name?: string): SubgraphTemplate {
  const label = kind === 'function' ? tx('subgraph.function') : kind === 'procedure' ? tx('subgraph.procedure') : kind === 'event' ? tx('subgraph.event_kind') : tx('subgraph.passive_kind');
  const graph = createGraph(kind, tx('subgraph.template_new_name', { p0: label }), kind === 'event' ? hook : undefined);
  if (kind === 'function' || kind === 'procedure') {
    const returns = createNode('return', { x: 900, y: 120 });
    graph.nodes.push(returns);
    graph.edges.push({ id: graphId('e'), source: graph.nodes[0].id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' });
  }
  const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
  return validateSubgraphTemplate({ id: graphId('template'), name: (name ?? tx('subgraph.template_new_name', { p0: label })).slice(0, subgraphTemplateNameLimit), entryGraphId: graph.id, document });
}

export function makeSubgraphTemplate(document: EffectGraphDocument, entryGraphId: string, name: string, owner: Pick<Definition, 'id'> & { sourceName?: string }, privateReserves: Set<string>) {
  const entry = document.graphs.find(graph => graph.id === entryGraphId);
  const root = entry?.kind === 'event' || entry?.kind === 'passive';
  const sourceName = owner.sourceName?.trim() || undefined;
  const defaultName = sourceName ? tx('subgraph.template_source_name', { source: sourceName, name }) : name;
  return validateSubgraphTemplate({ id: graphId('template'), name: defaultName.slice(0, subgraphTemplateNameLimit), sourceName, entryGraphId,
    document: copySubgraphDocument(document, entryGraphId, privateReserves, owner.id, root) });
}

export function templateDisplayName(template: Pick<SubgraphTemplate, 'name' | 'sourceName' | 'displayName'>) {
  return template.displayName ?? template.name;
}

export function templateEntry(template: SubgraphTemplate) {
  return template.document.graphs.find(graph => graph.id === template.entryGraphId)!;
}

export function matchingTemplateRoot(document: EffectGraphDocument, template: SubgraphTemplate) {
  const entry = templateEntry(template);
  if (entry.kind !== 'event' && entry.kind !== 'passive') return undefined;
  return document.graphs.find(graph => graph.kind === entry.kind && graph.hook === entry.hook);
}

export function insertSubgraphTemplate(document: EffectGraphDocument, template: SubgraphTemplate, replaceRoot = false) {
  const existing = matchingTemplateRoot(document, template);
  if (existing && !replaceRoot) throw new Error(tx('subgraph.template_root_exists', { name: existing.name }));
  const copy = cloneGraphDocument(template.document);
  const entry = copy.graphs[template.document.graphs.findIndex(graph => graph.id === template.entryGraphId)];
  entry.name = templateDisplayName(template);
  const next = { ...document,
    graphs: [...document.graphs.filter(graph => graph.id !== existing?.id), ...copy.graphs],
    variables: [...document.variables, ...copy.variables],
    records: [...document.records, ...copy.records],
  };
  if (!graphDocumentSchema.safeParse(next).success) throw new Error(tx('subgraph.detach_size'));
  Object.assign(document, next);
  return entry;
}

export function legacyTemplateCatalog(templates: readonly SubgraphTemplate[]): Pick<Catalog, 'subgraphs'> {
  return { subgraphs: Object.fromEntries(templates.filter(template => ['function', 'procedure'].includes(templateEntry(template).kind)).map(template => [template.id, {
    id: template.id, name: template.name, kind: 'subgraph', entryGraphId: template.entryGraphId,
    effectGraph: template.document, revision: 1, author: '', description: '', scripts: [],
  }])) };
}

/** Converts the old authoring format. Frozen matches continue to use their original catalog. */
export function migrateSubgraphWorks(pack: ContentPack, existing: Pick<Catalog, 'subgraphs'> = {}) {
  const legacy = pack.definitions.filter(work => work.kind === 'subgraph');
  const subgraphs = { ...existing.subgraphs, ...Object.fromEntries(legacy.map(work => [work.id, work])) };
  let changed = !!legacy.length;
  const migrate = (definition: Definition): Definition => {
    let result = definition;
    if (definition.effectGraph && sharedSubgraphDependencies(definition.effectGraph).length) {
      changed = true;
      const effectGraph = structuredClone(definition.effectGraph);
      const calls = effectGraph.graphs.flatMap(graph => graph.nodes.filter(sharedSubgraphId).map(node => ({ graphId: graph.id, nodeId: node.id })));
      const { protectedCopy } = localizeSharedSubgraphs(effectGraph, calls, { subgraphs }, true);
      result = { ...definition, effectGraph, ...(protectedCopy ? { locked: true } : {}) };
    }
    if (supportsInlineReserves(result) && result.inlineReserves?.length) {
      const previous = result.inlineReserves;
      const inlineReserves = previous.map(reserve => migrate(reserve) as typeof reserve);
      if (inlineReserves.some((reserve, i) => reserve !== previous[i])) {
        result = { ...result, inlineReserves, ...(inlineReserves.some(reserve => reserve.locked) ? { locked: true } : {}) };
      }
    }
    return result;
  };
  const definitions = pack.definitions.filter(work => work.kind !== 'subgraph').map(migrate);
  const templates = legacy.flatMap(work => {
    if (work.locked) return [];
    const migrated = migrate(work);
    if (migrated.locked) return [];
    return [validateSubgraphTemplate({ id: work.id, name: work.name, entryGraphId: work.entryGraphId, document: migrated.effectGraph })];
  });
  return { pack: { ...pack, definitions }, templates, changed };
}
