import type { CustomCamera, CustomEffectStep, EffectFlashTone, Value } from './types';
import { EFFECT_FLASH_TONES, FLASH_TONE_COLORS, flashColor } from './effectFlashes';

/**
 * DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法、
 * 一条特效含数个段按偏移排先后」）：「自定义特效」节点（`action:customEffect`）的受限运行时——
 * 这一份是**唯一口径来源**：引擎执行 JS（`runCustomScript`）、编译器校验（`validateCustomScript`）
 * 与画布渲染（`scopeCss`／`sanitizeSvgMarkup`）读的都是这里，不另摆第二套。
 *
 * 五条拍板口径：
 * ① **一条特效＝一条时间线**：`script` 是受限 JS 函数体，拿 `ctx` 与 `helpers` 两个形参，最后
 *    `return { durationMs, steps? }`。`steps` 是**复数段**——每段＝一个子特效（棋盘／全屏绘制段，
 *    或带 `camera` 的镜头段）；`delayMs`＝相对特效起点的开始偏移（排先后），段窗口重叠即组合。
 *    `durationMs` 决定整条停多久（夹 [200, 5000]，缺省 1200）。一段都没给时引擎兜底铺一层棋盘段
 *    （节点上那两段静态代码照画），所以「只返回 durationMs」仍像从前那样出画面。
 * ② **参数化**：节点属性里填一个「参数数量」（0–8），每颗参数＝一颗任意值输入端口；引擎把解析好的
 *    值整成位置数组喂 `ctx.params`。落点／颜色不再走节点档位——全在每段的 `at`／`color` 上、由代码给。
 * ③ **受限沙箱**：函数体里 `window`／`document`／`globalThis`／`self`／`fetch`／`setTimeout`／
 *    `setInterval`／`requestAnimationFrame`／`eval`／`Function` 十个名字全部以形参遮蔽成 `undefined`。
 *    这是「能力收敛」不是安全边界（原型链仍可逃逸），但作者写错会得到 ReferenceError，走引擎退让梯子。
 * ④ **席位色与对局进上下文**：席位色靠给予的参数决定——`helpers.seatColor(value)`（单位／玩家引用或
 *    id→席位色；特效也可以完全不涉及）；对局总在 `ctx.game`（轮次／当前玩家／各席位的精简快照）。
 * ⑤ **CSS 作用域＋markup 白名单**：`scopeCss` 逐选择器加根类前缀、`@keyframes` 同步改名；
 *    `sanitizeSvgMarkup` 剔 `<script>`／`<style>`／`<foreignObject>`、`on*` 事件属性与外链 `href`。
 *
 * 服务器（引擎）与浏览器（画布）两边共用这一份：JS 用 `new Function` 跑（两边都有），
 * 清洗与改名是纯字符串函数（Node 里也能单测），不用 DOM。
 */

/** 绘制段的两档范围（棋盘锚在落点／全屏罩住显示区域）。镜头段走 `camera` 字段、不是绘制段。 */
export const CUSTOM_EFFECT_STEP_SCOPES = ['board', 'fullscreen'] as const;

/**
 * 全屏段的**固定参考系**边长（DEV-235）：全屏段内容罩在 `viewBox="0 0 1000 1000"`
 * `preserveAspectRatio="xMidYMid meet"` 的嵌套 svg 里——设计空间**高恒 1000**、宽＝1000×（显示区域
 * 宽／高），viewBox 精确填满视口、两轴同一缩放（＝显示区域高／1000），圆恒是圆、字号与线宽
 * 恒等比，**绝不随显示区域比例拉伸**；`100%` 仍按视口填满。
 * 作者自带内嵌 `<svg preserveAspectRatio="none">` 时清洗自动改成 `xMidYMid slice`（罩满、不拉伸）。
 */
export const CUSTOM_EFFECT_FULLSCREEN_DESIGN = 1000;

