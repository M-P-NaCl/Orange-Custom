import { runConvenience, type ConvenienceHost } from './graphConvenience';
import { t } from '../shared/text';
import { CHOICE_SKIP_VALUE, type Definition, type EffectContext, type Expr, type GameState, type Statement, type Value } from '../shared/types';
import type { EffectGraph, EffectGraphDocument, GraphNode, ObjectKind } from '../shared/graph/types';
import { constantDefault, constantType, isReference } from '../shared/graph/types';
import { nodeDefinition } from '../shared/graph/registry';
import { validValue } from '../shared/graph/compiler';
import { resolveSubgraph, sharedSubgraphId, subgraphSignature } from '../shared/graph/sharedSubgraphs';
import { isInfinite, asNumber, storeNumber } from '../shared/effectValues';
import { findCard, lookupObject, objectProperty, ref } from './graphObjects';

export interface GraphTraceData { definitionId: string; graphId: string; nodeId: string; callPath: string[]; inputs?: Record<string, Value>; outputs?: Record<string, Value> }
export interface GraphHost {
  state: GameState; context: EffectContext; definition: Definition; passive: boolean;
  /** FB-020：解析卡片实例；出牌瞬间已离开手牌的在途实例也要能解析（缺省回落全局查找）。 */
  findCard?(state: GameState, id: string): ReturnType<typeof findCard>;
  tick(node: GraphNode, graph: EffectGraph, variables: Record<string, Value>, data: GraphTraceData): void;
  evaluate(expression: Expr, vars: Record<string, Value>): Value;
  execute(statement: Statement, vars: Record<string, Value>): void;
  operation(op: string, inputs: Record<string, Value>, config: Record<string, unknown>, vars: Record<string, Value>, id: string): Value;
}
const literal = (value: Value): Expr => ({ op: 'literal', value });
const number = (value: Value) => { if (isInfinite(value)) return asNumber(value); if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(t('engine.graph_value_not_number')); return value; };
const list = (value: Value) => { if (!Array.isArray(value) || value.length > 256) throw new Error(t('engine.graph_list_too_long')); return value; };
const equal = (a: Value, b: Value) => JSON.stringify(a) === JSON.stringify(b);
function temporary(value: Value): boolean {
  if (Array.isArray(value)) return value.some(temporary);
  if (isReference(value)) return value.$ref === 'event' || value.$ref === 'battle';
  return !!value && typeof value === 'object' && '$record' in value && Object.values(value.fields).some(temporary);
}

