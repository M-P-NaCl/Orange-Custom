import { describe, expect, it } from 'vitest';
import { DEFAULT_REGION, REGION_VERTEX_LIMITS, regionContains, regionConfig, regionPorts, regionHits, resolveRegion, regionAnswer, transformedRegion, type Region } from '../src/shared/regions';
// 自定义形状的直接编辑器只改顶点清单，合法性判定仍在上面那份 `regionConfig` 里（真人 2026-11-26）。
import { REGION_SNAP_STEP, canAddVertex, canRemoveVertex, edgeMidpoint, insertVertexAfter, longestEdge, moveVertexTo, nudgeDelta, nudgeVertex, removeVertexAt, setVertexField, shapeBounds, snapVertex, translateVertices } from '../src/shared/regionEditing';
import { regionPreviews } from '../src/shared/regionPreview';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { createGame, getPlayerView, applyCommand, cpuCommand } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { context } from '../src/engine/helpers';
import { requireCompiledGraph, compileEffectGraph } from '../src/shared/graph/compiler';
import { createNode, assignable, t, typeLabel } from '../src/shared/graph/types';
import { regionCard } from './fixtures/regions';
import { decodePack, encodePack } from '../src/shared/content';
import { CONTENT_VERSION } from '../src/shared/types';
import { capturePresentation } from '../src/shared/presentationState';
import { subgraphReference } from '../src/shared/graph/sharedSubgraphs';
const base: Region = { ...DEFAULT_REGION, shape: 'sector', references: 0, movable: true, x: 0, y: 0, angle: 0, size: 100, aperture: 360, width: 20 };
function setup() { const catalog = toCatalog(samplePack()); const s = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }], 42); s.tasks = []; delete s.pending; return s; }
describe('geometric regions', () => {
    it('reference ports accept unit/player or panel objects and reject unrelated values', () => {
        const ports = regionPorts({ shape: 'segment', references: 2 });
        for (const id of ['origin', 'end']) {
            const type = ports.find(p => p.id === id)!.type;
            expect(typeLabel(type)).toBe('单位 / 格子');
            for (const kind of ['unit', 'player', 'panel'] as const) expect(assignable(t.object(kind), type)).toBe(true);
            for (const invalid of [t.text, t.finite, t.any, t.object('card'), t.object('character')]) expect(assignable(invalid, type)).toBe(false);
            expect(assignable(type, t.object('unit'))).toBe(false);
        }
        const card = regionCard('sector', 1), graph = card.effectGraph!.graphs[0], area = graph.nodes.find(n => n.type === 'selectArea')!;
        graph.edges = graph.edges.filter(e => !(e.target === area.id && e.targetPort === 'origin'));
        area.values.origin = 'p0';
        expect(compileEffectGraph(card.effectGraph!, card).diagnostics.some(d => d.severity === 'error' && d.portId === 'origin')).toBe(true);
    });
    it('includes boundaries and uses geometric distance, rotation and finite bands', () => {
        expect(regionContains(base, { x: 60, y: 80 })).toBe(true);
        expect(regionContains(base, { x: 100.01, y: 0 })).toBe(false);
        expect(regionContains({ ...base, aperture: 90 }, { x: 50, y: 50 })).toBe(true);
        expect(regionContains({ ...base, aperture: 90 }, { x: -1, y: 0 })).toBe(false);
        expect(regionContains({ ...base, aperture: 10, angle: 90 }, { x: 0, y: 90 })).toBe(true);
        expect(regionContains({ ...base, shape: 'square', angle: 45 }, { x: 70, y: 0 })).toBe(true);
        expect(regionContains({ ...base, shape: 'square', angle: 45 }, { x: 72, y: 0 })).toBe(false);
        for (const shape of ['line', 'ray', 'segment'] as const) {
            expect(regionContains({ ...base, shape }, { x: 50, y: 10 })).toBe(true);
            expect(regionContains({ ...base, shape }, { x: 50, y: 10.1 })).toBe(false);
            expect(regionContains({ ...base, shape }, { x: -1, y: 0 })).toBe(shape === 'line');
            expect(regionContains({ ...base, shape }, { x: 101, y: 0 })).toBe(shape !== 'segment');
        }
    });
    it('supports concavity and rejects self intersections and invalid references', () => {
        const vertices = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 30 }, { x: 30, y: 30 }, { x: 30, y: 100 }, { x: 0, y: 100 }];
        const r = { ...base, shape: 'polygon' as const, vertices };
        regionConfig({ ...r });
        expect(regionContains(r, { x: 30, y: 80 })).toBe(true);
        expect(regionContains(r, { x: 80, y: 80 })).toBe(false);
        expect(() => regionConfig({ ...r, vertices: [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }, { x: 50, y: 0 }] })).toThrow();
        expect(() => regionConfig({ ...r, vertices: Array.from({ length: 33 }, () => ({ x: 0, y: 0 })) })).toThrow();
        expect(() => transformedRegion({ ...base, movable: false }, '[1,0,0]')).toThrow();
        expect(() => transformedRegion(base, '[0,0,null]')).toThrow();
    });
    // 真人 2026-11-26：自定义形状改成画布上直接增／删／拖顶点。这一条钉的是「编辑那一路只算怎么改
    // 顶点清单，合不合法仍然只有 `regionConfig` 一处判」——编辑器不得自己再写一遍校验，
    // 也不能因为拖出一个自交形状就提前报错拦作者（保存那一道闸一字未动）。
    it('shape editing helpers move vertices around without duplicating the validity check', () => {
        // 吸附档位与工坊地图编辑器同一格距（`MapCanvas.tsx` 的 snapPoint 步长 24，另一条判据跨文件比）。
        expect(REGION_SNAP_STEP).toBe(24);
        expect(snapVertex({ x: 37, y: 10 }, true)).toEqual({ x: 48, y: 0 });
        // 吸附关掉也落到整数：作品里存的是能稳定比较、也能被 AI 原样写回来的数。
        expect(snapVertex({ x: 37.6, y: -10.4 }, false)).toEqual({ x: 38, y: -10 });
        const square = [{ x: -60, y: -60 }, { x: 60, y: -60 }, { x: 60, y: 60 }, { x: -60, y: 60 }];
        expect(shapeBounds(square)).toEqual({ left: -60, top: -60, right: 60, bottom: 60 });
        expect(edgeMidpoint({ x: -60, y: -60 }, { x: 60, y: -60 })).toEqual({ x: 0, y: -60 });
        // 边中点插入：新点必须留在该边正中（吸附开着也不许把它甩离轮廓，否则插入即变形），且照常过校验。
        const pinned = insertVertexAfter(square, 0, undefined, true);
        expect(pinned.length).toBe(5);
        expect(pinned[1]).toEqual({ x: 0, y: -60 });
        regionConfig({ ...DEFAULT_REGION, shape: 'polygon', references: 0, vertices: pinned });
        // 自由放置（双击空白处）才按吸附档位落点。
        expect(insertVertexAfter(square, 0, { x: 37, y: 61 }, true)[1]).toEqual({ x: 48, y: 72 });
        // 「添加顶点」按钮没有指针位置可参考：落进最长那条边的中点，至少还在轮廓上。
        expect(longestEdge([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 30 }, { x: 0, y: 30 }])).toBe(1);
        // 上下限：满 32 个插不进去、只剩 3 个删不掉，界面据此禁用按钮。
        const maxed = Array.from({ length: REGION_VERTEX_LIMITS.max }, (_, i) => ({ x: i, y: 0 }));
        expect(canAddVertex(maxed)).toBe(false);
        expect(insertVertexAfter(maxed, 0, { x: 5, y: 5 }).length).toBe(REGION_VERTEX_LIMITS.max);
        const triangle = [{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 0, y: 24 }];
        expect(canRemoveVertex(triangle)).toBe(false);
        expect(removeVertexAt(triangle, 0).length).toBe(3);
        expect(removeVertexAt(square, 1).length).toBe(3);
        // 每一步都换新数组、不动传进去那份（React 按引用比较，就地改会让画布停在旧形状上）。
        const moved = moveVertexTo(square, 1, { x: 100, y: -72 }, true);
        expect(square[1]).toEqual({ x: 60, y: -60 });
        expect(moved[1]).toEqual({ x: 96, y: -72 });
        expect(moveVertexTo(square, 9, { x: 0, y: 0 }).length).toBe(4);
        expect(nudgeVertex(square, 0, 1, 0, true)[0]).toEqual({ x: -36, y: -60 });
        expect(nudgeVertex(square, 0, 1, 0, false)[0]).toEqual({ x: -59, y: -60 });
        expect(nudgeDelta('ArrowUp')).toEqual({ x: 0, y: -1 });
        expect(nudgeDelta('a')).toBeUndefined();
        expect(setVertexField(square, 2, 'y', Number.NaN)[2]).toEqual({ x: 60, y: 60 });
        expect(setVertexField(square, 2, 'x', 120.4)[2]).toEqual({ x: 120, y: 60 });
        expect(translateVertices(square, { x: 30, y: 5 }, true)).toEqual([{ x: -36, y: -60 }, { x: 84, y: -60 }, { x: 84, y: 60 }, { x: -36, y: 60 }]);
        // 拖出来的合法形状过校验，拖成自交的那一份仍旧只有 `regionConfig` 判死。
        regionConfig({ ...DEFAULT_REGION, shape: 'polygon', references: 0, vertices: moved });
        expect(() => regionConfig({ ...DEFAULT_REGION, shape: 'polygon', references: 0, vertices: moveVertexTo(square, 2, { x: -120, y: 60 }, false) })).toThrow();
    });
    it('defaults coincident line references to zero degrees and allows a zero-length segment', () => {
        for (const shape of ['line', 'ray', 'segment'] as const) {
            const region = resolveRegion({ ...DEFAULT_REGION, shape, references: 2 }, { origin: 0, end: 0, width: 20 }, () => ({ x: 10, y: 20 }));
            expect(region.angle).toBe(0);
            expect(region.size).toBe(0);
            expect(regionContains(region, { x: 10, y: 20 })).toBe(true);
            expect(regionContains(region, { x: 10, y: 30 })).toBe(true);
            expect(regionContains(region, { x: 10, y: 30.01 })).toBe(false);
            expect(regionContains(region, { x: 110, y: 20 })).toBe(shape !== 'segment');
            expect(regionContains(region, { x: 9, y: 20 })).toBe(shape === 'line');
        }
        expect(() => resolveRegion({ ...DEFAULT_REGION, references: 0 }, { x: 0, y: 0, angle: 0, size: 0, aperture: 360 }, () => ({ x: 0, y: 0 }))).toThrow();
        expect(() => resolveRegion({ ...DEFAULT_REGION, shape: 'segment', references: 2 }, { origin: 0, end: 0, width: 0 }, () => ({ x: 0, y: 0 }))).toThrow();
    });
    it('returns stable center-based hits, including self, with explicit KO filtering', () => {
        const panels = [{ id: 'b', x: 100, y: 0, type: 'neutral' as const, exits: [] }, { id: 'a', x: 0, y: 0, type: 'neutral' as const, exits: [] }], players = [{ id: 'me', position: 'a', ko: false }, { id: 'ko', position: 'b', ko: true }, { id: 'other', position: 'a', ko: false }];
        expect(regionHits(base, panels, players)).toEqual({ panels: ['b', 'a'], units: ['me', 'other'] });
        expect(regionHits({ ...base, includeKO: true }, panels, players).units).toEqual(['me', 'ko', 'other']);
    });
    // 真人 2026-11-26 新加的一条：「再加入一个"排除基准玩家"的选项，默认关闭（也就是不排除）」，并补一句
    // 「只排除第一个参照玩家（也就是代表射线原点/扇形圆心等的那个）」。三段各钉一遍：配置校验（默认值、
    // 0 参照收成 false、非布尔报错）、区域解析（只有单位／玩家参照才记下基准玩家；开关没勾就干脆不写这个键，
    // 老内容的区域对象形状一字不变）、命中判定（只排掉那一位，别人一个不少）。
    it('excludes only the first reference player, and only when that option is on', () => {
        const panels = [{ id: 'b', x: 100, y: 0, type: 'neutral' as const, exits: [] }, { id: 'a', x: 0, y: 0, type: 'neutral' as const, exits: [] }], players = [{ id: 'me', position: 'a', ko: false }, { id: 'ko', position: 'b', ko: true }, { id: 'other', position: 'a', ko: false }];
        expect(DEFAULT_REGION.excludeOriginPlayer).toBe(false);
        expect(regionConfig({ ...DEFAULT_REGION, references: 1 }).excludeOriginPlayer).toBe(false);   // 旧作品没这一条＝不排除
        expect(regionConfig({ ...DEFAULT_REGION, references: 1, excludeOriginPlayer: true }).excludeOriginPlayer).toBe(true);
        expect(regionConfig({ ...DEFAULT_REGION, shape: 'square', references: 0, excludeOriginPlayer: true }).excludeOriginPlayer).toBe(false); // 没有参照＝没人可排
        expect(() => regionConfig({ ...DEFAULT_REGION, references: 1, excludeOriginPlayer: 'yes' })).toThrow();
        const point = () => ({ x: 0, y: 0 });
        const unit = resolveRegion({ ...DEFAULT_REGION, shape: 'square', references: 1, excludeOriginPlayer: true }, { origin: { $ref: 'unit', id: 'me' }, angle: 0, size: 100 }, point);
        expect(unit.originPlayer).toBe('me');
        expect(transformedRegion(unit, regionAnswer(unit)).originPlayer).toBe('me');   // 现场确认过之后仍然排得掉
        const panel = resolveRegion({ ...DEFAULT_REGION, shape: 'square', references: 1, excludeOriginPlayer: true }, { origin: { $ref: 'panel', id: 'a' }, angle: 0, size: 100 }, point);
        expect('originPlayer' in panel).toBe(false);                                    // 参照接格子：没有人可排，也不报错
        const off = resolveRegion({ ...DEFAULT_REGION, shape: 'square', references: 1 }, { origin: { $ref: 'unit', id: 'me' }, angle: 0, size: 100 }, point);
        expect('originPlayer' in off).toBe(false);                                      // 开关没勾＝区域对象一字不多
        expect(regionHits({ ...base, originPlayer: 'me' }, panels, players).units).toEqual(['me', 'other']);          // 只有开关那条没勾：照旧都算
        expect(regionHits({ ...base, excludeOriginPlayer: true }, panels, players).units).toEqual(['me', 'other']);  // 勾了但没记下基准（格子／0 参照）：也不排
        expect(regionHits({ ...base, excludeOriginPlayer: true, originPlayer: 'me' }, panels, players).units).toEqual(['other']);
        expect(regionHits({ ...base, excludeOriginPlayer: true, includeKO: true, originPlayer: 'me' }, panels, players).units).toEqual(['ko', 'other']);
    });
    // 引擎那一段也钉一遍：这张卡对每个命中单位造成 1 点，勾上之后基准玩家自己不再挨这一下，
    // 其余席位一分没变——排掉的只有第一个参照那一位。
    it('leaves the reference player out of the engine result when the option is on', () => {
        const run = (exclude: boolean) => {
            const s = setup(), card = regionCard('sector', 1);
            s.catalog.cards[card.id] = card;
            const area = card.effectGraph!.graphs[0].nodes.find(n => n.type === 'selectArea')!;
            area.config = { ...area.config, excludeOriginPlayer: exclude, rotatable: false };   // 关掉现场旋转＝不当场要人确认，这一次直接结算
            card.scripts = requireCompiledGraph(card.effectGraph!, card).scripts;
            return executeEffect(s, { sourceId: card.id, context: context(s, 'u0'), hook: 'onPlay' }).state.players.map(p => Number(p.hp));
        };
        const off = run(false), on = run(true);
        expect(off[0]).toBeLessThan(on[0]);      // 默认那趟基准玩家自己挨了一下，勾上之后没有
        expect(on.slice(1)).toEqual(off.slice(1)); // 其余席位一分没变：排掉的只有第一个参照那一位
    });
    it('uses two sector references for center and direction while keeping the independent radius', () => {
        const config = { ...DEFAULT_REGION, shape: 'sector', references: 2, movable: true, rotatable: true };
        expect(regionPorts(config).map(p => p.id)).toEqual(['actor', 'origin', 'end', 'size', 'aperture']);
        const region = resolveRegion(config, { origin: 0, end: 1, size: 100, aperture: 90 }, value => value === 0 ? { x: 0, y: 0 } : { x: 0, y: 10000 });
        expect(region.angle).toBe(90); expect(region.size).toBe(100);
        expect(region.movable).toBe(false); expect(region.rotatable).toBe(false);
        expect(regionContains(region, { x: 0, y: 100 })).toBe(true);
        expect(regionContains(region, { x: 0, y: 101 })).toBe(false);
        expect(regionContains(region, { x: 100, y: 0 })).toBe(false);
        const coincident = resolveRegion(config, { origin: 0, end: 0, size: 100, aperture: 90 }, () => ({ x: 0, y: 0 }));
        expect(coincident.angle).toBe(0); expect(coincident.size).toBe(100);
        expect(regionContains(coincident, { x: 100, y: 0 })).toBe(true);
        expect(regionContains(coincident, { x: 0, y: 100 })).toBe(false);
        const card = regionCard('sector', 2), s = setup(); s.catalog.cards[card.id] = card;
        const result = executeEffect(s, { sourceId: card.id, context: context(s, 'u0'), hook: 'onPlay' });
        expect(result.trace.error).toBeUndefined();
        expect(result.state.events.some(e => e.presentation?.type === 'area')).toBe(true);
    });
    it('compiles dynamic ports and roundtrips all shapes, while rejecting readonly placement', () => {
        const cards = (['square', 'sector', 'line', 'ray', 'segment', 'polygon'] as const).map(shape => regionCard(shape, shape === 'segment' ? 2 : ['line', 'ray'].includes(shape) ? 1 : 0));
        for (const c of cards)
            expect(requireCompiledGraph(c.effectGraph!, c).diagnostics.filter(d => d.severity === 'error')).toEqual([]);
        const pack = decodePack(encodePack({ format: 'orange-forge', version: CONTENT_VERSION, name: 'regions', definitions: cards }));
        expect(pack.definitions).toHaveLength(6);
        const c = regionCard();
        c.effectGraph!.graphs[0].kind = 'function';
        expect(compileEffectGraph(c.effectGraph!, c).diagnostics.some(d => d.severity === 'error')).toBe(true);
        expect(regionPorts({ shape: 'segment', references: 2 }).map(p => p.id)).toEqual(['actor', 'origin', 'end', 'width']);
    });
    it('pauses for another player, validates transforms, replays once and supports CPU fallback', () => {
        const s = setup(), card = regionCard();
        s.catalog.cards[card.id] = card;
        const graph = card.effectGraph!.graphs[0], area = graph.nodes.find(n => n.type === 'selectArea')!;
        area.values.x = s.catalog.maps[s.mapId].panels.find(p => p.id === s.players[0].position)!.x;
        area.values.y = s.catalog.maps[s.mapId].panels.find(p => p.id === s.players[0].position)!.y;
        card.scripts = requireCompiledGraph(card.effectGraph!, card).scripts;
        const activation = { sourceId: card.id, context: context(s, 'u0'), hook: 'onPlay' as const };
        const waiting = executeEffect(s, activation).state;
        expect(waiting.pending?.kind).toBe('area');
        expect(getPlayerView(waiting, 'spectator').pending?.area).toBeUndefined();
        expect(waiting.players[0].hp).toBe(s.players[0].hp);
        const saved = JSON.parse(JSON.stringify(waiting));
        const answer = regionAnswer(saved.pending.area);
        const done = applyCommand(saved, 'u0', { id: 'region-answer', choiceId: saved.pending.id, value: answer });
        expect(done.players[0].hp).toBe(Number(s.players[0].hp) - 1);
        expect(done.areaDisplay).toBeUndefined();
        expect(done.events.filter(e => e.presentation?.type === 'area')).toHaveLength(1);
        saved.players[0].cpu = true;
        expect(cpuCommand(saved)?.value).toBe(answer);
        const locked = { ...waiting, pending: { ...waiting.pending!, area: { ...waiting.pending!.area!, movable: false } } };
        expect(() => applyCommand(locked, 'u0', { id: 'bad', choiceId: locked.pending.id, value: '[999,999,0]' })).toThrow();
    });
    it('preview evaluates public pure inputs and marks execution outputs unknown without mutation', () => {
        const s = setup(), card = regionCard('sector', 1), view = getPlayerView(s, 'u0'), before = JSON.stringify(view);
        const area = card.effectGraph!.graphs[0].nodes.find(n => n.type === 'selectArea')!;
        const first = regionPreviews(card, view, 'u0')[0];
        expect(first.values.origin).toEqual({ $ref: 'unit', id: 'u0' });
        expect(first.unknown).toEqual([]);
        const random = createNode('random');
        card.effectGraph!.graphs[0].nodes.push(random);
        card.effectGraph!.graphs[0].edges.push({ id: 'random-size', source: random.id, sourcePort: 'value', target: area.id, targetPort: 'size', kind: 'data' });
        expect(regionPreviews(card, view, 'u0')[0].unknown).toContain('size');
        expect(JSON.stringify(view)).toBe(before);
    });
    it('keeps earlier confirmed circles public while another player chooses without consuming a fixed-circle answer', () => {
        const s = setup(), card = regionCard('sector', 1), g = card.effectGraph!.graphs[0], first = g.nodes.find(n => n.type === 'selectArea')!;
        first.values.aperture = 360;
        const second = createNode('selectArea');
        second.config = { ...DEFAULT_REGION, references: 0, movable: true };
        second.values = { x: 99999, y: 99999, angle: 0, size: 5, aperture: 90, actor: { $ref: 'unit', id: s.players[1].id } };
        g.nodes.push(second);
        g.edges.find(e => e.kind === 'exec' && e.source === first.id)!.source = second.id;
        g.edges.push({ id: 'second', source: first.id, sourcePort: 'next', target: second.id, targetPort: 'in', kind: 'exec' });
        card.scripts = requireCompiledGraph(card.effectGraph!, card).scripts;
        s.catalog.cards[card.id] = card;
        const activation = { sourceId: card.id, context: context(s, 'u0'), hook: 'onPlay' as const }, waiting = executeEffect(s, activation).state;
        expect(waiting.pending?.actor).toBe(s.players[1].id);
        expect(waiting.effect?.answers).toEqual([]);
        expect(waiting.areaDisplay?.aperture).toBe(360);
        expect(getPlayerView(waiting, 'spectator').areaDisplay).toEqual(waiting.areaDisplay);
        expect(getPlayerView(waiting, 'spectator').pending?.area).toBeUndefined();
        const done = executeEffect(waiting, activation, [regionAnswer(waiting.pending!.area!)]);
        expect(done.trace.error).toBeUndefined();
        expect(done.state.events.filter(e => e.presentation?.type === 'area')).toHaveLength(2);
        expect(done.state.areaDisplay).toBeUndefined();
        s.capturePresentation = true;
        const result = executeEffect(s, activation, [regionAnswer(waiting.pending!.area!)]).state;
        expect(result.events.filter(e => e.presentation?.type === 'area').every(e => e.snapshot?.areaDisplay)).toBe(true);
        expect(capturePresentation(result).areaDisplay).toBeUndefined();
    });
    it('previews regions in shared procedures', () => {
        const s = setup(), card = regionCard('sector', 0), procedure = structuredClone(card.effectGraph!.graphs[0]);
        procedure.kind = 'procedure';
        delete procedure.hook;
        const shared = { id: 'region-shared', kind: 'subgraph' as const, name: '共享选区', author: '', revision: 1, description: '', scripts: [], entryGraphId: procedure.id, effectGraph: { version: 2 as const, graphs: [procedure], variables: [], records: [] } };
        s.catalog.subgraphs = { ...s.catalog.subgraphs, [shared.id]: shared };
        const root = card.effectGraph!.graphs[0];
        root.nodes = root.nodes.filter(n => n.type === 'entry');
        root.edges = [];
        const call = createNode('call');
        call.config = subgraphReference(shared);
        root.nodes.push(call);
        root.edges.push({ id: 'shared-call', kind: 'exec', source: root.nodes[0].id, sourcePort: 'next', target: call.id, targetPort: 'in' });
        const items = regionPreviews(card, getPlayerView(s, 'u0'), 'u0');
        expect(items).toHaveLength(1);
        expect(items[0].label).toContain(shared.name);
        expect(items[0].unknown).toEqual([]);
    });
    it('drops an undescribable region node from the private preview instead of throwing', () => {
        const view = getPlayerView(setup(), 'u0');
        // ① 整件作品只有这一个选区节点、而它的配置描述不出来：预览是空的，不是把对局页带走
        // （那颗「预览区域」按钮按 items.length 决定画不画，抛出去会让整页白掉）。
        const alone = regionCard('square', 0), aloneArea = alone.effectGraph!.graphs[0].nodes.find(n => n.type === 'selectArea')!;
        aloneArea.config = { shape: 'square', references: 2, movable: false, rotatable: false, includeKO: false, vertices: DEFAULT_REGION.vertices };
        expect(() => regionPreviews(alone, view, 'u0')).not.toThrow();
        expect(regionPreviews(alone, view, 'u0')).toEqual([]);
        // 静态那道闸照样拦着这份配置：兜底只用于这一处渲染，不是把不合法的选区放过去。
        expect(compileEffectGraph(alone.effectGraph!, alone).diagnostics.some(d => d.severity === 'error')).toBe(true);
        // ② 同一张图里另一个选区是好的，它照常进预览清单。
        const card = regionCard('square', 0), graph = card.effectGraph!.graphs[0], good = graph.nodes.find(n => n.type === 'selectArea')!;
        const broken = createNode('selectArea');
        broken.config = { shape: 'polygon', references: 0, movable: true, rotatable: true, includeKO: false, vertices: [{ x: 0, y: 0 }, { x: 40, y: 40 }] };
        broken.values = { x: 10, y: 10, angle: 0 };
        graph.nodes.push(broken);
        const continuation = graph.edges.find(e => e.kind === 'exec' && e.source === good.id)!;
        continuation.source = broken.id;
        graph.edges.push({ id: 'broken-after-good', kind: 'exec', source: good.id, sourcePort: 'next', target: broken.id, targetPort: 'in' });
        expect(regionPreviews(card, view, 'u0').map(i => i.node.id)).toEqual([good.id]);
    });
});
