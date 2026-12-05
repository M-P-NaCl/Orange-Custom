import type { EffectFlash, EffectFlashAnchor, EffectFlashKind, EffectFlashPower, EffectFlashScope, EffectFlashTone } from './types';
// 一行文本大约多宽、按码点切两件事 FB-120 已经有一份（那边是常驻徽标的胶囊，这边是一次性特效），
// 估算口径必须同源，否则同一行字在棋子旁那颗徽标里装得下、在这颗特效里却被裁掉。
import { displayCodePoints, displayTextWidth } from './displayEffects';

/**
 * FB-121（真人 2026-11-30 提的「由节点诱发的一次性特效」，`DEV-141`）：「展示特效」节点的数据层。
 *
 * 分工与 FB-120 那颗常驻徽标完全一样（也与 `shared/tileMarkers.ts`、`shared/regions.ts` 同一条）：
 * **这一份只管数据与几何**——有哪几种特效、每档多大、多久、几颗粒子、排在哪儿、字号缩到多少、
 * 落在谁或哪一格上（那条退让梯子也在这一处，引擎与界面读的是同一个结果）；
 * 画法在 `components/Board.tsx`，颜色只有「暖金／冷白」两个值写在这里，席位色由界面按落点现取。
 *
 * 四条拍板口径落在下面的常量上（真人 2026-11-30 20:4x 四圈）：
 * ① **首批四件**：闪光爆芯／扩散环／光点上浮／文字飘升（四件套，不含被砍掉的双环反转、格子亮起与落星雨）；
 *    DEV-152（真人 2026-12-05「增加更多颜色与特效种类，可以不限于粒子类型」）把当年砍掉的三件加回来，
 *    另添星芒爆闪／漩涡／光柱，共**十件**；配色从三档扩到**七档**（追加焰红／冰蓝／翠绿／幻紫）。
 *    DEV-153（真人 2026-12-05「加一些不同性质的特效，如全屏范围的特效或是镜头特效」，结构 A2）再加
 *    **十二件**分进两种新范围——全屏八件（全屏色闪／整盘冲击波／斜向扫光／全屏星雨／边缘流光／暗角聚焦／
 *    放射冲击线／大字横幅）与镜头四件（震屏／推近特写／拉远全图／平移聚焦），种类 10→**22**。
 * ② **只走棋盘层**：这里没有任何与中央弹窗相关的东西——不进演出队列、不占那 7 项额度、不产生等待；
 * ③ **同屏 6 颗**：`FLASH_CONCURRENCY`，多出来的直接丢（不是排队，装饰不该积压）；
 * ④ **节奏「无」不播、切后台与重连不补播**：那是界面那侧的闸门（`components/useBoardEffects.ts`），
 *    这里只有「这一颗该多大、多久」，档位一旦定了就**不受节奏三档放大**——它是棋盘层，不是弹窗停留。
 */

/**
 * 二十二种特效，按**三种范围**分组（DEV-153，真人 2026-12-05 结构 A2：属性页加一颗「特效范围」下拉，
 * 种类随范围收窄）。书写顺序就是工坊下拉的顺序：先棋盘十件（DEV-141／152），再全屏八件，再镜头四件。
 * `as const` 是为了给 zod 直接用，同 `statFixes.ts` 的 FIXABLE_STATS；`EFFECT_FLASH_KINDS` 仍是那三组合并
 * 起来的**一张平表**（zod 与 `data-fx-kind` 都读它），分组只服务下拉与端口那两条口径。
 */
export const EFFECT_FLASH_KINDS_BY_SCOPE = {
  /** 棋盘特效：锚在单位／格子／画面中央的那十件（DEV-141 四件套＋DEV-152 六件）。 */
  board: ['burst', 'ring', 'rise', 'text', 'doubleRing', 'tileGlow', 'starRain', 'starBurst', 'vortex', 'beam'] as const,
  /** 全屏特效：罩住整块显示区域的那八件（锚点钉死画面中央，属性页不出落点下拉；`banner` 读文本端口）。 */
  fullscreen: ['screenFlash', 'shockwave', 'sweep', 'starStorm', 'edgeGlow', 'vignette', 'impactLines', 'banner'] as const,
  /** 镜头特效：动镜头本身的那四件（画面上什么都不出现；震屏与拉远全图连落点也不要）。 */
  camera: ['shake', 'punchIn', 'zoomOut', 'panTo'] as const,
} as const;
export const EFFECT_FLASH_SCOPES = ['board', 'fullscreen', 'camera'] as const;
export const EFFECT_FLASH_KINDS = [...EFFECT_FLASH_KINDS_BY_SCOPE.board, ...EFFECT_FLASH_KINDS_BY_SCOPE.fullscreen, ...EFFECT_FLASH_KINDS_BY_SCOPE.camera] as const;

