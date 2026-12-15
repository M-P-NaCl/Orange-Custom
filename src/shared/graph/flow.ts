import { nodeDefinitions, nodeDefinition, outputType } from './registry';
import { assignable, requiredType, graphId, type EffectGraphDocument, type EffectGraph, type GraphNode, type NodeDefinition, type TypeDescriptor } from './types';
import { tx } from '../text';

/**
 * 流程视图的纯模型（DEV-195）：几何画布之外的第二套编写界面，共用同一份 `EffectGraphDocument`。
 * 执行结构在编译器那一头本来就是一棵树——每个执行节点只归一个执行区域、执行出口禁止回环
 * （见 compiler.ts 的 `owners`／`visiting`）——所以「节点链＋分支小节」能忠实表达整张执行图，
 * 不丢结构。这里只出数据与重接规则，不碰 React；端口、配置与坏配置提示全部经注册表现算
 * （safeSpec 与 workshop/nodePresentation 同一兜底口径），注册表日后加节点，流程视图不用改一行。
 */

/** 插入锚点：接在「nodeId 的 portId 这个执行出口」之后（有后继就插进中间，没有就挂成尾巴）。 */
export interface FlowAnchor { nodeId: string; portId: string }

export interface FlowRow {
  node: GraphNode;
  /** 这颗节点已经在别的小节里显示过（草稿期的汇合；编译器照旧报区域冲突，模型只保证不崩）。 */
  duplicate: boolean;
  /** 喂进这颗节点「in」口的执行线（UI 显示「接自 …」；汇合时可能不止一条）。 */
  execInputs: { nodeId: string; portId: string }[];
  /** 这颗节点自己的执行出口开出的分支小节（按端口顺序；「next」是链的延续，不算小节）。 */
  branches: FlowBranch[];
  /**
   * DEV-202：喂进这颗节点数据输入口的**纯计算节点**（不在执行树里、没有执行口）——
   * UI 把它们就地展开在这行下面的「数据来源」小节里（默认收起），不再沉在底部游离区。
   * 只展开直接来源一层：计算节点的计算节点仍走 ← 芯片跳转，数据环因此不会无限递归。
   */
  sources: GraphNode[];
}

export interface FlowBranch {
  portId: string;
  portLabel: string;
  /** 这个出口有没有接执行线；没接的出口在 UI 里给一颗「接一段…」。 */
  connected: boolean;
  rows: FlowRow[];
}

export interface FlowModel {
  rows: FlowRow[];
  /** 走不到执行线的节点（注释、只挂数据的纯节点等）——照样可编辑，UI 分区显示。 */
  loose: { node: GraphNode; isComment: boolean }[];
}

export interface FlowSourceCandidate { nodeId: string; portId: string; portLabel: string; label: string; type: TypeDescriptor }

/** 与 nodePresentation 同一兜底：坏配置也给出基线端口与一行提示，不让整条链崩掉。 */
function safeSpec(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument): { spec: NodeDefinition; issue?: string } {
  try { return { spec: nodeDefinition(node, graph, document) }; }
  catch (error) {
    const base = nodeDefinitions.find(definition => definition.type === node.type);
    const spec: NodeDefinition = base ? structuredClone(base) : { type: node.type, label: node.type, category: tx('workshop.plain_32'), description: tx('workshop.plain_33'), mode: 'pure', passive: false, inputs: [], outputs: [] };
    return { spec, issue: error instanceof Error ? error.message : tx('workshop.plain_34') };
  }
}

function execInputsOf(graph: EffectGraph, nodeId: string): { nodeId: string; portId: string }[] {
  return graph.edges.filter(edge => edge.kind === 'exec' && edge.target === nodeId && edge.targetPort === 'in').map(edge => ({ nodeId: edge.source, portId: edge.sourcePort }));
}

