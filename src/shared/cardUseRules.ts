import { t } from './text';
import { CARD_LABELS } from './labels';
import type { CardDefinition, CardType } from './types';

// FB-056：常驻节点「使用卡片限制」与「使用费用修正」的判定与措辞都在这里。
// 引擎（出卡资格、扣星、CPU 挑卡）与界面（手牌费用数字、悬停说明、点不动的原因）都只调这几个函数，
// 规则不散进 game.ts / GameHand.tsx，单测也直接钉这一层。
//
// 口径来自真人 2026-11-12 05:1x 的逐条确认（全文在反馈表 `cli.mjs show FB-056`）：
// ① 条件字段复用「按属性筛选对象 / 作品筛选」那几样：卡片类型、是否 Hyper、费用上下限、等级上下限、标签；
//    数值用 -1 表示「不限」，标签是逗号分隔的文本（与作品库里那颗筛选同一套写法）。
// ② 「只能」且一个条件都没填＝一张都不能用；「不能」且一个条件都没填＝等于没这条限制。
// ③ 费用修正一个节点两种模式（加值 / 倍率），加值可为负；多条一起时的合并顺序照 FB-021 骰子的风格：
//    先把所有加值累加，再逐条乘倍率，结果向下取整，小于 0 按 0。
// ④ 限制与费用都只压「读它的那个席位」，与现成的常驻修正收件人口径一致（默认只影响拥有者自己）。

/** 「不限」的哨兵值：控件里填 -1 即不参与判断（真实的费用与等级都从 0 起）。 */
export const NO_LIMIT = -1;

export type CardUseMode = 'cannot' | 'canOnly';
export type CardCostMode = 'add' | 'multiply';

/** 「使用卡片限制」节点上的条件（语句与节点 config 同一个形状，直接透传）。 */
export interface CardUseFilter {
  cardType?: 'all' | CardType;
  hyper?: 'all' | 'yes' | 'no';
  costMin?: number;
  costMax?: number;
  levelMin?: number;
  levelMax?: number;
  tags?: string;
  tagMode?: 'any' | 'all';
  /** 「卡片条件」那颗计算子图的 ID（空／缺省＝没有这一条）。语句里永远不写。 */
  conditionGraphId?: string;
  /**
   * 结算期标记（引擎逐卡评估后写上来，语句与 config 里都不存）：
   * `undefined`＝这条没接条件图（照常按其余条件判）；`true/false`＝那张子图对这张卡的答案。
   * 「条件不满足」之所以是**标记**而不是把整条规则丢掉：「只能」＋唯一一条条件不命中时
   * 仍要压住这张卡（`canOnly.some` 不命中 → 返回该条、界面写清是谁压的），丢规则会把它放过去。
   */
  conditionOk?: boolean;
}

/** 结算期收集到的一条限制：条件 + 是谁（哪件作品）压上来的。 */
export interface CardUseRestriction extends CardUseFilter { mode: CardUseMode; sourceId: string; sourceName: string }
/** 结算期收集到的一条费用修正。 */
export interface CardCostAdjustment { mode: CardCostMode; amount: number; sourceId: string; sourceName: string; conditionGraphId?: string; conditionOk?: boolean }
export interface CardPassiveRules { restrictions: CardUseRestriction[]; adjustments: CardCostAdjustment[] }

export function emptyCardPassiveRules(): CardPassiveRules { return { restrictions: [], adjustments: [] }; }