/** 种类 → 范围（派生表，节点上不另存范围字段——范围与种类永远一致，因为范围只是种类的另一种读法）。 */
const SCOPE_OF_KIND: Record<string, EffectFlashScope> = Object.fromEntries(
  (Object.keys(EFFECT_FLASH_KINDS_BY_SCOPE) as EffectFlashScope[]).flatMap(scope => [...EFFECT_FLASH_KINDS_BY_SCOPE[scope]].map(kind => [kind, scope])),
);
export const flashScopeOf = (kind: EffectFlashKind): EffectFlashScope => SCOPE_OF_KIND[kind] ?? 'board';
/** 某个范围的第一件（属性页换范围下拉时，种类就换成它——`GraphEditor` 的 setConfig 那一处用）。 */
export const firstKindOfScope = (scope: EffectFlashScope): EffectFlashKind => (EFFECT_FLASH_KINDS_BY_SCOPE[scope] ?? EFFECT_FLASH_KINDS_BY_SCOPE.board)[0];

/**
 * 落点下拉**不出现**的种类（DEV-153）：全屏那八件（罩住整块显示区域，锚点钉死画面中央）与镜头类里
 * 不需要目标的震屏／拉远全图。推近特写与平移聚焦仍要落点（朝谁推、移去哪），照旧出端口。
 * `resolveFlash` 与端口过滤、属性页三处读的是这同一份。
 */
const FORCED_CENTER_KINDS: ReadonlySet<string> = new Set<string>([...EFFECT_FLASH_KINDS_BY_SCOPE.fullscreen, 'shake', 'zoomOut']);
export const flashAnchorForced = (kind: EffectFlashKind): boolean => FORCED_CENTER_KINDS.has(kind);
/** 读「文本」端口的种类：棋盘的文字飘升与全屏的大字横幅（DEV-153）。 */
export const FLASH_TEXT_KINDS: readonly EffectFlashKind[] = ['text', 'banner'];
/** 镜头特效那四件（界面拿它分通道：镜头通道同屏一颗、替换式；棋盘通道六颗、丢新式）。 */
export const CAMERA_FLASH_KINDS: ReadonlySet<string> = new Set<string>(EFFECT_FLASH_KINDS_BY_SCOPE.camera);
export const isCameraFlashKind = (kind: EffectFlashKind): boolean => CAMERA_FLASH_KINDS.has(kind);
export const isFullFlashKind = (kind: EffectFlashKind): boolean => flashScopeOf(kind) === 'fullscreen';
export const EFFECT_FLASH_POWERS = ['small', 'normal', 'large'] as const;
export const EFFECT_FLASH_TONES = ['seat', 'gold', 'white', 'red', 'blue', 'green', 'purple'] as const;
export const EFFECT_FLASH_ANCHORS = ['unit', 'panel', 'center'] as const;

/** 同屏最多几颗（④：超出就直接丢新的，不排队、不积压）。 */
export const FLASH_CONCURRENCY = 6;

/**
 * 强度三档的**时长**（毫秒）。三条都是当场算好的经验值：小到一闪而过不打扰读盘，大到能看清一圈扩散。
 * 一次性特效没有「停了还读得清」的问题（不像 FB-120 的常驻徽标），所以这里只管好看与否。
 * 不受「游戏节奏」的 1／1.5 倍放大——那个倍数只落在弹窗停留上（见 `presentationQueue.ts` 的 FB-079 那段）。
 */
export const FLASH_DURATIONS: Record<EffectFlashPower, number> = { small: 520, normal: 780, large: 1120 };
/** 强度三档的**尺寸**倍数（整组缩放，画在落点那一层的 transform 里，不参与动画）。 */
export const FLASH_SCALES: Record<EffectFlashPower, number> = { small: 0.72, normal: 1, large: 1.45 };

