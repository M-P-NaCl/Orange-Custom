import { useState } from 'react';
import type { GameEvent, MapDefinition, Panel, PlayerView } from '../shared/types';
import { PANEL_LABELS, SEAT_COLORS } from '../shared/labels';
import { useInspectPress } from './useInspectPress';
import type { PanelType } from '../shared/types';
import { useBoardCamera } from './useBoardCamera';
import { movementStepMs } from './presentationQueue';

export const PANEL_COLORS: Record<string, string> = { bonus: '#f2d993', drop: '#a9c4df', draw: '#bcd1b1', encounter: '#dfb0aa', warp: '#c6b7d4', home: '#eabf8d', boss: '#ce9290', neutral: '#e8e6dd', move: '#c9d7bc', moveBonus: '#f2d993', moveDrop: '#a9c4df', slide: '#cddfe7', ice: '#cddfe7', warpMove: '#c6b7d4', warpNode: '#b8a8cf', goo: '#bbbfa2', heal: '#e4bfd0', damage: '#e7b29e' };
export const PANEL_SYMBOLS: Record<string, string> = { bonus: '✦', drop: '−', draw: '▤', encounter: '⚔', warp: '◎', home: '⌂', boss: '♛', neutral: '·', move: '»', moveBonus: '✦', moveDrop: '−', slide: '›', ice: '❄', warpMove: '◎', warpNode: '◉', goo: '≈', heal: '♡', damage: '↯' };
interface Props { selectablePanels?: string[]; positions?: Record<string, string>; cue?: GameEvent; map: MapDefinition; game?: PlayerView; small?: boolean; selected?: string; onSelect?: (id: string) => void; onMove?: (id: string, x: number, y: number) => void; showIds?: boolean; onInspect?: (panel: Panel, type: PanelType) => void }
export function Board({ selectablePanels = [], cue, positions, map, game, small, selected, onSelect, onMove, showIds, onInspect }: Props) {
  const [drag, setDrag] = useState<string>();
  const press = useInspectPress<SVGGElement>();
  const maxX = Math.max(900, ...map.panels.map(p => p.x + 60)); const maxY = Math.max(760, ...map.panels.map(p => p.y + 60));
  const positionOf = (player: { id: string; position: string }) => positions?.[player.id] ?? player.position;
  const movement = cue?.presentation?.type === 'move' ? cue.presentation : undefined;
  const active = game?.players[game.turn];
  // FB-016：本回合轨迹常驻棋盘——正在演出时按当前移动画，被「是否停留」这类选择打断时
  // 走过的路不消失；遇到路径选择（分叉口）再把每条可行路线也画出来。
  const walkedPath = (() => {
    if (!active || !game) return null;
    const events = game.events;
    let start = -1;
    for (let i = events.length - 1; i >= 0; i--) { const presentation = events[i].presentation; if (presentation?.type === 'turn' && presentation.actor === active.id) { start = i; break; } }
    const path: string[] = [];
    for (const event of events.slice(start + 1)) {
      const presentation = event.presentation;
      if (presentation?.type === 'move' && presentation.actor === active.id && presentation.method === 'walk') for (const id of presentation.path) if (id !== path.at(-1)) path.push(id);
    }
    return path.length > 1 ? path : null;
  })();
  const liveWalk = movement?.method === 'walk' && movement.actor === active?.id ? movement.path : null;
  // 只在移动被「是否停留 / 路线选择 / 虫洞节点」这类中断性选择挡住时常驻；
  // 回合走完回到掷骰等待（standby）时轨迹照旧收起，不误伤既有时序。
  const interrupted = game?.pending && active && game.pending.actor === active.id && ['path', 'home', 'warpNode'].includes(game.pending.kind);
  const trailPath = liveWalk ?? (interrupted ? walkedPath : null);
  const trailPanels = trailPath ? trailPath.map(id => map.panels.find(panel => panel.id === id)).filter((panel): panel is Panel => !!panel) : [];
  const trailStart = map.panels.find(panel => panel.id === (trailPanels.at(-1)?.id ?? (active && positionOf(active))));
  const forkPanels = game?.pending && active && game.pending.actor === active.id && game.pending.kind === 'path'
    ? game.pending.options.map(option => map.panels.find(panel => panel.id === option.value)).filter((panel): panel is Panel => !!panel) : [];
  // FB-016 返工：中断的不只是「走过的路」——还要按剩余步数（view.movement）枚举从落脚点出发
  // 的所有可能继续路线，把每条边的并集画成更淡的虚线，玩家在「是否停留 / 选路线」时看得见未来。
  const futureSegments = (() => {
    const steps = game?.movement ?? 0;
    if (!interrupted || game?.pending?.kind === 'warpNode' || steps < 1 || !trailStart) return [];
    const depth = Math.min(steps, 8);
    const byId = new Map(map.panels.map(panel => [panel.id, panel]));
    const edges = new Set<string>();
    const walk = (panel: Panel, left: number, visited: Set<string>) => {
      if (left <= 0) return;
      for (const exitId of panel.exits) {
        const next = byId.get(exitId);
        if (!next || visited.has(exitId)) continue;
        edges.add([panel.id, exitId].sort().join('>'));
        walk(next, left - 1, new Set([...visited, exitId]));
      }
    };
    walk(trailStart, depth, new Set([...(trailPath ?? []), trailStart.id]));
    return [...edges].flatMap(edge => {
      const [a, b] = edge.split('>').map(id => byId.get(id));
      return a && b ? [[a, b] as const] : [];
    });
  })();
  const turn = active ? `${map.id}:${game?.chapter}:${active.id}` : undefined;
  // FB-006：落脚点（含演出分步位置）变化即驱动镜头全程跟随回合玩家。
  const camera = useBoardCamera(maxX, maxY, turn,
    map.panels.find(panel => panel.id === (active && positionOf(active))),
    active ? `${turn}:${positionOf(active)}` : undefined,
    movement ? movementStepMs(movement) : undefined);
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
      const highlight = selectablePanels.includes(p.id);
      const inspect = press(onInspect ? () => onInspect(p, panel) : undefined);
      return <g key={p.id} {...inspect} tabIndex={onInspect || highlight ? 0 : undefined} role={highlight ? 'button' : undefined} aria-label={`${p.id} · ${PANEL_LABELS[panel]}${highlight ? ' · 可选择' : ''}`} className={`board-panel ${selected === p.id || highlight ? 'selected' : ''}`} transform={`translate(${p.x},${p.y})`} onClick={() => onSelect?.(p.id)} onKeyDown={event => {
        inspect.onKeyDown?.(event);
        if (highlight && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          if (!event.repeat) onSelect?.(p.id);
        }
      }} onPointerDown={event => {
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
        {game?.traps.some(b=>b.panel===p.id)&&<text x="-25" y="9" fontSize="13" fill="#8a4b3f">▲</text>}
        {game?.bombs.some(b=>b.panel===p.id)&&<text x="-25" y="-12" fontSize="14">●</text>}
        {game?.pickups.some(b=>b.panel===p.id)&&<text x="19" y="-13" fontSize="13" fill="#b29243">◆</text>}
        {(showIds || selected === p.id) && <text textAnchor="middle" y="32" fontSize="12" fill="#6a7466">{p.id}</text>}
      </g>;
    })}
    {trailPanels.length > 1 && <polyline className={`movement-trail ${liveWalk ? '' : 'movement-trail-held'}`} points={trailPanels.map(panel => `${panel.x},${panel.y}`).join(' ')} />}
    {trailStart && forkPanels.map(panel => <polyline key={`fork-${panel.id}`} className="movement-trail movement-trail-fork" points={`${trailStart.x},${trailStart.y} ${panel.x},${panel.y}`} />)}
    {futureSegments.map(([from, to]) => <line key={`future-${from.id}-${to.id}`} className="movement-trail movement-trail-future" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />)}
    {game?.players.map(player => {
      const position = positionOf(player);
      const panel = map.panels.find(p => p.id === position);
      if (!panel) return null;
      const occupants = game.players.filter(unit => positionOf(unit) === position);
      const offset = (occupants.indexOf(player) - (occupants.length - 1) / 2) * 17;
      const image = game.catalog.characters[player.characterId]?.image;
      return <g key={player.id} data-player={player.id} data-position={position} data-motion={movement?.actor === player.id ? movement.method : undefined} data-warp-phase={movement?.method === 'warp' && movement.actor === player.id ? position === movement.path[0] ? 'out' : 'in' : undefined} className={`board-pawn ${player.id === active?.id ? 'active-pawn' : ''} ${cue?.presentation?.actor === player.id ? `pawn-cue-${cue.presentation.type}` : ''} ${cue?.presentation?.type === 'resource' && cue.presentation.actor === player.id ? cue.presentation.delta < 0 ? 'pawn-loss' : 'pawn-gain' : ''}`} style={{ '--pawn-step': `${movement ? movementStepMs(movement) : 420}ms`, transform: `translate(${panel.x + offset}px, ${panel.y - 26}px)`, opacity: player.ko ? .45 : 1 } as React.CSSProperties}>
        <circle className="pawn-halo" r="18" fill="none" stroke={SEAT_COLORS[player.seat]} strokeWidth="2" />
        <circle key={position} className="pawn-landing" cy="18" r="18" fill="none" stroke={SEAT_COLORS[player.seat]} strokeWidth="2" />
        <g key={`body:${position}`} className="pawn-body">
        <circle r="12" fill={SEAT_COLORS[player.seat]} stroke="#fff" strokeWidth="2.5" />
        {image ? <image className="pawn-portrait" href={image} x="-10" y="-10" width="20" height="20" preserveAspectRatio="xMidYMid slice" />
          : <text textAnchor="middle" y="4" fill="#fff" fontSize="10" fontWeight="700">{player.seat + 1}</text>}
        </g>
        {cue?.presentation?.type === 'resource' && cue.presentation.actor === player.id && <text key={cue.seq} className={`pawn-float ${cue.presentation.delta < 0 ? 'negative' : ''}`} textAnchor="middle" y="-30">{cue.presentation.delta > 0 ? '+' : ''}{cue.presentation.delta}{cue.presentation.resource === 'hp' ? ' HP' : ' ✦'}</text>}
      </g>;
    })}
  </svg></>;
}
