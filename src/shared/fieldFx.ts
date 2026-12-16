import type { Definition, EffectFlashTone, FieldFx, FieldFxKind } from './types';
import { displayCodePoints } from './displayEffects';

/**
 * FB-137（真人 2026-12-14「给全局效果增加场地特效」，`DEV-192`）：场地特效的**数据层**。
 * FB-143：场地卡（`cardType:'field'`）展开后共用同一份数据层——场地卡算最新一份来源，同种与全局合并、
 * 异种占一类；场地层的席位色解析为展开这张场地卡的使用者席位色（`seat`）。
 *
 * 分工与 `displayEffects.ts`（FB-120 那颗常驻徽标）、`effectFlashes.ts`（FB-121 那十六件一次性特效）
 * 完全一样：**这一份只管数据与几何**——有哪几种特效、每类几颗粒子、多大、多久、相位怎么错、
 * 同种几份怎么合并、几类封顶、内容取自哪件定义；画法在 `components/Board.tsx`，
 * 颜色只有一个出口（CSS 的 `--field-fx-color`：六个定值查 `FLASH_TONE_COLORS`、席位色由界面按
 * **当前回合玩家**现取——全局没有持有者，真人拍板席位色跟当前回合走）。两边都不参与判定。
 *
 * 真人两轮拍板的口径全部落在下面的常量与函数上：
 * ① **八种**：雨／雪／雾／星夜／萤火五件矢量 ＋ 图文三件（图标飘落／图标上浮／横幅文本）；
 *    图文三件的内容来源与退让梯子照 FB-120 那套（文本档留空→作品图像→作品名首字，`fieldFxContent`）。
 *    追记拍板 2026-12-14（同日看完实机视图）：删「落叶」；图标飘落／图标上浮两件的图标／文本
 *    放大到约两倍；横幅文本那一帧层级调低（格子下方、地图背景图片上方，`Board.tsx` 单独画）。
 * ② **不设强度档**：密度每类固定（`FIELD_FX_PARTICLE_COUNTS`），同种多份**合并成一帧**、
 *    密度随总层数增强、封顶三档（`fieldFxDensity`：1×／1.5×／2×）。
 * ③ **异种上限三类**（`FIELD_FX_MAX_KINDS`）：只画**最新**获得的三类（排序键＝该类最新那份实例在
 *    `reserves` 里的位置——引擎授予时 `push` 到末尾、叠层原地刷新，见 `engine/reserves.ts` 的 grantReserve），
 *    超出当场不画。
 * ④ **层序按种类固定**（`FIELD_FX_DRAW_ORDER`，与获得顺序无关）：雾（氛围蒙版）在最底 →
 *    雨／雪／图标飘落／图标上浮 → 萤火／星夜最上；横幅文本单独画在低层（格子下方、
 *    地图背景图片上方），这张表只决定它在合并清单里的位置。
 * ⑤ **确定性布局**：粒子坐标／相位一律走种子哈希（定义 ID＋种类＋序号），LAN 两端同一视图算出
 *    同一份——不用 `Math.random`，否则两台机器各画各的。
 */

/** 八种场地特效（追记拍板 2026-12-14 删「落叶」）。书写顺序就是工坊下拉的顺序（先五件矢量、再三件图文），与 labels.ts 那张表同源。 */
export const FIELD_FX_KINDS = ['rain', 'snow', 'fog', 'stars', 'firefly', 'iconFall', 'iconRise', 'iconBanner'] as const;

/**
 * 绘制次序（**从底到顶**）：雾那层氛围蒙版铺在最底下，降水与落体一族压在其上，
 * 萤火与星夜这类「发光点缀」再上一层。与获得顺序无关——上限筛选时才按获得顺序取
 * 「最新三类」，筛完照这张表排。横幅文本例外（追记拍板 2026-12-14）：`Board.tsx` 把它
 * 单独取出去画在低层（格子下方、地图背景图片上方），它在这张表里的位置只保它在
 * 合并清单里排最后。
 */