/**
 * DEV-153 镜头特效那四件的量尺（真人 2026-12-05 拍板「震屏／推近特写／拉远全图／平移聚焦」）。
 * 时长一律沿用 `FLASH_DURATIONS`（强度三档照旧），这里只管「抖多大、推多近、三段怎么分」：
 * - 震屏：振幅按强度三档（棋盘用户单位；整盘约 1000×560，6.5 单位≈半格的一成，够看见又不晃眼），
 *   共 `FLASH_SHAKE_CYCLES` 次摆动、线性衰减（写法在 `useBoardCamera.ts` 的 shake）。
 * - 推近特写：zoom 乘数（×当前缩放，再被镜头的 MAX_ZOOM 截住）。
 * - 移动类（推近／平移／拉远）的三段占比：滑入 → 停留 → 滑回，停留那一截让特效「看得见」。
 */
export const FLASH_SHAKE_AMPLITUDES: Record<EffectFlashPower, number> = { small: 3.5, normal: 6.5, large: 10 };
export const FLASH_SHAKE_CYCLES = 4;
export const FLASH_PUNCH_ZOOMS: Record<EffectFlashPower, number> = { small: 1.6, normal: 2.2, large: 3.0 };
export const FLASH_GLIDE_IN_SHARE = 0.45, FLASH_GLIDE_HOLD_SHARE = 0.3;

/** 文字档那行短文本的上限（按**码点**算，emoji 算一个字）。写超了截断，不报错——一颗装饰不该打断作者这条效果。 */
export const FLASH_TEXT_MAX = 12;
/** 文字档的字号上下限：缩字号、**不裁字**（与 FB-120 那三条退让里的③同一口径）。 */
export const FLASH_TEXT_FONT_MAX = 11, FLASH_TEXT_FONT_MIN = 3.6;
/** 一行字最多占多宽：挂在棋子或格子上那一档＝一格宽（格子面 x −17…17），画面中央那一档放宽到整盘正中一带。 */
export const FLASH_TEXT_MAX_WIDTH_TILE = 34, FLASH_TEXT_MAX_WIDTH_CENTER = 120;

/**
 * 闪光爆芯：中心那颗实心圆半径＋放射短线（8 条）。尺子按棋子量：本体圆 r=12、外面那圈席位色光环 r=18
 * （见 `components/Board.tsx` 的 `pawn-portrait`／`pawn-halo`），一格面 34 见方，而棋盘视野是 1000×560
 * 用户单位≈1:1 的 css 像素。第一版外沿只到 10.5，2026-11-30 实拍特写里**整朵闪光藏在棋子背后**看不见，
 * 所以内沿让到 7（从本体里缘出发）、外沿拉到 20（刚出那圈光环）——中心那颗也从 3 加到 4，不然被本体盖掉。
 */
export const FLASH_CORE_RADIUS = 4, FLASH_RAY_COUNT = 8, FLASH_RAY_INNER = 7, FLASH_RAY_OUTER = 20, FLASH_RAY_STROKE = 1.6;
/** 扩散环：一圈从内向外扩出去的线环（基准半径 12＝棋子本体那么宽、描边 1.8，动画里 scale 0.25 → 1.9，
 *  最大约 23 单位＝半格多，正好是「这格上闪了一下」的量）。 */
export const FLASH_RING_RADIUS = 12, FLASH_RING_STROKE = 2.2;
/** 光点上浮：五颗、排开 12 单位（比一格窄一档）、每颗 r=2（原来 1.1 在整盘上只有两个像素，看不见）、
 *  往上飘 22 单位（≈从棋子中心飘到光环外沿之上）。 */
export const FLASH_RISE_COUNT = 5, FLASH_RISE_SPAN = 12, FLASH_RISE_POINT = 2, FLASH_RISE_LIFT = 22;
/** 五颗的错相位（占总时长的比例）与每颗自己那一段占总时长的比例——最后一颗正好在整组结束时飘完。 */
export const FLASH_RISE_STAGGER = 0.075, FLASH_RISE_PART_SHARE = 0.7;

