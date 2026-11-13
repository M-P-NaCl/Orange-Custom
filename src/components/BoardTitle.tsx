import { MAP_TITLE_RADIUS } from '../shared/mapLayout';
import { t } from '../shared/text';
import type { MapPoint } from '../shared/types';

interface Props {
  name: string;
  position: MapPoint;
  chapter?: number;
  deckCount?: number;
  /**
   * FB-075（真人 2026-11-13 22:10：「在地图中显示地图名和卡组数的面板处增加地图的场景事件的显示」）：
   * 这张地图的场地事件清单，已本地化成显示名。`active` 为真＝这一局此刻正在生效（对局那边按
   * `game.activeFieldEvents` 标），没有对局状态的地方（工坊画布、概览页、地图预览）一律按未生效画。
   * 界面里这项的一直叫「场地事件」（`room.ui.jsx.46`），真人这条写的是「场景事件」，措辞沿用前者。
   */
  events?: { label: string; active: boolean }[];
}

/** 圆盘外面那两行装得下八个名字，再多就收成「等 N 项」——一行四个，最多两行。 */
const EVENTS_PER_LINE = 4, EVENT_LINES = 2;

export function BoardTitle({ name, position, chapter, deckCount, events = [] }: Props) {
  const shown = events.slice(0, EVENTS_PER_LINE * EVENT_LINES);
  const rest = events.length - shown.length;
  const lines: typeof shown[] = [];
  for (let start = 0; start < shown.length; start += EVENTS_PER_LINE) lines.push(shown.slice(start, start + EVENTS_PER_LINE));
  return <g className="board-center" transform={`translate(${position.x},${position.y})`}>
    <circle r={MAP_TITLE_RADIUS} fill="#f6f4ec" stroke="#d9ddcc" strokeDasharray="3 7" />
    <text textAnchor="middle" y="-20" className="map-center-eyebrow">{chapter === undefined ? '' : t('roomx.5260', { p0: chapter })}</text>
    <text textAnchor="middle" y="15" className="map-center-name">{name}</text>
    <text textAnchor="middle" y="43" className="map-center-sub">{deckCount === undefined ? '' : t('roomx.5261', { p0: deckCount })}</text>
    {/* FB-075：场地事件写在圆盘**外面**下面一行起（圆盘半径 90，里面 y=76 那条弦只剩 96 像素宽，
        四个名字塞不进去）。画在棋盘底上，所以纯深灰下的字色在 theme-dark.css 里各补了一句。 */}
    {!!lines.length && <>
      <text textAnchor="middle" y={MAP_TITLE_RADIUS + 16} className="map-center-eyebrow">{t('room.ui.jsx.46')}</text>
      {lines.map((line, index) => <text key={`map-center-events-${index}`} textAnchor="middle"
        y={MAP_TITLE_RADIUS + 32 + index * 15} className="map-center-events">
        {line.map((event, at) => <tspan key={event.label} className={event.active ? 'map-center-event-active' : 'map-center-event-idle'}>{at ? ' · ' : ''}{event.label}</tspan>)}
        {index === lines.length - 1 && rest > 0 && <tspan className="map-center-event-idle"> {t('room.ui.board_title_more', { p0: rest })}</tspan>}
      </text>)}
    </>}
  </g>;
}
