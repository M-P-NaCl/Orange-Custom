import { CUSTOM_EFFECT_LIMITS, validateCustomScript } from './customEffectRuntime';
import { z } from 'zod';

/**
 * DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法、
 * 一条特效含数个段按偏移排先后」＋「AI 文档中提供席位色信息、备好对局输入」）：「自定义特效」节点
 * 那颗 **AI 编写** 的需求文档生成与回复解析。
 *
 * 与作品级「AI 编写效果」（`server/ai.ts` 的 manualDocument）同一条分工：**游戏端只生成文档**，
 * 对话与生成都在 AI 那一侧完成——差别是这颗节点的结果不是整件作品的「效果快照」，而是
 * **这颗节点自己的配置 JSON**：AI 回复一个 JSON 对象（paramCount／css／markup／script 四个字段
 * 全写全），创作者把它上传回来，`parseCustomEffectResponse` 校验后**直接填入节点的全部字段**
 * （编译期照旧校验语法与长度）。所以文档里必须把契约讲全：自由参数（ctx.params）、对局快照
 * （ctx.game）、席位色（helpers.seatColor）、steps 时间线、CSS 变量与段排期、markup 白名单、
 * duration 与镜头指令的夹取——AI 只拿这份文档就能写出能直接填的 JSON。
 *
 * 文档正文沿用 manualDocument 的写法（内嵌中文、不进词条字典）：它是给 AI 看的，
 * 不是界面文案；界面文案（按钮、标签、提示）才走词条。
 */
export interface CustomEffectAiInput {
  /** 创作者填的需求（想要什么样的特效）。 */
  requirement: string;
  /** 节点当前的参数数量（文档把它当基准告诉 AI；需求要用几颗输入就填几颗）。 */
  paramCount: number;
  /** 节点当前的三段代码（有就原样带给 AI 当改造基准，没有就空着）。 */
  css?: string;
  markup?: string;
  script?: string;
}

/** AI 回复 JSON 校验后的节点配置（四个字段全收、缺省落档）。 */
export interface CustomEffectAiConfig { paramCount: number; css: string; markup: string; script: string }

/** 回复 JSON 的取值闸门：与节点属性页那颗「参数数量」数字框、customEffectRuntime 那份清单同源。 */
const responseSchema = z.object({
  paramCount: z.number().int().min(0).max(CUSTOM_EFFECT_LIMITS.paramMax).default(0),
  css: z.string().max(CUSTOM_EFFECT_LIMITS.cssMax).default(''),
  markup: z.string().max(CUSTOM_EFFECT_LIMITS.markupMax).default(''),
  script: z.string().max(CUSTOM_EFFECT_LIMITS.scriptMax).default(''),
});

/**
 * 解析 AI 回复的 JSON：代码围栏包着也收；四个字段缺省落档；取值、长度与脚本语法都当场点名。
 * 返回 `{ config }` 或 `{ error }`——面板据此填入节点或把错误亮给创作者。
 */
