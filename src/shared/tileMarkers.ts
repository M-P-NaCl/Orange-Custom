// FB-080（真人 2026-11-14 00:44，严重：「目前格子上存在特殊卡片（陷阱、旗帜、宝藏、孢子等）时，对应的标识
// 都是各自指定各自的显示位置的。这样不便于之后添加新种类，视觉效果也不好。推荐将对应标记统一收进右下角的一个
// grid进行管理。不管有多少个标记都对齐右下角并自动排布。标记的样式参考目前的banner以增加可视性。另外，
// 翻倍效果格子的"x2"字样与本需求无关，不列入这个管理方式。不过，为了避免位置撞车，将"x2"移动至左上角」）。
//
// 00:5x 当面问过四条并选定（这条是界面落点，按 DEVELOPMENT 的硬约束先定口径再动代码）：
//   ① grid 排布＝**每行 3 颗、最多两行（6 颗）**，右下角为锚点先往左排、满了往上叠；第 7 颗起不画图标，
//      最后一格收成「+N」角标（他挑的，不是我默认的「不封顶」——理由是标记多了别把整格盖住）；
//   ② 进 grid 的是**卡片类标记**：陷阱、地雷（布雷）、拾取（星星 / Hyper 卡 / 孢子）、旗帜；
//      传送节点的小编号与工坊里出生点的席位徽标不是卡片标记，留在原位；×2 按他说的挪到左上角；
//   ③ 旗帜那圈「外圈颜色＝谁插的」（FB-069 他定的）**保留**，旗子本体进 grid 并染成同一个席位色——
//      外环仍是「是谁插的」唯一颜色出口，旗子数还是标在标记角上；
//   ④ 拾取物按种类**拆成三个图标**（★ 星星 / ◈ Hyper 卡 / ❋ 孢子）——原先三种共用一个 ◆，
//      一格同时有星星和孢子时看不出来，这次正好在统一的 grid 里分掉。
// 样式（他指定「参考目前的 banner」）＝白圆垫底 + 图标带深描边，画法见 `components/Board.tsx`，
// 类名 `.tile-marker-*`（在 `styles.css`）。这份模块只管**数据与几何**：符号、颜色、槽位、上限，
// 中文名一律走词条 key（文本拼装层的口径，别在这里写死中文）。
// 拾取那三种的类型在 `shared/types.ts` 里是 GameState 里的内联形状，没有单独导出名，所以这里自带一份。
export type PickupKind = 'stars' | 'hyper' | 'spore';

export type TileMarkerKind = 'banner' | 'trap' | 'bomb' | 'pickupStars' | 'pickupHyper' | 'pickupSpore' | 'more';

export interface TileMarker {
  kind: TileMarkerKind;
  /** 画在槽位中间的那个字符。 */
  symbol: string;
  /** 图标填充色；旗帜是插旗那个人的席位色（外环同色），其余是这一类标记固定的颜色。 */
  color: string;
  /** 同名标记合并后的数量（>1 时标在图标右上角），旗帜用这个字段带出「几面旗」。 */
  count?: number;
  /** 悬停与读屏里那一句的词条 key（`count` 存在时带 {p0}）。「+N」那颗没有自己的词条——
   *  被收成角标的那些仍然在整格的汇总句里逐条写着，不必再给一个空洞的名字。 */
  labelKey?: string;
}

/** 右下角那张 grid：以右下角为锚点，第一行从右往左三格，满了往上一行。坐标是格子本体的局部坐标
 *  （格子面是 x −17…17、y −18…16，见 FB-051 那段注释），所以最右一列 x=11.8 加上圆底半径仍在面内。 */
