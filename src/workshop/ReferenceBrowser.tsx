import { useState } from 'react';
import type { CardDefinition, Catalog, CharacterDefinition, Definition, MapDefinition, ReserveDefinition } from '../shared/types';
import { CONTENT_KIND_LABELS, contentWorkLabel } from '../shared/labels';
import { contentLinkMarkup } from '../shared/contentLinks';
import { t } from '../shared/text';

/** Every kind of work can be cited by id and linked from the 作者说明 of any other work. */
export function ReferenceBrowser({ catalog, draft, notify }: { catalog: Catalog; draft: Definition; notify: (message: string) => void }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  // The work being edited is listed once, using its live draft rather than the stored copy.
  const others = <T extends Definition>(list: T[]) => list.filter(item => item.id !== draft.id);
  const cards: CardDefinition[] = [...others(Object.values(catalog.cards)), ...(draft.kind === 'card' ? [draft] : [])];
  const reserves: ReserveDefinition[] = [...others(Object.values(catalog.reserves ?? {})), ...(draft.kind === 'reserve' ? [draft] : [])];
  const characters: CharacterDefinition[] = [...others(Object.values(catalog.characters)), ...(draft.kind === 'character' ? [draft] : [])];
  const maps: MapDefinition[] = [...others(Object.values(catalog.maps)), ...(draft.kind === 'map' ? [draft] : [])];
  const inlineEntries = (card: CardDefinition) => (card.inlineReserves ?? []).map(item => ({ item, kind: t('workshop.s234'), owner: card.name }));
  const entries = [
    ...cards.map(item => ({ item, kind: CONTENT_KIND_LABELS.card, owner: '' })),
    ...characters.map(item => ({ item, kind: contentWorkLabel(item), owner: '' })),
    ...maps.map(item => ({ item, kind: CONTENT_KIND_LABELS.map, owner: '' })),
    ...reserves.map(item => ({ item, kind: CONTENT_KIND_LABELS.reserve, owner: '' })),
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
    <label>搜索作品 ID<input type="search" placeholder={t('workshop.s235')} value={search} onChange={event => setSearch(event.target.value)} /></label>
    {matches.length ? <ul className="reference-results" aria-label={t('workshop.s236')}>
      {matches.map(({ item, kind, owner }) => <li key={`${kind}:${owner}:${item.id}`} className="reference-row">
        <div><strong>{item.name}</strong><small>{kind}{owner && ` · ${owner}`}</small></div>
        <input aria-label={t('workshopx.9283', { p0: item.name })} readOnly value={item.id} onFocus={event => event.target.select()} />
        <button type="button" className="button secondary" onClick={event => {
          void copy(item.id, t('workshop.s237'), event.currentTarget.parentElement?.querySelector('input') ?? null);
        }}>复制 ID</button>
        <button type="button" className="text-button" onClick={() => void copy(contentLinkMarkup(item.kind, item.name, item.id), t('workshop.value_13'), null)}>复制卡文链接</button>
      </li>)}
    </ul> : <p>没有匹配的作品。</p>}
    <small>其他卡片的卡内储备效果可查询、消耗或结束，只有所属卡片可以授予。</small>
    </>}
  </details>;
}
