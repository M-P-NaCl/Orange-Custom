import { describe, expect, it } from 'vitest';
import { literal, samplePack, starterMap, toCatalog } from '../src/shared/sample';
import { validateMap } from '../src/shared/content';
import {
  MIN_MAP_PANELS,
  appendSpawnSeat,
  clearSpawnProfile,
  clearSpawnSeat,
  panelIdProblem,
  removePanels,
  renamePanelId,
  setSpawnSeat,
  spawnSeatCount,
  spawnSeatOf,
  spawnSeats,
  spawnSeatsMissing,
} from '../src/shared/mapEditing';
import type { EffectGraphDocument } from '../src/shared/graph/types';
import type { MapDefinition } from '../src/shared/types';

// FB-071（真人 2026-11-13 13:31，阻断）：地图编辑器的四条易用性缺口都落在这一层判定上——
// 新建地图的小起手、格子改名要同步哪些引用、批量删格的连锁、出生点按席位增删。
// 界面（`src/workshop/MapEditor.tsx`）读的就是这一份，所以这里钉死的口径即界面口径。
const ring = toCatalog(samplePack()).maps['seed-orbit'];

/** 一张「效果里钉死了某一格」的图：脚本里是文本常量写法、节点图里是对象引用写法，两种都要跟着改名。 */
function mapWithPinnedPanel(panelId: string): MapDefinition {
  const effectGraph: EffectGraphDocument = {
    version: 2,
    graphs: [{
      id: 'g-test', name: '章节开始后', kind: 'event', hook: 'chapterStart', inputs: [], outputs: [], edges: [],
      nodes: [
        { id: 'n-pin', type: 'literal', position: { x: 0, y: 0 }, config: {}, values: { value: { $ref: 'panel', id: panelId } } },
        { id: 'n-text', type: 'literal', position: { x: 200, y: 0 }, config: {}, values: { value: '与格子无关的文字' } },
      ],
    }],
    variables: [],
    records: [],
  };
  return { ...ring, scripts: [{ event: 'chapterStart', body: [{ op: 'panel', panel: literal(panelId), panelType: 'heal' }] }], effectGraph };
}

describe('FB-071：新建地图的小起手', () => {
  it('starts a new map with a small readable ring instead of the built-in 48-panel one', () => {
    const starter = starterMap();
    expect(starter.panels.length).toBe(8);
    // 环形连线一格一条出口，出生点 4–8 席全都先填好——新建之后不用先删 40 格才能看清棋盘。
    for (const panel of starter.panels) {
      expect(panel.exits).toHaveLength(1);
      expect(starter.panels.some(other => other.id === panel.exits[0])).toBe(true);
    }
    expect(Object.keys(starter.spawns).sort()).toEqual(['4', '5', '6', '7', '8']);
    for (const [count, seats] of Object.entries(starter.spawns)) {
      expect(seats).toHaveLength(Number(count));
      expect(new Set(seats).size).toBe(seats.length);
      expect(seats.every(seat => starter.panels.some(panel => panel.id === seat))).toBe(true);
    }
    // 保存时那三条校验（重名、出口指向、出生点数量与连通）当场就得过。
    expect(() => validateMap(starter)).not.toThrow();
    // 格子都在画布范围内（编辑器画布的坐标上限是 2000×1600）。
    for (const panel of starter.panels) {
      expect(panel.x).toBeGreaterThan(25);
      expect(panel.x).toBeLessThan(1950);
      expect(panel.y).toBeGreaterThan(25);
      expect(panel.y).toBeLessThan(1550);
    }
  });
});