/** 参数数量、段数与运行时数值的夹取口径（全部写在这一处，zod、编译器与引擎读同一份）。 */
export const CUSTOM_EFFECT_LIMITS = {
  /** 一颗节点最多几颗自由参数。 */
  paramMax: 8,
  /** 一条时间线最多几段。 */
  stepMax: 16,
  /**
   * css 那段的字符上限。**安全阀、不是创作约束**——真人 2026-12-22「需要大幅度提升限制量，仅用于回避超极端状况，
   * 不能限制特效本身发挥」。400000 ≈ 950 个逐形状动画（420 字符／条规则）；最密的 AI 段才 76 个形状／3.2 万字符——
   * 任何正经特效都碰不到它，只有失控循环（几千个形状）才会被拦。上限不能无限大：最坏整条 cue＝stepMax 16 段 ×
   * （cssMax＋markupMax）≈9.6MB，要留在 WebSocket maxPayload 16MB 之内——线宽（而非上限）才是真正的天花板。
   */
  cssMax: 400_000,
  /** markup 那段的字符上限。同理安全阀：200000 ≈ 1600 个紧凑形状（120 字符／个），远超最密实测（76 形状／9181 字符）。 */
  markupMax: 200_000,
  /** script 函数体的字符上限。安全阀：40000 ≈ 12× 最密实测 AI 脚本（3200），手写更短。 */
  scriptMax: 40_000,
  /** 整条演出停留（毫秒）的上下限与缺省——真人拍板「duration 由代码返回」，缺省才落这里。 */
  durationMin: 200, durationMax: 5_000, durationDefault: 1_200,
  /** 段起点偏移的上限（＝整条时长上限；段不会排到整条之外）。 */
  delayMax: 5_000,
  /** 镜头指令的夹取：震屏振幅（棋盘用户单位，整盘约 1000×560）与摆动次数。 */
  shakeMax: 40, shakeMin: 0.5, cyclesMax: 8,
  /** glide 的缩放乘数与停留占比。 */
  zoomMin: 0.5, zoomMax: 4, holdMin: 0, holdMax: 0.6,
} as const;

/** JS 函数体里被遮蔽成 undefined 的十个名字（见上面口径③）。 */
const SHADOWED_IDENTS = ['window', 'document', 'globalThis', 'self', 'fetch', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'eval', 'Function'] as const;

/** 引擎喂给 JS 的对局快照（口径④）：轮次／当前玩家／各席位的精简信息——脚本要用直接读 `ctx.game`。 */
export interface CustomGameSnapshot {
  chapter: number;
  turn: number;
  currentPlayer?: string;
  players: { id: string; seat: number; position?: string; hp: number; maxHp: number; ko: boolean; name: string }[];
}

/** 引擎喂给 JS 的运行时上下文（引擎解析好后下发，客户端不重跑）。 */
export interface CustomScriptContext {
  /** 这条特效在事件流里的 seq（可用来做确定性的随机种子）。 */
  seq: number;
  /** 触发者（效果拥有者）的席位 ID。 */
  self?: string;
  /** 这颗节点那几颗自由参数的值（位置数组，与 `param0`… 一一对应；接出来的可为 null）。 */
  params: Value[];
  /** 对局快照（口径④）：轮次／当前玩家／各席位。 */
  game: CustomGameSnapshot;
  /** 触发者棋盘坐标（棋盘用户单位；读得到才给——脚本拿它当默认落点用）。 */
  x?: number;
  y?: number;
}

/** 引擎注入的解析器（席位色／落点／名字读状态）；预览没有世界时这三个 helper 落空值。 */
export interface CustomScriptWorld {
  /** 单位／玩家引用或 id→那位玩家的席位色；读不到给 undefined。 */
  seatColor(value: Value): string | undefined;
  /** 单位／玩家／格子引用或 id→棋盘坐标；读不到给 null。 */
  point(value: Value): { x: number; y: number } | null;
  /** 单位／玩家／格子引用或 id→显示名；读不到给 undefined。 */
  name(value: Value): string | undefined;
}

