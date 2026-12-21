import { CUSTOM_EFFECT_LIMITS, CUSTOM_EFFECT_SCOPES, validateCustomScript } from './customEffectRuntime';
import { EFFECT_FLASH_ANCHORS, EFFECT_FLASH_TONES } from './effectFlashes';
import { FLASH_SCOPE_LABELS, FLASH_TONE_LABELS } from './labels';
import { z } from 'zod';
import type { EffectFlashAnchor, EffectFlashScope, EffectFlashTone } from './types';

/**
 * DEV-228（真人 2026-12-21「给该节点单独添加 AI 编写功能，只需要生成需求文档即可，
 * 结果直接作为代码/脚本复制粘贴」，同日晚追加改口径「改为让 AI 生成 json 文件直接填入所有对应
 * 项目」）：「自定义特效」节点那颗 **AI 编写** 的需求文档生成与回复解析。
 *
 * 与作品级「AI 编写效果」（`server/ai.ts` 的 manualDocument）同一条分工：**游戏端只生成文档**，
 * 对话与生成都在 AI 那一侧完成——差别是这颗节点的结果不是整件作品的「效果快照」，而是
 * **这颗节点自己的配置 JSON**：AI 回复一个 JSON 对象（scope／tone／anchor／css／markup／script
 * 七个字段全写全），创作者把它上传回来，`parseCustomEffectResponse` 校验后**直接填入节点的全部
 * 字段**（编译期照旧校验语法与长度）。所以文档里必须把契约讲全：
 * ctx 字段、helpers、返回形状、CSS 作用域规则、可用 CSS 变量、markup 白名单、
 * duration 与镜头指令的夹取、三条退让口径——AI 只拿这份文档就能写出能直接填的 JSON。
 *
 * 文档正文沿用 manualDocument 的写法（内嵌中文、不进词条字典）：它是给 AI 看的，
 * 不是界面文案；界面文案（按钮、标签、提示）才走词条。
 */
export interface CustomEffectAiInput {
  /** 创作者填的需求（想要什么样的特效）。 */
  requirement: string;
  /** 节点当前的范围（文档把它当基准告诉 AI）。 */
  scope: string;
  /** 节点当前的配色。 */
  tone: string;
  /** 节点当前的三段代码（有就原样带给 AI 当改造基准，没有就空着）。 */
  css?: string;
  markup?: string;
  script?: string;
}

const scopeLabel = (scope: string): string => (FLASH_SCOPE_LABELS as Record<string, string>)[scope] ?? scope;
const toneLabel = (tone: string): string => (FLASH_TONE_LABELS as Record<string, string>)[tone] ?? tone;

/** AI 回复 JSON 校验后的节点配置（七个字段全收、缺省落档）。 */
export interface CustomEffectAiConfig { scope: EffectFlashScope; tone: EffectFlashTone; anchor: EffectFlashAnchor; css: string; markup: string; script: string }

/** 回复 JSON 的取值闸门：与节点属性页那三颗下拉、customEffectRuntime 那份清单同源。 */
const responseSchema = z.object({
  scope: z.enum(CUSTOM_EFFECT_SCOPES).default('board'),
  tone: z.enum(EFFECT_FLASH_TONES).default('seat'),
  anchor: z.enum(EFFECT_FLASH_ANCHORS).default('unit'),
  css: z.string().max(CUSTOM_EFFECT_LIMITS.cssMax).default(''),
  markup: z.string().max(CUSTOM_EFFECT_LIMITS.markupMax).default(''),
  script: z.string().max(CUSTOM_EFFECT_LIMITS.scriptMax).default(''),
});

