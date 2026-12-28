import { isMusicValue } from '../music';
import { kitBranches } from './convenience';
import { tx } from '../text';
import { z } from 'zod';
import type { Definition, Hook, PassiveStat, Value } from '../types';
import { acceptsEffectHook, allowsMultipleEventGraphs, effectRoots, graphTriggerLocation, passiveStats, validateEffectProgram } from '../effectRoots';
import { nodePlacementProblems } from './placement';
// 动态费用：入参端口与输出端口的形状判定集中在这里一份，引擎跑起来时按同一张表喂参数。
import { costInputProblem, costOutputUsable } from '../cardCost';
import { HOOK_LABELS } from '../labels';
// FB-058：「属性固定」可固定的属性清单（与判定层、zod 校验、节点属性页同源）。
import { isFixableStat } from '../statFixes';
// FB-066：「限时属性调整」的计时单位三档（与判定层、zod 校验、节点属性页同源，见 shared/statTuning.ts）。
import { STAT_TUNE_UNITS } from '../statTuning';
// DEV-228 重设计：「自定义特效」的参数数量形状、三段代码校验（语法、长度）与 customEffectRuntime 同源。
import { CUSTOM_EFFECT_LIMITS, validateCustomScript } from '../customEffectRuntime';
import { lowerLegacyGraph } from './migration';
import { EffectLocationError } from '../effectErrors';
import { nodeDefinition, outputType, propertyInputType } from './registry';
import { localSubgraphId, referenceSignature, sharedSubgraphId, subgraphReferenceSchema, subgraphSignature, usesSubgraphCallback, validPublicPorts } from './sharedSubgraphs';
import { assignable, t, valueType, type EffectGraphDocument, type EffectGraph, type GraphNode, type GraphCompilation, type TypeDescriptor } from './types';

const identifier = z.string().min(1).max(100).refine(v => !['__proto__', 'constructor', 'prototype'].includes(v));
const typeSchema: z.ZodType<TypeDescriptor> = z.lazy(() => z.union([
  z.object({ kind: z.enum(['any', 'number', 'finite', 'boolean', 'text', 'exec', 'music']) }),
  z.object({ kind: z.literal('object'), object: z.enum(['unit', 'player', 'npc', 'follower', 'character', 'card', 'cardDefinition', 'panel', 'map', 'reserve', 'reserveDefinition', 'game', 'event', 'battle', 'active', 'activeDefinition']), alternatives: z.array(z.enum(['unit', 'player', 'npc', 'follower', 'character', 'card', 'cardDefinition', 'panel', 'map', 'reserve', 'reserveDefinition', 'game', 'event', 'battle', 'active', 'activeDefinition'])).max(15).optional() }),
  z.object({ kind: z.enum(['list', 'optional']), item: typeSchema }), z.object({ kind: z.literal('record'), id: identifier }), z.object({ kind: z.literal('enum'), values: z.array(z.string().max(100)).max(64) }),
]));
const graphPort = z.object({ id: identifier, label: z.string().max(100), type: typeSchema, default: z.unknown().optional() });
const sharedSignatureSchema = subgraphReferenceSchema(graphPort);
export const graphDocumentSchema = z.object({
  version: z.literal(2),
  graphs: z.array(z.object({ id: identifier, name: z.string().max(100), kind: z.enum(['event', 'passive', 'function', 'procedure']), hook: z.string().optional(), triggerLocation: z.enum(['field', 'hand']).optional(),
    nodes: z.array(z.object({ id: identifier, type: z.string().max(100), position: z.object({ x: z.number().finite(), y: z.number().finite() }), config: z.record(z.unknown()), values: z.record(z.unknown()), label: z.string().max(100).optional(), comment: z.string().max(2000).optional(), group: identifier.optional(), collapsed: z.boolean().optional() })).max(2048),
    edges: z.array(z.object({ id: identifier, source: identifier, sourcePort: identifier, target: identifier, targetPort: identifier, kind: z.enum(['data', 'exec']) })).max(8192), inputs: z.array(graphPort).max(64), outputs: z.array(graphPort).max(64), viewport: z.object({ x: z.number().finite(), y: z.number().finite(), zoom: z.number().positive() }).optional(),
  })).max(128),
  variables: z.array(z.object({ id: identifier, name: z.string().min(1).max(80), type: typeSchema, scope: z.enum(['local', 'memory', 'reserve', 'card']), default: z.unknown() })).max(128),
  records: z.array(z.object({ id: identifier, name: z.string().min(1).max(80), fields: z.array(graphPort).max(64) })).max(64),
});

