import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { writeClipboard } from '../client/platform';
import { definitionReferenceIds, importDefaultPicks, importReferenceClosure, isImportPickExisting, pickPack } from '../client/importPlan';
import { CARD_LABELS, CONTENT_KIND_LABELS, cardTypeLabel, contentWorkLabel } from '../shared/labels';
import { cardCostText } from '../shared/cardCost';
import { contentLinkMarkup } from '../shared/contentLinks';
import { inlineReservesOf } from '../shared/inlineReserves';
import { t, tp } from '../shared/text';
import type { ActiveDefinition, Catalog, CardType, Definition, MapDefinition } from '../shared/types';
import { EMPTY_WORK_FILTER, collectWorkFilterOptions, matchesWorkFilter, sortWorks, workFilterConditionCount, type WorkFilter, type WorkSort } from '../shared/workshopQuery';
import { workPickerMatchesQuery, workPickerSummaryText, workPickerTabMatches, workPickerTabs, type WorkPickerSummary, type WorkPickerTab } from '../shared/workPicker';
import { Board } from './Board';
import { CardArt } from './CardArt';
// DEV-215（真人 2026-12-17）：卡片行的信息行行首加一枚类型字章（非卡片行不加）。
import { CardTypeIcon } from './CardTypeIcon';
// DEV-216（真人 2026-12-17）：卡名那一行的标签——与卡面标签同一颗胶囊，横排顶右边（覆盖在 styles.css 的 `.work-picker-row-tags`）。
import { CardTags } from './CardTags';
import { CardText } from './CardText';
// DEV-251（真人 2026-12-27）：紧凑行卡文之后的主动效果显示（带框的效果名）。
import { ActiveNameChips } from './ActiveFaceBlock';
import { ContentDetails, inspectDefinition, type Inspection } from './ContentDetails';
import { HelpTip } from './HelpTip';
import { useInspectPress } from './useInspectPress';
import { WorkFilterPanel } from '../workshop/WorkshopFilters';

// DEV-188：通用「浏览并选择作品」窗口。游戏里原本各有一摊的选作品界面（导入清单、查找作品 ID、
// AI 引用清单、效果节点里的作品下拉、各处种类受限的下拉）统一改成打开这一份窗口。
//
// 三种功能模式，按落点启用：
// - single：点一行即选中并关闭（与原先下拉「选中即生效」一致）；可「清除选择」留空；
// - multi：复选框多选＋底部摘要与确认；可选启用引用闭包（client/importPlan 那套口径）与版本冲突采用；
// - copy：不勾选不确认，每行给「复制 ID」「复制卡文链接」两个特殊操作。
//
// 展示照房间构筑卡组那一档紧凑行：46×46 缩略图（地图照作品库口径走棋盘缩略图）＋名称＋信息行＋说明。
// 页签快速按类筛选：卡片的六种种类拆开，与其它作品类型同级并列，不单独列「卡片」一类（口径在 shared/workPicker.ts）。
// 排序筛选完整复用工坊那一套（shared/workshopQuery + WorkFilterPanel），搜索是各落点旧口径的并集。

/** 一件候选作品。徽标与锁定那几面是可选的：导入／提交类落点用徽标，AI 引用用 locked，普通落点只用 definition。 */
export interface WorkPickerEntry {
  definition: Definition;
  /** 行注记：来源内容包、卡内储备的所属作品等。 */
  note?: string;
  /** 种类显示名的覆盖（「查找作品 ID」里的卡内储备行写「卡内储备效果」，与旧清单同口径）。 */
  kindLabel?: string;
  /** 只读作品（只读导入的）。 */
  readonly?: boolean;
  /** 目标里已有这件且内容一字不差（导入语义：默认不勾）。 */
  same?: boolean;
  /** 会覆盖目标里的 rN（导入语义：默认不勾）。 */
  revision?: number;
  /** 复选框锁住且始终选中（例如 AI 编写里效果必须用到的引用）。 */
  locked?: boolean;
  /** 锁住原因的短标签（显示在名字旁，全文放 title）。 */
  lockedLabel?: string;
  /** 锁住原因的全文（悬停提示）。 */
  lockedReason?: string;
  /** 调用方自用元数据（例如单件整包导入），窗口不读。 */
  whole?: boolean;
}

