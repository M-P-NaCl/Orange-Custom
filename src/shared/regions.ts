import type { MapPoint, Panel, Player, Value } from './types';
import { t, type GraphPort } from './graph/types';
import { tx } from './text';
export const REGION_SHAPES = ['square', 'sector', 'line', 'ray', 'segment', 'polygon'] as const;
export type RegionShape = typeof REGION_SHAPES[number];
export function regionReferenceCounts(shape: RegionShape): readonly number[] {
    return shape === 'segment' ? [2] : ['line', 'ray'].includes(shape) ? [1, 2] : shape === 'sector' ? [0, 1, 2] : [0, 1];
}
export interface RegionConfig {
    shape: RegionShape;
    references: number;
    movable: boolean;
    rotatable: boolean;
    includeKO: boolean;
    vertices: MapPoint[];
}
export interface Region extends RegionConfig {
    x: number;
    y: number;
    angle: number;
    size: number;
    aperture: number;
    width: number;
}
export const DEFAULT_REGION: RegionConfig = { shape: 'sector', references: 1, movable: false, rotatable: true, includeKO: false, vertices: [{ x: -60, y: -60 }, { x: 60, y: -60 }, { x: 60, y: 60 }, { x: -60, y: 60 }] };
const fail = (): never => { throw new Error(tx('region.invalid')); };
const finite = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1000000 ? v : fail();
const cross = (a: MapPoint, b: MapPoint, c: MapPoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const onEdge = (p: MapPoint, a: MapPoint, b: MapPoint) => Math.abs(cross(a, b, p)) <= 1e-7 * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)) && p.x >= Math.min(a.x, b.x) - 1e-7 && p.x <= Math.max(a.x, b.x) + 1e-7 && p.y >= Math.min(a.y, b.y) - 1e-7 && p.y <= Math.max(a.y, b.y) + 1e-7;
export function regionConfig(raw: Record<string, unknown>): RegionConfig {
    const c = { ...DEFAULT_REGION, ...raw } as RegionConfig;
    if (!REGION_SHAPES.includes(c.shape) || !regionReferenceCounts(c.shape).includes(c.references))
        fail();
    for (const k of ['movable', 'rotatable', 'includeKO'] as const)
        if (typeof c[k] !== 'boolean')
            fail();
    if (!Array.isArray(c.vertices) || c.vertices.length < 3 || c.vertices.length > 32)
        fail();
    c.vertices.forEach(p => { finite(p.x); finite(p.y); });
    if (c.shape === 'polygon') {
        const vs = c.vertices, n = vs.length;
        let area = 0;
        for (let i = 0; i < n; i++) {
            const a = vs[i], b = vs[(i + 1) % n];
            if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-7)
                fail();
            area += a.x * b.y - b.x * a.y;
            const c = vs[(i + 2) % n];
            if (Math.abs(cross(a, b, c)) < 1e-7 && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0)
                fail();
            for (let j = i + 1; j < n; j++) {
                if (j === i + 1 || i === 0 && j === n - 1)
                    continue;
                const c = vs[j], d = vs[(j + 1) % n];
                if (onEdge(a, c, d) || onEdge(b, c, d) || onEdge(c, a, b) || onEdge(d, a, b) || cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0)
                    fail();
            }
        }
        if (Math.abs(area) < 1e-7)
            fail();
    }
    return { ...c, movable: c.references === 0 && c.movable, rotatable: c.references < 2 && c.rotatable };
}
export function regionPorts(raw: Record<string, unknown>): GraphPort[] {
    const c = regionConfig(raw), p = (id: string, type: GraphPort['type'], value?: Value): GraphPort => ({ id, label: regionLabel(id), type, ...(value !== undefined ? { default: value } : {}) });
    const ports = [p('actor', t.optional(t.object('player')), null)];
    if (c.references)
        ports.push(p('origin', { kind: 'object', object: 'unit', alternatives: ['panel'] }));
    else
        ports.push(p('x', t.finite, 450), p('y', t.finite, 380));
    if (c.references === 2)
        ports.push(p('end', { kind: 'object', object: 'unit', alternatives: ['panel'] }));
    else
        ports.push(p('angle', t.finite, 0));
    if (['square', 'sector'].includes(c.shape))
        ports.push(p('size', t.finite, 120));
    if (c.shape === 'sector')
        ports.push(p('aperture', t.finite, 360));
    if (['line', 'ray', 'segment'].includes(c.shape))
        ports.push(p('width', t.finite, 48));
    return ports;
}
export function resolveRegion(raw: Record<string, unknown>, inputs: Record<string, Value>, point: (v: Value) => MapPoint): Region {
    const c = regionConfig(raw), a = c.references ? point(inputs.origin) : { x: finite(inputs.x), y: finite(inputs.y) };
    let angle = c.references === 2 ? 0 : finite(inputs.angle), size = ['square', 'sector'].includes(c.shape) ? finite(inputs.size) : 120;
    if (c.references === 2) {
        const b = point(inputs.end), dx = b.x - a.x, dy = b.y - a.y;
        if (c.shape !== 'sector') size = Math.hypot(dx, dy);
        angle = dx === 0 && dy === 0 ? 0 : Math.atan2(dy, dx) * 180 / Math.PI;
    }
    const aperture = c.shape === 'sector' ? finite(inputs.aperture) : 360, width = ['line', 'ray', 'segment'].includes(c.shape) ? finite(inputs.width) : 48;
    if (size < 0 || size === 0 && !['line', 'ray', 'segment'].includes(c.shape) || width <= 0 || aperture <= 0 || aperture > 360)
        fail();
    return { ...c, ...a, angle, size, aperture, width };
}
export function transformedRegion(base: Region, answer: string): Region {
    let values: unknown;
    try {
        values = JSON.parse(answer);
    }
    catch {
        fail();
    }
    if (!Array.isArray(values) || values.length !== 3)
        fail();
    const [x, y, angle] = (values as unknown[]).map(finite);
    if ((!base.movable && (x !== base.x || y !== base.y)) || (!base.rotatable && angle !== base.angle))
        fail();
    return { ...base, x, y, angle };
}
export const regionAnswer = (r: Region) => JSON.stringify([r.x, r.y, r.angle]);
export function regionContains(r: Region, p: MapPoint): boolean {
    const a = r.angle * Math.PI / 180, dx = p.x - r.x, dy = p.y - r.y, x = dx * Math.cos(a) + dy * Math.sin(a), y = -dx * Math.sin(a) + dy * Math.cos(a), e = 1e-7;
    if (r.shape === 'square')
        return Math.abs(x) <= r.size / 2 + e && Math.abs(y) <= r.size / 2 + e;
    if (r.shape === 'sector')
        return Math.hypot(x, y) <= r.size + e && (r.aperture === 360 || Math.hypot(x, y) <= e || Math.abs(Math.atan2(y, x) * 180 / Math.PI) <= r.aperture / 2 + e);
    if (['line', 'ray', 'segment'].includes(r.shape))
        return Math.abs(y) <= r.width / 2 + e && (r.shape === 'line' || x >= -e) && (r.shape !== 'segment' || x <= r.size + e);
    let inside = false;
    const q = { x, y }, v = r.vertices;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
        if (onEdge(q, v[j], v[i]))
            return true;
        if ((v[i].y > y) !== (v[j].y > y) && x < (v[j].x - v[i].x) * (y - v[i].y) / (v[j].y - v[i].y) + v[i].x)
            inside = !inside;
    }
    return inside;
}
export function regionHits(r: Region, panels: readonly Panel[], players: readonly Pick<Player, 'id' | 'position' | 'ko'>[]) { const ids = panels.filter(p => regionContains(r, p)).map(p => p.id); const set = new Set(ids); return { panels: ids, units: players.filter(p => set.has(p.position) && (r.includeKO || !p.ko)).map(p => p.id) }; }
export function regionPath(r: Region): string {
    if (r.shape === 'square') {
        const h = r.size / 2;
        return `M ${-h} ${-h} h ${r.size} v ${r.size} h ${-r.size} Z`;
    }
    if (r.shape === 'sector') {
        if (r.aperture === 360)
            return `M ${r.size} 0 A ${r.size} ${r.size} 0 1 1 ${-r.size} 0 A ${r.size} ${r.size} 0 1 1 ${r.size} 0 Z`;
        const a = r.aperture * Math.PI / 360, x = r.size * Math.cos(a), y = r.size * Math.sin(a);
        return `M 0 0 L ${x} ${-y} A ${r.size} ${r.size} 0 ${r.aperture > 180 ? 1 : 0} 1 ${x} ${y} Z`;
    }
    if (r.shape === 'polygon')
        return r.vertices.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ') + ' Z';
    const start = r.shape === 'line' ? -3000000 : 0, end = r.shape === 'segment' ? r.size : 3000000;
    return `M ${start} ${-r.width / 2} H ${end} V ${r.width / 2} H ${start} Z`;
}
const REGION_LABELS: Record<string, string> = { actor: 'region.actor', origin: 'region.origin', end: 'region.end', x: 'region.x', y: 'region.y', angle: 'region.angle', size: 'region.size', aperture: 'region.aperture', width: 'region.width', square: 'region.square', sector: 'region.sector', line: 'region.line', ray: 'region.ray', segment: 'region.segment', polygon: 'region.polygon', movable: 'region.movable', rotatable: 'region.rotatable', includeKO: 'region.include_ko' };
export const regionLabel = (key: string) => tx(REGION_LABELS[key]);
