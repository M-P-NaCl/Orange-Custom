import { GLOBAL_EFFECT_OWNER } from '../shared/types';
import type { Catalog, GameState, ReserveDefinition, ReserveInstance } from '../shared/types';
// FB-066：「限时属性调整」那份引擎自带的储备不在 catalog 里，按 ID 现合成（清单与口径见 shared/statTuning.ts）。
import { statTuneDefinition } from '../shared/statTuning';
import { t } from '../shared/text';
import { nextChapterReserveTick } from '../shared/turnOrder';
// helpers 本来就 import 这里的 findReserve（函数级互相引用，与 effects ↔ helpers 同款），
// 作品自带音乐在「授予」这一漏斗里顺手换掉，工坊沙盒直接 grantReserve 的那条路径也一样生效。
import { applyWorkMusic } from './helpers';

export function findReserve(catalog: Catalog, id: string): ReserveDefinition | undefined {
  const tuned = statTuneDefinition(id);
  if (tuned) return tuned;
  const independent = catalog.reserves?.[id];
  if (independent) return independent;
  // FB-054：卡内储备不再只有卡片能带——角色（玩家角色 / 野怪 / Boss）身上同样有这一层，两边都要查到。
  for (const owner of [...Object.values(catalog.cards), ...Object.values(catalog.characters)]) {
    const inline = owner.inlineReserves?.find(reserve => reserve.id === id);
    if (inline) return inline;
  }
}

/**
 * DEV-133（真人 2026-11-30）：返回值带上「这次获得落在哪一份实例上」与「是不是叠层刷新」，
 * 「授予储备」那两处调用点据此登记一条「获得此效果时」（见 engine/effects.ts）。
 * 叠加型（stacking: stack）合并到已有实例那次算 `stacked: true`，凭空多出一份实例那次算 false；
 * 交叉型（cross）每次都算 false，所以它名下的每份实例都会各自响一次「获得此效果时」。
 */
export function grantReserve(state: GameState, definition: ReserveDefinition, owner: string, duration: ReserveInstance['remaining'], layers: number): { id: string; stacked: boolean } {
  if (definition.kind === 'global') owner = GLOBAL_EFFECT_OWNER;
  else if (owner === GLOBAL_EFFECT_OWNER) throw new Error(t('global.help'));
  const reserves = state.reserves ??= [];
  const existing = definition.stacking === 'stack' && reserves.find(effect => effect.owner === owner && effect.definitionId === definition.id);
  const chapterTick = definition.unit === 'chapter' ? nextChapterReserveTick(state) : undefined;
  let gained: { id: string; stacked: boolean };
  if (existing) {
    existing.chapterTick = chapterTick;
    existing.remaining = duration;
    existing.layers = Math.min(9999, existing.layers + layers);
    gained = { id: existing.id, stacked: true };
  } else {
    if (reserves.length >= 1024) throw new Error(t('engine.s108'));
    const instance: ReserveInstance = { id: `reserve-${state.nextId++}`, definitionId: definition.id, owner, remaining: duration, layers, ...(chapterTick && { chapterTick }) };
    reserves.push(instance);
    gained = { id: instance.id, stacked: false };
  }
  // 本波：储备效果自带音乐＝**获得时**改 BGM——新获得与叠层刷新（再授予一次）都算获得；
  // 没配音乐就完全不改动当前音乐（不套用地图音乐、不停止）。引擎合成的限时属性储备没有这条，自然不动。
  applyWorkMusic(state, definition.music);
  return gained;
}

export function endReserves(state: GameState, owner: string, definitionId: string) {
  if (state.reserves) state.reserves = state.reserves.filter(effect => effect.owner !== owner || effect.definitionId !== definitionId);
}

export function consumeReserves(state: GameState, matching: ReserveInstance[], mode: 'layers' | 'duration', amount: number) {
  const ended = new Set<string>();
  let budget = amount;
  for (const effect of matching) {
    if (budget <= 0) break;
    if (mode === 'duration' && effect.remaining === 'permanent') continue;
    const available = mode === 'layers' ? effect.layers : Number(effect.remaining);
    const consumed = Math.min(budget, available);
    budget -= consumed;
    if (mode === 'layers') effect.layers -= consumed;
    else effect.remaining = available - consumed;
    if (consumed === available) ended.add(effect.id);
  }
  if (ended.size) state.reserves = state.reserves?.filter(effect => !ended.has(effect.id));
}