describe('FB-071：格子改名的同步范围', () => {
  it('accepts only IDs that the content schema accepts and that no other panel already uses', () => {
    const taken = ['p0', 'p1'];
    expect(panelIdProblem('home-north', taken)).toBeNull();
    expect(panelIdProblem('  home_2  ', taken)).toBeNull();
    expect(panelIdProblem('   ', taken)).toBe('empty');
    expect(panelIdProblem('出生点', taken)).toBe('invalid');
    expect(panelIdProblem('home north', taken)).toBe('invalid');
    expect(panelIdProblem('__engine', taken)).toBe('reserved');
    expect(panelIdProblem('constructor', taken)).toBe('reserved');
    expect(panelIdProblem('p1', taken)).toBe('duplicate');
  });
  it('rewrites this panel ID in panels, exits, every spawn profile and both ways an effect pins a panel', () => {
    const source = mapWithPinnedPanel('p12');
    const exitsPointingThere = source.panels.filter(panel => panel.exits.includes('p12')).length;
    const spawnUses = Object.values(source.spawns).flat().filter(id => id === 'p12').length;
    expect(spawnUses).toBeGreaterThan(1);
    const result = renamePanelId(source, 'p12', 'north-gate');
    expect(result.problem).toBeNull();
    // 自己 1 处 + 指过来的出口 + 出生点每一处 + 脚本文本常量 + 节点图对象引用。
    expect(result.changed).toBe(1 + exitsPointingThere + spawnUses + 2);
    const renamed = result.map.panels.find(panel => panel.id === 'north-gate');
    expect(renamed).toBeTruthy();
    expect(result.map.panels.some(panel => panel.id === 'p12')).toBe(false);
    for (const panel of result.map.panels.filter(panel => panel.exits.length)) {
      expect(panel.exits.every(exit => result.map.panels.some(target => target.id === exit))).toBe(true);
    }
    expect(result.map.panels.find(panel => panel.id === 'p11')!.exits).toEqual(['north-gate']);
    expect(JSON.stringify(result.map.spawns)).not.toContain('"p12"');
    expect(result.map.scripts[0].body[0]).toEqual({ op: 'panel', panel: literal('north-gate'), panelType: 'heal' });
    expect(result.map.effectGraph?.graphs[0].nodes[0].values.value).toEqual({ $ref: 'panel', id: 'north-gate' });
    // 与这格不相干的文字常量一个字都不动。
    expect(result.map.effectGraph?.graphs[0].nodes[1].values.value).toBe('与格子无关的文字');
    // 交回的是新对象，界面原来的那份不动（改名靠 setDraft 换新图，撤销也才留得住）。
    expect(source.panels.some(panel => panel.id === 'p12')).toBe(true);
    expect(JSON.stringify(source.scripts)).toContain('p12');
  });
  it('leaves the map untouched and says why when the new ID is unusable or unchanged', () => {
    const source = mapWithPinnedPanel('p12');
    const clash = renamePanelId(source, 'p12', 'p13');
    expect(clash.problem).toBe('duplicate');
    expect(clash.changed).toBe(0);
    expect(clash.map).toBe(source);
    const same = renamePanelId(source, 'p12', 'p12');
    expect(same.problem).toBeNull();
    expect(same.changed).toBe(0);
    const spaces = renamePanelId(source, 'p12', '  p12  ');
    expect(spaces.changed).toBe(0);
  });
});

describe('FB-071：批量删格的连锁', () => {
  it('deletes several panels at once, relinks panels left without an exit and opens the spawn seats that lost a panel', () => {
    const result = removePanels(ring, ['p10', 'p11', 'p12']);
    expect(result.removed).toBe(3);
    expect(result.map.panels).toHaveLength(ring.panels.length - 3);
    expect(result.map.panels.every(panel => panel.exits.length >= 1)).toBe(true);
    // p9 唯一的出口是 p10，删完就没出口了——改指离它最近的一格（p8），而不是留一个空数组等保存时才发现。
    expect(result.relinked).toBe(1);
    expect(result.map.panels.find(panel => panel.id === 'p9')!.exits).toEqual(['p8']);
    // 没有任何格子的出口再指向被删的三格，也不许指回自己（就近接回去时要把自己排除掉）。
    for (const panel of result.map.panels) {
      expect(panel.exits.some(exit => ['p10', 'p11', 'p12'].includes(exit))).toBe(false);
      expect(panel.exits).not.toContain(panel.id);
    }
    // 4 人档与 8 人档的出生点里有 p12：那一席留成空位（后面的席位不串位），并在提示里报出来。
    expect(result.openedSeats).toEqual([{ profile: '4', seats: 1 }, { profile: '8', seats: 1 }]);
    expect(result.map.spawns['4']).toEqual(['p0', '', 'p24', 'p36']);
    expect(result.map.spawns['6']).toEqual(ring.spawns['6']);
    // 空位留着保存会被拦住。
    expect(() => validateMap(result.map)).toThrow(/出生点无效/);
    // 把空出来的两席随手点回还活着的格子，这时才轮到连通性说话：p9 被顺手接回 p8，有向环断了，
    // 从 p0 走不到 p13——接回去仍是作者的活（「连接路线」），保存时由 validateMap 拦。
    const refilled = setSpawnSeat(setSpawnSeat(result.map, '4', 1, 'p13'), '8', 2, 'p14');
    expect(() => validateMap(refilled)).toThrow(/无法到达/);
  });
  it('refuses to delete below the four-panel floor and ignores IDs that are not on the map', () => {
    const starter = starterMap();
    const result = removePanels(starter, ['t1', 't2', 't3', 't4', 't5']);
    expect(result.removed).toBe(0);
    expect(result.map).toBe(starter);
    expect(starter.panels).toHaveLength(MIN_MAP_PANELS + 4);
    const ghost = removePanels(starter, ['nope']);
    expect(ghost.removed).toBe(0);
    expect(ghost.map).toBe(starter);
    const edge = removePanels(starter, ['t1', 't2', 't3', 't4']);
    expect(edge.removed).toBe(4);
    expect(edge.map.panels).toHaveLength(MIN_MAP_PANELS);
  });
});

