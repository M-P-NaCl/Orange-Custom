import type { Definition, PlayerView, Value } from './types';
import type { EffectGraph, EffectGraphDocument, GraphNode } from './graph/types';
import { isReference } from './graph/types';
import { localSubgraphId, resolveSubgraph, sharedSubgraphId } from './graph/sharedSubgraphs';
import { nodeDefinition } from './graph/registry';
import { regionPorts } from './regions';
export interface RegionPreviewItem {
    id: string;
    label: string;
    node: GraphNode;
    values: Record<string, Value>;
    unknown: string[];
}
/** A deliberately read-only, public-information evaluator. Unknown execution outputs stay unknown. */
export function regionPreviews(work: Definition, view: PlayerView, self: string): RegionPreviewItem[] {
    const out: RegionPreviewItem[] = [], seen = new Set<string>();
    let budget = 4096;
    const ref = (kind: string, id: string) => ({ $ref: kind, id }) as Value;
    function property(value: Value | undefined, key: string): Value | undefined {
        if (value === undefined || !isReference(value))
            return undefined;
        const map = view.catalog.maps[view.mapId];
        if (value.$ref === 'panel') {
            const p = map.panels.find(p => p.id === value.id);
            if (!p)
                return undefined;
            if (key === 'players')
                return view.players.filter(v => v.position === p.id).map(v => ref('player', v.id));
            return ['x', 'y', 'id', 'label', 'type'].includes(key) ? (p as unknown as Record<string, Value>)[key] : undefined;
        }
        if (['player', 'unit'].includes(value.$ref)) {
            const p = view.players.find(p => p.id === value.id);
            if (!p)
                return undefined;
            if (['position', 'home'].includes(key))
                return ref('panel', p[key as 'position' | 'home']);
            if (['hp', 'stars', 'level', 'ko', 'id', 'seat'].includes(key))
                return (p as unknown as Record<string, Value>)[key];
        }
        if (value.$ref === 'game') {
            if (key === 'map')
                return ref('map', map.id);
            if (key === 'players')
                return view.players.map(p => ref('player', p.id));
            if (key === 'chapter')
                return view.chapter;
        }
        return undefined;
    }
    function visit(owner: Definition, doc: EffectGraphDocument, g: EffectGraph, path: string, parameters: Record<string, Value>, stack: string[]) {
        if (--budget < 0 || stack.length > 32)
            return;
        const frame = owner.id + ':' + g.id;
        if (stack.includes(frame))
            return;
        const active = new Set<string>();
        const walk = (id: string) => { if (active.has(id) || --budget < 0)
            return; active.add(id); g.edges.filter(e => e.kind === 'exec' && e.source === id).forEach(e => walk(e.target)); };
        g.nodes.filter(n => n.type === 'entry').forEach(n => walk(n.id));
        const input = (node: GraphNode, port: string, depth = 0): Value | undefined => {
            if (depth > 32 || --budget < 0)
                return undefined;
            const edge = g.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === port);
            if (edge) {
                const source = g.nodes.find(n => n.id === edge.source);
                return source ? output(source, edge.sourcePort, depth + 1) : undefined;
            }
            try {
                return node.values[port] ?? nodeDefinition(node, g, doc).inputs.find(p => p.id === port)?.default;
            }
            catch {
                return undefined;
            }
        };
        const output = (n: GraphNode, port: string, depth: number): Value | undefined => {
            if (depth > 32 || --budget < 0)
                return undefined;
            if (n.type === 'entry') {
                if (port === 'self' && g.kind === 'event')
                    return ref('unit', self);
                if (port === 'game' && g.kind === 'event')
                    return ref('game', view.id);
                return parameters[port];
            }
            if (n.type === 'context')
                return n.config.key === 'self' ? ref('unit', self) : n.config.key === 'game' ? ref('game', view.id) : undefined;
            if (n.type === 'literal')
                return n.values.value;
            if (n.type === 'properties')
                return property(input(n, 'object', depth + 1), port);
            if (n.type === 'property')
                return property(input(n, 'object', depth + 1), String(n.config.property));
            if (n.type === 'reroute')
                return input(n, 'value', depth + 1);
            if (n.type === 'coalesce') {
                const v = input(n, 'value', depth + 1);
                return v === null ? input(n, 'fallback', depth + 1) : v;
            }
            if (n.type === 'binary') {
                const a = input(n, 'left', depth + 1), b = input(n, 'right', depth + 1);
                if (typeof a !== 'number' || typeof b !== 'number')
                    return undefined;
                const op = n.config.operator;
                const v = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : undefined;
                return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
            }
            return undefined;
        };
        for (const n of g.nodes.filter(n => active.has(n.id))) {
            if (n.type === 'selectArea') {
                const id = path + ':' + n.id;
                if (seen.has(id))
                    continue;
                seen.add(id);
                // 试摆只是给人看的，描述不出来的那一个跳过就行：这一份预览是在对局页面里当渲染算的，
                // 让它抛出去会把整页带走。正常内容不会走到这里（保存、导入与提交房间都要先过编译），
                // 但作品目录、节点表或存档来自别的版本时，这里的输入未必还成立。
                try {
                    const values: Record<string, Value> = {}, unknown: string[] = [];
                    for (const p of regionPorts(n.config)) {
                        const v = input(n, p.id);
                        if (v === undefined)
                            unknown.push(p.id);
                        else
                            values[p.id] = v;
                    }
                    out.push({ id, label: [owner.name, g.name, n.label ?? nodeDefinition(n, g, doc).label].join(' · '), node: n, values, unknown });
                }
                catch { /* 这一个区域摆不出来，其余照旧 */ }
            }
            else if (n.type === 'call') {
                try {
                    const target = sharedSubgraphId(n) ? resolveSubgraph(view.catalog, n) : undefined, child = target?.graph ?? doc.graphs.find(g => g.id === localSubgraphId(n));
                    if (!child)
                        continue;
                    const params: Record<string, Value> = {};
                    for (const p of child.inputs) {
                        const v = input(n, p.id);
                        if (v !== undefined)
                            params[p.id] = v;
                    }
                    visit(target?.work ?? owner, target?.work.effectGraph ?? doc, child, path + ':' + n.id, params, [...stack, frame]);
                }
                catch { /* unavailable dependencies cannot be previewed */ }
            }
        }
    }
    if (work.effectGraph)
        for (const g of work.effectGraph.graphs.filter(g => g.kind === 'event'))
            visit(work, work.effectGraph, g, g.id, {}, []);
    return out;
}
