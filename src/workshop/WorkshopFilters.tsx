import { useState } from 'react';
import type { ReactNode } from 'react';
import { t, tp } from '../shared/text';
import { Search, X } from 'lucide-react';
import type { CardType } from '../shared/types';
import { CARD_LABELS, CONTENT_KIND_LABELS } from '../shared/labels';
import {
  CARD_ONLY_SORTS, EMPTY_WORK_FILTER, NO_TAG, WORK_READ_ONLY_CHOICES, WORK_SORT_LABELS,
  workFilterConditionCount, workFilterIsEmpty, workRangeHint, workRangeInvalid,
  type WorkFilter, type WorkFilterOptions, type WorkRange, type WorkReadOnly, type WorkSort, type WorkSortField,
} from '../shared/workshopQuery';
// FB-104（真人 2026-11-25 01:09）：面板下面「已选」那几颗标签胶囊与作品库、明细同一个色相。
import { tagChipStyle } from '../shared/tagPalette';

// FB-044：作品库的「排序 · 筛选」面板。
// 界面落点（照 confirm 写的那份）：`.workshop-filter` 那一行、搜索框旁边的「排序 · 筛选」按钮点开，
// 与「导出方式」「内容包密码」同一层同一款式（role=dialog，aria-label「排序与筛选」）。
// 口径本身（取值、上下限含端点、同组 OR、组间 AND、星星取 card.cost）都在 `src/shared/workshopQuery.ts`，
// 这个文件只负责把它们摊成可点的控件。
// 2026-11-10 返工：等级与星星从「一串复选框」改成「下限 / 上限」两个数字输入（含端点，留空＝不限）；
// 新增「作者」一组，操作与标签一致（可输入文字筛候选）。
// FB-106（真人 2026-11-25 01:13：「作者筛选和标签筛选被挤到两列很窄的列中去，且有大量文本说明占地方。
// 将目前的四个模块改为水平分布（每个占用一行，高度可变，不过标签和作者这种会动态增长的需要保持固定高度＋
// 滚动条的样式）且各自都能折叠展开（窗口需要支持滚动），且删除窗口内的文本说明」）：
// ① 模块从「三列网格」改成**一行一个**（`.work-filter-rows`），每块都能折叠展开（`<details>`＋`<summary>`，
//    默认展开，所以老用例点得到）；② 会动态增长的作者与标签两块**固定高度＋滚动条**（`.work-filter-choices`），
//    标签一多不再把整块撑高；③ 删掉面板里的通用说明（开头那句「排序与筛选跟当前标签页…」与「同组是或、
//    组间是且…」），只留下**状态**：已生效几条、这条填反了没生效、这个标签页没有可筛的属性。
//    悬停提示（title）不算窗口内文字，留着。
// FB-108（真人 2026-11-25 01:19：「在工坊的筛选条件中新增“只读/非只读”」）：多出「只读」这一行，
// 三选一（不限 / 只读 / 非只读），判据是作品上的 `locked` 标记（FB-040 只读导入、FB-047 加入工坊都写它）。

interface Props {
  /** 当前的作品类型标签页：卡片类型 / 等级 / 星星这三组只在「卡片」下给出。 */
  kind: 'all' | 'card' | 'character' | 'map' | 'reserve' | 'global' | 'subgraph' | 'active';
  /** 现采条件：来自当前标签页 + 搜索框筛出来的那一份结果（不跟着已生效的筛选收缩）。 */
  options: WorkFilterOptions;
  sort: WorkSort | null;
  filter: WorkFilter;
  /** 面板里改一项就生效（筛东西要即时看到结果，不做「确认」式面板）。 */
  onSort: (next: WorkSort | null) => void;
  onFilter: (next: WorkFilter) => void;
  close: () => void;
  /** 「清除」只清排序与筛选，搜索框与作品类型标签页不在这里管。 */
  clear: () => void;
}

const SORT_FIELDS: WorkSortField[] = ['name', 'author', 'cardType', 'level', 'stars'];

/** 数字输入：空＝不限，非数字与负数丢掉；写成下限 > 上限时口径那边视为还没填好。 */
function rangeBound(range: WorkRange, bound: 'min' | 'max', raw: string): WorkRange {
  const next = { ...range };
  if (raw === '') { delete next[bound]; return next; }
  const value = Math.trunc(Number(raw));
  if (!Number.isFinite(value) || value < 0) return range;
  next[bound] = value;
  return next;
}

function NumberBound({ label, value, hint, onChange }: { label: string; value?: number; hint: string; onChange: (raw: string) => void }) {
  return <label className="work-filter-bound" title={hint}>{label}
    <input type="number" min={0} step={1} aria-label={label} placeholder={t('workshop.placeholder.3')}
      value={value ?? ''} onChange={event => onChange(event.target.value)} />
  </label>;
}

