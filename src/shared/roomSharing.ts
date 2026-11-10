import type { Catalog, ContentPack, Definition } from './types';
import { canonical, contentHash } from './content';
import { readOnlyImport } from './packLock';
import { definitions } from './sample';
import { CONTENT_KIND_LABELS } from './labels';
import { copyDefinitions } from '../workshop/copyWorks';

// FB-047：房间分享（参与者按作品提交、房主按作品接纳、版本冲突处理）的判定口径都在这里。
// 界面只负责摊控件与文案，规则本身要能被单测钉住，所以不散进 Play.tsx。
//
// 三条相互独立的通道，都只在**未开局**时开放：
// ① 参与者挑自己工坊里的任意数量作品 → 提交给房间（提案）。
// ② 房主在提案里挑任意数量，两个结果两个按钮：加入本局房间（只改房间 catalog）/ 加入我的工坊（写房主本机库，一律只读）。
// ③ 房主从房间整体作品里挑任意数量加入自己工坊（与提案无关）。
// 冲突口径：一件作品一局只有一个生效版本；没被采用的那版要么丢弃，要么「保留双方」另存副本加入房间（引用自动重映射）。

/** 提案 / 房间内一件作品带上内容哈希：房主端据此判断「与房内已有内容是否一字不差」。 */
export async function proposalItems(pack: ContentPack): Promise<{ definition: Definition; hash: string }[]> {
  return Promise.all(pack.definitions.map(async definition => ({ definition, hash: await contentHash(definition) })));
}

/** 顶层字段 → 中文说法（改动摘要用；没列到的字段按原样显示，至少看得出改了哪一项）。 */
const FIELD_HINTS: Record<string, string> = {
  name: '名称', description: '说明', author: '作者', tags: '标签', cardType: '卡片类型', cost: '使用费用',
  level: '最低使用等级', maxCopies: '可携带张数', hyper: 'Hyper 标记', hp: '生命', maxHp: '生命上限',
  handKeep: '手牌上限', cardUses: '可用卡片次数', atk: '攻击', def: '防御', evd: '闪避', rec: '恢复',
  stars: '星星', wins: '胜利数', role: '身份', effectGraph: '效果节点', scripts: '脚本', passive: '常驻修正',
  passiveEffect: '常驻效果', inlineReserves: '卡内储备', bossId: 'Boss 卡片', wildIds: '野怪名单',
  mineCardId: '布雷陷阱卡', sporeCardIds: '孢子卡片', hyperId: 'Hyper 卡', layout: '棋盘布局',
  stacking: '叠加规则', unit: '计时方式', image: '图片',
};

/**
 * 两份同 ID 作品的改动摘要：只比顶层字段（值用 canonical 归一化后比字符串，属性顺序不影响）。
 * 不做节点图内部 diff——那要另一套图比对，界面上也写明「只比到顶层字段」。
 */
export function definitionFieldDiff(left: Definition, right: Definition): string[] {
  if (left.id !== right.id) return ['内容 ID 不同'];
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].filter(key => key !== 'revision');
  const before = left as unknown as Record<string, unknown>;
  const after = right as unknown as Record<string, unknown>;
  const changed: string[] = [];
  for (const key of keys) {
    const a = before[key];
    const b = after[key];
    if (a === undefined && b === undefined) continue;
    if (canonical(a ?? null) === canonical(b ?? null)) continue;
    changed.push(FIELD_HINTS[key] ?? key);
  }
  return changed;
}

export interface ShareItemInput { proposalId: string; authorName: string; definition: Definition; hash: string }
export type ShareVersionSource = 'room' | 'proposal';
/** 一件作品的一个候选版本。 */
export interface ShareVersion { source: ShareVersionSource; proposalId?: string; authorName?: string; definition: Definition; hash: string }
export interface ShareConflictGroup { id: string; name: string; kind: Definition['kind']; versions: ShareVersion[]; conflict: boolean }

/**
 * 把「房里现有版 + 各提案版」按内容 ID 归成候选版本组。
 * `roomHashes` 是房内每件作品的现算哈希（服务端与房主端都用同一个 contentHash，能直接比）。
 * 只有出现两种以上内容哈希才算冲突；哈希一致的那些版本视为同一份，不算冲突也不警告。
 */