export const MARKER_GRID: { x: number; y: number }[] = [
  { x: 11.8, y: 10.9 }, { x: 1.6, y: 10.9 }, { x: -8.6, y: 10.9 },
  { x: 11.8, y: 0.7 }, { x: 1.6, y: 0.7 }, { x: -8.6, y: 0.7 },
];
/** 标记圆底的半径与图标字号（两处渲染共用，改字号不会只改一边）。
 *  2026-11-14 01:2x 复验加要求「格子样式修改后标记变得不大明显，稍微扩大标记的大小」：半径 4 → 4.6、
 *  字号 7.8 → 8.6（约放大一成半）；间距跟着从 8.4 / 9.2 提到 9.6 / 9.6，两颗圆底之间仍留 0.4 的缝。
 *  边界仍然守住：最右一颗 11.8 + 4.6 ＝ 16.4 在 x 上限 17 之内，最下一排 11.2 + 4.6 ＝ 15.8 在 y 下限 16
 *  之内，最左一颗 −7.4 − 4.6 ＝ −12 也在面内。
 *  01:47 他再打回一次：「进一步扩大为圆底半径5，不必在意遮挡图标问题」→ 半径 **5**、字号 9.4、
 *  列距行距 10.2，并且明确不用为「标记压住格子主图标」避让（那只是排版上的礼貌，不是判据）。
 *  新边界仍是硬约束、不是审美：最右一列 11.8 + 5 ＝ 16.8（面到 17）、最下一排 10.9 + 5 ＝ 15.9（面到 16）、
 *  最左一颗 −8.6 − 5 ＝ −13.6；列距与行距都是 10.2，比两个圆底直径 10 多 0.2，标记之间仍不糊。
 *  上面那排圆顶在 y −4.3，与 ×2 那颗胶囊的底（−6.4）还留 2.1，两个角不撞。
 *  01:5x 他再来一句「略微缩小标记图标的大小，给圆底增加一个较细的黑边」：圆底**半径仍是 5**（上一句要的），
 *  只把图标从 9.4 收回到 8.6——图标比圆底小一圈之后，那圈黑边才显出来（图标顶到圆边时会把边吃掉）。
 *  黑边在 CSS 里（`.tile-marker-bed`，走 stroke 不用整块 opacity，否则边会被压淡成灰边）。 */
export const MARKER_BED_RADIUS = 5, MARKER_FONT_SIZE = 8.6;
/** 一格的标记上限：6 颗；超出后最后一格画「+N」。 */
export const MARKER_SLOTS = MARKER_GRID.length;

/** ×2 的位置（FB-080：为了给右下角的 grid 让位，从右下角挪到左上角；字号与写死黑色仍按 FB-051）。
 *  2026-11-14 01:2x 复验加要求「给"x2"增加一个白色胶囊背景」之后，这颗从 −10.4 往右挪到 −7.6：
 *  胶囊比字宽出一圈，太贴左沿会探出格子面（面是 x −17…17）。文字是 textAnchor=middle，所以这个
 *  x 就是胶囊的横向中心；上下按 9 号粗体的实际字形高度配（见下面那组常量）。 */
export const DOUBLE_MARK_POSITION = { x: -7.6, y: -9.6 };
/** ×2 背后那颗白色胶囊（两条渲染路径共用同一份，不再各写一遍）。高度按 9 号粗体「×2」的**实际字形外框**
 *  配的（e2e 当场量出来：原先 10.2 那档胶囊比字顶矮 0.5，字尖探出胶囊上沿）——上下各留 0.6 以上才像一颗
 *  胶囊而不是一条白杠。仍整个在格子面内（面上限 y −18）。 */
export const DOUBLE_MARK_PILL = { x: -16.6, y: -17.6, width: 18, height: 11.2, rx: 5.6 };

const PICKUP_SYMBOLS = { stars: '★', hyper: '◈', spore: '❋' } as const;
const PICKUP_LABEL_KEYS = { stars: 'room.ui.marker_pickup_stars', hyper: 'room.ui.marker_pickup_hyper', spore: 'room.ui.marker_pickup_spore' } as const;
/** 拾取物三种各一色（原先三种共用一个金色 ◆，进 grid 拆开后得各自能分开）。 */
const PICKUP_COLORS = { stars: '#b29243', hyper: '#7a5ea8', spore: '#4f8a4b' } as const;
const TRAP_COLOR = '#8a4b3f';
const BOMB_COLOR = '#37414b';

export interface TileMarkerSource {
  /** 这一格上插着的旗帜（FB-069）：`color` 是插旗人的席位色，`count` 是面数。 */
  banner?: { color: string; count: number };
  trap?: boolean;
  bomb?: boolean;
  /** 这一格上的拾取物（星星 / Hyper 卡 / 孢子），同种多个会并成一个标记带数量。 */
  pickups?: { kind: PickupKind }[];
}

/**
 * 一格该画哪些标记、按什么顺序。顺序＝重要度：旗帜（FB-069，还要配外环）→ 陷阱 → 地雷 → 拾取三类，
 * 这样超过 6 个被收成「+N」时先掉的是最不打紧的拾取，不会把旗子藏起来。
 */