/**
 * 解析 AI 回复的 JSON：代码围栏包着也收；七个字段缺省落档；取值、长度与脚本语法都当场点名。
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
  const scope = CUSTOM_EFFECT_SCOPES.includes(input.scope as never) ? input.scope : 'board';
  const tone = EFFECT_FLASH_TONES.includes(input.tone as never) ? input.tone : 'seat';
  const section = (title: string, body: string) => `\n## ${title}\n\n${body}\n`;
  const code = (label: string, value?: string) => `### ${label}\n\n\`\`\`\n${(value ?? '').trim() || '（空）'}\n\`\`\``;
  return `# 自定义特效 · AI 编写文档

节点：自定义特效（action:customEffect）· 范围：${scopeLabel(scope)} · 配色：${toneLabel(tone)}

## 任务说明

按下面的「代码契约」与「需求」生成这颗节点要用的配置，**只返回一个 JSON 对象**（可以包在代码围栏里），
七个字段都写全、用不到的代码给空字符串：

- \`scope\`：\`"board"\` | \`"fullscreen"\` | \`"camera"\`（特效范围，缺省 \`"board"\`）；
- \`tone\`：\`"seat"\` | \`"gold"\` | \`"white"\` | \`"red"\` | \`"blue"\` | \`"green"\` | \`"purple"\`（配色，缺省 \`"seat"\`）；
- \`anchor\`：\`"unit"\` | \`"panel"\` | \`"center"\`（落点，缺省 \`"unit"\`；\`scope\` 为 \`"fullscreen"\` 时不起作用）；
- \`css\`：CSS 代码（字符串）；
- \`markup\`：SVG 标记（字符串）；
- \`script\`：JS 脚本函数体（字符串，最后 \`return\` 一个对象；没有脚本需求给空字符串）。

创作者会把这份 JSON 上传回游戏，**直接填入节点的全部字段**——不要输出 JSON 之外的说明文字
（设计理由写在 CSS 注释里）。

## 代码契约

### 通用

- 这颗节点只往外发布、不碰结算：不改数值、不改流程；执行到它时播**一次**特效并停 \`durationMs\` 毫秒（进演出队列，会短暂压住待选择）。
- 三段代码的关系：节点上的 CSS 与 SVG 标记是**静态基准**；JS 脚本执行后返回的 \`markup\` / \`css\` 会**覆盖**那两段静态代码。可以只用其中一段，也可以三段都用（JS 只返回 \`durationMs\` 或 \`camera\` 时静态两段照画）。
- 脚本抛错或返回非法不会打断效果：引擎退让成「空画面＋默认时长」，所以宁可让脚本保守。

### 节点端口（JS 的 ctx 从它们来）

- 「目标单位」端口（可选）→ 特效挂在谁身上；「格子」端口（可选）→ 落在哪一格；「文本」端口（可选）→ 一行短文本（最多 12 字）。范围是「镜头」时没有文本端口，范围是「全屏」时落点钉死画面中央。
- 解析不到时退让（单位→效果拥有者→画面中央；格子→效果拥有者所在格→画面中央），JS 拿到的永远是退让后的最终值。

### JS 脚本（函数体）

函数体拿两个形参 \`ctx\` 与 \`helpers\`，最后 \`return\` 一个对象：

\`\`\`js
return {
  markup: '<g class="spark">…</g>',   // 可选：覆盖静态 SVG 标记
  css: '.spark { animation: … }',    // 可选：覆盖静态 CSS
  camera: { shake: { amplitude: 8, cycles: 4 } }, // 可选：镜头指令（见下）
  durationMs: 900,                    // 可选：夹 [${CUSTOM_EFFECT_LIMITS.durationMin}, ${CUSTOM_EFFECT_LIMITS.durationMax}]，缺省 ${CUSTOM_EFFECT_LIMITS.durationDefault}
};
\`\`\`

- \`ctx\` 字段：\`seq\`（事件序号，可做确定性种子）、\`self\`（触发者席位）、\`unit\` / \`panel\`（退让后的落点，可能为空）、\`text\`（文本端口的值，空串＝没接）、\`color\`（这颗特效的最终颜色）、\`scope\`（board / fullscreen / camera）、\`x\` / \`y\`（落点棋盘坐标，可能为空）。
- \`helpers\`：\`clamp(v, min, max)\`、\`round(v, digits?)\`、\`lerp(a, b, t)\`、\`rand()\`（[0,1) 确定性随机）、\`pick(items)\`、\`color(tone)\`（七档配色查表）。
- **沙箱**：函数体里拿不到 \`window\` / \`document\` / \`globalThis\` / \`self\` / \`fetch\` / \`setTimeout\` / \`setInterval\` / \`requestAnimationFrame\` / \`eval\` / \`Function\`（全部遮蔽成 undefined）——不要写计时器与 DOM，动画交给 CSS。
- **镜头指令**（范围＝镜头时唯一有效的返回）：\`camera.shake\`＝\`{ amplitude, cycles }\`（振幅夹 [${CUSTOM_EFFECT_LIMITS.shakeMin}, ${CUSTOM_EFFECT_LIMITS.shakeMax}] 棋盘用户单位、次数夹 1–${CUSTOM_EFFECT_LIMITS.cyclesMax}，整盘抖动按次数线性衰减）；\`camera.glide\`＝\`{ x?, y?, zoom?, holdShare }\`（镜头滑向给定坐标／缩放乘数（夹 [${CUSTOM_EFFECT_LIMITS.zoomMin}, ${CUSTOM_EFFECT_LIMITS.zoomMax}]）／停留占比（夹 [0, ${CUSTOM_EFFECT_LIMITS.holdMax}]），缺省滑向落点、缩放不变、停一半）。镜头范围 CSS/SVG 一律不画。

### CSS

- 选择器自动收进根类作用域（\`.fx-custom-*\`）：写 \`.spark { … }\` 或 \`.fx-custom .spark { … }\` 都行，不会漏到游戏界面；\`@keyframes\` 名自动加前缀，跨作品不撞名。
- 可用 CSS 变量（画布按这颗特效现挂）：\`--fx-color\`（最终颜色）、\`--fx-duration\`（本次时长）、\`--fx-view-x\` / \`--fx-view-y\` / \`--fx-view-w\` / \`--fx-view-h\`（棋盘**显示区域**矩形的左上角与宽高）、\`--fx-view-cx\` / \`--fx-view-cy\`（显示区域中心）——全屏特效罩的就是这块矩形。
- 动画写在 CSS 里（脚本管不了帧）；一颗特效的动画只跑 \`--fx-duration\` 一轮（\`animation-fill-mode: both\` 由画布那层给）。

### SVG 标记

- 只画形状：白名单清洗会剔掉 \`<script>\` / \`<style>\` / \`<foreignObject>\`、全部 \`on*\` 事件属性与 \`href\` 非 \`data:\`／\`#\` 的外链。
- 画布坐标：根组已按落点平移到 (x, y)（范围＝棋盘时），形状以 (0,0) 为落点中心画；范围＝全屏时根组不平移，用 \`--fx-view-*\` 变量与百分比铺满。
- 颜色统一读 \`var(--fx-color)\`（fill / stroke 都可以），不要写死色值——配色是节点上的下拉。

## 当前节点配置（改造基准）

- 范围：${scope}（${scopeLabel(scope)}）· 配色：${tone}（${toneLabel(tone)}）——范围／配色／落点也在 JSON 里给（AI 按需求选档即可），下面三段代码是节点现状、可当改造基准。
${code('CSS 代码框现状', input.css)}
${code('SVG 标记代码框现状', input.markup)}
${code('JS 脚本代码框现状', input.script)}

## 需求

${input.requirement.trim() || '（创作者还没填需求——按当前配置给一版完整可用的配置 JSON。）'}
`;
}
