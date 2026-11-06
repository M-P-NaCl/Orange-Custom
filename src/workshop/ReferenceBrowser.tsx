import { useState } from 'react';
import type { CardDefinition, Catalog, Definition } from '../shared/types';
import { reserveLinkMarkup } from '../shared/reserveLinks';
import { contentLinkMarkup } from '../shared/contentLinks';

export function ReferenceBrowser({ catalog, draft, notify }: { catalog: Catalog; draft: Definition; notify: (message: string) => void }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const cards = Object.values(catalog.cards).filter(card => card.id !== draft.id);
  if (draft.kind === 'card') cards.push(draft);
  const reserves = Object.values(catalog.reserves ?? {}).filter(reserve => reserve.id !== draft.id);
  if (draft.kind === 'reserve') reserves.push(draft);
  const inlineEntries = (card: CardDefinition) => (card.inlineReserves ?? []).map(item => ({ item, kind: '卡内储备效果', owner: card.name }));
  const entries = [
    ...cards.map(item => ({ item, kind: '卡片', owner: '' })),
    ...reserves.map(item => ({ item, kind: '储备效果', owner: '' })),
    ...cards.flatMap(inlineEntries),
  ];
  const query = search.trim().toLowerCase();
  const matches = entries.filter(({ item, kind, owner }) => `${item.name} ${item.id} ${kind} ${owner}`.toLowerCase().includes(query));

  async function copy(value: string, message: string, fallback: HTMLInputElement | null) {
    try {
      await navigator.clipboard.writeText(value);
      notify(message);
    } catch {
      if (fallback) { fallback.focus(); fallback.select(); }
      notify(value);
    }
  }

  return <details className="reserve-references" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>查找作品 ID</summary>
    {open && <>
    <label>搜索作品 ID<input type="search" placeholder="名称、ID 或类型" value={search} onChange={event => setSearch(event.target.value)} /></label>
    {matches.length ? <ul className="reference-results" aria-label="可引用作品">
      {matches.map(({ item, kind, owner }) => <li key={item.id} className="reference-row">
        <div><strong>{item.name}</strong><small>{kind}{owner && ` · ${owner}`}</small></div>
        <input aria-label={`${item.name}的 ID`} readOnly value={item.id} onFocus={event => event.target.select()} />
        <button type="button" className="button secondary" onClick={event => {
          void copy(item.id, '已复制作品 ID', event.currentTarget.parentElement?.querySelector('input') ?? null);
        }}>复制 ID</button>
        {(item.kind === 'reserve' || item.kind === 'card') && <button type="button" className="text-button" onClick={() => void copy(item.kind === 'card' ? contentLinkMarkup('card', item.name, item.id) : reserveLinkMarkup(item.name, item.id), '已复制卡文链接', null)}>复制卡文链接</button>}
      </li>)}
    </ul> : <p>没有匹配的卡片或储备效果。</p>}
    <small>其他卡片的卡内储备效果可查询、消耗或结束，只有所属卡片可以授予。</small>
    </>}
  </details>;
}