export function parseCustomEffectResponse(response: string): { config?: CustomEffectAiConfig; error?: string } {
  const text = response.trim().replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '').trim();
  let value: unknown;
  try { value = JSON.parse(text); } catch (error) { return { error: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}` }; }
  const parsed = responseSchema.safeParse(value);
  if (!parsed.success) return { error: parsed.error.issues.slice(0, 3).map(issue => `${issue.path.join('.') || '字段'}：${issue.message}`).join('；') };
  const scriptIssue = validateCustomScript(parsed.data.script);
  if (scriptIssue) return { error: `JS 脚本无效：${scriptIssue}` };
  return { config: parsed.data };
}

/** 生成这颗节点的需求文档（同步、纯字符串——服务器路由与单测都调它）。 */
export function buildCustomEffectAiDocument(input: CustomEffectAiInput): string {
  const paramCount = Number.isInteger(input.paramCount) && input.paramCount >= 0 && input.paramCount <= CUSTOM_EFFECT_LIMITS.paramMax ? input.paramCount : 0;
  const section = (title: string, body: string) => `\n## ${title}\n\n${body}\n`;
  const code = (label: string, value?: string) => `### ${label}\n\n\`\`\`\n${(value ?? '').trim() || '（空）'}\n\`\`\``;
  return `# 自定义特效 · AI 编写文档

节点：自定义特效（action:customEffect）· 参数数量：${paramCount}

## 任务说明

按下面的「代码契约」与「需求」生成这颗节点要用的配置，**只返回一个 JSON 对象**（可以包在代码围栏里），
四个字段都写全、用不到的代码给空字符串：

- \`paramCount\`：这颗节点的自由参数数量（0–${CUSTOM_EFFECT_LIMITS.paramMax} 的整数，缺省 0）——需求里要用到几颗输入就填几颗；
- \`css\`：CSS 代码（字符串）；
- \`markup\`：SVG 标记（字符串）；
- \`script\`：JS 脚本函数体（字符串，最后 \`return\` 一个对象；没有脚本需求给空字符串）。

创作者会把这份 JSON 上传回游戏，**直接填入节点的全部字段**——不要输出 JSON 之外的说明文字
（设计理由写在 CSS 注释里）。
${section('代码契约', [
  '### 通用',
  '',
  '- 这颗节点只往外发布、不碰结算：不改数值、不改流程；执行到它时播**一次**特效并停 `durationMs` 毫秒（进演出队列，会短暂压住待选择）。',
  '- **一条特效＝一条时间线**：JS 脚本返回 `{ durationMs, steps? }`。`steps` 是**复数段**——每段＝一个子特效',
  '  （棋盘／全屏绘制段，或带 `camera` 的镜头段）；`delayMs`＝相对特效起点的开始偏移（排先后），段窗口重叠即组合。',
  `  \`durationMs\` 决定整条停多久（夹 [${CUSTOM_EFFECT_LIMITS.durationMin}, ${CUSTOM_EFFECT_LIMITS.durationMax}]，缺省 ${CUSTOM_EFFECT_LIMITS.durationDefault}）。`,
  '  一段都没给时引擎兜底把节点上那两段静态代码（CSS／SVG 标记）铺成一层棋盘段——所以「只返回 durationMs」也能出画面。',
  '',
  '### 自由参数（ctx.params）',
  '',
  `- 这颗节点有 \`paramCount\` 颗自由参数（任意值类型、必需接线）：引擎把解析好的值整成**位置数组**喂`,
  '  `ctx.params`——`ctx.params[0]`…`ctx.params[paramCount-1]`，与节点上 `param0`… 端口一一对应；',
  '  接出来的值可为 null（脚本自行兜底）。每颗的用途由需求决定、脚本自己决定怎么用。',
  '- 需求里没提到参数时 `paramCount` 填 0（`ctx.params` 是空数组）。',
  '',
  '### 对局与席位色',
  '',
  '- **对局**：`ctx.game` 总是一份对局快照——`{ chapter, turn, currentPlayer?, players: [{ id, seat, position?, hp, maxHp, ko, name }] }`，要用直接读。',
  '- **席位色**：把单位／玩家（常是某颗参数）交给 `helpers.seatColor(value)` 取它的席位色（读不到给 undefined）；',
  '  七档固定色仍可 `helpers.color(tone)`（seat／gold／white／red／blue／green／purple）。**特效也可以完全不涉及席位色**（固定色全屏色闪之类）。',
  '',
  '### JS 脚本（函数体）',
  '',
  '函数体拿两个形参 `ctx` 与 `helpers`，最后 `return` 一个对象：',
  '',
  '```js',
  'return {',
  '  durationMs: 1400,                   // 整条停多久（夹 [200, 5000]，缺省 1200）',
  '  steps: [                            // 复数段＝组合＋先后；每段自带 markup／css，先后由 Board 按 delayMs 排好、到点才显形',
  `    { delayMs: 0, durationMs: 500, scope: 'board', color: '#d9a13a', at: { unit: 'u0' }, markup: '<g class="ring"><circle r="6"/></g>', css: '.ring { fill: none; stroke: var(--fx-color); stroke-width: 2; animation: ring-fade 0.5s ease-out both; } @keyframes ring-fade { from { opacity: 0; } 60% { opacity: 1; } to { opacity: 0; } }' },`,
  `    { delayMs: 500, durationMs: 500, scope: 'board', color: '#5aa7d9', at: { unit: 'u1' }, markup: '<g class="spark"><circle r="3"/></g>', css: '.spark { fill: var(--fx-color); animation: spark-fade 0.5s ease-in both; } @keyframes spark-fade { from { opacity: 1; } to { opacity: 0; } }' },`,
  '    { delayMs: 1000, camera: { shake: { amplitude: 8, cycles: 4 } } },   // 镜头段不画形状，只动镜头',
  '  ],',
  '};',
  '```',
  '',
  '- `ctx` 字段：`seq`（事件序号，可做确定性种子）、`self`（触发者席位）、`params`（自由参数位置数组）、`game`（对局快照）、`x` / `y`（触发者棋盘坐标，可能为空）。',
  '- `helpers`：`clamp(v, min, max)`、`round(v, digits?)`、`lerp(a, b, t)`、`rand()`（[0,1) 确定性随机）、`pick(items)`、`color(tone)`（七档调色板）、`seatColor(value)`（席位色）、`point(value)`（棋盘坐标）、`name(value)`（显示名）。',
  '- **沙箱**：函数体里拿不到 `window` / `document` / `globalThis` / `self` / `fetch` / `setTimeout` / `setInterval` / `requestAnimationFrame` / `eval` / `Function`（全部遮蔽成 undefined）——不要写计时器与 DOM，动画交给 CSS。',
  '- **段（steps）**：每段 `{ delayMs, durationMs?, scope?, markup?, css?, color?, at?, camera?, exitOverview? }`——',
  `  \`delayMs\` 排先后（夹 [0, ${CUSTOM_EFFECT_LIMITS.delayMax}]）、一条最多 ${CUSTOM_EFFECT_LIMITS.stepMax} 段（多了截断）。\`durationMs\` 缺省＝到整条结束、且不超过整条剩余——它是这段动画的时长（\`--fx-step-duration\`）、**不是单独的消失时刻**：段的可见窗口跟整条走（delayMs 之前整段藏着、整条退场才消失）、\`scope\` 取 \`"board"\`（锚在落点）｜\`"fullscreen"\`（罩住显示区域）、`,
  '  `color` 是任意 CSS 颜色字符串（缺省落触发者席位色→中性灰）、`at` 取 `{ unit?, panel?, x?, y? }` 定落点——解析优先级 `panel`（那格）＞`unit`（那位单位／玩家／随从所在格）＞`x`／`y`（直给坐标），引用解析不到或都没给才退 `x`／`y`、全缺＝画面中央、',
  `  \`camera\` 给镜头段 \`{ shake: { amplitude, cycles }, glide: { x?, y?, zoom?, holdShare } }\`（振幅夹 [${CUSTOM_EFFECT_LIMITS.shakeMin}, ${CUSTOM_EFFECT_LIMITS.shakeMax}]、次数 1–${CUSTOM_EFFECT_LIMITS.cyclesMax}、缩放夹 [${CUSTOM_EFFECT_LIMITS.zoomMin}, ${CUSTOM_EFFECT_LIMITS.zoomMax}]、停留占比 ≤ ${CUSTOM_EFFECT_LIMITS.holdMax}；镜头段 CSS／SVG 不画）。`,
  '  `exitOverview` ＝ true 时这一段要求镜头**永久退出「全图」模式**（解锁回玩家镜头、之后不再钉回整盘）——默认的镜头段在全图期间也播、播完自动归位全图；标了 exitOverview 就是要把全图退掉不回来，不需要动全图就不写。',
  '',
  '### CSS',
  '',
  '- 选择器自动收进根类作用域（`.fx-custom-*`）：写 `.spark { … }` 或 `.fx-custom .spark { … }` 都行，不会漏到游戏界面；`@keyframes` 名自动加前缀，跨作品不撞名。',
  '- **每个特效体都能控动画**：`.fx-custom` 里每个形状（`<g>`／`<circle>`／`<rect>`…）用 `@keyframes`＋`animation` 控**颜色**（`fill`／`stroke`）、**透明度**（`opacity`）、**位置**（`transform: translate`）、**大小**（`transform: scale`）、**角度**（`transform: rotate`）；Board 已给形状钉 `transform-box: fill-box`＋`transform-origin: center`——缩放、旋转、位移都绕**形状自己的中心**走、不会绕整盘转。',
  `- **长度上限（安全阀，不是创作约束）**：每段 \`css\` 上限 ${CUSTOM_EFFECT_LIMITS.cssMax} 字符、\`markup\` 上限 ${CUSTOM_EFFECT_LIMITS.markupMax} 字符（节点上那三段代码同档：css ${CUSTOM_EFFECT_LIMITS.cssMax}／markup ${CUSTOM_EFFECT_LIMITS.markupMax}／script ${CUSTOM_EFFECT_LIMITS.scriptMax}）——这个上限很宽（css 约够 950 个逐形状动画），拦的是失控循环、不是正常创作，放心按需要写；真超了会在最后一个完整规则处截掉，**截断点之后的形状拿不到任何样式**：没动画、整段静置在落点。`,
  '- **形状极多时的省字符写法**：几百上千个形状逐个写 `@keyframes` 会很大、cue 也更重——改用**一条共享的 `@keyframes` 读形状自带的 CSS 变量**：markup 里每个形状挂 `style="--fx-dx:30px;--fx-dy:-20px;--fx-delay:120ms"`，css 只写一条 `.fx-custom .fly { animation: fx-fly 0.9s ease-out both; animation-delay: calc(var(--fx-step-delay) + var(--fx-delay, 0ms)); }` 加一个 `@keyframes fx-fly { 0% { transform: translate(0,0) scale(0.3); opacity: 0; } 100% { transform: translate(var(--fx-dx), var(--fx-dy)) scale(1); opacity: 0; } }`——cue 更小、渲染更快；选择器带 `.fx-custom` 比段排期兜底更具体，它自己的 `animation-delay` 才不会被盖过。',
  '- **形状的默认静置态＝落点（生成点）**：形状就画在落点、没有动画搬它便整段停在落点——只动 `opacity`／`fill` 的动画**不会**让形状移动。要让动画结束后形状**停在末态**（飞走／淡出后不弹回来），写 `animation-fill-mode: forwards`（或 `both`）；不写则动画一结束形状就**弹回基础状态＝落点＋默认透明度**、一直挂到整条退场——「生成点残留一份特效体」就是这么来的。位移／淡出型动画务必带 `forwards`／`both`。',
  '- **非简单直线（曲线位移）**：位置别只用一段 `translate` 拉成直线——给形状写 `offset-path: path("M 0 0 Q 40 -40 80 0")`＋`@keyframes` 里把 `offset-distance` 从 `0%` 推到 `100%`，它就沿一条弯路径走；退而求其次在 `@keyframes` 里写多个百分比的 `transform: translate` 折线近似。',
  '- **段排期**：先后由 Board 替你排好——每段在它的 `--fx-step-delay` 之前整段藏着、到点才显形，段内动画也从那一刻起跑，**不用你自己写 `animation-delay`**（段级排期兜底挂在 `.fx-custom *` 那一档；选择器更具体——带类型名如 `.spark circle`——会盖过它，连 `animation` 简写里缺省的 `animation-delay: 0` 一起、动画就提前到特效起点起跑；要从段起点起跑就让选择器停在 `.fx-custom` 这一档，或自己写 `animation-delay: var(--fx-step-delay)`）。',
  '  根节点上仍挂着 `--fx-step-delay`（这段几毫秒后开始）与 `--fx-step-duration`（这段跑多久）供细调：某段更长／更短就用 `animation-duration: var(--fx-step-duration)` 把动画时长对齐这段——动画比这段短又没写 `animation-fill-mode`，一结束形状就弹回落点。',
  '  另可用 `--fx-color`（这段最终颜色）、`--fx-duration`（整条时长）、',
  '  `--fx-view-x` / `--fx-view-y` / `--fx-view-w` / `--fx-view-h`（棋盘**显示区域**矩形，按**本段局部坐标**给——全屏段的局部坐标是设计空间（高恒 1000、宽＝1000×显示区域比例）、所以 x／y 是 0、h 是 1000、w 随比例变；棋盘段的局部原点是落点）与 `--fx-view-cx` / `--fx-view-cy`（显示区域中心，同一把局部坐标：全屏段 cy 是 500、cx 是 w／2）。',
  '',
  '### SVG 标记',
  '',
  '- 只画形状：白名单清洗会剔掉 `<script>` / `<style>` / `<foreignObject>`、全部 `on*` 事件属性与 `href` 非 `data:`／`#` 的外链。',
  '- 画布坐标：棋盘段的根组已按落点平移到 (x, y)，形状以 (0,0) 为落点中心画；**全屏段的内容罩在一层「视口＝显示区域、设计空间高恒 1000、宽＝1000×显示区域比例、`preserveAspectRatio="xMidYMid meet"`」的嵌套 svg 里**——viewBox 精确填满视口、两轴同一缩放（＝显示区域高／1000），**圆恒是圆、字号与线宽恒等比，绝不随显示区域比例拉伸**；(0,0) 是设计空间左上、中心是 (`--fx-view-w`／2, 500)，背景用 `width`／`height` 写 `100%` 的形状铺满（百分比按这层视口解析、不是按整张棋盘的 viewBox），出界内容裁在显示区域的实际边界上；形状自带内嵌 `<svg viewBox="0 0 …">` 时用 `preserveAspectRatio="xMidYMid slice"`（罩满、不拉伸）或 `meet`（装下、不裁），**别写 `none`**——清洗会自动把 `none` 改成 `slice`。',
  '- **颜色**：Board 已把没上色的形状兜底成这段的颜色（`.fx-custom` 容器默认 `fill: var(--fx-color)`、靠继承）——不写 `fill` 也不是黑的。要描边就 `stroke: var(--fx-color)`、只描边不填充就 `fill: none`、要某个形状特定色就自己写 `fill`／`stroke`（这些都盖过兜底）；别写死色值——颜色是每段 `color` 给的（缺省落触发者席位色→中性灰）。',
].join('\n'))}
${section('当前节点配置（改造基准）', [
  `- 参数数量：${paramCount}——也在 JSON 里给（AI 按需求选颗数即可），下面三段代码是节点现状、可当改造基准。`,
  code('CSS 代码框现状', input.css),
  code('SVG 标记代码框现状', input.markup),
  code('JS 脚本代码框现状', input.script),
].join('\n'))}
${section('需求', input.requirement.trim() || '（创作者还没填需求——按当前配置给一版完整可用的配置 JSON。）')}
`;
}