/** DEV-152 双环反转：内圈那道的半径与描边（外圈复用扩散环那两份；动画里外扩内收，方向相反）。 */
export const FLASH_DOUBLE_INNER_RADIUS = 6, FLASH_DOUBLE_INNER_STROKE = 1.6;
/** DEV-152 格子亮起：圆角矩形的半边长与圆角（一格面 34 见方，15 半边留出一圈边距，正好「这一格亮了」）。 */
export const FLASH_TILE_HALF = 15, FLASH_TILE_RX = 7;
/** DEV-152 落星雨：四颗、排开 16 单位、每颗四角星芒外接半径 2.6；错相位与每颗那一段的比例与光点上浮同一把尺。 */
export const FLASH_RAIN_COUNT = 4, FLASH_RAIN_SPAN = 16, FLASH_RAIN_POINT = 2.6;
/** DEV-152 星芒爆闪：那颗四角星芒的外接半径（比棋子本体 r=12 大一圈，旋转着放大炸开）。 */
export const FLASH_STARBURST_SIZE = 13;
/** DEV-152 漩涡：阿基米德螺线绕两圈、最外沿 16 单位（与扩散环最大那圈同量级）、描边 1.8。 */
export const FLASH_VORTEX_TURNS = 2, FLASH_VORTEX_RADIUS = 16, FLASH_VORTEX_STROKE = 1.8;
/** DEV-152 光柱：从落点向上展开的收腰柱体（下宽上窄），坐标写死成一条路径——几何归这一层，Board 只画。 */
export const FLASH_BEAM_BOTTOM = 12, FLASH_BEAM_TOP = -30, FLASH_BEAM_HALF_BOTTOM = 5, FLASH_BEAM_HALF_TOP = 2.4;

/** 六个写死的色系（席位色不在这里——它按落点现取；这个灰是「连席位都读不到」的兜底）。DEV-152 从两个扩到六个。 */
export const FLASH_TONE_COLORS = { gold: '#d9a13a', white: '#f4f6ef', red: '#e2574c', blue: '#5aa7d9', green: '#5fae6e', purple: '#a678d9' } as const;
export const FLASH_TONE_NEUTRAL = '#8d958a';

/** 坐标一律留两位小数，并把 −0 归成 0（与 `displayEffects.ts` 同一把尺，走查里 −0 与 0 不是同一个值）。 */
const round = (value: number) => Number(value.toFixed(2)) || 0;

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(String(value)) ? String(value) as T : fallback;

export const flashDurationMs = (power: EffectFlashPower) => FLASH_DURATIONS[power] ?? FLASH_DURATIONS.normal;
export const flashScale = (power: EffectFlashPower) => FLASH_SCALES[power] ?? FLASH_SCALES.normal;

/**
 * ⑦ 那条并发上限：同屏最多 `FLASH_CONCURRENCY` 颗，**多出来的直接丢**而不是排队积压——
 * 装饰不该排到下一次行动前面。界面在收事件的那一处调它（`components/useGamePresentation.ts`），
 * 抽出来只为让这条上限能被单测钉住（丢的是新到的那几颗，不是先来那几颗，顺序也不能反）。
 */
export function admitFlashes<T>(waiting: readonly T[], live: number, cap = FLASH_CONCURRENCY): T[] {
  const room = cap - live;
  return room <= 0 ? [] : waiting.slice(0, room);
}

/**
 * DEV-153 镜头通道的并发口径：同屏最多**一颗**，而且与棋盘通道（丢新式）相反——**新来的替换旧的**。
 * 镜头特效是「移动」不是「装饰」：两颗推近叠在一起只会互相打架，所以新的来了旧的当场归位
 * （`useBoardCameraFx` 那侧 cancelFx），不排队也不积压。截的是**最后** `cap` 颗＝最新那颗。
 */
export const FLASH_CAMERA_CONCURRENCY = 1;
export function admitCameraFlashes<T>(waiting: readonly T[], cap = FLASH_CAMERA_CONCURRENCY): T[] {
  return waiting.slice(Math.max(0, waiting.length - cap));
}

/**
 * 这一颗画什么颜色：席位色走「挂在谁身上」那位（`seatColor` 由界面按 `unit` → `actor` 的顺序现取），
 * 读不到席位（画面中央、或触发者是野怪）就退中性灰——不猜色，也不因为读不到就不画。
 * 写死的六个色系（DEV-152 起）直接从 `FLASH_TONE_COLORS` 查表，不再一颗颗 if。
 */
export function flashColor(tone: EffectFlashTone, seatColor?: string): string {
  const fixed = (FLASH_TONE_COLORS as Record<string, string>)[tone];
  if (fixed) return fixed;
  return seatColor ?? FLASH_TONE_NEUTRAL;
}

/** 八条放射短线的两个端点（角度从正上方起等分，这样第一颗总是朝上、不会随档位歪掉）。 */
export function flashRays(): { x1: number; y1: number; x2: number; y2: number }[] {
  return Array.from({ length: FLASH_RAY_COUNT }, (_, index) => {
    const angle = (Math.PI * 2 * index) / FLASH_RAY_COUNT - Math.PI / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return { x1: round(cos * FLASH_RAY_INNER), y1: round(sin * FLASH_RAY_INNER), x2: round(cos * FLASH_RAY_OUTER), y2: round(sin * FLASH_RAY_OUTER) };
  });
}

