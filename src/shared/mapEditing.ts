import { contentIdPattern, RESERVED_CONTENT_IDS, spawnSeatProblems } from './content';
import type { MapDefinition, Panel } from './types';

/**
 * FB-071（真人 2026-11-13 13:31，「优化地图制作 / 编辑功能」·阻断）：地图编辑器的判定层。
 *
 * 这一层只做「改完之后这张图还成不成立」的算数，不碰界面：格子改名的引用同步、批量删格、出生点按席位增删。
 * `Workshop/MapEditor.tsx` 与单测读的都是这一份，免得界面一套、保存校验另一套。
 * 真正的合法性仍由 `shared/content.ts` 的 `validateMap` 在保存时兜（ID 形状、出口指向、出生点数量与连通）。
 */

/** 地图至少留几格：与 `content.ts` 里 `panels.min(4)` 同一条，界面按它禁用「删除」。 */
export const MIN_MAP_PANELS = 4;
/** 格子数量上限，同样来自 `content.ts` 的 `panels.max(256)`。 */
export const MAX_MAP_PANELS = 256;
export const MAX_PANEL_EXITS = 8;
/** 格子 ID 不许用引擎保留的那几个名字（名单与作品 ID 共用，见 `content.ts`）。 */
export const RESERVED_PANEL_IDS = RESERVED_CONTENT_IDS;

/** 改名时这一格 ID 的毛病，界面按它给一句人话（返回 null 表示可用）。 */
export type PanelIdProblem = 'empty' | 'invalid' | 'reserved' | 'duplicate';

export function panelIdProblem(value: string, taken: readonly string[]): PanelIdProblem | null {
  const id = value.trim();
  if (!id) return 'empty';
  if (!contentIdPattern.test(id)) return 'invalid';
  if (id.startsWith('__') || RESERVED_PANEL_IDS.includes(id)) return 'reserved';
  if (taken.includes(id)) return 'duplicate';
  return null;
}

/** 改名会同步到哪些地方：本图的 `panels`（自己的 ID 与所有出口）、`spawns`、以及这张图自己的效果里钉死的那格。 */
export interface RenameResult {
  map: MapDefinition;
  /** 一共改写了多少处（含这一格自己）。0 表示什么都没动。 */
  changed: number;
  /** 这一格 ID 不行时给原因；与 `currentId` 相同时返回 `changed: 0`、`problem: null`。 */
  problem: PanelIdProblem | null;
}

/** 递归改写效果数据里指向这格的两种写法：对象引用 `$ref:'panel'` 与文本常量 `op:'literal'`。 */
function syncEffectReferences(value: unknown, currentId: string, nextId: string, count: { n: number }): unknown {
  if (Array.isArray(value)) return value.map(item => syncEffectReferences(item, currentId, nextId, count));
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (record.$ref === 'panel' && record.id === currentId) {
    count.n++;
    return { ...record, id: nextId };
  }
  if (record.op === 'literal' && record.value === currentId) {
    count.n++;
    return { ...record, value: nextId };
  }
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, syncEffectReferences(item, currentId, nextId, count)]));
}

export function renamePanelId(map: MapDefinition, currentId: string, rawNextId: string): RenameResult {
  const nextId = rawNextId.trim();
  const problem = panelIdProblem(nextId, map.panels.filter(panel => panel.id !== currentId).map(panel => panel.id));
  if (problem) return { map, changed: 0, problem };
  if (nextId === currentId) return { map, changed: 0, problem: null };
  let changed = 0;
  const panels = map.panels.map(panel => {
    const id = panel.id === currentId ? (changed++, nextId) : panel.id;
    const exits = panel.exits.map(exit => exit === currentId ? (changed++, nextId) : exit);
    return { ...panel, id, exits };
  });
  const spawns = Object.fromEntries(Object.entries(map.spawns).map(([count, seats]) => [count, seats.map(seat => {
    if (seat !== currentId) return seat;
    changed++;
    return nextId;
  })]));
  const effects = { n: changed };
  const synced = syncEffectReferences({ scripts: map.scripts, effectGraph: map.effectGraph }, currentId, nextId, effects) as { scripts: MapDefinition['scripts']; effectGraph: MapDefinition['effectGraph'] };
  return { map: { ...map, panels, spawns, scripts: synced.scripts, effectGraph: synced.effectGraph }, changed: effects.n, problem: null };
}

export interface RemoveResult {
  map: MapDefinition;
  /** 实际删掉的格子数；删到不足 `MIN_MAP_PANELS` 时是 0（这一格都没删）。 */
  removed: number;
  /** 删掉之后没了出口、被顺手改指最近一格的格子数。 */
  relinked: number;
  /** 出生点里有格子被删掉的人数档与空出的席数（席位留成空位，界面提示重新点）。 */
  openedSeats: { profile: string; seats: number }[];
}

/**
 * 批量删格。两条原来没人管的连锁在这里补上：
 * ① 被删格子的**上游**出口会指向不存在的格——照旧一并抹掉；抹完就没出口的那些格改指离它最近的一格
 *   （`content.ts` 要求每格出口至少一个，原来是界面留着空数组、保存时才发现）。
 * ② 出生点里有格子被删 → 那一席留成空位（席位编号不串位），并在提示里报出「哪一档空了几席」，
 *   作者去点选补回来；空位留着保存会被 `validateMap` 判成「N 人出生点无效」。
 */
