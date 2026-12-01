import type { EffectFlash, EffectFlashAnchor, EffectFlashKind, EffectFlashPower, EffectFlashTone } from './types';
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
 * ② **只走棋盘层**：这里没有任何与中央弹窗相关的东西——不进演出队列、不占那 7 项额度、不产生等待；
 * ③ **同屏 6 颗**：`FLASH_CONCURRENCY`，多出来的直接丢（不是排队，装饰不该积压）；
 * ④ **节奏「无」不播、切后台与重连不补播**：那是界面那侧的闸门（`components/useBoardEffects.ts`），
 *    这里只有「这一颗该多大、多久」，档位一旦定了就**不受节奏三档放大**——它是棋盘层，不是弹窗停留。
 */

/** 四种特效（书写顺序就是工坊那个下拉的顺序，与 `DISPLAY_STYLE_LABELS` 同一口径；`as const` 是为了给 zod 直接用，同 `statFixes.ts` 的 FIXABLE_STATS）。 */
export const EFFECT_FLASH_KINDS = ['burst', 'ring', 'rise', 'text'] as const;
export const EFFECT_FLASH_POWERS = ['small', 'normal', 'large'] as const;
export const EFFECT_FLASH_TONES = ['seat', 'gold', 'white'] as const;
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

/** 两个写死的色系（席位色不在这里——它按落点现取；这个灰是「连席位都读不到」的兜底）。 */
export const FLASH_TONE_COLORS = { gold: '#d9a13a', white: '#f4f6ef' } as const;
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
 * 这一颗画什么颜色：席位色走「挂在谁身上」那位（`seatColor` 由界面按 `unit` → `actor` 的顺序现取），
 * 读不到席位（画面中央、或触发者是野怪）就退中性灰——不猜色，也不因为读不到就不画。
 */
export function flashColor(tone: EffectFlashTone, seatColor?: string): string {
  if (tone === 'gold') return FLASH_TONE_COLORS.gold;
  if (tone === 'white') return FLASH_TONE_COLORS.white;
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
 * - 四种代码写了不认识的取值（手改数据或旧包）→ 一律落默认档，**不抛错**。
 */
export function resolveFlash(input: {
  kind?: unknown; power?: unknown; tone?: unknown; anchor?: unknown;
  text?: string; unit?: string; panel?: string;
}, world: FlashWorld): EffectFlash {
  const actor = world.self && world.isPlayer(world.self) ? world.self : undefined;
  const anchor = pick(input.anchor, EFFECT_FLASH_ANCHORS, 'unit');
  const tone = pick(input.tone, EFFECT_FLASH_TONES, 'seat');
  const power = pick(input.power, EFFECT_FLASH_POWERS, 'normal');
  const text = clampFlashText(input.text ?? '');
  const kind: EffectFlashKind = pick(input.kind, EFFECT_FLASH_KINDS, 'burst');
  // 文字档但那行字是空的（留空、只填空格、或表达式现算出空串）→ 退成闪光爆芯，不画一颗空壳。
  const finalKind: EffectFlashKind = kind === 'text' && !text ? 'burst' : kind;
  const unit = anchor === 'unit'
    ? (input.unit && world.isPlayer(input.unit) ? input.unit : actor)
    : undefined;
  const panel = anchor === 'panel'
    ? (input.panel && world.isPanel(input.panel) ? input.panel : (world.selfPanel && world.isPanel(world.selfPanel) ? world.selfPanel : undefined))
    : undefined;
  // 两条梯子都落空（野怪触发的「挂在单位」、或地图上没有触发者那一格）就退到画面中央。
  const finalAnchor: EffectFlashAnchor = anchor === 'center' ? 'center' : anchor === 'unit' ? (unit ? 'unit' : 'center') : (panel ? 'panel' : 'center');
  const resolved = anchor === 'center' || finalAnchor === 'center' ? {} : { ...(unit && { unit }), ...(panel && { panel }) };
  return { kind: finalKind, power, tone, anchor: finalAnchor, ...resolved, ...(actor && { actor }), ...(finalKind === 'text' && { text }) };
}
