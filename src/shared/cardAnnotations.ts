/** Authored work description annotation syntax; malformed markup remains literal text. No HTML is interpreted. */
export type CardTextPart = string | { label: string; note: string };
export function cardAnnotationParts(text: string): CardTextPart[] {
  const parts: CardTextPart[] = [];
  const pattern = /\[([^\]\r\n]+)\]\(note:([^)]*)\)/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    if (!match[2].trim()) continue;
    parts.push(text.slice(cursor, match.index), { label: match[1], note: match[2] });
    cursor = match.index + match[0].length;
  }
  parts.push(text.slice(cursor));
  return parts;
}
