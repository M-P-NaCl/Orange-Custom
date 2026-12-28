import { isAndroidApp } from '../client/platform';
import { NodeLibrary } from './NodeLibrary';
import { createNodeCatalog, matchesNodeSearch, nodeInsertionProblem, type GraphGuideContext, type NodeCatalogItem } from './nodeCatalog';
import { tx, tp } from '../shared/text';
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, MiniMap, Handle, Position, ReactFlowProvider, useReactFlow, useUpdateNodeInternals, type NodeProps, type Node as FlowNode, type Connection, type NodeChange, type EdgeChange } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './graph-editor.css';
import { compileEffectGraph, outputType } from '../shared/graph/compiler';
import { migrateLegacyEffects } from '../shared/graph/migration';
import { nodeDefinition, nodeDefinitions, graphTitle } from '../shared/graph/registry';
import { extractSubgraph, pasteNodes, pruneStaleConnections, reconcilePropertyConnections, connectGraphPorts } from '../shared/graph/editing';
// 流程视图（DEV-195）：同一份文档的第二套编写界面——执行连线靠插入／移动重接，数据连线靠下拉选来源。
import { flowDisconnect, flowInsertAfter, flowMove, flowRemoveNode, type FlowAnchor } from '../shared/graph/flow';
import { GraphFlow } from './GraphFlow';
import { assignable, createGraph, createNode, graphId, requiredType, t, constantDefault, constantType, typeLabel, type EffectGraphDocument, type EffectGraph, type GraphNode } from '../shared/graph/types';
import { acceptsEffectHook, allowsMultipleEventGraphs, effectRoots, graphTriggerLocation } from '../shared/effectRoots';
import { HOOK_LABELS } from '../shared/labels';
import type { Catalog, Definition, EffectFlashScope, Hook, ReserveDefinition, Value } from '../shared/types';
// DEV-153（结构 A2）：「特效范围」那颗下拉是虚拟字段（由种类派生、不落 node.config），换范围＝换种类。
import { firstKindOfScope } from '../shared/effectFlashes';
import { EffectLocationError, type EffectLocation } from '../shared/effectErrors';
import { insertSubgraphTemplate, matchingTemplateRoot, templateDisplayName, templateEntry, type SubgraphTemplate } from '../shared/graph/subgraphTemplates';
import type { GraphFile } from '../shared/graph/graphFiles';
import { refreshSharedSignatures, sharedSubgraphId, usesSubgraphCallback, validateSharedSubgraphs } from '../shared/graph/sharedSubgraphs';
import { predicateKits } from '../shared/graph/convenience';
// 动态费用（真人 2026-11-19）：认得出那张专属费用子图（要藏、要禁删除、要被整图替换补回来）的口径只在 shared/cardCost.ts 一份。
import { costGraphOf } from '../shared/cardCost';
import { definitionReferenceKind, type ContentLinkKind } from '../shared/contentLinks';
import { nodePresentation } from './nodePresentation';
import { InlineValue, NodeConfig, SchemaPanel, ObjectConstant, isContentType, NodeConfigSelects, nodeConfigFields } from './GraphFields';
import { chooseFileTemplates, chooseGraphTemplates, downloadGraphFile, fileGraphChoices, graphChoices, readGraphFile } from './graphFiles';
import { GraphSnapshotDialog, type GraphChoiceAction } from './GraphSnapshotDialog';
import { HelpTip } from '../components/HelpTip';

export interface GraphEditorHandle { highlight(id?: string): void }
export interface GraphEditorProps {
  definition: Definition; catalog?: Catalog; readOnly?: boolean;
  onReference?: (kind: ContentLinkKind, id: string) => void;
  // 第二个参数标明这份回写是不是作者的实际改动：编辑器挂载时的迁移／签名同步回写传 false，
  // 节点增删、配置、拖动、撤销等传 true（缺省）。工坊只按 true 标「未保存」并自动存草稿。
  onChange?: (patch: Partial<Definition>, user?: boolean) => void;
  onError?: (message: string, nodeId?: string) => void;
  templates?: SubgraphTemplate[];
  onSaveTemplates?: (templates: SubgraphTemplate[]) => Promise<void>;
  templateSourceName?: string;
  // FB-142：模板编辑面递入口图的 ID——画布先落在这颗图上，图设置里那颗删除按钮对它禁掉。
  entryGraphId?: string;
  // FB-142：模板库编辑档——「新建图」只给计算／执行子图（模板文档＝入口＋内部子图，事件与常驻图进不来），
  // 「事件与常驻图模板」那一节也收起来（根模板是往作品里用的，不是往模板里用的）。
  subgraphLibrary?: boolean;
  ownInlineReserves?: readonly ReserveDefinition[];
  // 主作品的费用计算子图 ID（编辑卡内储备页时 `definition` 是储备、读不到它）：
  // 删图禁用的判定与发布补回都用它，不能只看当前页是不是卡片。
  costGraphId?: string;
  onValidateSnapshot?: (document: EffectGraphDocument) => void;
  snapshotSharesLibrary?: boolean;
  saveLocation?: EffectLocation; errorMessage?: string;
  onGuideContext?: (context?: GraphGuideContext) => void;
}