/** FB-106：一块模块＝一行，行首点一下就折叠 / 展开（默认展开，作品库里的老用法不变）。 */
function FilterRow({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  // `work-filter-authors` / `work-filter-tags` 这两个类名沿用 FB-044 那一份（走查与样式都按它定位）。
  return <details className={`work-filter-group ${className ?? ''}`.trim()} open><summary><h3>{title}</h3></summary><div className="work-filter-body">{children}</div></details>;
}

/**
 * DEV-188：面板本体拆成 `WorkFilterPanel`（面板自己，不带 scrim），工坊页继续走下面
 * `WorkshopFilters` 那层 scrim 包裹；通用作品选择窗口（components/WorkPicker）把它叠在
 * 自己那层 scrim 上用——两处共用同一份控件与口径（shared/workshopQuery），不会出现两套筛选。
 */
export function WorkFilterPanel({ kind, options, sort, filter, onSort, onFilter, close, clear }: Props) {
  const [tagQuery, setTagQuery] = useState('');
  const [authorQuery, setAuthorQuery] = useState('');
  const cardsOnly = kind === 'card';
  const trimmedTags = tagQuery.trim().toLowerCase();
  const trimmedAuthors = authorQuery.trim().toLowerCase();
  const tagChoices = options.tags.filter(tag => tag.toLowerCase().includes(trimmedTags));
  const authorChoices = options.authors.filter(author => author.toLowerCase().includes(trimmedAuthors));
  const conditionCount = workFilterConditionCount(sort, filter);
  const levelsInvalid = workRangeInvalid(filter.levels);
  const starsInvalid = workRangeInvalid(filter.stars);
  // 「全部作品」标签页里启用了卡片属性（类型 / 等级 / 星星）时要提醒一句：非卡片作品会被筛掉。
  const cardAttributeOn = !workFilterIsEmpty({ ...EMPTY_WORK_FILTER, cardTypes: filter.cardTypes, levels: filter.levels, stars: filter.stars });
  const toggle = <T extends string,>(list: T[], value: T, on: boolean): T[] => (on ? [...list, value] : list.filter(item => item !== value));

  return <div className="import-lock-panel work-filter-panel" role="dialog" aria-modal="true" aria-label={t('workshop.arialabel.10')}>
    <div className="section-heading"><h2>{t('workshop.jsx.114')}</h2><button className="icon-button" onClick={close} aria-label={t('workshop.arialabel.11')}><X size={16} /></button></div>
    <div className="work-filter-rows">
      <FilterRow title={t('workshop.jsx.115')}>
        <div className="work-filter-sort-choices">
          <label className="checkbox-label"><input type="radio" name="work-sort-field" checked={sort === null} onChange={() => onSort(null)} />{t('workshop.jsx.116')}</label>
          {SORT_FIELDS.map(field => <label className="checkbox-label" key={field}
            title={CARD_ONLY_SORTS.includes(field) && !cardsOnly ? t('workshop.value_1') : undefined}>
            <input type="radio" name="work-sort-field" disabled={CARD_ONLY_SORTS.includes(field) && !cardsOnly}
              checked={sort?.field === field} onChange={() => onSort({ field, reverse: sort?.reverse ?? false })} />
            {WORK_SORT_LABELS[field]}{CARD_ONLY_SORTS.includes(field) ? t('workshop.value_2') : ''}
          </label>)}
          <label className="checkbox-label work-filter-direction" title={sort ? undefined : t('workshop.value_3')}>
            <input type="checkbox" disabled={!sort} checked={sort?.reverse ?? false}
              onChange={event => sort && onSort({ ...sort, reverse: event.target.checked })} />
            {t('workshop.line_0')}
          </label>
        </div>
      </FilterRow>
      <FilterRow title={t('workshop.filter_card_attributes')}>
        <div className="work-filter-attr-columns">
          {options.cardTypes.length > 0 && <div className="work-filter-block">
            <h4>{t('workshop.text_1')}</h4>
            <div className="work-filter-choices work-filter-card-types">{options.cardTypes.map((type: CardType) => <label className="checkbox-label" key={type}>
              <input type="checkbox" checked={filter.cardTypes.includes(type)}
                onChange={event => onFilter({ ...filter, cardTypes: toggle<CardType>(filter.cardTypes, type, event.target.checked) })} />
              {CARD_LABELS[type]}
            </label>)}</div>
          </div>}
          {(options.levels.length > 0 || cardsOnly) && <div className="work-filter-block">
            <h4>{t('workshop.jsx.118')}</h4>
            <div className="work-filter-bounds">
              <NumberBound label={t('workshop.label.5')} value={filter.levels.min} hint={workRangeHint(options.levels, t('workshop.s238'))}
                onChange={raw => onFilter({ ...filter, levels: rangeBound(filter.levels, 'min', raw) })} />
              <NumberBound label={t('workshop.label.6')} value={filter.levels.max} hint={workRangeHint(options.levels, t('workshop.s238'))}
                onChange={raw => onFilter({ ...filter, levels: rangeBound(filter.levels, 'max', raw) })} />
            </div>
            {levelsInvalid && <p className="work-filter-range-warn">{t('workshop.jsx.119')}</p>}
          </div>}
          {(options.stars.length > 0 || cardsOnly) && <div className="work-filter-block">
            <h4>{t('workshop.jsx.120')}</h4>
            <div className="work-filter-bounds">
              <NumberBound label={t('workshop.label.7')} value={filter.stars.min} hint={workRangeHint(options.stars, t('workshop.s239'))}
                onChange={raw => onFilter({ ...filter, stars: rangeBound(filter.stars, 'min', raw) })} />
              <NumberBound label={t('workshop.label.8')} value={filter.stars.max} hint={workRangeHint(options.stars, t('workshop.s239'))}
                onChange={raw => onFilter({ ...filter, stars: rangeBound(filter.stars, 'max', raw) })} />
            </div>
            {starsInvalid && <p className="work-filter-range-warn">{t('workshop.jsx.119')}</p>}
          </div>}
          {!options.cardTypes.length && !options.levels.length && !options.stars.length && <div className="work-filter-block">
            <p className="subtle">{cardsOnly ? t('workshop.value_6') : t('workshop.value_7')}</p>
          </div>}
        </div>
      </FilterRow>
      {/* FB-108：只读 / 非只读一行三选一（判据是作品上的 `locked`：只读导入与「加入我的工坊」都会写它）。 */}
      <FilterRow title={t('workshop.s134')}>
        <div className="work-filter-sort-choices">
          {WORK_READ_ONLY_CHOICES.map(choice => <label className="checkbox-label" key={choice}>
            <input type="radio" name="work-read-only" checked={(filter.readOnly ?? 'any') === choice}
              onChange={() => onFilter({ ...filter, readOnly: choice })} />
            {choice === 'any' ? t('workshop.filter_read_any') : choice === 'readOnly' ? t('workshop.s134') : t('workshop.filter_read_editable')}
          </label>)}
        </div>
      </FilterRow>
      <FilterRow title={t('workshop.jsx.122')} className="work-filter-authors">
        <label className="search-box work-filter-text-search"><Search size={16} /><input type="search" placeholder={t('workshop.placeholder.4')} aria-label={t('workshop.arialabel.12')} value={authorQuery} onChange={event => setAuthorQuery(event.target.value)} /></label>
        <div className="work-filter-choices">
          {authorChoices.map(author => <label className="checkbox-label" key={author}><input type="checkbox" checked={filter.authors.includes(author)}
            onChange={event => onFilter({ ...filter, authors: toggle(filter.authors, author, event.target.checked) })} />{author}</label>)}
          {!authorChoices.length && <small className="subtle">{t('workshop.jsx.123')}</small>}
        </div>
        {!options.authors.length && <small className="subtle">{t('workshop.jsx.124')}</small>}
        {!!filter.authors.length && <div className="tag-chips work-filter-active-values">{filter.authors.map(author => <em key={author}>{author}</em>)}</div>}
      </FilterRow>
      <FilterRow title={t('workshop.s224')} className="work-filter-tags">
        <label className="search-box work-filter-text-search"><Search size={16} /><input type="search" placeholder={t('workshop.placeholder.5')} aria-label={t('workshop.arialabel.13')} value={tagQuery} onChange={event => setTagQuery(event.target.value)} /></label>
        <div className="work-filter-choices">
          <label className="checkbox-label" title={options.tags.length ? t('workshop.value_8') : t('workshop.value_9')}>
            <input type="checkbox" checked={filter.tags.includes(NO_TAG)}
              onChange={event => onFilter({ ...filter, tags: toggle(filter.tags, NO_TAG, event.target.checked) })} />
            {t('workshop.value_10')}
          </label>
          {tagChoices.map(tag => <label className="checkbox-label" key={tag}><input type="checkbox" checked={filter.tags.includes(tag)}
            onChange={event => onFilter({ ...filter, tags: toggle(filter.tags, tag, event.target.checked) })} />#{tag}</label>)}
          {!tagChoices.length && <small className="subtle">{t('workshop.jsx.125')}</small>}
        </div>
        {!options.tags.length && <small className="subtle">{t('workshop.jsx.126')}</small>}
        {!!filter.tags.length && <div className="tag-chips work-filter-active-values">{filter.tags.map(tag => <em key={tag} style={tag === NO_TAG ? undefined : tagChipStyle(tag)}>#{tag === NO_TAG ? t('workshop.value_10') : tag}</em>)}</div>}
      </FilterRow>
    </div>
    {/* FB-106：这里只报状态（生效几条、「全部作品」页启用了卡片属性会筛走别的作品），通用说明删掉。 */}
    <p className="subtle" role="status">{t('workshop.filter_active_count', { p0: tp(conditionCount) })}
      {kind === 'all' && cardAttributeOn && t('workshop.value_11')}
    </p>
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={!conditionCount} onClick={clear}>{t('workshop.jsx.127')}</button>
      <button type="button" className="button primary" onClick={close}>{t('workshop.jsx.128')}</button>
    </div>
  </div>;
}

/** 工坊作品库那一处的用法：面板外面包一层 scrim（与「导出方式」「内容包密码」同一层同一款式）。 */
export function WorkshopFilters(props: Props) {
  return <div className="import-lock-scrim"><WorkFilterPanel {...props} /></div>;
}
