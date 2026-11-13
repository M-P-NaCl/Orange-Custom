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

/** 圆盘**里面**那两行清单装得下八个名字，再多就收成「等 N 项」——一行四个，最多两行。 */
const EVENTS_PER_LINE = 4, EVENT_LINES = 2;

export function BoardTitle({ name, position, chapter, deckCount, events = [] }: Props) {
  const shown = events.slice(0, EVENTS_PER_LINE * EVENT_LINES);
  const rest = events.length - shown.length;
  const lines: typeof shown[] = [];
  for (let start = 0; start < shown.length; start += EVENTS_PER_LINE) lines.push(shown.slice(start, start + EVENTS_PER_LINE));
  // FB-075 复验加要求（真人 2026-11-14 00:00：「将场景事件的文本放入圆形底内部，位于卡组数量上方，地图名下方」）：
  // 清单从圆盘**外面**搬进圆盘**里面**，排在地图名之下、卡组数量之上（画在圆盘里，浅色与纯深灰都有现成的
  // 字色档位，不必再单独补一层）。有清单时上面几行整体上移让位；没清单时几何与这条之前一字不差，
  // 别的波次钉过的「地图名 / 牌堆 N 张」位置不会跟着动。圆盘半径 90，最宽那条落在 y=22…35，
  // 那一段的弦还有 166 像素宽，四个两字名加间隔装得下（清单超过两行仍收成「等 N 项」）。
  const hasEvents = lines.length > 0;
  const eyebrowY = hasEvents ? -40 : -20;
  const nameY = hasEvents ? -12 : 15;
  const deckCountY = hasEvents ? (lines.length > 1 ? 58 : 45) : 43;
  return <g className="board-center" transform={`translate(${position.x},${position.y})`}>
    <circle r={MAP_TITLE_RADIUS} fill="#f6f4ec" stroke="#d9ddcc" strokeDasharray="3 7" />
    <text textAnchor="middle" y={eyebrowY} className="map-center-eyebrow">{chapter === undefined ? '' : t('roomx.5260', { p0: chapter })}</text>
    <text textAnchor="middle" y={nameY} className="map-center-name">{name}</text>
    <text textAnchor="middle" y={deckCountY} className="map-center-sub">{deckCount === undefined ? '' : t('roomx.5261', { p0: deckCount })}</text>
    {/* FB-075：场地事件的清单写在圆盘里面（地图名之下、卡组数量之上），小标题那行沿用圆盘上沿的
        eyebrow 字号，清单两行比它略低一档；此刻生效的写重写绿、没生效的写灰。 */}
    {!!lines.length && <>
      <text textAnchor="middle" y="8" className="map-center-eyebrow">{t('room.ui.jsx.46')}</text>
      {lines.map((line, index) => <text key={`map-center-events-${index}`} textAnchor="middle"
        y={22 + index * 13} className="map-center-events">
        {line.map((event, at) => <tspan key={event.label} className={event.active ? 'map-center-event-active' : 'map-center-event-idle'}>{at ? ' · ' : ''}{event.label}</tspan>)}
        {index === lines.length - 1 && rest > 0 && <tspan className="map-center-event-idle"> {t('room.ui.board_title_more', { p0: rest })}</tspan>}
      </text>)}
    </>}
  </g>;
}