export { outputType } from './registry';

export function compileEffectGraph(document: EffectGraphDocument, definition: Definition): GraphCompilation {
  const compilation: GraphCompilation = { scripts: [], program: document, diagnostics: [], sourceMap: {} };
  const issue = (message: string, graphId?: string, nodeId?: string, portId?: string, warning = false) => compilation.diagnostics.push({ severity: warning ? 'warning' : 'error', message, graphId, nodeId, portId });
  const parsed = graphDocumentSchema.safeParse(document);
  if (!parsed.success) { issue(tx('enginegraph.11136', { p0: parsed.error.issues[0]?.message })); return compilation; }
  if (definition.kind === 'subgraph') {
    const entry = document.graphs.find(graph => graph.id === definition.entryGraphId);
    if (!entry || entry.kind !== 'function' && entry.kind !== 'procedure' || document.graphs.some(graph => graph.kind === 'event' || graph.kind === 'passive')) {
      issue(tx('subgraph.invalid_entry'), entry?.id);
    } else if (!validPublicPorts(subgraphSignature(entry)) || [...entry.inputs, ...entry.outputs].some(port =>
      port.default !== undefined && !validValue(port.default, port.type, document))) {
      issue(tx('subgraph.invalid_ports'), entry.id);
    }
  }
  const allIds = new Set<string>();
  const unique = (id: string) => { if (allIds.has(id)) issue(tx('enginegraph.11137', { p0: id })); allIds.add(id); };
  for (const variable of document.variables) {
    unique(variable.id);
    if (definition.kind === 'subgraph' && variable.scope !== 'local') issue(tx('subgraph.scope'));
    if (variable.scope !== 'local' && transient(variable.type, document)) issue(tx('enginegraph.11111', { p0: variable.name }));
    if (variable.scope === 'reserve' && (definition.kind !== 'reserve' && definition.kind !== 'global')) issue(tx('engine.compile_reserve_variable_scope'));
    // FB-020：卡片记录变量只在卡片作品里有效。
    if (variable.scope === 'card' && definition.kind !== 'card') issue(tx('engine.compile_card_variable_scope'));
    if (!validValue(variable.default, variable.type, document)) issue(tx('enginegraph.11109', { p0: variable.name }));
  }
  for (const record of document.records) { unique(record.id); const seen = new Set<string>(); for (const field of record.fields) { if (seen.has(field.id)) issue(tx('engine.compile_record_field_duplicated')); seen.add(field.id); if (!validValue(field.default, field.type, document)) issue(tx('enginegraph.11112', { p0: record.name })); } }
  const checkedRecords = new Set<string>();
  function recordCycle(id: string, stack: string[]): void {
    if (stack.includes(id)) { issue(tx('engine.compile_record_recursive')); return; }
    if (checkedRecords.has(id)) return;
    const record = document.records.find(r => r.id === id);
    if (!record) { issue(tx('enginegraph.11138', { p0: id })); return; }
    const visit = (type: TypeDescriptor) => { if (type.kind === 'record') recordCycle(type.id, [...stack, id]); else if (type.kind === 'list' || type.kind === 'optional') visit(type.item); };
    record.fields.forEach(f => visit(f.type));
    checkedRecords.add(id);
  }
  document.records.forEach(r => recordCycle(r.id, []));
  const hookKeys = new Set<string>();
  for (const graph of document.graphs) {
    unique(graph.id);
    if (graph.kind === 'event') {
      if (!graph.hook || !Object.hasOwn(HOOK_LABELS, graph.hook) || !acceptsEffectHook(definition, graph.hook)) issue(tx('engine.compile_hook_unsupported'), graph.id);
      const multiple = allowsMultipleEventGraphs(definition, graph.hook as Hook);
      const hookKey = multiple ? `${graph.hook}:${graphTriggerLocation(graph)}` : graph.hook ?? '';
      if (hookKeys.has(hookKey)) issue(multiple ? tx('engine.compile_hook_location_duplicated') : tx('engine.compile_hook_graph_duplicated'), graph.id);
      hookKeys.add(hookKey);
      if (graph.hook) compilation.scripts.push({ event: graph.hook, id: graph.id, body: [{ op: 'graph', graphId: graph.id, id: graph.id }] });
    }
    if (graph.kind === 'passive') {
      if (!effectRoots(definition).passive) issue(tx('engine.compile_passive_unsupported'), graph.id);
      if (compilation.passiveEffect) issue(tx('engine.compile_passive_graph_duplicated'), graph.id);
      compilation.passiveEffect = { id: graph.id, body: [{ op: 'graph', graphId: graph.id, id: graph.id }] };
    }
    const nodes = new Map(graph.nodes.map(n => [n.id, n]));
    const entries = graph.nodes.filter(n => n.type === 'entry');
    if (entries.length !== 1) issue(tx('engine.compile_graph_entry_count'), graph.id);
    const reachable = new Set<string>(), visiting = new Set<string>(), owners = new Map<string, string>();
    const outgoing = (id: string, port: string) => graph.edges.find(e => e.kind === 'exec' && e.source === id && e.sourcePort === port)?.target;
    function execution(id: string | undefined, region: string, ancestors: Set<string>) {
      if (!id) return;
      if (visiting.has(id)) { issue(tx('engine.compile_exec_loop_forbidden'), graph.id, id); return; }
      if (owners.has(id)) { issue(tx('engine.compile_exec_region_conflict'), graph.id, id); return; }
      const node = nodes.get(id); if (!node) return;
      visiting.add(id); reachable.add(id); owners.set(id, region);
      const available = new Set([...ancestors, id]);
      const dataAvailable = new Set(ancestors);
      if (node.type === 'while') {
        let check = outgoing(id, 'condition'); const seen = new Set<string>();
        while (check && !seen.has(check)) { seen.add(check); dataAvailable.add(check); check = outgoing(check, 'next'); }
      }
      for (const edge of graph.edges.filter(e => e.kind === 'data' && e.target === id)) data(edge.source, new Set(), dataAvailable, new Set(), edge.sourcePort, region);
      // 「可选」的「玩家选择」与「使用卡片」「进入战斗」同一档：两条分支各自是一个执行区，
      // 分支走完再接回「然后」。没设 optional 的照旧只有「然后」一条出口。
      const branches = node.type.startsWith('kit:') ? kitBranches(node) : node.type === 'choose' && node.config.optional === true ? ['chosen', 'skipped'] : ['action:useCard', 'action:useActive', 'action:battle'].includes(node.type) ? ['success', 'failure'] : node.type.endsWith(':if') || node.type === 'if' ? ['then', 'else'] : ['repeat', 'forEach', 'while', 'legacy:repeat', 'legacy:forEach', 'legacy:while', 'legacy:scope'].includes(node.type) ? ['condition', 'body'] : [];
      for (const port of branches) execution(outgoing(id, port), `${region}/${id}/${port}`, available);
      execution(outgoing(id, 'next'), region, available);
      visiting.delete(id);
    }
    function data(id: string, stack: Set<string>, available: Set<string>, checked = new Set<string>(), output = '', region = '') {
      if (stack.has(id)) { issue(tx('engine.compile_data_cycle'), graph.id, id); return; }
      if (checked.has(id)) return;
      const node = nodes.get(id); if (!node) return;
      reachable.add(id);
      try {
        const spec = nodeDefinition(node, graph, document);
        if (spec.outputRegions?.[output] && !spec.outputRegions[output].some(branch => (region + '/').includes('/' + id + '/' + branch + '/'))) issue(tx('engine.compile_output_branch_only'), graph.id, id, output);
        if (spec.mode === 'action' || spec.mode === 'control') { if (!available.has(id)) issue(tx('engine.compile_result_not_ready'), graph.id, id); return; }
      } catch { return; }
      stack.add(id); for (const edge of graph.edges.filter(e => e.kind === 'data' && e.target === id)) data(edge.source, new Set(stack), available, checked, edge.sourcePort, region);
      checked.add(id);
    }
    execution(entries[0]?.id, graph.id, new Set());
    const occupied = new Set<string>();
    for (const edge of graph.edges) {
      const source = nodes.get(edge.source), target = nodes.get(edge.target);
      if (!source || !target) { issue(tx('engine.compile_edge_endpoint_missing'), graph.id); continue; }
      const key = edge.kind === 'exec' ? `${edge.source}:${edge.sourcePort}` : `${edge.target}:${edge.targetPort}`;
      if (occupied.has(`${edge.kind}:${key}`)) issue(tx('engine.compile_port_fanout_limit'), graph.id, target.id, edge.targetPort);
      occupied.add(`${edge.kind}:${key}`);
      try {
        const from = nodeDefinition(source, graph, document).outputs.find(p => p.id === edge.sourcePort), to = nodeDefinition(target, graph, document).inputs.find(p => p.id === edge.targetPort);
        if (!from || !to) { issue(tx('engine.compile_port_missing'), graph.id, target.id, edge.targetPort); continue; }
        if ((from.type.kind === 'exec') !== (edge.kind === 'exec') || (to.type.kind === 'exec') !== (edge.kind === 'exec')) issue(tx('engine.plain_49'), graph.id, target.id, edge.targetPort);
        else if (edge.kind === 'data' && !source.type.startsWith('legacy:') && !target.type.startsWith('legacy:')) {
          const fromType = outputType(source, edge.sourcePort, graph, document);
          if (!assignable(fromType, to.type)) issue(fromType.kind === 'number' && to.type.kind === 'finite' ? tx('engine.plain_50') : tx('engine.edit_port_type_mismatch'), graph.id, target.id, edge.targetPort);
        }
      } catch { /* reported on the node */ }
    }
    for (const node of graph.nodes) {
      unique(node.id); compilation.sourceMap[node.id] = { graphId: graph.id, nodeId: node.id };
      const inactive = !reachable.has(node.id);
      if (definition.kind === 'subgraph' && node.type.startsWith('legacy:')) issue(tx('subgraph.native_only'), graph.id, node.id);
      if ((node.type === 'call' || usesSubgraphCallback(node)) && Object.hasOwn(node.config, 'subgraphId')) {
        if (!sharedSubgraphId(node) || !identifier.safeParse(node.config.subgraphId).success ||
            !sharedSignatureSchema.safeParse(node.config.subgraphSignature).success || !validPublicPorts(referenceSignature(node))) {
          issue(tx('subgraph.invalid_signature'), graph.id, node.id);
          continue;
        }
      }
      if (inactive && node.type !== 'comment') issue(tx('engine.plain_51'), graph.id, node.id, undefined, true);
      try {
        const spec = nodeDefinition(node, graph, document);
        if (inactive) continue;
        if (node.type === 'properties') { const type = propertyInputType(node, graph, document); if (!['object', 'record'].includes(type.kind)) issue(tx('engine.plain_52'), graph.id, node.id, 'object'); }
        if (node.type === 'literal') {
          const declared = spec.outputs[0].type;
          if (Object.hasOwn(node.values, 'value') && !validValue(node.values.value, declared, document)) issue(tx('engine.plain_53'), graph.id, node.id, 'value');
          // 真人 2026-11-28：常量选了作品类型（卡片／角色／地图／储备定义）却还没挑作品——数值那档没填可以按 0 兜底，
          // 作品没挑等于这条通道是空的，编辑期就点名，别让作者跑到对局里才看见「输入不能为空」。
          else if (declared.kind === 'object' && node.values.value === undefined) issue(tx('engine.error_constant_work_missing'), graph.id, node.id, 'value');
        }
        for (const problem of nodePlacementProblems(node, spec, graph, definition)) issue(problem, graph.id, node.id);
        for (const input of spec.inputs.filter(p => p.type.kind !== 'exec')) {
          if (graph.edges.some(e => e.target === node.id && e.targetPort === input.id && e.kind === 'data')) continue;
          const value = Object.hasOwn(node.values, input.id) ? node.values[input.id] : input.default;
          if (value === undefined && !node.type.startsWith('legacy:')) issue(tx('enginegraph.11139', { p0: input.label }), graph.id, node.id, input.id);
          else if (value !== undefined && !node.type.startsWith('legacy:') && !validValue(value, input.type, document)) issue(tx('enginegraph.11134', { p0: input.label }), graph.id, node.id, input.id);
        }
        if (node.type === 'call' && localSubgraphId(node) === graph.id) issue(tx('engine.plain_56'), graph.id, node.id);
        if (node.type === 'collection' && usesSubgraphCallback(node)) {
          const fn = sharedSubgraphId(node) ? referenceSignature(node) : document.graphs.find(g => g.id === node.config.functionId);
          if (!fn || fn.kind !== 'function' || fn.inputs.length !== 1 || fn.outputs.length !== 1) issue(tx('engine.plain_57'), graph.id, node.id);
          else {
            const edge = graph.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === 'list');
            const source = edge && nodes.get(edge.source);
            const type = source && edge ? outputType(source, edge.sourcePort, graph, document) : node.values.list ? valueType(node.values.list) : t.list(t.any);
            if (type.kind !== 'list' || !assignable(type.item, fn.inputs[0].type)) issue(tx('engine.plain_58'), graph.id, node.id);
            if (['filter', 'find', 'count'].includes(String(node.config.operation)) && fn.outputs[0].type.kind !== 'boolean') issue(tx('engine.plain_59'), graph.id, node.id);
            if (node.config.operation === 'sum' && !assignable(fn.outputs[0].type, t.number)) issue(tx('engine.plain_60'), graph.id, node.id);
          }
        }
        // FB-061（真人 11-12 22:49）：「调整属性」的属性候选里没有手牌上限了（与 zod 那四项同源），旧图里选了它的当场报错。
        if (node.type === 'action:change' && !['hp', 'maxHp', 'stars', 'wins'].includes(String(node.config.stat))) issue(tx('engine.plain_62'), graph.id, node.id);
        if (node.type === 'action:passiveModifier' && !passiveStats.includes(String(node.config.stat) as typeof passiveStats[number])) issue(tx('engine.plain_63'), graph.id, node.id);
        // FB-058（真人 11-12 18:16）：「属性固定」同样只在「常驻生效」图里有意义（放在事件图里执行会当场报错，
        // 作者不该等到跑一局才发现）；可固定的属性也只有那七项——骰子三项另有 FB-021 的合并口径，不参与固定。
        if (node.type === 'action:fixStat' && !isFixableStat(node.config.stat)) issue(tx('engine.error_stat_fix_stat'), graph.id, node.id);
        // FB-066（真人 11-13 01:19）：「限时属性调整」的可调属性沿用那七项（与 zod、属性页下拉同源），
        // 计时单位沿用储备效果那三档；填错都在编译期点名，不用等到跑一局。
        if (node.type === 'action:adjustStatTimed' && !isFixableStat(node.config.stat)) issue(tx('engine.error_stat_tune_stat'), graph.id, node.id);
        if (node.type === 'action:adjustStatTimed' && !STAT_TUNE_UNITS.includes(String(node.config.unit) as typeof STAT_TUNE_UNITS[number])) issue(tx('engine.error_stat_tune_unit'), graph.id, node.id);
        // DEV-228 重设计：「自定义特效」——参数数量的形状、三段代码的长度、JS 函数体的语法都在
        // 编译期点名（作者不该跑到对局里才发现脚本写错）。未接线的必需参数端口由通用「缺少输入」
        // 诊断点名（见上面那一圈），这里不另写。
        if (node.type === 'action:customEffect') {
          const config = { ...spec.config, ...node.config };
          const count = config.paramCount === undefined ? 0 : Number(config.paramCount);
          if (!Number.isInteger(count) || count < 0 || count > CUSTOM_EFFECT_LIMITS.paramMax) issue(tx('engine.error_custom_param_count'), graph.id, node.id);
          if (String(config.css ?? '').length > CUSTOM_EFFECT_LIMITS.cssMax || String(config.markup ?? '').length > CUSTOM_EFFECT_LIMITS.markupMax || String(config.script ?? '').length > CUSTOM_EFFECT_LIMITS.scriptMax) issue(tx('engine.error_custom_code_too_long', { p0: CUSTOM_EFFECT_LIMITS.cssMax, p1: CUSTOM_EFFECT_LIMITS.markupMax, p2: CUSTOM_EFFECT_LIMITS.scriptMax }), graph.id, node.id);
          const scriptIssue = validateCustomScript(String(config.script ?? ''));
          if (scriptIssue) issue(`${tx('engine.error_custom_script_invalid')}：${scriptIssue}`, graph.id, node.id);
        }
        // 「卡片条件」（真人 2026-12-09）：「使用卡片限制 / 使用费用修正」各可以接一张本作品的计算子图
        //（恰好 1 个输入接卡片实例、1 个输出是布尔，true＝满足筛选）。形状在编译期就对清楚，
        // 作者不该等到跑一局才发现；运行那一头仍有兜底（图跑不出按「不满足」算），所以这几条是「提前点名」。
        if ((node.type === 'action:restrictCardUse' || node.type === 'action:adjustCardCost') && String(node.config.conditionGraphId ?? '')) {
          const condition = document.graphs.find(g => g.id === node.config.conditionGraphId);
          if (!condition) issue(tx('engine.error.card_condition_graph_missing', { id: String(node.config.conditionGraphId) }), graph.id, node.id);
          else if (condition.kind !== 'function') issue(tx('engine.error.card_condition_graph_kind'), graph.id, node.id);
          else if (condition.inputs.length !== 1 || condition.outputs.length !== 1) issue(tx('engine.error.card_condition_graph_shape'), graph.id, node.id);
          else {
            if (condition.nodes.some(entry => entry.type.startsWith('legacy:'))) issue(tx('engine.error.card_condition_graph_legacy'), graph.id, node.id);
            if (!assignable(t.object('card'), condition.inputs[0].type)) issue(tx('engine.error.card_condition_graph_input_type', { label: condition.inputs[0].label }), graph.id, node.id);
            if (condition.outputs[0].type.kind !== 'boolean') issue(tx('engine.error.card_condition_graph_output_type'), graph.id, node.id);
          }
        }
      } catch (error) { issue(error instanceof Error ? error.message : tx('engine.plain_66'), graph.id, node.id, undefined, inactive); }
    }
    if (['function', 'procedure'].includes(graph.kind) && graph.outputs.length) {
      const returns = (start: string | undefined, visited = new Set<string>()): boolean => {
        if (!start || visited.has(start)) return false; visited.add(start);
        const node = nodes.get(start); if (!node) return false;
        if (node.type === 'return') return true;
        if (node.type.startsWith('kit:') && kitBranches(node).length && kitBranches(node).every(port => returns(outgoing(start, port), new Set(visited)))) return true;
        if (node.type === 'if' && returns(outgoing(start, 'then'), new Set(visited)) && returns(outgoing(start, 'else'), new Set(visited))) return true;
        if (node.type === 'choose' && node.config.optional === true && ['chosen', 'skipped'].every(port => returns(outgoing(start, port), new Set(visited)))) return true;
        if (['action:useCard', 'action:useActive', 'action:battle'].includes(node.type) && ['success', 'failure'].every(port => returns(outgoing(start, port), new Set(visited)))) return true;
        return returns(outgoing(start, 'next'), visited);
      };
      if (!returns(entries[0]?.id)) issue(tx('engine.plain_67'), graph.id);
    }
  }
  // 动态费用（真人 2026-11-19，复验后改成「自动生成、绑死在这一张专属图上」）：
  // 只有**开着**那颗开关时才校验形状——关着的时候那张图只是藏在作品里，不该因为它的形状拦下保存。
  // 形状在编译期就对清楚：作者不该等到跑一局才发现费用一路读成 0。跑起来那一头仍然按 0 兜底
  // （极端状态视为 0，避免报错），所以这几条是「提前点名」，不是「当场拦死」。
  if (definition.kind === 'card' && definition.dynamicCost) {
    const priced = document.graphs.find(item => item.id === definition.costGraphId);
    if (!priced) issue(tx('engine.cost_graph_missing', { id: definition.costGraphId }), definition.costGraphId);
    else if (priced.kind !== 'function') issue(tx('engine.cost_graph_kind'), priced.id);
    else {
      // 费用计算全程只读，旧版语句（legacy:）要回调引擎那套求值器，这一条通道给的是「当场算不出来」，
      // 所以在编辑期就说清楚：重连一张原生节点的计算子图。
      if (priced.nodes.some(node => node.type.startsWith('legacy:'))) issue(tx('engine.cost_graph_legacy'), priced.id);
      if (!costOutputUsable(priced.outputs[0]?.type)) issue(tx('engine.cost_graph_output'), priced.id);
      for (const port of priced.inputs) {
        const problem = costInputProblem(port);
        if (problem === 'type') issue(tx('engine.cost_graph_input_type', { label: port.label }), priced.id);
        else if (problem === 'value') issue(tx('engine.cost_graph_input_value', { label: port.label }), priced.id);
      }
    }
  }
  const checkedCalls = new Set<string>();
  function calls(graphId: string, stack: string[]) {
    if (stack.includes(graphId)) { issue(tx('engine.plain_68'), graphId); return; }
    if (checkedCalls.has(graphId)) return;
    const graph = document.graphs.find(g => g.id === graphId);
    for (const node of graph?.nodes ?? []) {
      const target = localSubgraphId(node);
      if (target) calls(target, [...stack, graphId]);
    }
    checkedCalls.add(graphId);
  }
  document.graphs.forEach(g => calls(g.id, []));
  if (!compilation.diagnostics.some(d => d.severity === 'error')) {
    for (const graph of document.graphs.filter(g => g.kind === 'event' || g.kind === 'passive')) {
      try {
        const legacy = lowerLegacyGraph(graph);
        if (!legacy) continue;
        validateEffectProgram({ ...definition, scripts: legacy.scripts, passiveEffect: legacy.passive });
        if (graph.kind === 'event') {
          const index = compilation.scripts.findIndex(s => s.id === graph.id);
          if (index >= 0) compilation.scripts.splice(index, 1, ...legacy.scripts);
        }
        else compilation.passiveEffect = legacy.passive;
      } catch (error) { issue(error instanceof Error ? error.message : tx('engine.plain_69'), graph.id, error instanceof EffectLocationError ? error.location.nodeId ?? error.location.blockId : undefined); }
    }
  }
  return compilation;
}

