import { capturePresentation } from '../shared/presentationState';
import { integer, shuffle } from '../shared/random';
import type { CardInstance, Definition, EffectContext, EffectNumber, EventData, FollowerInstance, GameState, Hook, Npc, PassiveStat, Player, ReserveInstance, Stat, UnitCombat } from '../shared/types';
import { DEFAULT_CARD_USES, DEFAULT_HAND_KEEP } from '../shared/types';
import { addNumbers, asNumber, displayValue, isInfinite, storeNumber } from '../shared/effectValues';
import { contentWorkLabel } from '../shared/labels';
import { BLANK_HYPER_ID } from '../shared/blankHyper';
import { t } from '../shared/text';
import { findReserve } from './reserves';
import { inlineReservesOf } from '../shared/inlineReserves';
// FB-131：「伤害调整」的静态预检要扫旧语句形式的常驻图（与 effectRoots 的放置检查同一把 walk）。
import { walkEffectNodes } from '../shared/effectNodes';
import { evaluatePassiveCardRules, evaluatePassiveDamageRules, evaluatePassiveModifier, evaluatePassiveStatAdjustments, evaluatePassiveStatFixes } from './effects';
import { emptyCardPassiveRules, type CardPassiveRules } from '../shared/cardUseRules';
// FB-058：「属性固定」的清单与夹取口径在 shared/statFixes.ts，helpers.stat() 与判定层共用一份。
import { emptyStatFixes, pinnedStatValue, type StatFixes } from '../shared/statFixes';
// FB-131：「伤害调整」的收集与合并口径在 shared/damageRules.ts，damageHp 与判定层共用一份。
import { effectiveDamage, type DamageAdjustment, type DamageDirection } from '../shared/damageRules';
// 2026-12-09：「常驻属性修正」的运算合并口径在 shared/statRules.ts，stat() 与 roll() 共用一份。
import { effectiveStat, type StatAdjustment } from '../shared/statRules';
// FB-066：「限时属性调整」那份内部储备不弹储备窗，口径集中在 shared/statTuning.ts。
import { skipsReservePopup } from '../shared/statTuning';
import { nextChapterReserveTick } from '../shared/turnOrder';
import { activeDefsFor, findActiveDefinition, initialCooldown, isUsesFull } from '../shared/active';
import type { ActiveDefinition, ActiveInstance } from '../shared/types';

export interface HookEvent { hook: Hook; context: EffectContext }
export const bounded = (n: number, min = 0, max = 1_000_000) => Math.max(min, Math.min(max, Math.trunc(n)));
const ALLOW_INFINITE_HP_AND_STARS: boolean = false;
function storeResource(result: number, label: string): EffectNumber {
  if (result !== Infinity) return bounded(result);
  if (!ALLOW_INFINITE_HP_AND_STARS) throw new Error(t('engine.error.resource_infinite', { label }));
  return storeNumber(result);
}
export function changeStars(target: Player | Npc | FollowerInstance, amount: number, state?: GameState, origin?: string, hooks?: HookEvent[]) {
  // FB-138：随从没有星星——这一笔对它什么都不做（星星与胜利数的转移都落在它主人身上）。
  if (!('stars' in target)) return;
  const before = asNumber(target.stars);
  target.stars = storeResource(addNumbers(asNumber(target.stars), amount), t('common.stat.stars'));
  const delta = asNumber(target.stars) - before;
  if (state && delta) log(state, t('engine.log.stars_change', { unit: unitName(state, target.id), delta: `${delta > 0 ? '+' : ''}${delta}` }), 'info', { presentation: { type: 'resource', actor: target.id, resource: 'stars', delta, ...(origin && { source: origin }) } });
  // DEV-290（真人 2026-12-30）「玩家星星变化时」：星星**真正变了**（delta ≠ 0）才登记这一条事件——
  // 登记点只有这一个漏斗（出卡扣费、调整属性、格子与拾取、章节收入、击倒抢星全走这里），
  // 玩家与野怪／Boss 都算（随从在上面已经挡掉）。「事件操作者」就是星星变了的那个单位，
  // 「数量」是那笔带符号的变化量（增加为正、减少为负），「变化后的星星」是落定后的数。
  if (state && delta && hooks) hooks.push({ hook: 'onStarsChange', context: context(state, target.id, target.id, delta, { eventActor: target.id, eventStars: target.stars }) });
}
export function moveUnit(s: GameState, target: Player, destination: string, method: 'walk' | 'warp' = 'walk') {
  const from = target.position;
  target.position = destination;
  if (from === destination) return;
  // FB-078（真人 2026-11-13 22:15：「目前移动日志显示非常碎，推荐改为一整次移动只显示一条日志」）：
  // 走一格仍然发事件（棋盘要一步步走镜头与走过的轨迹，见 components/Board.tsx 的 walkedPath、FB-006 / FB-016），
  // 只是这一步标成不进日志；整段走完由 `engine/game.ts` 的 land 那一步写一条「从 X 移动到 Y（N 格）」。
  // 传送不在这里：那本来就是一次突变，单独一条日志读得清楚，也不该被并进「走了几格」。
  if (method === 'walk') s.movementRunSteps = (s.movementRunSteps ?? 0) + 1;
  log(s, t('engine.log.move_to', { name: target.name, method: t(method === 'warp' ? 'engine.log.move_method_warp' : 'engine.log.move_method_walk'), destination }), 'info', {
    presentation: { type: 'move', actor: target.id, path: [from, destination], method },
    ...(method === 'walk' ? { logHidden: true } : {}),
  });
}
export function normalizeSavedResources(target: Player | Npc | FollowerInstance) {
  // FB-020：旧存档的玩家只有 usedCard 布尔，续局前换算成新版每回合计数字段。
  const legacy = target as Player & { usedCard?: boolean; cardsPlayed?: number };
  if ('hand' in target && typeof legacy.cardsPlayed !== 'number') legacy.cardsPlayed = legacy.usedCard ? 1 : 0;
  if (ALLOW_INFINITE_HP_AND_STARS) return;
  if (isInfinite(target.hp)) target.hp = bounded(asNumber(target.hp));
  if ('stars' in target && isInfinite(target.stars)) target.stars = bounded(asNumber(target.stars));
}
export function uid(s: GameState, prefix = 'i') { return `${prefix}${s.nextId++}`; }
export function player(s: GameState, id: string): Player { const p = s.players.find(p => p.id === id); if (!p) throw new Error(t('engine.error.player_missing', { id })); return p; }
/** FB-138：随从是第三种单位——unit() 的查找面从「玩家＋NPC」扩到「玩家＋NPC＋随从」。 */
export type Unit = Player | Npc | FollowerInstance;
/** FB-138：随从实例的类型守卫（battleMode 是它独有的字段，玩家与野怪 / Boss 都没有）。 */
export function isFollowerInstance(value: Unit): value is FollowerInstance { return 'battleMode' in value; }
/** FB-138：状态里全部随从实例（按主人遍历；已移除的那份也列出来——清理点之前它还可能被按 ID 查到）。 */
export function followersOf(s: GameState): FollowerInstance[] { return s.players.flatMap(p => p.follower ? [p.follower] : []); }
/** FB-138：随从实例 → 它的主人；不是随从就返回 undefined。 */
export function followerOwnerById(s: GameState, id: string): Player | undefined { return s.players.find(p => p.follower?.id === id); }
/** FB-138：这份收件人若是「共用」随从，返回它的主人（共用＝手牌 / 储备 / 状态全共用的那条口径）；其余返回 undefined。 */
export function sharedFollowerOwner(s: GameState, recipient: Unit): Player | undefined {
  if (!isFollowerInstance(recipient) || !recipient.share || recipient.removed) return undefined;
  return s.players.find(p => p.follower?.id === recipient.id);
}
/** FB-138：手牌与星星的判据持有人——随从（共用）读主人的手牌，其余读自己。 */
export function handHolder(s: GameState, id: string): Player | undefined {
  return s.players.find(p => p.id === id) ?? followerOwnerById(s, id);
}
/** 主动效果是否属于这次操作的单位；共用内容的随从同时认主人，不共用时只认随从自己。 */
export function activeAvailableTo(s: GameState, inst: ActiveInstance, actorId: string, battle = false): boolean {
  const actor = s.players.find(p => p.id === actorId);
  const followerOwner = s.players.find(p => p.follower?.id === actorId);
  const follower = followerOwner?.follower;
  if (followerOwner && follower) {
    if (follower.removed) return false;
    if (inst.source.kind === 'gift') return follower.share && followerOwner.hand.some(card => card.uid === inst.source.sourceUid);
    if (inst.owner === follower.id) return s.catalog.characters[follower.characterId]?.id === inst.source.sourceId;
    return follower.share && inst.owner === followerOwner.id;
  }
  if (!actor) return false;
  if (inst.source.kind === 'gift') return actor.hand.some(card => card.uid === inst.source.sourceUid);
  if (inst.owner === actor.id) return true;
  // 随从没有待机回合，但其通常型主动效果可由主人在待机阶段使用；战斗型只在随从参战时认它。
  if (battle || !actor.follower || actor.follower.removed || inst.owner !== actor.follower.id) return false;
  return s.catalog.characters[actor.follower.characterId]?.id === inst.source.sourceId;
}
export function unit(s: GameState, id: string): Unit { const p = s.players.find(p => p.id === id) ?? s.npcs.find(n => n.id === id) ?? followersOf(s).find(f => f.id === id); if (!p) throw new Error(t('engine.error.unit_missing', { id })); return p; }
export function unitName(s: GameState, id: string) { if (id === '__global') return t('global.owner'); const p = unit(s, id); return 'name' in p ? p.name : s.catalog.characters[p.characterId].name; }
/**
 * 一个常驻来源：作品定义、它挂在谁身上（收件人口径要用）、生效层数与储备实例。
 * FB-056 起「属性修正」与「使用卡片限制 / 使用费用修正」两条查询共用这一份遍历，
 * 顺序一字未动（角色 → 在场真人手里那张 GIFT → 野怪 / Boss → 横幅 → 储备效果层），
 * 「以最后结算到的一个为准」这类口径才不会随重构漂移。
 */
