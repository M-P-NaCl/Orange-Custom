// FB-080（真人 2026-11-14 00:44，严重）：格子上那些卡片类标记统一收进右下角一张 grid。
// 这份测试钉的是数据与几何那一半（渲染那一半在 e2e 的 FB-051 / FB-069 两条里钉）：
//   ① 有哪些标记、按什么顺序（超过上限时先掉的是最不打紧的拾取，不能把旗子藏掉）；
//   ② 六个槽位都落在格子面内（格子面 x −17…17、y −18…16，见 FB-051 那段注释），并以右下角为锚点
//      ——第一行贴下沿、从右往左，满了才往上叠；
//   ③ 7 个起收成「+N」，画出来的标记永远不超过 6 颗；
//   ④ ×2 不参与 grid，且已经按他这条挪到左上角（FB-051 认过的「整个在格子内」仍然成立）；
//   ⑤ 悬停汇总那句：同名标记并数量、没有标记时是空串（不给棋盘添空行）；
//   ⑥ 02:14 追加：格子明细里那份逐条清单（按类型分组、没探明的陷阱不揭晓、地雷只写轮次、没标记时整节空）。
import { describe, expect, it } from 'vitest';
import { DOUBLE_MARK_PILL, DOUBLE_MARK_POSITION, MARKER_BED_RADIUS, MARKER_FONT_SIZE, MARKER_GRID, MARKER_SLOTS, tileMarkerDetails, tileMarkers, tileMarkerSlots, tileMarkerSummary } from '../src/shared/tileMarkers';

const FACE = { left: -17, right: 17, top: -18, bottom: 16 };
const seven = [
  { kind: 'banner' as const, symbol: '⚑', color: '#e98349', count: 2, labelKey: 'room.ui.marker_banner' },
  { kind: 'trap' as const, symbol: '▲', color: '#8a4b3f', labelKey: 'room.ui.marker_trap' },
  { kind: 'bomb' as const, symbol: '●', color: '#37414b', labelKey: 'room.ui.marker_bomb' },
  { kind: 'pickupStars' as const, symbol: '★', color: '#b29243', count: 1, labelKey: 'room.ui.marker_pickup_stars' },
  { kind: 'pickupHyper' as const, symbol: '◈', color: '#7a5ea8', count: 1, labelKey: 'room.ui.marker_pickup_hyper' },
  { kind: 'pickupSpore' as const, symbol: '❋', color: '#4f8a4b', count: 3, labelKey: 'room.ui.marker_pickup_spore' },
  { kind: 'more' as const, symbol: '+1', color: '#000000' },
];