/** JS 函数体里可用的助手（纯计算，无副作用；rand 走种子流；seatColor／point／name 走注入的世界）。 */
export interface CustomScriptHelpers {
  clamp(value: number, min: number, max: number): number;
  round(value: number, digits?: number): number;
  lerp(from: number, to: number, t: number): number;
  /** [0,1) 的确定性随机（种子＝引擎给的那一个，同一颗特效每次执行结果相同）。 */
  rand(): number;
  pick<T>(items: readonly T[]): T;
  /** 七档调色板查表（席位色那一档没有落点席位时退中性灰——要落点席位色走 `seatColor`）。 */
  color(tone: EffectFlashTone): string;
  /** 口径④：把单位／玩家（常是某颗参数）交给它取席位色；特效也可以完全不涉及。 */
  seatColor(value: Value): string | undefined;
  /** 把单位／玩家／格子（常是某颗参数）解析成棋盘坐标。 */
  point(value: Value): { x: number; y: number } | null;
  /** 把单位／玩家／格子（常是某颗参数）解析成显示名。 */
  name(value: Value): string | undefined;
}

/** JS 函数体的返回形状（缺省字段落节点静态代码与 1200ms；一段都没给时引擎兜底铺一层棋盘段）。 */
export interface CustomScriptResult {
  durationMs: number;
  /** 时间线的复数段（已夹好）；脚本没给＝undefined，引擎据此兜底。 */
  steps?: CustomEffectStep[];
  /** 脚本抛错／返回非法时的消息（引擎据此退让：兜底段＋一条隐藏日志）。 */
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
 * 把脚本返回的段数组夹好（口径①）：逐段夹 `delayMs`∈[0, delayMax]、段时长∈[durationMin, durationMax]
 * 且不超过整条（缺省＝到整条结束）、`scope` 落 board／fullscreen、markup／css 超上限按边界截断
 * （css 切在最后一个完整规则、markup 切在最后一个完整标签，见 `cutAtRuleBoundary`／`cutAtTagBoundary`）、`color` 收字符串、
 * `at` 收有限数值与字符串、`camera` 照 `clampCamera`、`exitOverview` 收布尔。段数超过 `stepMax` 截断；
 * 一段都不合法＝undefined。
 */
function clampSteps(value: unknown, totalMs: number): CustomEffectStep[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const steps: CustomEffectStep[] = [];
  for (const item of value.slice(0, CUSTOM_EFFECT_LIMITS.stepMax)) {
    if (!item || typeof item !== 'object') continue;
    const source = item as Record<string, unknown>;
    const delay = finite(source.delayMs) ? Math.min(CUSTOM_EFFECT_LIMITS.delayMax, Math.max(0, source.delayMs)) : 0;
    const ceiling = Math.max(CUSTOM_EFFECT_LIMITS.durationMin, totalMs - delay);
    const duration = Math.min(ceiling, Math.max(CUSTOM_EFFECT_LIMITS.durationMin, finite(source.durationMs) ? source.durationMs : ceiling));
    const scope = CUSTOM_EFFECT_STEP_SCOPES.includes(String(source.scope) as typeof CUSTOM_EFFECT_STEP_SCOPES[number]) ? source.scope as CustomEffectStep['scope'] : 'board';
    const step: CustomEffectStep = { delayMs: delay, durationMs: duration, scope };
    if (typeof source.markup === 'string') step.markup = cutAtTagBoundary(source.markup, CUSTOM_EFFECT_LIMITS.markupMax);
    if (typeof source.css === 'string') step.css = cutAtRuleBoundary(source.css, CUSTOM_EFFECT_LIMITS.cssMax);
    if (typeof source.color === 'string' && source.color.trim()) step.color = source.color.trim().slice(0, 64);
    const at = source.at;
    if (at && typeof at === 'object') {
      const item = at as Record<string, unknown>;
      const resolved: NonNullable<CustomEffectStep['at']> = {};
      if (typeof item.unit === 'string' && item.unit) resolved.unit = item.unit;
      if (typeof item.panel === 'string' && item.panel) resolved.panel = item.panel;
      if (finite(item.x)) resolved.x = round(item.x);
      if (finite(item.y)) resolved.y = round(item.y);
      if (resolved.unit || resolved.panel || resolved.x !== undefined || resolved.y !== undefined) step.at = resolved;
    }
    const camera = clampCamera(source.camera);
    if (camera) step.camera = camera;
    if (source.exitOverview === true) step.exitOverview = true;
    steps.push(step);
  }
  return steps.length ? steps : undefined;
}

/**
 * DEV-228（真人 2026-12-22「AI 生成特效时经常会出现动效缺失」）：**按规则边界截断**——css 超过上限时
 * 切在最后一个花括号深度归零的位置（字符串与注释里的花括号不算），绝不留一条悬空的半条规则。
 * 为什么：Board 画每段时把段级兜底（reveal／段内 `animation-delay`／`transform-box`／`fill` 那几条）
 * **接在作者 css 后面**同进一个 `<style>`；半条规则会把紧跟其后的兜底整个吞掉（实测：AI 生成的密集段
 * 在 `@keyframes` 中间被拦腰截断后，兜底全被吞——整段丢了排期与颜色，10 颗烟花一起显形、动画早于段窗口跑完）。
 * 一条完整规则都放不下时返回空串（这段只剩 markup 与兜底颜色）。
 */
export function cutAtRuleBoundary(value: string, max: number): string {
  if (value.length <= max) return value;
  const head = value.slice(0, max);
  let depth = 0, quote = '', cut = -1;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '/' && head[i + 1] === '*') { const end = head.indexOf('*/', i + 2); i = end < 0 ? head.length : end + 1; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth = Math.max(0, depth - 1); if (depth === 0) cut = i + 1; }
  }
  return cut > 0 ? head.slice(0, cut) : '';
}