/** 一件作品在目标里的版本冲突（FB-047）：调用方点名采用哪一版，还能把落选那版另存副本。 */
export interface ImportConflictVersion { key: string; label: string; detail: string; authorName?: string; definition: Definition; hash: string }
export interface ImportConflict { id: string; roomHash?: string; roomDefinition?: Definition; roomLabel?: string; options: ImportConflictVersion[] }

export type WorkPickerMode = 'single' | 'multi' | 'copy';

interface WorkPickerProps {
  mode: WorkPickerMode;
  /** 窗口标题（同时是可及名称）。 */
  title: string;
  entries: WorkPickerEntry[];
  /** 明细里跳其它作品时用得上（作品明细弹窗的解析目录）。 */
  catalog?: Catalog;
  /** 多选：初始勾选。引用闭包开启且未给时，用导入默认策略（除「已有」与「被引用带进来」之外全勾）。 */
  initialSelected?: string[];
  /** 单选：当前值；不在候选池里时钉一行禁用项保住它，直到换选或清除。 */
  initialSelection?: string | null;
  /** 单选／多选：允许把值留空；多选空选择时确认也提交空清单。 */
  allowClear?: boolean;
  /** 多选：确认按钮的基础文案，窗口渲染成「文案（N 项）」。 */
  confirmLabel?: string;
  closeLabel?: string;
  /** 多选：引用闭包——被候选里别项引用、目标里又没有替身的作品自动勾上并锁住复选框。 */
  closure?: boolean;
  /** 多选：版本冲突（按内容 ID）。给了才会渲染「用哪一版」的单选与「保留双方」复选框。 */
  conflicts?: ImportConflict[];
  adopt?: Record<string, string>;
  onAdopt?: (next: Record<string, string>) => void;
  /** 「已在」「会覆盖」两颗徽标的措辞跟落点走（房间内 / 本机工坊）。 */
  badgeTarget?: 'room' | 'workshop';
  /** 标题后的问号说明。 */
  intro?: string;
  /** 列表下面那句常显说明。 */
  note?: string;
  /** 复制模式用不上确认；单选与多选在确认时把选中的作品交回去（多选另带摘要）。 */
  onConfirm?: (definitions: Definition[], summary?: WorkPickerSummary) => void;
  onClose: () => void;
  /** 复制结果的 toast（不给就只落在窗口内的状态行）。 */
  notify?: (message: string) => void;
}

/** 页签是不是某种卡片种类（`in` 收窄不了联合类型，这里给一个类型守卫）。 */
const CARD_TAB_TYPES = Object.keys(CARD_LABELS) as CardType[];
function isCardTab(tab: WorkPickerTab): tab is CardType {
  return (CARD_TAB_TYPES as string[]).includes(tab);
}

/** 作品种类页签的显示名：「全部」＋六种卡片种类＋其它种类，全部走词条。 */
function workPickerTabLabel(tab: WorkPickerTab): string {
  if (tab === 'all') return t('workshop.value_0');
  if (isCardTab(tab)) return CARD_LABELS[tab];
  return CONTENT_KIND_LABELS[tab];
}

/** 卡片种类页签要按「卡片」档给排序筛选项（与工坊「卡片」标签页同一语义）。 */
function workPickerPanelKind(tab: WorkPickerTab): 'all' | 'card' | 'character' | 'map' | 'reserve' | 'global' | 'subgraph' {
  if (tab === 'all') return 'all';
  if (isCardTab(tab)) return 'card';
  return tab;
}

function WorkPickerArt({ definition }: { definition: Definition }) {
  return definition.kind === 'map' ? <Board map={definition as MapDefinition} small /> : <CardArt item={definition} />;
}

