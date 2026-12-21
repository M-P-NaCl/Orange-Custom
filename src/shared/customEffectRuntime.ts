import type { CustomCamera, CustomEffectScope, EffectFlashTone } from './types';
import { EFFECT_FLASH_TONES, FLASH_TONE_COLORS, flashColor } from './effectFlashes';

/**
 * DEV-228（真人 2026-12-21「能够使用脚本或代码（例如说 css）进行精细设计的特效用节点」）：
 * 「自定义特效」节点（`action:customEffect`）的受限运行时——这一份是**唯一口径来源**：
 * 引擎执行 JS（`runCustomScript`）、编译器校验（`validateCustomScript`）、界面实时预览
 * 与画布渲染（`scopeCss`／`sanitizeSvgMarkup`）读的都是这里，不另摆第二套。
 *
 * 四条拍板口径（真人一轮 ask_user_question 定死）：
 * ① **代码三段**：`css`（样式与动画）＋`markup`（SVG 标记）＋`script`（受限 JS 函数体）。
 *    JS 是**函数体**：拿 `ctx` 与 `helpers` 两个形参，最后 `return` 一个对象
 *    `{ markup?, css?, camera?, durationMs? }`——返回的 markup / css 覆盖节点上那两段静态代码，
 *    `durationMs` 决定这条演出 cue 停多久（夹 [200, 5000]，缺省 1200）。
 * ② **受限沙箱**：函数体里 `window`／`document`／`globalThis`／`self`／`fetch`／
 *    `setTimeout`／`setInterval`／`requestAnimationFrame`／`eval`／`Function` 十个名字
 *    全部以形参遮蔽成 `undefined`——拿不到 DOM、拿不到计时器、拿不到全局；
 *    只有 `ctx` 与 `helpers` 两个形参是真的。这是「能力收敛」不是安全边界（原型链仍可逃逸），
 *    但作者写错（比如用了 `setTimeout`）会得到 ReferenceError，走引擎那条退让梯子。
 * ③ **CSS 作用域**：作者 CSS 逐选择器加根类前缀（`scopeCss`），`@keyframes` 名同步改名
 *    （连 `animation` / `animation-name` 里的引用一起改），`@media` 等 at-rule 递归进去——
 *    一颗特效的样式与关键帧不会漏到游戏界面、也不会撞别的作品。
 * ④ **markup 白名单清洗**：`sanitizeSvgMarkup` 剔掉 `<script>`／`<style>`／`<foreignObject>`、
 *    全部 `on*` 事件属性与 `href` 非 `data:`／`#` 的外链——只留能画出来的 SVG 形状。
 *
 * 服务器（引擎）与浏览器（预览）两边共用这一份：JS 用 `new Function` 跑（两边都有），
 * 清洗与改名是纯字符串函数（Node 里也能单测），不用 DOM。
 */

/** 三档范围（与「展示特效」同一组；范围由节点 config 存，不像那边由种类派生）。 */
export const CUSTOM_EFFECT_SCOPES = ['board', 'fullscreen', 'camera'] as const;

/** 三段代码与运行时数值的夹取口径（全部写在这一处，zod、编译器与引擎读同一份）。 */
export const CUSTOM_EFFECT_LIMITS = {
  /** css 那段的字符上限。 */
  cssMax: 8_000,
  /** markup 那段的字符上限（SVG 标记比 CSS 长一档）。 */
  markupMax: 16_000,
  /** script 函数体的字符上限。 */
  scriptMax: 8_000,
  /** 演出停留（毫秒）的上下限与缺省——真人拍板「duration 由代码返回」，缺省才落这里。 */
  durationMin: 200, durationMax: 5_000, durationDefault: 1_200,
  /** 镜头指令的夹取：震屏振幅（棋盘用户单位，整盘约 1000×560）与摆动次数。 */
  shakeMax: 40, shakeMin: 0.5, cyclesMax: 8,
  /** glide 的缩放乘数与停留占比。 */
  zoomMin: 0.5, zoomMax: 4, holdMin: 0, holdMax: 0.6,
} as const;

/** JS 函数体里被遮蔽成 undefined 的十个名字（见上面口径②）。 */
const SHADOWED_IDENTS = ['window', 'document', 'globalThis', 'self', 'fetch', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'eval', 'Function'] as const;

/** 引擎喂给 JS 的运行时上下文（引擎解析好后下发，客户端不重跑）。 */
export interface CustomScriptContext {
  /** 这条特效在事件流里的 seq（可用来做确定性的随机种子）。 */
  seq: number;
  /** 触发者（效果拥有者）的席位 ID。 */
  self?: string;
  /** 退让梯子落定的落点（挂在谁／哪一格；两者都空＝画面中央）。 */
  unit?: string;
  panel?: string;
  /** 节点「文本」端口那行字（已按码点截到 12 字）。 */
  text: string;
  /** 这颗特效的最终颜色（席位色已按落点现取）。 */
  color: string;
  /** 节点 config 的范围（board / fullscreen / camera）。 */
  scope: CustomEffectScope;
  /** 落点坐标（棋盘用户单位；只有 panel 落点与 unit 落点读得到时才给）。 */
  x?: number;
  y?: number;
}

