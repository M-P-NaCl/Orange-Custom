import { MAP_TITLE_RADIUS } from '../shared/mapLayout';
import { t } from '../shared/text';
import type { MapPoint } from '../shared/types';

interface Props {
  name: string;
  position: MapPoint;
  chapter?: number;
  deckCount?: number;
}

export function BoardTitle({ name, position, chapter, deckCount }: Props) {
  return <g className="board-center" transform={`translate(${position.x},${position.y})`}>
    <circle r={MAP_TITLE_RADIUS} fill="#f6f4ec" stroke="#d9ddcc" strokeDasharray="3 7" />
    <text textAnchor="middle" y="-20" className="map-center-eyebrow">{chapter === undefined ? '' : t('roomx.5260', { p0: chapter })}</text>
    <text textAnchor="middle" y="15" className="map-center-name">{name}</text>
    <text textAnchor="middle" y="43" className="map-center-sub">{deckCount === undefined ? '' : t('roomx.5261', { p0: deckCount })}</text>
  </g>;
}
