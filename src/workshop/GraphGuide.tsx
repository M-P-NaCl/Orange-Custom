import { useEffect, useRef, useState } from 'react';
import { nodeDefinitions, objectProperties } from '../shared/graph/registry';
import { objectLabels, typeLabel, type ObjectKind } from '../shared/graph/types';
import { t, tp } from '../shared/text';
import { catalogIdentityText, createNodeCatalog, matchesNodeSearch, nodeInsertionProblem, type GraphGuideContext } from './nodeCatalog';
import type { Catalog, Definition } from '../shared/types';
import type { SubgraphTemplate } from '../shared/graph/subgraphTemplates';

export function GraphGuide({ close, definition, context, templates = [], catalog }: { close: () => void; definition: Definition; context?: GraphGuideContext; templates?: SubgraphTemplate[]; catalog?: Catalog }) {
  const dialog = useRef<HTMLDialogElement>(null), [search, setSearch] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const document = context?.definitionId === definition.id ? context.document : definition.effectGraph ?? { version: 2 as const, graphs: [], variables: [], records: [] };
  const graph = context?.definitionId === definition.id ? document.graphs.find(item => item.id === context.graphId) : undefined;
  const items = createNodeCatalog(document, graph, templates, true);
  return <dialog className="content-details" ref={dialog} onClose={close} aria-label={t('workshop.s240')}><header><h2>{t('workshop.jsx.83')}</h2><button onClick={close}>{t('workshop.jsx.84')}</button></header>
    <h3>{t('workshop.jsx.85')}</h3><p>{t('workshop.jsx.86')}</p>
    <h3>{t('workshop.jsx.87')}</h3><p>{t('workshop.jsx.88')}</p>
    <h3>{t('workshop.jsx.89')}</h3><p>{t('workshop.jsx.90')}</p>
    <h3>{t('workshop.jsx.91')}</h3><p>{t('workshop.jsx.92')}</p>
    <h3>{t('workshop.jsx.93')}</h3><p>{t('workshop.jsx.94')}</p>
    <h3>{t('workshop.jsx.95')}</h3><p>{t('workshop.jsx.96')}</p>
    <h3>{t('workshop.jsx.97')}</h3><p>{t('workshop.jsx.98')}</p>
    <h3>{t('workshop.flow_guide_title')}</h3><p>{t('workshop.flow_guide_body')}</p>
    <input aria-label={t('workshop.s241')} placeholder={t('workshop.s242')} value={search} onChange={e => setSearch(e.target.value)} />
    <h3>{t('workshop.jsx.99')}</h3><p>{t('catalog.guide_all')}</p>{graph && <p>{t('catalog.guide_context', { name: graph.name })}</p>}{items.filter(item => matchesNodeSearch(item, search, `${nodeDefinitions.find(n => n.type === item.type)?.description ?? ''} ${catalogIdentityText(item)}`)).map(item => {
      const spec = nodeDefinitions.find(n => n.type === item.type);
      const problem = nodeInsertionProblem(item, { definition, document, graph, templates, catalog });
      return <p className="node-guide-item" data-key={item.key} key={item.key}><strong>{item.label}</strong> · {item.category}<br /><small>{catalogIdentityText(item)}</small>{problem && <><br /><span>{problem}</span></>}<br />{spec?.description}{spec?.help && <><br />{t('workshop.jsxp.8', { p0: tp(spec.help.example) })}<br />{spec.help.notes.join('；')}</>}</p>;
    })}
    <h3>{t('workshop.jsx.100')}</h3>{Object.entries(objectProperties).map(([kind, fields]) => <section key={kind}><h4>{objectLabels[kind as ObjectKind]}</h4><ul>{fields.filter(p => `${objectLabels[kind as ObjectKind]} ${p.label}`.includes(search)).map(p => <li key={p.id}>{p.label}：{typeLabel(p.type)}</li>)}</ul></section>)}
  </dialog>;
}