/**
 * markup 同理**按标签边界截断**：超上限时切在最后一个 `>`（完整标签都留得住；没闭合的外层组由浏览器
 * SVG 解析自动闭合，截断点之前的形状照常画出来）。一个 `>` 都没有时返回空串。
 */
export function cutAtTagBoundary(value: string, max: number): string {
  if (value.length <= max) return value;
  const head = value.slice(0, max);
  const last = head.lastIndexOf('>');
  return last >= 0 ? head.slice(0, last + 1) : '';
}

/**
 * 执行一颗自定义特效的脚本函数体：返回 `{durationMs, steps?}`（全部夹好）。
 * 抛错／返回非对象／字段非法 → `{ durationMs: 缺省, error }`——引擎据此退让（兜底棋盘段＋隐藏日志），
 * 一颗装饰不该打断作者这条效果。`world` 给 seatColor／point／name 三个解析器（预览没有世界时落空值）。
 */
export function runCustomScript(script: string, ctx: CustomScriptContext, seed: number, world?: CustomScriptWorld): CustomScriptResult {
  if (!script.trim()) return { durationMs: CUSTOM_EFFECT_LIMITS.durationDefault };
  const rand = mulberry32(seed);
  const helpers: CustomScriptHelpers = {
    clamp: (value, min, max) => Math.min(max, Math.max(min, finite(value) ? value : min)),
    round: (value, digits = 2) => Number((finite(value) ? value : 0).toFixed(Math.max(0, Math.min(6, digits)))) || 0,
    lerp: (from, to, t) => from + (to - from) * (finite(t) ? Math.max(0, Math.min(1, t)) : 0),
    rand,
    pick: <T,>(items: readonly T[]): T => items[Math.min(items.length - 1, Math.max(0, Math.floor(rand() * items.length)))],
    color: tone => flashColor(tone),
    seatColor: value => world?.seatColor(value),
    point: value => world?.point(value) ?? null,
    name: value => world?.name(value),
  };
  try {
    // 形参顺序：ctx／helpers 是真参数，十个遮蔽名一律收 undefined（口径③）。
    const run = new Function('ctx', 'helpers', ...SHADOWED_IDENTS, script);
    const output = run(ctx, helpers, ...SHADOWED_IDENTS.map(() => undefined));
    if (!output || typeof output !== 'object') return { durationMs: CUSTOM_EFFECT_LIMITS.durationDefault, error: '脚本没有返回对象' };
    const result = output as Record<string, unknown>;
    const duration = finite(result.durationMs)
      ? Math.min(CUSTOM_EFFECT_LIMITS.durationMax, Math.max(CUSTOM_EFFECT_LIMITS.durationMin, result.durationMs))
      : CUSTOM_EFFECT_LIMITS.durationDefault;
    const steps = clampSteps(result.steps, duration);
    return { ...(steps ? { steps } : {}), durationMs: duration };
  } catch (error) {
    return { durationMs: CUSTOM_EFFECT_LIMITS.durationDefault, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 把作者 CSS 收进根类作用域（口径⑤）：
 * - 每条选择器加 `.rootClass ` 类前缀（根元素挂的是类、选择器必须带点才点名得到；逗号列表逐项加；`from`／`to`／百分比关键帧选择器不动——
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
  // 一条合并正则一次建好——旧写法对**每条声明**都遍历**全部** keyframes 名、逐名 new RegExp，
  // 是 O(keyframes × 声明数) 的平方：cssMax 提到 400000 后一段几千条 keyframes，光改名就要几十秒
  // （e2e 实测超时）。合并后整遍 O(声明数 × 声明值长)，几千条 keyframes 也是毫秒级。
  const namePattern = names.size ? new RegExp(`\\b(${[...names.keys()].join('|')})\\b`, 'g') : undefined;
  const withAnimation = namePattern
    ? renamed.replace(/((?:animation|animation-name)\s*:\s*)([^;}]+)/gi, (_match, head: string, body: string) => `${head}${body.replace(namePattern, old => names.get(old) ?? old)}`)
    : renamed;
  return scopeBlock(withAnimation, rootClass, false);
}

/** scopeCss 的递归块扫描：见上面口径⑤。 */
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
      const selectors = prelude.split(',').map(item => item.trim()).filter(Boolean).map(item => `.${rootClass} ${item}`);
      output += selectors.length ? `${selectors.join(',\n')} {${body}}` : `{${body}}`;
    }
    index = cursor;
  }
  return output;
}

