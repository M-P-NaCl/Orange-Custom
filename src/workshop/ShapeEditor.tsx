import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { RegionOverlay } from '../components/RegionOverlay';
import { DEFAULT_REGION, REGION_VERTEX_LIMITS, type Region } from '../shared/regions';
import {
    REGION_SNAP_STEP, canAddVertex, canRemoveVertex, insertVertexAfter, longestEdge, moveVertexTo, nudgeDelta,
    nudgeVertex, removeVertexAt, setVertexField, shapeBounds, snapVertex, translateVertices, type VertexField,
} from '../shared/regionEditing';
import type { MapPoint } from '../shared/types';
import { tp, tx } from '../shared/text';
import { HelpTip } from '../components/HelpTip';

/*
 * 自定义形状（多边形）的直接编辑器，只在「设置区域形状」里选中「自定义多边形」时挂上
 * （真人 2026-11-26：以前只能逐点填局部坐标，「手工调整时非常不直观且难以估测形状」）。
 *
 * 三条口径写在这里，改之前先读：
 * ① **画法不重写一遍**：形状本体是 `<RegionOverlay instant/>`，与工坊那张小预览、预览弹窗、对局棋盘
 *    同一份渐变＋底线＋实线边界，颜色只有 `--region-tint` 一个来源（浅色在 minimal.css、深色在
 *    theme-dark.css）。这一层不传 `change`，所以它自己不接指针，点得到的是下面那几类手柄。
 * ② **判定只有一份**：这里只算「怎么改顶点清单」（`shared/regionEditing.ts`），合不合法仍由
 *    `shared/regions.ts` 的 `regionConfig` 在按「保存区域设置」时说了算，界面不自校验、也不提前拦。
 * ③ **手柄不复写颜色**：本文件里不许出现 hex，尺寸一律写成「屏幕像素／镜头比例」，
 *    于是放大缩小把手不会变大变小。这条被 tests/region-visual.test.ts 钉着。
 *
 * 指针换算与镜头沿用工坊地图编辑器 `workshop/MapCanvas.tsx` 那一套（viewBox 绑 camera、滚轮缩放、
 * 拖动平移），所以两个画布的手感一致。
 */

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type Camera = { x: number; y: number; scale: number };
type Gesture = {
    pointer: number;
    kind: 'pan' | 'vertex' | 'origin';
    index: number;
    start: MapPoint;
    screen: { x: number; y: number };
    camera: Camera;
    /** 手势开始时的顶点表：拖动过程中每帧都从它算，不读实时状态，免得来回漂。 */
    base: MapPoint[];
    /** 按下还没到拖动手势阈值时的标志；第一次真的动了才把撤销点压进栈。 */
    pushed: boolean;
    moved: boolean;
    /** 拖原点十字那一路的实时位移（吸附档位下按格取整，所以手柄会吸到网格上）。 */
    shift?: MapPoint;
};
const HIT_RADIUS = 11, NODE_RADIUS = 5.5, MID_RADIUS = 4.5, LABEL_OFFSET = 9, LABEL_FONT = 11;

