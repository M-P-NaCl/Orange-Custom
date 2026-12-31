import type { FixableStat, Stat } from './types';
// FB-058：与「使用卡片限制 / 使用费用修正」（cardUseRules.ts）同一个思路——
// 「属性固定」这件常驻节点能固定哪些属性、固定值怎么夹，都集中在这一个文件里，
// 引擎结算（helpers.stat()）、节点属性页的下拉、zod 校验与作品明细的措辞共用同一份，不散成几处。
//
// 口径来自真人 2026-11-12 18:16 提的 FB-058（全文在反馈表 `cli.mjs show FB-058`）：
// ① 作用范围「和目前的属性修正节点能作用的范围一样」＝常驻属性修正在 stat() 里作用的那七项；
// ② 「在效果生效期间将指定的属性固定为对应的数量」＝常驻生效期间顶掉「角色基础 + 状态修正 + 常驻修正」的合计；
// ③ 「该效果的结算在属性修正之后（即不会再被属性修正改变）」＝先照常加完修正，再由 helpers.stat() 用固定值整体替换结果，不做四则；
// ④ 「同一个属性被复数个该效果影响时，以最晚的一个为准（同骰子点数固定）」＝按常驻来源遍历顺序后写覆盖前写。

/** 可被「属性固定」钉住的属性代码＝常驻属性修正实际作用到的那七项。 */
export const FIXABLE_STATS = ['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses'] as const;

/**
 * 骰子三项（diceCount / diceMultiply / diceFaces）不在候选里：它们不走属性读数，
 * 而且各有自己的合并口径（2026-12-09 起骰子数量与倍率合并成「骰子数量」，走「加减→乘除→下限→上限→
 * 取余」那条运算合并（2026-12-31 起取余排在上限之后），见 shared/statRules.ts；点数限定以最后结算者
 * 为准），再套一层「固定」会和那套打架。
 * 要限定骰子点数仍用「限制骰子点数」那颗节点。
 */
export function isFixableStat(stat: unknown): stat is FixableStat {
  return typeof stat === 'string' && (FIXABLE_STATS as readonly string[]).includes(stat);
}

/** 结算期收集到的一份固定表：同一个属性只留最后结算到的那个值（effects.ts 里后写覆盖前写）。 */
export type StatFixes = Partial<Record<FixableStat, number>>;

export function emptyStatFixes(): StatFixes { return {}; }

/**
 * 这条属性在本次结算里被钉成的数：没钉（或钉成了非有限值）时返回 undefined。
 * 用 undefined 而不是「交回合计」来表达「没有固定」——调用方必须区分这两件事，
 * 否则没挂固定的属性也会被当成钉住（拿合计去重算修正量）。
 * 上下限仍由结算侧 helpers.stat() 按各条既有规则夹：判定层不重复定一套界，免得两边口径漂开。
 */
export function pinnedStatValue(fixes: StatFixes, key: Stat): number | undefined {
  if (!isFixableStat(key)) return undefined;
  const fixed = fixes[key];
  return typeof fixed === 'number' && Number.isFinite(fixed) ? fixed : undefined;
}