interface PassiveSource { source: Definition | undefined; owner: string; layers: number; reserveInstanceId?: string }
function passiveSources(s: GameState, recipient: Unit): PassiveSource[] {
  const found: PassiveSource[] = [];
  for (const owner of s.players) {
    found.push({ source: s.catalog.characters[owner.characterId], owner: owner.id, layers: 1 });
    for (const item of owner.hand) {
      const card = s.catalog.cards[item.definitionId];
      if (card?.cardType === 'gift') found.push({ source: card, owner: owner.id, layers: 1 });
    }
    // FB-138：随从自己那份角色也是一条常驻来源（owner＝随从实例）——「收件人是它自己」那条判定才接得住。
    if (owner.follower && !owner.follower.removed) found.push({ source: s.catalog.characters[owner.follower.characterId], owner: owner.follower.id, layers: 1 });
  }
  for (const npc of s.npcs) {
    if (npc.id === recipient.id || s.battle?.attacker === npc.id || s.battle?.defender === npc.id) {
      found.push({ source: s.catalog.characters[npc.characterId], owner: npc.id, layers: 1 });
    }
  }
  for (const banner of s.banners) found.push({ source: s.catalog.cards[banner.card.definitionId], owner: banner.owner, layers: 1 });
  // FB-143：场上唯一生效的场地卡也是一条常驻来源（展开后全功率生效，owner＝展开者）。
  if (s.field) found.push({ source: s.catalog.cards[s.field.card.definitionId], owner: s.field.owner, layers: 1 });
  for (const effect of s.reserves ?? []) found.push({ source: findReserve(s.catalog, effect.definitionId), owner: effect.owner, layers: effect.layers, reserveInstanceId: effect.id });
  return found;
}
/**
 * FB-138：这份收件人若是「共用」随从，来源的收件人判定多看一眼它的主人——
 * 「self」那条（`owner === recipient.id`）对主人的角色 / GIFT / 储备也成立，
 * 「all / seat」那两条按主人的席位判。不共用的随从只认指向它自己的来源。
 */
function passiveApplies(s: GameState, recipient: Unit, source: PassiveSource, target: import('../shared/types').PassiveTarget | undefined): boolean {
  if (!target || target.kind === 'self') {
    if (source.owner === recipient.id) return true;
    const shared = sharedFollowerOwner(s, recipient);
    return !!shared && source.owner === shared.id;
  }
  const seat = 'seat' in recipient ? recipient.seat : sharedFollowerOwner(s, recipient)?.seat;
  return seat !== undefined && (target.kind === 'all' || target.seat === seat + 1);
}

/**
 * 2026-12-09 起「骰子数量」走运算合并（statRules.passiveAdjustments + effectiveStat），
 * 这条只留给骰子点数限定（diceFaces）——它的口径本来就是「最后结算到的一个为准」的掩码，不参与四则。
 */
function passiveModifier(s: GameState, recipient: Unit, key: PassiveStat, purpose?: string) {
  let total = 0;
  const shared = sharedFollowerOwner(s, recipient)?.id;
  for (const entry of passiveSources(s, recipient)) {
    const { source, owner, layers, reserveInstanceId } = entry;
    if (!source || (!source.passiveEffect && !source.passive?.[key]) || s.disabled.includes(source.id)) continue;
    if (source.passiveEffect) {
      const value = evaluatePassiveModifier(s, source.id, source.passiveEffect,
        { ...context(s, owner), reserveInstanceId }, key, recipient.id, 'seat' in recipient, purpose, shared);
      if (value > 0) total = value;
      continue;
    }
    if (passiveApplies(s, recipient, entry, source.passiveTarget)) {
      const value = source.passive?.[key] ?? 0;
      if (value > 0) total = value;
    }
  }
  return total;
}

/**
 * 2026-12-09：收压在这个席位身上的「常驻属性修正」运算记录（第五种只读通道）。与 cardPassiveRules /
 * passiveStatFixes / damageAdjustments 同一条通道、同一批常驻来源、同一种只读语义；顺序＝常驻来源的
 * 结算顺序（角色 → 在场真人手里那张 GIFT → 野怪 / Boss → 横幅 → 储备层），每条都署上来源作品名。
 * 层数只放大加减（amount × layers，与旧实现一致）；乘除、界限与取余不按层缩放（与旧「骰子数量倍率」
 * 忽略层数一致）。简单通道（`source.passive`）没有运算字段：骰子数量查询同时收旧「倍率」字段
 *（diceMultiply 按「×」读，否则只写了倍率的旧作品会丢），其余按「＋」读。
 */