/** 信息行：卡片写种类·等级·费用（动态费用写「不定」），其余作品写种类显示名（可被条目覆盖）。 */
function workPickerMeta(definition: Definition, kindLabel?: string): string {
  if (definition.kind === 'card') return `${cardTypeLabel(definition)} · LV.${definition.level} · ${t('lobby.deck_cost')} ${cardCostText(definition)}`;
  return kindLabel ?? contentWorkLabel(definition);
}

export function WorkPicker({ mode, title, entries, catalog, initialSelected, initialSelection, allowClear, confirmLabel, closeLabel, closure = false, conflicts = [], adopt = {}, onAdopt, badgeTarget = 'workshop', intro, note, onConfirm, onClose, notify }: WorkPickerProps) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<WorkPickerTab>('all');
  const [sort, setSort] = useState<WorkSort | null>(null);
  const [filter, setFilter] = useState<WorkFilter>(EMPTY_WORK_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const [inspection, setInspection] = useState<Inspection>();
  const [copyStatus, setCopyStatus] = useState('');
  const pressRow = useInspectPress<HTMLElement>();

  // 勾选状态：闭包开启时用导入默认策略起步，否则用调用方给的初始清单（AI 引用那边就是现清单）。
  const [picked, setPicked] = useState<Set<string>>(() => (closure ? importDefaultPicks(entries) : new Set(initialSelected ?? [])));
  const [single, setSingle] = useState<string | null>(initialSelection ?? null);

  const works = useMemo(() => entries.map(entry => entry.definition), [entries]);
  // DEV-251：紧凑档主动效果的解析池——目录在前、候选行里的主动效果作品在后补位
  // （例如导入清单：被引的主动效果与礼物卡同在一个包里、目录里还没有它）。
  // 同 ID 两边都有时以目录那份为准。
  const pickerCatalog = useMemo<Catalog | undefined>(() => {
    const extra = entries.filter(entry => entry.definition.kind === 'active').map(entry => entry.definition as ActiveDefinition);
    if (!extra.length) return catalog;
    const actives = Object.fromEntries(extra.map(def => [def.id, def]));
    return { ...(catalog ?? { cards: {}, characters: {}, maps: {} }), actives: Object.assign(actives, catalog?.actives) };
  }, [catalog, entries]);
  const tabs = useMemo(() => workPickerTabs(works), [works]);
  const existing = useMemo(() => new Set(entries.filter(isImportPickExisting).map(entry => entry.definition.id)), [entries]);
  const closureResult = useMemo(() => (closure ? importReferenceClosure(works, picked, existing) : undefined), [closure, works, picked, existing]);
  // 最终勾选集：闭包口径由 importReferenceClosure 算；否则是手勾的加上锁住项（AI 的效果内引用）。
  const effective = useMemo(() => {
    if (closureResult) return closureResult.selected;
    const set = new Set(picked);
    for (const entry of entries) if (entry.locked) set.add(entry.definition.id);
    return set;
  }, [closureResult, picked, entries]);
  const auto = closureResult?.auto ?? new Set<string>();

  const searched = useMemo(() => entries.filter(entry => (tab === 'all' || workPickerTabMatches(entry.definition, tab)) && workPickerMatchesQuery(entry.definition, query, entry.note)), [entries, tab, query]);
  const filterOptions = useMemo(() => collectWorkFilterOptions(searched.map(entry => entry.definition)), [searched]);
  // 排序口径与工坊一致（sortWorks 吃 Definition[]），排完再按 ID 认回条目——条目上的徽标与注记不能丢。
  const visible = useMemo(() => {
    const pool = searched.filter(entry => matchesWorkFilter(entry.definition, filter));
    const byId = new Map(pool.map(entry => [entry.definition.id, entry]));
    return sortWorks(pool.map(entry => entry.definition), sort).map(definition => byId.get(definition.id)!);
  }, [searched, filter, sort]);
  const conditionCount = workFilterConditionCount(sort, filter);

  const selectedWorks = works.filter(definition => effective.has(definition.id));
  const overwrittenSelected = entries.filter(entry => entry.revision !== undefined && effective.has(entry.definition.id)).length;
  const sameSelected = entries.filter(entry => entry.same && effective.has(entry.definition.id)).length;
  const readonlySelected = entries.filter(entry => entry.readonly && effective.has(entry.definition.id)).length;
  const conflictById = useMemo(() => new Map(conflicts.map(conflict => [conflict.id, conflict])), [conflicts]);
  const conflictSelected = conflicts.filter(conflict => effective.has(conflict.id)).length;
  const keepingBoth = conflicts.filter(conflict => effective.has(conflict.id) && adopt[`keep:${conflict.id}`] === '1').length;
  const references = useMemo(() => new Map(selectedWorks.map(definition => [definition.id, definitionReferenceIds(definition)])), [selectedWorks]);

  // Esc：明细开着先关明细（它是原生 dialog，自己会收 Esc），筛选面板开着先收面板，最后才关窗口。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (inspection) return;
      if (filterOpen) { setFilterOpen(false); return; }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspection, filterOpen, onClose]);

  function toggle(id: string) {
    setPicked(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function pickVisible(select: boolean) {
    setPicked(previous => {
      const next = new Set(previous);
      for (const entry of visible) { if (select) next.add(entry.definition.id); else next.delete(entry.definition.id); }
      return next;
    });
  }
  function confirmMulti() {
    // allowClear 的多选字段允许空选择；空包不能走 pickPack，否则只关窗不会清掉原值。
    if (!effective.size && allowClear) { onConfirm?.([]); onClose(); return; }
    // 与导入清单同一道闸：选中项先过一遍 validatePack，合成不出包就不动目标。
    const pack = pickPack(t('workshop.value_3.3'), selectedWorks, effective);
    if (!pack) { onClose(); return; }
    onConfirm?.(pack.definitions, { total: pack.definitions.length, overwritten: overwrittenSelected, readonly: readonlySelected });
    onClose();
  }
  function chooseSingle(definition: Definition) {
    onConfirm?.([definition]);
    onClose();
  }
  async function copyValue(value: string, message: string) {
    try {
      await writeClipboard(value);
      setCopyStatus(message);
      notify?.(message);
    } catch {
      // 剪贴板不可用（权限或平台）：把值本身摊在状态行里，至少抄得走。
      setCopyStatus(value);
      notify?.(value);
    }
  }

  const currentMissing = mode === 'single' && single !== null && !entries.some(entry => entry.definition.id === single);
  const rowInspect = (definition: Definition) => () => setInspection(inspectDefinition(definition));

  function renderBadges(entry: WorkPickerEntry) {
    const definition = entry.definition;
    return <>
      {entry.locked && <em className="work-picker-badge is-locked" title={entry.lockedReason}>{entry.lockedLabel ?? t('workshop.jsx.5')}</em>}
      {entry.same && <em className="work-picker-badge is-same" title={badgeTarget === 'room' ? t('room.ui.title_same_room') : t('room.ui.title_same_workshop')}>{badgeTarget === 'room' ? t('room.ui.badge_same_room') : t('room.ui.badge_same_workshop')}</em>}
      {entry.revision !== undefined && <em className="work-picker-badge is-overwrite" title={badgeTarget === 'room' ? t('room.ui.title_overwrite_room', { p0: entry.revision }) : t('workshopx.9263', { p0: entry.revision })}>{badgeTarget === 'room' ? t('room.ui.badge_overwrite_room', { p0: entry.revision }) : t('workshop.jsxp.9', { p0: tp(entry.revision) })}</em>}
      {entry.readonly && <em className="work-picker-badge is-readonly" title={t('workshop.s160')}>{t('workshop.s134')}</em>}
    </>;
  }

  function renderConflict(entry: WorkPickerEntry) {
    const definition = entry.definition;
    if (!effective.has(definition.id) || !conflictById.has(definition.id)) return null;
    const conflict = conflictById.get(definition.id)!;
    const chosen = adopt[conflict.id] ?? conflict.options.find(option => option.key !== 'room')?.key ?? conflict.options[0]?.key ?? '';
    const loser = conflict.options.find(option => option.key !== chosen);
    const keepingRoom = chosen === 'room';
    return <span className="work-picker-conflict" role="group" aria-label={t('workshopx.9265', { p0: definition.name })}>
      <small className="work-picker-conflict-title">{t('workshop.jsxp.12', { p0: tp(conflict.options.length), p1: tp(loser ? t('workshop.s162') : '') })}</small>
      {conflict.options.map(option => <label className="checkbox-label" key={option.key} title={option.detail}>
        <input type="radio" name={`adopt-${definition.id}`} checked={chosen === option.key} onChange={() => onAdopt?.({ ...adopt, [definition.id]: option.key })} />
        {t('workpicker.use_version', { p0: option.label })}{option.key === 'room' ? t('workshop.s163') : ''}
      </label>)}
      {!!loser && <label className="checkbox-label work-picker-both" title={t('workshopx.9266', { p0: loser.label })}>
        <input type="checkbox" checked={adopt[`keep:${definition.id}`] === '1'} onChange={event => onAdopt?.({ ...adopt, [`keep:${definition.id}`]: event.target.checked ? '1' : '' })} />
        {t('workpicker.keep_both', { p0: keepingRoom ? t('workshop.s164') : t('workshop.s165') })}
      </label>}
      {keepingRoom && !adopt[`keep:${definition.id}`] && <small className="work-picker-conflict-note">{t('workshop.jsxp.13', { p0: tp(contentWorkLabel(definition)) })}</small>}
    </span>;
  }

  const content = <div className="import-lock-scrim work-picker-scrim"><div className="import-lock-panel work-picker-panel" role="dialog" aria-modal="true" aria-label={title}>
    <div className="section-heading"><h2>{title}{intro !== undefined && <HelpTip text={intro} />}</h2><button className="icon-button" onClick={onClose} aria-label={closeLabel ?? t('workpicker.close')}><X size={16} /></button></div>
    {entries.length === 0 ? <p className="work-picker-empty">{t('workpicker.empty_pool')}</p> : <>
      <div className="work-picker-toolbar">
        <label className="search-box work-picker-search"><Search size={16} /><input type="search" placeholder={t('workshop.s157')} aria-label={t('workshop.s158')} value={query} autoFocus onChange={event => setQuery(event.target.value)} /></label>
        {mode !== 'copy' && <button type="button" className={`button secondary work-filter-open ${conditionCount ? 'is-active' : ''}`} aria-haspopup="dialog" aria-expanded={filterOpen} title={t('workshop.title')} onClick={() => setFilterOpen(open => !open)}>{t('workshop.jsx.195')}{conditionCount ? <span>{conditionCount}</span> : ''}</button>}
      </div>
      {mode !== 'copy' && <div className="work-picker-tabline">
        <div className="work-picker-tabs" role="group" aria-label={t('workpicker.category')}>
          {tabs.map(next => <button type="button" key={next} aria-pressed={tab === next} onClick={() => setTab(next)}>{workPickerTabLabel(next)}<span>{works.filter(definition => workPickerTabMatches(definition, next)).length}</span></button>)}
        </div>
        {mode === 'multi' && <span className="work-picker-bulk">
          <button type="button" className="button secondary" disabled={!visible.length} onClick={() => pickVisible(true)}>{t('workshop.jsx.101')}</button>
          <button type="button" className="button secondary" disabled={!visible.some(entry => effective.has(entry.definition.id) && !auto.has(entry.definition.id) && !entry.locked)} onClick={() => pickVisible(false)}>{t('workshop.jsx.102')}</button>
        </span>}
      </div>}
      <ul className="work-picker-list" aria-label={t('workpicker.list')}>
        {currentMissing && <li className="work-picker-row work-picker-row-missing" aria-disabled="true">
          <span className="work-picker-row-copy"><strong>{t('workshop.jsxp.7', { p0: single })}</strong><small>{t('workpicker.unavailable_hint')}</small></span>
        </li>}
        {mode === 'copy' ? visible.map(entry => {
          const definition = entry.definition;
          return <li key={definition.id} className="work-picker-row" title={t('workshopx.9279', { p0: entry.kindLabel ?? contentWorkLabel(definition), p1: definition.id })} {...pressRow(rowInspect(definition))}>
            <span className="work-picker-row-art" aria-hidden="true"><WorkPickerArt definition={definition} /></span>
            <span className="work-picker-row-copy">
              <span className="work-picker-row-title"><strong>{definition.name}</strong>{renderBadges(entry)}<CardTags tags={definition.tags} className="work-picker-row-tags" /></span>
              <small>{definition.kind === 'card' && <CardTypeIcon card={definition} />}{[workPickerMeta(definition, entry.kindLabel), definition.author].filter(Boolean).join(' · ')} · r{definition.revision}</small>
              {entry.note && <small>{t('workshop.jsxp.10', { p0: tp(entry.note), p1: tp(inlineReservesOf(definition).length ? t('workshopx.9264', { p0: inlineReservesOf(definition).length }) : '') })}</small>}
              <small className="work-picker-row-id"><code>{definition.id}</code></small>
            </span>
            <span className="work-picker-row-actions">
              <button type="button" className="button secondary" onPointerDown={event => event.stopPropagation()} onClick={() => void copyValue(definition.id, t('workshop.s237'))}>{t('workshop.jsx.110')}</button>
              <button type="button" className="text-button" onPointerDown={event => event.stopPropagation()} onClick={() => void copyValue(contentLinkMarkup(definition.kind, definition.name, definition.id), t('workshop.value_13'))}>{t('workshop.jsx.111')}</button>
            </span>
          </li>;
        }) : visible.map(entry => {
          const definition = entry.definition;
          const locked = auto.has(definition.id) || !!entry.locked;
          if (mode === 'single') {
            const selected = single === definition.id;
            return <li key={definition.id}>
              <div className={`work-picker-row work-picker-row-choice ${selected ? 'is-selected' : ''}`} role="option" aria-selected={selected} tabIndex={0} title={t('workshopx.9279', { p0: entry.kindLabel ?? contentWorkLabel(definition), p1: definition.id })} onClick={() => chooseSingle(definition)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseSingle(definition); } }} {...pressRow(rowInspect(definition))}>
                <span className="work-picker-row-art" aria-hidden="true"><WorkPickerArt definition={definition} /></span>
                <span className="work-picker-row-copy">
                  <span className="work-picker-row-title"><strong>{definition.name}</strong>{renderBadges(entry)}{selected && <em className="work-picker-check">✓</em>}<CardTags tags={definition.tags} className="work-picker-row-tags" /></span>
                  <small>{definition.kind === 'card' && <CardTypeIcon card={definition} />}{[workPickerMeta(definition, entry.kindLabel), definition.author].filter(Boolean).join(' · ')}</small>
                  {entry.note && <small>{t('workshop.jsxp.10', { p0: tp(entry.note), p1: tp(inlineReservesOf(definition).length ? t('workshopx.9264', { p0: inlineReservesOf(definition).length }) : '') })}</small>}
                  <span className="work-picker-row-desc"><CardText text={definition.description || t('room.ui.s228')} /></span>
                  <ActiveNameChips catalog={pickerCatalog} owner={definition} />
                </span>
              </div>
            </li>;
          }
          const checked = effective.has(definition.id);
          const by = auto.has(definition.id) ? selectedWorks
            .filter(other => other.id !== definition.id && references.get(other.id)?.includes(definition.id))
            .map(other => other.name) : [];
          return <li key={definition.id} className={`work-picker-row ${entry.revision !== undefined ? 'is-overwrite' : ''} ${entry.same ? 'is-same' : ''} ${auto.has(definition.id) ? 'is-forced' : ''}`}>
            <label className="work-picker-row-label" title={t('workshopx.9279', { p0: entry.kindLabel ?? contentWorkLabel(definition), p1: definition.id })} {...pressRow(rowInspect(definition))}>
              <input type="checkbox" checked={checked} disabled={locked} aria-label={t('workpicker.select_work', { p0: definition.name })} onChange={() => toggle(definition.id)} />
              <span className="work-picker-row-art" aria-hidden="true"><WorkPickerArt definition={definition} /></span>
              <span className="work-picker-row-copy">
                <span className="work-picker-row-title"><strong>{definition.name}</strong>{renderBadges(entry)}<CardTags tags={definition.tags} className="work-picker-row-tags" /></span>
                <small>{definition.kind === 'card' && <CardTypeIcon card={definition} />}{[workPickerMeta(definition, entry.kindLabel), definition.author].filter(Boolean).join(' · ')} · r{definition.revision}</small>
                {entry.note && <small>{t('workshop.jsxp.10', { p0: tp(entry.note), p1: tp(inlineReservesOf(definition).length ? t('workshopx.9264', { p0: inlineReservesOf(definition).length }) : '') })}</small>}
                <span className="work-picker-row-desc"><CardText text={definition.description || t('room.ui.s228')} /></span>
                <ActiveNameChips catalog={pickerCatalog} owner={definition} />
                {auto.has(definition.id) && <small className="work-picker-forced">{t('workshop.jsxp.11', { p0: tp(by.slice(0, 2).join('、')), p1: tp(by.length > 2 ? '…' : ''), p2: tp(entry.revision !== undefined ? t('workshop.s161') : '') })}</small>}
                {entry.locked && entry.lockedReason && <small className="work-picker-forced" title={entry.lockedReason}>{t('workshop.jsx.5')}</small>}
                {renderConflict(entry)}
              </span>
            </label>
          </li>;
        })}
        {!visible.length && !currentMissing && <li className="work-picker-empty-row">{t('workshop.jsx.112')}</li>}
      </ul>
      {mode === 'multi' && <p className="subtle work-picker-summary" role="status">{workPickerSummaryText({ selected: effective.size, overwrittenSelected, sameSelected, forced: auto.size, readonlySelected, conflicts: conflictSelected, keepingBoth, target: badgeTarget })}</p>}
      {mode === 'copy' && copyStatus && <p className="subtle work-picker-summary" role="status">{copyStatus}</p>}
      <div className="inline-actions">
        {mode === 'multi' && <button type="button" className="button primary" disabled={!effective.size && !allowClear} onClick={confirmMulti}>{t('workshop.jsxp.14', { p0: tp(confirmLabel ?? t('workshop.jsx.128')), p1: tp(effective.size) })}</button>}
        {mode === 'single' && allowClear && single !== null && <button type="button" className="button secondary" title={t('workpicker.clear_hint')} onClick={() => { onConfirm?.([]); onClose(); }}>{t('workpicker.clear')}</button>}
        <button type="button" className="button secondary" onClick={onClose}>{mode === 'multi' ? t('workshop.jsx.103') : t('workpicker.close')}</button>
      </div>
      {note !== undefined && <p className="subtle">{note}</p>}
    </>}
    {inspection && <ContentDetails item={inspection} catalog={catalog} close={() => setInspection(undefined)} />}
  </div>
  {filterOpen && <div className="import-lock-scrim work-picker-filter-scrim"><WorkFilterPanel kind={workPickerPanelKind(tab)} options={filterOptions} sort={sort} filter={filter} onSort={setSort} onFilter={setFilter} close={() => setFilterOpen(false)} clear={() => { setSort(null); setFilter(EMPTY_WORK_FILTER); }} /></div>}
  </div>;

  // 节点里的触发按钮也开这份窗口：React Flow 的节点带 transform，position:fixed 会被它带歪，
  // 所以整层挂到 document.body 上（页面各处也都在 body，样式与层级与既有弹窗一致）。
  return createPortal(content, document.body);
}

