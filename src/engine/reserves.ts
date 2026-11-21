import type { Catalog, GameState, ReserveDefinition, ReserveInstance } from '../shared/types';
// FB-066：「限时属性调整」那份引擎自带的储备不在 catalog 里，按 ID 现合成（清单与口径见 shared/statTuning.ts）。
import { statTuneDefinition } from '../shared/statTuning';
import { t } from '../shared/text';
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

export function grantReserve(state: GameState, definition: ReserveDefinition, owner: string, duration: ReserveInstance['remaining'], layers: number) {
  const reserves = state.reserves ??= [];
  const existing = definition.stacking === 'stack' && reserves.find(effect => effect.owner === owner && effect.definitionId === definition.id);
  const chapterTick = definition.unit === 'chapter' ? { chapter: state.chapter + 1, player: state.players[state.turn].id } : undefined;
  if (existing) {
    existing.chapterTick = chapterTick;
    existing.remaining = duration;
    existing.layers = Math.min(9999, existing.layers + layers);
  } else {
    if (reserves.length >= 1024) throw new Error(t('engine.s108'));
    reserves.push({ id: `reserve-${state.nextId++}`, definitionId: definition.id, owner, remaining: duration, layers, ...(chapterTick && { chapterTick }) });
  }
  // 本波：储备效果自带音乐＝**获得时**改 BGM——新获得与叠层刷新（再授予一次）都算获得；
  // 没配音乐就完全不改动当前音乐（不套用地图音乐、不停止）。引擎合成的限时属性储备没有这条，自然不动。
  applyWorkMusic(state, definition.music);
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
