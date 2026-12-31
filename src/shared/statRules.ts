// 常驻节点「常驻属性修正」的运算合并都在这里（真人 2026-12-09 提：给这颗节点像「伤害调整」一样
// 增加「运算」一项，运算类型与其一致，并严格按「加减-乘除-下限-上限」的顺序合并、与获得顺序无关，
// 在这之上最后再处理「能力固定」）。2026-12-31 真人改口径：取模（%）从乘除段挪到最后，
// 顺序变为「加减-乘除-下限-上限-取余」。判定与措辞集中一处，引擎（helpers.stat() 与 roll()）与界面
// （节点属性页、作品明细）都只调这几个函数——与 damageRules.ts / cardUseRules.ts / statFixes.ts
// 同一条做法，单测直接钉这一层。
//
// 口径（真人逐条拍的）：
// ① 每颗节点自带一种「运算」（+ − × ÷ % 下限 上限，与「伤害调整」同一套）与一个数值端口；
//    下限 / 上限的界限值也从端口取。旧作品没有这个字段，按缺省「＋」读（骰子倍率旧值按「×」读）。
// ② 优先级＝计算顺序，与获得顺序无关：先把所有加减累加（可为负、顺序不论），再逐颗乘除
//    （÷ 除数为 0 的那条跳过、非有限数值不参与），再下限（多条取最严＝最大）、再上限（多条取最严＝最小），
//    **最后逐颗取余**（% 除数为 0 的那条跳过、非有限数值不参与；% 不交换律，多条仍按常驻来源的
//    结算顺序逐颗来；排在上下限之后——可能把读数夹回下限以下，这是「取余最后」的固有结果）。
//    与「伤害调整」的差别只有两处：属性这边**没有**「最终为负按 0」（负值合法，由各属性既有上下限收口），
//    也**没有**旧作品的独立界限字段；「能力固定」（属性固定）排在这条链之上最后结算、整体替换读数。
// ③ 数值按作者写的原值参与、只在收集时限幅 ±100 万，中途不取整（与伤害调整／使用费用修正同一条）；
//    这里的 ÷ 是真除，要算法表里那个取整的 ÷，把它放进数值表达式里。
// ④ 骰子数量（diceCount）走同一条合并；掷骰那一步仍夹 1–12 枚并四舍五入（diceFaces 点数限定另有
//    「最后结算者为准」的口径，不进这条链）。
// ⑤ 储备层数只放大加减（amount × layers），乘除、界限与取余不按层缩放（与旧「骰子数量倍率」忽略层数一致）。

/** 数值端口的限幅，与「伤害调整」「使用费用修正」那几条同一档（±100 万）。 */
export const STAT_AMOUNT_LIMIT = 1_000_000;

/** 七种运算：五种算术＋下限＋上限；÷ 是真除，取整只在各属性自己的结算那一步；% 排在最后（上限之后）。 */
export const STAT_OPERATORS = ['+', '-', '*', '/', '%', 'min', 'max'] as const;
export type StatOperator = typeof STAT_OPERATORS[number];

/** 结算期收集到的一条属性修正：运算 + 数值 + 来源。 */
export interface StatAdjustment { operator: StatOperator; amount: number; sourceId: string; sourceName: string }

/**
 * 运算修正后的读数：先把所有加减累加（可为负、顺序不论），再按结算顺序逐颗乘除
 * （÷ 除数为 0 的那条跳过，非有限数值不参与），再下限（多条取最严）→ 上限（多条取最严），
 * **最后逐颗取余**（% 除数为 0 的那条跳过，非有限数值不参与；% 不交换律，顺序就是常驻来源的结算顺序；
 * 排在上下限之后，可能把读数夹回下限以下）。**没有**「负数按 0」——属性这边负值合法，
 * 由各属性既有上下限（攻防躲 −100 万..9、手牌上限与可用卡片次数至少 0、可用卡片次数最多 64、恢复至少 1）与
 * 掷骰的 1–12 夹取收口；中途也不取整。
 */
export function effectiveStat(base: number, adjustments: StatAdjustment[]): number {
  let total = base;
  for (const item of adjustments) {
    if (item.operator === '+' || item.operator === '-') total += item.operator === '+' ? item.amount : -item.amount;
  }
  for (const item of adjustments) {
    if (!Number.isFinite(item.amount) || !Number.isFinite(total)) continue;
    if (item.operator === '*') total *= item.amount;
    else if (item.operator === '/' && item.amount !== 0) total /= item.amount;
  }
  let lower = -Infinity, upper = Infinity;
  for (const item of adjustments) {
    if (item.operator === 'min') lower = Math.max(lower, item.amount);
    if (item.operator === 'max') upper = Math.min(upper, item.amount);
  }
  if (total < lower) total = lower;
  if (total > upper) total = upper;
  // 取余排在最后（2026-12-31 真人改口径，上限之后）：逐颗按结算顺序，除数为 0 跳过、非有限不参与。
  for (const item of adjustments) {
    if (item.operator === '%' && item.amount !== 0 && Number.isFinite(item.amount) && Number.isFinite(total)) total %= item.amount;
  }
  return total;
}

/** 旧作品（或手改 JSON）缺「运算」字段时的推断：骰子倍率旧值按乘算，其余按加算。 */
export function defaultStatOperator(stat: string): StatOperator {
  return stat === 'diceMultiply' ? '*' : '+';
}