interface WorkPickerFieldProps {
  /** 字段标签（显示在控件旁，也进触发按钮的可及名）。 */
  label: string;
  /** 标签不显示出来（落点已有标题点名这块时），可及名照旧。 */
  hideLabel?: boolean;
  mode: 'single' | 'multi';
  /** 候选池（种类受限的字段由调用方先把池子筛好）。 */
  entries: WorkPickerEntry[];
  catalog?: Catalog;
  /** 单选给当前 id（可为 null）；多选给当前勾选清单。 */
  value: string | string[] | null;
  onChange: (ids: string[]) => void;
  placeholder?: string;
  /** 窗口标题；不给就用字段标签。 */
  title?: string;
  confirmLabel?: string;
  closeLabel?: string;
  allowClear?: boolean;
  closure?: boolean;
  intro?: string;
  note?: string;
  badgeTarget?: 'room' | 'workshop';
  disabled?: boolean;
  notify?: (message: string) => void;
}

/**
 * 「字段标签＋触发按钮＋窗口」的一体化字段：原先那些种类受限的原生下拉（角色 Hyper 卡、
 * 地图的野怪／Boss／地雷卡、等待室的角色与地图、沙盒的几处）改用它。
 * 触发按钮显示当前值；当前值不在候选池里时写「作品已缺失」，窗口里也钉一行禁用项保住它。
 */
