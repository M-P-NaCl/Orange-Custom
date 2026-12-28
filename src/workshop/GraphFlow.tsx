import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { Connection } from '@xyflow/react';
import { tx } from '../shared/text';
import { nodePresentation } from './nodePresentation';
import { NodeConfig, NodeConfigSelects, InlineValue, ObjectConstant, isContentType } from './GraphFields';
import { NodeLibrary } from './NodeLibrary';
import { createNodeCatalog, matchesNodeSearch, nodeInsertionProblem } from './nodeCatalog';
import { flowCanMove, flowModel, flowSources, type FlowAnchor, type FlowBranch, type FlowRow } from '../shared/graph/flow';
import { typeLabel, type EffectGraph, type EffectGraphDocument, type GraphNode } from '../shared/graph/types';
import { nodeDefinitions } from '../shared/graph/registry';
import { templateEntry, templateDisplayName, type SubgraphTemplate } from '../shared/graph/subgraphTemplates';
import { sharedSubgraphId, usesSubgraphCallback } from '../shared/graph/sharedSubgraphs';
import { predicateKits } from '../shared/graph/convenience';
import { definitionReferenceKind, type ContentLinkKind } from '../shared/contentLinks';
import type { Catalog, Definition, ReserveDefinition, Value } from '../shared/types';
import './graph-flow.css';

/**
 * 流程视图（DEV-195）：几何画布之外的第二套编写界面。同一份 EffectGraphDocument、同一套注册表——
 * 节点端口、配置下拉、插入判据全部现算（nodePresentation／nodeConfigFields／createNodeCatalog），
 * 注册表日后加节点这里不用改一行。执行连线靠「插入／上移／下移」表达，数据连线靠下拉选来源，
 * 全程点按、零拖线；操作侧重与画布的拖线正好相反。
 */
export interface GraphFlowProps {
  definition: Definition;
  graph: EffectGraph;
  document: EffectGraphDocument;
  catalog?: Catalog;
  ownInlineReserves: readonly ReserveDefinition[];
  templates: readonly SubgraphTemplate[];
  readOnly: boolean;
  selection: string[];
  highlight?: string;
  invalidIds: Set<string>;
  onConfig: (id: string, key: string, value: unknown) => void;
  onValue: (id: string, port: string, value: Value) => void;
  onLabel: (id: string, label: string) => void;
  onComment: (id: string, comment: string) => void;
  onConnect: (connection: Connection) => void;
  onDisconnect: (id: string, port: string) => void;
  onInsert: (type: string, config: Record<string, unknown> | undefined, anchor: FlowAnchor) => void;
  onMove: (id: string, direction: 'up' | 'down') => void;
  onRemove: (id: string) => void;
  onSelect: (ids: string[]) => void;
  onNavigate: (graphId: string) => void;
  onCallbackTemplate: (id: string, templateId: string) => void;
  onReference?: (kind: ContentLinkKind, id: string) => void;
  /** DEV-196：来源／供往／接自芯片点一下选中并高亮那一行（画布那侧的 goTo 同义）。 */
  onTrace?: (id: string) => void;
  /** DEV-198：≤680px 竖屏档——内联详情是唯一的详情面（右侧检查器收起）；宽屏反过来，检查器是唯一详情面。 */
  narrow: boolean;
  /** DEV-200：游离区的执行节点挑一个锚点接回流程（落线走 flowInsertAfter）。 */
  onAttach: (nodeId: string, anchor: FlowAnchor) => void;
}

const glyphOf = (mode: string) => mode === 'entry' ? '◆' : mode === 'pure' ? '○' : '▶';
const inlineKinds = ['finite', 'number', 'text', 'boolean', 'any', 'enum'];

function referenceTargetOf(node: GraphNode): { kind: ContentLinkKind; id: string } | undefined {
  const shared = sharedSubgraphId(node);
  if (shared) return { kind: 'subgraph', id: shared };
  for (const value of Object.values(node.values)) {
    if (value && typeof value === 'object' && '$ref' in value && typeof value.id === 'string') {
      const kind = definitionReferenceKind(value.$ref);
      if (kind) return { kind, id: value.id };
    }
  }
  for (const key of ['reserveId', 'cardId'] as const) {
    const id = node.config[key];
    if (typeof id === 'string' && id) return { kind: key === 'cardId' ? 'card' as const : 'reserve' as const, id };
  }
  return undefined;
}