export function passiveAdjustments(s: GameState, recipient: Unit, key: PassiveStat, purpose?: string): StatAdjustment[] {
  const all: StatAdjustment[] = [];
  const shared = sharedFollowerOwner(s, recipient)?.id;
  for (const entry of passiveSources(s, recipient)) {
    const { source, owner, layers, reserveInstanceId } = entry;
    if (!source || s.disabled.includes(source.id)) continue;
    const simple = source.passive ?? {};
    const hasSimple = key === 'diceCount' ? simple.diceCount !== undefined || simple.diceMultiply !== undefined
      : key === 'diceMultiply' ? simple.diceMultiply !== undefined
      : simple[key] !== undefined;
    if (!source.passiveEffect && !hasSimple) continue;
    if (source.passiveEffect) {
      for (const item of evaluatePassiveStatAdjustments(s, source.id, source.passiveEffect,
        { ...context(s, owner), reserveInstanceId }, key, recipient.id, 'seat' in recipient, purpose, shared)) {
        if (!item.sourceName) { item.sourceName = source.name; item.sourceId = source.id; }
        if (item.operator === '+' || item.operator === '-') item.amount *= layers;
        all.push(item);
      }
      continue;
    }
    if (!passiveApplies(s, recipient, entry, source.passiveTarget)) continue;
    const stamp = { sourceId: source.id, sourceName: source.name };
    if (key === 'diceCount') {
      if (simple.diceCount !== undefined) all.push({ operator: '+', amount: simple.diceCount * layers, ...stamp });
      if (simple.diceMultiply !== undefined) all.push({ operator: '*', amount: simple.diceMultiply, ...stamp });
    } else if (key === 'diceMultiply') {
      if (simple.diceMultiply !== undefined) all.push({ operator: '*', amount: simple.diceMultiply, ...stamp });
    } else if (simple[key] !== undefined) {
      all.push({ operator: '+', amount: simple[key] * layers, ...stamp });
    }
  }
  return all;
}

/**
 * FB-056：收集压在这个席位身上的「使用卡片限制」与「使用费用修正」。
 * 与属性修正同一条通道、同一批来源、同一种只读语义（图里出错就当这份作品这次没贡献规则）；
 * 简单数值常驻（`source.passive`）里没有这两类规则，所以只走 `passiveEffect` 那张图。
 * 每条规则都署上来源作品名，界面与日志要写「被谁限制 / 费用被谁改了」。
 */
export function cardPassiveRules(s: GameState, target: string): CardPassiveRules {
  const recipient = unit(s, target);
  const all = emptyCardPassiveRules();
  const shared = sharedFollowerOwner(s, recipient)?.id;
  for (const { source, owner } of passiveSources(s, recipient)) {
    if (!source?.passiveEffect || s.disabled.includes(source.id)) continue;
    const rules = evaluatePassiveCardRules(s, source.id, source.passiveEffect, { ...context(s, owner) }, recipient.id, 'seat' in recipient, shared);
    for (const rule of rules.restrictions) if (!rule.sourceName) { rule.sourceName = source.name; rule.sourceId = source.id; }
    for (const item of rules.adjustments) if (!item.sourceName) { item.sourceName = source.name; item.sourceId = source.id; }
    all.restrictions.push(...rules.restrictions);
    all.adjustments.push(...rules.adjustments);
  }
  return all;
}

/**
 * FB-131：收压在这个席位身上的「伤害调整」。与 cardPassiveRules / passiveStatFixes 同一条通道、
 * 同一批常驻来源、同一种只读语义；方向与范围勾选在收集时就过滤（这趟查询带着 combat 与方向）。
 * 一笔伤害跑两趟查询：来源那侧的「造成的伤害」＋承受那侧的「受到的伤害」；
 * 合并顺序＝查询顺序（每侧内部再按常驻来源的结算顺序：角色 → 在场真人手里那张 GIFT → 野怪 / Boss → 横幅 → 储备层）。
 * 伤害事件比属性读取密得多，所以这里多一道静态预检：走的是**实际会被执行的那份程序**——
 * `graph` 语句按运行时 case 'graph' 的同款查法到作品的 effectGraph 文档里找那张图（查节点类型），
 * 其余直接走语句树；一件作品找不到任何「伤害调整」就整份不跑它的图（图里出错本来就只当没贡献，
 * 预检跳过与它同一种只读语义）。
 */
export function damageAdjustments(s: GameState, unitId: string, combat: boolean, direction: DamageDirection): DamageAdjustment[] {
  const recipient = unit(s, unitId);
  const all: DamageAdjustment[] = [];
  const shared = sharedFollowerOwner(s, recipient)?.id;
  for (const { source, owner } of passiveSources(s, recipient)) {
    if (!source?.passiveEffect || s.disabled.includes(source.id)) continue;
    let found = false;
    walkEffectNodes(source.passiveEffect.body, node => {
      if (found) return;
      if (node.op === 'adjustDamage') found = true;
      else if (node.op === 'graph' && source.effectGraph?.graphs.find(graph => graph.id === node.graphId)?.nodes.some(entry => entry.type === 'action:adjustDamage')) found = true;
    });
    if (!found) continue;
    const items = evaluatePassiveDamageRules(s, source.id, source.passiveEffect, { ...context(s, owner) }, recipient.id, 'seat' in recipient, combat, direction, shared);
    for (const item of items) if (!item.sourceName) { item.sourceName = source.name; item.sourceId = source.id; }
    all.push(...items);
  }
  return all;
}

type CombatStat = 'atk' | 'def' | 'evd' | 'rec';
/**
 * FB-058：收集压在这个席位身上的「属性固定」。与 cardPassiveRules（FB-056）同一条通道、
 * 同一批常驻来源、同一种只读语义；同一个属性被多处固定时后结算的那条覆盖前一条
 * （真人 11-12 18:16 拍的「以最晚的一个为准，同骰子点数固定」）。
 * 这份表只在 helpers.stat() 里那笔合计之后参与结算，所以它不会再被属性修正改变。
 */
