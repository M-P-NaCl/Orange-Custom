import { capturePresentation } from '../shared/presentationState';
import { integer, shuffle } from '../shared/random';
import type { CardInstance, Definition, EffectContext, EffectNumber, EventData, GameState, Hook, Npc, PassiveStat, Player, ReserveInstance, Stat, UnitCombat } from '../shared/types';
import { DEFAULT_CARD_USES, DEFAULT_HAND_KEEP } from '../shared/types';
import { addNumbers, asNumber, displayValue, isInfinite, storeNumber } from '../shared/effectValues';
import { contentWorkLabel } from '../shared/labels';
import { BLANK_HYPER_ID } from '../shared/blankHyper';
import { t } from '../shared/text';
import { findReserve } from './reserves';
import { inlineReservesOf } from '../shared/inlineReserves';
import { evaluatePassiveCardRules, evaluatePassiveModifier, evaluatePassiveStatFixes } from './effects';
import { emptyCardPassiveRules, type CardPassiveRules } from '../shared/cardUseRules';
// FB-058：「属性固定」的清单与夹取口径在 shared/statFixes.ts，helpers.stat() 与判定层共用一份。
import { emptyStatFixes, pinnedStatValue, type StatFixes } from '../shared/statFixes';

export interface HookEvent { hook: Hook; context: EffectContext }
export const bounded = (n: number, min = 0, max = 1_000_000) => Math.max(min, Math.min(max, Math.trunc(n)));
const ALLOW_INFINITE_HP_AND_STARS: boolean = false;
function storeResource(result: number, label: string): EffectNumber {
  if (result !== Infinity) return bounded(result);
  if (!ALLOW_INFINITE_HP_AND_STARS) throw new Error(t('engine.error.resource_infinite', { label }));
  return storeNumber(result);
}
export function changeStars(target: Player | Npc, amount: number, state?: GameState, origin?: string) {
  const before = asNumber(target.stars);
  target.stars = storeResource(addNumbers(asNumber(target.stars), amount), t('common.stat.stars'));
  const delta = asNumber(target.stars) - before;
  if (state && delta) log(state, t('engine.log.stars_change', { unit: unitName(state, target.id), delta: `${delta > 0 ? '+' : ''}${delta}` }), 'info', { presentation: { type: 'resource', actor: target.id, resource: 'stars', delta, ...(origin && { source: origin }) } });
}
export function moveUnit(s: GameState, target: Player, destination: string, method: 'walk' | 'warp' = 'walk') {
  const from = target.position;
  target.position = destination;
  if (from !== destination) log(s, t('engine.log.move_to', { name: target.name, method: t(method === 'warp' ? 'engine.log.move_method_warp' : 'engine.log.move_method_walk'), destination }), 'info', {
    presentation: { type: 'move', actor: target.id, path: [from, destination], method },
  });
}
export function normalizeSavedResources(target: Player | Npc) {
  // FB-020：旧存档的玩家只有 usedCard 布尔，续局前换算成新版每回合计数字段。
  const legacy = target as Player & { usedCard?: boolean; cardsPlayed?: number };
  if (typeof legacy.cardsPlayed !== 'number') legacy.cardsPlayed = legacy.usedCard ? 1 : 0;
  if (ALLOW_INFINITE_HP_AND_STARS) return;
  if (isInfinite(target.hp)) target.hp = bounded(asNumber(target.hp));
  if (isInfinite(target.stars)) target.stars = bounded(asNumber(target.stars));
}
export function uid(s: GameState, prefix = 'i') { return `${prefix}${s.nextId++}`; }
export function player(s: GameState, id: string): Player { const p = s.players.find(p => p.id === id); if (!p) throw new Error(t('engine.error.player_missing', { id })); return p; }
export function unit(s: GameState, id: string): Player | Npc { const p = s.players.find(p => p.id === id) ?? s.npcs.find(p => p.id === id); if (!p) throw new Error(t('engine.error.unit_missing', { id })); return p; }
export function unitName(s: GameState, id: string) { const p = unit(s, id); return 'name' in p ? p.name : s.catalog.characters[p.characterId].name; }
/**
 * 一个常驻来源：作品定义、它挂在谁身上（收件人口径要用）、生效层数与储备实例。
 * FB-056 起「属性修正」与「使用卡片限制 / 使用费用修正」两条查询共用这一份遍历，
 * 顺序一字未动（角色 → 在场真人手里那张 GIFT → 野怪 / Boss → 横幅 → 储备效果层），
 * 「以最后结算到的一个为准」这类口径才不会随重构漂移。
 */
