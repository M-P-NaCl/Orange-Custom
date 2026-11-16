import { tx } from '../shared/text';
import { decodeGraphFile, encodeGraphFile, type GraphFile } from '../shared/graph/graphFiles';
import { graphTitle } from '../shared/graph/registry';
import { makeSubgraphTemplate, templateDisplayName, templateEntry } from '../shared/graph/subgraphTemplates';
import type { EffectGraphDocument } from '../shared/graph/types';

const maxGraphFileBytes = 8 * 1024 * 1024;
export function graphChoices(document: EffectGraphDocument) {
  return document.graphs.map(graph => ({ id: graph.id, name: graphTitle(graph), kind: graph.kind }));
}

export function fileGraphChoices(file: GraphFile) {
  if (file.kind === 'snapshot') return graphChoices(file.document).map(graph => ({ ...graph, name: templateDisplayName({ name: graph.name, sourceName: file.sourceName ?? (file.name || undefined) }) }));
  const templates = file.kind === 'subgraph' ? [file.template] : file.templates;
  return templates.map((item, index) => ({ id: String(index), name: templateDisplayName(item), kind: templateEntry(item).kind }));
}

export function chooseGraphTemplates(document: EffectGraphDocument, selected: string[], owner: { id: string; name: string }, privateReserves = new Set<string>()) {
  return graphChoices(document).filter(graph => selected.includes(graph.id)).map(graph =>
    makeSubgraphTemplate(document, graph.id, graph.name.slice(0, 80), { id: owner.id, sourceName: owner.name.trim().slice(0, 80) || undefined }, privateReserves));
}

export function chooseFileTemplates(file: GraphFile, selected: string[]) {
  if (file.kind === 'snapshot') return chooseGraphTemplates(file.document, selected, { id: 'graph-file', name: file.sourceName ?? file.name });
  const templates = file.kind === 'subgraph' ? [file.template] : file.templates;
  return templates.filter((_, index) => selected.includes(String(index)));
}

export async function readGraphFile(file: File) {
  if (file.size > maxGraphFileBytes) throw new Error(tx('workshop.s200'));
  return decodeGraphFile(await file.text(), file.name.replace(/\.[^.]+$/, ''));
}

export function downloadGraphFile(file: Parameters<typeof encodeGraphFile>[0]) {
  const name = file.kind === 'subgraph' ? file.template.name : file.name;
  const anchor = document.createElement('a');
  const blob = new Blob([encodeGraphFile(file)], { type: 'application/json' });
  if (blob.size > maxGraphFileBytes) throw new Error(tx('workshop.s200'));
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `${name}.ojgraph`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
