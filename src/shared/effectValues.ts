import type { EffectNumber, InfiniteValue, Value } from './types';
import { t } from './text';

export function isInfinite(value: unknown): value is InfiniteValue {
  return value !== null && typeof value === 'object' && 'infinity' in value && (value.infinity === 1 || value.infinity === -1);
}

export function asNumber(value: EffectNumber): number {
  return typeof value === 'number' ? value : value.infinity * Infinity;
}

export function storeNumber(value: number): EffectNumber {
  if (value === Infinity) return { infinity: 1 };
  if (value === -Infinity) return { infinity: -1 };
  return value === 0 ? 0 : value;
}

export function addNumbers(left: number, right: number): number {
  return left === -Infinity || right === -Infinity ? -Infinity : left + right;
}

export function displayValue(value: Value): string {
  if (value && typeof value === 'object' && '$music' in value) return t('music.label');
  if (value === null) return t('engine.s107');
  if (typeof value === 'object' && '$ref' in value) return value.id;
  if (typeof value === 'object' && '$record' in value) return JSON.stringify(value.fields);
  if (isInfinite(value)) return value.infinity === 1 ? '∞' : '−∞';
  if (Array.isArray(value)) return JSON.stringify(value, (_, item) => isInfinite(item) ? displayValue(item) : item);
  return String(value);
}