/**
 * 光点上浮那五颗：横着等分在 ±4.4 之间，彼此错 `FLASH_RISE_STAGGER` 比例的相位。
 * 时间写成**毫秒**并走自定义属性（`--fx-point-delay` / `--fx-point-duration`）：本地验证夹具注入的是
 * `*{animation:none!important}`，那是 shorthand，直接内联 `animation-delay` 会被它抹平（FB-120 那条实测）。
 */
export function flashRisePoints(power: EffectFlashPower): { x: number; delay: number; duration: number }[] {
  const total = flashDurationMs(power);
  const duration = Math.round(total * FLASH_RISE_PART_SHARE);
  const step = FLASH_RISE_COUNT > 1 ? FLASH_RISE_SPAN / (FLASH_RISE_COUNT - 1) : 0;
  return Array.from({ length: FLASH_RISE_COUNT }, (_, index) => ({
    x: round((index - (FLASH_RISE_COUNT - 1) / 2) * step),
    delay: Math.round(total * FLASH_RISE_STAGGER * index),
    duration,
  }));
}

/** 这档落点的一行字最多占多宽（挂在棋子／格子＝一格宽，画面中央＝整盘正中那一带）。 */
export const flashTextWidthLimit = (anchor: EffectFlashAnchor) => anchor === 'center' ? FLASH_TEXT_MAX_WIDTH_CENTER : FLASH_TEXT_MAX_WIDTH_TILE;

/**
 * DEV-152 四角星芒那条路径（星芒爆闪与落星雨共用）：外接半径 `size`、内凹半径取四成——
 * 八个顶点交替内外，第一个尖朝正上方（与 `flashRays` 同一口径，不会随档位歪掉）。
 * 写成 `M…Z` 的折线路径而不是 polygon points，是因为 Board 那边要给它挂 CSS 动画，路径与多边形在这里等价、少一个分支。
 */
export function flashStarPath(size: number): string {
  const inner = round(size * 0.4);
  const points: string[] = [];
  for (let index = 0; index < 8; index += 1) {
    const radius = index % 2 === 0 ? size : inner;
    const angle = (Math.PI * 2 * index) / 8 - Math.PI / 2;
    points.push(`${round(Math.cos(angle) * radius)} ${round(Math.sin(angle) * radius)}`);
  }
  return `M ${points.join(' L ')} Z`;
}

/**
 * DEV-152 落星雨那四颗：横着等分在 ±8 之间、彼此错相位（与光点上浮同一把尺、同一组自定义属性），
 * 差别只在方向——Board 那边给它们挂的是「从上往下落」的 keyframes，这里只出坐标与时间。
 */
export function flashRainPoints(power: EffectFlashPower): { x: number; delay: number; duration: number }[] {
  const total = flashDurationMs(power);
  const duration = Math.round(total * FLASH_RISE_PART_SHARE);
  const step = FLASH_RAIN_COUNT > 1 ? FLASH_RAIN_SPAN / (FLASH_RAIN_COUNT - 1) : 0;
  return Array.from({ length: FLASH_RAIN_COUNT }, (_, index) => ({
    x: round((index - (FLASH_RAIN_COUNT - 1) / 2) * step),
    delay: Math.round(total * FLASH_RISE_STAGGER * index),
    duration,
  }));
}

/**
 * DEV-152 漩涡那条阿基米德螺线：从圆心绕 `FLASH_VORTEX_TURNS` 圈爬到 `FLASH_VORTEX_RADIUS`，
 * 每 15° 采一个点连成折线（够密，肉眼读出来就是平滑的螺旋）。Board 只画，旋转与收拢交给 CSS。
 */
export function flashVortexPath(): string {
  const steps = FLASH_VORTEX_TURNS * 24;
  const points: string[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const progress = index / steps;
    const radius = round(FLASH_VORTEX_RADIUS * progress);
    const angle = Math.PI * 2 * FLASH_VORTEX_TURNS * progress - Math.PI / 2;
    points.push(`${round(Math.cos(angle) * radius)} ${round(Math.sin(angle) * radius)}`);
  }
  return `M ${points.join(' L ')}`;
}