export function ShapeEditor({ vertices, change }: { vertices: MapPoint[]; change: (next: MapPoint[]) => void }) {
    const svg = useRef<SVGSVGElement>(null);
    const prefix = useId();
    const gesture = useRef<Gesture | undefined>(undefined);
    const space = useRef(false);
    const fitted = useRef(false);
    // 撤销／重做栈：一步＝一次画布操作（一次拖动、一次加点、一次删点），不是每帧一条。
    const past = useRef<MapPoint[][]>([]), future = useRef<MapPoint[][]>([]);
    const [steps, setSteps] = useState({ past: 0, future: 0 });
    const [size, setSize] = useState({ x: 1, y: 1 });
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 });
    const [snap, setSnap] = useState(true);
    const [selected, setSelected] = useState<number | undefined>(undefined);
    const [originShift, setOriginShift] = useState<MapPoint | undefined>(undefined);

    useLayoutEffect(() => {
        const node = svg.current!;
        const measure = () => {
            const box = node.getBoundingClientRect();
            if (box.width && box.height) setSize({ x: box.width, y: box.height });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    // 第一次量到尺寸就把视野框到形状上：作者打开对话框时不需要先手动缩放才看得到整个轮廓。
    useLayoutEffect(() => {
        if (size.x <= 1 || fitted.current)
            return;
        fitted.current = true;
        fit();
    }, [size]);

    useEffect(() => {
        const node = svg.current!;
        const wheel = (event: WheelEvent) => {
            if (!event.ctrlKey && !event.metaKey) return;
            const matrix = node.getScreenCTM();
            if (!matrix)
                return;
            event.preventDefault();
            // 绕指针缩放，与 MapCanvas 同一条写法（`zoom` 内部用函数式 setState，所以这里读不到旧的 camera 也没关系）。
            const anchor = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
            zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, { x: anchor.x, y: anchor.y });
        };
        node.addEventListener('wheel', wheel, { passive: false });
        return () => node.removeEventListener('wheel', wheel);
    }, []);

    function pushHistory(base: MapPoint[]) {
        past.current = [...past.current.slice(-49), base.map(p => ({ ...p }))];
        future.current = [];
        setSteps({ past: past.current.length, future: future.current.length });
    }
    function undo() {
        const previous = past.current.at(-1);
        if (!previous)
            return;
        past.current = past.current.slice(0, -1);
        future.current = [...future.current, vertices.map(p => ({ ...p }))].slice(-50);
        setSelected(undefined);
        change(previous);
        setSteps({ past: past.current.length, future: future.current.length });
    }
    function redo() {
        const next = future.current.at(-1);
        if (!next)
            return;
        future.current = future.current.slice(0, -1);
        past.current = [...past.current, vertices.map(p => ({ ...p }))].slice(-50);
        setSelected(undefined);
        change(next);
        setSteps({ past: past.current.length, future: future.current.length });
    }
    /** 一次性操作（加点／删点／键盘微调／逐点输入）走这里：先记撤销点，再交出去。 */
    function apply(next: MapPoint[]) {
        pushHistory(vertices);
        change(next);
    }

    function zoom(factor: number, anchor?: MapPoint) {
        if (gesture.current)
            return;
        setCamera(previous => {
            const scale = clamp(previous.scale * factor, 0.1, 4);
            const ratio = previous.scale / scale;
            return anchor
                ? { scale, x: anchor.x + (previous.x - anchor.x) * ratio, y: anchor.y + (previous.y - anchor.y) * ratio }
                : { ...previous, scale };
        });
    }

    function fit() {
        const box = shapeBounds(vertices);
        // 视野留出锚点那一圈余量：只看顶点外接框会把原点十字切掉一半。
        const pad = REGION_SNAP_STEP * 2;
        const left = Math.min(box.left, -pad) - pad, right = Math.max(box.right, pad) + pad;
        const top = Math.min(box.top, -pad) - pad, bottom = Math.max(box.bottom, pad) + pad;
        setCamera({
            x: (left + right) / 2, y: (top + bottom) / 2,
            scale: clamp(Math.min(size.x / (right - left), size.y / (bottom - top)), 0.1, 4),
        });
    }

    // 屏幕坐标 → 画布局部坐标（＝多边形顶点那套局部坐标）。与 MapCanvas 的 `world()` 同一算法。
    function world(event: { clientX: number; clientY: number; currentTarget: SVGSVGElement }): MapPoint {
        const box = event.currentTarget.getBoundingClientRect();
        return {
            x: camera.x + (event.clientX - box.left - size.x / 2) / camera.scale,
            y: camera.y + (event.clientY - box.top - size.y / 2) / camera.scale,
        };
    }

    function down(event: ReactPointerEvent<SVGSVGElement>) {
        if (gesture.current || (event.button !== 0 && event.button !== 1))
            return;
        const target = event.target as Element;
        const at = world(event);
        const base = {
            pointer: event.pointerId, start: at, screen: { x: event.clientX, y: event.clientY }, camera,
            base: vertices.map(p => ({ ...p })), pushed: false, moved: false, index: -1,
        };
        const mid = target.closest('[data-midpoint]');
        if (mid && canAddVertex(vertices)) {
            // 按住边上的圆点＝就地插入一个顶点，插入完这一次手势直接接着拖那颗新点（点一下就是插中点）。
            const edge = Number(mid.getAttribute('data-midpoint'));
            const next = insertVertexAfter(vertices, edge, undefined, snap);
            pushHistory(vertices);
            change(next);
            setSelected(edge + 1);
            gesture.current = { ...base, kind: 'vertex', index: edge + 1, base: next, pushed: true, moved: true };
        }
        else if (target.closest('[data-vertex]')) {
            const index = Number(target.closest('[data-vertex]')!.getAttribute('data-vertex'));
            setSelected(index);
            gesture.current = { ...base, kind: 'vertex', index };
        }
        else if (target.closest('[data-origin]')) {
            // 拖原点十字＝改形状相对锚点的偏移：十字跟着指针走，形状在屏幕上不动，交出去时顺带补一次视野，
            // 所以松手那一刻画面不跳（顶点坐标确实减掉了这段位移）。
            gesture.current = { ...base, kind: 'origin', index: 0 };
            setOriginShift({ x: 0, y: 0 });
        }
        else
            // 空白处按下就是平移（按住空格或中键也一样），与地图编辑器那一路一致；加顶点用双击。
            gesture.current = { ...base, kind: 'pan' };
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
    }

    function move(event: ReactPointerEvent<SVGSVGElement>) {
        const current = gesture.current;
        if (!current || current.pointer !== event.pointerId)
            return;
        const dx = event.clientX - current.screen.x, dy = event.clientY - current.screen.y;
        if (!current.moved && Math.hypot(dx, dy) < 4)
            return;
        // Shift 反相吸附档位：吸附开着时按住 Shift 逐单位精调，关着时按住 Shift 落回网格。
        const snapNow = snap !== event.shiftKey;
        if (current.kind === 'pan') {
            current.moved = true;
            setCamera({ ...current.camera, x: current.camera.x - dx / current.camera.scale, y: current.camera.y - dy / current.camera.scale });
            return;
        }
        if (!current.pushed) {
            pushHistory(current.base);
            current.pushed = true;
        }
        if (current.kind === 'vertex') {
            const point = world(event);
            const from = current.base[current.index] ?? { x: 0, y: 0 };
            change(moveVertexTo(current.base, current.index, { x: from.x + point.x - current.start.x, y: from.y + point.y - current.start.y }, snapNow));
            current.moved = true;
            return;
        }
        const point = world(event);
        const shift = snapVertex({ x: point.x - current.start.x, y: point.y - current.start.y }, snapNow);
        current.shift = shift;
        current.moved = true;
        setOriginShift(shift);
    }

    function finish(event: { pointerId: number }, cancelled: boolean) {
        const current = gesture.current;
        if (!current || current.pointer !== event.pointerId)
            return;
        gesture.current = undefined;
        if (svg.current?.hasPointerCapture(current.pointer))
            svg.current.releasePointerCapture(current.pointer);
        if (current.kind !== 'origin')
            return;
        const shift = current.shift;
        setOriginShift(undefined);
        if (cancelled || !shift || (!shift.x && !shift.y))
            return;
        pushHistory(current.base);
        change(translateVertices(current.base, { x: -shift.x, y: -shift.y }, snap));
        // 补一次视野，让「屏幕上的东西一动不动」：顶点坐标减掉位移、镜头同步减掉位移，两者抵消。
        setCamera(previous => ({ ...previous, x: previous.x - shift.x, y: previous.y - shift.y }));
    }

    function keys(event: ReactKeyboardEvent<SVGSVGElement>) {
        // 画布聚焦时这些键归编辑器。必须连 stopPropagation 一起挡：节点图那侧的删除与撤销挂在
        // window 级快捷键上，真人 2026-11-26 走查里按一次 Delete 同时删掉了顶点和整颗「选定区域」节点。
        const take = () => { event.preventDefault(); event.stopPropagation(); };
        const meta = event.ctrlKey || event.metaKey;
        if (meta && (event.key === 'z' || event.key === 'Z')) {
            take();
            if (event.shiftKey)
                redo();
            else
                undo();
            return;
        }
        if (meta && (event.key === 'y' || event.key === 'Y')) {
            take();
            redo();
            return;
        }
        if (event.code === 'Space') {
            take();
            space.current = true;
            return;
        }
        if (event.key === 'Escape') {
            const current = gesture.current;
            if (current?.kind === 'origin') {
                take();
                finish({ pointerId: current.pointer }, true);
            }
            return;
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
            if (selected !== undefined && canRemoveVertex(vertices)) {
                take();
                apply(removeVertexAt(vertices, selected));
                setSelected(undefined);
            }
            return;
        }
        const delta = nudgeDelta(event.key);
        if (delta && selected !== undefined) {
            take();
            apply(nudgeVertex(vertices, selected, delta.x, delta.y, snap !== event.shiftKey));
        }
    }

    const width = size.x / camera.scale, height = size.y / camera.scale;
    // 手柄与字号一律除以镜头比例＝屏幕上始终是那么大，放大缩小不会把手柄一起吹大。
    const px = (value: number) => value / camera.scale;
    const showLabels = camera.scale > 0.4;
    const shape: Region = {
        ...DEFAULT_REGION, shape: 'polygon', references: 0, movable: false, rotatable: false, vertices,
        x: 0, y: 0, angle: 0, size: REGION_SNAP_STEP * 5, aperture: 360, width: REGION_SNAP_STEP * 2,
    };
    const slide = originShift ?? { x: 0, y: 0 };

    return <div className="region-shape-editor">
      <div className="region-shape-tools">
        <HelpTip text={tx('region.shape_hint')} />
        <button className="button secondary" disabled={!steps.past} onClick={undo}>{tx('region.undo')}</button>
        <button className="button secondary" disabled={!steps.future} onClick={redo}>{tx('region.redo')}</button>
        <label><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)}/>{tx('region.shape_snap')}</label>
        <button className="button secondary" aria-label={tx('region.shape_zoom_out')} onClick={() => zoom(0.8)}>−</button>
        <output className="region-shape-readout">{tp(Math.round(camera.scale * 100))}%</output>
        <button className="button secondary" aria-label={tx('region.shape_zoom_in')} onClick={() => zoom(1.25)}>+</button>
        <button className="button secondary" onClick={fit}>{tx('region.shape_fit')}</button>
        <button className="button secondary" disabled={!canAddVertex(vertices)} onClick={() => apply(insertVertexAfter(vertices, longestEdge(vertices), undefined, snap))}>{tx('region.add_vertex')}</button>
        <button className="button secondary" disabled={selected === undefined || !canRemoveVertex(vertices)} onClick={() => { if (selected !== undefined) { apply(removeVertexAt(vertices, selected)); setSelected(undefined); } }}>{tx('region.remove_vertex')}</button>
      </div>
      <svg ref={svg} className="region-shape-canvas" data-shape-editor tabIndex={0} aria-label={tx('region.shape_editor')}
        viewBox={`${camera.x - width / 2} ${camera.y - height / 2} ${width} ${height}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={event => finish(event, false)}
        onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
        onKeyDown={keys} onKeyUp={event => { if (event.code === 'Space') space.current = false; }}
        onContextMenu={event => {
            const node = (event.target as Element).closest('[data-vertex]');
            if (!node)
                return;
            event.preventDefault();
            const index = Number(node.getAttribute('data-vertex'));
            if (canRemoveVertex(vertices)) {
                apply(removeVertexAt(vertices, index));
                setSelected(undefined);
            }
        }}
        onDoubleClick={event => {
            const target = event.target as Element;
            if (target.closest('[data-vertex], [data-midpoint], [data-origin]') || !canAddVertex(vertices))
                return;
            apply(insertVertexAfter(vertices, longestEdge(vertices), world(event), snap));
        }}>
        <defs><pattern id={`${prefix}-grid`} width={REGION_SNAP_STEP} height={REGION_SNAP_STEP} patternUnits="userSpaceOnUse"><circle r={px(1.2)} className="region-shape-grid-dot"/></pattern></defs>
        {/* 网格与两条轴画在原点上；拖原点十字时整层跟着滑，所以「锚点挪了、形状没动」这件事看得见。 */}
        <g transform={`translate(${slide.x} ${slide.y})`}>
          <rect x={camera.x - width / 2 - slide.x} y={camera.y - height / 2 - slide.y} width={width} height={height} fill={`url(#${prefix}-grid)`} pointerEvents="none"/>
          <line className="region-shape-axis" x1={camera.x - width / 2 - slide.x} y1={0} x2={camera.x + width / 2 - slide.x} y2={0} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
          <line className="region-shape-axis" x1={0} y1={camera.y - height / 2 - slide.y} x2={0} y2={camera.y + height / 2 - slide.y} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
        </g>
        {/* 形状本体：与预览弹窗、对局棋盘同一份画法（instant＝不走出场动画，边拖边看得立刻到位）。 */}
        <RegionOverlay instant region={shape} panels={[]}/>
        {vertices.map((point, index) => {
            const next = vertices[(index + 1) % vertices.length];
            return <circle key={`mid-${index}`} data-midpoint={index} className="region-shape-mid"
              cx={(point.x + next.x) / 2} cy={(point.y + next.y) / 2} r={px(MID_RADIUS)} vectorEffect="non-scaling-stroke"/>;
        })}
        {vertices.map((point, index) => <g key={`vertex-${index}`} data-vertex={index}
          className={`region-shape-vertex${selected === index ? ' selected' : ''}`}>
          <circle className="region-shape-hit" cx={point.x} cy={point.y} r={px(HIT_RADIUS)}/>
          <circle className="region-shape-node" cx={point.x} cy={point.y} r={px(NODE_RADIUS)} vectorEffect="non-scaling-stroke"/>
          {showLabels && <text className="region-shape-label" x={point.x + px(LABEL_OFFSET)} y={point.y - px(LABEL_OFFSET)} fontSize={px(LABEL_FONT)}>{index + 1}</text>}
        </g>)}
        <g data-origin="true" className="region-shape-origin" transform={`translate(${slide.x} ${slide.y})`}>
          <circle className="region-shape-hit" r={px(HIT_RADIUS)}/>
          <path className="region-shape-origin-cross" d={`M ${px(-13)} 0 H ${px(13)} M 0 ${px(-13)} V ${px(13)}`} vectorEffect="non-scaling-stroke"/>
          <circle className="region-shape-node" r={px(NODE_RADIUS)} vectorEffect="non-scaling-stroke"/>
        </g>
      </svg>
      <p className="region-shape-readout" role="status">
        {tx('region.vertex_count', { count: tp(vertices.length), min: tp(REGION_VERTEX_LIMITS.min), max: tp(REGION_VERTEX_LIMITS.max) })}
        {selected !== undefined && vertices[selected]
          ? tx('region.vertex_at', { index: tp(selected + 1), x: tp(vertices[selected].x), y: tp(vertices[selected].y) })
          : tx('region.vertex_none')}
      </p>
      {/* 逐点输入收成可折叠区，与画布双向同步（真人 2026-11-26 拍的口径：AI 编写与外部写坐标那条路不能断）。
          这一路不压撤销栈：一次改动会被拆成每条按键一步，撤销反而不好用。 */}
      <details className="region-vertex-details">
        <summary>{tx('region.vertex_coordinates')}</summary>
        <p className="subtle">{tx('region.vertices')}</p>
        {vertices.map((point, index) => <div className="region-vertex" key={index}>
          {(['x', 'y'] as VertexField[]).map(field => <label key={field}>{`${index + 1} ${field}`}
            <input type="number" value={point[field]} onChange={event => change(setVertexField(vertices, index, field, Number(event.target.value)))}/></label>)}
          <button type="button" className="button secondary" disabled={!canRemoveVertex(vertices)} onClick={() => { apply(removeVertexAt(vertices, index)); setSelected(undefined); }}>{tx('region.remove_vertex')}</button>
        </div>)}
      </details>
    </div>;
}