export function validValue(value: Value, type: TypeDescriptor, document: EffectGraphDocument, depth = 0): boolean {
  if (depth > 16) return false;
  if (value === null && !['optional', 'any', 'music'].includes(type.kind)) return false;
  if (type.kind === 'optional') return value === null || validValue(value, type.item, document, depth + 1);
  if (type.kind === 'list') return Array.isArray(value) && value.length <= 256 && value.every(v => validValue(v, type.item, document, depth + 1));
  if (type.kind === 'record') {
    if (!value || typeof value !== 'object' || !('$record' in value) || value.$record !== type.id) return false;
    if (!value.fields || typeof value.fields !== 'object' || Array.isArray(value.fields)) return false;
    const record = document.records.find(r => r.id === type.id);
    return !!record && Object.keys(value.fields).length === record.fields.length && record.fields.every(f => Object.hasOwn(value.fields, f.id) && validValue(value.fields[f.id], f.type, document, depth + 1));
  }
  if (type.kind === 'music') return value === null || isMusicValue(value);
  if (type.kind === 'enum') return typeof value === 'string' && type.values.includes(value);
  if (type.kind === 'any') {
    if (value === null || typeof value === 'boolean') return true;
    if (typeof value === 'string') return value.length <= 10000;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.length <= 256 && value.every(v => validValue(v, t.any, document, depth + 1));
    if (!value || typeof value !== 'object') return false;
    if ('$music' in value) return isMusicValue(value);
    if ('$record' in value) return validValue(value, { kind: 'record', id: value.$record }, document, depth + 1);
    if ('$ref' in value) return typeof value.id === 'string' && identifier.safeParse(value.id).success && ['unit', 'player', 'npc', 'follower', 'character', 'card', 'cardDefinition', 'panel', 'map', 'reserve', 'reserveDefinition', 'game', 'event', 'battle', 'active', 'activeDefinition'].includes(value.$ref);
    return 'infinity' in value && (value.infinity === 1 || value.infinity === -1) && Object.keys(value).length === 1;
  }
  if (!validValue(value, t.any, document, depth + 1)) return false;
  return assignable(valueType(value), type);
}
function transient(type: TypeDescriptor, document: EffectGraphDocument, seen = new Set<string>()): boolean {
  if (type.kind === 'object') return [type.object,...(type.alternatives??[])].some(kind=>kind === 'event' || kind === 'battle');
  if (type.kind === 'list' || type.kind === 'optional') return transient(type.item, document, seen);
  if (type.kind === 'record' && !seen.has(type.id)) { seen.add(type.id); return document.records.find(r => r.id === type.id)?.fields.some(f => transient(f.type, document, seen)) ?? false; }
  return false;
}
export function requireCompiledGraph(document: EffectGraphDocument, definition: Definition) {
  const result = compileEffectGraph(document, definition), error = result.diagnostics.find(d => d.severity === 'error');
  if (error) throw new EffectLocationError(error.message, { definitionId: definition.id, graphId: error.graphId, nodeId: error.nodeId, blockId: error.nodeId, portId: error.portId });
  return result;
}
