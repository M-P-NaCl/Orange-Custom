import type { Definition, Expr, Statement } from '../types';
import { t } from '../text';
import { passiveProgram } from '../effectRoots';
import type { EffectGraph, EffectGraphDocument, GraphNode } from './types';
import { HOOK_LABELS } from '../labels';

/** Deterministic IDs and positions make repeated read-only upgrades stable. */
export function migrateLegacyEffects(definition: Definition): { document: EffectGraphDocument; report: string[] } {
  if (definition.effectGraph) return { document: structuredClone(definition.effectGraph), report: [] };
  const document: EffectGraphDocument = { version: 2, graphs: [], variables: [], records: [] };
  let sequence = 0;
  const used = new Set<string>();
  function id(suggestion?: string) { let value = suggestion; while (!value || used.has(value)) value = `m-${++sequence}`; used.add(value); return value; }
  function makeGraph(kind: 'event' | 'passive', name: string, hook?: EffectGraph['hook']): EffectGraph {
    const graph: EffectGraph = { id: id(), kind, name, hook, nodes: [], edges: [], inputs: [], outputs: [] };
    graph.nodes.push({ id: id(), type: 'entry', config: {}, values: {}, position: { x: 20, y: 80 } });
    document.graphs.push(graph); return graph;
  }
  function connect(graph: EffectGraph, source: string, sourcePort: string, target: string, targetPort: string, kind: 'exec' | 'data') {
    graph.edges.push({ id: id(), source, sourcePort, target, targetPort, kind });
  }
  function convert(value: Expr | Statement, graph: EffectGraph, x: number, y: number): GraphNode {
    if (value.op === 'graph') throw new Error(t('engine.plain_70'));
    const node: GraphNode = { id: id(value.id), type: `legacy:${value.op}`, config: {}, values: {}, position: { x, y } };
    graph.nodes.push(node);
    for (const [key, child] of Object.entries(value)) {
      if (key === 'id' || key === 'op') continue;
      if (['body', 'then', 'else'].includes(key) && Array.isArray(child)) {
        chain(child as Statement[], graph, node.id, key, x + 300, y + (key === 'else' ? 380 : 160));
      } else if (key === 'items' && Array.isArray(child)) {
        node.config.count = child.length;
        child.forEach((item, i) => { const n = convert(item as Expr, graph, x - 280, y + i * 120); connect(graph, n.id, 'value', node.id, `item${i}`, 'data'); });
      } else if (child && typeof child === 'object' && 'op' in child) {
        const n = convert(child as Expr, graph, x - 280, y + 120 * Object.keys(node.config).length);
        connect(graph, n.id, 'value', node.id, key, 'data');
      } else node.config[key] = child;
    }
    return node;
  }
  function chain(body: Statement[], graph: EffectGraph, previous: string, output: string, x: number, y: number) {
    for (const statement of body) {
      const node = convert(statement, graph, x, y);
      connect(graph, previous, output, node.id, 'in', 'exec');
      previous = node.id; output = 'next'; x += 320;
    }
    return previous;
  }
  for (const script of definition.scripts) {
    let graph = document.graphs.find(g => g.hook === script.event);
    if (!graph) graph = makeGraph('event', HOOK_LABELS[script.event], script.event);
    const tail = graph.nodes.find(n => n.config.migrationTail === true) ?? graph.nodes[0];
    delete tail.config.migrationTail;
    let previous = tail.id;
    if (script.turnScope && script.turnScope !== 'all') {
      const gate: GraphNode = { id: id(script.id), type: 'legacy:scope', config: { turnScope: script.turnScope }, values: {}, position: { x: graph.nodes.length * 150, y: 80 } };
      graph.nodes.push(gate); connect(graph, previous, 'next', gate.id, 'in', 'exec');
      chain(script.body, graph, gate.id, 'body', gate.position.x + 300, 240);
      previous = gate.id;
    } else previous = chain(script.body, graph, previous, 'next', graph.nodes.length * 150 + 200, 80);
    graph.nodes.find(n => n.id === previous)!.config.migrationTail = true;
  }
  const passive = passiveProgram(definition);
  // text-allow：这里的「常驻生效」是要**存进作品数据**里的图名（作者内容），不是运行时提示，
  // 词条化会让老作品的种子升级对不上名字（房间种子升级单测实测会红），所以保持字面量。
  if (passive) { const graph = makeGraph('passive', t('engine.s105')); chain(passive.body, graph, graph.nodes[0].id, 'next', 320, 80); } // text-allow
  for (const graph of document.graphs) for (const node of graph.nodes) delete node.config.migrationTail;
  // text-allow：报告句整行带插值，且「和常驻效果」这个片段是否要独立成词条，等界面层做完一起定。
  return { document, report: [`已转换 ${definition.scripts.length} 个事件入口${passive ? '和常驻效果' : ''}，保留旧版求值语义。`] }; // text-allow
}

