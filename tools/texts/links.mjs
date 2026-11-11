/**
 * FB-048：词条之间的「相关关系」。
 *
 * 两种来源，界面上要分得清：
 *  - **同句**（自动）：字典里值完全相同的几条，每次现算，不落盘——字典改了它自己就跟着变；
 *  - **手工**（本机）：人判定「这两条是一个意思，虽然字面不同」，落在 `data/links.json`，
 *    **改了文案也不会散**（这正是真人要的：即使这次没同步改，关系也得留着）。
 *
 * 自动组还能被「故意不合并」挡住：同句往往是跨域的回退表（引擎自己那份、界面那份），
 * 本来就该各留一条。挡掉的条件记在 links.json 的 excluded 里，用组内成员签名的哈希当标识，
 * 组成员一变签名就变，那条排除也就自然失效——不会攒成一堆对不上的死记录。
 */
import { atomicWrite, lock, readJsonSafe, stamp, unlock } from './store.mjs';

const EMPTY = { groups: [], excluded: [] };

/** 组内成员签名：排序后拼起来做短哈希，稳定、可读性不需要。 */
export function groupSignature(keys) {
  const sorted = [...new Set(keys.map(String))].sort();
  let hash = 5381;
  for (const ch of sorted.join('|')) hash = ((hash << 5) + hash + ch.charCodeAt(0)) & 0x7fffffff;
  return `g${hash.toString(36)}-${sorted.length}`;
}

export function readLinks(paths) {
  const parsed = readJsonSafe(paths.links, EMPTY);
  return {
    groups: Array.isArray(parsed?.groups) ? parsed.groups : [],
    excluded: Array.isArray(parsed?.excluded) ? parsed.excluded : [],
  };
}

/** 与 notes.json 同一套写法：文件锁 + 临时文件原子替换，网页与命令行可以同时用。 */
export function mutateLinks(paths, edit) {
  const lockFile = lock(paths.dir);
  try {
    const current = readLinks(paths);
    const next = edit(structuredClone(current)) ?? current;
    atomicWrite(paths.links, `${JSON.stringify(next, null, 2)}\n`);
    return next;
  } finally {
    unlock(lockFile);
  }
}

const cleanKeys = keys => [...new Set((keys ?? []).map(key => String(key).trim()).filter(Boolean))];

/** 把若干 key 归进一个手工组：命中已有组就并进去，否则新建。 */
export function linkKeys(paths, keys, { note = '', editor = 'agent' } = {}) {
  const members = cleanKeys(keys);
  if (members.length < 2) throw new Error('手工关联至少要两条 key');
  return mutateLinks(paths, store => {
    const hit = store.groups.find(group => members.some(key => (group.keys ?? []).includes(key)));
    if (hit) {
      hit.keys = [...new Set([...(hit.keys ?? []), ...members])].sort();
      hit.updatedAt = stamp();
      hit.editor = editor;
      if (note) hit.note = note;
    } else {
      store.groups.push({ id: `m${Date.now().toString(36)}`, keys: members.sort(), note, updatedAt: stamp(), editor });
    }
    return store;
  });
}

/** 把若干 key 从手工组里摘出去；组里不足两条就把组删掉。 */
export function unlinkKeys(paths, keys, { editor = 'agent' } = {}) {
  const members = new Set(cleanKeys(keys));
  return mutateLinks(paths, store => {
    const kept = [];
    for (const group of store.groups) {
      const rest = (group.keys ?? []).filter(key => !members.has(key));
      if (rest.length >= 2) kept.push({ ...group, keys: rest.sort(), updatedAt: stamp(), editor });
    }
    store.groups = kept;
    return store;
  });
}

export function dropGroup(paths, id, { editor = 'agent' } = {}) {
  return mutateLinks(paths, store => {
    store.groups = store.groups.filter(group => group.id !== id);
    return store;
  }, { editor });
}

/** 「这一组同句是故意分开的」——挡掉自动组，并把当时的成员签名一起存下来。 */
export function excludeAutoGroup(paths, keys, { note = '', editor = 'agent' } = {}) {
  const members = cleanKeys(keys);
  const sig = groupSignature(members);
  return mutateLinks(paths, store => {
    if (!store.excluded.some(entry => entry.sig === sig)) {
      store.excluded.push({ sig, keys: members.sort(), note, updatedAt: stamp(), editor });
    }
    return store;
  });
}

/**
 * 取消「故意分开」。
 * 命令行只会给一个 key（人就是在某一条上点「这组本来就该各留一条」的，回来也只会说这一条），
 * 所以要按「排除记录里含这个 key」来删，不能只比对签名——签名是整组成员的哈希，
 * 单传一个 key 永远对不上，早先 keep-together 报「已取消」而记录还在，就是这个原因。
 */
export function unexcludeAutoGroup(paths, keys, { editor = 'agent' } = {}) {
  const wanted = new Set(cleanKeys(keys));
  const sig = groupSignature([...wanted]);
  return mutateLinks(paths, store => {
    store.excluded = store.excluded.filter(entry => entry.sig !== sig && !(entry.keys ?? []).some(key => wanted.has(key)));
    return store;
  }, { editor });
}

/**
 * 算出每个 key 的相关词条。
 * 返回 { byKey: Map(key → [{key, source, groupId, value}]), groups: [{id, source, keys, note}] }
 * ——groups 那一份是给「分组」视图与同步勾选用的，byKey 是给单条详情用的。
 */
export function groupsFor(rows, links = { groups: [], excluded: [] }) {
  const excluded = new Set((links.excluded ?? []).map(entry => entry.sig));
  const byValue = new Map();
  for (const row of rows) {
    const list = byValue.get(row.value) ?? [];
    list.push(row.key);
    byValue.set(row.value, list);
  }
  const groups = [];
  for (const [value, keys] of byValue) {
    if (keys.length < 2) continue;
    if (excluded.has(groupSignature(keys))) continue;
    groups.push({ id: `a${groupSignature(keys)}`, source: '同句', keys: keys.sort(), value });
  }
  for (const group of links.groups ?? []) {
    const keys = cleanKeys(group.keys).filter(key => rows.some(row => row.key === key));
    if (keys.length < 2) continue;                       // 字典里删了一条，手工组就只剩孤单一条，不必再算一组
    groups.push({ id: group.id, source: '手工', keys: keys.sort(), note: group.note ?? '', updatedAt: group.updatedAt ?? '' });
  }
  const byKey = new Map();
  for (const group of groups) {
    for (const key of group.keys) {
      const list = byKey.get(key) ?? [];
      for (const other of group.keys) {
        if (other === key) continue;
        if (list.some(entry => entry.key === other && entry.source === group.source)) continue;
        list.push({ key: other, source: group.source, groupId: group.id });
      }
      byKey.set(key, list);
    }
  }
  return { byKey, groups };
}
