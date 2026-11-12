import { describe, expect, it } from 'vitest';
import type { CardDefinition, CharacterDefinition, Definition } from '../src/shared/types';
import { contentHash } from '../src/shared/content';
import { samplePack, toCatalog } from '../src/shared/sample';
import {
  definitionFieldDiff, groupShareVersions, readOnlyWorks, resolveShareAdoption, sharePickFlags, shareVersionNote,
} from '../src/shared/roomSharing';

// FB-047：房间分享的判定层（谁提交什么都不重要，重要的是「一件作品一局只有一个版本」这条口径）。
// 服务端与界面都调这几个函数，所以规则钉在这里，不散进 server/rooms.ts 与 Play.tsx。

const base = samplePack().definitions.find(definition => definition.kind === 'card')!;
function card(id: string, name: string, patch: Partial<CardDefinition> = {}): CardDefinition {
  return { ...base, id, name, ...patch } as CardDefinition;
}
const emptyCatalog = toCatalog({ format: 'orange-forge', version: 2, name: '空房间', definitions: [] });
const hashOf = async (definition: Definition) => await contentHash(definition);

describe('room sharing decisions (FB-047)', () => {
  it('describes what changed between two versions in author-facing Chinese', async () => {
    const left = card('shared', '共享的卡', { description: '老说明', cost: 2, tags: ['旧标签'] });
    const right = card('shared', '共享的卡', { description: '新说明', cost: 3 });
    const changed = definitionFieldDiff(left, right);
    // 字段名来自词条（room.field_hint.*）：真人 90b3b18 把「使用费用」改成「费用」，用例跟着改。
    expect(changed).toEqual(expect.arrayContaining(['说明', '费用', '标签']));
    expect(changed).not.toContain('名称');
    // 只差 revision 不算改动（同一份内容换个版本号不该报警）。
    expect(definitionFieldDiff(left, { ...left, revision: left.revision + 1 })).toEqual([]);
    // 字段顺序不影响判定：canonical 会排序。
    const shuffled = JSON.parse(JSON.stringify({ ...right, description: '老说明', cost: 2, tags: ['旧标签'] })) as CardDefinition;
    expect(definitionFieldDiff(left, shuffled)).toEqual([]);
  });

  it('groups versions per work and only calls a difference a conflict', async () => {
    const roomCard = card('shared', '房里那版', { description: '房里的' });
    const alpha = card('shared', '甲的版', { description: '甲的' });
    const betaSame = card('shared', '房里那版', { description: '房里的' });
    const roomHash = await hashOf(roomCard);
    const groups = groupShareVersions(
      toCatalog({ format: 'orange-forge', version: 2, name: '房间', definitions: [roomCard] }),
      new Map([['shared', roomHash]]),
      [
        { proposalId: 'p-alpha', authorName: '甲', definition: alpha, hash: await hashOf(alpha) },
        { proposalId: 'p-beta', authorName: '乙', definition: betaSame, hash: await hashOf(betaSame) },
      ],
    );
    const shared = groups.get('shared')!;
    expect(shared.conflict).toBe(true);
    // 房里 + 甲 + 乙，其中乙与房里内容一致 → 三种版本、两种内容。
    expect(shared.versions).toHaveLength(3);
    expect(shareVersionNote(groups.get('other') ?? shared, shared.versions[1], roomHash)).toContain('差异');
    // 同版本提示的措辞由 room.share_version.identical 决定（90b3b18 改成了「与房内版本相同。」）
    expect(shareVersionNote(shared, shared.versions[2], roomHash)).toContain('与房内版本相同');
    // 「房里这一版」的提示来自 room.share_version.room_current（90b3b18 改短成「房内目前版本。」）
    expect(shareVersionNote(shared, shared.versions[0], roomHash)).toContain('房内目前版本');
    // 房里没有的作品：不算冲突，是新增内容。
    const fresh = groups.get(base.id);
    if (fresh) expect(fresh.conflict).toBe(false);
  });

  it('adopts exactly one version and turns the loser into a remapped copy on request', async () => {
    const alpha = card('shared', '甲的版');
    const picked = [{ definition: alpha, proposalId: 'p-alpha', hash: await hashOf(alpha) }];
    // 用房里那版（这里房里没给 catalog，等价于「这件不进本局」）。
    const dropped = resolveShareAdoption(picked, { shared: 'room' }, []);
    expect(dropped.definitions).toHaveLength(0);
    // 点名要某个提案那版：没被点名的那些跳过。
    const chosen = resolveShareAdoption(
      [...picked, { definition: card('shared', '乙的版'), proposalId: 'p-beta', hash: 'other' }],
      { shared: 'p-beta' },
      [],
    );
    expect(chosen.definitions.map(definition => definition.name)).toEqual(['乙的版']);
    // 「保留双方」：落选的甲版另存副本，名字带标记、ID 换新且不影响被采用的那份。
    const both = resolveShareAdoption(
      [...picked, { definition: card('shared', '乙的版'), proposalId: 'p-beta', hash: 'other' }],
      { shared: 'p-beta' },
      [{ definition: alpha, proposalId: 'p-alpha' }],
    );
    const names = both.definitions.map(definition => definition.name);
    expect(names).toEqual(['乙的版', '甲的版 · 他人版本']);
    expect(both.definitions[1].id).not.toBe('shared');
    expect(both.definitions[1].revision).toBe(1);
    expect(both.copiedFrom[0]).toMatchObject({ from: 'shared', fromName: '甲的版' });
  });

  it('remaps a copied card own references so the copy never points back at the original', async () => {
    const withReserve = {
      ...card('copy-host', '要复制的卡'),
      inlineReserves: [{ id: 'copy-reserve', kind: 'reserve', name: '卡内储备', description: '', author: '甲', revision: 1, stacking: 'cross', unit: 'turn', scripts: [] } as unknown as Definition],
      scripts: [{ event: 'onPlay', id: 's1', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'copy-reserve', duration: { op: 'literal', value: 1 }, layers: { op: 'literal', value: 1 } }] }],
    } as unknown as CardDefinition;
    const result = resolveShareAdoption([], {}, [{ definition: withReserve, proposalId: 'p' }]);
    const copy = result.definitions[0] as CardDefinition;
    expect(copy.id).not.toBe('copy-host');
    const newReserveId = (copy.inlineReserves as Definition[])[0].id;
    expect(newReserveId).not.toBe('copy-reserve');
    // 脚本里的储备 ID 跟着改到副本自己那份，不会回头指原作的储备。
    const body = (copy.scripts as unknown as { body: { reserveId: string }[] }[])[0].body;
    expect(body[0].reserveId).toBe(newReserveId);
  });

  // FB-054：角色也能带卡内储备，复制（含房间「保留双方」）时这一层要换 ID，副本不能回头指原作的储备。
  it('remaps a copied character own inline reserves the same way it does for cards', () => {
    const heroBase = samplePack().definitions.find(definition => definition.kind === 'character')!;
    const hero = {
      ...heroBase, id: 'copy-hero', name: '要复制的角色',
      inlineReserves: [{ id: 'copy-hero-reserve', kind: 'reserve', name: '角色卡内储备', description: '', author: '甲', revision: 1, stacking: 'cross', unit: 'turn', scripts: [] } as unknown as Definition],
      scripts: [{ event: 'chapterStart', id: 's1', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'copy-hero-reserve', duration: { op: 'literal', value: 1 }, layers: { op: 'literal', value: 1 } }] }],
    } as unknown as Definition;
    const result = resolveShareAdoption([], {}, [{ definition: hero, proposalId: 'p' }]);
    const copy = result.definitions[0] as CharacterDefinition;
    expect(copy.id).not.toBe('copy-hero');
    const newReserveId = (copy.inlineReserves as unknown as { id: string }[])[0].id;
    expect(newReserveId).not.toBe('copy-hero-reserve');
    expect(newReserveId).toMatch(/^reserve-/);
    const body = (copy.scripts as unknown as { body: { reserveId: string }[] }[])[0].body;
    expect(body[0].reserveId).toBe(newReserveId);
  });

  it('marks everything that enters the host library read-only', () => {
    const works = readOnlyWorks([card('a', '甲'), card('b', '乙')]);
    expect(works.every(definition => definition.locked === true)).toBe(true);
    // 只加只读标记，不动内容与 ID。
    expect(works.map(definition => definition.id)).toEqual(['a', 'b']);
  });

  // FB-047 返工（真人 2026-11-11 23:55：「重复卡片在选择加入房间时没有默认不勾选」）：
  // 「是不是已有」要按这份清单要写进的目标（房内 / 本机库）现算哈希比，判定本身在这个纯函数里，界面只渲染。
  it('flags a work the panel target already holds so it starts unchecked (FB-047)', async () => {
    const inRoom = card('dup', '重复的卡', { cost: 2, revision: 3 });
    const identical = card('dup', '重复的卡', { cost: 2, revision: 3 });
    const edited = card('dup', '重复的卡', { cost: 5, revision: 3 });
    const roomHash = await hashOf(inRoom);
    // 目标里没有这件：既不是 same 也不是覆盖 → 面板默认勾选。
    expect(sharePickFlags(undefined, undefined, roomHash)).toEqual({ same: false });
    // 一字不差：比的是内容哈希（`contentHash` 把 revision 也算进去了，所以同一台机器上没改过的作品才判得到相同）。
    expect(sharePickFlags(inRoom, roomHash, await hashOf(identical))).toEqual({ same: true });
    // 同 ID 内容不同：报出目标里那版的 revision，让徽标能说清「会覆盖房间内正在用的版本（当前 r3）」。
    expect(sharePickFlags(inRoom, roomHash, await hashOf(edited))).toEqual({ same: false, revision: 3 });
    // 只差 revision 号数不算「一字不差」，也不算改动？——算改动：哈希不同就交给选版流程，这条钉住边界。
    expect(sharePickFlags(inRoom, roomHash, await hashOf({ ...inRoom, revision: 4 }))).toEqual({ same: false, revision: 3 });
    // 哈希还没现算出来（面板刚打开那一下）不猜：既不报重复也不报覆盖，维持默认勾选。
    expect(sharePickFlags(inRoom, undefined, roomHash)).toEqual({ same: false });
    expect(sharePickFlags(inRoom, roomHash, undefined)).toEqual({ same: false });
  });
});
