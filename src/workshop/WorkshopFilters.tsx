import { useState } from 'react';
import { Search, X } from 'lucide-react';
import type { CardType } from '../shared/types';
import { CARD_LABELS, CONTENT_KIND_LABELS } from '../shared/labels';
import {
  CARD_ONLY_SORTS, NO_TAG, WORK_SORT_LABELS, workFilterConditionCount,
  type WorkFilter, type WorkFilterOptions, type WorkSort, type WorkSortField,
} from '../shared/workshopQuery';

// FB-044：作品库的「排序 · 筛选」面板。
// 界面落点（照 confirm 写的那份）：`.workshop-filter` 那一行、搜索框旁边的「排序 · 筛选」按钮点开，
// 与「导出方式」「内容包密码」同一层同一款式（role=dialog，aria-label「排序与筛选」）。
// 口径本身（取值、同组 OR、组间 AND、星星取 card.cost）都在 `src/shared/workshopQuery.ts`，
// 这个文件只负责把它们摊成可点的控件。

interface Props {
  /** 当前的作品类型标签页：卡片类型 / 等级 / 星星这三组只在「卡片」下给出。 */
  kind: 'all' | 'card' | 'character' | 'map' | 'reserve';
  /** 现采条件：来自当前标签页 + 搜索框筛出来的那一份结果。 */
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

export function WorkshopFilters({ kind, options, sort, filter, onSort, onFilter, close, clear }: Props) {
  const [tagQuery, setTagQuery] = useState('');
  const cardsOnly = kind === 'card';
  const trimmed = tagQuery.trim().toLowerCase();
  const tagChoices = options.tags.filter(tag => tag.toLowerCase().includes(trimmed));
  const conditionCount = workFilterConditionCount(sort, filter);

  const groups: { title: string; hint?: string; choices: { value: string; label: string }[]; selected: string[]; own: (next: string[]) => void }[] = [];
  if (options.cardTypes.length) groups.push({
    title: '卡片类型',
    choices: options.cardTypes.map((type: CardType) => ({ value: type, label: CARD_LABELS[type] })),
    selected: filter.cardTypes,
    own: values => onFilter({ ...filter, cardTypes: values as CardType[] }),
  });
  if (options.levels.length) groups.push({
    title: '最低使用等级',
    choices: options.levels.map(level => ({ value: String(level), label: `等级 ${level}` })),
    selected: filter.levels.map(String),
    own: values => onFilter({ ...filter, levels: values.map(Number) }),
  });
  if (options.stars.length) groups.push({
    title: '星星（卡片使用费用）',
    hint: '卡片上那枚星星就是使用费用，所以按星星排序、按星星筛都取这个数。',
    choices: options.stars.map(stars => ({ value: String(stars), label: `${stars} 星` })),
    selected: filter.stars.map(String),
    own: values => onFilter({ ...filter, stars: values.map(Number) }),
  });

  return <div className="import-lock-scrim"><div className="import-lock-panel work-filter-panel" role="dialog" aria-modal="true" aria-label="排序与筛选">
    <div className="section-heading"><h2>排序与筛选</h2><button className="icon-button" onClick={close} aria-label="关闭排序与筛选"><X size={16} /></button></div>
    <p>排序与筛选跟当前标签页「{kind === 'all' ? '全部作品' : CONTENT_KIND_LABELS[kind]}」以及搜索框同时生效，只改这里的显示顺序，不动作品本身。</p>
    <div className="work-filter-columns">
      <section className="work-filter-group">
        <h3>排序</h3>
        <label className="checkbox-label"><input type="radio" name="work-sort-field" checked={sort === null} onChange={() => onSort(null)} />不排序（保持现在的顺序）</label>
        {SORT_FIELDS.map(field => <label className="checkbox-label" key={field}
          title={CARD_ONLY_SORTS.includes(field) && !cardsOnly ? '这项只有「卡片」标签页能排：别的作品没有卡片类型、等级与星星。' : undefined}>
          <input type="radio" name="work-sort-field" disabled={CARD_ONLY_SORTS.includes(field) && !cardsOnly}
            checked={sort?.field === field} onChange={() => onSort({ field, reverse: sort?.reverse ?? false })} />
          {WORK_SORT_LABELS[field]}{CARD_ONLY_SORTS.includes(field) ? '（卡片）' : ''}
        </label>)}
        <label className="checkbox-label work-filter-direction" title={sort ? undefined : '先选一个排序依据'}>
          <input type="checkbox" disabled={!sort} checked={sort?.reverse ?? false}
            onChange={event => sort && onSort({ ...sort, reverse: event.target.checked })} />
          倒序
        </label>
        {!cardsOnly && <small className="subtle">按卡片类型、等级、星星排序只在「卡片」标签页可选；角色、地图与储备效果没有这些字段。</small>}
      </section>
      <section className="work-filter-group">
        {groups.map(group => <div className="work-filter-block" key={group.title}>
          <h3>{group.title}</h3>
          {group.hint && <small className="subtle">{group.hint}</small>}
          <div className="work-filter-choices">{group.choices.map(choice => <label className="checkbox-label" key={choice.value}>
            <input type="checkbox" checked={group.selected.includes(choice.value)}
              onChange={event => group.own(event.target.checked ? [...group.selected, choice.value] : group.selected.filter(value => value !== choice.value))} />
            {choice.label}
          </label>)}</div>
        </div>)}
        {!groups.length && <><h3>筛选</h3><p className="subtle">{cardsOnly ? '这个范围里还没有可筛的卡片属性。' : '这个标签页没有卡片属性可筛：切到「卡片」标签页就能按卡片类型、等级、星星筛，标签筛选在所有标签页都能用。'}</p></>}
      </section>
      <section className="work-filter-group work-filter-tags">
        <h3>标签</h3>
        <label className="search-box work-filter-tag-search"><Search size={16} /><input type="search" placeholder="筛选标签" aria-label="按标签文字筛标签" value={tagQuery} onChange={event => setTagQuery(event.target.value)} /></label>
        <div className="work-filter-choices">
          <label className="checkbox-label" title={options.tags.length ? '只看没有打任何标签的作品' : '当前范围里的作品都没打标签，这一项等同于不过滤'}>
            <input type="checkbox" checked={filter.tags.includes(NO_TAG)}
              onChange={event => onFilter({ ...filter, tags: event.target.checked ? [...filter.tags, NO_TAG] : filter.tags.filter(tag => tag !== NO_TAG) })} />
            无标签
          </label>
          {tagChoices.map(tag => <label className="checkbox-label" key={tag}><input type="checkbox" checked={filter.tags.includes(tag)}
            onChange={event => onFilter({ ...filter, tags: event.target.checked ? [...filter.tags, tag] : filter.tags.filter(value => value !== tag) })} />#{tag}</label>)}
          {!tagChoices.length && <small className="subtle">没有匹配的标签。</small>}
        </div>
        {!options.tags.length && <small className="subtle">当前范围里的作品都还没打标签；标签在作品编辑页的「标签」一处添加。</small>}
        {!!filter.tags.length && <div className="tag-chips work-filter-active-tags">{filter.tags.map(tag => <em key={tag}>#{tag === NO_TAG ? '无标签' : tag}</em>)}</div>}
      </section>
    </div>
    <p className="subtle" role="status">同组条件之间是「或」，不同组之间是「且」。已生效 {conditionCount} 项。
      {kind === 'all' && !!(filter.cardTypes.length || filter.levels.length || filter.stars.length) && '当前在「全部作品」标签页，启用卡片属性筛选后只剩卡片。'}
    </p>
    <div className="inline-actions">
      <button type="button" className="button secondary" disabled={!conditionCount} onClick={clear}>清除排序与筛选</button>
      <button type="button" className="button primary" onClick={close}>完成</button>
    </div>
  </div></div>;
}
