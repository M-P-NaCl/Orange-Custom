import type { MapDefinition, MapPlacementBounds, MapPoint } from './types';

export const MAP_COORDINATE_LIMITS: Readonly<MapPlacementBounds> = { left: 0, top: 0, right: 2000, bottom: 1600 };
export const MAP_TITLE_RADIUS = 90;

export function withinMapBounds(point: MapPoint, bounds: Readonly<MapPlacementBounds>) {
  return point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom;
}

export function mapBoardLayout(map: Pick<MapDefinition, 'panels' | 'titlePosition'>) {
  const width = Math.max(900, ...map.panels.map(panel => panel.x + 60));
  const height = Math.max(760, ...map.panels.map(panel => panel.y + 60));
  const title = map.titlePosition ?? { x: width / 2, y: height / 2 };
  const radius = MAP_TITLE_RADIUS + 12;
  return {
    title,
    left: map.titlePosition ? Math.min(0, title.x - radius) : 0,
    top: map.titlePosition ? Math.min(0, title.y - radius) : 0,
    right: map.titlePosition ? Math.max(width, title.x + radius) : width,
    bottom: map.titlePosition ? Math.max(height, title.y + radius) : height,
  };
}
