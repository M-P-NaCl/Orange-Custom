import { describe, expect, it } from 'vitest';
import { literal, samplePack, starterMap, toCatalog } from '../src/shared/sample';
import { ValidationNoticeError, mapTopologyIssues, validateMap, validatePack, spawnProblemMessages, spawnProblems } from '../src/shared/content';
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
    // 空位留着保存会被拦住。FB-097（玩家 2026-11-23：界面当时只报 `definitions.0.spawns.5.0: Invalid`）之后
    // 这句得是创作者看得懂的话：哪一件作品、哪一档人数、差几席、第几席，一个都不少；那串字段路径不再露脸。
    expect(() => validateMap(result.map)).toThrow('「环形地图」4 人局的出生点还差 1 席没点（第 2 席）');
    expect(() => validateMap(result.map)).not.toThrow(/definitions\./);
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
    // FB-097（玩家 2026-11-23）之后这两处说的是同一份话（`content.spawnProblemMessages`），并写明差的是第几席。
    expect(() => validateMap(cleared)).toThrow('的出生点还差 1 席没点（第 1 席）');
    expect(spawnSeatsMissing(cleared, '4')).toBe(1);
    const whole = clearSpawnProfile(starter, '4');
    expect(whole.spawns['4']).toBeUndefined();
    expect(Object.keys(whole.spawns).sort()).toEqual(['5', '6', '7', '8']);
    let drained: MapDefinition = starter;
    for (let seat = 0; seat < starter.spawns['5'].length; seat++) drained = clearSpawnSeat(drained, '5', seat);
    expect(spawnSeatCount(drained, '5')).toBe(0);
    expect(spawnSeatsMissing(drained, '5')).toBe(5);
  });
});