export function removePanels(map: MapDefinition, ids: readonly string[], options = { reconnect: true, minimum: MIN_MAP_PANELS }): RemoveResult {
  const doomed = new Set(ids.filter(id => map.panels.some(panel => panel.id === id)));
  if (!doomed.size) return { map, removed: 0, relinked: 0, openedSeats: [] };
  if (map.panels.length - doomed.size < options.minimum) return { map, removed: 0, relinked: 0, openedSeats: [] };
  const survivors = map.panels.filter(panel => !doomed.has(panel.id));
  let relinked = 0;
  const panels = survivors.map(panel => {
    const exits = panel.exits.filter(exit => !doomed.has(exit));
    if (exits.length || !options.reconnect || !survivors.some(other => other.id !== panel.id)) return { ...panel, exits };
    relinked++;
    const nearest = survivors.filter(other => other.id !== panel.id).sort((a, b) => distance(panel, a) - distance(panel, b))[0];
    return { ...panel, exits: [nearest.id] };
  });
  const idsLeft = new Set(panels.map(panel => panel.id));
  const openedSeats: { profile: string; seats: number }[] = [];
  const spawns: Record<string, string[]> = {};
  for (const [count, seats] of Object.entries(map.spawns)) {
    const next = seats.map(seat => (idsLeft.has(seat) ? seat : ''));
    const holes = seats.filter(seat => doomed.has(seat)).length;
    if (holes) openedSeats.push({ profile: count, seats: holes });
    spawns[count] = next;
  }
  return { map: { ...map, panels, spawns }, removed: doomed.size, relinked, openedSeats };
}

function distance(a: Panel, b: Panel) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * 出生点按席位存：一档（'4'…'8'）定长＝人数，没填的席位是空串。
 * 空串在保存时会被 `validateMap` 判成无效（它要求每席互不相同且都在图里），界面提前用「还差几席」报出来。
 */
function seatList(map: MapDefinition, profile: string, length = Number(profile)): string[] {
  const list = map.spawns[profile] ?? [];
  return Array.from({ length }, (_, seat) => list[seat] ?? '');
}

/** 这一档现在填了几席（人数档没建过就是 0）。FB-097 之后这类「差几席」的算法只有一份，在 `content.spawnSeatProblems` 里。 */
export function spawnSeatCount(map: MapDefinition, profile: string) {
  return seatList(map, profile).length - spawnSeatProblems(map, profile).empty.length;
}
/** 这一档还差几席（差着就别想保存）。空席、指向已删格子的席位、重复占位的席位都算没配齐。 */
export function spawnSeatsMissing(map: MapDefinition, profile: string) {
  const problem = spawnSeatProblems(map, profile);
  return problem.empty.length + problem.stale.length + problem.duplicated.length;
}
/** 某个格子在这一档里占着第几席（从 0 起算；没占返回 -1）。 */
export function spawnSeatOf(map: MapDefinition, profile: string, panelId: string) {
  return map.spawns[profile]?.indexOf(panelId) ?? -1;
}
/** 第 0…N-1 席分别是谁（没填的席位是空串），界面按它一行行渲染。 */
export function spawnSeats(map: MapDefinition, profile: string) {
  return seatList(map, profile);
}
/** 点选：填进下一个空席；这格已在档里、或这一档已经点满就不动。 */
export function appendSpawnSeat(map: MapDefinition, profile: string, panelId: string): MapDefinition {
  if (!panelId) return map;
  const list = seatList(map, profile);
  if (list.includes(panelId)) return map;
  const slot = list.findIndex(seat => !seat);
  if (slot < 0) return map;
  list[slot] = panelId;
  return { ...map, spawns: { ...map.spawns, [profile]: list } };
}
/** 列表行里改某一席；这格已被同档另一席占着就两席互换（不会凭空多出一席、也不会撞车）。填空串等于取消那一席。 */
export function setSpawnSeat(map: MapDefinition, profile: string, seat: number, panelId: string): MapDefinition {
  const list = seatList(map, profile);
  if (seat < 0 || seat >= list.length) return map;
  // 空串是「取消这一席」，不是「把空位换过来」：就地留空，别把已经空着的席位挪到别处。
  if (!panelId) {
    if (!list[seat]) return map;
    list[seat] = '';
    return { ...map, spawns: { ...map.spawns, [profile]: list } };
  }
  const holder = list.indexOf(panelId);
  if (holder === seat) return map;
  const moved = list[seat];
  list[seat] = panelId;
  if (holder >= 0) list[holder] = moved;
  return { ...map, spawns: { ...map.spawns, [profile]: list } };
}
/** 取消一席（留成空位，席位编号不动，免得后面几席跟着串位）。 */
export function clearSpawnSeat(map: MapDefinition, profile: string, seat: number): MapDefinition {
  return setSpawnSeat(map, profile, seat, '');
}
/** 整档不要了（这一档一行都没填时点「清空」就是这个效果）。 */
export function clearSpawnProfile(map: MapDefinition, profile: string): MapDefinition {
  return { ...map, spawns: Object.fromEntries(Object.entries(map.spawns).filter(([count]) => count !== profile)) };
}
