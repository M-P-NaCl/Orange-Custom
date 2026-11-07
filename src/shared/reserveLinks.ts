import { authoredContentLinks, contentLinkMarkup, type ContentLinkPart } from './contentLinks';

/** Legacy aliases kept for reserve-only call sites; see contentLinks for the shared markup every kind of work uses. */
export type ReserveTextPart = ContentLinkPart;

export function authoredReserveLinks(text: string): ReserveTextPart[] {
  return authoredContentLinks(text);
}

export function reserveLinkMarkup(name: string, id: string) {
  return contentLinkMarkup('reserve', name, id);
}