/** JS 函数体里可用的助手（纯计算，无副作用；rand 走种子流）。 */
export interface CustomScriptHelpers {
  clamp(value: number, min: number, max: number): number;
  round(value: number, digits?: number): number;
  lerp(from: number, to: number, t: number): number;
  /** [0,1) 的确定性随机（种子＝引擎给的那一个，同一颗特效每次执行结果相同）。 */
  rand(): number;
  pick<T>(items: readonly T[]): T;
  /** 按配色代码取色（席位色那一档退中性灰——JS 里拿不到落点席位色）。 */
  color(tone: EffectFlashTone): string;
}

/** JS 函数体的返回形状（缺省字段落节点静态代码与 1200ms）。 */
export interface CustomScriptResult {
  markup?: string;
  css?: string;
  camera?: CustomCamera;
  durationMs: number;
  /** 脚本抛错／返回非法时的消息（引擎据此退让：空画面＋一条隐藏日志）。 */
  error?: string;
}

const round = (value: number) => Number(value.toFixed(2)) || 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** mulberry32：与 `shared/fieldFx.ts` 同一种子流写法（确定性，单测钉得住）。 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 校验脚本函数体能不能编译（空脚本＝没有脚本，合法）。返回错误消息，合法返回 undefined。 */
export function validateCustomScript(script: string): string | undefined {
  if (!script.trim()) return undefined;
  try {
    new Function('ctx', 'helpers', ...SHADOWED_IDENTS, script);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

function clampCamera(value: unknown): CustomCamera | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const source = value as Record<string, unknown>;
  const camera: CustomCamera = {};
  const shake = source.shake;
  if (shake && typeof shake === 'object') {
    const item = shake as Record<string, unknown>;
    if (finite(item.amplitude) || finite(item.cycles)) {
      camera.shake = {
        amplitude: Math.min(CUSTOM_EFFECT_LIMITS.shakeMax, Math.max(CUSTOM_EFFECT_LIMITS.shakeMin, finite(item.amplitude) ? item.amplitude : CUSTOM_EFFECT_LIMITS.shakeMin)),
        cycles: Math.min(CUSTOM_EFFECT_LIMITS.cyclesMax, Math.max(1, Math.round(finite(item.cycles) ? item.cycles : 4))),
      };
    }
  }
  const glide = source.glide;
  if (glide && typeof glide === 'object') {
    const item = glide as Record<string, unknown>;
    camera.glide = {
      ...(finite(item.x) ? { x: round(item.x) } : {}),
      ...(finite(item.y) ? { y: round(item.y) } : {}),
      ...(finite(item.zoom) ? { zoom: Math.min(CUSTOM_EFFECT_LIMITS.zoomMax, Math.max(CUSTOM_EFFECT_LIMITS.zoomMin, item.zoom)) } : {}),
      holdShare: Math.min(CUSTOM_EFFECT_LIMITS.holdMax, Math.max(CUSTOM_EFFECT_LIMITS.holdMin, finite(item.holdShare) ? item.holdShare : CUSTOM_EFFECT_LIMITS.holdMax * 0.5)),
    };
  }
  return camera.shake || camera.glide ? camera : undefined;
}

/**
 * 执行一颗自定义特效的脚本函数体：返回 `{markup?, css?, camera?, durationMs}`（全部夹好）。
 * 抛错／返回非对象／字段非法 → `{ durationMs: 缺省, error }`——引擎据此退让（空画面＋隐藏日志），
 * 一颗装饰不该打断作者这条效果（与 `resolveFlash`「不抛错」同一条精神）。
 */
export function runCustomScript(script: string, ctx: CustomScriptContext, seed: number): CustomScriptResult {
  if (!script.trim()) return { durationMs: CUSTOM_EFFECT_LIMITS.durationDefault };
  const rand = mulberry32(seed);
  const helpers: CustomScriptHelpers = {
    clamp: (value, min, max) => Math.min(max, Math.max(min, finite(value) ? value : min)),
    round: (value, digits = 2) => Number((finite(value) ? value : 0).toFixed(Math.max(0, Math.min(6, digits)))) || 0,
    lerp: (from, to, t) => from + (to - from) * (finite(t) ? Math.max(0, Math.min(1, t)) : 0),
    rand,
    pick: <T,>(items: readonly T[]): T => items[Math.min(items.length - 1, Math.max(0, Math.floor(rand() * items.length)))],
    color: tone => flashColor(tone),
  };
  try {
    // 形参顺序：ctx／helpers 是真参数，十个遮蔽名一律收 undefined（口径②）。
    const run = new Function('ctx', 'helpers', ...SHADOWED_IDENTS, script);
    const output = run(ctx, helpers, ...SHADOWED_IDENTS.map(() => undefined));
    if (!output || typeof output !== 'object') return { durationMs: CUSTOM_EFFECT_LIMITS.durationDefault, error: '脚本没有返回对象' };
    const result = output as Record<string, unknown>;
    const duration = finite(result.durationMs)
      ? Math.min(CUSTOM_EFFECT_LIMITS.durationMax, Math.max(CUSTOM_EFFECT_LIMITS.durationMin, result.durationMs))
      : CUSTOM_EFFECT_LIMITS.durationDefault;
    const camera = clampCamera(result.camera);
    return {
      ...(typeof result.markup === 'string' ? { markup: result.markup.slice(0, CUSTOM_EFFECT_LIMITS.markupMax) } : {}),
      ...(typeof result.css === 'string' ? { css: result.css.slice(0, CUSTOM_EFFECT_LIMITS.cssMax) } : {}),
      ...(camera ? { camera } : {}),
      durationMs: duration,
    };
  } catch (error) {
    return { durationMs: CUSTOM_EFFECT_LIMITS.durationDefault, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 把作者 CSS 收进根类作用域（口径③）：
 * - 每条选择器加 `rootClass ` 前缀（逗号列表逐项加；`from`／`to`／百分比关键帧选择器不动——
 *   它们只出现在 @keyframes 里，那一层整体跳过）；
 * - `@keyframes 名字` 改成 `rootClass-名字`，并把 `animation` / `animation-name` 声明里
 *   引用到的旧名字一并改掉（跨作品不撞名）；
 * - `@media`／`@supports` 等 at-rule 保留壳、内部递归（里面的选择器照加前缀）。
 * 纯字符串函数：Node 里也能单测（界面与单测读同一份）。
 */
export function scopeCss(css: string, rootClass: string): string {
  if (!css.trim()) return '';
  // 第一遍：收集 @keyframes 名并改名（声明处先改，第二遍按新名字替换引用）。
  const names = new Map<string, string>();
  const renamed = css.replace(/@keyframes\s+([\w-]+)/g, (_match, name: string) => {
    const fresh = `${rootClass}-${name}`;
    names.set(name, fresh);
    return `@keyframes ${fresh}`;
  });
  // 第二遍：animation / animation-name 声明里的旧名字换成新名字（整词替换）。
  const withAnimation = renamed.replace(/((?:animation|animation-name)\s*:\s*)([^;}]+)/gi, (_match, head: string, body: string) => {
    let value = body;
    for (const [old, fresh] of names) value = value.replace(new RegExp(`\\b${old}\\b`, 'g'), fresh);
    return `${head}${value}`;
  });
  return scopeBlock(withAnimation, rootClass, false);
}

/** scopeCss 的递归块扫描：见上面口径③。 */
function scopeBlock(css: string, rootClass: string, inKeyframes: boolean): string {
  let output = '';
  let index = 0;
  while (index < css.length) {
    const brace = css.indexOf('{', index);
    if (brace < 0) { output += css.slice(index); break; }
    const prelude = css.slice(index, brace).trim();
    let depth = 1, cursor = brace + 1;
    while (cursor < css.length && depth > 0) { if (css[cursor] === '{') depth++; else if (css[cursor] === '}') depth--; cursor++; }
    const body = css.slice(brace + 1, cursor - 1);
    if (!inKeyframes && prelude.startsWith('@keyframes')) output += `${prelude}{${body}}`;
    else if (!inKeyframes && prelude.startsWith('@')) output += `${prelude}{${scopeBlock(body, rootClass, false)}}`;
    else if (inKeyframes) output += `${prelude}{${body}}`;
    else {
      const selectors = prelude.split(',').map(item => item.trim()).filter(Boolean).map(item => `${rootClass} ${item}`);
      output += selectors.length ? `${selectors.join(',\n')} {${body}}` : `{${body}}`;
    }
    index = cursor;
  }
  return output;
}

/**
 * markup 白名单清洗（口径④）：剔 `<script>`／`<style>`／`<foreignObject>`、全部 `on*`
 * 事件属性、`href` 非 `data:`／`#` 的外链。纯字符串函数，Node 里也能单测。
 */
export function sanitizeSvgMarkup(markup: string): string {
  return markup
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<foreignObject[\s\S]*?(?:\/>|>[\s\S]*?<\/foreignObject>)/gi, '')
    .replace(/\son[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>\"\\/]+)/gi, '')
    .replace(/\shref\s*=\s*("[^"]*"|'[^']*'|[^\s>\/]+)/gi, (match, value: string) => {
      const text = String(value).replace(/^["']|["']$/g, '');
      return /^(data:|#)/.test(text) ? match : '';
    });
}

/** 配色代码的候选（AI 文档与编译器校验共用；与「展示特效」同一张七档表）。 */
export { EFFECT_FLASH_TONES, FLASH_TONE_COLORS };