/**
 * DEV-201：行与小节提到模块级。定义在 GraphFlow 内部时每次父组件渲染都产生新的函数引用，
 * React 会把整行当新类型卸载重建：点一下下拉、行被选中触发重渲染，原生弹出层的锚点就被重建、当场关闭
 * （详情里 textarea 每敲一个字丢焦点也是同一回事）。外部值改经 ctx 对象传入——它是 prop，不是类型。
 */
interface FlowViewContext {
  graph: EffectGraph; document: EffectGraphDocument; props: GraphFlowProps;
  selection: string[]; highlight?: string; invalidIds: Set<string>;
  openDetails?: string; setOpenDetails: (id?: string) => void;
  collapsedSections: Set<string>; toggleSection: (key: string) => void;
  /** DEV-202：「数据来源」小节默认收起——开着的键才在这一份集合里。 */
  openSources: Set<string>; toggleSources: (key: string) => void;
  openLibrary: (anchor: FlowAnchor, label: string, event?: MouseEvent) => void;
  openPicker: (nodeId: string, portId: string, label: string, event?: MouseEvent) => void;
  openAttach: (nodeId: string, event: MouseEvent) => void;
  trace: (id: string) => void;
  labelOf: (nodeId: string, portId?: string) => string;
  callbackTemplates: (node: GraphNode) => SubgraphTemplate[];
}