// FB-097（玩家 2026-11-23：「玩家反馈制作地图过程中无法保存并弹出 definitions.0.spawns.5.0: Invalid；
// definitions.0.spawns.5.1: Invalid；definitions.0.spawns.5.2: Invalid」）：
// 那一档人数的出生点没配齐，本来就拦得对（缺了那一档，那个人数开不了局）——坏的是话：编辑器里没填的席位
// 存的就是空串，空串过不了格子 ID 那条 pattern，于是保存时先撞上 zod，抛出来的是字段路径＋「Invalid」，
// 玩家看不出这是「哪一档人数、差第几席」。这里钉的是：话说成人能懂的，而且保存那一侧与「检查地图」那一侧一份话。
describe('FB-097：出生点没配齐时报的是人话，不是字段路径', () => {
  const ids = ring.panels.slice(0, 8).map(panel => panel.id);
  function packWith(spawns: Record<string, string[]>) {
    const pack = samplePack();
    const map = pack.definitions.find(item => item.kind === 'map') as unknown as MapDefinition;
    map.spawns = { ...map.spawns, ...spawns };
    return { pack, map };
  }
  const thrown = (pack: unknown) => { try { validatePack(pack); return ''; } catch (error) { return (error as Error).message; } };
  /**
   * FB-097 追加（dev 2026-11-23 18:24：「弹出的提示过于冗长。推荐错误提示里仅弹错误信息，另外弹一条提示显示修复操作」）：
   * 保存拦下来时抛的这种错分两句——`message` 只说错在哪、`fix` 只说怎么修。这条 helper 把两句各取一份，
   * 下面每条都同时钉「错误那句里不许混进修法」与「修法确实跟着一起给了」。
   */
  const thrownNotice = (pack: unknown) => {
    try { validatePack(pack); return { message: '', fix: '' }; }
    catch (error) { return { message: (error as Error).message, fix: error instanceof ValidationNoticeError ? error.fix : '' }; }
  };

  it('turns the unfilled seats into「还差几席、第几席」instead of a zod path', () => {
    const { pack, map } = packWith({ '5': ['', '', ids[2], ids[3], ids[4]] });
    const message = thrown(pack);
    expect(message).toContain('5 人局的出生点还差 2 席没点（第 1、2 席）');
    expect(message, '真人截图里那串字段路径不该再露脸').not.toMatch(/definitions\s*\./);
    // 「怎么修」不再挤在这一句里（dev 18:24 那条追加的原话：错误提示里仅弹错误信息）。
    expect(message, '修法该另起一条，不该混进错误那句').not.toContain('在图上点选出生点');
    const notice = thrownNotice(pack);
    expect(notice.fix, '另给的那条写清去哪儿补').toContain('在图上点选出生点');
    expect(notice.fix).toContain('把这一档清空');
    // 「检查地图」那一页与保存说的是同一份话，并带上跳过去要用的档位与席位。
    const issues = [...mapTopologyIssues(map)].filter(issue => issue.profile === '5');
    expect(issues.map(issue => issue.message)).toEqual([message]);
    expect(issues[0].fix, '那一页给的修法与保存那条一字不差').toBe(notice.fix);
    expect(issues[0].seat, '界面那颗跳转按钮要点到第 1 席').toBe(0);
  });

  it('tells 那一格已被删掉 apart from 跟别席撞了同一格', () => {
    // 这一条不是空串（zod 收得下），本来就是语义层在拦，如今也说清是哪一席、为什么。
    const stale = thrownNotice(packWith({ '5': [ids[0], ids[1], ids[2], 'p-deleted', ids[4]] }).pack);
    expect(stale.message).toContain('5 人局第 4 席出生点指着一张已经不在图里的格子');
    expect(stale.message, '错误那句里不带修法').not.toContain('重新点');
    expect(stale.fix, '这一类的修法是重新点一席').toContain('重新点一格');
    const duplicated = thrownNotice(packWith({ '5': [ids[0], ids[1], ids[2], ids[2], ids[4]] }).pack);
    expect(duplicated.message).toContain('5 人局第 4 席与别的席位点了同一格');
    expect(duplicated.message, '错误那句里不带修法').not.toContain('换到别的一格');
    // 三类的修法各不一样，所以分开给：混成一句「无效」玩家照样不知道点哪儿。
    expect(duplicated.fix).toContain('换到别的一格');
    expect(duplicated.fix).not.toContain('把这一档清空');
  });

  it('looks at every profile, not just the one being edited（真人那句「我这档明明点满了」）', () => {
    const { map } = packWith({ '8': [ids[0], '', ids[2], '', ids[4], ids[5], ids[6], ids[7]] });
    expect(spawnSeatsMissing(map, '4'), '正在编辑的 4 人档是齐的').toBe(0);
    const problems = spawnProblems(map);
    expect(problems.map(problem => problem.profile), '差的是 8 人那一档，别只盯着当前档').toEqual(['8']);
    expect(spawnProblemMessages(map, problems[0])[0].message).toContain('8 人局的出生点还差 2 席没点（第 2、4 席）');
  });

  it('把同一句修法只说一遍（dev 2026-11-23 23:34：「虽然分开了，但是相同的操作提示显示了复数次」）', () => {
    // 玩家那种坏法不是「只坏一档」：删掉一张正当出生点的格子会把**同一席在每一档里**都清成空串
    // （mapEditing.removePanels 的口径，留着别的席不串号）。于是错误按人数档各一句（那几句各自写着
    // 档位与第几席，本来就该都列），而修法是按类别给的同一句话——合并之前保存那条提示的第二行
    // 会把这句「去哪儿补」连着念五遍。
    const spawns: Record<string, string[]> = {};
    for (const count of ['4', '5', '6', '7', '8']) {
      const seats = ids.slice(0, Number(count));
      seats[1] = '';
      spawns[count] = seats;
    }
    const { pack, map } = packWith(spawns);
    const notice = thrownNotice(pack);
    for (const count of ['4', '5', '6', '7', '8']) {
      expect(notice.message, `${count} 人那一档的错误仍要说出来`).toContain(`${count} 人局的出生点还差 1 席没点（第 2 席）`);
    }
    expect(notice.fix.split('在图上点选出生点').length - 1, '同一句修法在修法那条里只出现一次').toBe(1);
    expect(notice.fix.split('把这一档清空').length - 1, '「不做这一档人数」那半句也只跟着一次').toBe(1);
    // 「检查地图」那一页与那一栏读的仍是同一份：五条错误各带一句修法，合并发生在界面按文案去重
    // （src/workshop/MapEditor.tsx 的 fixOnce），判据这边不把别的档位抹掉。
    const issues = [...mapTopologyIssues(map)].filter(issue => issue.profile !== undefined && issue.fix);
    expect(issues, '那一页仍按人数档各列一条').toHaveLength(5);
    expect(new Set(issues.map(issue => issue.fix)).size, '五句修法本来就是同一句话').toBe(1);
  });
  it('lets a fully filled profile through（防的是把合法数据也判死）', () => {
    expect(thrown(packWith({ '5': [ids[0], ids[1], ids[2], ids[3], ids[4]] }).pack)).toBe('');
  });
});
