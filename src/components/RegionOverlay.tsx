import { useId, useRef, type CSSProperties, type PointerEvent } from 'react';
import { SEAT_COLORS } from '../shared/labels';
import { regionHits, regionPath, type Region } from '../shared/regions';
import type { Panel, Player } from '../shared/types';
// 范围叠加层的画法分三层：面（渐变）→ 线（柔光 + 浅底 + 同色实线边界）→ 命中格与命中单位。
// 颜色一律从 `--region-tint` 推（挂在下面的 g 上，浅色默认在 minimal.css、深色档在 theme-dark.css，
// 有发动者时用它的座位色覆盖），组件里不再写死 hex——原先三层各写一遍，深色主题也覆盖不到。
// 描边全带 non-scaling-stroke，棋盘镜头缩放时线宽恒定；渐变必须 userSpaceOnUse，因为直线／射线／线段
// 的 path 端点是 ±3,000,000（`shared/regions.ts`），换成默认的 objectBoundingBox 会被压成一条细线。
// 命中框与格子本体同源：`Board.tsx` 的 `panel-body` 是 34×34 / rx10、左上角在格点 (-17,-18)，
// 所以视觉中心在格点上方 1；命中框按同一中心外扩，圈出来才与格子同心。
const TILE_HALO_R = 23, TILE_RING = { x: -20.5, y: -21.5, width: 41, height: 41, rx: 12 }, TILE_RISE_Y = -1;
// 棋子圆心在格点上方 26，同格多个席位按 17 横向排开——与 `Board.tsx` 的棋子偏移同一套算法。
const PAWN_RISE = 26, PAWN_SPACING = 17, PAWN_HALO_R = 19, PAWN_RING_R = 24;
// 命中格与命中单位的淡入延迟按离锚点的距离排，扩散方向就是参照点；上限 520ms，免得大区域排到天荒地老。
const ripple = (distance: number) => `${Math.round(Math.min(520, 140 + distance * 0.55))}ms`;
const HANDLE_DISTANCE = 90;
/** 形状自己说不出方向的那几种补一条朝向轴：小于 360° 的扇形、射线、线段。 */
function guideLength(region: Region): number | undefined {
    if (region.shape === 'sector')
        return region.aperture === 360 ? undefined : region.size * 0.92;
    if (region.shape === 'ray')
        return 300;
    if (region.shape === 'segment')
        return region.size >= 60 ? region.size : undefined;
    return undefined;
}
export function RegionOverlay({ region, panels, players, change, pan = false, owner, instant }: {
    region: Region;
    panels: readonly Panel[];
    players?: readonly Pick<Player, 'id' | 'position' | 'ko' | 'seat'>[];
    change?: (r: Region) => void;
    pan?: boolean;
    /** 这次范围的发动者（席位 ID）。有值就整层用他的座位色，没值回落到 CSS 里的默认蓝。 */
    owner?: string;
    /** 预览与手动调整那两张窗口传真：命中格与形状立刻到位，不走出场与错峰涟漪。
     *  真人 2026-11-25：「在区域预览窗口中以及手动调整区域期间不必让被选中的特效延迟出现」——
     *  拖手柄时每帧都在换命中格，那 140–520ms 的延迟会让新命中的格子排在指针后面，看着像卡。
     *  实际效果期间的展示不传，仍然从锚点长出来、按距离散开。 */
    instant?: boolean;
}) {
    const drag = useRef<{
        point: {
            x: number;
            y: number;
        };
        region: Region;
        rotate: boolean;
    } | undefined>(undefined);
    const uid = useId();
    function point(e: PointerEvent<SVGGElement>) { const svg = e.currentTarget.ownerSVGElement!; const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM()!.inverse()); }
    function down(e: PointerEvent<SVGGElement>) { if (!change || pan)
        return; e.stopPropagation(); const rotate = (e.target as Element).getAttribute('data-rotate') === 'true'; if (rotate ? !region.rotatable : !region.movable)
        return; drag.current = { point: point(e), region, rotate }; e.currentTarget.setPointerCapture(e.pointerId); }
    const spots = new Map(panels.map(p => [p.id, p]));
    const roster = players ?? [];
    // 命中判定只有 `shared/regions.ts` 那一份：命中格、命中单位、「包含 KO」与「排除基准玩家」全在里面，
    // 界面不再自己写一遍条件——原先这里重复过一次，加一条筛选就得改两处。
    const found = regionHits(region, panels, roster);
    const units = found.units.map(id => roster.find(p => p.id === id)!).filter(Boolean);
    const hits = found.panels.map(id => spots.get(id)!);
    const place = `translate(${region.x} ${region.y}) rotate(${region.angle})`;
    const path = regionPath(region);
    const seat = owner === undefined ? undefined : players?.find(p => p.id === owner)?.seat;
    const guide = guideLength(region);
    const arrow = guide === undefined ? undefined : guide - 8;
    const handleX = region.x + HANDLE_DISTANCE * Math.cos(region.angle * Math.PI / 180), handleY = region.y + HANDLE_DISTANCE * Math.sin(region.angle * Math.PI / 180);
    return <g className={instant ? 'region-overlay region-still' : 'region-overlay'} style={{ touchAction: change && !pan ? 'none' : undefined, ...(seat === undefined ? {} : { '--region-tint': SEAT_COLORS[seat] }) } as CSSProperties} onPointerDown={down} onPointerMove={e => { const d = drag.current; if (!d || !change)
        return; e.stopPropagation(); const p = point(e); change(d.rotate ? { ...d.region, angle: Math.round(Math.atan2(p.y - d.region.y, p.x - d.region.x) * 180 / Math.PI) } : { ...d.region, x: Math.round(d.region.x + p.x - d.point.x), y: Math.round(d.region.y + p.y - d.point.y) }); }} onPointerUp={e => { if (drag.current) {
        e.stopPropagation();
        drag.current = undefined;
    } }} onPointerCancel={() => { drag.current = undefined; }} onClick={e => { if (change && !pan)
        e.stopPropagation(); }} pointerEvents={change && !pan ? 'auto' : 'none'}>
    {/* defs 挂在带 --region-tint 的这层之内：渐变停靠点的 stop-color 用 var() 才继承得到（实测 defs 放到兄弟层上只会回落到兜底色） */}
    <defs>{['line', 'ray', 'segment'].includes(region.shape)
      ? <linearGradient id={`${uid}-wash`} gradientUnits="userSpaceOnUse" x1="0" y1={-region.width / 2} x2="0" y2={region.width / 2}><stop className="region-wash-edge" offset="0"/><stop className="region-wash-core" offset=".22"/><stop className="region-wash-core" offset=".78"/><stop className="region-wash-edge" offset="1"/></linearGradient>
      : <radialGradient id={`${uid}-wash`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r={region.shape === 'square' ? region.size * 0.71 : region.shape === 'polygon' ? Math.max(1, ...region.vertices.map(p => Math.hypot(p.x, p.y))) : region.size}><stop className="region-wash-core" offset="0"/><stop className="region-wash-mid" offset=".55"/><stop className="region-wash-edge" offset=".88"/><stop className="region-wash-edge" offset="1"/></radialGradient>}</defs>
    {/* 入场从锚点长出来：origin 写成地图坐标。镜头会改写 viewBox，而 `transform-box:view-box` 配显式像素值是按元素自己的用户空间解算的，四种 viewBox 与两种尺寸下锚点漂移都实测为 0。 */}
    <g className="region-enter" style={{ transformOrigin: `${region.x}px ${region.y}px` }}>
      <path className="region-wash" d={path} transform={place} style={{ fill: `url(#${uid}-wash)` }}/>
      <path className="region-glow" d={path} transform={place} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
      <path className="region-bed" d={path} transform={place} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
      <path className="region-edge" d={path} transform={place} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
    </g>
    {guide !== undefined && <g className="region-guide-group" transform={place} pointerEvents="none"><line className="region-guide" x1="0" y1="0" x2={guide} y2="0" vectorEffect="non-scaling-stroke"/><path className="region-guide-head" d={`M ${guide} 0 L ${arrow} -6 L ${arrow} 6 Z`}/></g>}
    <g className="region-hits" pointerEvents="none">{hits.map(p => <g key={p.id} style={instant ? undefined : { animationDelay: ripple(Math.hypot(p.x - region.x, p.y - region.y)) }}>
      <circle className="region-tile-bed" cx={p.x} cy={p.y + TILE_RISE_Y} r={TILE_HALO_R} vectorEffect="non-scaling-stroke"/>
      <rect className="region-tile" x={p.x + TILE_RING.x} y={p.y + TILE_RING.y} width={TILE_RING.width} height={TILE_RING.height} rx={TILE_RING.rx} vectorEffect="non-scaling-stroke"/></g>)}</g>
    <g className="region-units" pointerEvents="none">{units.map(p => {
        const spot = spots.get(p.position)!;
        // 同格多席位横向排开，与 `Board.tsx` 的棋子偏移一致，否则锁定环会套在错的那颗棋子上。
        const occupants = roster.filter(unit => unit.position === p.position);
        const x = spot.x + (occupants.indexOf(p) - (occupants.length - 1) / 2) * PAWN_SPACING, y = spot.y - PAWN_RISE + TILE_RISE_Y;
        return <g key={p.id} style={instant ? undefined : { animationDelay: ripple(Math.hypot(x - region.x, y - region.y)) }}>
          <circle className="region-pawn-bed" cx={x} cy={y} r={PAWN_HALO_R} stroke={SEAT_COLORS[p.seat]} vectorEffect="non-scaling-stroke"/>
          <circle className="region-pawn" cx={x} cy={y} r={PAWN_RING_R} vectorEffect="non-scaling-stroke"/></g>;
    })}</g>
    <g className="region-origin-group" pointerEvents="none"><circle className="region-origin-bed" cx={region.x} cy={region.y} r="7.5"/><circle className="region-origin" cx={region.x} cy={region.y} r="5.5" vectorEffect="non-scaling-stroke"/><circle className="region-origin-dot" cx={region.x} cy={region.y} r="2.4"/></g>
    {change && region.rotatable && !(region.shape === 'sector' && region.aperture === 360) && <g className="region-handle-group"><line className="region-stem" x1={region.x} y1={region.y} x2={handleX} y2={handleY} vectorEffect="non-scaling-stroke" pointerEvents="none"/><circle data-rotate="true" className="region-handle" cx={handleX} cy={handleY} r="12" vectorEffect="non-scaling-stroke"/><path className="region-handle-glyph" pointerEvents="none" d={`M ${handleX - 4.4} ${handleY - 1} a 4.6 4.6 0 1 1 1.4 5`}/><path className="region-handle-arrow" pointerEvents="none" d={`M ${handleX - 5.6} ${handleY + 4.6} l 3.4 -1.4 l .2 3.6 z`}/></g>}
  </g>;
}