/**
 * markup 白名单清洗（口径⑤）：剔 `<script>`／`<style>`／`<foreignObject>`、全部 `on*`
 * 事件属性、`href` 非 `data:`／`#` 的外链。纯字符串函数，Node 里也能单测。
 */
export function sanitizeSvgMarkup(markup: string): string {
  return markup
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<foreignObject[\s\S]*?(?:\/>|>[\s\S]*?<\/foreignObject>)/gi, '')
    // DEV-235：作者内嵌 `<svg preserveAspectRatio="none">` 是全屏拉伸的头号来源——`none` 把设计空间
    // 按两轴各自拉到视口，圆变椭圆、字变宽。清洗自动改成 `xMidYMid slice`：罩满视口、两轴等比、
    // 多余部分裁掉，形状永不拉伸（作者要「装下不裁」自己写 `meet`）。
    .replace(/\spreserveAspectRatio\s*=\s*(?:"none"|'none')/gi, ' preserveAspectRatio="xMidYMid slice"')
    .replace(/\son[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>\"\\/]+)/gi, '')
    .replace(/\shref\s*=\s*("[^"]*"|'[^']*'|[^\s>\/]+)/gi, (match, value: string) => {
      const text = String(value).replace(/^["']|["']$/g, '');
      return /^(data:|#)/.test(text) ? match : '';
    });
}

/** 配色代码的候选（AI 文档与编译器校验共用；与「展示特效」同一张七档表）。 */
export { EFFECT_FLASH_TONES, FLASH_TONE_COLORS };