export function legacyExpression(graph: EffectGraph, node: GraphNode, budget = { remaining: 10000 }, depth = 0): Expr {
  if (--budget.remaining < 0 || depth > 64) throw new Error(t('engine.plain_71'));
  if (!node.type.startsWith('legacy:')) throw new Error(t('engine.plain_72'));
  const expression = { ...node.config, op: node.type.slice(7), id: node.id } as unknown as Expr;
  delete (expression as unknown as Record<string, unknown>).count;
  if (expression.op === 'list') expression.items = Array.from({ length: Number(node.config.count ?? 0) }, (_, i) => input(`item${i}`));
  else for (const edge of graph.edges.filter(e => e.kind === 'data' && e.target === node.id)) (expression as unknown as Record<string, unknown>)[edge.targetPort] = input(edge.targetPort);
  for (const [key, value] of Object.entries(node.values)) (expression as unknown as Record<string, unknown>)[key] = { op: 'literal', value };
  return expression;
  function input(key: string): Expr {
    const edge = graph.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === key);
    if (!edge) return { op: 'literal', value: node.values[key] ?? 0 };
    return legacyExpression(graph, graph.nodes.find(n => n.id === edge.source)!, budget, depth + 1);
  }
}

export function lowerLegacyGraph(graph: EffectGraph): { scripts: Definition['scripts']; passive?: Definition['passiveEffect'] } | undefined {
  if (graph.nodes.some(n => !n.type.startsWith('legacy:') && !['entry', 'comment'].includes(n.type))) return;
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const target = (id: string, port: string) => graph.edges.find(e => e.kind === 'exec' && e.source === id && e.sourcePort === port)?.target;
  const body = (start: string | undefined, visited = new Set<string>()): Statement[] => {
    const result: Statement[] = []; let cursor = start;
    while (cursor) {
      if (visited.has(cursor)) throw new Error(t('engine.plain_73')); visited.add(cursor);
      const node = nodes.get(cursor)!;
      const statement = legacyExpression(graph, node) as unknown as Statement;
      if (statement.op === 'if') { statement.then = body(target(node.id, 'then'), new Set(visited)); statement.else = body(target(node.id, 'else'), new Set(visited)); }
      if (statement.op === 'repeat' || statement.op === 'while' || statement.op === 'forEach') statement.body = body(target(node.id, 'body'), new Set(visited));
      result.push(statement); cursor = target(cursor, 'next');
    }
    return result;
  };
  const entry = graph.nodes.find(n => n.type === 'entry'); if (!entry) return;
  if (graph.kind === 'passive') return { scripts: [], passive: { body: body(target(entry.id, 'next')), id: graph.id } };
  if (graph.kind !== 'event' || !graph.hook) return;
  const scripts: Definition['scripts'] = []; let cursor = target(entry.id, 'next'); const visited = new Set<string>();
  while (cursor) {
    if (visited.has(cursor)) throw new Error(t('engine.plain_73')); visited.add(cursor);
    const node = nodes.get(cursor)!;
    if (node.type === 'legacy:scope') {
      scripts.push({ event: graph.hook, turnScope: node.config.turnScope as 'self' | 'others', body: body(target(node.id, 'body')), id: node.id });
    } else {
      const section = { ...graph, edges: graph.edges.filter(e => !(e.source === node.id && e.sourcePort === 'next')) };
      const single = legacyExpression(section, node) as unknown as Statement;
      if (single.op === 'if') { single.then = body(target(node.id, 'then')); single.else = body(target(node.id, 'else')); }
      if (single.op === 'repeat' || single.op === 'while' || single.op === 'forEach') single.body = body(target(node.id, 'body'));
      const previous = scripts.at(-1);
      if (previous && !previous.turnScope) previous.body.push(single); else scripts.push({ event: graph.hook, body: [single], id: graph.id });
    }
    cursor = target(node.id, 'next');
  }
  if (!scripts.length) scripts.push({ event: graph.hook, body: [], id: graph.id });
  return { scripts };
}

export function remapGraphReferences(document: EffectGraphDocument, contentIds: Map<string, string>) {
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    const object = value as Record<string, unknown>;
    if (object.$ref && typeof object.id === 'string') object.id = contentIds.get(object.id) ?? object.id;
    for (const key of ['reserveId', 'cardId']) if (typeof object[key] === 'string') object[key] = contentIds.get(object[key] as string) ?? object[key];
    for (const child of Object.values(object)) visit(child);
  };
  visit(document);
}
