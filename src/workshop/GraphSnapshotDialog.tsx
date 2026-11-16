import { useEffect, useRef, useState } from 'react';
import { tx } from '../shared/text';
import type { EffectGraph } from '../shared/graph/types';

export interface GraphChoice { id: string; name: string; kind: EffectGraph['kind'] }
export interface GraphChoiceAction {
  label: string; run: (ids: string[]) => void | Promise<void>;
  requireAll?: boolean; danger?: boolean;
}
export function GraphSnapshotDialog({ title, items, initialIds, notes, actions, close }: {
  title: string;
  items: GraphChoice[];
  initialIds?: string[];
  notes?: string[];
  actions: GraphChoiceAction[];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(() => new Set(initialIds ?? items.map(item => item.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  async function run(action: GraphChoiceAction) {
    setBusy(true);
    setError('');
    try { await action.run(items.filter(item => selected.has(item.id)).map(item => item.id)); close(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : String(problem)); }
    finally { setBusy(false); }
  }

  const kindLabel = { event: tx('subgraph.event_kind'), passive: tx('subgraph.passive_kind'), function: tx('subgraph.function'), procedure: tx('subgraph.procedure') };
  return <dialog ref={dialog} className="content-details graph-file-picker" aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <header className="graph-file-picker-heading"><h2>{title}</h2></header>
    <div className="graph-file-picker-body">
      {!!notes?.length && <div className="graph-file-picker-notes">{notes.map(note => <p key={note}>{note}</p>)}</div>}
      {!!items.length && <fieldset aria-label={tx('subgraph.pick_graphs')} disabled={busy}>
        <div className="graph-file-picker-selection">
          <span>{tx('subgraph.selection_count', { count: selected.size, total: items.length })}</span>
          <div className="inline-actions">
            <button type="button" className="text-button" onClick={() => setSelected(new Set(items.map(item => item.id)))}>{tx('subgraph.select_all')}</button>
            <button type="button" className="text-button" onClick={() => setSelected(new Set())}>{tx('subgraph.select_none')}</button>
          </div>
        </div>
        <ul>{items.map(item => <li key={item.id}><label className="graph-file-picker-row">
          <input type="checkbox" checked={selected.has(item.id)} onChange={event => {
            const next = new Set(selected);
            if (event.target.checked) next.add(item.id); else next.delete(item.id);
            setSelected(next);
          }} />
          <span>{item.name}</span>
          <small>{kindLabel[item.kind]}</small>
        </label></li>)}</ul>
      </fieldset>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="graph-file-picker-footer">
      <button className="button secondary" disabled={busy} onClick={close}>{tx('workshop.jsx.103')}</button>
      <div className="graph-file-picker-actions">
        {actions.map((action, index) => <button key={action.label} className={`button ${action.danger ? 'danger' : index === 0 ? 'primary' : 'secondary'}`}
          disabled={busy || (action.requireAll ? selected.size !== items.length : !selected.size)}
          onClick={() => void run(action)}>{action.label}</button>)}
      </div>
    </footer>
  </dialog>;
}