export function tileMarkers(source: TileMarkerSource): TileMarker[] {
  const markers: TileMarker[] = [];
  if (source.banner && source.banner.count > 0) {
    markers.push({ kind: 'banner', symbol: '⚑', color: source.banner.color, count: source.banner.count, labelKey: 'room.ui.marker_banner' });
  }
  if (source.trap) markers.push({ kind: 'trap', symbol: '▲', color: TRAP_COLOR, labelKey: 'room.ui.marker_trap' });
  if (source.bomb) markers.push({ kind: 'bomb', symbol: '●', color: BOMB_COLOR, labelKey: 'room.ui.marker_bomb' });
  for (const kind of ['stars', 'hyper', 'spore'] as const) {
    const count = (source.pickups ?? []).filter(pickup => pickup.kind === kind).length;
    if (count > 0) markers.push({ kind: `pickup${kind.charAt(0).toUpperCase()}${kind.slice(1)}` as TileMarkerKind, symbol: PICKUP_SYMBOLS[kind], color: PICKUP_COLORS[kind], count, labelKey: PICKUP_LABEL_KEYS[kind] });
  }
  return markers;
}

/** 落到某一格上的那份：不超过 6 个原样画，超过就取前 5 个再补一颗「+N」（N＝被收成角标的那些的数量）。 */
export function tileMarkerSlots(markers: TileMarker[]): TileMarker[] {
  if (markers.length <= MARKER_SLOTS) return markers;
  const hidden = markers.length - (MARKER_SLOTS - 1);
  const more: TileMarker = { kind: 'more', symbol: `+${hidden}`, color: '#3b4238' };
  return [...markers.slice(0, MARKER_SLOTS - 1), more];
}

/** 悬停 / 读屏里那一句汇总（「这格上还有：陷阱、孢子」）。明细弹窗里那份逐条清单不受这条影响。 */
export function tileMarkerSummary(markers: TileMarker[], t: (key: string, params?: Record<string, string | number>) => string): string {
  const parts = markers.filter(marker => !!marker.labelKey).map(marker => (marker.count && marker.count > 1 ? `${t(marker.labelKey!)}×${marker.count}` : t(marker.labelKey!)));
  if (!parts.length) return '';
  return t('room.ui.marker_summary', { p0: parts.join('、') });
}

/* ---------- 格子明细（长按格子那个弹窗）里那份逐条清单 ----------
 * FB-080 收尾（真人 2026-11-14 02:14：「在格子明细（长按）里显示目前格子所包含的标记的信息。
 * 显示有必要的信息量即可」，当面问过三条他都选了推荐项）：
 *   ① 信息量＝**类型 + 数量 + 能跳的卡片链接**（陷阱是哪张卡、孢子 / Hyper 是哪张卡，点开就是那张卡的明细）；
 *      没探明的陷阱只写「有 N 个还没探明的陷阱」——隐藏信息不替玩家揭晓，跟棋盘上那颗标记一样；
 *      地雷写埋于第几轮（数据里没有"谁埋的"：埋雷是场地事件「布雷」发动的结果，不是某个人放的）；
 *   ② 呈现＝并成一节「这格上的标记」，按类型分组（旗帜是第一组，沿用 FB-069 那份「谁插的」）；
 *   ③ 这一格什么标记都没有时整节不出现。
 * 这份只出**数据与词条 key**，句子仍在组件里拼（文本拼装层那条口径）。 */
export interface TileMarkerDetailRow {
  /** 这一行固定是某个作品（陷阱卡 / Hyper 卡 / 孢子卡 / 旗帜卡）时给的名字与 ID；没有作品就没有链接。 */
  name?: string; cardId?: string;
  /** 这一行不是作品而是概念（地雷、星星、还没探明的陷阱）时走这条词条。 */
  labelKey?: string;
  /** 词条参数（地雷那行带埋下的轮次）。 */
  params?: Record<string, string | number>;
  /** 行尾那句补充说明（地雷写埋于第几轮）。 */
  hintKey?: string; hintParams?: Record<string, string | number>;
  /** 同一种有几个（>1 时行首标「×N」）。 */
  count: number;
  /** 只有旗帜用：这面旗是谁插的（FB-069 那份确认信息）。 */
  by?: string;
}