/** 从入口沿执行线线性化；控制节点的每个非「next」执行出口开一个小节，「next」接回本链延续。 */
export function flowModel(graph: EffectGraph, document: EffectGraphDocument): FlowModel {
  const shown = new Set<string>();
  const walkChain = (startId: string | undefined): FlowRow[] => {
    const rows: FlowRow[] = [];
    const guard = new Set<string>();
    let current = startId;
    while (current) {
      const node = graph.nodes.find(candidate => candidate.id === current);
      if (!node || guard.has(node.id)) break;
      guard.add(node.id);
      if (shown.has(node.id)) { rows.push({ node, duplicate: true, execInputs: execInputsOf(graph, node.id), branches: [], sources: [] }); break; }
      shown.add(node.id);
      const { spec } = safeSpec(node, graph, document);
      const branches: FlowBranch[] = spec.outputs
        .filter(port => port.type.kind === 'exec' && port.id !== 'next')
        .map(port => {
          const edge = graph.edges.find(candidate => candidate.kind === 'exec' && candidate.source === node.id && candidate.sourcePort === port.id);
          return { portId: port.id, portLabel: port.label, connected: !!edge, rows: edge ? walkChain(edge.target) : [] };
        });
      rows.push({ node, duplicate: false, execInputs: execInputsOf(graph, node.id), branches, sources: [] });
      current = graph.edges.find(candidate => candidate.kind === 'exec' && candidate.source === node.id && candidate.sourcePort === 'next')?.target;
    }
    return rows;
  };
  const entry = graph.nodes.find(node => node.type === 'entry');
  const head = entry?.id ?? graph.nodes.find(node => !graph.edges.some(edge => edge.kind === 'exec' && edge.target === node.id && edge.targetPort === 'in'))?.id;
  const rows = walkChain(head);
  // DEV-202：就地展开的候选＝喂进某颗流程行数据口的纯计算节点（不在执行树里、没有执行 in／next 口、不是注释）。
  const rowIds = new Set<string>();
  const collect = (list: FlowRow[]) => list.forEach(row => { rowIds.add(row.node.id); collect(row.branches.flatMap(branch => branch.rows)); });
  collect(rows);
  const feeders = graph.nodes.filter(node => {
    if (rowIds.has(node.id) || node.type === 'comment') return false;
    const { spec } = safeSpec(node, graph, document);
    if (spec.inputs.some(port => port.type.kind === 'exec') || spec.outputs.some(port => port.type.kind === 'exec')) return false;
    return graph.edges.some(edge => edge.kind === 'data' && edge.source === node.id && rowIds.has(edge.target));
  });
  const assignSources = (list: FlowRow[]) => list.forEach(row => {
    row.sources = feeders.filter(feeder => graph.edges.some(edge => edge.kind === 'data' && edge.source === feeder.id && edge.target === row.node.id));
    row.branches.forEach(branch => assignSources(branch.rows));
  });
  assignSources(rows);
  const inlineIds = new Set(feeders.map(node => node.id));
  const loose = graph.nodes.filter(node => !shown.has(node.id) && !inlineIds.has(node.id)).map(node => ({ node, isComment: node.type === 'comment' }));
  return { rows, loose };
}

/** 这颗节点能不能往这个方向移：入口是执行线的根，不参与移动；段首不能上移、尾巴不能下移。 */
export function flowCanMove(graph: EffectGraph, nodeId: string, direction: 'up' | 'down'): boolean {
  const node = graph.nodes.find(candidate => candidate.id === nodeId);
  if (!node || node.type === 'entry') return false;
  const inEdge = graph.edges.find(edge => edge.kind === 'exec' && edge.target === nodeId && edge.targetPort === 'in');
  if (direction === 'down') return !!inEdge && !!graph.edges.find(edge => edge.kind === 'exec' && edge.source === nodeId && edge.sourcePort === 'next');
  if (!inEdge) return false;
  const sibling = graph.nodes.find(node => node.id === inEdge!.source);
  return !!sibling && sibling.type !== 'entry';
}

/**
 * 把新节点接进锚点之后：有后继就插进中间，没有就挂成尾巴。执行线之外的东西（位置）一概不碰。节点不在图里时先入图。
 * DEV-197：只接**真实存在**的端口——纯计算节点没有执行 in／next 口，硬接会留下两条「端口不存在」的坏线；
 * 没有 in 口的节点（纯节点）不接线、直接进游离区；只有 in 口没有 next 口的节点（return）接进来就到此为止，不替后继回钩。
 */
export function flowInsertAfter(graph: EffectGraph, document: EffectGraphDocument, anchor: FlowAnchor, node: GraphNode): void {
  if (!graph.nodes.some(candidate => candidate.id === node.id)) graph.nodes.push(node);
  // DEV-202：锚点出口也得**真实存在**——挂在纯节点（没有 next 口）或 return（没有执行出口）上的锚点接不了线，
  // 硬接会留下「端口不存在」的坏线；这两种锚点下新节点直接进游离区。
  const anchorNode = graph.nodes.find(candidate => candidate.id === anchor.nodeId);
  if (anchorNode) {
    const { spec: anchorSpec } = safeSpec(anchorNode, graph, document);
    if (!anchorSpec.outputs.some(port => port.type.kind === 'exec' && port.id === anchor.portId)) return;
  }
  const edge = graph.edges.find(candidate => candidate.kind === 'exec' && candidate.source === anchor.nodeId && candidate.sourcePort === anchor.portId);
  const { spec } = safeSpec(node, graph, document);
  const hasIn = spec.inputs.some(port => port.type.kind === 'exec' && port.id === 'in');
  const hasNext = spec.outputs.some(port => port.type.kind === 'exec' && port.id === 'next');
  if (!hasIn) return;
  graph.edges = graph.edges.filter(candidate => candidate.id !== edge?.id);
  graph.edges.push({ id: graphId('e'), source: anchor.nodeId, sourcePort: anchor.portId, target: node.id, targetPort: 'in', kind: 'exec' });
  if (edge && hasNext) graph.edges.push({ id: graphId('e'), source: node.id, sourcePort: 'next', target: edge.target, targetPort: 'in', kind: 'exec' });
}