export const FIELD_FX_DRAW_ORDER: readonly FieldFxKind[] = ['fog', 'rain', 'snow', 'iconFall', 'iconRise', 'firefly', 'stars', 'iconBanner'];

/** 同屏最多画几类（真人拍板「上限 3 类」）。 */
export const FIELD_FX_MAX_KINDS = 3;

/** 图文三件：内容来源（作品图像／自定义文本）与那行文本只对它们有意义；其余六件是纯矢量、带着也不生效。 */
export const FIELD_FX_ICON_KINDS: readonly FieldFxKind[] = ['iconFall', 'iconRise', 'iconBanner'];
export const fieldFxUsesContent = (kind: FieldFxKind): boolean => FIELD_FX_ICON_KINDS.includes(kind);

/**
 * 每类的粒子基数与封顶。密度倍数（`fieldFxDensity`）乘在基数上、按封顶截住：
 * 雨 26→52、雪 20→40、雾 3→5（雾带本来就是大块，加到五带就满）、星 16→32、萤火 12→24、
 * 图文下落／上浮各 10→20。横幅恒一颗（那行字横越地图，没有「更密」一档）。
 */
export const FIELD_FX_PARTICLE_COUNTS: Record<Exclude<FieldFxKind, 'iconBanner'>, { base: number; cap: number }> = {
  rain: { base: 26, cap: 52 }, snow: { base: 20, cap: 40 }, fog: { base: 3, cap: 5 },
  stars: { base: 16, cap: 32 }, firefly: { base: 12, cap: 24 },
  iconFall: { base: 10, cap: 20 }, iconRise: { base: 10, cap: 20 },
};

/** 密度三档（真人「不设强度档，同种多份合并后按总层数增强、封顶三档」）。 */
export function fieldFxDensity(count: number): 1 | 1.5 | 2 {
  if (count <= 1) return 1;
  if (count === 2) return 1.5;
  return 2;
}

/** 某一类在给定密度下画几颗（横幅恒 1）。 */
export function fieldFxParticleCount(kind: FieldFxKind, density: number): number {
  if (kind === 'iconBanner') return 1;
  const scale = FIELD_FX_PARTICLE_COUNTS[kind];
  return Math.min(scale.cap, Math.round(scale.base * density));
}

/** 下落一族出屏外那点余量（粒子从显示区域上方外出发、落到下方外才淡出，屏幕上才没有「半截粒子」）。 */
export const FIELD_FX_MARGIN = 26;

/**
 * 内容退让梯子（照 FB-120 `resolveDisplayContent` 那三条，只是读 `fieldFx` 自己的 source／text）：
 * ① 文本档且填了（去首尾空白、按码点算）→ 原样用、不裁字；② 否则有作品图 → 用图；
 * ③ 都没有 → 作品名第一个码点顶上。图文三件专用；其余六件不读内容。
 */
export function fieldFxContent(fieldFx: FieldFx, definition: { name: string; image?: string }): { source: 'image' | 'text'; text?: string; image?: string; glyph?: string } {
  const text = fieldFx.text?.trim() ?? '';
  if (fieldFx.source === 'text' && displayCodePoints(text).length) return { source: 'text', text };
  if (definition.image) return { source: 'image', image: definition.image };
  const name = displayCodePoints(definition.name ?? '');
  return { source: 'image', glyph: name[0] ?? '' };
}

/** 一帧正在场的场地特效（合并与封顶之后）。 */
export interface FieldFxLayer {
  kind: FieldFxKind;
  /** 内容与配色取自哪件定义（同种合并时取**最新**那份贡献实例的定义——内容与色相以最新那份为准）。 */
  definitionId: string;
  tone: EffectFlashTone;
  /** 图文三件才有：解析好的内容（来源／文本／图像／首字兜底）。 */
  content?: { source: 'image' | 'text'; text?: string; image?: string; glyph?: string };
  /** 合并后的总份数（叠加型按层数求和、交叉型按份数求和，与 `seatDisplayMarkers` 同口径）。 */
  count: number;
  /** 密度倍数（1／1.5／2），画多少颗粒子由 `fieldFxParticleCount` 与它现算。 */
  density: number;
  /** FB-143：场地卡层才带——展开这张场地卡的使用者席位（0 起）；全局层不带，席位色按当前回合玩家。 */
  seat?: number;
}

