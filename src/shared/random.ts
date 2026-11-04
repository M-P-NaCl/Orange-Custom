export function random(state: { rng: number }): number {
  let t = state.rng = (state.rng + 0x6D2B79F5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function integer(state: { rng: number }, min: number, max: number) { return Math.floor(random(state) * (max - min + 1)) + min; }
export function shuffle<T>(state: { rng: number }, values: T[]): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) { const j = integer(state, 0, i); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
}