describe('FB-080 格子标记清单', () => {
  it('nothing on the tile means no marker at all', () => {
    expect(tileMarkers({})).toEqual([]);
    expect(tileMarkers({ banner: { color: '#e98349', count: 0 } })).toEqual([]);
    expect(tileMarkerSummary(tileMarkers({}), key => key)).toBe('');
  });

  it('orders markers by importance: banner first, pickups last', () => {
    const markers = tileMarkers({
      banner: { color: '#e98349', count: 1 },
      trap: true,
      bomb: true,
      pickups: [{ kind: 'spore' }, { kind: 'stars' }],
    });
    expect(markers.map(marker => marker.kind)).toEqual(['banner', 'trap', 'bomb', 'pickupStars', 'pickupSpore']);
    // 旗子排最前＝超过上限被收成「+N」时也不会把旗子藏掉。
    expect(markers[0].symbol).toBe('⚑');
    expect(markers[0].color).toBe('#e98349');
  });

  it('merges same-kind pickups into one marker carrying the count', () => {
    const markers = tileMarkers({ pickups: [{ kind: 'spore' }, { kind: 'spore' }, { kind: 'hyper' }] });
    expect(markers.map(marker => [marker.kind, marker.count])).toEqual([['pickupHyper', 1], ['pickupSpore', 2]]);
    // 三种拾取各有各的图标（真人 00:5x 选定「拆成三种图标」，以前是一个 ◆ 代表三种）。
    const symbols = new Set(markers.map(marker => marker.symbol));
    expect(symbols.size).toBe(2);
    expect(markers.find(marker => marker.kind === 'pickupStars')).toBeUndefined();
    // 星星 / Hyper / 孢子三种符号互不相同。
    const allThree = tileMarkers({ pickups: [{ kind: 'stars' }, { kind: 'hyper' }, { kind: 'spore' }] });
    expect(new Set(allThree.map(marker => marker.symbol)).size).toBe(3);
    expect(new Set(allThree.map(marker => marker.color)).size).toBe(3);
  });

  it('the six slots all sit inside the tile face and are anchored at the bottom-right', () => {
    expect(MARKER_GRID).toHaveLength(MARKER_SLOTS);
    expect(MARKER_SLOTS).toBe(6);
    for (const slot of MARKER_GRID) {
      expect(slot.x + MARKER_BED_RADIUS).toBeLessThanOrEqual(FACE.right);
      expect(slot.x - MARKER_BED_RADIUS).toBeGreaterThanOrEqual(FACE.left);
      expect(slot.y + MARKER_BED_RADIUS).toBeLessThanOrEqual(FACE.bottom);
      expect(slot.y - MARKER_BED_RADIUS).toBeGreaterThanOrEqual(FACE.top);
    }
    // 右下角为锚点：第一颗是最右下那颗；同一行里往后排是往左，第二行在第一行之上。
    expect(MARKER_GRID[0].x).toBeGreaterThan(MARKER_GRID[1].x);
    expect(MARKER_GRID[1].x).toBeGreaterThan(MARKER_GRID[2].x);
    expect(MARKER_GRID[3].y).toBeLessThan(MARKER_GRID[0].y);
    expect(MARKER_GRID[3].x).toBe(MARKER_GRID[0].x);
    // 两行、两列之间都不叠（间距至少是一个圆底的直径），字号也不会比圆底大出圈。
    expect(MARKER_GRID[0].y - MARKER_GRID[3].y).toBeGreaterThanOrEqual(MARKER_BED_RADIUS * 2);
    expect(MARKER_GRID[0].x - MARKER_GRID[1].x).toBeGreaterThanOrEqual(MARKER_BED_RADIUS * 2);
    expect(MARKER_FONT_SIZE).toBeLessThan(MARKER_BED_RADIUS * 2.2);
    // 01:2x「稍微扩大标记的大小」抬到 4.6 / 8.6；01:47「进一步扩大为圆底半径5」抬到 5 / 9.4；
    // 01:5x「略微缩小标记图标的大小，给圆底增加一个较细的黑边」把**圆底留在 5**、图标收回 8.6。
    // 这三步都钉住：半径别再被当"冗余尺寸"缩回去，图标也别再涨回顶到圆边（那样黑边会被吃掉）。
    expect(MARKER_BED_RADIUS).toBe(5);
    expect(MARKER_FONT_SIZE).toBe(8.6);
    expect(MARKER_FONT_SIZE).toBeLessThan(MARKER_BED_RADIUS * 1.9);
  });

  it('the ×2 pill fits inside the face and never touches the marker grid (01:2x 复验加要求)', () => {
    // 「给"x2"增加一个白色胶囊背景」：胶囊整个在格子面内，也不压到右下 grid 的任何一颗圆底。
    expect(DOUBLE_MARK_PILL.x).toBeGreaterThanOrEqual(FACE.left);
    expect(DOUBLE_MARK_PILL.x + DOUBLE_MARK_PILL.width).toBeLessThanOrEqual(FACE.right);
    expect(DOUBLE_MARK_PILL.y).toBeGreaterThanOrEqual(FACE.top);
    expect(DOUBLE_MARK_PILL.y + DOUBLE_MARK_PILL.height).toBeLessThanOrEqual(FACE.bottom);
    for (const slot of MARKER_GRID) {
      expect(slot.y - MARKER_BED_RADIUS).toBeGreaterThan(DOUBLE_MARK_PILL.y + DOUBLE_MARK_PILL.height);
    }
    // 胶囊与那颗字共用一条中心线（文字是 textAnchor=middle），两条渲染路径才不会画歪。
    expect(DOUBLE_MARK_PILL.x + DOUBLE_MARK_PILL.width / 2).toBeCloseTo(DOUBLE_MARK_POSITION.x, 6);
  });

  it('seven and more collapse into a "+N" badge in the last slot', () => {
    const six = tileMarkerSlots(seven.slice(0, 6));
    expect(six).toHaveLength(6);
    expect(six.some(marker => marker.kind === 'more')).toBe(false);
    const sevenSlots = tileMarkerSlots(seven);
    expect(sevenSlots).toHaveLength(6);
    expect(sevenSlots[5].kind).toBe('more');
    expect(sevenSlots[5].symbol).toBe('+2');
    // 画出来的标记永远不超过六个槽位。
    expect(tileMarkerSlots([...seven, ...seven, ...seven])).toHaveLength(6);
    expect(tileMarkerSlots([])).toEqual([]);
  });

  it('the ×2 corner mark stays out of the grid and now sits in the top-left (FB-051 + FB-080)', () => {
    // FB-080：翻倍格那颗不算进 grid，只是为了不给 grid 撞位置，挪到左上角。
    expect(DOUBLE_MARK_POSITION.x).toBeLessThan(0);
    expect(DOUBLE_MARK_POSITION.y).toBeLessThan(0);
    // FB-051 那条「整个在格子内」仍然成立：「×2」这颗字半宽约 6、基线上方约 7。
    expect(DOUBLE_MARK_POSITION.x - 6).toBeGreaterThanOrEqual(FACE.left);
    expect(DOUBLE_MARK_POSITION.y - 7).toBeGreaterThanOrEqual(FACE.top);
    // 与 grid 不撞这件事改由**实际外接框**判（上面那条 pill 与每颗圆底的竖直净距断言）：半径抬到 5 之后，
    // 「字中心到槽中心的距离 > 半径 + 6」这种圆心距判据会误报——那颗字其实贴在胶囊里，胶囊底与圆顶之间
    // 还有 2.1 的空隙。留这条只是钉住"一个在左上、一个在右下"这个大方向。
    expect(DOUBLE_MARK_POSITION.x).toBeLessThan(MARKER_GRID[0].x);
    expect(DOUBLE_MARK_POSITION.y).toBeLessThan(MARKER_GRID[0].y);
  });

  it('the hover summary names every marker once, with counts, and stays empty when there are none', () => {
    const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);
    const markers = tileMarkers({ banner: { color: '#e98349', count: 2 }, trap: true, pickups: [{ kind: 'spore' }, { kind: 'spore' }] });
    const summary = tileMarkerSummary(markers, t);
    expect(summary).toBe('room.ui.marker_summary:{"p0":"room.ui.marker_banner×2、room.ui.marker_trap、room.ui.marker_pickup_spore×2"}');
    // 「+N」那颗不进汇总（被收成角标的那些本来就还在清单里逐条写着）。
    expect(tileMarkerSummary(seven, t)).toContain('room.ui.marker_summary');
    expect(tileMarkerSummary(seven, t)).not.toContain('more');
  });

  // FB-080 收尾（真人 2026-11-14 02:14：「在格子明细（长按）里显示目前格子所包含的标记的信息」）。
  // 三条口径是他当面定的（都选推荐项）：类型 + 数量 + 能跳的卡片链接、并成一节按类型分组、没标记时整节不出现。
  describe('the tile-details marker list (02:14)', () => {
    it('is empty when the tile has nothing on it, so the details panel gains no empty section', () => {
      expect(tileMarkerDetails({})).toEqual([]);
      expect(tileMarkerDetails({ banners: [], traps: [], bombs: [], pickups: [] })).toEqual([]);
    });

    it('groups by kind with banners first, then traps, bombs and the three pickups', () => {
      const groups = tileMarkerDetails({
        banners: [{ name: '插旗卡', cardId: 'c-banner', by: '甲' }],
        traps: [{ cardId: 'c-trap', cardName: '伤害陷阱', ownerName: '乙' }],
        bombs: [{ chapter: 3 }],
        pickups: [{ kind: 'stars' }, { kind: 'hyper', cardId: 'c-hyper', cardName: '命运之轮' }, { kind: 'spore', cardId: 'c-spore', cardName: '孢子卡' }],
      });
      expect(groups.map(group => group.kind)).toEqual(['banner', 'trap', 'bomb', 'pickupStars', 'pickupHyper', 'pickupSpore']);
      expect(groups.map(group => group.labelKey)).toEqual([
        'room.ui.marker_banner', 'room.ui.marker_trap', 'room.ui.marker_bomb',
        'room.ui.marker_pickup_stars', 'room.ui.marker_pickup_hyper', 'room.ui.marker_pickup_spore',
      ]);
      // 有作品的那几行带得上 cardId（明细里就能点开那张卡），没作品的（星星、地雷）不给假链接。
      expect(groups[0].rows[0]).toMatchObject({ name: '插旗卡', cardId: 'c-banner', by: '甲', count: 1 });
      expect(groups[1].rows[0]).toMatchObject({ cardId: 'c-trap', count: 1 });
      expect(groups[3].rows[0].cardId).toBeUndefined();
      expect(groups[2].rows[0].cardId).toBeUndefined();
    });

    it('keeps unrevealed traps unknown instead of naming the card', () => {
      // 视图把没探明的陷阱削成只剩 panel（`engine/game.ts` 的 getPlayerView），所以这里没有 cardId。
      const groups = tileMarkerDetails({ traps: [{}, {}, { cardId: 'c-trap', cardName: '伤害陷阱' }] });
      expect(groups).toHaveLength(1);
      const rows = groups[0].rows;
      expect(rows).toHaveLength(2);
      expect(rows.find(row => row.cardId)).toMatchObject({ cardId: 'c-trap', name: '伤害陷阱', count: 1 });
      expect(rows.find(row => !row.cardId)).toMatchObject({ labelKey: 'room.ui.detail_marker_trap_unknown', count: 2 });
    });

    it('merges repeats of the same work into one counted row and lists the bomb chapters once', () => {
      const groups = tileMarkerDetails({
        banners: [{ name: '插旗卡', cardId: 'c-banner', by: '甲' }, { name: '插旗卡', cardId: 'c-banner', by: '乙' }],
        bombs: [{ chapter: 4 }, { chapter: 3 }, { chapter: 4 }],
        pickups: [{ kind: 'stars' }, { kind: 'stars' }, { kind: 'stars' }],
      });
      expect(groups[0].rows).toEqual([{ name: '插旗卡', cardId: 'c-banner', by: '甲、乙', count: 2 }]);
      // 地雷数据里只有"第几轮埋的"（埋雷是场地事件发动的结果），没有"谁埋的"，所以那行只写轮次。
      expect(groups[1].rows).toEqual([{ count: 3, hintKey: 'room.ui.detail_marker_bomb_chapters', hintParams: { p0: '3、4' } }]);
      expect(groups[2].rows).toEqual([{ count: 3 }]);
    });
  });
});