/** 标签文本（逗号 / 空格分隔）拆成列表；控件里写「#新 限定」也算两项。 */
export function cardFilterTags(filter: CardUseFilter): string[] {
  return String(filter.tags ?? '').split(/[,，\s]+/).map(tag => tag.replace(/^#/, '').trim()).filter(Boolean);
}

/** 一个条件都没填（真人那条「空条件」口径要用；注意「费用 0-0」是填了，不算空；「卡片条件」接了子图也算填了）。 */
export function cardUseFilterIsEmpty(filter: CardUseFilter): boolean {
  const filled = (value: number | undefined) => value !== undefined && value !== NO_LIMIT;
  return (!filter.cardType || filter.cardType === 'all')
    && (!filter.hyper || filter.hyper === 'all')
    && !filled(filter.costMin) && !filled(filter.costMax)
    && !filled(filter.levelMin) && !filled(filter.levelMax)
    && !cardFilterTags(filter).length
    && !filter.conditionGraphId;
}

function inRange(value: number, min: number | undefined, max: number | undefined): boolean {
  if (min !== undefined && min !== NO_LIMIT && value < min) return false;
  if (max !== undefined && max !== NO_LIMIT && value > max) return false;
  return true;
}

/**
 * 一件卡片是否命中这组条件。空条件一律答「不命中」：
 * 这样「只能」+ 空条件＝命中集为空（一张都用不了），「不能」+ 空条件＝谁都没被排除（等于没这条），
 * 两边都落在真人拍的口径上，不需要调用处再特判。
 * `cost` 是这张卡**此刻的基础费用**（动态费用作品由那台费用计算机现算，普通卡就是 `cost` 那格）。
 * 真人 2026-11-19 定的口径：「使用卡片限制」的费用上下限跟着动态费用走，否则「费用 3 以上才能用」
 * 会对不上一张实际要 5 星的卡。与从前一致的是：这组条件仍**不含**别处压上来的加值与倍率（FB-056 那条口径），
 * 所以调用处传的是修正之前的基础值。
 */
export function cardMatchesUseFilter(definition: CardDefinition, filter: CardUseFilter, cost: number = definition.cost): boolean {
  if (cardUseFilterIsEmpty(filter)) return false;
  // 「卡片条件」由引擎逐卡评估后写成 `conditionOk` 标记（见上面的注释）：这里只认标记，
  // 不跑图——跑图那一头在 `engine/cardConditions.ts`，判定层保持纯函数。
  if (filter.conditionOk === false) return false;
  if (filter.cardType && filter.cardType !== 'all' && definition.cardType !== filter.cardType) return false;
  if (filter.hyper === 'yes' && !definition.hyper) return false;
  if (filter.hyper === 'no' && definition.hyper) return false;
  if (!inRange(cost, filter.costMin, filter.costMax)) return false;
  if (!inRange(definition.level, filter.levelMin, filter.levelMax)) return false;
  const tags = cardFilterTags(filter);
  if (tags.length) {
    const owned = new Set(definition.tags ?? []);
    const hit = filter.tagMode === 'all' ? tags.every(tag => owned.has(tag)) : tags.some(tag => owned.has(tag));
    if (!hit) return false;
  }
  return true;
}

/**
 * 出卡资格：先过所有「只能」（多条之间取并集——不同作品各自放开一批，命中任意一条即算放开），
 * 再过「不能」（命中任意一条即排除）。返回排除它的那条限制，界面拿 `sourceName` 写清是谁压的。
 * `cost` 同上一条：动态费用由手上有对局状态的调用处把现算出来的基础值递进来，不传＝读 `cost` 那格。
 */
export function cardUseRestriction(rules: CardPassiveRules, definition: CardDefinition, cost?: number): CardUseRestriction | undefined {
  const canOnly = rules.restrictions.filter(rule => rule.mode === 'canOnly');
  if (canOnly.length && !canOnly.some(rule => cardMatchesUseFilter(definition, rule, cost))) return canOnly[0];
  return rules.restrictions.find(rule => rule.mode === 'cannot' && cardMatchesUseFilter(definition, rule, cost));
}

/**
 * 战斗那张秘密选卡窗口的资格：战斗卡照旧（它的类型本来就要求在战斗里用），
 * 非战斗卡要勾上「可以在战斗中使用」才进这份候选（`game.ts` 的 `usableCards` 战斗分支调这一条）。
 * 这一条**只多开一个使用场合，不改卡片类型**：陷阱在战斗里打出去仍在脚下放陷阱、旗帜仍挂旗，
 * 明细里的类型标签、「使用卡片限制」按类型的判定、「使用卡片」节点那句「战斗卡只能在战斗中使用」
 * 全都照原类型走；战斗卡也不看这一条（勾不勾都能在战斗里用）。
 * 判定写在这一层，是为了与「使用卡片限制」「使用费用修正」同一处出卡资格同源，单测也直接钉这里。
 */
export function usableInBattle(definition: Pick<CardDefinition, 'cardType' | 'battleUsable'>): boolean {
  return definition.cardType === 'battle' || !!definition.battleUsable;
}

/**
 * 修正后的使用费用：先把加值累加（可为负），再逐条乘倍率，最后向下取整、小于 0 按 0。
 * 倍率取 0 也把费用压成 0（免费），倍率超过 1 才叫涨价；数值非有限时不参与，别把费用乘成 NaN。
 * 中间一步都不取整（FB-056 复验：写「乘 0.33333」就得真的乘 0.33333），只在最后向下取整一次。
 */
export function effectiveCardCost(base: number, rules: CardPassiveRules): number {
  const adds = rules.adjustments.filter(item => item.mode === 'add' && item.conditionOk !== false);
  const multipliers = rules.adjustments.filter(item => item.mode === 'multiply' && item.conditionOk !== false);
  let total = base + adds.reduce((sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0), 0);
  for (const item of multipliers) {
    if (Number.isFinite(item.amount) && item.amount >= 0) total *= item.amount;
  }
  return Math.max(0, floorWithoutFloatDust(total));
}

/**
 * 只在最后一步向下取整，顺手把二进制浮点的表示误差抹平：0.1 连乘十次会得到 0.9999999999999999，
 * 照直取整会白扣一星，那不是口径而是浮点噪声。真差着一星的（0.33333 乘在费用 3 上是 0.99999）
 * 远大于这个容差，仍按真人拍的口径取整成 0，不会被糊过去。
 */
function floorWithoutFloatDust(total: number): number {
  const nearest = Math.round(total);
  return Math.floor(Math.abs(total - nearest) < 1e-9 ? nearest : total);
}

/** 费用被改动的来源名（去重后按出现顺序），给悬停说明与日志尾巴用。 */
export function cardCostSources(rules: CardPassiveRules): string[] {
  return [...new Set(rules.adjustments.map(item => item.sourceName).filter(Boolean))];
}

/** 「使用卡片限制」那组条件摘要本身（不含「不让 / 只让」那句外壳），节点生成文本也要单用这一段。
 * `conditionName` 是「卡片条件」那张计算子图的显示名（拿不到文档的调用处可以不传，用不带名字的兜底措辞）。 */
export function cardUseFilterSummary(filter: CardUseFilter, conditionName?: string): string {
  const parts: string[] = [];
  if (filter.cardType && filter.cardType !== 'all') parts.push(t('effect.statement.card_filter_type', { type: CARD_LABELS[filter.cardType as CardType] ?? String(filter.cardType) }));
  if (filter.hyper === 'yes') parts.push(t('effect.statement.card_filter_hyper_yes'));
  if (filter.hyper === 'no') parts.push(t('effect.statement.card_filter_hyper_no'));
  const filled = (value: number | undefined) => value !== undefined && value !== NO_LIMIT;
  if (filled(filter.costMin) || filled(filter.costMax)) parts.push(t('effect.statement.card_filter_cost', { min: filled(filter.costMin) ? String(filter.costMin) : '·', max: filled(filter.costMax) ? String(filter.costMax) : '·' }));
  if (filled(filter.levelMin) || filled(filter.levelMax)) parts.push(t('effect.statement.card_filter_level', { min: filled(filter.levelMin) ? String(filter.levelMin) : '·', max: filled(filter.levelMax) ? String(filter.levelMax) : '·' }));
  const tags = cardFilterTags(filter);
  if (tags.length) parts.push(filter.tagMode === 'all'
    ? t('effect.statement.card_filter_tags_all', { tags: tags.join(t('effect.statement.card_filter_tag_separator')) })
    : t('effect.statement.card_filter_tags_any', { tags: tags.join(t('effect.statement.card_filter_tag_separator')) }));
  if (filter.conditionGraphId) parts.push(conditionName
    ? t('effect.statement.card_filter_condition', { name: conditionName })
    : t('effect.statement.card_filter_condition_unknown'));
  return parts.length ? parts.join(t('effect.statement.card_filter_separator')) : t('effect.statement.card_filter_none');
}


