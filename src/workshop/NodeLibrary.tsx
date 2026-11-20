import { useState } from 'react';
import { t } from '../shared/text';
import type { NodeCatalogItem } from './nodeCatalog';

export type LibraryItem = NodeCatalogItem;
export function NodeLibrary({ items, search, add }: { items: LibraryItem[]; search: string; add: (type: string, config?: Record<string, unknown>) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  function render(list: LibraryItem[], depth = 0, path = ''): React.ReactNode {
    const groups = new Map<string, LibraryItem[]>();
    for (const item of list) { const name = item.category.split('/')[depth] ?? t('workshop.s243'); groups.set(name, [...(groups.get(name) ?? []), item]); }
    return [...groups].map(([name, group]) => {
      const id = `${path}/${name}`, open = !!search.trim() || expanded.has(id), nested = group.some(item => item.category.split('/').length > depth + 1);
      return <div className="node-folder" key={id}><button className="node-folder-toggle" aria-expanded={open} onClick={() => setExpanded(old => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; })}><span>{open ? '▾' : '▸'} {name}</span><small>{group.length}</small></button>{open && <div className="node-folder-content">{nested ? render(group, depth + 1, id) : group.map(item => <button className="node-library-item" key={item.key} aria-label={item.label} disabled={!!item.disabledReason} title={[item.category.replaceAll('/', ' › '), item.disabledReason].filter(Boolean).join(' · ')} onClick={() => add(item.type, item.config)}>{item.label}{item.disabledReason && <small className="node-library-reason">{item.disabledReason}</small>}</button>)}</div>}</div>;
    });
  }
  return <div className="node-library">{items.length ? render(items) : <p>{t('workshop.jsx.107')}</p>}</div>;
}