/** DEV-152 光柱那条收腰柱体的路径（下宽上窄、底边在落点下方一点），坐标全在上面的常量里。 */
export function flashBeamPath(): string {
  return `M ${-FLASH_BEAM_HALF_BOTTOM} ${FLASH_BEAM_BOTTOM} L ${-FLASH_BEAM_HALF_TOP} ${FLASH_BEAM_TOP} L ${FLASH_BEAM_HALF_TOP} ${FLASH_BEAM_TOP} L ${FLASH_BEAM_HALF_BOTTOM} ${FLASH_BEAM_BOTTOM} Z`;
}

/**
 * DEV-153 全屏与镜头那十二件的量尺。全屏类画在**棋盘坐标**里（与棋盘同 viewBox 的特效层），
 * 所以几何全部以「覆盖矩形」为基准——矩形由 `Board.tsx` 现给（棋盘的**显示区域**：把 svg 视口
 * 量回用户坐标，真人 2026-12-05 16:1x 第二轮定下的口径；第一帧兜底才是棋盘矩形），
 * 这里只收纯数字，单测才钉得住。
 */
/** 覆盖矩形（用户坐标）：`x`／`y` 是左上角，`width`／`height` 是尺寸——调用方给的是棋盘的显示区域
 *  （Board 量 svg 视口），几何只认矩形、不认它是谁的。 */
export interface FlashBoardRect { x: number; y: number; width: number; height: number }
/** 整盘冲击波的基准半径（CSS 里 scale 到 `--fx-shock-scale`＝最远角距离÷这个数，正好罩住整块显示区域）。 */
export const FLASH_SHOCKWAVE_BASE = 24;
/** 全屏星雨：十四颗、每颗四角星芒外接半径 2.8；错相位比落星雨更密（十四颗才连得成一场雨），
 *  但「最后一颗在整组时长内落完」那条尺与光点上浮／落星雨同一把（`FLASH_RISE_PART_SHARE`）。 */
export const FLASH_STORM_COUNT = 14, FLASH_STORM_POINT = 2.8, FLASH_STORM_STAGGER = 0.022, FLASH_STORM_MARGIN = 24;
/** 斜向扫光：亮带占盘宽的一成八（下限 36 单位）、高是盘高的 1.6 倍（斜着扫才盖得住四角）、倾 18°。 */
export const FLASH_SWEEP_RATIO = 0.18, FLASH_SWEEP_HEIGHT_RATIO = 1.6, FLASH_SWEEP_ROTATE = 18;
/** 放射冲击线：十二条，自落点（画面中央）射向整盘边界（端点＝射线与盘边的交点）。 */
export const FLASH_IMPACT_COUNT = 12;
/** 暗角聚焦：径向渐变的半径＝半对角线再让一成六（让彩色边缘落在盘外一点点，四角才压得住）。 */
export const FLASH_VIGNETTE_SPILL = 1.06;
/** 大字横幅：字号上限 30 单位（棋盘文字档是 11）、下限 4；一行最多占盘宽的 82%。 */
export const FLASH_BANNER_FONT_MAX = 30, FLASH_BANNER_FONT_MIN = 4, FLASH_BANNER_WIDTH_RATIO = 0.82;

/** 整盘冲击波该 scale 到多大：落点到四角的最远距离÷基准半径（CSS 变量 `--fx-shock-scale` 的取值）。 */
export function flashShockwaveScale(origin: { x: number; y: number }, board: FlashBoardRect): number {
  const corners: [number, number][] = [[board.x, board.y], [board.x + board.width, board.y], [board.x, board.y + board.height], [board.x + board.width, board.y + board.height]];
  const farthest = Math.max(...corners.map(([x, y]) => Math.hypot(x - origin.x, y - origin.y)));
  return round(farthest / FLASH_SHOCKWAVE_BASE);
}

/**
 * 全屏星雨那十四颗：横向按黄金比错开铺满盘宽（确定性的——不用 Math.random，单测才钉得住），
 * 起跳点在盘顶上方 `FLASH_STORM_MARGIN`，落距＝盘高＋两倍边距（整场雨要落穿整盘）。
 * 时长与相位沿用光点上浮／落星雨那组自定义属性（`--fx-point-delay`／`--fx-point-duration`）。
 */
export function flashStormPoints(board: FlashBoardRect, power: EffectFlashPower): { x: number; y: number; delay: number; duration: number }[] {
  const total = flashDurationMs(power);
  const duration = Math.round(total * FLASH_RISE_PART_SHARE);
  const golden = 0.6180339887498949;
  return Array.from({ length: FLASH_STORM_COUNT }, (_, index) => ({
    x: round(board.x + ((index * golden) % 1) * board.width),
    y: round(board.y - FLASH_STORM_MARGIN),
    delay: Math.round(total * FLASH_STORM_STAGGER * index),
    duration,
  }));
}