export function WorkPickerField({ label, hideLabel, mode, entries, catalog, value, onChange, placeholder, title, confirmLabel, closeLabel, allowClear, closure, intro, note, badgeTarget, disabled, notify }: WorkPickerFieldProps) {
  const [open, setOpen] = useState(false);
  const ids = mode === 'single' ? (typeof value === 'string' && value ? [value] : []) : Array.isArray(value) ? value : [];
  const missing = ids.filter(id => !entries.some(entry => entry.definition.id === id));
  const currentName = ids.length === 1 ? entries.find(entry => entry.definition.id === ids[0])?.definition.name : undefined;
  const emptyText = placeholder ?? (mode === 'single' ? t('workshop.value_10.2') : t('workpicker.none_selected'));
  const display = !ids.length ? emptyText
    : mode === 'single' ? (currentName ?? t('workshop.jsxp.7', { p0: ids[0] }))
    : missing.length ? t('workpicker.selected_count', { p0: ids.length })
    : ids.length <= 2 ? entries.filter(entry => ids.includes(entry.definition.id)).map(entry => entry.definition.name).join('、')
    : t('workpicker.selected_count', { p0: ids.length });
  // 池子空了还值钱的只有「当前值缺失但想清掉」这一种情形，其余一律禁用触发按钮。
  const isDisabled = disabled || (entries.length === 0 && !(mode === 'single' && ids.length));
  return <>
    <div className="work-picker-field">
      {!hideLabel && <span className="work-picker-field-label">{label}</span>}
      <button type="button" className={`work-picker-trigger ${missing.length ? 'is-missing' : ids.length ? 'is-filled' : ''}`} aria-haspopup="dialog" aria-label={`${label} ${display}`} title={missing.length ? t('workshop.jsxp.7', { p0: ids.join('、') }) : isDisabled ? t('workpicker.pool_empty_hint') : undefined} disabled={isDisabled} onClick={() => setOpen(true)}>{display}</button>
    </div>
    {open && <WorkPicker mode={mode} title={title ?? label} entries={entries} catalog={catalog} initialSelection={mode === 'single' ? ids[0] ?? null : undefined} initialSelected={mode === 'multi' ? ids : undefined} allowClear={allowClear} confirmLabel={confirmLabel} closeLabel={closeLabel} closure={closure} badgeTarget={badgeTarget} intro={intro} note={note} onConfirm={definitions => { onChange(definitions.map(definition => definition.id)); }} onClose={() => setOpen(false)} notify={notify} />}
  </>;
}