interface PassiveSource { source: Definition | undefined; owner: string; layers: number; reserveInstanceId?: string }
function passiveSources(s: GameState, recipient: Player | Npc): PassiveSource[] {
  const found: PassiveSource[] = [];
  for (const owner of s.players) {
    found.push({ source: s.catalog.characters[owner.characterId], owner: owner.id, layers: 1 });
    for (const item of owner.hand) {
      const card = s.catalog.cards[item.definitionId];
      if (card?.cardType === 'gift') found.push({ source: card, owner: owner.id, layers: 1 });
    }
  }
  for (const npc of s.npcs) {
    if (npc.id === recipient.id || s.battle?.attacker === npc.id || s.battle?.defender === npc.id) {
      found.push({ source: s.catalog.characters[npc.characterId], owner: npc.id, layers: 1 });
    }
  }
  for (const banner of s.banners) found.push({ source: s.catalog.cards[banner.card.definitionId], owner: banner.owner, layers: 1 });
  for (const effect of s.reserves ?? []) found.push({ source: findReserve(s.catalog, effect.definitionId), owner: effect.owner, layers: effect.layers, reserveInstanceId: effect.id });
  return found;
}

function passiveModifier(s: GameState, recipient: Player | Npc, key: PassiveStat, purpose?: string) {
  // FB-021：骰子类常驻修正语义不同——数量累加、倍率相乘、点数限定「以最后结算到的一个为准」。
  const merge = (total: number, value: number, layers: number) => key === 'diceFaces'
    ? (value > 0 ? value : total)
    : key === 'diceMultiply' ? (value >= 1 ? total * Math.min(12, Math.floor(value)) : total) : total + layers * value;
  let total = key === 'diceMultiply' ? 1 : 0;
  for (const { source, owner, layers, reserveInstanceId } of passiveSources(s, recipient)) {
    if (!source || (!source.passiveEffect && !source.passive?.[key]) || s.disabled.includes(source.id)) continue;
    if (source.passiveEffect) {
      total = merge(total, evaluatePassiveModifier(s, source.id, source.passiveEffect,
        { ...context(s, owner), reserveInstanceId }, key, recipient.id, 'seat' in recipient, purpose), layers);
      continue;
    }
    const target = source.passiveTarget;
    const applies = !target || target.kind === 'self' ? owner === recipient.id
      : 'seat' in recipient && (target.kind === 'all' || target.seat === recipient.seat + 1);
    if (applies) total = merge(total, source.passive?.[key] ?? 0, layers);
  }
  return total;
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
  for (const { source, owner } of passiveSources(s, recipient)) {
    if (!source?.passiveEffect || s.disabled.includes(source.id)) continue;
    const rules = evaluatePassiveCardRules(s, source.id, source.passiveEffect, { ...context(s, owner) }, recipient.id, 'seat' in recipient);
    for (const rule of rules.restrictions) if (!rule.sourceName) { rule.sourceName = source.name; rule.sourceId = source.id; }
    for (const item of rules.adjustments) if (!item.sourceName) { item.sourceName = source.name; item.sourceId = source.id; }
    all.restrictions.push(...rules.restrictions);
    all.adjustments.push(...rules.adjustments);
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
  for (const { source, owner } of passiveSources(s, recipient)) {
    if (!source?.passiveEffect || s.disabled.includes(source.id)) continue;
    Object.assign(all, evaluatePassiveStatFixes(s, source.id, source.passiveEffect, { ...context(s, owner) }, recipient.id, 'seat' in recipient));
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
  // 一条都不用改：生命上限 / 恢复至少 1、手牌上限至少留一张、可用卡片次数 0..64、攻防躲 −100 万..9，
  // 固定不会绕过它们。「以最晚的一个为准」在收集期就定了（effects.ts 后写覆盖前写）。
  // 只在 includePassive 时参与：常驻图里的属性查询读的是「固定之前」的值，与下面那句同一条防递归口径。
  const fixable = key === 'atk' || key === 'def' || key === 'evd' || key === 'rec' || key === 'move' || key === 'handKeep' || key === 'cardUses';
  let base: EffectNumber = fixable ? c[key as 'atk' | 'def' | 'evd' | 'rec'] ?? 0 : 0;
  if (key === 'handKeep') base = typeof c.handKeep === 'number' ? c.handKeep : DEFAULT_HAND_KEEP;
  if (key === 'cardUses') base = typeof c.cardUses === 'number' ? c.cardUses : DEFAULT_CARD_USES;
  if (key === 'move') base = 0;
  let modifier = p.statuses.filter(v => v.stat === key && !s.disabled.includes(v.sourceId)).reduce((n, v) => n + v.amount, 0);
  if (includePassive && fixable) {
    modifier += passiveModifier(s, p, key);
    // FB-058：只有真的钉了这一项才改写合计（没钉时 pinnedStatValue 给 undefined，绝不能拿合计当固定值）。
    const pinned = pinnedStatValue(passiveStatFixes(s, p.id), key);
    if (pinned !== undefined && Number.isFinite(asNumber(base))) modifier = pinned - asNumber(base);
  }
  if (key === 'maxHp') return bounded(c.hp + modifier, 1);
  // 手牌上限 = 回合结束时可保留的张数（不是同时持有的容量）：角色属性加上状态与常驻修正，至少保留一张。旧作品缺字段时按默认三张结算。
  if (key === 'handKeep') return bounded(asNumber(base) + modifier, 1);
  // FB-020：每回合移动前可用卡次数 = 角色属性 + 状态/常驻修正，最少 0（禁用出卡）最多 64。旧作品缺字段时按默认一次结算。
  if (key === 'cardUses') return bounded(asNumber(base) + modifier, 0, 64);
  if (key === 'atk' || key === 'def' || key === 'evd' || key === 'rec') {
    const value = addNumbers(asNumber(base), modifier);
    return Number.isFinite(value) ? (key === 'rec' ? bounded(value, 1) : bounded(value, -1_000_000, 9)) : storeNumber(value);
  }
  if (key === 'move') return modifier;
  if (key === 'handSize') return 'hand' in p ? p.hand.length : 0;
  if (key === 'position') return 'position' in p ? p.position : '';
  if (key === 'level') return 'level' in p ? p.level : 1;
  if (key === 'wins') return 'wins' in p ? p.wins : 0;
  return p[key as 'hp' | 'stars'];
}
export function log(s: GameState, text: string, kind: import('../shared/types').GameEvent['kind'] = 'info', extra: Partial<import('../shared/types').GameEvent> = {}) {
  s.events.push({ seq: s.nextId++, chapter: s.chapter, text, kind, ...extra, ...(s.capturePresentation && { snapshot: capturePresentation(s, id => combatDisplay(s, id)) }) });
  if (s.events.length > 300) s.events.splice(0, s.events.length - 300);
}
export function context(s: GameState, id: string, target = id, amount: EffectNumber = 0, event?: EventData): EffectContext {
  return {
    self: id, target, eventPlayer: id, amount, panel: s.players.find(p => p.id === id)?.position ?? '',
    ...(event && { event }), ...(s.battle && { battleParticipants: [s.battle.attacker, s.battle.defender] }),
  };
}
export function cardEvent(card: CardInstance) {
  return { eventCard: card.definitionId, eventCardUid: card.uid };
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
  s.discard.push(card.blank ? { uid: card.uid, definitionId: BLANK_HYPER_ID, blank: true } : card);
}
/**
 * 弃牌演出。使用卡片与触发陷阱的弃牌由各自的出卡演出呈现，不走这里；
 * 与抽牌一样是暗牌：只公布张数，不公布弃掉了哪张卡（视图里也只有弃牌堆的张数）。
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
  const definition = s.catalog.cards[sourceId] ?? s.catalog.characters[sourceId] ?? s.catalog.maps[sourceId] ?? findReserve(s.catalog, sourceId);
  if (!definition) return undefined;
  return `${contentWorkLabel(definition)}「${definition.name}」`;
}
export function drawCards(s: GameState, id: string, count: number, mode: 'draw' | 'take', hooks: HookEvent[], actor = id, origin?: string) {
  const p = player(s, id);
  let drawn = 0;
  const report = () => { if (drawn) log(s, t('engine.log.draw_cards', { name: p.name, count: drawn }), 'card', { presentation: { type: 'draw', actor: id, count: drawn, ...(origin && { source: origin }) } }); };
  for (let i = 0; i < bounded(count, 0, 256); i++) {
    if (p.hand.length >= 256) throw new Error(t('engine.error.hand_overflow'));
    if (!s.deck.length) { s.deck = shuffle(s, s.discard.filter(c => !s.disabled.includes(c.definitionId))); s.discard = []; }
    const card = s.deck.shift(); if (!card) { report(); return; }
    if (card.blank) card.definitionId = s.catalog.characters[p.characterId].hyperId!;
    if (s.disabled.includes(card.definitionId)) continue;
    p.hand.push(card);
    drawn++;
    const eventContext = context(s, p.id, p.id, 0, { ...cardEvent(card), eventActor: actor, eventTarget: p.id, eventMethod: mode });
    if (mode === 'draw') hooks.push({ hook: 'onDraw', context: eventContext });
    hooks.push({ hook: 'onTake', context: eventContext });
  }
  report();
}
export function roll(s: GameState, id: string, kind: 'atk' | 'def' | 'evd' | 'move' | 'none', hooks: HookEvent[], dice = 1, target = id, method: string = kind) {
  // FB-021：按投掷场合结算常驻骰子修正；点数限定生效后只能投出勾选的点数。
  const purpose = kind === 'move' ? t('engine.dice_purpose.move') : kind === 'atk' ? t('engine.dice_purpose.attack') : kind === 'def' ? t('engine.dice_purpose.defend') : kind === 'evd' ? t('engine.dice_purpose.evade') : method === 'recover' ? t('engine.dice_purpose.revive') : method === 'script' ? t('engine.dice_purpose.card_effect') : t('engine.dice_purpose.panel');
  const roller = unit(s, id);
  const faces = Math.max(1, Math.min(12, Math.round((dice + passiveModifier(s, roller, 'diceCount', purpose)) * Math.max(1, passiveModifier(s, roller, 'diceMultiply', purpose)))));
  const mask = passiveModifier(s, roller, 'diceFaces', purpose);
  const pool = mask >= 1 && mask <= 63 ? [1, 2, 3, 4, 5, 6].filter(face => (mask & (1 << (face - 1))) !== 0) : [];
  const throwFace = () => pool.length ? pool[integer(s, 0, pool.length - 1)] : integer(s, 1, 6);
  const raw = Array.from({ length: faces }, throwFace).reduce((a, b) => a + b, 0);
  const modifier = kind === 'none' ? 0 : kind === 'move' ? Number(stat(s, id, kind)) : asNumber(stat(s, id, kind));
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
  adjustHp(s, id, amount === Infinity ? -Infinity : -bounded(amount), source, hooks, true, combat, origin);
}

function adjustHp(s: GameState, id: string, amount: number, source: string, hooks: HookEvent[], damage: boolean, combat: boolean, origin?: string) {
  const p = unit(s, id);
  const before = asNumber(p.hp);
  if (before <= 0) return;
  const result = addNumbers(before, amount);
  p.hp = storeResource(result, t('common.stat.hp'));
  const after = asNumber(p.hp);
  if (damage && after < before) {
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
  log(s, t('engine.log.knocked_out', { unit: unitName(s, id) }), 'battle', { presentation: { type: 'ko', actor: id } });
  if (combat && source !== id) {
    const winner = unit(s, source);
    const stars = asNumber(p.stars);
    const stolen = 'ko' in p ? Math.floor(stars / 2) : stars;
    changeStars(p, -stolen, s);
    changeStars(winner, stolen, s);
    const wins = 'ko' in p ? 2 : p.boss ? 3 : s.battle?.bonusWin ? 2 : 1;
    if ('wins' in winner) winner.wins = bounded(winner.wins + wins);
    log(s, t('engine.log.won_stars_and_wins', { unit: unitName(s, source), stars: displayValue(storeNumber(stolen)), wins }), 'battle');
  }
  if (!('ko' in p) && p.boss) { s.bossActive = false; s.bossDefeated = true; log(s, t('engine.log.boss_cleared_panel_restored')); }
  hooks.push({ hook: 'onKO', context: context(s, id, source, 0, { eventActor: source, eventTarget: id, eventHp: p.hp }) });
}
export function reconcileMaxHp(s: GameState, target: Player | Npc, previousMax: number) {
  const currentMax = Number(stat(s, target.id, 'maxHp'));
  const hp = asNumber(target.hp);
  if (currentMax < previousMax && hp !== Infinity) {
    // Keep any HP already gained beyond the old maximum.
    target.hp = Math.min(hp, currentMax + Math.max(0, hp - previousMax));
  }
}

export function removeDisabled(s: GameState, sourceId: string) {
  const units = [...s.players, ...s.npcs];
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
  if (s.reserves) {
    // FB-054：一件作品结束时，它自己携带的卡内储备实例一并清掉——卡片与角色同一条口径。
    const removed = new Set([sourceId, ...inlineReservesOf(s.catalog.cards[sourceId] ?? s.catalog.characters[sourceId]).map(reserve => reserve.id)]);
    s.reserves = s.reserves.filter(effect => !removed.has(effect.definitionId));
  }
}
export function expire(s: GameState, scope: 'turn' | 'chapter' | 'battle', id?: string) {
  for (const p of [...s.players, ...s.npcs]) {
    const previousMax = Number(stat(s, p.id, 'maxHp'));
    p.statuses = p.statuses.filter(v => v.unit !== scope || (scope === 'turn' && p.id !== id) || --v.remaining > 0);
    reconcileMaxHp(s, p, previousMax);
  }
  if (scope !== 'battle') expireReserves(s, scope, id);
}

export function expireReserves(s: GameState, scope: 'turn' | 'chapter' | 'battle', id?: string) {
  if (!s.reserves) return;
  const expired: ReserveInstance[] = [];
  s.reserves = s.reserves.filter(effect => {
    const definition = findReserve(s.catalog, effect.definitionId);
    if (!definition) return false;
    if (effect.remaining === 'permanent' || definition.unit !== scope) return true;
    if (scope === 'turn' && effect.owner !== id && !s.npcs.some(npc => npc.id === effect.owner)) return true;
    effect.remaining = Number(effect.remaining) - 1;
    if (effect.remaining > 0) return true;
    expired.push(effect);
    return false;
  });
  // FB-022：持续时间自然到期也用储备效果弹窗提示玩家。
  for (const effect of expired) {
    const definition = findReserve(s.catalog, effect.definitionId);
    if (!definition) continue;
    log(s, t('engine.log.reserve_duration_expired', { name: definition.name }), 'info', { player: effect.owner, presentation: { type: 'reserve', actor: effect.owner, reserveId: definition.id, name: definition.name, action: 'expire' } });
  }
}
