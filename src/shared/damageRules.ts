// FB-131（真人 2026-12-05 提，三轮确认，全文在反馈表 `cli.mjs show FB-131` 与 docs/DEVELOPMENT.md DEV-160）：
// 常驻节点「伤害调整」的判定与措辞都在这里。引擎（damageHp 结算前那趟收集）与界面（节点属性页、
// 作品明细、节点生成文本）都只调这几个函数，规则不散进 helpers.ts / effectText.ts，单测直接钉这一层
// （与 cardUseRules.ts 同一条做法）。
//
// 口径（真人逐条拍的）：
// ① 与攻击 / 防御那七项属性独立——它调的是「伤害」本身：这个单位**造成的**伤害或这个单位**受到的**
//    伤害，二选一（节点上的「调整方向」下拉，一颗节点只调一个方向；收件人口径与现成常驻节点一致，
//    默认只影响拥有者自己，「对象」端口可以改压谁）。
// ② 每颗节点自带一种「运算」（+ − × ÷ % 下限 上限）与一个数值端口，界限也从端口取值。
//    旧作品把上下限另存在 min / max 属性里，继续按原规则读取。
// ③ 优先级＝计算顺序，与获得顺序无关：先把所有加减累加（可为负、顺序不论），再逐颗乘除
//    （÷ 除数为 0 的那条跳过、非有限数值不参与），再下限、再上限；**最后逐颗取余**
//    （% 除数为 0 的那条跳过、非有限数值不参与；不交换律，顺序就是常驻来源的结算顺序；
//    排在上下限之后，2026-12-31 真人改口径），最终伤害为负按 0，中途不夹。
//    真人给的例子：按顺序获得 +1、×2、−2 三条，打在原本 1 点的伤害上＝(1 + 1 − 2) × 2＝0。
//    多条各有下限时取最严（下限取最大、上限取最小）；下限与上限打架时上限赢——那正是这条顺序。
//    与「使用费用修正」的「先把加值累加，再逐条乘倍率，向下取整，小于 0 按 0」同族：那颗节点
//    只在最后取整一次，这颗中途也不取整（取整发生在引擎伤害结算那一步的 bounded()，口径不变）。
// ④ 适用范围勾选「攻击伤害 / 效果伤害」：攻击＝战斗攻防结算的那一笔（damageHp 的 combat 标记），
//    效果＝其余全部非战斗伤害（「造成伤害」语句、场地事件、格子伤害）；全不勾＝两类通用
//    （与骰子常驻修正「全不勾＝所有场合通用」同一条口径）。
// ⑤ 伤害的无穷档照旧不参与：生命无穷的单位受再多伤害也是无穷，那笔调整直接跳过。

/** 仅供旧作品独立界限字段使用的「不限」哨兵；新节点的界限由运算与数值端口表示。 */
export const DAMAGE_NO_LIMIT = -1;
/** 数值端口的限幅，与常驻规则那几条同一档（±100 万）。 */
export const DAMAGE_AMOUNT_LIMIT = 1_000_000;

export type DamageDirection = 'dealt' | 'received';
/** 五种算术运算加下限、上限；÷ 是真除，取整只在引擎伤害结算那一步；% 排在最后（上限之后）。 */
export type DamageOperator = '+' | '-' | '*' | '/' | '%' | 'min' | 'max';
export type DamageScope = 'attack' | 'effect';

/** 结算期收集到的一条伤害调整：运算 + 数值 + 来源；min / max 只兼容旧作品。 */
export interface DamageAdjustment { direction: DamageDirection; operator: DamageOperator; amount: number; min?: number; max?: number; sourceId: string; sourceName: string }

/** 这笔伤害是否落在这颗节点的勾选范围内：全不勾＝两类通用（骰子那条口径）；否则看伤害的战斗标记。 */
export function damageScopeMatches(scopes: DamageScope[] | undefined, combat: boolean): boolean {
  if (!Array.isArray(scopes) || !scopes.length) return true;
  return scopes.includes(combat ? 'attack' : 'effect');
}

/**
 * 调整后的伤害：先把所有加减累加（可为负、顺序不论），再按结算顺序逐颗乘除
 * （÷ 除数为 0 的那条跳过，非有限数值不参与），再下限（多条取最严）→ 上限（多条取最严），
 * **最后逐颗取余**（% 除数为 0 的那条跳过，非有限数值不参与；不交换律，顺序就是常驻来源的结算顺序；
 * 排在上下限之后，可能把读数夹回下限以下），最后为负按 0。
 * 中途不取整——引擎伤害结算那一步的 bounded()（截断、±100 万）照旧是最后一道，口径不变。
 */
export function effectiveDamage(base: number, adjustments: DamageAdjustment[]): number {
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
    // Older works stored limits as separate node properties. Keep their results unchanged.
    if (item.min !== undefined && item.min > DAMAGE_NO_LIMIT) lower = Math.max(lower, item.min);
    if (item.max !== undefined && item.max > DAMAGE_NO_LIMIT) upper = Math.min(upper, item.max);
  }
  if (total < lower) total = lower;
  if (total > upper) total = upper;
  // 取余排在最后（2026-12-31 真人改口径，上限之后）：逐颗按结算顺序，除数为 0 跳过、非有限不参与。
  for (const item of adjustments) {
    if (item.operator === '%' && item.amount !== 0 && Number.isFinite(item.amount) && Number.isFinite(total)) total %= item.amount;
  }
  return Math.max(0, total);
}
