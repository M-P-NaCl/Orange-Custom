/**
 * FB-046：可见文本词条化——取词接口（第 1 波）。
 *
 * 口径（详见反馈表 FB-046 的 confirm 全文）：
 * - 玩家 / 创作者在界面上读得到的一切文字都不许在逻辑里写死，一律从这里取词；纯数字不算文本。
 * - 这轮只做中文：只有一份中文字典，将来加语言只需再加一份字典 + 一个语言判定，取词处一行不改。
 * - key 一律 `<域>.<英文蛇形>`，例如 `engine.log.cpu_takeover`、`validate.deck_size`。
 * - 占位符统一写 `{name}`；缺 key、占位符没填满、多填了都当场抛错——开发期就暴露，
 *   比界面上显示「undefined」或留一个空的 `{name}` 好得多。
 * - 句子本身逐字保持词条化之前的写法：这一轮只改「文本从哪来」，不改任何措辞。
 */
import { texts } from './entries';

/** 全部词条 key 的联合类型：由字典推导，写了不存在的 key 编译期就红。 */
export type TextKey = keyof typeof texts;
/** 词条 value 的映射类型（各域文件用它约束自己那份字典）。 */
export type TextTable<K extends string = string> = Record<K, string>;

/** 占位符的填充值。数字与布尔按 String() 呈现；null / undefined 算没填（抛错而不是显示成 "undefined"）。 */
export type TextParam = string | number | boolean;
export type TextParams = Record<string, TextParam | null | undefined>;

const PLACEHOLDER = /\{([A-Za-z0-9_]+)\}/g;

/** 一条词条里出现的所有占位符名（按出现顺序去重）。自检脚本与管理工具都按这份口径核对。 */
export function textPlaceholders(value: string): string[] {
  const found: string[] = [];
  for (const match of value.matchAll(PLACEHOLDER)) if (!found.includes(match[1])) found.push(match[1]);
  return found;
}

/**
 * 取词并填占位符。
 * 例：`t('engine.log.cpu_takeover', { name: actor.name })` → 「张三 超过思考时间，本回合剩余操作由 CPU 接管」。
 * 没有占位符的词条直接 `t('common.ok')`。
 */
export function t(key: TextKey, params?: TextParams): string {
  const value = texts[key];
  if (typeof value !== 'string' || !value) throw new Error(`词条缺失或为空：${key}`);
  const wanted = textPlaceholders(value);
  if (!wanted.length) {
    if (params && Object.keys(params).length) throw new Error(`词条 ${key} 没有占位符，却传了参数：${Object.keys(params).join(', ')}`);
    return value;
  }
  const given = params ?? {};
  const missing = wanted.filter(name => given[name] === undefined || given[name] === null);
  if (missing.length) throw new Error(`词条 ${key} 缺少占位符参数：${missing.join(', ')}`);
  const extra = Object.keys(given).filter(name => !wanted.includes(name));
  if (extra.length) throw new Error(`词条 ${key} 多传了用不上的参数：${extra.join(', ')}`);
  return value.replace(PLACEHOLDER, (_, name: string) => String(given[name]));
}

/** 组件里 JSX 用得顺手一点的别名，语义与 t 完全一致。 */
export const tx = t;

/**
 * 把界面上的表达式转成词条参数——JSX 正文里夹表达式（`最近 {events.length} 条`）搬成
 * `t(key, { p0: tp(events.length) })` 时用。
 *
 * 为什么要有这一个而不是直接传：
 * - `t()` 对 `null` / `undefined` 是**当场抛错**（见上面的口径第 5 条），而 JSX 原本把这两种值渲染成空。
 *   可选字段直接贴在正文里（`{event.blockId}`、`{definition?.name}`）在界面上是「没有就不显示」，
 *   搬进词条后不兜这一下就会让整棵子树崩成空白页。
 * - 布尔值同理：React 渲染 `{true}` / `{false}` 是什么都不显示，`String(false)` 却会变成「false」。
 *   工具侧已经把顶层 `&&` / `||` 挡掉，这里再兜一层，双保险。
 * - 其余值（数字、字符串）按 `String()` 呈现，与 JSX 原来的渲染一致（`0` 仍显示成「0」）。
 */
export function tp(value: unknown): string {
  if (value === null || value === undefined || typeof value === 'boolean') return '';
  return String(value);
}

/**
 * 只取词条原文、不填占位符（key 不存在仍然抛错）。
 * 给「参数本身可能是可点段落」的地方用：src/shared/effectText.ts 的 se() 先拿原文，再把每个
 * {占位符} 换成文本段或作品链接对象——t() 只会把参数写成字符串，那样明细里的链接就点不动了。
 */
export function textRaw(key: TextKey): string {
  const value = texts[key];
  if (typeof value !== 'string' || !value) throw new Error(`词条缺失或为空：${key}`);
  return value;
}

/** 词条总数（自检脚本与管理工具用）。 */
export function textCount() { return Object.keys(texts).length; }