export function passiveStatFixes(s: GameState, target: string): StatFixes {
  const recipient = unit(s, target);
  const all = emptyStatFixes();
  const shared = sharedFollowerOwner(s, recipient)?.id;
  for (const { source, owner } of passiveSources(s, recipient)) {
    if (!source?.passiveEffect || s.disabled.includes(source.id)) continue;
    Object.assign(all, evaluatePassiveStatFixes(s, source.id, source.passiveEffect, { ...context(s, owner) }, recipient.id, 'seat' in recipient, shared));
  }
  return all;
}
export function stat(s: GameState, id: string, key: CombatStat): EffectNumber;
export function stat(s: GameState, id: string, key: Stat, includePassive?: boolean): EffectNumber | string;
export function stat(s: GameState, id: string, key: Stat, includePassive = true): EffectNumber | string {
  const p = unit(s, id); const c = s.catalog.characters[p.characterId];
  // FB-058（真人 11-12 18:16）：「属性固定」排在这笔合计之后——常驻生效期间这一项属性就该是你填的那个数，
  // 临时状态修正与常驻属性修正都不再改变它（不是四则，是整体替换，所以叫「固定」）。
  // 做法是把合计换算成「基础值 + 修正」里的那个修正（固定值 − 基础值），这样下面各条既有的上下限与写法
  // 一条都不用改：生命上限 / 恢复至少 1、手牌上限与可用卡片次数至少 0（可用卡片次数最多 64）、攻防躲 −100 万..9，
  // 固定不会绕过它们。「以最晚的一个为准」在收集期就定了（effects.ts 后写覆盖前写）。
  // 只在 includePassive 时参与：常驻图里的属性查询读的是「固定之前」的值，与下面那句同一条防递归口径。
  const fixable = key === 'atk' || key === 'def' || key === 'evd' || key === 'rec' || key === 'move' || key === 'handKeep' || key === 'cardUses';
  let base: EffectNumber = fixable ? c[key as 'atk' | 'def' | 'evd' | 'rec'] ?? 0 : 0;
  if (key === 'handKeep') base = typeof c.handKeep === 'number' ? c.handKeep : DEFAULT_HAND_KEEP;
  if (key === 'cardUses') base = typeof c.cardUses === 'number' ? c.cardUses : DEFAULT_CARD_USES;
  if (key === 'move') base = 0;
  let modifier = p.statuses.filter(v => v.stat === key && !s.disabled.includes(v.sourceId)).reduce((n, v) => n + v.amount, 0);
  // FB-138：共用随从还收主人身上的状态修正（手牌 / 储备 / 状态全共用的那条口径）。
  const sharedOwner = sharedFollowerOwner(s, p);
  if (sharedOwner) modifier += sharedOwner.statuses.filter(v => v.stat === key && !s.disabled.includes(v.sourceId)).reduce((n, v) => n + v.amount, 0);
  if (includePassive && fixable) {
    // 2026-12-09：常驻属性修正带「运算」——先把整笔读数（角色基础＋临时状态修正）按
    // 「加减→乘除→下限→上限→取余」合并（statRules.effectiveStat，与获得顺序无关、中途不取整；
    // 2026-12-31 起取余排在上限之后），
    // 再把结果换算回「基础值 + 修正」里的那个修正；「能力固定」排在这之上最后整体替换（下面那句）。
    const adjustments = passiveAdjustments(s, p, key);
    if (adjustments.length) modifier = effectiveStat(asNumber(base) + modifier, adjustments) - asNumber(base);
    // FB-058：只有真的钉了这一项才改写合计（没钉时 pinnedStatValue 给 undefined，绝不能拿合计当固定值）。
    const pinned = pinnedStatValue(passiveStatFixes(s, p.id), key);
    if (pinned !== undefined && Number.isFinite(asNumber(base))) modifier = pinned - asNumber(base);
  }
  if (key === 'maxHp') return bounded(c.hp + modifier, 1);
  // 手牌上限 = 回合结束时可保留的张数（不是同时持有的容量）：角色属性加上状态与常驻修正，最少 0（0＝回合结束全部弃牌）。旧作品缺字段时按默认三张结算。
  if (key === 'handKeep') return bounded(asNumber(base) + modifier, 0);
  // FB-020：每回合移动前可用卡次数 = 角色属性 + 状态/常驻修正，最少 0（禁用出卡）最多 64。旧作品缺字段时按默认一次结算。
  if (key === 'cardUses') return bounded(asNumber(base) + modifier, 0, 64);
  if (key === 'atk' || key === 'def' || key === 'evd' || key === 'rec') {
    const value = addNumbers(asNumber(base), modifier);
    return Number.isFinite(value) ? (key === 'rec' ? bounded(value, 1) : bounded(value, -1_000_000, 9)) : storeNumber(value);
  }
  if (key === 'move') return modifier;
  if (key === 'handSize') return 'hand' in p ? p.hand.length : 0;
  if (key === 'position') return 'position' in p ? p.position : s.players.find(owner => owner.follower?.id === p.id)?.position ?? '';
  if (key === 'level') return 'level' in p ? p.level : 1;
  if (key === 'wins') return 'wins' in p ? p.wins : 0;
  // FB-138：随从没有星星——读出来按 0。
  if (key === 'stars') return 'stars' in p ? p.stars : 0;
  return p[key as 'hp'];
}
export function log(s: GameState, text: string, kind: import('../shared/types').GameEvent['kind'] = 'info', extra: Partial<import('../shared/types').GameEvent> = {}) {
  s.events.push({ seq: s.nextId++, chapter: s.chapter, text, kind, ...extra, ...(s.capturePresentation && { snapshot: capturePresentation(s, id => combatDisplay(s, id)) }) });
  if (s.events.length > 300) s.events.splice(0, s.events.length - 300);
}
export function context(s: GameState, id: string, target = id, amount: EffectNumber = 0, event?: EventData): EffectContext {
  return {
    self: id, target, eventPlayer: id, amount, panel: s.players.find(p => p.id === id)?.position ?? s.players.find(p => p.follower?.id === id)?.position ?? '',
    ...(event && { event }), ...(s.battle && { battleParticipants: [s.battle.attacker, s.battle.defender] }),
  };
}
export function cardEvent(card: CardInstance) {
  return { eventCard: card.definitionId, eventCardUid: card.uid };
}
/**
 * 作品自带的音乐属性切 BGM（本波把音乐从角色／地图放开到全部作品后的共用写入口径）。
 * 与「播放音乐」节点同一份写法（structuredClone + 一条隐藏日志，让演出快照在这一刻就带上新音乐），
 * 但**空配置什么都不写**：不套用地图音乐、也不停止当前音乐——
 * 角色升级那套「角色→地图」回退（game.ts 的 Norma 那条）只属于升级，不进这一条。
 * 相同来源与资源身份不重播由客户端按 musicKey 判，这里不做去重。
 */
export function applyWorkMusic(s: GameState, music?: import('../shared/music').Music | null) {
  if (!music) return;
  s.music = structuredClone(music);
  log(s, t('music.changed'), 'info', { logHidden: true });
}
/**
 * FB-143：场地卡展开时的音乐回退链——卡片音乐 → 使用者角色音乐 → 地图音乐 → 停止。
 * 即使场地卡没配音乐也走这条链（与其余作品「没配就不改音乐」的口径不同）；无音乐时显式清空
 * 并留一条隐藏日志，客户端据此停止当前播放。使用者可以是随从实例，角色音乐按它的 characterId 取。
 */
