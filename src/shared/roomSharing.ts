import type { Catalog, ContentPack, Definition } from './types';
import { canonical, contentHash } from './content';
import { readOnlyImport } from './packLock';
import { definitions } from './sample';
import { CONTENT_KIND_LABELS } from './labels';
import { t } from './text';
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
  name: t('room.field_hint.name'), description: t('room.field_hint.description'), author: t('room.field_hint.author'), tags: t('room.field_hint.tags'), cardType: t('room.field_hint.card_type'), cost: t('room.field_hint.cost'),
  // 注音与风味文本一样只是显示用，但改了它两份作品确实不一样，摘要里得说得出这一条改的是哪一行。
  music: t('music.label'),
  nameRuby: t('room.field_hint.name_ruby'),
  // 动态费用（真人 2026-11-19，复验改成「开关 + 一张自动生成、绑死的专属图」）：这两条改了就是「费用改算法了」，
  // 摘要里要写得出是哪一行改的，别把原始字段名露给玩家。
  costGraphId: t('room.field_hint.cost_graph'),
  dynamicCost: t('room.field_hint.dynamic_cost'),
  costShowNumber: t('room.field_hint.cost_show_number'),
  level: t('room.field_hint.level'), maxCopies: t('room.field_hint.max_copies'), hyper: t('room.field_hint.hyper'), battleUsable: t('room.field_hint.battle_usable'), hp: t('room.field_hint.hp'), maxHp: t('room.field_hint.max_hp'),
  handKeep: t('room.field_hint.hand_keep'), cardUses: t('room.field_hint.card_uses'), atk: t('room.field_hint.atk'), def: t('room.field_hint.def'), evd: t('room.field_hint.evd'), rec: t('room.field_hint.rec'),
  stars: t('room.field_hint.stars'), wins: t('room.field_hint.wins'), role: t('room.field_hint.role'), effectGraph: t('room.field_hint.effect_graph'), scripts: t('room.field_hint.scripts'), passive: t('room.field_hint.passive'),
  passiveEffect: t('room.field_hint.passive_effect'), inlineReserves: t('room.field_hint.inline_reserves'), bossId: t('room.field_hint.boss_id'), wildIds: t('room.field_hint.wild_ids'),
  mineCardId: t('room.field_hint.mine_card_id'), sporeCardIds: t('room.field_hint.spore_card_ids'), hyperId: t('room.field_hint.hyper_id'), layout: t('room.field_hint.layout'),
  stacking: t('room.field_hint.stacking'), unit: t('room.field_hint.unit'), image: t('room.field_hint.image'),
};

/**
 * 两份同 ID 作品的改动摘要：只比顶层字段（值用 canonical 归一化后比字符串，属性顺序不影响）。
 * 不做节点图内部 diff——那要另一套图比对，界面上也写明「只比到顶层字段」。
 */
export function definitionFieldDiff(left: Definition, right: Definition): string[] {
  if (left.id !== right.id) return [t('room.share_version.id_different')];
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
  if (!roomVersion) return t('room.share_version.new_in_room', { kind: CONTENT_KIND_LABELS[version.definition.kind] });
  if (version.source === 'room') return t('room.share_version.room_current');
  if (roomHash !== undefined && version.hash === roomHash) return t('room.share_version.identical');
  const changed = definitionFieldDiff(roomVersion.definition, version.definition);
  return changed.length ? t('room.share_version.diff', { fields: changed.join(t('room.share_version.diff_separator')) }) : t('room.share_version.same_as_room');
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
  const copies = copyDefinitions(losers.map(item => item.definition), t('room.share_copy.suffix'));
  const copiedFrom = losers.map((item, index) => ({ from: item.definition.id, fromName: item.definition.name, to: copies[index]?.id ?? '', toName: copies[index]?.name ?? '' }));
  return { definitions: [...[...byId.values()].map(entry => entry.definition), ...copies], adoptedFrom: byId, copiedFrom };
}

/**
 * 面板默认勾选的判定（FB-047 返工，真人 2026-11-11 23:55：「重复卡片在选择加入房间时没有默认不勾选」）。
 * 判定基准是「这份清单要写进的那个目标里有没有这件」——加入本局房间就用房间里那份、加入工坊就用本机库里那份，
 * 之前一律拿本机工坊库比，于是房里已有、库里恰好没有的那份连标记都没有，房里一字不差那份还被当新作品默认勾上。
 * 返回 `{ same: true }` 表示与目标里那份一字不差（勾了不会改变任何东西），
 * `{ revision }` 表示同 ID 但内容不同（勾上才是覆盖 / 选版），空对象表示目标里没有。
 * 哈希还没现算出来时（`existingHash` 或 `incomingHash` 为空）不猜：按「不知道」处理，维持默认勾选。
 */
export function sharePickFlags(
  existing: Definition | undefined,
  existingHash: string | undefined,
  incomingHash: string | undefined,
): { same: boolean; revision?: number } {
  if (!existing) return { same: false };
  if (!existingHash || !incomingHash) return { same: false };
  if (existingHash === incomingHash) return { same: true };
  return { same: false, revision: existing.revision };
}

/** 接纳进工坊的口径（FB-047 ②）：一律标成只读，与 FB-040「不知道密码时只读导入」同一形态（不给密码框）。 */
export function readOnlyWorks(items: Definition[]): Definition[] {
  return readOnlyImport({ format: 'orange-forge', version: 2, name: t('server.share.workshop_pack_name'), definitions: items }).definitions;
}
