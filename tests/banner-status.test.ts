import { describe, expect, it } from 'vitest';
import { BANNER_FALLBACK_COLOR, bannersOnPanel } from '../src/shared/bannerStatus';
import { SEAT_COLORS } from '../src/shared/labels';
import { t } from '../src/shared/text';
import type { CardDefinition } from '../src/shared/types';

// FB-069（真人 2026-11-13 10:30）：旗帜（banner）卡的显示与确认改成同源一份。
// 棋盘（`Board.tsx`）读 `count` / `color`，格子明细（`inspectPanel`）读 `works`，两边都不再各自算一遍。
const bannerCard = (id: string, name: string): CardDefinition => ({
  kind: 'card', id, name, description: '', author: '', revision: 1, cardType: 'banner', cost: 1, level: 1, maxCopies: 2, hyper: false, scripts: [],
});
const player = (id: string, name: string, seat: number) => ({ id, name, seat });
const view = (banners: { panel: string; owner: string; card: { definitionId: string } }[], players = [player('u0', '旅人', 0), player('u1', '商人', 1)]) => ({
  banners, players, catalog: { cards: { 'flag-a': bannerCard('flag-a', '甲旗'), 'flag-b': bannerCard('flag-b', '乙旗') } },
});

describe('banner markers on a panel (FB-069)', () => {
  it('marks an empty panel as having no banner at all', () => {
    const marks = bannersOnPanel(view([{ panel: 'p2', owner: 'u0', card: { definitionId: 'flag-a' } }]), 'p1');
    expect(marks.count).toBe(0);
    expect(marks.color).toBeUndefined();
    expect(marks.works).toEqual([]);
  });

  it('colours the tile with the seat colour of whoever planted the flag', () => {
    const marks = bannersOnPanel(view([{ panel: 'p1', owner: 'u1', card: { definitionId: 'flag-a' } }]), 'p1');
    expect(marks.count).toBe(1);
    expect(marks.color).toBe(SEAT_COLORS[1]);
    // 真人要的「能确认是哪张」：清单里给出作品名与是谁插的，作品对象也带上，明细里那条链接才点得动。
    expect(marks.works).toEqual([{ definition: expect.objectContaining({ id: 'flag-a', cardType: 'banner' }), name: '甲旗', by: '商人' }]);
  });

  it('counts every flag on one panel but keeps the first planter as the ring colour', () => {
    const marks = bannersOnPanel(view([
      { panel: 'p1', owner: 'u0', card: { definitionId: 'flag-a' } },
      { panel: 'p1', owner: 'u1', card: { definitionId: 'flag-b' } },
    ]), 'p1');
    expect(marks.count).toBe(2);
    expect(marks.color).toBe(SEAT_COLORS[0]);
    expect(marks.works.map(work => [work.name, work.by])).toEqual([['甲旗', '旅人'], ['乙旗', '商人']]);
  });

  it('falls back to the old flag green when the planter is not in this match', () => {
    const marks = bannersOnPanel(view([{ panel: 'p1', owner: 'gone', card: { definitionId: 'flag-a' } }]), 'p1');
    expect(marks.color).toBe(BANNER_FALLBACK_COLOR);
    expect(marks.works[0].by).toBe(t('room.ui.detail_banner_unknown'));
  });

  it('still lists a flag whose work is missing from the catalog', () => {
    const marks = bannersOnPanel(view([{ panel: 'p1', owner: 'u0', card: { definitionId: 'removed-flag' } }]), 'p1');
    expect(marks.count).toBe(1);
    // 没有 definition 就不给跳转，明细那一行只剩 ID 与「谁插的」。
    expect(marks.works[0].definition).toBeUndefined();
    expect(marks.works[0].name).toBe('removed-flag');
  });

  it('treats a board without game state as banner-free (workshop map editor shares this component)', () => {
    expect(bannersOnPanel(undefined, 'p1').count).toBe(0);
    expect(bannersOnPanel({ players: [player('u0', '旅人', 0)] }, 'p1').color).toBeUndefined();
  });

  it('does not leak banners of another panel into this one', () => {
    const marks = bannersOnPanel(view([
      { panel: 'p1', owner: 'u0', card: { definitionId: 'flag-a' } },
      { panel: 'p2', owner: 'u1', card: { definitionId: 'flag-b' } },
      { panel: 'p2', owner: 'u0', card: { definitionId: 'flag-a' } },
    ]), 'p2');
    expect(marks.count).toBe(2);
    expect(marks.works.map(work => work.name)).toEqual(['乙旗', '甲旗']);
  });
});