export function applyFieldMusic(s: GameState, ownerId: string, cardMusic?: import('../shared/music').Music | null) {
  const owner = unit(s, ownerId);
  const character = s.catalog.characters[owner.characterId];
  const music = cardMusic ?? character?.music ?? s.catalog.maps[s.mapId]?.music ?? null;
  if (music) applyWorkMusic(s, music);
  else { s.music = null; log(s, t('music.changed'), 'info', { logHidden: true }); }
}
/**
 * DEV-75（真人 11-19 02:18「给卡片响应的事件添加一个种类『获得此卡时』」）：
 * 一张卡片进到某个席位手牌的那一刻要登记的两条事件，共用同一份事件参数。
 * 「获得此卡时」排在「有玩家获得卡片后」之前——主循环照登记顺序派发（`game.ts` 的 queueHooks 把它们排到队首），
 * 所以先让这张实例自己把标记与卡片记录写好，别的作品再按全局那一条跟进。
 * 六个进手落点（抽牌 / 取牌、效果给卡与生成、两处从别席手里转走、「将卡组卡片加入手牌」、踩格拾取）都走这一条，
 * 免得日后加一种进手途径就漏登记；「这张实例才算、别的卡片不响应」那条筛在 `effects.ts` 的 listeners。
 * 本波追加：**礼物卡（GIFT）自带音乐属性的触发时机就是「获得时」**——六条进手途径（含开局发牌）都在这条漏斗里
 * 顺手把音乐换掉；别的卡片类型在这里不改动音乐（普通卡与旗帜是「使用时」、陷阱是「触发时」，都在 effects.ts）。
 * 事件参数里带的 eventCard 已经是**转换过空白 Hyper 之后**的定义 ID（抽牌那条先转换再登记）。
 */
export function cardAcquireHookEvents(s: GameState, hookContext: EffectContext): HookEvent[] {
  const gift = hookContext.event?.eventCard ? s.catalog.cards[hookContext.event.eventCard] : undefined;
  if (gift?.cardType === 'gift') applyWorkMusic(s, gift.music);
  return [{ hook: 'onAcquire', context: hookContext }, { hook: 'onTake', context: hookContext }];
}
/**
 * DEV-133（真人 2026-11-30：「给储备效果的响应事件中增加『获得此效果时』的事件……同一个储备效果增加层数也算
 * 『获得』，会触发此事件，但需要用一个事件参数进行区分」）：每一次「授予储备」登记的获得事件。
 * 结构照上面的 `cardAcquireHookEvents`：事件参数只带「授予者」与「是否为层数叠加」（持有者一定是这份实例
 * 自己的 `self`，所以不另发一个参数），「只有这一份实例才算被获得、别份与别的作品都不连带」那条筛在
 * `effects.ts` 的 listeners（比 `reserveInstanceId`），订阅面收在 `shared/effectRoots.ts` 的 acceptsEffectHook
 * （只认储备效果：独立储备与卡内储备都算）。
 * 走的是 `hooks` 那条事件队列，所以这一条排在当前这次效果跑完之后，不会插进授予动作中间。
 */
export function reserveGainHookEvent(s: GameState, ctx: EffectContext, gained: { id: string; stacked: boolean }): HookEvent {
  const owner = s.reserves?.find(effect => effect.id === gained.id)?.owner ?? '';
  return {
    hook: 'onReserveGain',
    context: {
      ...context(s, ctx.self, owner, 0, { eventActor: ctx.self, eventStacked: gained.stacked ? 1 : 0 }),
      reserveInstanceId: gained.id,
    },
  };
}
/**
 * FB-052：读公共牌堆里那张空白 Hyper 卡时，按「哪个角色的 Hyper 卡」现取数值。
 * 执行效果的是玩家就按他自己的角色；是野怪 / Boss（没有自己的 Hyper 卡）就落到本局第一个玩家角色兜底，
 * 保证同一局里读数稳定。界面侧同一条口径由 `getPlayerView` 按查看者角色合成。
 */
export function perspectiveCharacterId(s: GameState, unitId: string | null | undefined): string | undefined {
  return s.players.find(p => p.id === unitId)?.characterId ?? s.players.find(p => !!p.characterId)?.characterId;
}
export function discardCard(s: GameState, card: CardInstance) {
  if (s.disabled.includes(card.definitionId) || card.generated) return;
  // DEV-205：起步卡进弃牌堆即从游戏中移除——不进弃牌堆（调用方的日志、演出与 onDiscard 钩子照旧触发，
  // 只是这张卡不再回来：不计弃牌堆张数、不可查询、不随 refreshDeck 洗回）。
  if (s.catalog.cards[card.definitionId]?.starter) return;
  s.discard.push(card);
}
/**
 * 弃牌演出。使用卡片与触发陷阱的弃牌由各自的出卡演出呈现，不走这里；
 * 与抽牌一样是暗牌：只公布张数，不公布丢弃了哪张卡（视图里也只有弃牌堆的张数）。
 */
export function logDiscard(s: GameState, id: string, count: number, origin?: string) {
  if (count <= 0) return;
  log(s, t('engine.log.discard_cards', { unit: unitName(s, id), count }), 'card', { player: id, presentation: { type: 'discard', actor: id, count, ...(origin && { source: origin }) } });
}
/** 战斗窗口与玩家状态里显示的当前属性：角色基础值加状态修正与常驻修正，只由服务端结算。 */
export function combatDisplay(s: GameState, id: string): UnitCombat {
  return { maxHp: Number(stat(s, id, 'maxHp')), atk: stat(s, id, 'atk'), def: stat(s, id, 'def'), evd: stat(s, id, 'evd'), rec: stat(s, id, 'rec') };
}
/**
 * 演出来源标签（FB-004）：把产生变动的作品 ID 翻成「卡片「X」」「储备效果「Y」」一类展示文案，
 * 供星星 / HP 增减与抽牌弹窗标注来源；事件钩子本身（`__hook`）不产出标签，由具体调用点写明。
 */
export function presentationOrigin(s: GameState, sourceId: string): string | undefined {
  if (!sourceId || sourceId === '__hook') return undefined;
  // DEV-249：主动效果也是一类可署名来源（catalog.actives）——不认它时来源标签为空，
  // 押在来源标签上的演出（随从获得／交换／失去那三条）会整条不弹。
  const definition = s.catalog.cards[sourceId] ?? s.catalog.characters[sourceId] ?? s.catalog.maps[sourceId] ?? findReserve(s.catalog, sourceId) ?? findActiveDefinition(s.catalog, sourceId);
  if (!definition) return undefined;
  return `${contentWorkLabel(definition)}「${definition.name}」`;
}
/**
 * FB-064（真人 11-13 00:49）：卡组一清零就当场把弃牌堆洗回来，不再像以前那样等到下一次抽牌时才刷。
 * 所以这条不只给抽牌用——凡会让卡组见底的动作（「卡组 → 手牌」「卡组 → 弃牌堆」）都要在自己那一步之后叫一次。
 * FB-063（真人 11-13 00:48）：洗进新卡组的每一张剥掉实例随行的记录——作者的「卡片记录」变量与界面显示的
 * 手牌标记都在 CardInstance.memory 里（__marker 是那颗标记），身份字段 uid / blank / generated / originId
 * 一律保留；原空白 Hyper 在此次洗回时才将 definitionId 还原为 __hyper，所以它仍是同一张卡（长按明细、卡片弹窗的「来源 · 卡组」、空白 Hyper 的身份还原都不受影响）。
 * 弃牌堆也空时什么都不做：卡组留 0 张，不报错也不卡流程。
 * 刷新时写一行日志（沿用「洗切卡组」那颗节点那句 engine.plain_34），按真人 11-13 定的口径不弹演出。
 */