/**
 * 斜向扫光的几何：亮带从盘左缘外一条带宽处、沿倾转后的横轴扫到盘右缘外——`travel` 写成
 * `--fx-sweep-travel`，旋转与带的尺寸是静态属性（transform 属性在内层 g 上，CSS 动画只平移内层矩形，
 * 一个元素上不许有两条 animation 那条口径与 FB-120 的载体×动作分层同理）。
 */
export function flashSweepGeometry(board: FlashBoardRect): { bandWidth: number; bandHeight: number; from: number; cx: number; cy: number; travel: number; rotate: number } {
  const bandWidth = round(Math.max(36, board.width * FLASH_SWEEP_RATIO));
  const bandHeight = round(board.height * FLASH_SWEEP_HEIGHT_RATIO);
  const cx = round(board.x + board.width / 2), cy = round(board.y + board.height / 2);
  const from = round(board.x - bandWidth);
  const travel = round(board.width + bandWidth * 2);
  return { bandWidth, bandHeight, from, cx, cy, travel, rotate: FLASH_SWEEP_ROTATE };
}

/** 放射冲击线那十二条：自落点射向整盘边界，端点取射线与盘边的交点（与 `flashRays` 同一把「第一颗朝正上方」）。 */
export function flashImpactLines(origin: { x: number; y: number }, board: FlashBoardRect, count = FLASH_IMPACT_COUNT): { x1: number; y1: number; x2: number; y2: number }[] {
  const left = board.x, right = board.x + board.width, top = board.y, bottom = board.y + board.height;
  return Array.from({ length: count }, (_, index) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const tx = cos === 0 ? Infinity : (cos > 0 ? (right - origin.x) / cos : (left - origin.x) / cos);
    const ty = sin === 0 ? Infinity : (sin > 0 ? (bottom - origin.y) / sin : (top - origin.y) / sin);
    const reach = Math.max(0, Math.min(tx, ty));
    return { x1: round(origin.x), y1: round(origin.y), x2: round(origin.x + cos * reach), y2: round(origin.y + sin * reach) };
  });
}

/** 暗角聚焦那张径向渐变的半径（半对角线×`FLASH_VIGNETTE_SPILL`；圆心＝盘心，渐变是 userSpaceOnUse）。 */
export function flashVignetteRadius(board: FlashBoardRect): number {
  return round(Math.hypot(board.width, board.height) / 2 * FLASH_VIGNETTE_SPILL);
}

/** 横幅字号：与文字飘升同一把尺（按码点估宽、缩字号不裁字），只是上限从 11 抬到 30、宽度上限改成盘宽的 82%。 */
export function flashBannerFontSize(board: FlashBoardRect, text: string): number {
  const units = displayCodePoints(text).reduce((total, ch) => total + (displayTextWidth(ch, 1) || 1), 0);
  if (!units) return FLASH_BANNER_FONT_MAX;
  return round(Math.max(FLASH_BANNER_FONT_MIN, Math.min(FLASH_BANNER_FONT_MAX, (board.width * FLASH_BANNER_WIDTH_RATIO) / units)));
}

/** 横幅横扫的起讫横坐标（相对字面 x=0、textAnchor=middle）：盘左缘外一条字宽起、盘右缘外止。 */
export function flashBannerTravel(board: FlashBoardRect, text: string, fontSize: number): { from: number; to: number } {
  const units = displayCodePoints(text).reduce((total, ch) => total + (displayTextWidth(ch, 1) || 1), 0);
  return { from: round(board.x - units * fontSize - 12), to: round(board.x + board.width + 12) };
}

/**
 * 文字档的字号：先按上限字号画，装不下就缩，缩到下限为止——**仍然全画、不裁字**（缩到底还装不下
 * 就让那行字往外长，与 FB-120 那颗徽标最后一条退让一模一样）。
 */
export function flashTextSize(text: string, anchor: EffectFlashAnchor): number {
  const units = displayCodePoints(text).reduce((total, ch) => total + (displayTextWidth(ch, 1) || 1), 0);
  if (!units) return FLASH_TEXT_FONT_MAX;
  return round(Math.max(FLASH_TEXT_FONT_MIN, Math.min(FLASH_TEXT_FONT_MAX, flashTextWidthLimit(anchor) / units)));
}