describe('FB-071：出生点按席位填', () => {
  it('fills the next empty seat by clicking, refuses duplicates and a full profile', () => {
    const starter = starterMap();
    expect(spawnSeats(starter, '4')).toEqual(['t1', 't3', 't5', 't7']);
    expect(spawnSeatCount(starter, '4')).toBe(4);
    expect(spawnSeatsMissing(starter, '4')).toBe(0);
    // 已经点满的一档不再往里加；档里已有的格子也不再点第二遍。
    expect(appendSpawnSeat(starter, '4', 't2')).toBe(starter);
    expect(appendSpawnSeat(starter, '4', 't1')).toBe(starter);
    const partial = clearSpawnSeat(starter, '4', 1);
    expect(spawnSeats(partial, '4')).toEqual(['t1', '', 't5', 't7']);
    expect(spawnSeatCount(partial, '4')).toBe(3);
    expect(spawnSeatsMissing(partial, '4')).toBe(1);
    // 空出来的那一席由图上点选补上（席位编号不串位，作者看得见补的是第几席）。
    expect(spawnSeats(appendSpawnSeat(partial, '4', 't2'), '4')).toEqual(['t1', 't2', 't5', 't7']);
    // 没建过的一档从第一席开始填。
    expect(spawnSeats(appendSpawnSeat(clearSpawnProfile(starter, '4'), '4', 't6'), '4')).toEqual(['t6', '', '', '']);
    expect(() => validateMap(starter)).not.toThrow();
  });
  it('swaps two seats when a list row picks a panel another seat already holds', () => {
    const starter = starterMap();
    expect(spawnSeatOf(starter, '4', 't5')).toBe(2);
    expect(spawnSeats(setSpawnSeat(starter, '4', 0, 't5'), '4')).toEqual(['t5', 't3', 't1', 't7']);
    // 换到没被占过的一格就是就地替换，不会多出一席。
    expect(spawnSeats(setSpawnSeat(starter, '4', 3, 't2'), '4')).toEqual(['t1', 't3', 't5', 't2']);
    // 行里选「未指定」等于取消那一席（不必去图上点）。
    expect(spawnSeats(setSpawnSeat(starter, '4', 3, ''), '4')).toEqual(['t1', 't3', 't5', '']);
    // 已经空着的席位不会被这次取消挪到别处（空位留在原地，作者看得见差的是第几席）。
    expect(spawnSeats(setSpawnSeat(setSpawnSeat(starter, '4', 0, ''), '4', 2, ''), '4')).toEqual(['', 't3', '', 't7']);
    expect(spawnSeatOf(starter, '4', 'nope')).toBe(-1);
  });
  it('keeps seat numbers stable when a seat is cancelled, and only the whole profile disappears on clear', () => {
    const starter = starterMap();
    const cleared = clearSpawnSeat(starter, '4', 0);
    expect(spawnSeats(cleared, '4')).toEqual(['', 't3', 't5', 't7']);
    // 空位留着就是无效数据：保存由 validateMap 拦住，界面提前用「还差几席」提示。
    expect(() => validateMap(cleared)).toThrow(/出生点无效/);
    const whole = clearSpawnProfile(starter, '4');
    expect(whole.spawns['4']).toBeUndefined();
    expect(Object.keys(whole.spawns).sort()).toEqual(['5', '6', '7', '8']);
    let drained: MapDefinition = starter;
    for (let seat = 0; seat < starter.spawns['5'].length; seat++) drained = clearSpawnSeat(drained, '5', seat);
    expect(spawnSeatCount(drained, '5')).toBe(0);
    expect(spawnSeatsMissing(drained, '5')).toBe(5);
  });
});