export function refreshDeck(s: GameState, silent = false) {
  if (s.deck.length) return false;
  const coming = s.discard.filter(card => !s.disabled.includes(card.definitionId));
  if (!coming.length) return false;
  // 与原先那条内联洗切同样：被失效的作品当场从弃牌堆清掉，不跟着洗回卡组。
  s.discard = [];
  s.deck = shuffle(s, coming.map(card => { const fresh = { ...card }; delete fresh.memory; if (fresh.blank) fresh.definitionId = BLANK_HYPER_ID; return fresh; }));
  // 抽牌那条路径自己攒着日志，等「抽了 N 张牌」之后才补这一行，读起来才对得上先后（silent 就是这个开关）。
  if (!silent) log(s, t('engine.plain_34'), 'info');
  return true;
}
export function drawCards(s: GameState, id: string, count: number, mode: 'draw' | 'take', hooks: HookEvent[], actor = id, origin?: string) {
  const p = player(s, id);
  let drawn = 0;
  // FB-064：刷新在见底那一刻就真做掉（后面的 onDraw / onTake 钩子读到的就是新卡组），日志攒到「抽了 N 张牌」之后补。
  let refreshes = 0;
  const refreshIfNeeded = () => { while (!s.deck.length && refreshDeck(s, true)) refreshes++; };
  const report = () => { if (drawn) log(s, t('engine.log.draw_cards', { name: p.name, count: drawn }), 'card', { presentation: { type: 'draw', actor: id, count: drawn, ...(origin && { source: origin }) } }); };
  for (let i = 0; i < bounded(count, 0, 256); i++) {
    if (p.hand.length >= 256) throw new Error(t('engine.error.hand_overflow'));
    // FB-064：正常情况下卡组不会在这里还是空的（见底那一刻已经刷过），留这一句兜「两边都空」与旧存档续局。
    refreshIfNeeded();
    const card = s.deck.shift(); if (!card) { report(); logRefreshes(); return; }
    // FB-138：角色没有 hyperId 时（交换后玩家可能换成没有 Hyper 的随从角色）空白 Hyper 保持空白身份，
    // 不再把 undefined 写进 definitionId——「抽到的 hyper 卡保持空白、不能正常使用」就是这一条。
    if (card.definitionId === BLANK_HYPER_ID) { const hyperId = s.catalog.characters[p.characterId].hyperId; if (hyperId) card.definitionId = hyperId; }
    if (s.disabled.includes(card.definitionId)) continue;
    p.hand.push(card);
    drawn++;
    const eventContext = context(s, p.id, p.id, 0, { ...cardEvent(card), eventActor: actor, eventTarget: p.id, eventMethod: mode });
    if (mode === 'draw') hooks.push({ hook: 'onDraw', context: eventContext });
    // DEV-75：抽牌 / 取牌进手同样是「获得此卡时」的一条途径（开局发牌也走这里，所以标记一开局就在）。
    hooks.push(...cardAcquireHookEvents(s, eventContext));
    // FB-064：这张一出去卡组就见底 → 当场刷新，不留「卡组 0 张、等下次抽牌才洗回来」那个空窗。
    refreshIfNeeded();
  }
  report();
  logRefreshes();
  refreshGiftActives(s, id);
  // 一行「卡组被重新洗切」对应一次刷新；一次抽牌里洗两轮（卡组 2 张 + 弃牌堆 3 张这种）就写两行。
  function logRefreshes() { for (let i = 0; i < refreshes; i++) log(s, t('engine.plain_34'), 'info'); refreshes = 0; }
}
/**
 * 掷骰前的常驻骰子配置：枚数、可用点数池、属性修正。roll() 与 CPU 防御策略共用这一份，
 * 避免 CPU 另写一套骰子数量/点数限定口径。baseDice 是本次掷骰的基础枚数（疾行/奇迹等双骰规则会传 2）。
 */
export function diceProfile(s: GameState, id: string, kind: 'atk' | 'def' | 'evd' | 'move' | 'none', method: string = kind, baseDice = 1) {
  // FB-021：按投掷场合结算常驻骰子修正；点数限定生效后只能投出勾选的点数。
  const purpose = kind === 'move' ? t('engine.dice_purpose.move') : kind === 'atk' ? t('engine.dice_purpose.attack') : kind === 'def' ? t('engine.dice_purpose.defend') : kind === 'evd' ? t('engine.dice_purpose.evade') : method === 'recover' ? t('engine.dice_purpose.revive') : method === 'script' ? t('engine.dice_purpose.card_effect') : t('engine.dice_purpose.panel');
  const roller = unit(s, id);
  // 2026-12-09：骰子数量增加与倍率合并成「骰子数量」一项——每条修正自带运算（＋ − × ÷ % 下限 上限），
  // 按「加减→乘除→下限→上限→取余」合并在掷骰基础枚数之上（statRules.effectiveStat，2026-12-31 起
  // 取余排在上限之后）；最终仍夹 1–12 枚并四舍五入。
  const diceAdjustments = passiveAdjustments(s, roller, 'diceCount', purpose);
  const faces = Math.max(1, Math.min(12, Math.round(effectiveStat(baseDice, diceAdjustments))));
  const mask = passiveModifier(s, roller, 'diceFaces', purpose);
  const selected = mask >= 1 && mask <= 63 ? [1, 2, 3, 4, 5, 6].filter(face => (mask & (1 << (face - 1))) !== 0) : [];
  // 掩码无效/为空时回退 1–6；roll() 与 CPU 策略共用这一份，不能把空池交给分布计算。
  const pool = selected.length ? selected : [1, 2, 3, 4, 5, 6];
  const modifier = kind === 'none' ? 0 : kind === 'move' ? Number(stat(s, id, kind)) : asNumber(stat(s, id, kind));
  return { faces, pool, modifier };
}
export function roll(s: GameState, id: string, kind: 'atk' | 'def' | 'evd' | 'move' | 'none', hooks: HookEvent[], dice = 1, target = id, method: string = kind) {
  const { faces, pool, modifier } = diceProfile(s, id, kind, method, dice);
  const throwFace = () => pool[integer(s, 0, pool.length - 1)];
  const raw = Array.from({ length: faces }, throwFace).reduce((a, b) => a + b, 0);
  const value = raw + modifier;
  const result = value === Infinity ? value : bounded(value, 1);
  hooks.push({ hook: 'onEffectRoll', context: context(s, id, target, raw, {
    eventTarget: kind === 'atk' || kind === 'def' || kind === 'evd' ? target : '',
    eventMethod: method, eventDiceCount: faces, eventRollTotal: storeNumber(result),
  }) });
  return { raw, result, modifier, dice: faces };
}
export function healHp(s: GameState, id: string, amount: number, origin?: string) {
  const target = unit(s, id);
  const hp = asNumber(target.hp);
  if (hp <= 0 || hp === Infinity) return;
  const missing = Math.max(0, Number(stat(s, id, 'maxHp')) - hp);
  const restored = bounded(amount, 0, missing);
  target.hp = hp + restored;
  if (restored > 0) log(s, t('engine.log.recovered_hp', { unit: unitName(s, id), amount: restored }), 'hp', { player: id, presentation: { type: 'resource', actor: id, resource: 'hp', delta: restored, ...(origin && { source: origin }) } });
}

export function changeHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[], origin?: string) {
  adjustHp(s, id, amount, source, hooks, false, false, origin);
}