/**
 * 场上该画哪几帧、每帧什么内容。输入照 `SeatDisplayInput` 那条口径：调用处先把
 * `owner === '__global'` 的实例筛好递进来（`Board.tsx` 对局与沙盒都是这么筛的），
 * 这一处只管「定义为全局且配了 fieldFx」那道门与合并／封顶／层序。
 */
export function fieldFxLayers(input: { reserves?: { definitionId: string; layers: number }[]; field?: { definitionId: string; seat?: number }; lookup: (definitionId: string) => Definition | undefined }): FieldFxLayer[] {
  const merged = new Map<FieldFxKind, { definitionId: string; count: number; latest: number; seat?: number }>();
  (input.reserves ?? []).forEach((effect, index) => {
    const definition = input.lookup(effect.definitionId);
    if (!definition || definition.kind !== 'global' || !definition.fieldFx) return;
    const kind = definition.fieldFx.kind;
    const count = definition.stacking === 'stack' ? effect.layers : 1;
    const current = merged.get(kind);
    if (!current) { merged.set(kind, { definitionId: effect.definitionId, count, latest: index }); return; }
    current.count += count;
    // 内容与配色以**最新**那份贡献实例的定义为准（真人拍板）：位置更靠后＝授予更晚。
    if (index > current.latest) { current.latest = index; current.definitionId = effect.definitionId; }
  });
  // FB-143：场地卡展开算最新一份来源（latest＝reserves.length）：同种与全局合并、count 加 1，
  // 最新定义与席位色取场地卡；异种单独占一类（同样是最新，必进三类上限）。
  const fieldIndex = (input.reserves ?? []).length;
  const fieldDefinition = input.field ? input.lookup(input.field.definitionId) : undefined;
  if (input.field && fieldDefinition && fieldDefinition.kind === 'card' && fieldDefinition.cardType === 'field' && fieldDefinition.fieldFx) {
    const kind = fieldDefinition.fieldFx.kind;
    const current = merged.get(kind);
    if (!current) merged.set(kind, { definitionId: input.field.definitionId, count: 1, latest: fieldIndex, seat: input.field.seat });
    else { current.count += 1; current.latest = fieldIndex; current.definitionId = input.field.definitionId; current.seat = input.field.seat; }
  }
  // 上限：只留**最新**的三类（排序键＝该类最新那份实例的位置），超出当场不画。
  const kept = [...merged.entries()].sort((a, b) => b[1].latest - a[1].latest).slice(0, FIELD_FX_MAX_KINDS);
  const layers: FieldFxLayer[] = [];
  for (const [kind, entry] of kept) {
    const definition = input.lookup(entry.definitionId);
    const fieldFx = definition?.kind === 'global' ? definition.fieldFx
      : definition?.kind === 'card' && definition.cardType === 'field' ? definition.fieldFx : undefined;
    if (!definition || !fieldFx) continue;
    const layer: FieldFxLayer = { kind, definitionId: entry.definitionId, tone: fieldFx.tone, count: entry.count, density: fieldFxDensity(entry.count), ...(entry.seat !== undefined ? { seat: entry.seat } : {}) };
    if (fieldFxUsesContent(kind)) layer.content = fieldFxContent(fieldFx, definition);
    layers.push(layer);
  }
  // 层序按种类固定（雾在最底、横幅最上），与获得顺序无关。
  return layers.sort((a, b) => FIELD_FX_DRAW_ORDER.indexOf(a.kind) - FIELD_FX_DRAW_ORDER.indexOf(b.kind));
}

