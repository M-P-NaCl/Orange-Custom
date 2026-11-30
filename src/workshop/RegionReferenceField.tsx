import { useEffect, useState } from 'react';
import type { Value } from '../shared/types';
import { isReference } from '../shared/graph/types';
import { tx } from '../shared/text';
import { HelpTip } from '../components/HelpTip';

export function RegionReferenceField({ label, value, change }: { label: string; value: Value; change: (value: Value) => void }) {
  const [kind, setKind] = useState(isReference(value) && value.$ref === 'panel' ? 'panel' : 'unit');
  useEffect(() => { if (isReference(value)) setKind(value.$ref === 'panel' ? 'panel' : 'unit'); }, [value]);
  return <div className="region-reference-field">
    <select aria-label={tx('region.reference_kind', { label })} value={kind} onChange={event => {
      const next = event.target.value; setKind(next); change(next === 'panel' ? { $ref: 'panel', id: '' } : null);
    }}>
      <option value="unit">{tx('region.reference_unit')}</option>
      <option value="panel">{tx('region.reference_panel')}</option>
    </select>
    {kind === 'panel' ? <input aria-label={label} placeholder={tx('region.anchor')} value={isReference(value) ? value.id : ''} onChange={event => change({ $ref: 'panel', id: event.target.value })} />
      : <HelpTip text={tx('region.reference_unit_hint')} />}
  </div>;
}
