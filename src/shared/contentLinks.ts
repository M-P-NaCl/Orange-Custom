import type { Definition } from './types';

export type ContentLinkKind = 'reserve' | 'card';

/** A piece of authored or generated effect text: plain string, or a link into another definition's details. */
export type ContentLinkPart = string | { label: string; reserveId: string } | { label: string; cardId: string };

const linkPattern = /\[([^\]\r\n]+)\]\((reserve|card):([A-Za-z0-9_-]{1,80})\)/g;

/** Splits text into plain runs and `[label](reserve:id)` / `[label](card:id)` links. */
export function authoredContentLinks(text: string): ContentLinkPart[] {
  const parts: ContentLinkPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(linkPattern)) {
    parts.push(text.slice(cursor, match.index), match[2] === 'card'
      ? { label: match[1], cardId: match[3] }
      : { label: match[1], reserveId: match[3] });
    cursor = match.index + match[0].length;
  }
  parts.push(text.slice(cursor));
  return parts;
}

export function contentLinkMarkup(kind: ContentLinkKind, name: string, id: string) {
  return `[${name.replace(/[\]\r\n]/g, ' ')}](${kind}:${id})`;
}

export function isCardLinkPart(part: ContentLinkPart): part is { label: string; cardId: string } {
  return typeof part !== 'string' && 'cardId' in part;
}

export function isReserveLinkPart(part: ContentLinkPart): part is { label: string; reserveId: string } {
  return typeof part !== 'string' && 'reserveId' in part;
}

/**
 * Collects ids of fixed `cardDefinition` / `reserveDefinition` references from any plain
 * structure (graph document, compiled scripts, legacy statement bodies): `$ref` constants,
 * lookup node config values, and `reserveId` / `cardId` config or statement fields.
 */
export function collectContentReferences(value: unknown, into: Record<ContentLinkKind, Set<string>>): void {
  if (!value || typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  if (object.$ref === 'cardDefinition' && typeof object.id === 'string') into.card.add(object.id);
  if (object.$ref === 'reserveDefinition' && typeof object.id === 'string') into.reserve.add(object.id);
  if (object.type === 'lookup' && object.config && object.values) {
    const config = object.config as Record<string, unknown>, values = object.values as Record<string, unknown>;
    if (String(config.object) === 'cardDefinition' && typeof values.id === 'string') into.card.add(values.id);
    if (String(config.object) === 'reserveDefinition' && typeof values.id === 'string') into.reserve.add(values.id);
  }
  if (typeof object.cardId === 'string') into.card.add(object.cardId);
  if (typeof object.reserveId === 'string') into.reserve.add(object.reserveId);
  for (const child of Object.values(object)) collectContentReferences(child, into);
}

/** Adds definition ids referenced by one work: its description markup, effect scripts and whole effect graph document (subgraphs included). */
export function collectDefinitionReferences(definition: Definition, into: Record<ContentLinkKind, Set<string>>) {
  for (const part of authoredContentLinks(definition.description ?? '')) {
    if (isReserveLinkPart(part)) into.reserve.add(part.reserveId);
    else if (isCardLinkPart(part)) into.card.add(part.cardId);
  }
  // Statements carry grantReserve / giveCard ids directly; compiled script statements and the graph document carry them in config fields.
  collectContentReferences(definition.scripts, into);
  collectContentReferences(definition.passiveEffect, into);
  collectContentReferences(definition.effectGraph, into);
}