function compileDraft(document: EffectGraphDocument, definition: Definition, catalog?: Catalog) {
  const result = compileEffectGraph(document, definition);
  if (!catalog || result.diagnostics.some(issue => issue.severity === 'error')) return result;
  const draft = { ...definition, effectGraph: document } as Definition;
  const subgraphs = draft.kind === 'subgraph' ? { ...catalog.subgraphs, [draft.id]: draft } : catalog.subgraphs;
  try { validateSharedSubgraphs([draft], { subgraphs }); }
  catch (error) {
    if (!(error instanceof EffectLocationError)) throw error;
    result.diagnostics.push({ severity: 'error', message: error.message, graphId: error.location.graphId, nodeId: error.location.nodeId });
  }
  return result;
}
type NodeData = { catalog?: Catalog; ownInlineReserves: readonly ReserveDefinition[]; node: GraphNode; graph: EffectGraph; document: EffectGraphDocument; highlight?: boolean; invalid?: boolean; readonly?: boolean; onConfig?: (id: string, key: string, value: unknown) => void; onValue?: (id: string, port: string, value: Value) => void; [key: string]: unknown };
// FB-116：缩略图里每颗方块跟着画布上那条描边走——同一套语义（入口紫、执行与控制暖褐、纯数据青绿、
// 注释是那张黄便签），深浅由画布那几条 border-color 抄过来，白底与黑夜那档 #232323 深底上都读得出。
// 描述不出来的那种节点（编译点名过的坏配置）不抛错，退回中性青绿那一档：缩略图坏了不该把画布带走。
const MINIMAP_KIND_COLOURS: Record<string, string> = { entry: '#9a819f', action: '#c49a6b', control: '#c49a6b', pure: '#82a99c' };
function minimapNodeColor(node: FlowNode) {
  const data = node.data as NodeData | undefined;
  if (!data?.node) return '#8ba892';
  if (data.node.type === 'comment') return '#d9c46c';
  try { return MINIMAP_KIND_COLOURS[nodePresentation(data.node, data.graph, data.document).spec.mode] ?? '#8ba892'; }
  catch { return '#8ba892'; }
}
const EffectNode = memo(function EffectNode({ data, selected }: NodeProps<FlowNode<NodeData>>) {
  const { spec, issue } = nodePresentation(data.node, data.graph, data.document);
  const node = data.node;
  const updateInternals = useUpdateNodeInternals();
  const portSignature = JSON.stringify([spec.inputs, spec.outputs]);
  const previousPorts = useRef(portSignature);
  useEffect(() => { if (previousPorts.current !== portSignature) { previousPorts.current = portSignature; updateInternals(node.id); } }, [node.id, portSignature, updateInternals]);
  if (node.type === 'comment') return <div className={`graph-note ${selected ? 'selected' : ''}`}><strong>{node.label || tx('workshop.s196')}</strong><p>{String(node.config.text ?? '')}</p>{node.collapsed && <small>{tx('workshop.jsx.46')}</small>}</div>;
  return <div className={`effect-node ${spec.mode} ${selected ? 'selected' : ''} ${data.highlight ? 'traced' : ''} ${data.invalid ? 'invalid' : ''}`}>
    <header><span>{spec.mode === 'entry' ? '◆' : spec.mode === 'pure' ? '○' : '▶'}</span>{node.label || spec.label}</header>
    {issue && <small className="node-config-issue">{tx('workshop.jsxp.4', { p0: tp(issue) })}</small>}
    <NodeConfigSelects node={node} graph={data.graph} document={data.document} readOnly={data.readonly} change={(key, value) => data.onConfig?.(node.id, key, value)} />
    {node.comment && <small className="node-comment">{node.comment}</small>}
    <div className="node-ports"><div>{spec.inputs.map(p => { const linked = data.graph.edges.some(e => e.target === node.id && e.targetPort === p.id); return <div className={`node-port ${p.type.kind}`} key={p.id} title={linked ? typeLabel(p.type) + tx('workshop.value_0.7') : typeLabel(p.type)}>
      {/* FB-039：拖线操作区是端口外侧那个小圆头（真人从四种画法里选了这一版：它看起来就是
          连线自己的端头，不再是浮在画布上的一个圆，见 graph-editor.css）——落到别的兼容输入端
          就是改接，落在空白处松手就是删掉这条连线（见下面的 onReconnectEnd）。 */}
      <Handle id={p.id} type="target" position={Position.Left} className={`${p.type.kind === 'exec' ? 'exec-handle' : ''}${linked ? ' port-linked' : ''}`} />
      <span>{p.label}{p.type.kind !== 'exec' && <small className="port-type">{typeLabel(p.type)}</small>}</span>{!data.readonly && data.catalog && isContentType(p.type) && !data.graph.edges.some(e => e.target === node.id && e.targetPort === p.id) && <ObjectConstant type={p.type} catalog={data.catalog} ownInlineReserves={data.ownInlineReserves} label={p.label} value={Object.hasOwn(node.values, p.id) ? node.values[p.id] : p.default ?? null} change={value => data.onValue?.(node.id, p.id, value)} />}{p.type.kind !== 'exec' && !data.graph.edges.some(e => e.target === node.id && e.targetPort === p.id) && !data.readonly && node.type !== 'properties' && ['finite', 'number', 'text', 'boolean', 'any', 'enum'].includes(p.type.kind) && <InlineValue value={node.values[p.id] ?? p.default ?? (p.type.kind === 'text' ? '' : p.type.kind === 'boolean' ? false : 0)} type={p.type} change={value => data.onValue?.(node.id, p.id, value)} />}
    </div>; })}</div><div>{spec.outputs.map(p => <div className={`node-port output ${p.type.kind}`} key={p.id} title={typeLabel(p.type)}><span>{p.label}{p.type.kind !== 'exec' && <small className="port-type">{typeLabel(p.type)}</small>}</span><Handle id={p.id} type="source" position={Position.Right} className={p.type.kind === 'exec' ? 'exec-handle' : ''} /></div>)}</div></div>
    {node.type === 'properties' && !spec.outputs.length && <small className="node-comment">{tx('workshop.text_0.2')}</small>}
    {node.type === 'literal' && !data.readonly && (() => { const type = spec.outputs[0]?.type ?? t.any; return isContentType(type) && data.catalog
      // 真人 2026-11-28：常量也能钉一件作品了——选了作品类型就在这颗节点里下拉选作品，与其他作品定义端口同一份控件。
      ? <ObjectConstant type={type} catalog={data.catalog} ownInlineReserves={data.ownInlineReserves} label={tx('node.exec_in_value')} value={node.values.value ?? null} change={value => data.onValue?.(node.id, 'value', value)} />
      : <InlineValue type={type} value={node.values.value ?? constantDefault(type)} change={value => data.onValue?.(node.id, 'value', value)} />; })()}
  </div>;
});
const nodeTypes = { effect: EffectNode };

const EMPTY_INLINE_RESERVES: readonly ReserveDefinition[] = [];