export function groupShareVersions(roomCatalog: Catalog, roomHashes: Map<string, string>, items: ShareItemInput[]): Map<string, ShareConflictGroup> {
  const groups = new Map<string, ShareConflictGroup>();
  const touch = (id: string, name: string, kind: Definition['kind']) => {
    const group = groups.get(id) ?? { id, name, kind, versions: [], conflict: false };
    if (!group.name) group.name = name;
    groups.set(id, group);
    return group;
  };
  const refresh = (group: ShareConflictGroup) => { group.conflict = new Set(group.versions.map(entry => entry.hash)).size > 1; };
  for (const definition of definitions(roomCatalog)) {
    const hash = roomHashes.get(definition.id) ?? '';
    touch(definition.id, definition.name, definition.kind).versions.push({ source: 'room', definition, hash });
  }
  for (const item of items) {
    const group = touch(item.definition.id, item.definition.name, item.definition.kind);
    group.versions.push({ source: 'proposal', proposalId: item.proposalId, authorName: item.authorName, definition: item.definition, hash: item.hash });
    refresh(group);
  }
  for (const group of groups.values()) refresh(group);
  return groups;
}

/** 房主端那行版本说明：新增内容 / 房里正在用的版本 / 与房内那版差在哪。 */
export function shareVersionNote(group: ShareConflictGroup, version: ShareVersion, roomHash?: string) {
  const roomVersion = group.versions.find(entry => entry.source === 'room');
  if (!roomVersion) return `房间里还没有这件${CONTENT_KIND_LABELS[version.definition.kind]}，是新增内容。`;
  if (version.source === 'room') return '房间里正在用的这一版。';
  if (roomHash !== undefined && version.hash === roomHash) return '与房内那版内容一字不差，不算冲突。';
  const changed = definitionFieldDiff(roomVersion.definition, version.definition);
  return changed.length ? `与房内那版的差异（只比到顶层字段）：${changed.join('、')}。` : '与房内那版内容一致。';
}

/**
 * 按房主的决定结算本次「加入本局房间」：
 * `adopt[id]` = 'room' 或某个提案 ID —— 每件作品最终采用哪一版（不在冲突里的作品可以不填）；
 * `keepBothCopies` = 要另存副本加入房间的落选版本（引用自动重映射，见 copyWorks.ts）。
 * 返回要并入房间 catalog 的作品清单、每件采用了谁的版本，以及副本对照（给提示与日志用）。
 */
export function resolveShareAdoption(
  picked: { definition: Definition; proposalId: string; hash: string }[],
  adopt: Record<string, string>,
  keepBothCopies: { definition: Definition; proposalId: string }[],
) {
  const byId = new Map<string, { definition: Definition; from: string }>();
  for (const item of picked) {
    const wanted = adopt[item.definition.id];
    // 房主要用房里那版：这件就不进 catalog（保持原样）。
    if (wanted === 'room') continue;
    // 冲突组里房主点名要某个提案那版：没被点名的那些提案项跳过。
    if (wanted && wanted !== item.proposalId) continue;
    byId.set(item.definition.id, { definition: item.definition, from: item.proposalId });
  }
  // 「保留双方」：把没被采用的那几版复制成新 ID 一起进房间，引用跟着改到副本自己那份。
  const losers = keepBothCopies.filter(item => byId.get(item.definition.id)?.from !== item.proposalId);
  const copies = copyDefinitions(losers.map(item => item.definition), ' · 他人版本');
  const copiedFrom = losers.map((item, index) => ({ from: item.definition.id, fromName: item.definition.name, to: copies[index]?.id ?? '', toName: copies[index]?.name ?? '' }));
  return { definitions: [...[...byId.values()].map(entry => entry.definition), ...copies], adoptedFrom: byId, copiedFrom };
}

/** 接纳进工坊的口径（FB-047 ②）：一律标成只读，与 FB-040「不知道密码时只读导入」同一形态（不给密码框）。 */
export function readOnlyWorks(items: Definition[]): Definition[] {
  return readOnlyImport({ format: 'orange-forge', version: 2, name: '房间分享', definitions: items }).definitions;
}