export interface TileMarkerDetailGroup { kind: TileMarkerKind; labelKey: string; rows: TileMarkerDetailRow[] }

export interface TileMarkerDetailSource {
  /** FB-069 那份：这一格上插着的旗帜（卡片名、是谁插的、能不能跳到那张卡）。 */
  banners?: { name: string; cardId?: string; by: string }[];
  /** 视图里那份陷阱：没探明的只剩 `panel`（`engine/game.ts` 的 `getPlayerView` 就这么给），所以也没有 cardId。 */
  traps?: { ownerName?: string; cardId?: string; cardName?: string }[];
  /** 埋于第几轮（`GameState.bombs` 那份）。 */
  bombs?: { chapter: number }[];
  /** 拾取物：`cardId` 只有 Hyper 卡与孢子那两类带着，星星没有。 */
  pickups?: { kind: PickupKind; cardId?: string; cardName?: string }[];
}

/** 按类型分组的那份清单；这一格没标记时返回空数组（明细里整节都不出现）。 */
export function tileMarkerDetails(source: TileMarkerDetailSource): TileMarkerDetailGroup[] {
  const groups: TileMarkerDetailGroup[] = [];
  const banners = source.banners ?? [];
  if (banners.length) {
    // 同一张 banner 卡被不同人插在同一格上时并成一行标数量，但「谁插的」仍然逐条写全，不合并成人名单。
    const byWork = new Map<string, TileMarkerDetailRow>();
    for (const banner of banners) {
      const key = banner.cardId ?? banner.name;
      const row = byWork.get(key);
      if (row) { row.count++; if (banner.by && !row.by!.includes(banner.by)) row.by = `${row.by}、${banner.by}`; }
      else byWork.set(key, { name: banner.name, cardId: banner.cardId, by: banner.by, count: 1 });
    }
    groups.push({ kind: 'banner', labelKey: 'room.ui.marker_banner', rows: [...byWork.values()] });
  }
  const traps = source.traps ?? [];
  if (traps.length) {
    const rows: TileMarkerDetailRow[] = [];
    const revealed = new Map<string, TileMarkerDetailRow>();
    let unknown = 0;
    for (const trap of traps) {
      if (!trap.cardId) { unknown++; continue; }
      const row = revealed.get(trap.cardId);
      if (row) row.count++;
      else revealed.set(trap.cardId, { name: trap.cardName ?? trap.cardId, cardId: trap.cardId, count: 1 });
    }
    rows.push(...revealed.values());
    if (unknown) rows.push({ labelKey: 'room.ui.detail_marker_trap_unknown', count: unknown });
    groups.push({ kind: 'trap', labelKey: 'room.ui.marker_trap', rows });
  }
  const bombs = source.bombs ?? [];
  if (bombs.length) {
    const chapters = [...new Set(bombs.map(bomb => bomb.chapter))].sort((one, two) => one - two);
    groups.push({ kind: 'bomb', labelKey: 'room.ui.marker_bomb', rows: [{ count: bombs.length, hintKey: 'room.ui.detail_marker_bomb_chapters', hintParams: { p0: chapters.join('、') } }] });
  }
  const stars = (source.pickups ?? []).filter(pickup => pickup.kind === 'stars');
  if (stars.length) groups.push({ kind: 'pickupStars', labelKey: 'room.ui.marker_pickup_stars', rows: [{ count: stars.length }] });
  for (const kind of ['hyper', 'spore'] as const) {
    const list = (source.pickups ?? []).filter(pickup => pickup.kind === kind);
    if (!list.length) continue;
    const byWork = new Map<string, TileMarkerDetailRow>();
    for (const pickup of list) {
      // Hyper 卡与孢子那份带着来源的卡片定义，能跳明细；万一没带（旧的拾取记录）就只报数量。
      const key = pickup.cardId ?? '';
      const row = byWork.get(key);
      if (row) row.count++;
      else byWork.set(key, pickup.cardId
        ? { name: pickup.cardName ?? pickup.cardId, cardId: pickup.cardId, count: 1 }
        : { count: 1 });
    }
    groups.push({
      kind: kind === 'hyper' ? 'pickupHyper' : 'pickupSpore',
      labelKey: kind === 'hyper' ? 'room.ui.marker_pickup_hyper' : 'room.ui.marker_pickup_spore',
      rows: [...byWork.values()],
    });
  }
  return groups;
}