function RowView({ row, loose = false, ctx }: { row: FlowRow; loose?: boolean; ctx: FlowViewContext }) {
  const { graph, document, props, selection, highlight, invalidIds } = ctx;
  const node = row.node;
  const { spec, issue } = nodePresentation(node, graph, document);
  const selected = selection.includes(node.id);
  const readOnly = props.readOnly;
  const details = props.narrow && ctx.openDetails === node.id;
  const templates = ctx.callbackTemplates(node);
  const reference = props.onReference ? referenceTargetOf(node) : undefined;
  // DEV-198：整行可点选中。竖屏档再叠「点开内联详情」；点在按钮／输入件上只选不展开。
  const rowClick = (event: MouseEvent) => {
    // 「数据来源」与分支中的行嵌在父节点行内；只让最近的行处理点击，
    // 避免事件冒泡到父行后，外层节点覆盖掉刚刚选中的内层节点。
    event.stopPropagation();
    props.onSelect([node.id]);
    if (props.narrow && !(event.target as HTMLElement).closest('button, input, select, textarea, label, a')) ctx.setOpenDetails(ctx.openDetails === node.id ? undefined : node.id);
  };
  return <div data-node={node.id} onClick={rowClick} className={`flow-row ${spec.mode} ${selected ? 'selected' : ''} ${node.id === highlight ? 'traced' : ''} ${invalidIds.has(node.id) ? 'invalid' : ''} ${row.duplicate ? 'duplicate' : ''}`}>
    <div className="flow-row-head">
      <button className="flow-row-title" aria-expanded={details} onClick={() => { props.onSelect([node.id]); if (props.narrow) ctx.setOpenDetails(details ? undefined : node.id); }}>
        <span className="flow-glyph" aria-hidden="true">{glyphOf(spec.mode)}</span>
        <strong>{node.label || spec.label}</strong>
        {row.duplicate && <small className="flow-duplicate">{tx('workshop.flow_duplicate')}</small>}
      </button>
      {!readOnly && <div className="flow-row-actions">
        <button aria-label={tx('workshop.flow_insert')} title={tx('workshop.flow_insert')} onClick={event => ctx.openLibrary({ nodeId: node.id, portId: 'next' }, ctx.labelOf(node.id, 'next'), event)}>＋</button>
        <button aria-label={tx('workshop.flow_move_up')} title={tx('workshop.flow_move_up')} disabled={!flowCanMove(graph, node.id, 'up')} onClick={() => props.onMove(node.id, 'up')}>↑</button>
        <button aria-label={tx('workshop.flow_move_down')} title={tx('workshop.flow_move_down')} disabled={!flowCanMove(graph, node.id, 'down')} onClick={() => props.onMove(node.id, 'down')}>↓</button>
        {node.type !== 'entry' && <button aria-label={tx('workshop.flow_remove')} title={tx('workshop.flow_remove')} onClick={() => props.onRemove(node.id)}>✕</button>}
        {/* DEV-200：游离区的执行节点给一颗「接入流程」——挑一个锚点接回链里。 */}
        {loose && !readOnly && spec.inputs.some(port => port.type.kind === 'exec') && <button className="flow-attach" onClick={event => ctx.openAttach(node.id, event)}>{tx('workshop.flow_attach')}</button>}
      </div>}
    </div>
    {issue && <small className="node-config-issue">{issue}</small>}
    <NodeConfigSelects node={node} graph={graph} document={document} change={(key, value) => props.onConfig(node.id, key, value)} readOnly={readOnly} />
    {details && <div className="flow-details">
      <label>{tx('workshopx.9306')}<input value={node.label ?? ''} placeholder={tx('workshop.placeholder.9')} disabled={readOnly} onChange={event => props.onLabel(node.id, event.target.value)} /></label>
      <label>{tx('workshop.s196')}<textarea value={node.comment ?? ''} disabled={readOnly} onChange={event => props.onComment(node.id, event.target.value)} /></label>
      {!readOnly && <NodeConfig node={node} graph={graph} document={document} catalog={props.catalog} ownInlineReserves={props.ownInlineReserves} change={(key, value) => props.onConfig(node.id, key, value)} changeValue={(key, value) => props.onValue(node.id, key, value)} />}
      {!readOnly && templates.length > 0 && <label>{tx('subgraph.template_callback')}<select value="" onChange={event => { if (event.target.value) props.onCallbackTemplate(node.id, event.target.value); }}><option value="">{tx('subgraph.template_choose')}</option>{templates.map(template => <option key={template.id} value={template.id}>{templateDisplayName(template)}</option>)}</select></label>}
      {reference && props.onReference && <button onClick={() => props.onReference!(reference.kind, reference.id)}>{tx('workshop.flow_open_work')}</button>}
      {!readOnly && node.type === 'call' && !!node.config.graphId && <button onClick={() => props.onNavigate(String(node.config.graphId))}>{tx('workshop.flow_open_graph')}</button>}
      {!readOnly && node.type !== 'entry' && <button className="danger" onClick={() => props.onRemove(node.id)}>{tx('workshop.jsx.60')}</button>}
    </div>}
    <div className="flow-ports">
      {spec.inputs.some(port => port.type.kind === 'exec') && row.execInputs.length > 0 && <div className="flow-port-group">
        <span className="flow-port-label">{tx('workshop.flow_exec_from')}</span>
        {row.execInputs.map(input => <button className="flow-chip exec" key={`${input.nodeId}:${input.portId}`} onClick={() => ctx.trace(input.nodeId)}>{ctx.labelOf(input.nodeId, input.portId)}</button>)}
      </div>}
      {spec.inputs.filter(port => port.type.kind !== 'exec').map(port => {
        const edge = graph.edges.find(candidate => candidate.kind === 'data' && candidate.target === node.id && candidate.targetPort === port.id);
        return <div className="flow-port" key={port.id}>
          <span className="flow-port-label">{port.label}<small className="port-type">{typeLabel(port.type)}</small></span>
          {edge
            ? <span className="flow-connected">
              <button className="flow-chip data" title={typeLabel(port.type)} onClick={() => ctx.trace(edge.source)}>← {ctx.labelOf(edge.source, edge.sourcePort)}</button>
              {!readOnly && <button onClick={event => ctx.openPicker(node.id, port.id, port.label, event)}>{tx('workshop.flow_reconnect')}</button>}
              {!readOnly && <button onClick={() => props.onDisconnect(node.id, port.id)}>{tx('workshop.flow_disconnect')}</button>}
            </span>
            : !readOnly ? <span className="flow-connected">
              <button onClick={event => ctx.openPicker(node.id, port.id, port.label, event)}>{tx('workshop.flow_connect')}</button>
              {props.catalog && isContentType(port.type)
                ? <ObjectConstant type={port.type} catalog={props.catalog} ownInlineReserves={props.ownInlineReserves} label={port.label} value={Object.hasOwn(node.values, port.id) ? node.values[port.id] : port.default ?? null} change={value => props.onValue(node.id, port.id, value)} />
                : inlineKinds.includes(port.type.kind)
                  ? <InlineValue document={document} value={node.values[port.id] ?? port.default ?? (port.type.kind === 'text' ? '' : port.type.kind === 'boolean' ? false : 0)} type={port.type} change={value => props.onValue(node.id, port.id, value)} />
                  : null}
            </span>
            : null}
        </div>;
      })}
      {spec.outputs.filter(port => port.type.kind !== 'exec').map(port => {
        const consumers = graph.edges.filter(candidate => candidate.kind === 'data' && candidate.source === node.id && candidate.sourcePort === port.id);
        // DEV-196：没接线的输出口也写「未接」——计算节点最看不见的一环就是「它还能喂给谁」。
        return <div className="flow-port output" key={port.id}>
          <span className="flow-port-label">{port.label}<small className="port-type">{typeLabel(port.type)}</small></span>
          {consumers.length
            ? <span className="flow-connected">{consumers.map(consumer => <button className="flow-chip" key={consumer.id} onClick={() => ctx.trace(consumer.target)}>→ {ctx.labelOf(consumer.target, consumer.targetPort)}</button>)}</span>
            : <span className="flow-chip idle">{tx('workshop.flow_unlinked')}</span>}
        </div>;
      })}
    </div>
    {row.sources.length > 0 && <div className="flow-section sources">
      <button className="flow-section-head" aria-expanded={ctx.openSources.has(`src:${node.id}`)} onClick={() => ctx.toggleSources(`src:${node.id}`)}>
        <span aria-hidden="true">{ctx.openSources.has(`src:${node.id}`) ? '▾' : '▸'}</span> {tx('workshop.flow_sources')} <small>{row.sources.length}</small>
      </button>
      {ctx.openSources.has(`src:${node.id}`) && <div className="flow-section-body">
        {row.sources.map(source => <RowView key={source.id} row={{ node: source, duplicate: false, execInputs: [], branches: [], sources: [] }} ctx={ctx} />)}
      </div>}
    </div>}
    {row.branches.map(branch => <SectionView key={branch.portId} branch={branch} nodeId={node.id} ctx={ctx} />)}
  </div>;
}