export function damageHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[], combat = false, origin?: string) {
  // FB-131：结算前先过一遍常驻「伤害调整」——来源那侧的「造成的伤害」＋承受那侧的「受到的伤害」，
  // 各按方向与范围勾选收；两侧都没收时 amount 原样通过（旧作品连一趟收集都不多跑）。
  // 合并顺序、上下限与「负数按 0」在 damageRules.effectiveDamage 里做；下面 bounded()
  // （截断、±100 万）与无穷档照旧是原口径。战斗、语句、场地与格子伤害全走这一颗，落点只此一处。
  const adjusted = amount === Infinity ? Infinity : damageAdjusted(s, id, source, amount, combat);
  const hpDelta = adjusted === Infinity ? -Infinity : -bounded(adjusted);
  // DEV-289：「0 点伤害」——一笔伤害最终落在 0 上（被修正到 0、负数收口、不足 1 截断，或从一开始就是 0）
  // 就算「造成了 0 点伤害」，照发伤害事件（日志「受到 0 点伤害」＋ onDamage 数值 0），HP 一点不掉。
  // 闪避成功不在这里：它「根本不产生伤害」，战斗那侧基础为 0 时压根不调 damageHp（双方的伤害调整也不参与），
  // 所以能落到这一颗的 0 都是真「0 点伤害」。防御基础恒 ≥1，被调整压到 0 才走 zeroDamage。
  const zeroDamage = hpDelta === 0;
  adjustHp(s, id, hpDelta, source, hooks, true, combat, origin, zeroDamage);
}

export function damageAdjusted(s: GameState, id: string, source: string, amount: number, combat: boolean): number {
  const items: DamageAdjustment[] = [];
  // 来源那侧：没有来源（或来源已不在状态里）的那笔不参与调整——damageHp 的旧口径本来也只在 KO 分支才读来源，
  // 这里照同样的容忍，免得一笔来源为空的伤害（比如手牌触发记录里那种）被带崩。承受那侧照旧要读
  // （adjustHp 自己也要用它），收件人口径与现成常驻规则一致。
  if (source && (s.players.some(p => p.id === source) || s.npcs.some(n => n.id === source) || followersOf(s).some(f => f.id === source))) items.push(...damageAdjustments(s, source, combat, 'dealt'));
  items.push(...damageAdjustments(s, id, combat, 'received'));
  return items.length ? effectiveDamage(amount, items) : amount;
}

function adjustHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[], damage: boolean, combat: boolean, origin?: string, zeroDamage = false) {
  const p = unit(s, id);
  const before = asNumber(p.hp);
  if (before <= 0) return;
  const result = addNumbers(before, amount);
  p.hp = storeResource(result, t('common.stat.hp'));
  const after = asNumber(p.hp);
  // DEV-289：zeroDamage＝这笔伤害落在 0 上（damageHp 传入），照「0 点伤害」发事件——
  // 日志「受到 0 点伤害」、onDamage 数值 0、resource 演出 delta 0；HP 不变，after > 0 直接返回不进 KO。
  if (damage && (after < before || zeroDamage)) {
    const loss = storeNumber(before - after);
    // FB-033 复验返工：以前来源在正文里还要再写一遍（「受到 N 点伤害（卡片「X」）」），
    // 现在统一交给日志下面的来源胶囊，正文只留事件本身，同一条日志不再出现两次来源。
    // presentation.source 照旧下发（弹窗与胶囊都读它），旧存档与旧回放读不到胶囊也只是没有那一行。
    log(s, t('engine.log.damage_taken', { unit: unitName(s, id), amount: displayValue(loss) }), 'hp', { player: id, presentation: { type: 'resource', actor: id, resource: 'hp', delta: after - before, ...(origin && { source: origin }) } });
    hooks.push({ hook: 'onDamage', context: context(s, id, source, loss, { eventActor: source, eventTarget: id, eventHp: p.hp }) });
  } else if (!damage && after !== before) {
    const difference = displayValue(storeNumber(Math.abs(after - before)));
    log(s, t('engine.log.hp_changed', { unit: unitName(s, id), direction: t(after > before ? 'engine.log.hp_direction_increase' : 'engine.log.hp_direction_decrease'), amount: difference }), 'hp', { player: id, presentation: { type: 'resource', actor: id, resource: 'hp', delta: after - before, ...(origin && { source: origin }) } });
  }
  if (after > 0) return;
  if ('ko' in p) { p.ko = true; p.recovery = stat(s, id, 'rec'); }
  // FB-138：没勾「可复活」的随从倒下即移除——实例标 removed（徽标隐藏、「获取随从」不再返回它），
  // 本体留到章节结束或下一次获得时再清：战斗收尾与日志里可能还按它的 ID 查名字，当场删掉会把那些读点打空。
  // 真人 2026-12-14 追加：**可交换**的随从是例外——它即使没勾可复活也不移出，保持倒下的状态
  // （交换是扇双向门：移除了就再也换不回来；倒下的它照旧可被「复活」节点救回、也可再交换）。
  if (isFollowerInstance(p) && !p.revive && !p.swap && !p.removed) p.removed = true;
  log(s, t('engine.log.knocked_out', { unit: unitName(s, id) }), 'battle', { presentation: { type: 'ko', actor: id } });
  if (combat && source !== id) {
    const winnerUnit = unit(s, source);
    // FB-138：胜者是随从——星星与胜利数转移给它的主人（随从自己没有星星、没有胜利数）。
    const winner = isFollowerInstance(winnerUnit) ? s.players.find(p => p.follower?.id === winnerUnit.id) ?? winnerUnit : winnerUnit;
    const stars = 'stars' in p ? asNumber(p.stars) : 0;
    const stolen = 'ko' in p && 'stars' in p ? Math.floor(stars / 2) : stars;
    // DEV-290：击倒抢星那两笔也登记「玩家星星变化时」（输家掉星与赢家抢星各响一次）。
    if ('stars' in p) changeStars(p, -stolen, s, undefined, hooks);
    if (stolen) changeStars(winner, stolen, s, undefined, hooks);
    const wins = 'ko' in p ? 2 : p.boss ? 3 : s.battle?.bonusWin ? 2 : 1;
    if ('wins' in winner) winner.wins = bounded(winner.wins + wins);
    log(s, t('engine.log.won_stars_and_wins', { unit: unitName(s, source), stars: displayValue(storeNumber(stolen)), wins }), 'battle');
  }
  if (!('ko' in p) && p.boss) { s.bossActive = false; s.bossDefeated = true; log(s, t('engine.log.boss_cleared_panel_restored')); }
  hooks.push({ hook: 'onKO', context: context(s, id, source, 0, { eventActor: source, eventTarget: id, eventHp: p.hp }) });
}
export function reconcileMaxHp(s: GameState, target: Unit, previousMax: number) {
  const currentMax = Number(stat(s, target.id, 'maxHp'));
  const hp = asNumber(target.hp);
  if (currentMax < previousMax && hp !== Infinity) {
    // Keep any HP already gained beyond the old maximum.
    target.hp = Math.min(hp, currentMax + Math.max(0, hp - previousMax));
  }
}

