// FB-069（真人 2026-11-13 10:30）：「这一格上插着哪几张旗帜（banner）卡」的一份读法，棋盘与格子明细共用。
// 画法由真人选定（甲）：格子外面描一圈席位色 + 格子内部右下角一面同色小旗，见 `src/components/Board.tsx`；
// 确认方式也只选定「只在格子明细里列清单」，见 `src/components/ContentDetails.tsx` 的 `inspectPanel`——
// 旗子本身不做成单独可点的控件，也不加侧栏「场上旗帜」总览。
// 纯读展示：banner 早在按席位下发的 `PlayerView.banners` 里带着 card / owner / panel（`getPlayerView` 只收陷阱那份），
// 所以这里只是把已有数据整理成两份界面都要的同一份口径，不动引擎、不动版本号、不动存档与消息面。
import { SEAT_COLORS } from './labels';
import { t } from './text';
import type { CardDefinition } from './types';

/** 查不到插旗人（席位不在这一局里，或在读一帧旧的演出快照）时，外圈与小旗退回原来那颗旗的绿。 */
export const BANNER_FALLBACK_COLOR = '#6b8f55';

/** 清单里的一面旗：作品查不到（被禁用、不在本局目录里）时 `definition` 为空，界面只写 ID、不给跳转。 */
export interface PlacedBannerWork { definition?: CardDefinition; name: string; by: string }

/** 棋盘要的颜色与明细要的清单一起给，免得两处各自排一次、口径漂移。 */
export interface BannerMarks { count: number; color?: string; works: PlacedBannerWork[] }

/** 结构上够用的最小视角：按席位下发的 `PlayerView` 与逐帧回放的演出快照都满足（两边都带 banners / players / catalog）。 */
export interface BannerView {
  banners?: readonly { panel: string; owner: string; card: { definitionId: string } }[];
  players?: readonly { id: string; name: string; seat: number }[];
  catalog?: { cards?: Record<string, CardDefinition | undefined> };
}

/**
 * 按格子取旗帜标记：`count` 是这一格上挂了几面，`color` 是外圈与旗面的颜色（**第一面旗**那个人的席位色，
 * 同一格多人插旗时外圈只有一种颜色，具体都有谁在 `works` 里逐条写），`works` 按插旗先后排，给格子明细列清单。
 */
export function bannersOnPanel(view: BannerView | undefined, panelId: string): BannerMarks {
  const placed = (view?.banners ?? []).filter(banner => banner.panel === panelId);
  if (!placed.length) return { count: 0, works: [] };
  const players = view?.players ?? [];
  const seat = players.find(player => player.id === placed[0].owner)?.seat;
  const cards = view?.catalog?.cards ?? {};
  const nameOf = (playerId: string) => players.find(player => player.id === playerId)?.name ?? t('room.ui.detail_banner_unknown');
  return {
    count: placed.length,
    color: seat === undefined ? BANNER_FALLBACK_COLOR : SEAT_COLORS[seat] ?? BANNER_FALLBACK_COLOR,
    works: placed.map(banner => {
      const definition = cards[banner.card.definitionId];
      return { definition, name: definition?.name ?? banner.card.definitionId, by: nameOf(banner.owner) };
    }),
  };
}