function SectionView({ branch, nodeId, ctx }: { branch: FlowBranch; nodeId: string; ctx: FlowViewContext }) {
  const { props, collapsedSections, toggleSection, openLibrary } = ctx;
  const key = `${nodeId}:${branch.portId}`;
  const open = !collapsedSections.has(key);
  return <div className={`flow-section ${branch.connected ? '' : 'empty'}`}>
    <button className="flow-section-head" aria-expanded={open} onClick={() => toggleSection(key)}>
      <span aria-hidden="true">{open ? '▾' : '▸'}</span> {branch.portLabel} <small>{branch.rows.length}</small>
    </button>
    {open && <div className="flow-section-body">
      {branch.rows.map(row => <RowView key={row.node.id} row={row} ctx={ctx} />)}
      {!branch.connected && !props.readOnly && <button className="flow-fill" onClick={event => openLibrary({ nodeId, portId: branch.portId }, branch.portLabel, event)}>{tx('workshop.flow_fill')}</button>}
    </div>}
  </div>;
}

export function GraphFlow(props: GraphFlowProps) {
  const { graph, document, readOnly, selection, highlight, invalidIds } = props;
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  // DEV-202：「数据来源」小节默认收起——这份集合里的是**开着**的键。
  const [openSources, setOpenSources] = useState<Set<string>>(new Set());
  const [openDetails, setOpenDetails] = useState<string | undefined>(undefined);
  const [library, setLibrary] = useState<{ anchor: FlowAnchor; label: string; pos?: { x: number; y: number } } | undefined>(undefined);
  const [librarySearch, setLibrarySearch] = useState('');
  const [picker, setPicker] = useState<{ nodeId: string; portId: string; label: string; pos?: { x: number; y: number } } | undefined>(undefined);
  const [attach, setAttach] = useState<{ nodeId: string; pos?: { x: number; y: number } } | undefined>(undefined);
  const model = useMemo(() => flowModel(graph, document), [graph, document]);
  const catalogItems = useMemo(() => createNodeCatalog(document, graph, props.templates), [document, graph.id, props.templates]);
  const libraryItems = catalogItems
    .filter(item => matchesNodeSearch(item, librarySearch, nodeDefinitions.find(definition => definition.type === item.type)?.description))
    .map(item => ({ ...item, disabledReason: nodeInsertionProblem(item, { definition: props.definition, document, graph, templates: props.templates, catalog: props.catalog }) }));
  const sources = picker ? flowSources(graph, document, picker.nodeId, picker.portId) : [];
  const flowRef = useRef<HTMLDivElement>(null);
  // DEV-196：定位跟随——诊断跳转（highlight）或搜索／芯片选中（selection）落到哪一行，就把那一行滚进视野。
  useEffect(() => {
    const id = highlight ?? selection[selection.length - 1];
    if (!id) return;
    flowRef.current?.querySelector(`[data-node="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [highlight, selection]);
  const trace = (id: string) => { if (props.onTrace) props.onTrace(id); else props.onSelect([id]); };
  const sourceGroups = useMemo(() => {
    const groups = new Map<string, { label: string; items: typeof sources }>();
    for (const candidate of sources) {
      const node = graph.nodes.find(item => item.id === candidate.nodeId);
      const { spec } = nodePresentation(node!, graph, document);
      const group = groups.get(candidate.nodeId) ?? { label: node?.label || spec.label, items: [] };
      group.items.push(candidate);
      groups.set(candidate.nodeId, group);
    }
    return [...groups.values()];
  }, [sources, graph, document]);

  const labelOf = (nodeId: string, portId?: string) => {
    const node = graph.nodes.find(item => item.id === nodeId);
    if (!node) return nodeId;
    const { spec } = nodePresentation(node, graph, document);
    const port = spec.inputs.find(item => item.id === portId) ?? spec.outputs.find(item => item.id === portId);
    return `${node.label || spec.label}${port ? ` · ${port.label}` : ''}`;
  };
  // DEV-199：弹层是 fixed 定位，坐标在打开那一刻夹进视口——从底部行打开时「静态位置」会把整块推出视口底部；
  // 弹层自身的 max-height＋overflow:auto 负责列表内部滚动，这里只负责让弹层整块留在视口里。
  const place = (pos?: { x: number; y: number }) => pos ? {
    left: Math.max(12, Math.min(pos.x, window.innerWidth - 332)),
    top: Math.max(12, Math.min(pos.y + 6, window.innerHeight - 12 - Math.min(window.innerHeight * 0.6, 480))),
  } : undefined;
  const openPicker = (nodeId: string, portId: string, label: string, event?: MouseEvent) => { setPicker({ nodeId, portId, label, pos: event ? { x: event.clientX, y: event.clientY } : undefined }); setLibrary(undefined); };
  const openLibrary = (anchor: FlowAnchor, label: string, event?: MouseEvent) => { setLibrary({ anchor, label, pos: event ? { x: event.clientX, y: event.clientY } : undefined }); setLibrarySearch(''); setPicker(undefined); };
  // DEV-200：游离执行节点的「接入流程」——锚点＝全图每一颗节点（不含它自己）的每个执行出口；
  // 出口上有后继就是「插进两者之间」，没接就是「接在末尾／填空出口」。落线仍走 flowInsertAfter。
  const openAttach = (nodeId: string, event: MouseEvent) => { setAttach({ nodeId, pos: { x: event.clientX, y: event.clientY } }); setLibrary(undefined); setPicker(undefined); };
  const attachAnchors = (nodeId: string) => {
    const anchors: { nodeId: string; portId: string; label: string }[] = [];
    for (const source of graph.nodes) {
      if (source.id === nodeId) continue;
      const { spec } = nodePresentation(source, graph, document);
      for (const port of spec.outputs.filter(candidate => candidate.type.kind === 'exec')) {
        const edge = graph.edges.find(candidate => candidate.kind === 'exec' && candidate.source === source.id && candidate.sourcePort === port.id);
        anchors.push({ nodeId: source.id, portId: port.id, label: `${labelOf(source.id)} · ${port.label}${edge ? ` → ${labelOf(edge.target, edge.targetPort)}` : tx('workshop.flow_attach_empty')}` });
      }
    }
    return anchors;
  };
  const toggleSection = (key: string) => setCollapsedSections(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const toggleSources = (key: string) => setOpenSources(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });

  const callbackTemplates = (node: GraphNode) => {
    if (!usesSubgraphCallback(node)) return [];
    return props.templates.filter(template => {
      const entry = templateEntry(template);
      return entry.kind === 'function' && entry.inputs.length === 1 && entry.outputs.length === 1 &&
        (!(predicateKits.has(node.type) || ['filter', 'find', 'count'].includes(String(node.config.operation))) || entry.outputs[0].type.kind === 'boolean');
    });
  };
  // DEV-201：行与小节在模块级，外部值经这一个 ctx 对象传入（prop，不是组件类型）。
  const ctx: FlowViewContext = { graph, document, props, selection, highlight, invalidIds, openDetails, setOpenDetails, collapsedSections, toggleSection, openSources, toggleSources, openLibrary, openPicker, openAttach, trace, labelOf, callbackTemplates };

  const lastRow = model.rows[model.rows.length - 1];
  const appendAnchor: FlowAnchor | undefined = lastRow ? { nodeId: lastRow.node.id, portId: 'next' } : undefined;
  // DEV-196：游离区把挂了的排前、没挂的排后——计算节点里「正在喂着谁」的那几颗最该先看见。
  const edgeCountOf = (node: GraphNode) => graph.edges.filter(edge => edge.source === node.id || edge.target === node.id).length;
  const looseRows = [...model.loose.filter(item => !item.isComment)].sort((a, b) => edgeCountOf(b.node) - edgeCountOf(a.node));

  return <div className="graph-flow" ref={flowRef}>
    {model.rows.map(row => <RowView key={row.node.id} row={row} ctx={ctx} />)}
    {model.loose.length > 0 && <div className="flow-loose">
      <h4>{tx('workshop.flow_loose')} <small>{model.loose.length}</small></h4>
      {model.loose.filter(item => item.isComment).map(item => <div className="flow-comment" key={item.node.id}>
        <strong>{item.node.label || tx('workshop.s196')}</strong>
        <textarea aria-label={tx('workshop.s196')} value={String(item.node.config.text ?? '')} disabled={readOnly} onChange={event => props.onConfig(item.node.id, 'text', event.target.value)} />
        {!readOnly && <button aria-label={tx('workshop.flow_remove')} onClick={() => props.onRemove(item.node.id)}>✕</button>}
      </div>)}
      {looseRows.map(item => <RowView key={item.node.id} loose row={{ node: item.node, duplicate: false, execInputs: [], branches: [], sources: [] }} ctx={ctx} />)}
    </div>}
    {!readOnly && appendAnchor && <button className="flow-append" onClick={event => openLibrary(appendAnchor, tx('workshop.flow_append'), event)}>{tx('workshop.flow_append')}</button>}
    {library && <div className="flow-popover" role="dialog" aria-label={library.label} style={place(library.pos)}>
      <div className="flow-popover-head"><strong>{library.label}</strong><button aria-label={tx('workshop.jsx.58')} onClick={() => setLibrary(undefined)}>✕</button></div>
      <div className="flow-popover-body">
        <input aria-label={tx('workshop.flow_search')} placeholder={tx('workshop.flow_search')} value={librarySearch} onChange={event => setLibrarySearch(event.target.value)} />
        <NodeLibrary items={libraryItems} search={librarySearch} add={(type, config) => { props.onInsert(type, config, library.anchor); setLibrary(undefined); }} />
      </div>
    </div>}
    {picker && <div className="flow-popover" role="dialog" aria-label={picker.label} style={place(picker.pos)}>
      <div className="flow-popover-head"><strong>{tx('workshop.flow_pick_source', { p0: picker.label })}</strong><button aria-label={tx('workshop.jsx.58')} onClick={() => setPicker(undefined)}>✕</button></div>
      <div className="flow-popover-body">
        {sourceGroups.length === 0 && <p className="subtle">{tx('workshop.flow_no_sources')}</p>}
        {sourceGroups.map(group => <div className="flow-source-group" key={group.label}>
          <strong>{group.label}</strong>
          {group.items.map(candidate => <button key={`${candidate.nodeId}:${candidate.portId}`} onClick={() => { props.onConnect({ source: candidate.nodeId, sourceHandle: candidate.portId, target: picker.nodeId, targetHandle: picker.portId }); setPicker(undefined); }}>
            {candidate.portLabel}<small className="port-type">{typeLabel(candidate.type)}</small>
          </button>)}
        </div>)}
      </div>
    </div>}
    {attach && <div className="flow-popover" role="dialog" aria-label={tx('workshop.flow_attach')} style={place(attach.pos)}>
      <div className="flow-popover-head"><strong>{tx('workshop.flow_attach')}</strong><button aria-label={tx('workshop.jsx.58')} onClick={() => setAttach(undefined)}>✕</button></div>
      <div className="flow-popover-body">
        {attachAnchors(attach.nodeId).map(anchor => <button key={`${anchor.nodeId}:${anchor.portId}`} onClick={() => { props.onAttach(attach.nodeId, { nodeId: anchor.nodeId, portId: anchor.portId }); setAttach(undefined); }}>{anchor.label}</button>)}
      </div>
    </div>}
  </div>;
}