export function removeDisabled(s: GameState, sourceId: string) {
  const units: Unit[] = [...s.players, ...s.npcs, ...followersOf(s)];
  const previousMax = units.map(p => Number(stat(s, p.id, 'maxHp')));
  if (!s.disabled.includes(sourceId)) s.disabled.push(sourceId);
  s.deck = s.deck.filter(c => c.definitionId !== sourceId);
  s.discard = s.discard.filter(c => c.definitionId !== sourceId);
  for (const [index, p] of units.entries()) {
    p.statuses = p.statuses.filter(v => v.sourceId !== sourceId);
    if ('hand' in p) p.hand = p.hand.filter(c => c.definitionId !== sourceId);
    reconcileMaxHp(s, p, previousMax[index]);
  }
  s.traps = s.traps.filter(t => t.card.definitionId !== sourceId);
  s.banners = s.banners.filter(t => t.card.definitionId !== sourceId);
  // FB-143：场地卡失效时场上场地一并撤掉。
  if (s.field && s.field.card.definitionId === sourceId) s.field = undefined;
  if (s.reserves) {
    // FB-054：一件作品结束时，它自己携带的卡内储备实例一并清掉——卡片与角色同一条口径。
    const removed = new Set([sourceId, ...inlineReservesOf(s.catalog.cards[sourceId] ?? s.catalog.characters[sourceId]).map(reserve => reserve.id)]);
    s.reserves = s.reserves.filter(effect => !removed.has(effect.definitionId));
  }
  // DEV-246：整件作品移出游戏时，绑在它身上（手牌里那张卡）的礼物卡主动效果实例一并清掉——跟着卡走。
  for (const p of s.players) refreshGiftActives(s, p.id);
}
export function grantActive(s: GameState, owner: string, def: ActiveDefinition, source: ActiveInstance['source']): ActiveInstance {
  const inst: ActiveInstance = { id: uid(s, 'active-'), definitionId: def.id, owner, source, uses: def.maxUses === 'infinite' ? 1 : def.maxUses, cooldownRemaining: initialCooldown(def), usable: true };
  (s.actives ??= []).push(inst);
  return inst;
}
export function removeFollowerActives(s: GameState, followerId: string) {
  s.actives = (s.actives ?? []).filter(active => active.owner !== followerId);
}
/** 随从角色的主动效果随当前角色同步；保留已存在实例的次数与冷却，只补发或删除变化那一档。 */
export function refreshFollowerActives(s: GameState, ownerId: string) {
  const p = s.players.find(player => player.id === ownerId);
  const follower = p?.follower;
  if (!p || !follower) return;
  const definition = s.catalog.characters[follower.characterId];
  const wanted = follower.removed ? [] : activeDefsFor(s.catalog, definition);
  s.actives = (s.actives ?? []).filter(active => active.owner !== follower.id || wanted.some(def => def.id === active.definitionId));
  for (const def of wanted) {
    const existing = s.actives.find(active => active.owner === follower.id && active.definitionId === def.id && active.source.kind === 'character');
    if (existing) existing.source = { kind: 'character', sourceId: follower.characterId };
    else grantActive(s, follower.id, def, { kind: 'character', sourceId: follower.characterId });
  }
}
export function refreshGiftActives(s: GameState, ownerId: string) {
  const p = s.players.find(p => p.id === ownerId); if (!p) return;
  s.actives ??= [];
  // DEV-245：按（礼物卡实例 uid × definitionId）幂等重同步——先把这一席手上每张礼物卡当前该有的
  // 主动效果收齐成快照，再滤掉多余实例、补发缺的；已存在的实例认下来（次数／冷却不重置）。
  // 移动期间引擎会反复刷新，幂等之后就不会再多发或漏发；删除也只动这一席自己的实例（别席的归别席那次刷新管）。
  const wanted = new Map<string, { defId: string; actives: ActiveDefinition[] }>();
  for (const card of p.hand) {
    const def = s.catalog.cards[card.definitionId];
    if (!def || def.cardType !== 'gift') continue;
    wanted.set(card.uid, { defId: def.id, actives: activeDefsFor(s.catalog, def) });
  }
  s.actives = s.actives.filter(a => {
    if (a.source.kind !== 'gift') return true;
    if (a.owner !== ownerId) return true;
    const entry = wanted.get(a.source.sourceUid ?? '');
    return !!entry && entry.actives.some(ad => ad.id === a.definitionId);
  });
  for (const [uid, entry] of wanted) {
    for (const ad of entry.actives) {
      const existing = s.actives.find(a => a.definitionId === ad.id && a.source.sourceUid === uid);
      if (existing) existing.owner = ownerId;
      else grantActive(s, ownerId, ad, { kind: 'gift', sourceId: entry.defId, sourceUid: uid });
    }
  }
}
export function tickActives(s: GameState, scope: 'turn' | 'round') {
  for (const inst of s.actives ?? []) {
    const realDef = findActiveDefinition(s.catalog, inst.definitionId);
    if (!realDef || realDef.cooldownUnit !== scope || realDef.cooldownAmount === 'infinite') continue;
    if (isUsesFull(realDef, inst)) { inst.cooldownRemaining = realDef.cooldownAmount; continue; }
    inst.cooldownRemaining--;
    if (inst.cooldownRemaining <= 0) { inst.uses++; inst.cooldownRemaining = realDef.cooldownAmount; }
  }
}
export function expire(s: GameState, scope: 'turn' | 'chapter' | 'battle', id?: string) {
  for (const p of [...s.players, ...s.npcs, ...followersOf(s)] as Unit[]) {
    const previousMax = Number(stat(s, p.id, 'maxHp'));
    p.statuses = p.statuses.filter(v => v.unit !== scope || (scope === 'turn' && p.id !== id) || --v.remaining > 0);
    reconcileMaxHp(s, p, previousMax);
  }
  if (scope === 'turn') {
    expireReserves(s, 'turn', id);
    expireReserves(s, 'eachTurn');
    tickActives(s, 'turn');
  }
}

export function expireReserves(s: GameState, scope: 'turn' | 'chapter' | 'battle' | 'eachTurn', id?: string) {
  if (!s.reserves) return;
  const expired: ReserveInstance[] = [];
  s.reserves = s.reserves.filter(effect => {
    const definition = findReserve(s.catalog, effect.definitionId);
    if (!definition) return false;
    if (effect.remaining === 'permanent' || definition.unit !== scope) return true;
    if (scope === 'turn' && definition.kind !== 'global' && effect.owner !== id && !s.npcs.some(npc => npc.id === effect.owner)) return true;
    if (scope === 'chapter') {
      // 旧存档无法还原获得时机，从续局时的当前席位重新起算。
      effect.chapterTick ??= nextChapterReserveTick(s);
      if (effect.chapterTick.player !== id || s.chapter < effect.chapterTick.chapter) return true;
      effect.chapterTick.chapter = s.chapter + 1;
    }
    effect.remaining = Number(effect.remaining) - 1;
    if (effect.remaining > 0) return true;
    expired.push(effect);
    return false;
  });
  // FB-022：持续时间自然到期也用储备效果弹窗提示玩家。
  for (const effect of expired) {
    const definition = findReserve(s.catalog, effect.definitionId);
    if (!definition) continue;
    // FB-066：「限时属性调整」那份内部储备到期不弹储备窗，只留这一行日志（口径见 shared/statTuning.ts）。
    log(s, t('engine.log.reserve_duration_expired', { name: definition.name }), 'info', { player: effect.owner, ...(skipsReservePopup(definition.id) ? {} : { presentation: { type: 'reserve', actor: effect.owner, reserveId: definition.id, name: definition.name, action: 'expire' } }) });
  }
}