/** 去掉首尾空白并按码点截到 12 个字（emoji 是一对代理，`split('')` 会把它们劈成两半）。 */
export function clampFlashText(value: string): string {
  const points = displayCodePoints((value ?? '').trim());
  return points.length > FLASH_TEXT_MAX ? points.slice(0, FLASH_TEXT_MAX).join('') : points.join('');
}

/** 引擎喂给退让梯子的世界：触发者是谁、他是不是玩家、当前地图有哪些格子。 */
export interface FlashWorld {
  self?: string;
  selfPanel?: string;
  isPlayer(id: string): boolean;
  isPanel(id: string): boolean;
}

/**
 * ⑨ 那条退让梯子的唯一一份实现（引擎调它，界面不再重跑表达式）：
 *
 * - 挂在单位：`unit` 引用解析得到玩家就上那个人；解析不到（留空、野怪、已离场）→ 退到触发者；
 *   触发者也不是玩家 → 退到画面中央；
 * - 落在格子：`panel` 在当前地图上就上那格；否则退到触发者所在格；再读不到 → 画面中央；
 * - 画面中央：什么都不解析；
 * - 文字档留空 → 退成闪光爆芯（这一档没有「作品图」可退，节点本来就不读作品数据）；
 *   DEV-153 大字横幅留空同一把尺：退成全屏色闪；
 * - 落点钉死画面中央的种类（全屏八件＋震屏／拉远全图，DEV-153）连落点端口都不读，
 *   一律按「画面中央」走下面这条梯子（引擎与界面、属性页三处读的是 `flashAnchorForced` 同一份）；
 * - 四种代码写了不认识的取值（手改数据或旧包）→ 一律落默认档，**不抛错**。
 */
export function resolveFlash(input: {
  kind?: unknown; power?: unknown; tone?: unknown; anchor?: unknown;
  text?: string; unit?: string; panel?: string;
}, world: FlashWorld): EffectFlash {
  const actor = world.self && world.isPlayer(world.self) ? world.self : undefined;
  const tone = pick(input.tone, EFFECT_FLASH_TONES, 'seat');
  const power = pick(input.power, EFFECT_FLASH_POWERS, 'normal');
  const text = clampFlashText(input.text ?? '');
  const kind: EffectFlashKind = pick(input.kind, EFFECT_FLASH_KINDS, 'burst');
  // 文字档留空（留空、只填空格、或表达式现算出空串）→ 退成一件有东西可看的那颗，不画一颗空壳：
  // 棋盘的文字飘升退成闪光爆芯（DEV-141 ⑨），全屏的大字横幅退成全屏色闪（DEV-153 同一把尺）。
  const finalKind: EffectFlashKind = kind === 'text' && !text ? 'burst' : kind === 'banner' && !text ? 'screenFlash' : kind;
  // DEV-153：落点钉死画面中央的种类（全屏八件＋震屏／拉远全图）连落点端口都不读——
  // 属性页在那几档上根本不出现落点下拉，这里把它当「画面中央」走同一条退让梯子。
  const anchor: EffectFlashAnchor = flashAnchorForced(finalKind) ? 'center' : pick(input.anchor, EFFECT_FLASH_ANCHORS, 'unit');
  const unit = anchor === 'unit'
    ? (input.unit && world.isPlayer(input.unit) ? input.unit : actor)
    : undefined;
  const panel = anchor === 'panel'
    ? (input.panel && world.isPanel(input.panel) ? input.panel : (world.selfPanel && world.isPanel(world.selfPanel) ? world.selfPanel : undefined))
    : undefined;
  // 两条梯子都落空（野怪触发的「挂在单位」、或地图上没有触发者那一格）就退到画面中央。
  const finalAnchor: EffectFlashAnchor = anchor === 'center' ? 'center' : anchor === 'unit' ? (unit ? 'unit' : 'center') : (panel ? 'panel' : 'center');
  const resolved = anchor === 'center' || finalAnchor === 'center' ? {} : { ...(unit && { unit }), ...(panel && { panel }) };
  // 文字那两档（棋盘的文字飘升与 DEV-153 全屏的大字横幅）都把按码点截好的那行字带下去；
  // 其余种类一个字也不带（fx 上没有用不上的字段）。
  return { kind: finalKind, power, tone, anchor: finalAnchor, ...resolved, ...(actor && { actor }), ...(FLASH_TEXT_KINDS.includes(finalKind) && { text }) };
}
