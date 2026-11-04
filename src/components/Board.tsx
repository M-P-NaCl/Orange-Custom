import { useState } from 'react';
import type { MapDefinition, Panel, PlayerView } from '../shared/types';
import { PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { useInspectPress } from './useInspectPress';
import type { PanelType } from '../shared/types';
import { useBoardCamera } from './useBoardCamera';

export const PANEL_COLORS: Record<string, string> = { bonus: '#f2d993', drop: '#a9c4df', draw: '#bcd1b1', encounter: '#dfb0aa', warp: '#c6b7d4', home: '#eabf8d', boss: '#ce9290', neutral: '#e8e6dd', move: '#c9d7bc', moveBonus: '#f2d993', moveDrop: '#a9c4df', slide: '#cddfe7', ice: '#cddfe7', warpMove: '#c6b7d4', warpNode: '#b8a8cf', goo: '#bbbfa2', heal: '#e4bfd0', damage: '#e7b29e' };
export const PANEL_SYMBOLS: Record<string, string> = { bonus: '✦', drop: '−', draw: '▤', encounter: '⚔', warp: '◎', home: '⌂', boss: '♛', neutral: '·', move: '»', moveBonus: '✦', moveDrop: '−', slide: '›', ice: '❄', warpMove: '◎', warpNode: '◉', goo: '≈', heal: '♡', damage: '↯' };
interface Props { map: MapDefinition; game?: PlayerView; small?: boolean; selected?: string; onSelect?: (id: string) => void; onMove?: (id: string, x: number, y: number) => void; showIds?: boolean; onInspect?: (panel: Panel, type: PanelType) => void }
export function Board({ map, game, small, selected, onSelect, onMove, showIds, onInspect }: Props) {
  const [drag, setDrag] = useState<string>();
  const press = useInspectPress<SVGGElement>();
  const maxX = Math.max(900, ...map.panels.map(p => p.x + 60)); const maxY = Math.max(760, ...map.panels.map(p => p.y + 60));
  const active = game?.players[game.turn];
  const turn = active ? `${map.id}:${game?.chapter}:${active.id}` : undefined;
  const camera = useBoardCamera(maxX, maxY, turn, map.panels.find(panel => panel.id === active?.position));
  const { svg } = camera;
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
  return <>{game && <div className="board-camera" aria-label="棋盘视角">
    <button className="button secondary" onClick={() => camera.scale(1.4)}>放大</button>
    <button className="button secondary" onClick={() => camera.scale(1 / 1.4)}>缩小</button>
    <button className="button secondary" onClick={camera.reset}>全图</button>
    <button className="button secondary" onClick={camera.recenter}>当前玩家</button>
  </div>}<svg ref={svg} className={`board-svg ${game ? 'game-board' : ''} ${small ? 'small' : ''} ${onMove ? 'editable' : ''}`} viewBox={camera.viewBox} onPointerDown={camera.pointerDown}
    onPointerMove={game ? camera.pointerMove : move}
    onPointerUp={event => { camera.pointerEnd(event); setDrag(undefined); }}
    onPointerLeave={camera.pointerEnd}
    onPointerCancel={event => { camera.pointerEnd(event); setDrag(undefined); }}
    onClickCapture={event => { if (game && camera.dragged.current && event.detail) event.stopPropagation(); }}
    aria-label={`${map.name}棋盘`}>
    <defs><marker id={`arrow-${small ? 'small' : 'big'}`} viewBox="0 0 10 10" refX="29" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 1 L 8 5 L 0 9" fill="none" stroke="#b7b8aa" strokeWidth="1.5" /></marker><pattern id="board-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#dedfd4" /></pattern></defs>
    <rect width={maxX} height={maxY} fill="url(#board-dots)" opacity=".6" />
    {map.panels.flatMap(p => p.exits.map(exit => { const to = map.panels.find(n => n.id === exit); return to ? <line key={`${p.id}-${exit}`} x1={p.x} y1={p.y} x2={to.x} y2={to.y} stroke="#cbcdbf" strokeWidth="2" markerEnd={`url(#arrow-${small ? 'small' : 'big'})`} /> : null; }))}
    {!onMove && <g className="board-center" transform={`translate(${maxX / 2},${maxY / 2})`}><circle r="90" fill="#f6f4ec" stroke="#d9ddcc" strokeDasharray="3 7" /><text textAnchor="middle" y="-20" className="map-center-eyebrow">{game ? `第 ${game.chapter} 轮` : ''}</text><text textAnchor="middle" y="15" className="map-center-name">{map.name}</text><text textAnchor="middle" y="43" className="map-center-sub">{game ? `牌堆 ${game.deckCount} 张` : ''}</text></g>}
    {map.panels.map(p => {
      const panel = type(p); const home = game?.players.find(player => player.home === p.id);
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
      </g>;
    })}
    {game?.players.map(player => {
      const panel = map.panels.find(p => p.id === player.position);
      if (!panel) return null;
      const occupants = game.players.filter(unit => unit.position === player.position);
      const offset = (occupants.indexOf(player) - (occupants.length - 1) / 2) * 17;
      const image = game.catalog.characters[player.characterId]?.image;
      return <g key={player.id} className={`board-pawn ${player.id === active?.id ? 'active-pawn' : ''}`} style={{ transform: `translate(${panel.x + offset}px, ${panel.y - 26}px)`, opacity: player.ko ? .45 : 1 }}>
        <circle r="12" fill={SEAT_COLORS[player.seat]} stroke="#fff" strokeWidth="2.5" />
        {image ? <image className="pawn-portrait" href={image} x="-10" y="-10" width="20" height="20" preserveAspectRatio="xMidYMid slice" />
          : <text textAnchor="middle" y="4" fill="#fff" fontSize="10" fontWeight="700">{player.seat + 1}</text>}
      </g>;
    })}
  </svg></>;
}