/** 一颗粒子要画在哪、多大、走多远、错多少相位（`Board.tsx` 只照它画）。 */
export interface FieldFxParticle {
  /** 基址位置（棋盘用户坐标；下落一族在显示区域上方外、上浮一族在区域内偏下）。 */
  x: number;
  y: number;
  /** 形状尺寸：雨丝长度／雪与星点的半径／雾带宽度／图文粒子边长（用户单位；图文下落／上浮两件按追记拍板 2026-12-14 放大约两倍）。 */
  size: number;
  /** 一程走多远（像素；向下为正——雨／雪／图标下落，向上为负——萤火／图标上浮）。 */
  travel: number;
  /** 一程里的横向行程（像素；rain＝恒定斜移量、snow＝飘摆幅度、0＝不摆）。 */
  sway: number;
  /** 一程里的自身旋转角度（度；0＝不转——图文粒子才转）。 */
  rotate: number;
  /** 一程的时长（毫秒）。 */
  duration: number;
  /** 相位延迟（秒；一程内错开，看上去才是连续的一串而不是一起掉）。 */
  delay: number;
}

export interface FieldFxRect { x: number; y: number; width: number; height: number }

/**
 * 种子哈希（FNV-1a 起步、mulberry32 取数）：同一个种子每次跑都是同一串数——
 * LAN 两端、断线重连、刷新页面都照这份画，粒子不会各跳各的。
 */
