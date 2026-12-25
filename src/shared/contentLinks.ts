import type { ContentKind, Definition } from './types';

/** Every kind of work can be the target of a details link: `[显示文字](kind:id)`. */
export type ContentLinkKind = ContentKind;

/** A piece of authored or generated effect text: plain string, or a link into another definition's details. */
export type ContentLink = { label: string; kind: ContentLinkKind; id: string };
export type ContentLinkPart = string | ContentLink;

/** Ids gathered per kind while inspecting one work. */
export type ContentReferences = Record<ContentLinkKind, Set<string>>;

export function emptyContentReferences(): ContentReferences {
  return { card: new Set(), character: new Set(), map: new Set(), reserve: new Set(), global: new Set(), subgraph: new Set(), active: new Set() };
}

const linkPattern = /\[([^\]\r\n]+)\]\((card|character|map|reserve|global|subgraph):([A-Za-z0-9_-]{1,80})\)/g;

/** Splits text into plain runs and `[label](card:id)` / `[label](character:id)` / `[label](map:id)` / `[label](reserve:id)` links. */
export function authoredContentLinks(text: string): ContentLinkPart[] {
  const parts: ContentLinkPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(linkPattern)) {
    parts.push(text.slice(cursor, match.index), { label: match[1], kind: match[2] as ContentLinkKind, id: match[3] });
    cursor = match.index + match[0].length;
  }
  parts.push(text.slice(cursor));
  return parts;
}

export function contentLinkMarkup(kind: ContentLinkKind, name: string, id: string) {
  return `[${name.replace(/[\]\r\n]/g, ' ')}](${kind}:${id})`;
}

export function isContentLinkPart(part: ContentLinkPart): part is ContentLink {
  return typeof part !== 'string';
}

/** Graph object kinds that name a stored work, mapped to the link kind that opens its details. */
const definitionRefKinds = new Map<string, ContentLinkKind>([
  ['cardDefinition', 'card'], ['reserveDefinition', 'reserve'], ['character', 'character'], ['map', 'map'],
]);

export function definitionReferenceKind(ref: unknown): ContentLinkKind | undefined {
  return typeof ref === 'string' ? definitionRefKinds.get(ref) : undefined;
}

/**
 * Collects ids of fixed card / character / map / reserve references from any plain
 * structure (graph document, compiled scripts, legacy statement bodies): `$ref` constants,
 * lookup node config values, and `reserveId` / `cardId` config or statement fields.
 */
export function collectContentReferences(value: unknown, into: ContentReferences): void {
  if (!value || typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  const selfRef = definitionReferenceKind(object.$ref);
  if (selfRef && typeof object.id === 'string') into[selfRef].add(object.id);
  if (object.type === 'lookup' && object.config && object.values) {
    const config = object.config as Record<string, unknown>, values = object.values as Record<string, unknown>;
    const kind = definitionReferenceKind(config.object);
    if (kind && typeof values.id === 'string') into[kind].add(values.id);
  }
  if (typeof object.cardId === 'string') into.card.add(object.cardId);
  if (typeof object.reserveId === 'string') into.reserve.add(object.reserveId);
  if (typeof object.subgraphId === 'string') into.subgraph.add(object.subgraphId);
  for (const child of Object.values(object)) collectContentReferences(child, into);
}

/** Adds definition ids referenced by one work: its description markup, effect scripts, whole effect graph document (subgraphs included) and structural fields. */
export function collectDefinitionReferences(definition: Definition, into: ContentReferences) {
  for (const part of authoredContentLinks(definition.description ?? '')) {
    if (isContentLinkPart(part)) into[part.kind].add(part.id);
  }
  // Statements carry grantReserve / giveCard ids directly; compiled script statements and the graph document carry them in config fields.
  collectContentReferences(definition.scripts, into);
  collectContentReferences(definition.passiveEffect, into);
  collectContentReferences(definition.effectGraph, into);
  // Fields that pin other works outside the effect layer: a character's Hyper card, a map's wilds, Boss and spore / mine cards.
  if (definition.kind === 'character' && definition.hyperId) into.card.add(definition.hyperId);
  if (definition.kind === 'map') {
    if (definition.bossId) into.character.add(definition.bossId);
    for (const wild of definition.wildIds ?? []) into.character.add(wild);
    if (definition.mineCardId) into.card.add(definition.mineCardId);
    for (const spore of definition.sporeCardIds ?? []) into.card.add(spore);
  }
}
