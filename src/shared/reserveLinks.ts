export type ReserveTextPart = string | { label: string; reserveId: string };

export function authoredReserveLinks(text: string): ReserveTextPart[] {
  const parts: ReserveTextPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/\[([^\]\r\n]+)\]\(reserve:([A-Za-z0-9_-]{1,80})\)/g)) {
    parts.push(text.slice(cursor, match.index), { label: match[1], reserveId: match[2] });
    cursor = match.index + match[0].length;
  }
  parts.push(text.slice(cursor));
  return parts;
}

export function reserveLinkMarkup(name: string, id: string) {
  return `[${name.replace(/[\]\r\n]/g, ' ')}](reserve:${id})`;
}