function seededRandom(seed: string): () => number {
  let hash = 2166136261 >>> 0;
  for (const ch of seed) { hash ^= ch.codePointAt(0) ?? 0; hash = Math.imul(hash, 16777619) >>> 0; }
  return () => {
    hash = (hash + 0x6d2b79f5) >>> 0;
    let t = hash;
    t = (t + Math.imul(t ^ (t >>> 15), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number) => Number(value.toFixed(2)) || 0;

/**
 * 一帧特效的全部粒子（确定性：种子＝定义 ID＋种类＋序号，与 `viewRect` 现值无关地同序，
 * 位置与行程随视口矩形现算——镜头缩放平移时粒子跟着重新铺开，次序不变）。
 * 横幅只出一颗：位置钉在视口正中偏上，`travel` 是横越整块显示区域的那一程。
 */
export function fieldFxParticles(layer: FieldFxLayer, rect: FieldFxRect): FieldFxParticle[] {
  const count = fieldFxParticleCount(layer.kind, layer.density);
  const margin = FIELD_FX_MARGIN;
  const fallDistance = rect.height + margin * 2;
  const particles: FieldFxParticle[] = [];
  for (let index = 0; index < count; index++) {
    const seed = `${layer.definitionId}:${layer.kind}:${index}`;
    const roll = seededRandom(seed);
    // 先各取一个 0–1 的公共随机数序列（同一种子同一串），再按种类落到各自的尺上。
    const xRatio = roll(), yRatio = roll(), sizeRoll = roll(), durationRoll = roll(), swayRoll = roll();
    const x = round(rect.x + xRatio * rect.width);
    switch (layer.kind) {
      case 'rain': {
        // 追记（真人 2026-12-14）：雨点略微倾斜一点角度下落——横向恒定斜移（rain 这一档的 sway 就是
        // 斜移量，约行程的 12–18%、合 7–10 度上下，全场同一个风向），雨丝形状照**同一角度**倾斜
        // （`Board.tsx` 用 atan2(sway, travel) 现算），斜的落点与斜的丝身是同一个风。
        // 追记三（真人 2026-12-14 19:0x）：倾斜方向反向（斜移取负）、倾斜量不变。
        const slant = round(-fallDistance * (0.12 + sizeRoll * 0.06));
        particles.push({
          x, y: round(rect.y - margin),
          size: round(8 + sizeRoll * 6), travel: round(fallDistance), sway: slant, rotate: 0,
          duration: round(1400 + durationRoll * 800), delay: round(xRatio * 2.2),
        });
        break;
      }
      case 'snow': {
        // 追记（真人 2026-12-14）：雪花飘落从直线改为略有飘动。追记三（19:0x）修过一轮：原先把摆
        // 塞进下落通道里、周期跟着那一程走，横向每秒才两三个像素看不出摆、ease-in-out 又让纵向
        // 速度一顿一顿——现改成**外层直线匀速下落**、摆挂在内层 `field-fx-sway` 那条独立通道
        //（左右往复、周期与下落解耦）。追记四（19:0x）再修一轮：摆幅放大到 20–44px、摆周期缩到
        // 1200ms（横向速度才读得出「左右反复移动」），垂直那一程时长翻倍＝下落速度降约一半。
        particles.push({
          x, y: round(rect.y - margin),
          size: round(1.2 + sizeRoll * 1.2), travel: round(fallDistance), sway: round(20 + swayRoll * 24), rotate: 0,
          duration: round(6000 + durationRoll * 4000), delay: round(xRatio * 5),
        });
        break;
      }
      case 'fog': {
        // 雾带是横贯的大块：宽度按视口宽的一半上下、位置铺满整块区域，各自以极缓的速度横移并明暗。
        particles.push({
          x: round(rect.x + (xRatio - 0.5) * rect.width * 0.4), y: round(rect.y + yRatio * rect.height * 0.85),
          size: round(rect.width * (0.35 + sizeRoll * 0.3)), travel: round(rect.width * 0.18 + swayRoll * rect.width * 0.1), sway: 0, rotate: 0,
          duration: round(9000 + durationRoll * 5000), delay: round(xRatio * 9),
        });
        break;
      }
      case 'stars': {
        // 星夜：位置钉死、只明灭（闪烁），不移动。
        particles.push({
          x, y: round(rect.y + yRatio * rect.height),
          size: round(1.6 + sizeRoll * 1.4), travel: 0, sway: 0, rotate: 0,
          duration: round(1800 + durationRoll * 1800), delay: round((xRatio + yRatio) * 1.8),
        });
        break;
      }
      case 'firefly': {
        // 萤火：从区域内偏下出发缓缓上浮、明灭（上浮一程后淡出，相位错开）。
        const startY = round(rect.y + rect.height * (0.35 + yRatio * 0.6));
        particles.push({
          x, y: startY,
          size: round(1.8 + sizeRoll * 0.8), travel: round(-(rect.height * 0.25 + sizeRoll * rect.height * 0.2)), sway: round((swayRoll - 0.5) * 10), rotate: 0,
          duration: round(4000 + durationRoll * 3000), delay: round(xRatio * 7),
        });
        break;
      }
      case 'iconFall': {
        // 追记拍板 2026-12-14：图标／文本放大到约两倍（边长 9–12 → 18–24；文本档照粒子宽现缩，跟着一起大）。
        particles.push({
          x, y: round(rect.y - margin),
          size: round(18 + sizeRoll * 6), travel: round(fallDistance), sway: round((swayRoll - 0.5) * 12), rotate: round((swayRoll - 0.5) * 60),
          duration: round(4500 + durationRoll * 2500), delay: round(xRatio * 7),
        });
        break;
      }
      case 'iconRise': {
        // 同 iconFall（追记拍板 2026-12-14）：边长 9–12 → 18–24。
        const startY = round(rect.y + rect.height * (0.4 + yRatio * 0.55));
        particles.push({
          x, y: startY,
          size: round(18 + sizeRoll * 6), travel: round(-(rect.height * 0.35 + sizeRoll * rect.height * 0.25)), sway: round((swayRoll - 0.5) * 12), rotate: round((swayRoll - 0.5) * 40),
          duration: round(5000 + durationRoll * 2500), delay: round((xRatio + yRatio) * 4),
        });
        break;
      }
      case 'iconBanner': {
        // 那行字横越整块显示区域：从左侧屏外出发、到右侧屏外淡出，一程极缓、循环。
        particles.push({
          x: round(rect.x), y: round(rect.y + rect.height * 0.5),
          size: 0, travel: round(rect.width), sway: 0, rotate: 0,
          duration: round(16000 + durationRoll * 6000), delay: 0,
        });
        break;
      }
    }
  }
  return particles;
}