/** 同一链段内交换相邻两颗节点：前驱→新上游、新上游的「next」→本节点、本节点的「next」→原后继。分支小节跟着节点走，不跟着位置走。 */
export function flowMove(graph: EffectGraph, nodeId: string, direction: 'up' | 'down'): void {
  const node = graph.nodes.find(candidate => candidate.id === nodeId);
  if (!node || !flowCanMove(graph, nodeId, direction)) return;
  const inEdge = graph.edges.find(edge => edge.kind === 'exec' && edge.target === nodeId && edge.targetPort === 'in')!;
  if (direction === 'down') {
    const outEdge = graph.edges.find(edge => edge.kind === 'exec' && edge.source === nodeId && edge.sourcePort === 'next')!;
    const sibling = graph.nodes.find(candidate => candidate.id === outEdge.target)!;
    const sibOut = graph.edges.find(edge => edge.kind === 'exec' && edge.source === sibling.id && edge.sourcePort === 'next');
    graph.edges = graph.edges.filter(edge => edge.id !== inEdge.id && edge.id !== outEdge.id && edge.id !== sibOut?.id);
    graph.edges.push(
      { id: graphId('e'), source: inEdge.source, sourcePort: inEdge.sourcePort, target: sibling.id, targetPort: 'in', kind: 'exec' },
      { id: graphId('e'), source: sibling.id, sourcePort: 'next', target: nodeId, targetPort: 'in', kind: 'exec' },
    );
    if (sibOut) graph.edges.push({ id: graphId('e'), source: nodeId, sourcePort: 'next', target: sibOut.target, targetPort: 'in', kind: 'exec' });
  } else {
    const sibling = graph.nodes.find(candidate => candidate.id === inEdge.source)!;
    const sibIn = graph.edges.find(edge => edge.kind === 'exec' && edge.target === sibling.id && edge.targetPort === 'in');
    const outEdge = graph.edges.find(edge => edge.kind === 'exec' && edge.source === nodeId && edge.sourcePort === 'next');
    graph.edges = graph.edges.filter(edge => edge.id !== inEdge.id && edge.id !== sibIn?.id && edge.id !== outEdge?.id);
    // 新顺序 G → N → P → S：N 的「next」接 P 的「in」；P 的原后继（N 的原后继）改由 P 的「next」接上。
    graph.edges.push({ id: graphId('e'), source: nodeId, sourcePort: 'next', target: sibling.id, targetPort: 'in', kind: 'exec' });
    if (sibIn) graph.edges.push({ id: graphId('e'), source: sibIn.source, sourcePort: sibIn.sourcePort, target: nodeId, targetPort: 'in', kind: 'exec' });
    if (outEdge) graph.edges.push({ id: graphId('e'), source: sibling.id, sourcePort: 'next', target: outEdge.target, targetPort: 'in', kind: 'exec' });
  }
}

export function flowRemoveNode(graph: EffectGraph, nodeId: string): void {
  graph.nodes = graph.nodes.filter(node => node.id !== nodeId);
  graph.edges = graph.edges.filter(edge => edge.source !== nodeId && edge.target !== nodeId);
}

/** 断开一条数据线：输入口回落到内联控件（与画布上删掉那条线同一结果）。 */
export function flowDisconnect(graph: EffectGraph, nodeId: string, portId: string): void {
  graph.edges = graph.edges.filter(edge => !(edge.kind === 'data' && edge.target === nodeId && edge.targetPort === portId));
}

/**
 * 未接线输入口的兼容来源候选，与 connectGraphPorts 同一条口径：
 * 类型 assignable 或 finite 适配（number→finite）才算；「属性」节点只收对象／记录；可接可选值（自动插 unwrap）。
 * 执行出口不进候选（执行连线在流程视图里由插入／移动表达）。
 */
export function flowSources(graph: EffectGraph, document: EffectGraphDocument, targetId: string, targetPortId: string): FlowSourceCandidate[] {
  const target = graph.nodes.find(node => node.id === targetId);
  if (!target) return [];
  const to = safeSpec(target, graph, document).spec.inputs.find(port => port.id === targetPortId && port.type.kind !== 'exec');
  if (!to) return [];
  const legacyEdge = target.type.startsWith('legacy:');
  const candidates: FlowSourceCandidate[] = [];
  for (const source of graph.nodes) {
    if (source.id === target.id) continue;
    const { spec } = safeSpec(source, graph, document);
    for (const port of spec.outputs) {
      if (port.type.kind === 'exec') continue;
      let type: TypeDescriptor;
      try { type = outputType(source, port.id, graph, document); } catch { continue; }
      const finiteAdapter = !legacyEdge && !source.type.startsWith('legacy:') && to.type.kind === 'finite' && requiredType(type).kind === 'number';
      if (!legacyEdge && !source.type.startsWith('legacy:') && !assignable(type, to.type) && !finiteAdapter) continue;
      if (target.type === 'properties' && !['object', 'record'].includes(requiredType(type).kind)) continue;
      candidates.push({ nodeId: source.id, portId: port.id, portLabel: port.label, label: `${source.label || spec.label} › ${port.label}`, type });
    }
  }
  return candidates;
}