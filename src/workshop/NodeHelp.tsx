import { typeLabel, type EffectGraph, type NodeDefinition } from '../shared/graph/types';
import { displayValue } from '../shared/effectValues';
import { portHelp } from './portHelp';
import { t } from '../shared/text';

export function NodeHelp({ spec, config, graph }: { spec: NodeDefinition; config: Record<string, unknown>; graph: EffectGraph }) {
  return <section className="node-help-panel" aria-label={t('workshop.s213')}>
    <strong>{t('workshop.s213')}</strong>
    <p>{spec.description}</p>
    <small>{spec.category.replaceAll('/', ' › ')}</small>
    <p>{spec.mode === 'pure' ? t('workshop.s214') : spec.mode === 'control' ? t('workshop.s215') : spec.mode === 'entry' ? t('workshop.s216') : t('workshop.s217')}{spec.passive ? t('workshop.s218') : t('workshop.s219')}</p>
    {spec.help && <><p><b>{t('workshop.jsx.104')}</b>{spec.help.example}</p><ul>{spec.help.notes.map(note => <li key={note}>{note}</li>)}</ul></>}
    <details>
      <summary>{t('workshop.jsx.105')}</summary>
      {(['inputs', 'outputs'] as const).map(direction => <div key={direction}>
        <b>{direction === 'inputs' ? t('workshop.s220') : t('workshop.s221')}</b>
        {spec[direction].length ? spec[direction].map(port => <p key={port.id}>
          <strong>{port.label}</strong> · {typeLabel(port.type)}
          {port.default !== undefined && t('workshopx.9296', { p0: displayValue(port.default) })}
          {spec.outputRegions?.[port.id] && t('workshop.s222')}
          <br />{portHelp(spec.type, direction, port, config, graph)}
        </p>) : <p>{t('workshop.jsx.106')}</p>}
      </div>)}
    </details>
  </section>;
}