export function executeGraph(rootDocument: EffectGraphDocument, graphId: string, host: GraphHost, sharedLegacyVars: Record<string, Value> = {}, rootParameters: Record<string, Value> = {}) {
  const locateCard = (state: GameState, id: string) => host.findCard?.(state, id) ?? findCard(state, id);
  function call(document: EffectGraphDocument, definitionId: string, id: string, parameters: Record<string, Value>, path: string[], legacyVars: Record<string, Value>): Record<string, Value> {
    const frame = `${definitionId}/${id}`;
    if (path.length > 32 || path.includes(frame)) throw new Error(t('engine.graph_recursion_limit'));
    const graph = document.graphs.find(g => g.id === id); if (!graph) throw new Error(t('engine.graph_subgraph_missing'));
    const currentGraph = graph;
    for (const port of graph.inputs) if (!Object.hasOwn(parameters, port.id) || !validValue(parameters[port.id], port.type, document)) throw new Error(t('enginegraph.11131', { p0: port.label }));
    const callPath = [...path, frame], nodes = new Map(graph.nodes.map(n => [n.id, n]));
    const targets = new Map<GraphNode, ReturnType<typeof resolveSubgraph>>();
    function sharedTarget(node: GraphNode) {
      if (!sharedSubgraphId(node)) return undefined;
      let target = targets.get(node);
      if (!target) { target = resolveSubgraph(host.state.catalog, node); targets.set(node, target); }
      return target;
    }
    function targetSpec(node: GraphNode) {
      const target = sharedTarget(node);
      return nodeDefinition(target ? { ...node, config: { ...node.config, subgraphSignature: subgraphSignature(target.graph, target.work.name) } } : node, currentGraph, document);
    }
    function invoke(node: GraphNode, localId: string, values: Record<string, Value>) {
      const target = sharedTarget(node);
      return target
        ? call(target.work.effectGraph, target.work.id, target.graph.id, values, callPath, Object.create(null))
        : call(document, definitionId, localId, values, callPath, Object.create(null));
    }
    function evaluateCallback(node: GraphNode, localId: string, value: Value) {
      const fn = sharedTarget(node)?.graph ?? document.graphs.find(item => item.id === localId);
      if (!fn || fn.kind !== 'function' || fn.inputs.length !== 1 || fn.outputs.length !== 1) throw new Error(t('engine.graph_list_query_signature_invalid'));
      return invoke(node, localId, { [fn.inputs[0].id]: value })[fn.outputs[0].id];
    }
    const locals: Record<string, Value> = Object.create(null), produced = new Map<string, Record<string, Value>>();
    for (const variable of document.variables.filter(v => v.scope === 'local')) locals[variable.id] = structuredClone(variable.default);
    const entry = graph.nodes.find(n => n.type === 'entry'); if (!entry) throw new Error(t('engine.graph_entry_missing'));
    const entryValues = { ...parameters };
    if (graph.kind === 'event' || graph.kind === 'passive') {
      entryValues.self = lookupObject(host.state, 'unit', host.context.self, host.context); entryValues.game = ref('game', host.state.id);
      if (graph.kind === 'event') {
        entryValues.event = ref('event', '__event');
        for (const port of nodeDefinition(entry, graph, document).outputs.filter(p => !['next', 'self', 'game', 'event'].includes(p.id))) entryValues[port.id] = objectProperty(host.state, entryValues.event, port.id, host.context, false, locateCard);
      }
    }
    produced.set(entry.id, entryValues);
    const next = (node: GraphNode, port = 'next') => graph.edges.find(e => e.kind === 'exec' && e.source === node.id && e.sourcePort === port)?.target;
    const tick = (node: GraphNode, inputs?: Record<string, Value>, outputs?: Record<string, Value>) => {
      const variables = { ...legacyVars, ...locals };
      for (const variable of document.variables.filter(v => v.scope !== 'local')) {
        const card = variable.scope === 'card' && host.context.cardInstanceId ? locateCard(host.state, host.context.cardInstanceId)?.card : null;
        const store = card ? card.memory : host.context.reserveInstanceId ? host.state.reserves?.find(r => r.id === host.context.reserveInstanceId)?.memory : host.state.memory[`${host.definition.id}:${host.context.self}`];
        variables[variable.id] = structuredClone(store && Object.hasOwn(store, variable.id) ? store[variable.id] : variable.default);
      }
      host.tick(node, currentGraph, variables, { definitionId, graphId: id, nodeId: node.id, callPath, inputs, outputs });
    };
    function memory(variableId: string, write = false) {
      const variable = document.variables.find(v => v.id === variableId); if (!variable) throw new Error(t('engine.graph_variable_missing'));
      if (variable.scope === 'local') return { store: locals, variable };
      // FB-020：scope 'card' 的变量读写卡片实例随行的记录。
      if (variable.scope === 'card') {
        if (!host.context.cardInstanceId) throw new Error(t('engine.graph_card_variable_needs_instance'));
        const found = locateCard(host.state, host.context.cardInstanceId);
        if (!found) throw new Error(t('engine.graph_card_instance_gone'));
        return { store: found.card.memory ??= Object.create(null), variable };
      }
      if (host.context.reserveInstanceId) {
        const reserve = host.state.reserves?.find(r => r.id === host.context.reserveInstanceId);
        if (!reserve) throw new Error(t('engine.graph_reserve_instance_gone'));
        return { store: reserve.memory ?? (write ? reserve.memory = Object.create(null) : Object.create(null)), variable };
      }
      if (variable.scope === 'reserve') throw new Error(t('engine.graph_no_current_reserve'));
      const key = `${host.definition.id}:${host.context.self}`;
      return { store: host.state.memory[key] ?? (write ? host.state.memory[key] = Object.create(null) : Object.create(null)), variable };
    }
    function convenience(node: GraphNode, values: Record<string, Value>) {
      const spec = targetSpec(node);
      const adapter: ConvenienceHost = {
        state: host.state, context: host.context, passive: host.passive, tick: () => tick(node),
        random: (min, max) => number(host.evaluate({ op: 'random', min: literal(min), max: literal(max) }, legacyVars)),
        roll: target => host.evaluate({ op: 'rollDie', target: literal(isReference(target) ? target.id : target) }, legacyVars),
        // 真人 2026-12-15：「选择唯一或询问玩家」也带「操作者」输入——多项那一路把这位玩家交给
        // choose 语句当选择者；没接（空值）照旧由效果拥有者选择。
        choose: (options, label, operator) => { const temp: Record<string, Value> = {}; host.execute({ op: 'choose', name: '__answer', label, options: literal(options), ...(operator === null || operator === undefined ? {} : { operator: literal(isReference(operator) ? operator.id : operator) }), id: node.id }, temp); return temp.__answer; },
        predicate: (id, value) => evaluateCallback(node, id, value),
        readVariable: id => { const { store, variable } = memory(id); return structuredClone(Object.hasOwn(store, id) ? store[id] : variable.default); },
        writeVariable: (id, value) => { const { store, variable } = memory(id, true); if ((host.passive || currentGraph.kind === 'function') && variable.scope !== 'local') throw new Error(t('engine.graph_readonly_write_denied')); if (variable.scope === 'card' && !Object.hasOwn(store, id) && Object.keys(store).length >= 64) throw new Error(t('engine.graph_card_memory_too_many')); if (!validValue(value, variable.type, document)) throw new Error(t('engine.graph_variable_type_mismatch')); store[id] = structuredClone(value); },
      };
      return runConvenience({ ...node, config: { ...spec.config, ...node.config } }, values, adapter);
    }
    function input(node: GraphNode, portId: string, cache: Map<string, Record<string, Value>>): Value {
      const edge = graph!.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === portId);
      if (edge) { const value = data(edge.source, edge.sourcePort, cache); const port = targetSpec(node).inputs.find(p => p.id === portId); if (value === null && port && !['optional', 'any', 'music'].includes(port.type.kind)) throw new Error(t('enginegraph.11132', { p0: port.label })); return value; }
      const value = Object.hasOwn(node.values, portId) ? node.values[portId] : targetSpec(node).inputs.find(p => p.id === portId)?.default;
      if (value === undefined) throw new Error(t('enginegraph.11133', { p0: portId }));
      return structuredClone(value);
    }
    function legacyExpr(node: GraphNode, cache: Map<string, Record<string, Value>>): Expr {
      const op = node.type.slice(7);
      const result: Record<string, unknown> = { ...node.config, op, id: node.id };
      delete result.count;
      for (const edge of graph!.edges.filter(e => e.kind === 'data' && e.target === node.id)) {
        const source = nodes.get(edge.source)!;
        const expression = source.type.startsWith('legacy:') ? legacyExpr(source, cache) : literal(data(source.id, edge.sourcePort, cache));
        if (op === 'list') { (result.items ??= []); (result.items as Expr[])[Number(edge.targetPort.slice(4))] = expression; }
        else result[edge.targetPort] = expression;
      }
      if (op === 'list') result.items ??= [];
      for (const [key, value] of Object.entries(node.values)) result[key] = literal(value);
      return result as unknown as Expr;
    }
    function data(nodeId: string, portId: string, cache: Map<string, Record<string, Value>>): Value {
      const node = nodes.get(nodeId); if (!node) throw new Error(t('engine.graph_data_node_missing'));
      const ready = produced.get(nodeId);
      if (ready) { if (!Object.hasOwn(ready, portId)) throw new Error(t('engine.graph_subgraph_output_missing')); return ready[portId]; }
      if (node.type === 'properties') {
        const values = cache.get(nodeId) ?? {};
        if (Object.hasOwn(values, portId)) return values[portId];
        tick(node);
        if (!nodeDefinition(node, currentGraph, document).outputs.some(p => p.id === portId)) throw new Error(t('engine.graph_object_property_missing'));
        const object = input(node, 'object', cache);
        if (object === null) throw new Error(t('engine.graph_required_input_empty'));
        const value = object && typeof object === 'object' && '$record' in object ? structuredClone(object.fields[portId]) : objectProperty(host.state, object, portId, host.context, host.passive, locateCard);
        values[portId] = value; cache.set(nodeId, values); tick(node, { object }, { [portId]: value }); return value;
      }
      if (cache.has(nodeId)) return cache.get(nodeId)![portId];
      if (node.type.startsWith('legacy:')) return host.evaluate(legacyExpr(node, cache), legacyVars);
      const spec = targetSpec(node);
      if (spec.mode !== 'pure') throw new Error(t('engine.graph_exec_result_pending'));
      tick(node);
      const inputs = Object.fromEntries(spec.inputs.map(p => [p.id, input(node, p.id, cache)]));
      for (const port of spec.inputs) if (!validValue(inputs[port.id], port.type, document)) throw new Error(t('enginegraph.11134', { p0: port.label }));
      let value: Value = null, outputs: Record<string, Value> | undefined;
      switch (node.type) {
        case 'literal': value = node.values.value ?? constantDefault(constantType(node.config.valueType)); break;
        case 'context': {
          const key = String(node.config.key ?? 'self');
          value = key === 'self' ? lookupObject(host.state, 'unit', host.context.self, host.context) : key === 'game' ? ref('game', host.state.id) : key === 'event' ? ref('event', '__event') : key === 'reserve' ? lookupObject(host.state, 'reserve', host.context.reserveInstanceId ?? '', host.context) : key === 'cardInstance' ? host.context.cardInstanceId ?? '' : lookupObject(host.state, 'battle', '__battle', host.context); break;
        }
        case 'property': value = objectProperty(host.state, inputs.object, String(node.config.property), host.context, host.passive, locateCard); break;
        case 'lookup': value = lookupObject(host.state, node.config.object as ObjectKind, String(inputs.id), host.context, locateCard); break;
        case 'cast': value = isReference(inputs.object) ? lookupObject(host.state, node.config.object as ObjectKind, inputs.object.id, host.context) : null; break;
        // FB-138：「获取随从」——取「目标」那一位玩家的随从对象；没有（或已失去）给空值。
        case 'getFollower': {
          const target = inputs.target;
          const owner = isReference(target) && ['player', 'unit'].includes(target.$ref) ? host.state.players.find(p => p.id === target.id) : undefined;
          value = owner?.follower && !owner.follower.removed ? ref('follower', owner.follower.id) : null;
          break;
        }
        case 'exists': value = inputs.value !== null && (!isReference(inputs.value) || !!lookupObject(host.state, inputs.value.$ref, inputs.value.id, host.context, locateCard)); break;
        case 'unwrap': if (inputs.value === null) { tick(node, inputs); throw new Error(t('engine.graph_optional_value_empty')); } value = inputs.value; break;
        case 'coalesce': value = inputs.value ?? inputs.fallback; break;
        case 'reroute': value = inputs.value; break;
        case 'not': value = !inputs.value; break;
        case 'binary': {
          const a = inputs.left, b = inputs.right, op = String(node.config.operator ?? '+');
          if (op === '==' || op === '!=') value = equal(a, b) === (op === '==');
          else if (op === 'and' || op === 'or') value = op === 'and' ? !!a && !!b : !!a || !!b;
          // FB-067：'concat'（文本拼接）与其余算法一样交给 effects 那一份求值，两个输入按界面显示读法转文本。
          else value = host.evaluate({ op: 'binary', operator: op as Extract<Expr, { op: 'binary' }>['operator'], left: literal(a), right: literal(b) }, legacyVars);
          break;
        }
        case 'variable': { const { store, variable } = memory(String(node.config.variableId)); value = structuredClone(Object.hasOwn(store, variable.id) ? store[variable.id] : variable.default); break; }
        case 'record': value = { $record: String(node.config.recordId), fields: structuredClone(inputs) }; break;
        case 'field': case 'updateField': {
          const record = inputs.record; if (!record || typeof record !== 'object' || !('$record' in record)) throw new Error(t('engine.graph_value_not_record'));
          value = node.type === 'field' ? record.fields[String(node.config.field)] : { $record: record.$record, fields: { ...structuredClone(record.fields), [String(node.config.field)]: structuredClone(inputs.value) } }; break;
        }
        case 'list': value = Object.values(inputs); break;
        case 'collection': {
          const items = list(inputs.list), op = String(node.config.operation);
          const evaluateItem = (item: Value) => {
            tick(node);
            return evaluateCallback(node, String(node.config.functionId), item);
          };
          if (op === 'length') value = items.length;
          else if (op === 'at') value = items[number(inputs.index)] ?? null;
          else if (op === 'contains') value = items.some(item => { tick(node); return equal(item, inputs.value); });
          else if (op === 'unique') { const seen = new Set<string>(); value = items.filter(item => { tick(node); const key = JSON.stringify(item); if (seen.has(key)) return false; seen.add(key); return true; }); }
          else if (op === 'map') value = items.map(evaluateItem);
          else if (op === 'filter') value = items.filter(item => !!evaluateItem(item));
          else if (op === 'find') value = items.find(item => !!evaluateItem(item)) ?? null;
          else if (op === 'count') value = items.filter(item => !!evaluateItem(item)).length;
          else if (op === 'sum') value = storeNumber(items.reduce<number>((sum, item) => sum + number(evaluateItem(item)), 0));
          else if (op === 'sort') value = items.map((item, index) => ({ item, index, key: evaluateItem(item) })).sort((a, b) => { tick(node); return (typeof a.key === 'string' && typeof b.key === 'string' ? a.key < b.key ? -1 : a.key > b.key ? 1 : 0 : number(a.key) - number(b.key)) || a.index - b.index; }).map(v => v.item);
          else throw new Error(t('engine.graph_list_operation_unknown'));
          break;
        }
        case 'call': outputs = invoke(node, String(node.config.graphId), inputs); break;
        default: if (node.type.startsWith('kit:')) outputs = convenience(node, inputs).outputs; else throw new Error(t('enginegraph.11135', { p0: node.type }));
      }
      outputs ??= { value }; cache.set(nodeId, outputs); tick(node, inputs, outputs); return outputs[portId];
    }
    function chain(start: string | undefined, depth = 0): Record<string, Value> | undefined {
      if (depth > 32) throw new Error(t('engine.graph_flow_too_deep'));
      let cursor = start;
      while (cursor) {
        const node = nodes.get(cursor); if (!node) throw new Error(t('engine.graph_exec_node_missing'));
        const cache = new Map<string, Record<string, Value>>(); tick(node);
        if (node.type.startsWith('legacy:')) {
          const op = node.type.slice(7), expr = legacyExpr(node, cache) as unknown as Statement;
          if (op === 'scope') {
            const own = host.definition.kind !== 'map' && !(host.definition.kind === 'character' && host.definition.role !== 'player') && host.context.self === host.state.players[host.state.turn]?.id;
            if (own === (node.config.turnScope === 'self')) chain(next(node, 'body'), depth + 1);
          } else if (op === 'if') chain(next(node, host.evaluate((expr as Extract<Statement, { op: 'if' }>).condition, legacyVars) ? 'then' : 'else'), depth + 1);
          else if (op === 'repeat') { const count = Math.max(0, Math.min(1_000_000, number(host.evaluate((expr as Extract<Statement, { op: 'repeat' }>).count, legacyVars)))); for (let i = 0; i < count; i++) { tick(node); chain(next(node, 'body'), depth + 1); } }
          else if (op === 'while') { while (host.evaluate((expr as Extract<Statement, { op: 'while' }>).condition, legacyVars)) { tick(node); chain(next(node, 'body'), depth + 1); } }
          else if (op === 'forEach') { for (const item of list(host.evaluate((expr as Extract<Statement, { op: 'forEach' }>).list, legacyVars))) { tick(node); legacyVars[String(node.config.name)] = item; chain(next(node, 'body'), depth + 1); } }
          else host.execute(expr, legacyVars);
          cursor = next(node); continue;
        }
        if (node.type === 'entry') { cursor = next(node); continue; }
        const spec = targetSpec(node);
        if ((host.passive || graph!.kind === 'function') && !spec.passive) throw new Error(t('engine.graph_readonly_mutation_denied'));
        // Loop predicates must be reevaluated after every iteration.
        const inputs = () => Object.fromEntries(spec.inputs.filter(p => p.type.kind !== 'exec').map(p => [p.id, input(node, p.id, new Map())]));
        if (node.type === 'if') { const result = chain(next(node, inputs().condition ? 'then' : 'else'), depth + 1); if (result) return result; }
        else if (node.type === 'repeat' || node.type === 'forEach') {
          const values = inputs(), items = node.type === 'forEach' ? list(values.list) : null;
          const count = items?.length ?? Math.max(0, Math.min(1_000_000, number(values.count)));
          for (let i = 0; i < count; i++) { tick(node); produced.set(node.id, { item: items?.[i] ?? i, index: i }); const result = chain(next(node, 'body'), depth + 1); if (result) return result; }
          produced.delete(node.id);
        } else if (node.type === 'while') {
          while (true) { tick(node); chain(next(node, 'condition'), depth + 1); if (!inputs().condition) break; const result = chain(next(node, 'body'), depth + 1); if (result) return result; }
        } else if (node.type === 'return') return inputs();
        else {
          const values = Object.fromEntries(spec.inputs.filter(p => p.type.kind !== 'exec').map(p => [p.id, input(node, p.id, cache)]));
          for (const port of spec.inputs.filter(p => p.type.kind !== 'exec')) if (!validValue(values[port.id], port.type, document)) throw new Error(t('enginegraph.11134', { p0: port.label }));
          let outputs: Record<string, Value> = {};
          if (node.type.startsWith('kit:')) { const result = convenience(node, values); outputs = result.outputs; produced.set(node.id, outputs); tick(node, values, outputs); if (result.branch) { const returned = chain(next(node, result.branch), depth + 1); if (returned) return returned; } }
          else if (node.type === 'capture') outputs = { value: structuredClone(values.value) };
          else if (node.type === 'setVariable') {
            const { store, variable } = memory(String(node.config.variableId), true);
            if (!validValue(values.value, variable.type, document)) throw new Error(t('engine.graph_variable_type_mismatch'));
            if (variable.scope !== 'local' && temporary(values.value)) throw new Error(t('engine.graph_context_not_persistable'));
            store[variable.id] = structuredClone(values.value);
          } else if (node.type === 'call') outputs = invoke(node, String(node.config.graphId), values);
          else if (node.type === 'random' || node.type === 'rollDie') {
            const expression = { op: node.type, ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, literal(isReference(value) ? value.id : value)])) } as Expr;
            outputs = { value: host.evaluate(expression, legacyVars) };
          } else if (node.type === 'selectArea') {
            const value = host.operation('selectArea', values, node.config, legacyVars, node.id);
            if (!Array.isArray(value)) throw new Error(t('region.invalid'));
            outputs = { units: value[0], panels: value[1] };
          } else if (node.type === 'choose') {
            const temp = Object.create(null) as Record<string, Value>;
            // 「可选」（节点属性里新增的那一项）：玩家能在不选择任何选项的状态下完成这次选择——
            // 语句收到跳过哨兵时给变量写哨兵，这里据此走「未选择」出口，「结果」端口归一成空值；
            // 选了就走「已选择」。两条分支结束后都接回「然后」（与「使用卡片」「进入战斗」同一口径）。
            // 没设这一档时照旧：必须选一项，答完直接走「然后」。
            const optional = node.config.optional === true;
            // 真人 2026-12-15：「操作者」输入（可选玩家端口）——接了就把这位玩家交给语句当选择者，
            // 选项只下发给他；没接（端口默认空值）不传 operator，语句照旧挂效果拥有者。
            const operator = values.operator === null || values.operator === undefined ? undefined
              : literal(isReference(values.operator) ? values.operator.id : values.operator);
            host.execute({ op: 'choose', name: '__answer', label: String(node.config.label ?? t('engine.s102')), options: literal(values.options), ...(optional ? { optional: true } : {}), ...(operator ? { operator } : {}), id: node.id }, temp);
            const skipped = optional && temp.__answer === CHOICE_SKIP_VALUE;
            outputs = { value: skipped ? null : temp.__answer };
            if (optional) {
              produced.set(node.id, outputs); tick(node, values, outputs);
              const returned = chain(next(node, skipped ? 'skipped' : 'chosen'), depth + 1);
              if (returned) return returned;
              cursor = next(node);
              continue;
            }
          // FB-149：「玩家选择（多选）」——与 choose 同一条通道（执行一条语句、把结果列表取回来）。
          // 下限 / 上限两颗端口按字面量交给语句（语句那侧夹到选项数）；「操作者」端口同口径。
          // 只有一个「然后」出口：答完直接往下走，「结果」端口给的是被选项组成的列表。
          } else if (node.type === 'chooseMany') {
            const temp = Object.create(null) as Record<string, Value>;
            const operator = values.operator === null || values.operator === undefined ? undefined
              : literal(isReference(values.operator) ? values.operator.id : values.operator);
            host.execute({ op: 'chooseMany', name: '__answer', label: String(node.config.label ?? t('engine.s102')), options: literal(values.options), min: literal(values.min), max: literal(values.max), ...(operator ? { operator } : {}), id: node.id }, temp);
            outputs = { value: temp.__answer };
          // FB-057：「公开列表」与「玩家选择」共用这条「执行一条语句、把选中的值取回来」的通道。
          // 「选择者」那个端口没接线时不传 target（＝纯展示：不挂 pending、直接往下走，取回来的是空值）。
          } else if (node.type === 'choosePublic') {
            const temp = Object.create(null) as Record<string, Value>;
            const chooser = values.target === null || values.target === undefined ? undefined
              : literal(isReference(values.target) ? values.target.id : values.target);
            host.execute({ op: 'choosePublic', name: '__answer', label: String(node.config.label ?? t('engine.s102')), options: literal(values.options), ...(chooser ? { target: chooser } : {}), id: node.id }, temp);
            outputs = { value: temp.__answer };
          // FB-149：「公开列表（多选）」——同一条通道；「选择者」端口没接线时不传 target（纯展示：结果＝空列表）。
          } else if (node.type === 'choosePublicMany') {
            const temp = Object.create(null) as Record<string, Value>;
            const chooser = values.target === null || values.target === undefined ? undefined
              : literal(isReference(values.target) ? values.target.id : values.target);
            host.execute({ op: 'choosePublicMany', name: '__answer', label: String(node.config.label ?? t('engine.s102')), options: literal(values.options), min: literal(values.min), max: literal(values.max), ...(chooser ? { target: chooser } : {}), id: node.id }, temp);
            outputs = { value: temp.__answer };
          } else if (node.type === 'displayList') {
            // 「展示列表」（真人 2026-12-12）：这份列表只给「玩家」端口指定的那一个人看，只展示不挑选——
            // 对方按「确认」（提交跳过哨兵）后才继续后续效果。没有「结果」数据口，也没有分支出口。
            // DEV-212（真人 2026-12-16）：「玩家」端口可选——没接（端口默认空值）不传 target，
            // 语句默认效果拥有者（与「玩家选择」的「操作者」同一条通道）。
            const temp = Object.create(null) as Record<string, Value>;
            const viewer = values.target === null || values.target === undefined ? undefined
              : literal(isReference(values.target) ? values.target.id : values.target);
            host.execute({ op: 'displayList', label: String(node.config.label ?? t('engine.s102')), options: literal(values.options), ...(viewer ? { target: viewer } : {}), id: node.id }, temp);
            outputs = {};
          } else if (node.type === 'action:useCard') {
            tick(node, values);
            const success = host.operation('useCard', values, node.config, legacyVars, node.id);
            const returned = chain(next(node, success ? 'success' : 'failure'), depth + 1);
            if (returned) return returned;
            cursor = next(node);
            continue;
          } else if (node.type === 'action:useActive') {
            tick(node, values);
            const success = host.operation('useActive', values, node.config, legacyVars, node.id);
            const returned = chain(next(node, success ? 'success' : 'failure'), depth + 1);
            if (returned) return returned;
            cursor = next(node);
            continue;
          } else if (node.type === 'action:battle') {
            tick(node, values);
            const success = host.operation('battle', values, node.config, legacyVars, node.id);
            const returned = chain(next(node, success ? 'success' : 'failure'), depth + 1);
            if (returned) return returned;
            cursor = next(node);
            continue;
          } else if (node.type.startsWith('action:')) outputs = { value: host.operation(node.type.slice(7), values, node.config, legacyVars, node.id) };
          else throw new Error(t('engine.graph_data_node_on_exec_wire'));
          produced.set(node.id, outputs); tick(node, values, outputs);
        }
        cursor = next(node);
      }
      return undefined;
    }
    const result = chain(entry.id) ?? {};
    for (const output of graph.outputs) if (!Object.hasOwn(result, output.id) || !validValue(result[output.id], output.type, document)) throw new Error(t('engineconv.1047', { p0: output.label }));
    return result;
  }
  return call(rootDocument, host.definition.id, graphId, rootParameters, [], sharedLegacyVars);
}
