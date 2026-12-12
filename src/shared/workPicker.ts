import type { CardType, Definition } from './types';
import { CARD_LABELS, contentWorkLabel } from './labels';
import { t } from './text';

// DEV-188：通用「浏览并选择作品」窗口的展示口径。这个文件只放纯函数——
// 页签派生与匹配、搜索匹配、摘要文案；窗口本体与勾选状态在 src/components/WorkPicker.tsx，
// 引用闭包那套仍在 client/importPlan.ts（那里是判定范围的唯一一份来源）。
//
// 真人 2026-12-12 拍板的口径：
// ① 页签快速按类筛选参考房间构筑卡组那一排，但**卡片的六种种类拆开**，
//    与其它作品类型（角色／地图／储备／全局／子图）**同级并列**，不单独列「卡片」这一类；
// ② 只列候选池里实际存在的种类（「全部」永远在），计数由窗口按整池现算；
// ③ 搜索是各落点旧口径的并集：名称／ID／作者／标签／说明（外加种类标签与行注记）。

/** 页签取值：全部、六种卡片种类、以及其它作品种类。卡片种类与其它种类同级，没有「卡片」一档。 */
export type WorkPickerTab = 'all' | CardType | 'character' | 'map' | 'reserve' | 'global' | 'subgraph';

/** 非卡片的种类页签，按这个顺序排列（与 CONTENT_KIND_LABELS 的书写顺序一致）。 */
const NON_CARD_TABS = ['character', 'map', 'reserve', 'global', 'subgraph'] as const;

/** 候选池里实际存在哪些种类就列哪些页签：六种卡片种类按 CARD_LABELS 顺序，其它种类按 NON_CARD_TABS 顺序。 */
export function workPickerTabs(definitions: readonly Definition[]): WorkPickerTab[] {
  const tabs: WorkPickerTab[] = ['all'];
  for (const type of Object.keys(CARD_LABELS) as CardType[]) {
    if (definitions.some(item => item.kind === 'card' && item.cardType === type)) tabs.push(type);
  }
  for (const kind of NON_CARD_TABS) {
    if (definitions.some(item => item.kind === kind)) tabs.push(kind);
  }
  return tabs;
}

/** 一件作品属不属于这个页签：卡片种类页签只认卡片作品，其它种类页签认同名种类的作品。 */
export function workPickerTabMatches(definition: Definition, tab: WorkPickerTab): boolean {
  if (tab === 'all') return true;
  if (definition.kind === 'card') return definition.cardType === tab;
  return definition.kind === tab;
}

/**
 * 快速搜索：名称／ID／作者／标签／说明，外加种类标签与行注记（卡内储备的所属作品、来源内容包）。
 * 忽略首尾空白与大小写——与作品库、导入清单、构筑卡组那几处旧口径同一写法，只是范围取并集。
 */
export function workPickerMatchesQuery(definition: Definition, query: string, note?: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  return `${definition.name} ${definition.id} ${definition.author ?? ''} ${(definition.tags ?? []).join(' ')} ${definition.description ?? ''} ${contentWorkLabel(definition)} ${note ?? ''}`.toLowerCase().includes(trimmed);
}

/** 多选模式的确认摘要（导入／提交那几处的底下一行）：从 ImportPicker 原样搬来的口径。 */
export interface WorkPickerSummary { total: number; overwritten: number; readonly: number }

export function workPickerSummaryText(counts: { selected: number; overwrittenSelected: number; sameSelected?: number; forced: number; readonlySelected: number; conflicts?: number; keepingBoth?: number; target?: 'room' | 'workshop' }) {
  if (!counts.selected) return t('workshop.value_5.4');
  const parts = [t('workshopx.9267', { p0: counts.selected })];
  if (counts.overwrittenSelected) parts.push(counts.target === 'room' ? t('room.ui.summary_overwrite_room', { p0: counts.overwrittenSelected }) : t('workshopx.9268', { p0: counts.overwrittenSelected }));
  if (counts.sameSelected) parts.push(counts.target === 'room' ? t('room.ui.summary_same_room', { p0: counts.sameSelected }) : t('room.ui.summary_same_workshop', { p0: counts.sameSelected }));
  if (counts.forced) parts.push(t('workshopx.9269', { p0: counts.forced }));
  if (counts.readonlySelected) parts.push(t('workshopx.9270', { p0: counts.readonlySelected }));
  if (counts.conflicts) parts.push(t('workshopx.9271', { p0: counts.conflicts }));
  if (counts.keepingBoth) parts.push(t('workshopx.9272', { p0: counts.keepingBoth }));
  return `${parts.join('，')}。`;
}

