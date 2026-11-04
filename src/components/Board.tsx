import { useRef, useState } from 'react';
import type { MapDefinition, Panel, PlayerView } from '../shared/types';
import { PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { useInspectPress } from './useInspectPress';
import type { PanelType } from '../shared/types';

export const PANEL_COLORS: Record<string, string> = { bonus: '#f2d993', drop: '#a9c4df', draw: '#bcd1b1', encounter: '#dfb0aa', warp: '#c6b7d4', home: '#eabf8d', boss: '#ce9290', neutral: '#e8e6dd', move: '#c9d7bc', moveBonus: '#f2d993', moveDrop: '#a9c4df', slide: '#cddfe7', ice: '#cddfe7', warpMove: '#c6b7d4', warpNode: '#b8a8cf', goo: '#bbbfa2', heal: '#e4bfd0', damage: '#e7b29e' };
export const PANEL_SYMBOLS: Record<string, string> = { bonus: '✦', drop: '−', draw: '▤', encounter: '⚔', warp: '◎', home: '⌂', boss: '♛', neutral: '·', move: '»', moveBonus: '✦', moveDrop: '−', slide: '›', ice: '❄', warpMove: '◎', warpNode: '◉', goo: '≈', heal: '♡', damage: '↯' };
interface Props { map: MapDefinition; game?: PlayerView; small?: boolean; selected?: string; onSelect?: (id: string) => void; onMove?: (id: string, x: number, y: number) => void; showIds?: boolean; onInspect?: (panel: Panel, type: PanelType) => void }
export function Board({ map, game, small, selected, onSelect, onMove, showIds, onInspect }: Props) {
  const svg = useRef<SVGSVGElement>(null); const [drag, setDrag] = useState<string>();
  const press = useInspectPress<SVGGElement>();
  const maxX = Math.max(900, ...map.panels.map(p => p.x + 60)); const maxY = Math.max(760, ...map.panels.map(p => p.y + 60));
  function move(event: React.PointerEvent) {
    if (!drag || !onMove || !svg.current) return;
    const matrix = svg.current.getScreenCTM(); if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onMove(drag, Math.max(25, Math.min(1950, Math.round(point.x))), Math.max(25, Math.min(1550, Math.round(point.y))));
  }
  function type(p: Panel) {
    if (game?.players.some(player => player.home === p.id)) return 'home';
    const base = game?.chapterOverrides[p.id] ?? game?.panelOverrides[p.id] ?? p.type;
    return game?.bossActive && base === 'encounter' ? 'boss' : base;
  }
  const active = game?.players[game.turn];
  return <svg ref={svg} className={`board-svg ${small ? 'small' : ''} ${onMove ? 'editable' : ''}`} viewBox={`0 0 ${maxX} ${maxY}`} onPointerMove={move} onPointerUp={() => setDrag(undefined)} onPointerCancel={() => setDrag(undefined)} aria-label={`${map.name}棋盘`}>
    <defs><marker id={`arrow-${small ? 'small' : 'big'}`} viewBox="0 0 10 10" refX="29" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 1 L 8 5 L 0 9" fill="none" stroke="#b7b8aa" strokeWidth="1.5" /></marker><pattern id="board-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#dedfd4" /></pattern></defs>
    <rect width={maxX} height={maxY} fill="url(#board-dots)" opacity=".6" />
    {map.panels.flatMap(p => p.exits.map(exit => { const to = map.panels.find(n => n.id === exit); return to ? <line key={`${p.id}-${exit}`} x1={p.x} y1={p.y} x2={to.x} y2={to.y} stroke="#cbcdbf" strokeWidth="2" markerEnd={`url(#arrow-${small ? 'small' : 'big'})`} /> : null; }))}
    {!onMove && <g className="board-center" transform={`translate(${maxX / 2},${maxY / 2})`}><circle r="90" fill="#f6f4ec" stroke="#d9ddcc" strokeDasharray="3 7" /><text textAnchor="middle" y="-20" className="map-center-eyebrow">{game ? `CHAPTER ${String(game.chapter).padStart(2,'0')}` : 'YOUR NEXT ADVENTURE'}</text><text textAnchor="middle" y="15" className="map-center-name">{map.name}</text><text textAnchor="middle" y="43" className="map-center-sub">{game ? `${game.deckCount} 张牌 · ${game.players.length} 位旅人` : '让每一格，都有新故事'}</text></g>}
    {map.panels.map(p => {
      const panel = type(p); const home = game?.players.find(player => player.home === p.id); const occupants = game?.players.filter(player => player.position === p.id) ?? [];
      const highlight = game?.pending?.kind === 'path' && game.pending.options.some(o => o.value === p.id);
      const inspect = press(onInspect ? () => onInspect(p, panel) : undefined);
      return <g key={p.id} {...inspect} tabIndex={onInspect ? 0 : undefined} aria-label={`${p.id} · ${PANEL_LABELS[panel]}`} className={`board-panel ${selected === p.id || highlight ? 'selected' : ''}`} transform={`translate(${p.x},${p.y})`} onClick={() => onSelect?.(p.id)} onPointerDown={event => {
        inspect.onPointerDown?.(event);
        if (onMove && event.button === 0) { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); setDrag(p.id); onSelect?.(p.id); }
      }}>
        <title>{p.id} · {PANEL_LABELS[panel]}{home ? ` · ${home.name}的家园` : ''}</title>
        <rect x="-17" y="-15" width="34" height="34" rx="10" fill="#000" opacity=".06" />
        <rect className="panel-body" x="-17" y="-18" width="34" height="34" rx="10" fill={home ? SEAT_COLORS[home.seat] : PANEL_COLORS[panel]} stroke={selected === p.id || highlight ? '#385b42' : '#ffffff'} strokeWidth={selected === p.id || highlight ? 3 : 2} />
        <text textAnchor="middle" y="5" fontSize="22" fill="#49594a" fontWeight="600">{PANEL_SYMBOLS[panel]}</text>
        {(p.multiplier===2 || (game?.activeFieldEvents.includes('miracle')&&['bonus','drop','draw','move','warpMove','encounter','heal','damage'].includes(panel)))&&<text x="12" y="-12" fontSize="9" fill="#665d39" fontWeight="700">×2</text>}
        {panel==='warpNode'&&<text x="12" y="-12" fontSize="9" fill="#665d79">{(p.warpGroup??0)+1}</text>}
        {game?.banners.some(b=>b.panel===p.id)&&<text x="18" y="9" fontSize="15" fill="#6b8f55">⚑</text>}
        {game?.bombs.some(b=>b.panel===p.id)&&<text x="-25" y="-12" fontSize="14">●</text>}
        {game?.pickups.some(b=>b.panel===p.id)&&<text x="19" y="-13" fontSize="13" fill="#b29243">◆</text>}
        {(showIds || selected === p.id) && <text textAnchor="middle" y="32" fontSize="12" fill="#6a7466">{p.id}</text>}
        {occupants.map((player, i) => <g key={player.id} transform={`translate(${(i - (occupants.length - 1) / 2) * 17}, -26)`} className={player.id === active?.id ? 'active-pawn' : ''}>
          <circle r="11" fill={SEAT_COLORS[player.seat]} stroke="#fff" strokeWidth="2.5" opacity={player.ko ? .45 : 1} /><text textAnchor="middle" y="4" fill="#fff" fontSize="10" fontWeight="700">{player.seat + 1}</text>
        </g>)}
      </g>;
    })}
  </svg>;
}
