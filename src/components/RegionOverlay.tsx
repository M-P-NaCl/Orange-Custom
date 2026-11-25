import { useRef, type PointerEvent } from 'react';
import type { Region } from '../shared/regions';
import { regionPath, regionContains } from '../shared/regions';
import type { Panel } from '../shared/types';
export function RegionOverlay({ region, panels, change, pan = false }: {
    region: Region;
    panels: readonly Panel[];
    change?: (r: Region) => void;
    pan?: boolean;
}) {
    const drag = useRef<{
        point: {
            x: number;
            y: number;
        };
        region: Region;
        rotate: boolean;
    } | undefined>(undefined);
    function point(e: PointerEvent<SVGGElement>) { const svg = e.currentTarget.ownerSVGElement!; const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM()!.inverse()); }
    function down(e: PointerEvent<SVGGElement>) { if (!change || pan)
        return; e.stopPropagation(); const rotate = (e.target as Element).getAttribute('data-rotate') === 'true'; if (rotate ? !region.rotatable : !region.movable)
        return; drag.current = { point: point(e), region, rotate }; e.currentTarget.setPointerCapture(e.pointerId); }
    return <g className="region-overlay" style={{ touchAction: change && !pan ? 'none' : undefined }} onPointerDown={down} onPointerMove={e => { const d = drag.current; if (!d || !change)
        return; e.stopPropagation(); const p = point(e); change(d.rotate ? { ...d.region, angle: Math.round(Math.atan2(p.y - d.region.y, p.x - d.region.x) * 180 / Math.PI) } : { ...d.region, x: Math.round(d.region.x + p.x - d.point.x), y: Math.round(d.region.y + p.y - d.point.y) }); }} onPointerUp={e => { if (drag.current) {
        e.stopPropagation();
        drag.current = undefined;
    } }} onPointerCancel={() => { drag.current = undefined; }} onClick={e => { if (change && !pan)
        e.stopPropagation(); }} pointerEvents={change && !pan ? 'auto' : 'none'}>
  <path d={regionPath(region)} transform={`translate(${region.x} ${region.y}) rotate(${region.angle})`} fill="#468ade" fillOpacity=".18" stroke="#2272c9" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
  {panels.filter(p => regionContains(region, p)).map(p => <circle key={p.id} cx={p.x} cy={p.y} r="25" fill="none" stroke="#1975d2" strokeWidth="3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>)}
  <circle cx={region.x} cy={region.y} r="6" fill="#fff" stroke="#2272c9" pointerEvents="none"/>
  {change && region.rotatable && !(region.shape === 'sector' && region.aperture === 360) && <circle data-rotate="true" cx={region.x + 90 * Math.cos(region.angle * Math.PI / 180)} cy={region.y + 90 * Math.sin(region.angle * Math.PI / 180)} r="13" fill="#fff" stroke="#2272c9" strokeWidth="3"/>}
 </g>;
}