export const GraphEditor = forwardRef<GraphEditorHandle, GraphEditorProps>(function GraphEditor(props, ref) {
  return <ReactFlowProvider><GraphEditorInner {...props} ref={ref} /></ReactFlowProvider>;
});
const GraphEditorInner = forwardRef<GraphEditorHandle, GraphEditorProps>(function GraphEditorInner({ definition, catalog, readOnly = false, onReference, onChange, onError, templates = [], onSaveTemplates, templateSourceName = definition.name, ownInlineReserves = EMPTY_INLINE_RESERVES, costGraphId, onValidateSnapshot, snapshotSharesLibrary = false, saveLocation, onGuideContext, entryGraphId, subgraphLibrary = false }: GraphEditorProps, ref) {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 680px)').matches);
  useEffect(() => { const media = window.matchMedia('(max-width: 680px)'); const change = () => setCompact(media.matches); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  const touchEditing = compact || isAndroidApp() || window.matchMedia('(pointer: coarse)').matches;
  const [touchMulti, setTouchMulti] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const touchSelection = useRef<string[]>([]);
  const migration = useRef<{ document: EffectGraphDocument; error?: string } | undefined>(undefined);
  if (!migration.current) {
    try {
      const document = migrateLegacyEffects(definition).document;
      migration.current = { document: catalog ? refreshSharedSignatures(document, catalog) : document };
    } catch (error) {
      migration.current = { document: { version: 2, graphs: [], variables: [], records: [] }, error: tx('workshopx.9293', { p0: String(error) }) };
    }
  }
  const [document, setDocument] = useState<EffectGraphDocument>(migration.current.document);
  const [dragPositions, setDragPositions] = useState<Record<string, { x: number; y: number }>>({});
  // FB-116（真人 2026-11-28 02:46：节点图右下角那块「缩略图」只有一个色块加一个对不上位置的白框，看不出任何元素）。
  // 缩略图里每个方块都要读**用户节点**上的 `measured`（@xyflow/system 的 getNodeDimensions 只认
  // userNode.measured / userNode.width），而这里的节点对象每次渲染都从作品文档重建、从没把测量结果写回去——
  // 于是缩略图一个方块都不画（本机实测 `.react-flow__minimap-node` 数量＝0，见反馈表 FB-116）。
  // 这里把画布自己测出来的尺寸收在一张本地表里挂回节点上：作品文档、导出格式与四个版本号一字不动。
  const [measuredSizes, setMeasuredSizes] = useState<Record<string, { width: number; height: number }>>({});
  const pendingPositions = useRef<Record<string, { x: number; y: number }>>({});
  // DEV-190：画布上的手势（指针按下／滚轮）先记一笔；onMoveEnd 只在有这笔时才算作者改动了视图。
  // 挂载时 fitView 那一轮视口写入不是作者动的，不算「未保存」。
  const gesture = useRef(false);
  const [activeId, setActiveId] = useState(definition.kind === 'subgraph' ? definition.entryGraphId : entryGraphId ?? document.graphs[0]?.id ?? '');
  const [selection, setSelection] = useState<string[]>([]), [search, setSearch] = useState(''), [highlight, setHighlight] = useState<string>();
  touchSelection.current = selection;
  const inspectorRef = useRef<HTMLElement>(null);
  useEffect(() => { if (inspectorRef.current) inspectorRef.current.scrollTop = 0; }, [selection[0]]);
  const [selectedEdges, setSelectedEdges] = useState<string[]>([]);
  // FB-039：拖开已连接的端点时先记下「拖的是哪条线的哪一端」，松手时才知道该不该删掉这条线。
  const reconnecting = useRef<{ id: string; end: string; x: number; y: number } | undefined>(undefined); // end = 留在原处那一头的端口类型
  const [panel, setPanel] = useState<'nodes' | 'variables' | 'records' | 'signature'>('nodes');
  // DEV-195：画布与流程视图共用同一份文档、同一套历史与诊断——切换只是换操作界面，纯手动、两端默认都是画布。
  const [viewMode, setViewMode] = useState<'canvas' | 'flow'>('canvas');
  // FB-140（真人 2026-12-15：「子图过多时，节点部分的显示空间会被过度压缩」）：图列表自带限高与
  // 内部滚动；另加一颗开关把「图列表＋新建图」整段收起（页签与节点库上移）。开合状态不记，
  // 与 DEV-194 的卡组预设折叠同一口径——每次进编辑页回到展开。
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [message, setMessage] = useState(migration.current.error ?? ''), [menu, setMenu] = useState<{ x: number; y: number; source?: string; port?: string; edgeId?: string }>();
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [graphFile, setGraphFile] = useState<GraphFile>();
  const [exportOpen, setExportOpen] = useState(false);
  const shareInProgress = useRef(false);
  const history = useRef<{ past: EffectGraphDocument[]; future: EffectGraphDocument[] }>({ past: [], future: [] });
  const clipboard = useRef<{ graph: EffectGraph; nodes: GraphNode[] } | undefined>(undefined);
  const current = useRef(document); current.current = document;
  const callbacks = useRef({ onChange, onError, definition, catalog, costGraphId }); callbacks.current = { onChange, onError, definition, catalog, costGraphId };
  const flow = useReactFlow();
  // 动态费用（真人 2026-11-19 复验改的口：「只要生成过这个子图，即使关掉动态费用也只会隐藏而不会删除」）：
  // 那张专属「费用计算」子图只在开关打开时列进这份导航；关掉只是藏起来——图本体与 `costGraphId`
  // 都还在作品草稿里，再勾上用的还是同一张，作者在里面写好的算法不丢。
  // 过滤只作用于这份列表与当前图选择：`document.graphs` 本身、编译、发布与存档照旧看得见那张图。
  const listed = document.graphs.filter(item => !(definition.kind === 'card' && definition.dynamicCost !== true && item.id === definition.costGraphId));
  const canAddEventHook = (hook: Hook) => {
    if (!acceptsEffectHook(definition, hook)) return false;
    if (!allowsMultipleEventGraphs(definition, hook)) return !document.graphs.some(g => g.hook === hook);
    const locations = new Set(document.graphs.filter(g => g.kind === 'event' && g.hook === hook).map(g => graphTriggerLocation(g)));
    return locations.size < 2;
  };
  // FB-140：图列表那一档＝列表＋「新建图」下拉，整段限高与折叠。一张图都没有时可编辑档的
  // 「新建图」下拉照旧要留（旧形状就没有这道门；只读档没图时这一节本来就无事可显）。
  const graphNavSection = listed.length > 0 || !readOnly;
  const graph = listed.find(g => g.id === activeId) ?? listed[0];
  const semanticKey = JSON.stringify(document, (key, value) => ['position', 'viewport', 'comment', 'label', 'collapsed', 'group'].includes(key) ? undefined : value);
  // 动态费用：开关、绑的是哪一张图，都要重算一遍诊断（编译期那一段检查读的就是这两个字段）。
  const compiled = useMemo(() => compileDraft(document, definition, catalog), [semanticKey, catalog, definition.kind, definition.kind === 'card' ? `${definition.cardType}|${definition.dynamicCost ? 1 : 0}|${definition.costGraphId ?? ''}` : definition.kind === 'character' ? definition.role : definition.kind === 'subgraph' ? definition.entryGraphId : '']);
  useEffect(() => { if (readOnly) return; const error = compiled.diagnostics.find(d => d.severity === 'error'); callbacks.current.onError?.(error?.message ?? '', error?.nodeId); }, [compiled, readOnly]);
  const publish = useCallback((input: EffectGraphDocument, semantic = true, user = true) => {
    const source = callbacks.current.definition;
    // 专属费用子图删不掉（真人 2026-11-19：「费用子图不能删除」）。图设置里那颗删除按钮对它已经是禁的，
    // 但「整图快照替换」「导入图文件」这类**整份换掉文档**的动作会把它一起换掉——这里把作品原来那张补回去，
    // 连编辑器的文档态一起改，免得画布上看不见、作品里却留着一个对不上的绑定。
    const pricedId = callbacks.current.costGraphId ?? (source.kind === 'card' ? source.costGraphId : undefined);
    const priced = pricedId ? source.effectGraph?.graphs.find(g => g.id === pricedId && g.kind === 'function') ?? (source.kind === 'card' ? costGraphOf(source) : undefined) : undefined;
    const next = priced && !input.graphs.some(item => item.id === priced.id) ? { ...input, graphs: [...input.graphs, priced] } : input;
    if (next !== input) setDocument(next);
    const result = semantic ? compileDraft(next, source, callbacks.current.catalog) : undefined;
    const error = result?.diagnostics.find(d => d.severity === 'error');
    callbacks.current.onChange?.({ effectGraph: next, workspace: undefined, ...(result && !error ? { scripts: result.scripts, passiveEffect: result.passiveEffect, passive: undefined, passiveTarget: undefined } : {}) }, user);
    if (result) callbacks.current.onError?.(error?.message ?? '', error?.nodeId);
  }, []);
  // 挂载这一轮只把迁移／刷新后的文档同步回作品草稿（user=false）：打开效果节点界面本身
  // 不算作者改动，工坊不再因此标「未保存」、自动存草稿；作者真的动了图才标。
  useEffect(() => { if (!readOnly && !migration.current?.error) publish(current.current, true, false); else if (migration.current?.error) callbacks.current.onError?.(migration.current.error); }, [publish, readOnly]);
  const commit = useCallback((next: EffectGraphDocument, semantic: boolean, remember: boolean, user = true) => {
    if (remember) {
      history.current.past.push(current.current);
      if (history.current.past.length > 100) history.current.past.shift();
      history.current.future = [];
    }
    current.current = next;
    setDocument(next);
    publish(next, semantic, user);
    setMessage('');
  }, [publish]);
  const mutate = useCallback((edit: (document: EffectGraphDocument, graph: EffectGraph | undefined) => void, semantic = true, remember = true, user = true) => {
    if (readOnly || shareInProgress.current) return;
    const previous = current.current, next = structuredClone(previous);
    try { edit(next, next.graphs.find(g => g.id === activeId) ?? next.graphs[0]); if (semantic) { reconcilePropertyConnections(previous, next); pruneStaleConnections(next); } }
    catch (error) { setMessage(error instanceof Error ? error.message : tx('workshop.value_0.4')); return; }
    commit(next, semantic, remember, user);
  }, [activeId, commit, readOnly]);
  const goTo = useCallback((id?: string) => {
    setHighlight(id); if (!id) return;
    const owner = current.current.graphs.find(g => g.nodes.some(n => n.id === id) || g.id === id); if (!owner) return;
    setActiveId(owner.id); setSelection([id]); const node = owner.nodes.find(n => n.id === id);
    if (node) setTimeout(() => flow.setCenter(node.position.x + 130, node.position.y + 60, { zoom: 1, duration: 250 }), 30);
  }, [flow]);
  useImperativeHandle(ref, () => ({ highlight: goTo }), [goTo]);
  useEffect(() => { if (saveLocation?.definitionId === definition.id) goTo(saveLocation.nodeId ?? saveLocation.blockId); }, [saveLocation, definition.id, goTo]);
  function undo(redo = false) {
    const from = redo ? history.current.future : history.current.past, to = redo ? history.current.past : history.current.future;
    const previous = from.pop(); if (!previous) return; to.push(current.current); current.current = previous; setDocument(previous); publish(previous);
  }
  function add(type: string, config?: Record<string, unknown>) {
    if (!graph) return;
    const problem = insertionProblem({ type, config });
    if (problem) { setMessage(problem); return; }
    const position = menu ? flow.screenToFlowPosition({ x: menu.x, y: menu.y }) : flow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const template = templates.find(item => item.id === config?.templateId);
    const node = createNode(type, position); node.config = { ...nodeDefinitions.find(n => n.type === type)?.config, ...config };
    mutate((doc, g) => {
      if (!g) return;
      if (template) node.config = { graphId: insertSubgraphTemplate(doc, template).id };
      g.nodes.push(node);
      if (menu?.source && menu.port) {
        const source = g.nodes.find(n => n.id === menu.source)!;
        const sourcePort = nodeDefinition(source, g, doc).outputs.find(p => p.id === menu.port);
        const input = nodeDefinition(node, g, doc).inputs.find(p => sourcePort && (p.type.kind === 'exec' ? sourcePort.type.kind === 'exec' : assignable(outputType(source, menu.port!, g, doc), p.type)));
        if (input) {
          const previous = menu.edgeId ? g.edges.find(e => e.id === menu.edgeId) : undefined;
          if (previous) g.edges = g.edges.filter(e => e.id !== previous.id);
          connectGraphPorts(doc, g, source.id, menu.port, node.id, input.id);
          if (previous) {
            const target = g.nodes.find(n => n.id === previous.target)!;
            const targetPort = nodeDefinition(target, g, doc).inputs.find(p => p.id === previous.targetPort)!;
            const output = nodeDefinition(node, g, doc).outputs.find(p => previous.kind === 'exec' ? p.id === 'next' && p.type.kind === 'exec' : p.type.kind !== 'exec' && assignable(outputType(node, p.id, g, doc), targetPort.type));
            if (!output) throw new Error(tx('workshop.value_1.3'));
            connectGraphPorts(doc, g, node.id, output.id, previous.target, previous.targetPort);
          }
        }
      }
    }); setSelection([node.id]); setMenu(undefined);
  }
  function connect(connection: Connection, replacedEdgeId?: string) {
    mutate((doc, g) => {
      if (!g || !connection.sourceHandle || !connection.targetHandle) return;
      connectGraphPorts(doc, g, connection.source, connection.sourceHandle, connection.target, connection.targetHandle, replacedEdgeId);
    });
  }
  // DEV-195：流程视图的插入与回调模板——判据、默认配置与模板插入都和画布那颗 add() 同一条口径，
  // 区别只在落点：画布按菜单位置摆，流程按执行锚点重接（新节点的位置给 {0,0}，position 只属于画布档）。
  function insertFlow(type: string, config: Record<string, unknown> | undefined, anchor: FlowAnchor) {
    if (!graph) return;
    const problem = insertionProblem({ type, config });
    if (problem) { setMessage(problem); return; }
    const template = templates.find(item => item.id === config?.templateId);
    const node = createNode(type, { x: 0, y: 0 });
    node.config = { ...nodeDefinitions.find(definition => definition.type === type)?.config, ...config };
    mutate((doc, g) => {
      if (!g) return;
      if (template) node.config = { graphId: insertSubgraphTemplate(doc, template).id };
      flowInsertAfter(g, doc, anchor, node);
    });
    setSelection([node.id]);
  }
  function chooseCallbackTemplate(id: string, templateId: string) {
    mutate((doc, g) => {
      const template = templates.find(item => item.id === templateId);
      const node = g?.nodes.find(item => item.id === id);
      if (!template || !node) return;
      node.config.functionId = insertSubgraphTemplate(doc, template).id;
    });
  }
  // DEV-200：游离区的执行节点挑锚点接回流程——节点已在图里，flowInsertAfter 只重接执行线。
  function attachFlow(nodeId: string, anchor: FlowAnchor) {
    mutate((doc, g) => {
      if (!g) return;
      const node = g.nodes.find(item => item.id === nodeId);
      if (node) flowInsertAfter(g, doc, anchor, node);
    });
    setSelection([nodeId]);
  }
  function removeSelected() { mutate((_, g) => { if (!g) return; const ids = new Set(selection.filter(id => g.nodes.find(n => n.id === id)?.type !== 'entry')); g.nodes = g.nodes.filter(n => !ids.has(n.id)); g.edges = g.edges.filter(e => !ids.has(e.source) && !ids.has(e.target)); }); setSelection([]); }
  async function layout() {
    if (!graph) return; setLayoutBusy(true); const requestedId = graph.id;
    try {
      const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
      const selected = selection.length > 1 ? new Set(selection) : new Set(graph.nodes.map(n => n.id));
      const result = await new ELK().layout({ id: graph.id, layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.spacing.nodeNode': '70', 'elk.layered.spacing.nodeNodeBetweenLayers': '100' }, children: graph.nodes.filter(n => selected.has(n.id)).map(n => ({ id: n.id, width: 270, height: Object.keys(nodeConfigFields(n, graph, document).config).filter(key => Object.hasOwn(nodeConfigFields(n, graph, document).options, key)).length * 38 + Math.max(100, Math.max(nodePresentation(n, graph, document).spec.inputs.length, nodePresentation(n, graph, document).spec.outputs.length) * 40 + 65) })), edges: graph.edges.filter(e => selected.has(e.source) && selected.has(e.target)).map(e => ({ id: e.id, sources: [e.source], targets: [e.target] })) });
      mutate(doc => { const g = doc.graphs.find(g => g.id === requestedId); for (const n of result.children ?? []) { const node = g?.nodes.find(v => v.id === n.id); if (node) node.position = { x: n.x ?? 0, y: n.y ?? 0 }; } }, false);
      setTimeout(() => flow.fitView({ duration: 250 }), 30);
    } catch (error) { setMessage(error instanceof Error ? error.message : tx('workshop.value_2.2')); } finally { setLayoutBusy(false); }
  }
  function onNodesChange(changes: NodeChange[]) {
    // FB-116：先把画布测出来的尺寸记下（只读那一侧也要记，缩略图靠它才有方块可画），
    // 再走原来的编辑逻辑——测量结果只活在组件里，不进作品文档。
    const sized = changes.filter(change => change.type === 'dimensions');
    if (sized.length) setMeasuredSizes(previous => {
      let next: Record<string, { width: number; height: number }> | undefined;
      for (const change of sized) {
        const size = change.type === 'dimensions' ? change.dimensions : undefined;
        if (!size || typeof size.width !== 'number' || typeof size.height !== 'number') continue;
        const known = previous[change.id];
        if (known?.width === size.width && known?.height === size.height) continue;
        next ??= { ...previous };
        next[change.id] = { width: size.width, height: size.height };
      }
      return next ?? previous;
    });
    if (readOnly) return;
    const positions = changes.filter(c => c.type === 'position'), removed = changes.filter(c => c.type === 'remove');
    if (positions.length) {
      for (const change of positions) if (change.type === 'position' && change.position) pendingPositions.current[change.id] = change.position;
      setDragPositions({ ...pendingPositions.current });
      if (positions.some(change => change.type === 'position' && change.dragging !== true)) {
        const finalPositions = pendingPositions.current;
        mutate((_, g) => { if (g) for (const node of g.nodes) if (finalPositions[node.id]) node.position = finalPositions[node.id]; }, false, false);
        pendingPositions.current = {}; setDragPositions({});
      }
    }
    if (removed.length) mutate((_, g) => {
      if (!g) return;
      for (const change of removed) if (change.type === 'remove' && g.nodes.find(n => n.id === change.id)?.type !== 'entry') { g.nodes = g.nodes.filter(n => n.id !== change.id); g.edges = g.edges.filter(e => e.source !== change.id && e.target !== change.id); }
    });
    if (removed.length || changes.some(c => c.type === 'select')) setSelection(previous => { const selected = new Set(previous); for (const c of changes) if (c.type === 'select') { if (c.selected) selected.add(c.id); else selected.delete(c.id); } const live = current.current.graphs.find(g => g.id === graph?.id)?.nodes ?? []; return [...selected].filter(id => live.some(n => n.id === id)); });
  }
  function onEdgesChange(changes: EdgeChange[]) {
    const ids = new Set(changes.filter(c => c.type === 'remove').map(c => c.id)); if (ids.size) mutate((_, g) => { if (g) g.edges = g.edges.filter(e => !ids.has(e.id)); });
    if (changes.some(c => c.type === 'select')) setSelectedEdges(previous => { const selected = new Set(previous); for (const c of changes) if (c.type === 'select') { if (c.selected) selected.add(c.id); else selected.delete(c.id); } return [...selected]; });
  }
  // 真人 2026-11-28：常量类型、创建列表的项目类型一改，旁边那道输入控件就跟着换（文本换成作品不可能还留着 0），
  // 所以换类型时把旧值清掉：标量回到该类型自己的默认值，作品类删掉这一项让下拉回到「选择作品…」，没挑时编译当场点名。
  const setConfig = useCallback((id: string, key: string, value: unknown) => mutate((_, g) => { const node = g!.nodes.find(n => n.id === id)!; if (key === 'regionConfiguration') { node.config = value as Record<string,unknown>; const ports = new Set(nodeDefinition(node,g!,document).inputs.map(p=>p.id)); g!.edges = g!.edges.filter(e=>e.target!==node.id || ports.has(e.targetPort)); for(const key of Object.keys(node.values))if(!ports.has(key))delete node.values[key]; return; } // DEV-153：「特效范围」是虚拟字段——值由种类派生、不写进 node.config；换范围＝把种类换成该范围的第一件（种类下拉下一轮渲染即收窄，范围那一行自动跟着变）。
  if (node.type === 'action:showEffect' && key === 'scope') { node.config.effect = firstKindOfScope(value as EffectFlashScope); return; } if (['ranges', 'cases'].includes(key) && Array.isArray(value) && (!Array.isArray(node.config[key]) || (node.config[key] as unknown[]).length !== value.length)) g!.edges = g!.edges.filter(e => e.source !== node.id || !e.sourcePort.startsWith('case')); node.config[key] = value; if (key === 'operation' && !usesSubgraphCallback(node)) { delete node.config.subgraphId; delete node.config.subgraphSignature; } if (node.type === 'kit:filterProperty' && ['object', 'property'].includes(key)) delete node.values.compare; if (key === 'valueType') { const type = constantType(value); if (type.kind === 'object') delete node.values.value; else node.values.value = constantDefault(type); } if (key === 'itemType') for (const id of Object.keys(node.values)) if (/^item\d+$/.test(id)) delete node.values[id]; }), [mutate]);
  const setValue = useCallback((id: string, port: string, value: Value) => mutate((_, g) => { const node = g?.nodes.find(n => n.id === id); if (node) node.values[port] = value; }), [mutate]);
  // DEV-195：流程视图的编辑通道——全部走同一份 mutate（撤销、诊断、标脏口径与画布完全一致）。
  const setLabel = useCallback((id: string, label: string) => mutate((_, g) => { g!.nodes.find(n => n.id === id)!.label = label; }, false), [mutate]);
  const setComment = useCallback((id: string, comment: string) => mutate((_, g) => { g!.nodes.find(n => n.id === id)!.comment = comment; }, false), [mutate]);
  const disconnectFlow = useCallback((id: string, port: string) => mutate((_, g) => { if (g) flowDisconnect(g, id, port); }), [mutate]);
  const moveFlowNode = useCallback((id: string, direction: 'up' | 'down') => mutate((_, g) => { if (g) flowMove(g, id, direction); }), [mutate]);
  const removeFlowNode = useCallback((id: string) => { mutate((_, g) => { if (g) flowRemoveNode(g, id); }); setSelection(previous => previous.filter(item => item !== id)); }, [mutate]);
  const invalidNodeIds = useMemo(() => new Set(compiled.diagnostics.filter(d => d.nodeId && d.severity === 'error').map(d => d.nodeId as string)), [compiled]);
  const hidden = new Set(graph?.nodes.filter(n => n.group && graph.nodes.find(g => g.id === n.group)?.collapsed && !expandedGroups.has(n.group)).map(n => n.id));
  const baseNodes = useMemo(() => (graph?.nodes ?? []).filter(n => !hidden.has(n.id)).map(node => ({ id: node.id, type: 'effect', position: node.position, selected: selection.includes(node.id), ...(measuredSizes[node.id] ? { measured: measuredSizes[node.id] } : {}), data: { catalog, ownInlineReserves, node, graph: graph!, document, readonly: readOnly, onValue: setValue, onConfig: setConfig, highlight: node.id === highlight, invalid: compiled.diagnostics.some(d => d.nodeId === node.id && d.severity === 'error') } })), [graph, document, catalog, ownInlineReserves, readOnly, setValue, setConfig, selection, highlight, compiled, expandedGroups, measuredSizes]);
  const visibleNodes = baseNodes.map(node => dragPositions[node.id] ? { ...node, position: dragPositions[node.id], dragging: true } : node);
  // FB-001：React Flow 12 偶发漏掉节点尺寸/端口测量，节点会被留在 visibility:hidden 的未初始化态——
  // 看不见也点不中，保存或切换图之后更容易撞上。挂载与内容变化后补一轮 updateNodeInternals 自愈
  // （等价于用户拖动窗口触发的重新测量），只刷新测量，不改画布数据。
  const reflowInternals = useUpdateNodeInternals();
  useEffect(() => {
    const ids = (graph?.nodes ?? []).filter(node => !node.group || !graph.nodes.find(group => group.id === node.group)?.collapsed || expandedGroups.has(node.group)).map(node => node.id);
    if (!ids.length) return;
    const timer = setTimeout(() => { for (const id of ids) reflowInternals(id); }, 250);
    return () => clearTimeout(timer);
  }, [graph, activeId, expandedGroups, reflowInternals]);
  // DEV-237：连线交互线（隐形、只认点击选线）从库默认 20 收窄到 8——20 宽时后渲染的
  // 连线整层盖住先渲染的圆点，圆点看着在上、实际按中却是别的线；8 仍宽于可见线身（3／1.7），
  // 选线手感不变，圆点的命中区（16）从此盖得过它。
  const visibleEdges = (graph?.edges ?? []).filter(e => !hidden.has(e.source) && !hidden.has(e.target)).map(e => ({ id: e.id, source: e.source, sourceHandle: e.sourcePort, selected: selectedEdges.includes(e.id), target: e.target, targetHandle: e.targetPort, className: `graph-wire ${e.kind}`, interactionWidth: 8, style: { stroke: e.kind === 'exec' ? '#aa713d' : '#4a8986', strokeWidth: e.kind === 'exec' ? 3 : 1.7, opacity: !selection.length || selection.includes(e.source) || selection.includes(e.target) ? 1 : .25 } }));
  const selected = selection.map(id => graph?.nodes.find(n => n.id === id)).find(Boolean);
  const rootTemplates = templates.filter(template => {
    const entry = templateEntry(template);
    return entry.kind === 'event' && !!entry.hook && acceptsEffectHook(definition, entry.hook)
      || entry.kind === 'passive' && effectRoots(definition).passive;
  });
  const editableCallback = selected && usesSubgraphCallback(selected);
  const callbackTemplates = editableCallback ? templates.filter(template => {
    const entry = templateEntry(template);
    return entry.kind === 'function' && entry.inputs.length === 1 && entry.outputs.length === 1 &&
      (!(predicateKits.has(selected.type) || ['filter', 'find', 'count'].includes(String(selected.config.operation))) || entry.outputs[0].type.kind === 'boolean');
  }) : [];
  async function importFile(file: File) {
    if (shareInProgress.current) return;
    shareInProgress.current = true;
    setSharing(true);
    try {
      setGraphFile(await readGraphFile(file));
      setMessage('');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { shareInProgress.current = false; setSharing(false); }
  }
  function applyDocument(next: EffectGraphDocument, activeId: string) {
    const diagnostic = compileDraft(next, definition, catalog).diagnostics.find(item => item.severity === 'error');
    if (diagnostic) throw new Error(diagnostic.message);
    onValidateSnapshot?.(next);
    commit(next, true, true);
    setActiveId(activeId);
    setDragPositions({});
    pendingPositions.current = {};
    setSelection([]);
    setSelectedEdges([]);
    setHighlight(undefined);
    setMenu(undefined);
  }
  function applyRootTemplate(template: SubgraphTemplate) {
    const existing = matchingTemplateRoot(current.current, template);
    if (existing && !confirm(tx('subgraph.template_root_replace', { template: templateDisplayName(template), name: graphTitle(existing) }))) return;
    try {
      const next = structuredClone(current.current);
      const entry = insertSubgraphTemplate(next, template, !!existing);
      applyDocument(next, entry.id);
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  }
  function selectedTemplates(ids: string[]) {
    return chooseGraphTemplates(current.current, ids, { id: definition.id, name: templateSourceName }, new Set(ownInlineReserves.map(reserve => reserve.id)));
  }
  function fileActions(file: GraphFile): GraphChoiceAction[] {
    const actions: GraphChoiceAction[] = [];
    if (onSaveTemplates) actions.push({ label: tx('subgraph.import_picked'), run: ids => onSaveTemplates(chooseFileTemplates(file, ids)) });
    if (file.kind === 'snapshot') actions.push({ label: tx('subgraph.snapshot_replace'), requireAll: true, danger: true,
      run: () => applyDocument(structuredClone(file.document), file.document.graphs[0]?.id ?? '') });
    return actions;
  }
  const insertionProblem = (item: Pick<NodeCatalogItem, 'type' | 'config'>) => nodeInsertionProblem(item, { definition, document, graph, templates, catalog });
  const catalogNodes = useMemo(() => createNodeCatalog(document, graph, templates), [document, graph?.id, graph?.kind, templates]);
  useEffect(() => { onGuideContext?.({ definitionId: definition.id, document, graphId: graph?.id }); }, [definition.id, document, graph?.id, onGuideContext]);
  useEffect(() => () => onGuideContext?.(undefined), [onGuideContext]);
  const filteredNodes = catalogNodes.filter(item => {
    if (!matchesNodeSearch(item, search, nodeDefinitions.find(n => n.type === item.type)?.description)) return false;
    if (!menu?.source || !menu.port || !graph) return true;
    try { const source = graph.nodes.find(n => n.id === menu.source)!, from = nodeDefinition(source, graph, document).outputs.find(p => p.id === menu.port)!;
      if (item.type === 'properties') return ['object', 'record'].includes(requiredType(outputType(source, menu.port!, graph, document)).kind);
      const template = templates.find(itemTemplate => itemTemplate.id === (item.config as Record<string, unknown> | undefined)?.templateId);
      const preview = template ? { ...templateEntry(template), id: '@template' } : undefined;
      const receiver = { ...createNode(item.type), config: preview ? { graphId: preview.id } : item.config ?? {} };
      const schema = preview ? { ...document, graphs: [...document.graphs, preview] } : document;
      return nodeDefinition(receiver, graph, schema).inputs.some(p => from.type.kind === 'exec' ? p.type.kind === 'exec' : p.type.kind !== 'exec' && assignable(outputType(source, menu.port!, graph, document), p.type));
    } catch { return false; }
  }).map(item => ({ ...item, disabledReason: insertionProblem(item) }));
  // In the read-only viewer, double-clicking a node that pins a fixed work (card, character, map or reserve) opens that work's details.
  const referenceTarget = (node: GraphNode) => {
    const shared = sharedSubgraphId(node);
    if (shared) return { kind: 'subgraph' as const, id: shared };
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
  };
  return <section className={`graph-editor ${readOnly ? 'readonly' : ''}`} aria-label={readOnly ? tx('workshop.value_1.6') : tx('workshop.value_2.5')} tabIndex={0} onKeyDown={event => {
    if (readOnly || graphFile || exportOpen || (event.target as HTMLElement).closest('input,textarea,select')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(event.shiftKey); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && graph) { event.preventDefault(); clipboard.current = { graph: structuredClone(graph), nodes: structuredClone(graph.nodes.filter(n => selection.includes(n.id))) }; }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v' && clipboard.current) { event.preventDefault(); mutate((_, g) => { if (g) setSelection(pasteNodes(g, clipboard.current!.nodes, clipboard.current!.graph)); }); }
    if (event.key === 'Delete') { event.preventDefault(); removeSelected(); }
    if (event.key === 'Escape') setMenu(undefined);
  }}>
    <div className="graph-toolbar"><strong>{graph ? graphTitle(graph) : tx('workshop.s197')}</strong>{compact && <small>{tx(readOnly ? 'workshop.jsx.47' : 'mobile.caption')}</small>}<span className="graph-legend">{tx('workshop.jsx.48')}</span><span className="graph-view-switch" role="group" aria-label={tx('workshop.arialabel.flow_view_switch')}><button aria-pressed={viewMode === 'canvas'} onClick={() => setViewMode('canvas')}>{tx('workshop.canvas_view')}</button><button aria-pressed={viewMode === 'flow'} onClick={() => { setViewMode('flow'); setMenu(undefined); }}>{tx('workshop.flow_view')}</button></span><HelpTip text={tx('workshop.flow_view_tip')} /><button onClick={() => flow.fitView({ duration: 200 })}>{tx('workshop.jsx.49')}</button>{!readOnly && <><button onClick={() => undo()} disabled={!history.current.past.length}>{tx('workshop.jsx.50')}</button><button onClick={() => undo(true)} disabled={!history.current.future.length}>{tx('workshop.jsx.51')}</button><button onClick={() => void layout()} disabled={layoutBusy}>{layoutBusy ? tx('workshop.s198') : tx('workshop.s199')}</button><button onClick={() => setExportOpen(true)}>{tx('workshop.jsx.52')}</button><label className="graph-file">{tx('workshop.jsx.53')}<input type="file" accept=".ojgraph,application/json" disabled={sharing} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importFile(file); }} /></label></>}</div>
    {touchEditing && !readOnly && viewMode === 'canvas' && <div className="graph-touch-tools" role="toolbar"><button aria-pressed={touchMulti} onClick={() => setTouchMulti(value => !value)}>{tx(touchMulti ? 'mobile.multiselect' : 'mobile.pan')}</button><button disabled={!graph} onClick={() => setSelection(graph?.nodes.map(node => node.id) ?? [])}>{tx('mobile.select_all')}</button><button onClick={() => setSelection([])}>{tx('mobile.clear_selection')}</button><button disabled={!selection.length} onClick={() => { if (graph) clipboard.current = { graph: structuredClone(graph), nodes: structuredClone(graph.nodes.filter(node => selection.includes(node.id))) }; }}>{tx('mobile.copy')}</button><button onClick={() => { if (graph && clipboard.current) mutate((_, current) => { if (current) setSelection(pasteNodes(current, clipboard.current!.nodes, clipboard.current!.graph)); }); }}>{tx('mobile.paste')}</button><button disabled={!selection.length && !selectedEdges.length} onClick={() => { removeSelected(); if (selectedEdges.length) mutate((_, current) => { if (current) current.edges = current.edges.filter(edge => !selectedEdges.includes(edge.id)); }); setSelectedEdges([]); }}>{tx('mobile.delete')}</button><button aria-expanded={inspectorOpen} onClick={() => setInspectorOpen(value => !value)}>{tx(inspectorOpen ? 'mobile.close' : 'mobile.properties')}</button><small>{tx('mobile.edit_hint')}</small></div>}
    <nav className="graph-navigation"><div className="graph-nav-heading"><h3>{tx('workshop.jsx.54')}</h3>{graphNavSection && <button className="graph-nav-collapse" aria-expanded={!navCollapsed} onClick={() => setNavCollapsed(value => !value)}>{navCollapsed ? tx('workshop.nav_expand') : tx('workshop.nav_collapse')}</button>}</div>{graphNavSection && <div className="graph-nav-section" hidden={navCollapsed}><div className="graph-nav-list">{listed.map(g => <button key={g.id} className={g.id === graph?.id ? 'active' : ''} onClick={() => { setActiveId(g.id); setSelection([]); setMenu(undefined); setTimeout(() => g.viewport ? flow.setViewport(g.viewport) : flow.fitView(), 50); }}><span>{g.kind === 'event' ? '◆' : g.kind === 'passive' ? '◈' : 'ƒ'}</span>{graphTitle(g)}</button>)}</div>{!readOnly && <select aria-label={tx('workshop.arialabel.24')} value="" onChange={e => { if (!e.target.value) return; const value = e.target.value; const kind = value === 'passive' || value === 'function' || value === 'procedure' ? value : 'event'; const next = createGraph(kind, kind === 'event' ? HOOK_LABELS[value as Hook] : kind === 'passive' ? tx('workshop.s201') : tx('workshopx.9305', { p0: kind === 'function' ? tx('workshopx.9303') : tx('workshopx.9304') }), kind === 'event' ? value as Hook : undefined); if (kind === 'event' && allowsMultipleEventGraphs(definition, value as Hook)) { const locations = new Set(document.graphs.filter(g => g.kind === 'event' && g.hook === value).map(g => graphTriggerLocation(g))); next.triggerLocation = (['field', 'hand'] as const).find(location => !locations.has(location)); } mutate(doc => doc.graphs.push(next)); setActiveId(next.id); }}><option value="">{tx('workshop.jsx.55')}</option>{!subgraphLibrary && Object.entries(HOOK_LABELS).filter(([hook]) => canAddEventHook(hook as Hook)).map(([hook, label]) => <option key={hook} value={hook}>{label}</option>)}{!subgraphLibrary && effectRoots(definition).passive && !document.graphs.some(g => g.kind === 'passive') && <option value="passive">{tx('workshop.s201')}</option>}<option value="function">{tx('workshop.jsx.56')}</option><option value="procedure">{tx('workshop.jsx.57')}</option></select>}</div>}
      {!readOnly && <><div className="graph-nav-tabs">{(['nodes', 'variables', 'records', 'signature'] as const).map(p => <button key={p} className={panel === p ? 'active' : ''} onClick={() => setPanel(p)}>{{ nodes: tx('workshop.s202'), variables: tx('workshop.s203'), records: tx('workshop.s204'), signature: tx('workshop.s205') }[p]}</button>)}</div>{panel === 'nodes' ? <><input aria-label={tx('workshop.arialabel.25')} placeholder={tx('workshop.placeholder.7')} value={search} onChange={e => setSearch(e.target.value)} /><NodeLibrary items={filteredNodes} search={search} add={add} /></> : <SchemaPanel panel={panel} document={document} graph={graph} mutate={mutate} add={add} publicEntryId={definition.kind === 'subgraph' ? definition.entryGraphId : entryGraphId} reserve={(definition.kind === 'reserve' || definition.kind === 'global')} card={definition.kind === 'card'} cardType={definition.kind === 'card' ? definition.cardType : undefined} costGraphId={costGraphId ?? (definition.kind === 'card' ? definition.costGraphId : undefined)} />}</>}
      {!readOnly && !subgraphLibrary && rootTemplates.length > 0 && <details><summary>{tx('subgraph.root_templates')}</summary>{rootTemplates.map(template => <button key={template.id} onClick={() => applyRootTemplate(template)}>{templateDisplayName(template)}</button>)}</details>}
    </nav>
    <div className="graph-canvas" onPointerDown={() => { gesture.current = true; }} onWheel={() => { gesture.current = true; }}>{viewMode === 'flow' && graph ? <GraphFlow definition={definition} graph={graph} document={document} catalog={catalog} ownInlineReserves={ownInlineReserves} templates={templates} readOnly={readOnly} selection={selection} highlight={highlight} invalidIds={invalidNodeIds} onConfig={setConfig} onValue={setValue} onLabel={setLabel} onComment={setComment} onConnect={connect} onDisconnect={disconnectFlow} onInsert={insertFlow} onMove={moveFlowNode} onRemove={removeFlowNode} onSelect={setSelection} onNavigate={setActiveId} onCallbackTemplate={chooseCallbackTemplate} onTrace={(id) => { setHighlight(id); setSelection([id]); }} onAttach={attachFlow} narrow={compact} onReference={onReference} /> : <ReactFlow connectOnClick zoomOnScroll={false} preventScrolling={false} panOnDrag={!touchMulti} multiSelectionKeyCode={touchEditing ? null : 'Shift'} onNodeClick={(_, node) => { if (touchEditing && touchMulti && !readOnly) setSelection(touchSelection.current.includes(node.id) ? touchSelection.current.filter(id => id !== node.id) : [...touchSelection.current, node.id]); }} nodes={visibleNodes} edges={visibleEdges} nodeTypes={nodeTypes} onMoveEnd={(_, viewport) => { const user = gesture.current; gesture.current = false; mutate((_, g) => { if (g) g.viewport = viewport; }, false, false, user); }} onNodesChange={onNodesChange} onEdgesChange={readOnly ? undefined : onEdgesChange} onConnect={connection => connect(connection)} onReconnect={(edge, connection) => { reconnecting.current = undefined; connect(connection, edge.id); }}
 onReconnectStart={(event, edge, handleType) => { reconnecting.current = { id: edge.id, end: handleType, x: event.clientX, y: event.clientY }; }}
 onReconnectEnd={(event, edge, handleType, state) => {
   // FB-039：从已连接的输入端拖开、又落在没有端口的空白处，就把这条连线删掉（真人反馈的「取消不掉」）。
   // 改接到别的输入端时 onReconnect 已经先跑过，这里不再处理；从输出端拖开落到空白仍保持原样，
   // 那是「顺着输出线拉一个新节点」的既有习惯（见 onConnectEnd）。
   // 只有松手的地方完全没有端口（toHandle 为空）才删这条线：落在不兼容的端口上仍原样放回，
   // 免得一次没拖准就把连好的线弄丢。
   // 注意 handleType 给的是「留在原处那一头」的端口类型：从输入端拖开时它是 'source'。
   const dragged = reconnecting.current; reconnecting.current = undefined;
   if (readOnly || !dragged || dragged.end !== 'source' || dragged.id !== edge.id || state?.isValid || state?.toHandle) return;
   // 只是在端口那一片点了一下（没真拖动）就当没发生，别把线删了。
   const point = 'changedTouches' in event ? event.changedTouches[0] : event;
   if (Math.abs(point.clientX - dragged.x) + Math.abs(point.clientY - dragged.y) < 8) return;
   mutate((_, g) => { if (g) g.edges = g.edges.filter(item => item.id !== dragged.id); });
   setSelectedEdges(previous => previous.filter(id => id !== dragged.id));
 }} onNodeDragStart={() => { history.current.past.push(structuredClone(current.current)); history.current.future = []; }} onEdgeDoubleClick={(event, edge) => { if (!readOnly) { setSearch(''); setMenu({ x: event.clientX, y: event.clientY, source: edge.source, port: edge.sourceHandle ?? undefined, edgeId: edge.id }); } }} onNodeDoubleClick={(_, node) => { if (onReference && (readOnly || sharedSubgraphId(node.data.node))) { const target = referenceTarget(node.data.node); if (target) { onReference(target.kind, target.id); return; } }
 if (readOnly && node.data.node.type === 'comment') { setExpandedGroups(previous => { const next = new Set(previous); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next; }); return; } if (node.data.node.type === 'call') setActiveId(String(node.data.node.config.graphId)); else if (node.data.node.type === 'comment') mutate((_, g) => { const n = g?.nodes.find(n => n.id === node.id); if (n) n.collapsed = !n.collapsed; }, false); }} onConnectEnd={(event, state) => { if (readOnly || state.isValid || !state.fromNode || state.fromHandle?.type !== 'source') return; const point = 'changedTouches' in event ? event.changedTouches[0] : event; setSearch(''); setPanel('nodes'); setMenu({ x: point.clientX, y: point.clientY, source: state.fromNode.id, port: state.fromHandle?.id ?? undefined }); }} onPaneContextMenu={event => { if (readOnly) return; event.preventDefault(); setSearch(''); setMenu({ x: event.clientX, y: event.clientY }); }} nodesDraggable={!readOnly} nodesConnectable={!readOnly} edgesReconnectable={!readOnly} reconnectRadius={14} deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']} minZoom={.15} maxZoom={2} fitView><Background gap={24} color="#d7dfd5" /><Controls showInteractive={false} /><MiniMap pannable style={{ width: compact ? 116 : 172, height: compact ? 80 : 116 }} nodeColor={minimapNodeColor} maskStrokeWidth={1.4} /></ReactFlow>}{!graph && <div className="graph-empty">{tx('workshop.text_1.2')}</div>}{menu && <div className="graph-add-menu" style={{ left: Math.min(menu.x, window.innerWidth - 300), top: Math.min(menu.y, window.innerHeight - 380) }}><div><strong>{menu.source ? tx('workshop.s206') : tx('workshop.s207')}</strong><button onClick={() => setMenu(undefined)}>{tx('workshop.jsx.58')}</button></div><input autoFocus aria-label={tx('workshop.arialabel.26')} value={search} onChange={e => setSearch(e.target.value)} placeholder={tx('workshop.placeholder.8')} /><NodeLibrary items={filteredNodes} search={search} add={add} /></div>}</div>
    {!readOnly && <aside ref={inspectorRef} className={`graph-inspector ${compact && (viewMode === 'flow' || !inspectorOpen) ? 'touch-inspector-hidden' : ''}`}><h3>{tx('workshop.jsx.59')}</h3>{selected ? <><label>{tx('workshopx.9306')}<input value={selected.label ?? ''} placeholder={tx('workshop.placeholder.9')} onChange={e => mutate((_, g) => { g!.nodes.find(n => n.id === selected.id)!.label = e.target.value; }, false)} /></label><label>{tx('workshop.s196')}<textarea value={selected.comment ?? ''} onChange={e => mutate((_, g) => { g!.nodes.find(n => n.id === selected.id)!.comment = e.target.value; }, false)} /></label><NodeConfig node={selected} graph={graph!} document={document} catalog={catalog} ownInlineReserves={ownInlineReserves} change={(key, value) => setConfig(selected.id, key, value)} changeValue={(key, value) => setValue(selected.id, key, value)} />{selected.type === 'comment' && <button onClick={() => mutate((_, g) => { const node = g!.nodes.find(n => n.id === selected.id)!; node.collapsed = !node.collapsed; }, false)}>{selected.collapsed ? tx('workshop.s208') : tx('workshop.s209')}</button>}{editableCallback && callbackTemplates.length > 0 && <label>{tx('subgraph.template_callback')}<select value="" onChange={event => {
      const template = callbackTemplates.find(item => item.id === event.target.value);
      if (!template) return;
      mutate((doc, g) => {
        const node = g?.nodes.find(item => item.id === selected.id);
        if (!node) return;
        node.config.functionId = insertSubgraphTemplate(doc, template).id;
      });
    }}><option value="">{tx('subgraph.template_choose')}</option>{callbackTemplates.map(template => <option key={template.id} value={template.id}>{templateDisplayName(template)}</option>)}</select></label>}<button onClick={removeSelected}>{tx('workshop.jsx.60')}</button></> : <p>{tx('workshop.jsx.61')}</p>}{selection.length > 1 && <><button onClick={() => { const name = prompt(tx('workshop.s210'), tx('workshop.s211')); if (name) mutate((doc, g) => { if (g) setActiveId(extractSubgraph(doc, g, new Set(selection), name)); }); }}>{tx('workshop.jsx.62')}</button><button onClick={() => mutate((_, g) => { if (!g) return; const note = createNode('comment', { x: Math.min(...g.nodes.filter(n => selection.includes(n.id)).map(n => n.position.x)) - 40, y: Math.min(...g.nodes.filter(n => selection.includes(n.id)).map(n => n.position.y)) - 80 }); note.label = tx('workshop.s212'); note.config.text = tx('workshopx.9280', { p0: selection.length }); g.nodes.forEach(n => { if (selection.includes(n.id)) n.group = note.id; }); g.nodes.push(note); })}>{tx('workshop.jsx.63')}</button></>}{graph && <><h4>{tx('workshop.jsx.64')}</h4><input aria-label={tx('workshop.arialabel.27')} placeholder={tx('workshop.placeholder.10')} onChange={e => setSearch(e.target.value)} />{search && graph.nodes.filter(n => `${n.label ?? ''} ${n.type} ${JSON.stringify(n.config)}`.includes(search)).slice(0, 15).map(n => <button key={n.id} onClick={() => goTo(n.id)}>{n.label || n.type}</button>)}</>}</aside>}
    {exportOpen && <GraphSnapshotDialog title={tx('workshop.jsx.52')} items={graphChoices(document)} initialIds={graph ? [graph.id] : []} actions={[
      ...(onSaveTemplates ? [{ label: tx('subgraph.save_to_workshop'), run: (ids: string[]) => onSaveTemplates(selectedTemplates(ids)) }] : []),
      { label: tx('subgraph.export_file'), run: ids => downloadGraphFile({ kind: 'subgraphs', name: templateSourceName, templates: selectedTemplates(ids) }) },
      { label: tx('subgraph.export_snapshot'), requireAll: true, run: () => downloadGraphFile({ kind: 'snapshot', name: definition.name, sourceName: templateSourceName, document: current.current }) },
    ]} close={() => setExportOpen(false)} />}
    {graphFile && <GraphSnapshotDialog title={tx(graphFile.kind === 'snapshot' ? 'subgraph.snapshot_title' : 'subgraph.import_title')} items={fileGraphChoices(graphFile)}
      notes={graphFile.kind === 'snapshot' ? [
        tx('subgraph.snapshot_contents', { name: graphFile.name, graphs: graphFile.document.graphs.length, variables: graphFile.document.variables.length, records: graphFile.document.records.length }),
        tx('subgraph.snapshot_destination', { name: definition.name, graphs: document.graphs.length }), tx('subgraph.snapshot_replace_hint'),
        ...(snapshotSharesLibrary ? [tx('subgraph.snapshot_shared_hint')] : []),
      ] : []} actions={fileActions(graphFile)} close={() => setGraphFile(undefined)} />}
    <footer className="graph-diagnostics">{compiled.diagnostics.some(d => d.severity === "error") && <p role="alert">{compiled.diagnostics.find(d => d.severity === "error")?.message}</p>}<strong>{compiled.diagnostics.filter(d => d.severity === 'error').length ? tx('workshop.value_6.3') : tx('workshop.value_7.3')}</strong><span>{tx('workshop.jsxp.5', { p0: tp(graph?.nodes.length ?? 0), p1: tp(graph?.edges.length ?? 0) })}</span>{message && <p role="alert">{message}</p>}{compiled.diagnostics.map((d, i) => <button key={i} className={d.severity} onClick={() => { if (d.graphId) setActiveId(d.graphId); goTo(d.nodeId); }}>{d.severity === 'error' ? tx('workshop.value_8.3') : tx('workshop.value_9.3')}：{d.message}</button>)}</footer>
  </section>;
});
