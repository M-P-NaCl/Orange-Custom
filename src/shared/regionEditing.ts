import type { MapPoint } from './types';
import { REGION_VERTEX_LIMITS } from './regions';

/*
 * 自定义形状（多边形）的**编辑**几何。放在这里而不是 `RegionConfig.tsx` 里，是为了让工坊画布、
 * 逐点输入区与单测共用同一份算法（同 `shared/regions.ts` 那份「判定只有一份」的口径）。
 *
 * 这里只有「怎么改一份顶点清单」，**没有校验**：形状合不合法（3～32 点、不自交、不回折、非零面积）
 * 仍然只有 `regions.ts` 的 `regionConfig` 说了算，编辑器一路改下去、保存时那一道闸一字未动。
 * 所以越界的操作（第 33 个点、删到只剩 2 个）在这里**原样返回**而不是抛错：界面按 `canAddVertex`
 * 与 `canRemoveVertex` 把按钮禁用，硬塞进来的内容照样由保存那一道拦下。
 */

/**
 * 拖点／加点的吸附档位，与工坊地图编辑器 `MapCanvas.tsx` 的 `snapPoint` 同一格距（24）。
 * 吸附关掉时仍落到**整数**坐标：`regionConfig` 允许小数，但作品里存整数更干净，
 * 也和现场确认时 `regionAnswer` 对 X／Y／角度取整的口径一致。
 */
export const REGION_SNAP_STEP = 24;

/** 逐点输入框改的是哪一根轴。 */
export type VertexField = 'x' | 'y';

export const canAddVertex = (vertices: readonly MapPoint[]) => vertices.length < REGION_VERTEX_LIMITS.max;
export const canRemoveVertex = (vertices: readonly MapPoint[]) => vertices.length > REGION_VERTEX_LIMITS.min;

/** 落点取整：吸附开着按 24 的网格，关着只取整数（两种都是作品里能稳定比较的数）。 */
export function snapVertex(point: MapPoint, snap: boolean, step = REGION_SNAP_STEP): MapPoint {
    const round = (value: number) => snap ? Math.round(value / step) * step : Math.round(value);
    return { x: round(point.x), y: round(point.y) };
}

/** 一条边的中点（纯几何，不吸附）：边上手柄就地插入的就是这一颗。 */
export function edgeMidpoint(a: MapPoint, b: MapPoint): MapPoint {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * 最长那条边的序号（在该边之后插入）。
 * 「添加顶点」那颗按钮没有指针位置可参考，落进最长那条边的中点，至少保证新点还在轮廓上；
 * 以前那边是写死追加 `{x:0,y:100}`，凹形或小块形状上常常落在图形里面，看不出加到哪去了。
 */
export function longestEdge(vertices: readonly MapPoint[]): number {
    if (vertices.length < 2)
        return 0;
    let best = 0, length = -1;
    for (let i = 0; i < vertices.length; i++) {
        const a = vertices[i], b = vertices[(i + 1) % vertices.length];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d > length) {
            length = d;
            best = i;
        }
    }
    return best;
}

/**
 * 在 `edge` 这条边之后插入一个顶点；不给落点就落在该边中点。满了 32 个原样返回。
 * 中点那一路**不按网格吸附**：吸附开着也把它留在那条边上（否则插入即变形，新点会从轮廓上翘出去），
 * 只取整数。自由放置的落点（双击空白处追加）才按当前吸附档位。
 */
export function insertVertexAfter(vertices: readonly MapPoint[], edge: number, point?: MapPoint, snap = true): MapPoint[] {
    const list = vertices.map(p => ({ ...p }));
    if (!canAddVertex(list))
        return list;
    const n = list.length || 1;
    const i = ((Math.trunc(edge) % n) + n) % n;
    const at = point ?? edgeMidpoint(list[i], list[(i + 1) % list.length] ?? list[i]);
    list.splice(i + 1, 0, point ? snapVertex(at, snap) : snapVertex(at, false));
    return list;
}

/** 删掉第 `index` 个点；只剩 3 个时原样返回（三角形不能再减）。 */
export function removeVertexAt(vertices: readonly MapPoint[], index: number): MapPoint[] {
    const list = vertices.map(p => ({ ...p }));
    if (!canRemoveVertex(list) || index < 0 || index >= list.length)
        return list;
    list.splice(index, 1);
    return list;
}

/** 把第 `index` 个点挪到 `point`（按下限档位吸附）。序号越界原样返回，免得拖到一半换形状时甩异常。 */
export function moveVertexTo(vertices: readonly MapPoint[], index: number, point: MapPoint, snap = true): MapPoint[] {
    const list = vertices.map(p => ({ ...p }));
    if (index < 0 || index >= list.length)
        return list;
    list[index] = snapVertex(point, snap);
    return list;
}

/** 逐点输入框那一路：只改一根轴，另一根照常取整口径处理（输入框本身就是整数档）。 */
export function setVertexField(vertices: readonly MapPoint[], index: number, field: VertexField, value: number): MapPoint[] {
    const list = vertices.map(p => ({ ...p }));
    if (index < 0 || index >= list.length)
        return list;
    list[index] = { ...list[index], [field]: Number.isFinite(value) ? Math.round(value) : list[index][field] };
    return list;
}

/** 选中顶点后用方向键微调：吸附开着一步 24，关着一步 1（Shift 反相由调用方换 `snap` 传进来）。 */
export function nudgeVertex(vertices: readonly MapPoint[], index: number, dx: number, dy: number, snap: boolean): MapPoint[] {
    const unit = snap ? REGION_SNAP_STEP : 1;
    const list = vertices.map(p => ({ ...p }));
    if (index < 0 || index >= list.length)
        return list;
    list[index] = { x: list[index].x + dx * unit, y: list[index].y + dy * unit };
    return list;
}

/** 方向键对应的位移；不是方向键返回 undefined（调用方据此放行给浏览器）。 */
export function nudgeDelta(key: string): MapPoint | undefined {
    return key === 'ArrowUp' ? { x: 0, y: -1 } : key === 'ArrowDown' ? { x: 0, y: 1 } : key === 'ArrowLeft' ? { x: -1, y: 0 } : key === 'ArrowRight' ? { x: 1, y: 0 } : undefined;
}

/** 整份顶点表一起平移：拖原点十字那一路（锚点不动，形状跟着反向挪＝改形状相对锚点的偏移）。 */
export function translateVertices(vertices: readonly MapPoint[], delta: MapPoint, snap = true): MapPoint[] {
    const shift = snapVertex(delta, snap);
    return vertices.map(p => ({ x: p.x + shift.x, y: p.y + shift.y }));
}

/** 外接框，给「适应形状」那颗按钮取景用；空表回落到一格的范围，避免出现零宽高。 */
export function shapeBounds(vertices: readonly MapPoint[]): { left: number; top: number; right: number; bottom: number } {
    if (!vertices.length)
        return { left: -REGION_SNAP_STEP, top: -REGION_SNAP_STEP, right: REGION_SNAP_STEP, bottom: REGION_SNAP_STEP };
    const xs = vertices.map(p => p.x), ys = vertices.map(p => p.y);
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}
