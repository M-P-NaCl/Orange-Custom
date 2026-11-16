import { useState } from 'react';
import { t, tp } from '../shared/text';
import { Search, X } from 'lucide-react';
import type { CardType } from '../shared/types';
import { CARD_LABELS, CONTENT_KIND_LABELS } from '../shared/labels';
import {
  CARD_ONLY_SORTS, EMPTY_WORK_FILTER, NO_TAG, WORK_SORT_LABELS, workFilterConditionCount, workFilterIsEmpty,
  workRangeHint, workRangeInvalid,
  type WorkFilter, type WorkFilterOptions, type WorkRange, type WorkSort, type WorkSortField,
} from '../shared/workshopQuery';

// FB-044：作品库的「排序 · 筛选」面板。
// 界面落点（照 confirm 写的那份）：`.workshop-filter` 那一行、搜索框旁边的「排序 · 筛选」按钮点开，
// 与「导出方式」「内容包密码」同一层同一款式（role=dialog，aria-label「排序与筛选」）。
// 口径本身（取值、上下限含端点、同组 OR、组间 AND、星星取 card.cost）都在 `src/shared/workshopQuery.ts`，
// 这个文件只负责把它们摊成可点的控件。
// 2026-11-10 返工：等级与星星从「一串复选框」改成「下限 / 上限」两个数字输入（含端点，留空＝不限）；
// 新增「作者」一组，操作与标签一致（可输入文字筛候选）。

interface Props {
  /** 当前的作品类型标签页：卡片类型 / 等级 / 星星这三组只在「卡片」下给出。 */
  kind: 'all' | 'card' | 'character' | 'map' | 'reserve' | 'subgraph';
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

export function WorkshopFilters({ kind, options, sort, filter, onSort, onFilter, close, clear }: Props) {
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

  return <div className="import-lock-scrim"><div className="import-lock-panel work-filter-panel" role="dialog" aria-modal="true" aria-label={t('workshop.arialabel.10')}>
    <div className="section-heading"><h2>{t('workshop.jsx.114')}</h2><button className="icon-button" onClick={close} aria-label={t('workshop.arialabel.11')}><X size={16} /></button></div>
    <p>{t('workshop.jsxp.28', { p0: tp(kind === 'all' ? t('workshop.value_0') : CONTENT_KIND_LABELS[kind]) })}</p>
    <div className="work-filter-columns">
      <section className="work-filter-group">
        <h3>{t('workshop.jsx.115')}</h3>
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
        {!cardsOnly && <small className="subtle">{t('workshop.jsx.117')}</small>}
      </section>
      <section className="work-filter-group">
        {options.cardTypes.length > 0 && <div className="work-filter-block">
          <h3>{t('workshop.text_1')}</h3>
          <div className="work-filter-choices">{options.cardTypes.map((type: CardType) => <label className="checkbox-label" key={type}>
            <input type="checkbox" checked={filter.cardTypes.includes(type)}
              onChange={event => onFilter({ ...filter, cardTypes: toggle<CardType>(filter.cardTypes, type, event.target.checked) })} />
            {CARD_LABELS[type]}
          </label>)}</div>
        </div>}
        {(options.levels.length > 0 || cardsOnly) && <div className="work-filter-block">
          <h3>{t('workshop.jsx.118')}</h3>
          <div className="work-filter-bounds">
            <NumberBound label={t('workshop.label.5')} value={filter.levels.min} hint={workRangeHint(options.levels, t('workshop.s238'))}
              onChange={raw => onFilter({ ...filter, levels: rangeBound(filter.levels, 'min', raw) })} />
            <span className="work-filter-range-dash">–</span>
            <NumberBound label={t('workshop.label.6')} value={filter.levels.max} hint={workRangeHint(options.levels, t('workshop.s238'))}
              onChange={raw => onFilter({ ...filter, levels: rangeBound(filter.levels, 'max', raw) })} />
          </div>
          <small className="subtle">{workRangeHint(options.levels, t('workshop.value_4'))}
            {levelsInvalid && <span className="work-filter-range-warn">{t('workshop.jsx.119')}</span>}
          </small>
        </div>}
        {(options.stars.length > 0 || cardsOnly) && <div className="work-filter-block">
          <h3>{t('workshop.jsx.120')}</h3>
          <div className="work-filter-bounds">
            <NumberBound label={t('workshop.label.7')} value={filter.stars.min} hint={workRangeHint(options.stars, t('workshop.s239'))}
              onChange={raw => onFilter({ ...filter, stars: rangeBound(filter.stars, 'min', raw) })} />
            <span className="work-filter-range-dash">–</span>
            <NumberBound label={t('workshop.label.8')} value={filter.stars.max} hint={workRangeHint(options.stars, t('workshop.s239'))}
              onChange={raw => onFilter({ ...filter, stars: rangeBound(filter.stars, 'max', raw) })} />
          </div>
          <small className="subtle">卡片上那枚星星就是使用费用，所以按星星排序、按星星筛都取这个数。{workRangeHint(options.stars, t('workshop.value_5'))}
            {starsInvalid && <span className="work-filter-range-warn">{t('workshop.jsx.119')}</span>}
          </small>
        </div>}
        {!options.cardTypes.length && !options.levels.length && !options.stars.length && <><h3>{t('workshop.jsx.121')}</h3>
          <p className="subtle">{cardsOnly ? t('workshop.value_6') : t('workshop.value_7')}</p></>}
      </section>
      <div className="work-filter-text-columns">
        <section className="work-filter-group work-filter-authors">
          <h3>{t('workshop.jsx.122')}</h3>
          <label className="search-box work-filter-text-search"><Search size={16} /><input type="search" placeholder={t('workshop.placeholder.4')} aria-label={t('workshop.arialabel.12')} value={authorQuery} onChange={event => setAuthorQuery(event.target.value)} /></label>
          <div className="work-filter-choices">
            {authorChoices.map(author => <label className="checkbox-label" key={author}><input type="checkbox" checked={filter.authors.includes(author)}
              onChange={event => onFilter({ ...filter, authors: toggle(filter.authors, author, event.target.checked) })} />{author}</label>)}
            {!authorChoices.length && <small className="subtle">{t('workshop.jsx.123')}</small>}
          </div>
          {!options.authors.length && <small className="subtle">{t('workshop.jsx.124')}</small>}
          {!!filter.authors.length && <div className="tag-chips work-filter-active-values">{filter.authors.map(author => <em key={author}>{author}</em>)}</div>}
        </section>
        <section className="work-filter-group work-filter-tags">
          <h3>{t('workshop.s224')}</h3>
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
          {!!filter.tags.length && <div className="tag-chips work-filter-active-values">{filter.tags.map(tag => <em key={tag}>#{tag === NO_TAG ? t('workshop.value_10') : tag}</em>)}</div>}
        </section>
      </div>
    </div>
    <p className="subtle" role="status">同组条件之间是「或」，不同组之间是「且」；等级与星星的上下限都含端点，留空一端＝不限。已生效 {conditionCount} 项。
      {kind === 'all' && cardAttributeOn && t('workshop.value_11')}
    </p>
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={!conditionCount} onClick={clear}>{t('workshop.jsx.127')}</button>
      <button type="button" className="button primary" onClick={close}>{t('workshop.jsx.128')}</button>
    </div>
  </div></div>;
}
