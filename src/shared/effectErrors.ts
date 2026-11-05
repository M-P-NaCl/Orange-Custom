export type EffectPath = (string | number)[];
export interface EffectLocation { definitionId?: string; blockId?: string; graphId?: string; nodeId?: string; portId?: string; path?: EffectPath }

export class EffectLocationError extends Error {
  constructor(message: string, public location: EffectLocation) { super(message); }
}

export function valueAtPath(value: unknown, path: EffectPath): unknown {
  for (const key of path) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string | number, unknown>)[key];
  }
  return value;
}

export function blockIdAtPath(value: unknown, path: EffectPath) {
  for (let length = path.length; length >= 1; length--) {
    const id = valueAtPath(value, [...path.slice(0, length), 'id']);
    if (typeof id === 'string') return id;
  }
}
