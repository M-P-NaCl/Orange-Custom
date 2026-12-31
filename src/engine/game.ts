import { transformedRegion } from '../shared/regions';
import { projectPresentation } from '../shared/presentationState';
// FB-095 追加（真人 2026-11-23 18:22）：出手次序的读法与「名单按次序排 + turn 换成位次」这一对口径收在
// shared/turnOrder.ts 一处，实时视图与演出快照两边共用，不再各写一遍（各写一遍就会演完才换顺序）。
import { nextChapterReserveTick, orderedRoster, turnOrderOf } from '../shared/turnOrder';
import { t } from '../shared/text';
import { RULE_VERSION, CHOICE_SKIP_VALUE, type Activation, type CardInstance, type EffectContext, type EffectNumber, type Catalog, type GameState, type Hook, type Player, type PlayerCommand, type PlayerSetup, type PlayerView, type Task } from '../shared/types';
import { addNumbers, asNumber, displayValue, storeNumber } from '../shared/effectValues';
import { defaultDeck } from '../shared/sample';
import { unavailableCardIds, validateReferences } from '../shared/content';
import { inlineReservesOf } from '../shared/inlineReserves';
import { integer, random, shuffle } from '../shared/random';
import { PANEL_LABELS } from '../shared/labels';
import { BLANK_HYPER_ID, blankHyperDefinition } from '../shared/blankHyper';
// FB-073（真人 2026-11-13 21:55）：混乱期间手牌换成哪个保留 ID，现在只写在 shared/hiddenCard.ts 一处。
import { HIDDEN_CARD_DEFINITION_ID } from '../shared/hiddenCard';
// FB-076（真人 2026-11-13 22:13）：开局星星数量、开局手牌数量与场地事件覆盖都来自这份「对局设置」，
// 默认值就是这条之前的行为（0 星 / 3 张 / 照地图作品的 events），单人沙盒与测试不传即照默认。
import { DEFAULT_MATCH_SETTINGS, blankHyperCount, isTurboTempo, matchDeckSize, matchStarterAllowed, tempoBossLevel, tempoDrawCount, tempoNormaGoals, tempoNextLevel, tempoRec, tempoStarGain, type MatchSettings } from '../shared/matchSettings';
import { executeEffect } from './effects';
import { activeDefsFor, findActiveDefinition, isUsesFull, visibleActivesForPlayer } from '../shared/active';
import { grantActive, refreshGiftActives, removeFollowerActives, tickActives } from './helpers';
import { chapterEvents } from './fields';
import { activeAvailableTo, bounded, cardAcquireHookEvents, cardEvent, cardPassiveRules, changeStars, combatDisplay, context, damageAdjusted, damageHp, discardCard, drawCards, diceProfile, expire, expireReserves, followerOwnerById, handHolder, healHp, logDiscard, moveUnit, log, player, roll, stat, uid, unit, unitName, type HookEvent } from './helpers';
import { findReserve } from './reserves';
import { cardCostSources, cardUseRestriction, effectiveCardCost, usableInBattle } from '../shared/cardUseRules';
// 动态费用（真人 2026-11-19）：取一张卡**此刻**的基础费用，再过 FB-056 那笔修正。
import { cardBaseCost, usesDynamicCost } from './cardCost';
// 「卡片条件」（真人 2026-12-09）：逐卡评估两条常驻规则各自接的计算子图（true＝满足），判定前套这一道。
import { cardRulesFor } from './cardConditions';

export const STAR_GOALS = [10, 30, 70, 120, 200];
export const WIN_GOALS = [0, 2, 5, 9, 14];
export function recoveryTarget(recovery: EffectNumber) {
  return Math.max(1, Math.min(6, asNumber(recovery)));
}
function signedAttribute(value: EffectNumber) {
  return (asNumber(value) >= 0 ? '+' : '') + displayValue(value);
}
function combatDamage(attack: number, response: number, defending: boolean) {
  return defending ? Math.max(1, addNumbers(attack, -response)) : response > attack ? 0 : attack;
}
export function validateDeck(catalog: Catalog, deck: string[], complete = true, unavailable: readonly string[] = [], size = 10) {
  // FB-089（真人 2026-11-23 10:43）：这一档由房主的「卡组数量」决定（10 或 20），默认仍是 10，
  // 所以单人沙盒、旧房间与既有测试的口径一字未变。
  if (deck.length > size || (complete && deck.length !== size)) throw new Error(t('engine.error_deck_size', { p0: size }));
  const counts = new Map<string, number>();
  for (const id of deck) {
    if (unavailable.includes(id)) throw new Error(t('roomx.5267', { p0: catalog.cards[id].name }));
    // DEV-205：起步卡也进不了普通卡组——它占独立起步槽（validateStarter 单独校验那一张）。
    if (!Object.hasOwn(catalog.cards, id) || catalog.cards[id].hyper || catalog.cards[id].starter) throw new Error(t('engine.error_deck_invalid_card'));
    const c = catalog.cards[id];
    const count = (counts.get(id) ?? 0) + 1;
    if (count > c.maxCopies) throw new Error(t('enginegraph.11142', { p0: c.name, p1: c.maxCopies }));
    counts.set(id, count);
  }
}
/**
 * DEV-205（真人 2026-12-15）：起步槽里那一张的校验（`server/rooms.ts` 的 configure 与这里的 createGame 共用）。
 * 必须存在、必须是勾选了「起步卡」的卡、不能同时是 Hyper、不能是本局失效的作品，并且这一局得真的
 * 允许投（`matchStarterAllowed`：房主没关「允许使用起步卡」且开局手卡数量 > 0）。
 * 没投（undefined）直接过——起步槽是可选的，与卡组牌位无关。
 */
export function validateStarter(catalog: Catalog, starter: string | undefined, unavailable: readonly string[], allowed: boolean) {
  if (!starter) return;
  const card = catalog.cards[starter];
  if (!card || !card.starter || card.hyper) throw new Error(t('engine.error_starter_invalid'));
  if (unavailable.includes(starter)) throw new Error(t('roomx.5267', { p0: card.name }));
  if (!allowed) throw new Error(t('engine.error_starter_not_allowed'));
}
/**
 * FB-070（真人 2026-11-13 12:12）：补位 CPU 的角色清单。
 * 原来四个席位不足时每个补位 CPU 都发目录里第一个玩家角色（`starter.id`），真人因此说「CPU 似乎总是选择同一个角色」。
 * 现在按对局种子随机分配：先避开真人席位已经占用的角色，角色不够用再把整池重洗一遍循环发（内置目录只有一个玩家角色时
 * 自然退化回原样）。这里用的是**独立的** rng 对象，不碰 `s.rng`，所以洗牌、掷骰这些已有种子化局面的结果逐点不变。
 */
export function cpuCharacterRoster(catalog: Catalog, taken: readonly string[], count: number, seed: number): string[] {
  const pool = Object.values(catalog.characters).filter(character => character.role === 'player').map(character => character.id);
  if (!pool.length || count <= 0) return [];
  const rng = { rng: seed >>> 0 };
  let queue = shuffle(rng, pool).filter(id => !taken.includes(id));
  const picks: string[] = [];
  while (picks.length < count) {
    if (!queue.length) queue = shuffle(rng, pool);
    picks.push(queue.shift()!);
  }
  return picks;
}
export function createGame(catalog: Catalog, mapId: string, setups: PlayerSetup[], seed = 42, gameId = 'local', capturePresentation = false, settings: MatchSettings = DEFAULT_MATCH_SETTINGS): GameState {
  const unavailable = unavailableCardIds(catalog);
  validateReferences(catalog, unavailable);
  if (setups.length < 1 || setups.length > 8) throw new Error(t('engine.error_seats_count'));
  const seats = structuredClone(setups);
  if (new Set(seats.map(p => p.id)).size !== seats.length) throw new Error(t('engine.error_player_id_duplicated'));
  const starter = Object.values(catalog.characters).find(c => c.role === 'player')!;
  const roster = cpuCharacterRoster(catalog, seats.map(p => p.characterId), Math.max(0, 4 - seats.length), seed);
  // FB-089：补位 CPU 也按房主这一档凑卡组（20 张那一档凑不满是这套内容本身份数不够，下面硬校验会当场点名）。
  const deckSize = matchDeckSize(settings);
  // DEV-205：这一局能不能投起步卡（房主关了设置、或开局手卡 0 张都不能），下面校验与发牌都读这一份。
  const starterAllowed = matchStarterAllowed(settings);
  let filled = 0;
  while (seats.length < 4) {
    seats.push({ id: `cpu-${seats.length + 1}`, name: `CPU ${seats.length + 1}`, characterId: roster[filled] ?? starter.id, deck: defaultDeck(catalog, unavailable, deckSize), cpu: true });
    filled++;
  }
  const map = catalog.maps[mapId];
  if (!map || !map.spawns[seats.length]) throw new Error(t('enginegraph.11110', { p0: seats.length }));
  for (const setup of seats) { validateDeck(catalog, setup.deck, true, unavailable, deckSize); validateStarter(catalog, setup.starter, unavailable, starterAllowed); if (catalog.characters[setup.characterId]?.role !== 'player') throw new Error(t('engine.error_player_role_missing')); }
  const s: GameState = {
    music: map.music ?? null, capturePresentation, id: gameId, rules: RULE_VERSION, catalog: structuredClone(catalog), mapId, rng: seed >>> 0, chapter: 1, turn: 0,
    players: [], deck: [], discard: [], traps: [], banners: [], npcs: [], disabled: unavailable.flatMap(id => [id, ...inlineReservesOf(catalog.cards[id] ?? catalog.characters[id]).map(reserve => reserve.id)]), memory: {}, events: [], nextId: 1, revision: 0,
    tasks: [], movement: 0, movementSteps: 0, chainSteps: 0, panelOverrides: {}, chapterOverrides: {}, activeFieldEvents: [], bombs: [], pickups: [], bossActive: false, bossDefeated: false, bossScheduled: false, ended: false,
    settings: structuredClone(settings),
    actives: [],
  };
  // 极速（真人 2026-12-31）：所有角色的 REC −1——这份按局克隆的目录当场减量，恢复目标、角色明细与
  // 属性修正读的都是减量后的那份；跟随局走，作品库与房间目录不受影响。下面席位的 `c` 也改读这份。
  if (isTurboTempo(s.settings)) for (const character of Object.values(s.catalog.characters)) character.rec = tempoRec(s.settings, character.rec);
  // FB-076：场地事件的覆盖写进**这份状态自己的地图副本**，`engine/fields.ts` 照旧从
  // `catalog.maps[mapId].events` 读，触发时机、周期与「神秘」抽选项都不必改第二条路。
  // 只有房主明确覆盖过才写（null ＝ 照地图），而且改的是克隆出来的目录，作品库与别人的局不受影响。
  if (s.settings?.fieldEvents) s.catalog.maps[mapId] = { ...s.catalog.maps[mapId], events: [...s.settings.fieldEvents] };
  seats.forEach((setup, seat) => {
    const c = s.catalog.characters[setup.characterId]; const home = map.spawns[seats.length][seat];
    // FB-077（真人 2026-11-13 22:14）：真人席位开局几颗星**不再来自角色属性**，改由 FB-076 那份
    // 「对局设置」统一给（要某个角色开局多一点，走它自己的开局效果）。野怪与 Boss 仍读作品里那份，
    // 那一栏在那两种作品上改名叫「起始持有星星」。
    s.players.push({ id: setup.id, name: setup.name, characterId: c.id, seat, cpu: !!setup.cpu, disconnected: false, hp: c.hp, stars: settings.startStars, wins: 0, level: 1, norma: 'stars', position: home, home, hand: [], statuses: [], ko: false, recovery: c.rec, cardsPlayed: 0, turns: 0 });
    for (const def of activeDefsFor(s.catalog, c)) grantActive(s, setup.id, def, { kind: 'character', sourceId: c.id });
    for (const id of setup.deck) s.deck.push({ uid: uid(s, 'c'), definitionId: id });
    // FB-089：每席往公共牌堆塞几张空白 Hyper 由 `blankHyperCount` 一处算（10 张＝2 张，20 张＝4 张）。
    for (let i = 0; i < blankHyperCount(deckSize); i++) s.deck.push({ uid: uid(s, 'h'), definitionId: BLANK_HYPER_ID, blank: true });
  });
  for (const wildId of map.wildIds) { const c = catalog.characters[wildId]; s.npcs.push({ id: `npc-${wildId}`, characterId: wildId, hp: c.hp, stars: c.stars ?? 0, statuses: [], boss: false, defeats: 0 }); }
  const boss = catalog.characters[map.bossId]; s.npcs.push({ id: 'npc-boss', characterId: boss.id, hp: boss.hp, stars: boss.stars ?? 0, statuses: [], boss: true, defeats: 0 });
  s.deck = shuffle(s, s.deck);
  // FB-076：开局发几张也进「对局设置」（默认仍是 3 张）。发 0 张就不调用 drawCards，
  // 免得日志里冒出一条「获得 0 张卡片」。
  // DEV-205：带起步卡的席位先把起步卡放进起手（占 1 个起始手卡位），其余照旧抽 startHand − 1 张；
  // 没带起步卡的席位一字不动（同一颗种子下的抽牌结果逐点不变）。`seats` 与 `s.players` 同序，下标对得上。
  const hooks: HookEvent[] = [];
  seats.forEach((setup, seat) => {
    const p = s.players[seat];
    if (!setup.starter) { if (settings.startHand > 0) drawCards(s, p.id, settings.startHand, 'draw', hooks); return; }
    const card: CardInstance = { uid: uid(s, 'c'), definitionId: setup.starter };
    p.hand.push(card);
    // DEV-75 同一口径：起步卡进手也是「获得此卡时」的一条途径（礼物卡的音乐也在这条漏斗里换）。
    hooks.push(...cardAcquireHookEvents(s, context(s, p.id, p.id, 0, { ...cardEvent(card), eventActor: p.id, eventTarget: p.id, eventMethod: 'draw' })));
    if (settings.startHand > 1) drawCards(s, p.id, settings.startHand - 1, 'draw', hooks);
    log(s, t('engine.log.starter_placed', { name: p.name, card: s.catalog.cards[setup.starter].name }), 'card', { player: p.id, card: { id: setup.starter, name: s.catalog.cards[setup.starter].name } });
  });
  for (const p of s.players) refreshGiftActives(s, p.id);
  // FB-095（真人 2026-11-23 14:01：「现在游戏开始时玩家顺序与房间中的顺序一致，应当进行打乱」）：
  // 两个讲究：① 抽排在发牌**之后**，同一颗种子下发给每席的牌一张不变，变的只是谁先动手；
  // ② 走一份**独立**的种子流（不占 `s.rng`），所以之后每一次掷骰、抽卡、分叉与虫洞那些随机数逐点不变，
  //    续局、逐帧复现与观战补播都不受影响（FB-070 给补位角色随机用的就是同一份独立流的办法）。
  // 席位编号与席位色照旧跟着 `p.seat`（界面那两处读的是它），所以这不是「换座位」，只是出手次序随机。
  // 开局这一刻抽一份**出手次序**存进 `s.turnOrder`（席位 ID 表，长度永远等于席位数）。
  // 为什么不干脆把 `s.players` 打乱：那份数组是「席位表」，界面与一圈判定按它的下标读席位
  // （`players[s.turn]`、按 `p.seat` 上的席位色与编号、存档里各席的位置），动它会牵到一堆无关的东西；
  // 出手次序本来就该是单独一件事。`s.turn` 仍是 `players` 的下标（所有读它的地方一字未改），只是它现在按 `turnOrder` 走。
  // 旧存档读不到这个字段 → 照席位顺序，行为与从前一字不差（四个版本号都不动）。
  s.turnOrder = shuffle({ rng: (seed ^ 0x9e3779b9) >>> 0 }, s.players.map(player => player.id));
  s.turn = turnSeatAt(s, 0);
  log(s, t('engine.plain_21'));
  s.tasks = [...hooks.map(h => eventTask(h.hook, h.context)), { type: 'chapterStart' }, { type: 'turnStart' }];
  return advance(s);
}
// FB-095（真人 2026-11-23 14:01）：那份出手次序本身的读法（旧存档读不到、或长度跟席位数对不上就退回
// 席位顺序）现在住在 `shared/turnOrder.ts`——下发名单与演出快照必须按同一条排（FB-095 追加口径）。
// 下面两个小函数是**引擎侧**的换算：它们算的是席位表下标，不是界面那份名单里的位次。
/** 出手次序里第 position 位对应 `players` 的哪一席。ID 对不上就当第一席，绝不返回 -1（那样整局会卡死）。 */
function turnSeatAt(s: GameState, position: number) {
  const at = s.players.findIndex(player => player.id === turnOrderOf(s)[position]);
  return at < 0 ? 0 : at;
}
/** 现在这一手排在出手次序的第几位；老局里 ID 合不上就退回 `s.turn` 本身（行为同从前）。 */
function turnPositionOf(s: GameState) {
  const at = turnOrderOf(s).indexOf(s.players[s.turn]?.id ?? '');
  return at < 0 ? s.turn : at;
}
function prepend(s: GameState, ...tasks: Task[]) { s.tasks.unshift(...tasks); }
function hookTask(hook: Hook, id: string, target?: string, amount: EffectNumber = 0): Task { return { type: 'hook', hook, player: id, target, hookAmount: amount }; }
function eventTask(hook: Hook, hookContext: EffectContext): Task { return { type: 'hook', hook, hookContext }; }
function queueHooks(s: GameState, hooks: HookEvent[]) { prepend(s, ...hooks.map(h => eventTask(h.hook, h.context))); }
function choose(s: GameState, actor: string, kind: NonNullable<GameState['pending']>['kind'], label: string, options: { value: string; label: string; primary?: boolean }[]) {
  s.pending = { id: uid(s, 'q'), actor, kind, label, options };
}
export function panelType(s: GameState, panelId: string) {
  if (s.players.some(p => p.home === panelId)) return 'home' as const;
  const base = s.chapterOverrides[panelId] ?? s.panelOverrides[panelId] ?? s.catalog.maps[s.mapId].panels.find(p => p.id === panelId)!.type;
  if (base === 'encounter' && s.bossActive) return 'boss' as const;
  return base;
}
function usableCards(s: GameState, id: string, battle = false) {
  // FB-138：随从替战且共用手牌时候选读主人的手牌（星 / 等级 / 用卡限制全按主人判）。
  const p = handHolder(s, id); if (!p) return [];
  // FB-056：「使用卡片限制」与「使用费用修正」都判在这一个函数里——三个调用点（待机候选、战斗卡候选、
  // 执行前复查）跟着一起生效，界面能不能点也由这份候选列表决定，不会「列表里有、点下去才发现扣不起星」。
  // 「可以在战斗中使用」也判在这里：战斗这一头不再只认 cardType === 'battle'，勾了那条的非战斗卡一起进候选
  // （判定在 shared/cardUseRules.ts 的 usableInBattle，与上面的限制同层）；待机这一头照旧不收战斗卡，
  // 带这条属性的非战斗卡也照常能在待机时打出——它只是多了一个使用场合，卡片类型一字未变。
  const rules = cardPassiveRules(s, id);
  return p.hand.filter(item => {
    const c = s.catalog.cards[item.definitionId];
    if (!c) return false;
    // 动态费用（真人 2026-11-19）：先取这张卡**此刻**的基础费用（接了费用子图就是现算出来的数，
    // 普通卡仍是 `cost` 那格），再过 FB-056 那笔加值与倍率；「使用卡片限制」的费用上下限也按这个基础值判。
    const base = cardBaseCost(s, c, id, item.uid);
    // 「卡片条件」（真人 2026-12-09）：逐卡评估两条规则各自接的计算子图（true＝满足），
    // 判定层只认写上来的 `conditionOk` 标记——「只能」＋条件不命中仍压住这张卡。
    const cardRules = cardRulesFor(s, rules, item, id);
    return !s.disabled.includes(c.id) && p.level >= c.level && asNumber(p.stars) >= effectiveCardCost(base, cardRules)
      && !cardUseRestriction(cardRules, c, base) && (battle ? usableInBattle(c) : c.cardType !== 'battle');
  });
}
function usableActives(s: GameState, id: string, battle = false) {
  const p = handHolder(s, id); if (!p) return [];
  const rules = cardPassiveRules(s, id);
  return (s.actives ?? []).filter(inst => {
    const def = findActiveDefinition(s.catalog, inst.definitionId);
    if (!def || !activeAvailableTo(s, inst, id, battle) || def.activeType !== (battle ? 'battle' : 'normal') || !inst.usable || (!inst.usesInfinite && inst.uses <= 0)) return false;
    return p.level >= def.level && asNumber(p.stars) >= effectiveCardCost(def.cost, rules) && !cardUseRestriction(rules, def as never, def.cost);
  });
}
function activeActivation(s: GameState, id: string, instId: string): Activation {
  const inst = (s.actives ?? []).find(a => a.id === instId);
  const def = inst && findActiveDefinition(s.catalog, inst.definitionId);
  if (!inst || !def) throw new Error(t('engine.error_card_not_in_hand_now'));
  const rules = cardPassiveRules(s, id);
  return { sourceId: def.id, hook: 'onPlay', context: context(s, id, s.battle ? (s.battle.attacker === id ? s.battle.defender : s.battle.attacker) : id), cost: effectiveCardCost(def.cost, rules), activeInstanceId: inst.id };
}
function activation(s: GameState, id: string, cardUid: string): Activation {
  // FB-138：手牌与费用读「持有人」——随从替战且共用手牌时打的是主人手里的那张
  // （扣星 / 等级 / 用卡限制都按主人判），而效果的 context.self 仍是随从（战斗参战方）。
  const holder = handHolder(s, id);
  const card = holder?.hand.find(c => c.uid === cardUid);
  const def = card ? s.catalog.cards[card.definitionId] : undefined;
  if (!card || !def || !holder) throw new Error(t('engine.error_card_not_in_hand_now'));
  // FB-056：实付费用与候选判据同源（effectiveCardCost），扣星在这儿走的就是修正后的数。
  // 动态费用：基础值在这张卡**还没离开手牌**的那一刻算（所以「这张卡」那个参数读得到这一份实例），
  // 之后扣的就是这份数——同一次出牌里不会再变（真人 2026-11-19：算不出来按 0，别把出牌卡死）。
  // 「卡片条件」照同一份实例逐卡评估：条件不满足的那条修正不参与这次扣星。
  return { sourceId: def.id, hook: 'onPlay', context: context(s, id, s.battle ? (s.battle.attacker === id ? s.battle.defender : s.battle.attacker) : id), cost: effectiveCardCost(cardBaseCost(s, def, holder.id, cardUid), cardRulesFor(s, cardPassiveRules(s, holder.id), card, holder.id)), cardUid, discard: true, place: def.cardType === 'trap' ? 'trap' : def.cardType === 'banner' ? 'banner' : def.cardType === 'field' ? 'field' : undefined };
}
function startBattle(s: GameState, attacker: string, defender: string) {
  // FB-138：进攻方可能是随从实例——移动暂停的恢复读「它主人那一格」（随从自己不占格）。
  const attackerSeat = s.players.find(p => p.id === attacker) ?? s.players.find(p => p.follower?.id === attacker);
  const resumeMovement = attackerSeat && ['ice','slide'].includes(panelType(s, attackerSeat.position)) ? s.movement : undefined;
  s.movement = 0;
  // FB-138：随从防守方视同玩家侧——miracle 那笔加成不给「玩家拿随从替战」这一边。
  s.battle = { attacker, defender, choices: {}, revealed: false, strike: 0, resumeMovement, bonusWin: s.activeFieldEvents.includes('miracle') && !s.players.some(p=>p.id===defender) && !s.npcs.find(n=>n.id===defender)?.boss && !followerOwnerById(s, defender) };
  log(s, t('engine.log.battle_start', { attacker: unitName(s, attacker), defender: unitName(s, defender) }), 'battle', { presentation: { type: 'battle', actor: attacker, target: defender, battle: { attacker, defender } } });
  prepend(s, hookTask('beforeBattle', attacker, defender), { type: 'battleCard', player: attacker }, { type: 'battleCard', player: defender }, { type: 'revealCards' }, { type: 'attack' });
}
/**
 * FB-138（真人 2026-12-14「代替玩家进入战斗」）：开战前定夺每一边由谁上场——
 * 玩家那一边的随从「活着、没被移除、配置不是『不代替』、场合勾选命中」才可能替战：
 * 「强制」＝随从直接上；「可选」＝挂一次「本人／随从」给主人选（pending kind 'battleSide'；
 * CPU 与超时接管固定选随从）。两边各自定夺；一边答完另一边若也要问，再问一轮。
 */
function followerSubstitution(s: GameState, sideId: string, role: 'attacker' | 'defender', decided?: { side: 'attacker' | 'defender'; value: string }): string | 'ask' {
  const owner = s.players.find(p => p.id === sideId);
  if (!owner) return sideId;
  const follower = owner.follower;
  if (!follower || follower.removed || follower.ko || asNumber(follower.hp) <= 0) return sideId;
  const mode = follower.battleMode ?? 'none';
  if (mode === 'none') return sideId;
  // 全不勾＝任何涉及他的战斗都算；勾了只看对应的那一边（防守边看「防守时」、进攻边看「进攻时」）。
  const inScope = (!follower.scopeDef && !follower.scopeAtk) || (role === 'attacker' ? follower.scopeAtk : follower.scopeDef);
  if (!inScope) return sideId;
  if (mode === 'forced') return follower.id;
  if (decided && decided.side === role) return decided.value === follower.id && !follower.ko && asNumber(follower.hp) > 0 ? follower.id : sideId;
  return 'ask';
}
function askBattleSide(s: GameState, attacker: string, defender: string, side: 'attacker' | 'defender') {
  // side 是「边」——挂在这条边上的那一位才是随从的主人。
  const sideId = side === 'attacker' ? attacker : defender;
  const owner = s.players.find(p => p.id === sideId);
  const follower = owner?.follower;
  if (!owner || !follower) return;
  choose(s, owner.id, 'battleSide', t('engine.prompt.follower_battle'), [
    { value: 'self', label: t('engine.label.fight_self'), primary: true },
    { value: follower.id, label: unitName(s, follower.id) },
  ]);
  if (s.pending) s.pending.battle = { attacker, defender, side, followerId: follower.id };
}
function beginBattleWithFollowers(s: GameState, attacker: string, defender: string, decided?: { side: 'attacker' | 'defender'; value: string }) {
  const a = followerSubstitution(s, attacker, 'attacker', decided);
  if (a === 'ask') { askBattleSide(s, attacker, defender, 'attacker'); return; }
  const d = followerSubstitution(s, defender, 'defender', decided);
  if (d === 'ask') { askBattleSide(s, attacker, defender, 'defender'); return; }
  startBattle(s, a, d);
}
/** FB-138：这条 pending 属于哪一席——随从实例 ID 映射到它的主人那一席；其余照旧是它自己。 */
function pendingSeat(s: GameState, actorId: string): string {
  return s.players.find(p => p.id === actorId)?.id ?? followerOwnerById(s, actorId)?.id ?? actorId;
}
/**
 * DEV-73：「结束战斗」中止一场战斗时要整批作废的流程任务。
 * 这几条只在 `startBattle` → 选战斗卡 → 攻防之间来回排队，战斗一结束就该一起丢掉。
 * 「hook」「effect」不在里面：已经发生的事件仍要有人听。`playBattleCard` 列在这里只是兜底——
 * 真到执行这条中止时，双方那次出卡早就被 `deferPastBattleCardPlays` 让到前头结算完了。
 */
const BATTLE_FLOW_TASKS = ['beginBattle', 'battleCard', 'revealCards', 'playBattleCard', 'attack', 'chooseDefense'];
/**
 * DEV-73 追加（真人 11-19 01:04：「通过战斗卡结束战斗时，不管是哪一方使用卡片，双方使用的卡片都会结算」）。
 * `revealCards` 把双方那次出卡排在攻防之前，所以先出牌那张一登记中止，`unshift` 就把这条抢到了它们前面，
 * 照直执行会让后出牌那张整个被跳过、卡还留在手里。这道工序把中止挪到最后一条 `playBattleCard` 之后、
 * 本轮放过：另一方的那张照样在**这场战斗还在的时候**结算完（战斗卡给的「本次战斗中」储备也因此能被紧接着
 * 的 `finishBattle` 正常收掉，不会挂到下一场战斗上），然后才中止。登记方是谁都一样——出卡任务还排在队列里就让。
 * 返回 true ＝ 已经挪好，本轮先放过，调用处直接 break，等排到它再处理同一条请求。
 */
function deferPastBattleCardPlays(s: GameState, task: Task): boolean {
  // 只认这场战斗里选出去的那几张实例，别的新战斗的出卡任务不该把这条中止往后挪。
  const chosen = s.battle ? Object.values(s.battle.choices).filter((uid): uid is string => !!uid) : [];
  let last = -1;
  s.tasks.forEach((queued, index) => { if (queued.type === 'playBattleCard' && queued.cardUid && chosen.includes(queued.cardUid)) last = index; });
  if (last < 0) return false;
  s.tasks.splice(last + 1, 0, task);
  return true;
}
/**
 * DEV-73：「结束回合」作废本回合剩下的流程时要留下的收尾任务。
 * `trapDiscard` 把已经触发、还没落进弃牌堆的那张陷阱卡送进去；`expireBattleReserves` 与「战斗结束时」监听
 * 是一场刚结束的战斗的收尾（本轮那两条由下面的 `finishBattle` 现排，留着它们是防重复登记时误删）。
 * 这些都是结算的收尾，不是「本回合还没走的流程」，所以回合作废时也照排。
 */
const TURN_KEEP_TASKS = ['trapDiscard', 'expireBattleReserves'];
const turnAbortKeeps = (task: Task) => TURN_KEEP_TASKS.includes(task.type) || (task.type === 'hook' && task.hook === 'afterBattle');
function finishBattle(s: GameState) {
  const b = s.battle; if (!b) return;
  const attackerAlive = asNumber(unit(s, b.attacker).hp) > 0;
  const defenderAlive = asNumber(unit(s, b.defender).hp) > 0;
  const eventWinner = attackerAlive === defenderAlive ? '' : attackerAlive ? b.attacker : b.defender;
  expire(s, 'battle');
  if (b.resumeMovement !== undefined) s.movement = b.resumeMovement;
  for (const n of s.npcs) if (asNumber(n.hp) <= 0 && !n.boss) { const c = s.catalog.characters[n.characterId]; n.defeats++; n.hp = c.hp; n.stars = bounded((c.stars ?? 0) * (n.defeats + 1)); n.statuses = []; }
  const endContext = context(s, b.attacker, b.defender, 0, { eventWinner });
  log(s, t('engine.plain_22'), 'battle', { presentation: { type: 'battleEnd', actor: b.attacker, target: b.defender, battle: { attacker: b.attacker, defender: b.defender } } });
  delete s.battle;
  prepend(s, eventTask('afterBattle', endContext), { type: 'expireBattleReserves' });
}
function chapterStart(s: GameState) {
  const hooks = chapterEvents(s);
  queueHooks(s, hooks); prepend(s, hookTask('chapterStart', s.players[s.turn].id));
}
export function advance(initial: GameState): GameState {
  let s = initial;
  if (s.music === undefined) s.music = s.catalog.maps[s.mapId]?.music ?? null;
  for (const effect of s.reserves ?? []) {
    if (findReserve(s.catalog, effect.definitionId)?.unit === 'chapter') {
      effect.chapterTick ??= nextChapterReserveTick(s);
    }
  }
  let guard = 0;
  while (!s.pending && !s.ended && s.tasks.length) {
    if (++guard > 2048) { log(s, t('engine.plain_23'), 'error'); s.tasks = [{ type: 'endTurn' }]; guard = 0; }
    const task = s.tasks.shift()!;
    const current = s.players[s.turn]; const id = task.player ?? current.id;
    switch (task.type) {
      case 'hook': {
        const hookContext = task.hookContext ?? context(s, id, task.target ?? id, task.hookAmount ?? task.amount);
        if (task.hook === 'onTrap') {
          const event = hookContext.event;
          if (event?.eventCard && s.disabled.includes(event.eventCard)) break;
          hookContext.event = { ...event, eventActor: hookContext.eventPlayer, eventTrapOwner: hookContext.target };
        }
        const result = executeEffect(s, { sourceId: '__hook', hook: task.hook!, context: hookContext }); s = result.state; break;
      }
      case 'effect': {
        const act: Activation = { sourceId: task.sourceId!, hook: task.hook ?? 'onPlay', context: task.hookContext ?? context(s, id, task.target ?? id), cardUid: task.cardUid };
        if (task.triggeredTrap) act.triggeredTrap = task.triggeredTrap;
        s = executeEffect(s, act).state; break;
      }
      case 'beginBattle': beginBattleWithFollowers(s, id, task.target!); break;
      case 'abortBattle': {
        // DEV-73：「结束战斗」节点登记的请求，走到这里时排它的效果已经结算完了。
        // 此刻没有正在进行的战斗就什么都不做（同一效果里「发起战斗」排在后面才开的那场不受影响）。
        if (!s.battle) break;
        // 双方已经选出的战斗卡先结算完，再中止（真人 11-19 01:04 定的口径）。
        if (deferPastBattleCardPlays(s, task)) break;
        s.tasks = s.tasks.filter(queued => !BATTLE_FLOW_TASKS.includes(queued.type));
        log(s, t('engine.log.battle_aborted'), 'battle', { sourceId: task.sourceId });
        finishBattle(s);
        break;
      }
      case 'abortTurn': {
        // DEV-73：「结束回合」节点登记的请求。进行中的战斗一并结束，本回合排到的流程全部作废，
        // 只留下陷阱弃牌与刚结束这场战斗的事件收尾，然后进既有的回合结束结算（手牌上限、turnEnd 事件照旧）。
        // 与「结束战斗」同一条口径：双方已经选出的战斗卡先在这场战斗里结算完。
        if (deferPastBattleCardPlays(s, task)) break;
        s.tasks = s.tasks.filter(turnAbortKeeps);
        if (s.battle) {
          log(s, t('engine.log.battle_aborted'), 'battle', { sourceId: task.sourceId });
          finishBattle(s);
        }
        log(s, t('engine.log.turn_aborted'), 'info', { sourceId: task.sourceId });
        // 开头那次筛除已经把旧回合排好的 endTurn 丢掉了，所以这里补一条就够：
        // 同一张图里登记两次「结束回合」也只会结束一个回合。
        s.tasks.push({ type: 'endTurn' });
        break;
      }
      case 'expireBattleReserves': expireReserves(s, 'battle'); break;
      case 'chapterStart': chapterStart(s); break;
      case 'turnStart': {
        if (!s.extraTurn) expireReserves(s, 'chapter', current.id);
        current.cardsPlayed = 0; current.turns++; s.movement = 0; s.movementSteps = 0; delete s.movementOrigin; s.chainSteps=0;
        log(s, t('enginegraph.11143', { p0: current.name }), 'info', { player: current.id, presentation: { type: 'turn', actor: current.id } });
        prepend(s, hookTask('turnStart', current.id), { type: current.ko ? 'recover' : 'standby' });
        // FB-138：随从的自动恢复——与玩家同一时机（主人回合开始）但走引擎自己掷：
        // 不弹选择、不占主人的回合流程；成功满血并触发 onRecover，失败恢复目标 −1 下回合再试。
        const follower = current.follower;
        if (follower && !follower.removed && follower.ko && follower.revive) {
          const hooks: HookEvent[] = [];
          const r = roll(s, follower.id, 'none', hooks, 1, follower.id, 'recover');
          log(s, t('engine.log.recover_roll', { name: unitName(s, follower.id), raw: r.raw, target: recoveryTarget(follower.recovery) }), 'roll', { presentation: { type: 'roll', actor: follower.id, purpose: t('engine.s104'), raw: r.raw, total: storeNumber(r.result), dice: r.dice } });
          if (r.raw >= recoveryTarget(follower.recovery)) {
            follower.ko = false; follower.hp = Number(stat(s, follower.id, 'maxHp'));
            log(s, t('engine.log.revived', { name: unitName(s, follower.id) }), 'info', { presentation: { type: 'revive', actor: follower.id } });
            prepend(s, eventTask('onRecover', context(s, follower.id, follower.id, 0, { eventHp: follower.hp, eventMethod: 'recover' })));
          } else {
            follower.recovery = storeNumber(Math.max(1, asNumber(follower.recovery) - 1));
          }
          queueHooks(s, hooks);
        }
        break;
      }
      case 'recover': choose(s, current.id, 'recover', t('engine.prompt.recover'), [{ value: 'roll', label: t('engine.label.recovery_roll', { target: recoveryTarget(current.recovery) }), primary: true }]); break;
      case 'standby': {
        if (current.ko) { prepend(s, { type: 'endTurn' }); break; }
        // FB-020：移动前的出卡机会由角色「可用卡片次数」属性控制（默认 1，可被效果修正）。
        const canPlayCard = current.cardsPlayed < Number(stat(s, current.id, 'cardUses'));
        choose(s, current.id, 'standby', canPlayCard ? t('engine.prompt.standby_cards') : t('engine.prompt.standby_move'), [{ value: 'move', label: t('engine.label.roll_move'), primary: true }, ...(canPlayCard ? usableCards(s, current.id).map(c => ({ value: c.uid, label: s.catalog.cards[c.definitionId].name })) : []), ...usableActives(s, current.id).map(a => ({ value: `active:${a.id}`, label: findActiveDefinition(s.catalog, a.definitionId)?.name ?? a.definitionId }))]); break;
      }
      case 'rollMove': {
        if (current.ko) { prepend(s, { type: 'endTurn' }); break; }
        if (s.movementSteps >= 256) { s.tasks = [{type:'endTurn'}]; log(s,t('engine.plain_24'),'error'); break; }
        const nativeDouble = s.catalog.maps[s.mapId].panels.find(p=>p.id===current.position)?.multiplier===2;
        s.movementOrigin = current.position;
        // FB-078（真人 2026-11-13 22:15）：这一次移动的步数从掷骰起算（land 走完时用它写那一条汇总日志）。
        s.movementRunSteps = 0;
        const hooks: HookEvent[] = [];
        const r = roll(s, current.id, 'move', hooks, s.activeFieldEvents.includes('sprint') || ((nativeDouble || s.activeFieldEvents.includes('miracle')) && ['move','warpMove','moveBonus','moveDrop'].includes(panelType(s,current.position))) ? 2 : 1); s.movement = Math.min(r.result, 256);
        log(s, t('engine.log.move_roll', { name: current.name, raw: r.raw, modifier: r.modifier ? t('engine.log.roll_modifier', { total: r.result }) : '' }), 'roll', { presentation: { type: 'roll', actor: current.id, purpose: t('engine.s103'), raw: r.raw, total: storeNumber(r.result), dice: r.dice } });
        prepend(s, { type: 'moveStep', amount: 0 }); queueHooks(s, hooks); break;
      }
      case 'moveStep': {
        if (current.ko) { prepend(s, { type: 'endTurn' }); break; }
        if (s.movement <= 0) { prepend(s, { type: 'land' }, { type: 'endTurn' }); break; }
        if (s.movementSteps >= 256) { s.movement = 0; log(s, t('engine.plain_25'), 'error'); s.tasks = [{ type: 'endTurn' }]; break; }
        const panel = s.catalog.maps[s.mapId].panels.find(p => p.id === current.position)!;
        const exits = s.activeFieldEvents.includes('backtrack') ? s.catalog.maps[s.mapId].panels.filter(p=>p.exits.includes(current.position)).map(p=>p.id) : panel.exits;
        if (!exits.length) { s.movement = 0; prepend(s, {type:'land'}, {type:'endTurn'}); break; }
        if (exits.length > 1) {
          prepend(s, { type: 'pathContinue', amount: task.amount });
          choose(s, current.id, 'path', t('engine.prompt.path', { steps: s.movement }), exits.map(p => ({ value: p, label: `${p} · ${panelType(s, p)}` })));
        } else { moveUnit(s, current, exits[0]); s.movement--; s.movementSteps++; prepend(s, { type: 'arrive', amount: task.amount }); }
        break;
      }
      case 'pathContinue': prepend(s, { type: 'arrive', amount: task.amount }); break;
      case 'arrive': {
        if (panelType(s,current.position)==='warpNode') {
          const here=s.catalog.maps[s.mapId].panels.find(p=>p.id===current.position)!;
          const nodes=s.catalog.maps[s.mapId].panels.filter(p=>p.id!==here.id&&(p.warpGroup??0)===(here.warpGroup??0)&&panelType(s,p.id)==='warpNode');
          if(nodes.length){prepend(s,{type:'arriveAfterWarp',amount:task.amount});choose(s,current.id,'warpNode',t('engine.prompt.warp_node'),[{value:current.position,label:t('engine.label.no_warp')},...nodes.map(p=>({value:p.id,label:t('engine.label.warp_to', { panel: p.id })}))]);break;}
        }
        prepend(s,{type:'arriveAfterWarp',amount:task.amount});break;
      }
      case 'arriveAfterWarp': {
        const type = panelType(s, current.position);
        if (type === 'ice' || type === 'slide') s.movement = Math.min(256, s.movement + 1);
        if (type === 'goo') s.movement = Math.max(0, s.movement - 1);
        const opponents = s.players.filter(p => p.id !== current.id && !p.ko && p.position === current.position);
        prepend(s, { type: 'homeCheck', amount: (task.amount ?? 0) + 1 });
        if (opponents.length) choose(s, current.id, 'challenge', t('engine.prompt.challenge'), [{ value: 'pass', label: t('engine.label.continue_move') }, ...opponents.map(p => ({ value: p.id, label: t('engine.label.challenge_target', { name: p.name, hp: displayValue(p.hp) }) }))]);
        break;
      }
      case 'challengeRound': {
        // FB-118（真人 2026-11-28 04:05：「当移动至存在多个玩家的格子时，目前只能挑战其中一个玩家，应当可以对同格的每一个玩家都选择一次挑战」）。
        // 改前实测：四位同人挤在一格，落地那一位第一轮确实被列出「继续移动／挑战 u1／u2／u3」，可一跟 u1 打完，
        // 队列里只剩停格效果与回合结束（pending 直接变成下一环节的 standby），同格那两位从头到尾没被再问过。
        // 这一条是那一轮挑战的**续问**：`startBattle` 把战斗流程压在它前面，所以轮到它时上一场已经收场；
        // 只要发起人还站着、还在同一格，就把名单里剩下的人再列一次。名单是落地那一刻定下的，每人只被问一次，
        // 中途倒下或离开这一格的从名单里划掉；选「继续移动」或名单空了就照常往下走停格与回合结束。
        const starter = s.players.find(pl => pl.id === id);
        const rest = starter ? (task.pool ?? []).filter(foe => { const o = s.players.find(pl => pl.id === foe); return !!o && !o.ko && asNumber(o.hp) > 0 && o.position === starter.position; }) : [];
        if (starter && !starter.ko && asNumber(starter.hp) > 0 && rest.length) {
          choose(s, starter.id, 'challenge', t('engine.prompt.challenge'), [{ value: 'pass', label: t('engine.label.continue_move') }, ...rest.map(foe => { const o = player(s, foe); return { value: foe, label: t('engine.label.challenge_target', { name: o.name, hp: displayValue(o.hp) }) }; })]);
        }
        break;
      }
      case 'homeCheck': {
        if (current.ko) { prepend(s, { type: 'endTurn' }); break; }
        if (s.movement > 0 && current.position === current.home) {
          prepend(s, { type: 'moveStep', amount: task.amount });
          choose(s, current.id, 'home', t('engine.prompt.home'), [{ value: 'stop', label: t('engine.label.stop_home') }, { value: 'continue', label: t('engine.label.continue_move') }]);
        } else prepend(s, { type: 'moveStep', amount: task.amount });
        break;
      }
      case 'land': {
        // FB-078：走完这一整次移动，日志在这里只写一条汇总（在落地效果之前，读起来顺序才对）。
        logMovementRun(s, current);
        if (current.ko) break;
        const traps = s.traps.filter(t => t.panel === current.position);
        s.traps = s.traps.filter(t => t.panel !== current.position);
        const hooks:HookEvent[]=[];
        for(const pickup of s.pickups.filter(p=>p.panel===current.position)) {
          // DEV-290：拾取星星也登记「玩家星星变化时」（与这一格后面的进手事件同队派发）。
          if(pickup.kind==='stars')changeStars(current, tempoStarGain(s.settings, s.chapter), s, t('engine.plain_26'), hooks);
          else {
            const hypers = Object.values(s.catalog.cards).filter(c => c.hyper && !s.disabled.includes(c.id));
            const cardId = pickup.cardId ?? hypers[integer(s, 0, hypers.length - 1)]?.id;
            if (cardId && !s.disabled.includes(cardId)) {
              const card = { uid: uid(s, 'pickup'), definitionId: cardId, generated: true };
              current.hand.push(card);
              // DEV-246：拾取进手也是「获得」——礼物卡的主动效果实例跟着这张卡发出来。
              refreshGiftActives(s, current.id);
              // DEV-75：踩格拾取（宝藏 Hyper、孢子）也是「获得此卡时」的一条途径。
              hooks.push(...cardAcquireHookEvents(s, context(s, current.id, current.id, 0, { ...cardEvent(card), eventMethod: 'pickup' })));
            }
          }
          log(s,t('engine.log.pickup', { name: current.name, what: pickup.kind==='spore'?t('engine.log.pickup_spore'):t('engine.log.pickup_treasure') }),'card');
        }
        s.pickups=s.pickups.filter(p=>p.panel!==current.position);queueHooks(s,hooks);
        for (const banner of s.banners.filter(b => b.panel === current.position)) { discardCard(s, banner.card); log(s, t('engine.log.banner_removed', { name: current.name, card: s.catalog.cards[banner.card.definitionId]?.name }), 'card'); }
        s.banners = s.banners.filter(b => b.panel !== current.position);
        const movement = context(s, current.id, current.id, 0, { eventFromPanel: s.movementOrigin, eventMethod: 'move' });
        prepend(s, ...traps.flatMap(t => {
          const event = { ...cardEvent(t.card), eventActor: t.owner, eventTarget: current.id };
          return [
            { type: 'effect', player: t.owner, sourceId: t.card.definitionId, cardUid: t.card.uid, triggeredTrap: t.card,
              hookContext: { ...context(s, t.owner, current.id, 0, event), panel: t.panel } },
            eventTask('onTrap', context(s, current.id, t.owner, 0, event)),
            { type: 'trapDiscard', player: t.owner, sourceId: t.card.definitionId, cardUid: t.card.uid, triggeredTrap: t.card, amount: t.card.generated ? 1 : 0 },
          ];
        }), eventTask('afterMove', movement), eventTask('onLand', movement), { type: 'panel', panel: current.position }); break;
      }
      case 'trapDiscard': discardCard(s, task.triggeredTrap ?? { uid: task.cardUid!, definitionId: task.sourceId!, generated: !!task.amount }); break;
      case 'panel': {
        if (current.ko || (task.panel && task.panel !== current.position)) break;
        const type = panelType(s, current.position); const hooks: HookEvent[] = [];
        // FB-004：格子产生的星星 / HP 变动在弹窗里标注格子来源。
        const panelOrigin = t('engine.log.panel_origin', { type: PANEL_LABELS[type] ?? type });
        const miracle = s.activeFieldEvents.includes('miracle') || s.catalog.maps[s.mapId].panels.find(p=>p.id===current.position)?.multiplier===2;
        if (type === 'bonus' || type === 'drop') {
          const r = roll(s, current.id, 'none', hooks, miracle ? 2 : 1, current.id, type);
          const value = r.result * current.level;
          // FB-091：奖励格是「获得星星」，高速那一档翻倍；掉星格（drop／moveDrop）不动——他这条只翻倍数星的方式。
          const delta = type === 'bonus' ? tempoStarGain(s.settings, value) : -value;
          log(s, t(type === 'bonus' ? 'engine.log.stars_gain' : 'engine.log.stars_loss', { name: current.name, value: Math.abs(delta) }), 'roll', { presentation: { type: 'roll', actor: current.id, purpose: type === 'bonus' ? t('engine.plain_27') : t('engine.plain_28'), raw: r.raw, total: storeNumber(r.result), dice: r.dice } });
          changeStars(current, delta, s, panelOrigin, hooks);
        }
        // FB-091：抽卡格的张数也按高速翻倍（与「奇迹」／双倍格那两道加倍叠乘，与场地事件的慈善同一条口径）。
        if (type === 'draw') { drawCards(s, current.id, tempoDrawCount(s.settings, miracle ? 2 : 1), 'draw', hooks, current.id, panelOrigin); log(s, t('engine.log.drew_cards', { name: current.name }), 'card'); }
        if (type === 'heal') healHp(s, current.id, miracle ? 2 : 1, panelOrigin);
        if (type === 'damage') damageHp(s, current.id, miracle ? 2 : 1, current.id, hooks, false, panelOrigin);
        if (type === 'home') {
          healHp(s, current.id, 1, panelOrigin);
          const goals = tempoNormaGoals(s.settings, current.level);
          const goal = current.norma === 'stars' ? goals.stars : goals.wins;
          if ((current.norma === 'stars' ? asNumber(current.stars) : current.wins) >= goal) {
            if (current.level === 5) { s.winner = current.id; s.ended = true; log(s, t('engine.log.winner', { name: current.name }), 'norma', { presentation: { type: 'victory', actor: current.id } }); break; }
            // FB-091：高速与极速那一档跳过 2 级与 4 级（1 级达成直上 3 级、3 级达成直上 5 级，见 tempoNextLevel）；
            // Boss 因此在「有玩家达到 5 级」时才排进下一章（正常仍是 4 级，与这条之前的行为一致）。
            current.level = tempoNextLevel(s.settings, current.level); s.music = s.catalog.characters[current.characterId]?.music ?? s.catalog.maps[s.mapId]?.music ?? null; log(s, t('engine.log.norma_up', { name: current.name, level: current.level }), 'norma', { presentation: { type: 'norma', actor: current.id, level: current.level } });
            if (current.level >= tempoBossLevel(s.settings) && !s.bossActive && !s.bossDefeated) s.bossScheduled = true;
            // 极速（真人 2026-12-30）：有玩家升到 5 级时，所有不到 3 级的玩家一起打底升到 3 级——
            // 每位被抬的玩家按席位顺序各排一次 Norma 选择（与升级后选 Norma 同一流程），达成者本人已在 5 级、不受影响。
            if (isTurboTempo(s.settings) && current.level === 5) {
              const lifted = s.players.filter(p => p.level < 3);
              for (const p of lifted) { p.level = 3; log(s, t('engine.log.norma_floor', { name: p.name, level: 3 }), 'norma'); }
              prepend(s, ...lifted.map(p => ({ type: 'chooseNorma', player: p.id })));
            }
            prepend(s, eventTask('onNorma', context(s, current.id, current.id, 0, { eventLevel: current.level, eventMethod: current.norma })), { type: 'chooseNorma', player: current.id });
          } else log(s, t('engine.log.norma_failed', { name: current.name }));
        }
        if (['warp', 'warpMove'].includes(type)) {
          const exits = s.catalog.maps[s.mapId].panels.filter(p => ['warp', 'warpMove'].includes(panelType(s, p.id)) && p.id !== current.position);
          if (exits.length) { moveUnit(s, current, exits[integer(s, 0, exits.length - 1)].id, 'warp'); log(s, t('engine.log.warp', { name: current.name, panel: current.position })); }
          if (type === 'warpMove') { s.tasks=s.tasks.filter(t=>t.type!=='endTurn'); prepend(s, { type: 'rollMove' }); }
        }
        if (['move', 'moveBonus', 'moveDrop'].includes(type)) {
          if (type !== 'move') {
            const r = roll(s, current.id, 'none', hooks, 1, current.id, type);
            const n = r.result * current.level;
            log(s, t('engine.log.move_panel_roll', { name: current.name, raw: r.raw }), 'roll', { presentation: { type: 'roll', actor: current.id, purpose: type === 'moveBonus' ? t('engine.log.purpose_bonus') : t('engine.log.purpose_loss'), raw: r.raw, total: storeNumber(r.result), dice: r.dice } });
            changeStars(current, type === 'moveBonus' ? tempoStarGain(s.settings, n) : -n, s, undefined, hooks);
          }
          s.tasks=s.tasks.filter(t=>t.type!=='endTurn'); prepend(s, { type: 'rollMove' });
        }
        if (type === 'encounter' || type === 'boss') {
          const n = type === 'boss' ? s.npcs.find(n => n.boss)! : s.npcs.filter(n => !n.boss)[integer(s, 0, s.npcs.filter(n => !n.boss).length - 1)];
          if (asNumber(n.hp) > 0) { beginBattleWithFollowers(s, current.id, n.id); if (!n.boss && miracle && s.battle) s.battle!.bonusWin = true; }
        }
        queueHooks(s, hooks); break;
      }
      case 'chooseNorma': {
        const p = player(s, id);
        const goals = tempoNormaGoals(s.settings, p.level);
        choose(s, id, 'norma', t('engine.prompt.norma', { level: p.level }), [{ value: 'stars', label: t('engine.label.norma_stars', { target: goals.stars }) }, { value: 'wins', label: t('engine.label.norma_wins', { target: goals.wins }) }]); break;
      }
      case 'battleCard': {
        if (!s.battle) break;
        // FB-119（真人 2026-11-28 04:06：「当战斗在使用卡片前（例如说，战斗开始时的效果）就有一方倒下时，战斗应该在使用卡片前结束。现在存活的一方还能使用卡片」）。
        // 这一条以前只判「来选卡的这一方自己倒没倒」，于是「战斗开始时」那条监听把对手打倒之后，活着的一方照样被弹出秘密选卡窗口，
        // 还能扣星往一个已经倒地的人身上打一张（实测 u1 已 ko、u0 仍收到「选择一张战斗卡，或跳过」）。
        // 现在两方任一方不再站着就直接收场，判据与下面 `attack` 那条完全一致（读 `unit().hp`，玩家与野怪／Boss 同一把尺）；
        // 排在这后面的 battleCard／revealCards／attack 因为 `s.battle` 已删各自跳过（这套「战斗没了就自己让路」的写法是 DEV-73 那批定下的）。
        // 这一倒地是效果造成的、不是战斗击杀，所以星星与胜利数都不转移（RULES.md 那条口径没动，helpers.ts 里的 combat 门控一字未改）；
        // 战斗类储备到期与「战斗结束时」监听仍由 finishBattle 照排，也照常给一条战斗结束的演出。
        if (asNumber(unit(s, s.battle.attacker).hp) <= 0 || asNumber(unit(s, s.battle.defender).hp) <= 0) { finishBattle(s); break; }
        // FB-138：随从替战的那一边——共用手牌时随从从主人手牌里选战斗卡（pending 的 actor 是随从实例 ID，
        // applyCommand 把选择记在那一边；星 / 等级 / 用卡限制都按主人判）；不共用时随从不选卡（同野怪 / Boss）。
        const followerOwner = followerOwnerById(s, id);
        if (followerOwner) {
          const follower = followerOwner.follower!;
          if (follower.ko || followerOwner.ko || asNumber(follower.hp) <= 0) { s.battle.choices[id] = null; break; }
          const actives = usableActives(s, id, true);
          // 不共用内容的随从本来不选战斗卡；只要它自己的战斗型主动效果可用，也弹这次选择。
          if (!follower.share && !actives.length) { s.battle.choices[id] = null; break; }
          const cards = follower.share ? usableCards(s, followerOwner.id, true) : [];
          choose(s, id, 'battleCard', t('engine.prompt.battle_card'), [{ value: 'skip', label: t('engine.label.no_battle_card') }, ...cards.map(c => ({ value: c.uid, label: s.catalog.cards[c.definitionId].name })), ...actives.map(a => ({ value: `active:${a.id}`, label: findActiveDefinition(s.catalog, a.definitionId)?.name ?? a.definitionId }))]);
          break;
        }
        const p = s.players.find(p => p.id === id);
        if (!p || p.ko) { s.battle.choices[id] = null; break; }
        choose(s, id, 'battleCard', t('engine.prompt.battle_card'), [{ value: 'skip', label: t('engine.label.no_battle_card') }, ...usableCards(s, id, true).map(c => ({ value: c.uid, label: s.catalog.cards[c.definitionId].name })), ...usableActives(s, id, true).map(a => ({ value: `active:${a.id}`, label: findActiveDefinition(s.catalog, a.definitionId)?.name ?? a.definitionId }))]); break;
      }
      case 'revealCards': {
        if (!s.battle) break; s.battle.revealed = true;
        const tasks: Task[] = [];
        for (const [pid, cardUid] of Object.entries(s.battle.choices)) if (cardUid) tasks.push({ type: 'playBattleCard', player: pid, cardUid });
        prepend(s, ...tasks); break;
      }
      case 'playBattleCard': {
        if (task.cardUid?.startsWith('active:')) {
          const instId = task.cardUid.slice(7);
          const inst = (s.actives ?? []).find(a => a.id === instId);
          if (inst && usableActives(s, id, true).some(a => a.id === instId)) {
            if (!inst.usesInfinite) { inst.uses--; const d = findActiveDefinition(s.catalog, inst.definitionId); if (d && inst.uses < (d.maxUses === 'infinite' ? Infinity : d.maxUses)) inst.cooldownRemaining = d.cooldownAmount === 'infinite' ? 1 : d.cooldownAmount; }
            s = executeEffect(s, activeActivation(s, id, instId)).state;
          }
          break;
        }
        // FB-138：随从那一边打的是主人手牌里的那张（共用手牌）——从主人手里移除、按主人判可用。
        const holder = handHolder(s, id);
        if (holder && holder.hand.some(c => c.uid === task.cardUid) && usableCards(s, id, true).some(c => c.uid === task.cardUid)) s = executeEffect(s, activation(s, id, task.cardUid!)).state;
        break;
      }
      case 'attack': {
        const b = s.battle; if (!b) break;
        if (asNumber(unit(s, b.attacker).hp) <= 0 || asNumber(unit(s, b.defender).hp) <= 0 || b.strike >= 2) { finishBattle(s); break; }
        b.currentAttacker = b.strike === 0 ? b.attacker : b.defender; b.currentDefender = b.strike === 0 ? b.defender : b.attacker;
        const hooks: HookEvent[] = [];
        const r = roll(s, b.currentAttacker, 'atk', hooks, 1, b.currentDefender); b.attackRoll = storeNumber(r.result);
        const attack = displayValue(b.attackRoll);
        log(s, t('engine.log.attack_roll', { attacker: unitName(s, b.currentAttacker), kind: b.strike ? t('engine.log.strike_counter') : t('engine.log.strike_attack'), raw: r.raw, modifier: r.modifier ? t('engine.log.attack_modifier', { value: signedAttribute(storeNumber(r.modifier)) }) : '', attack }), 'roll', { visual: 'attack', presentation: { type: 'attack', actor: b.currentAttacker, target: b.currentDefender, battle: { attacker: b.attacker, defender: b.defender }, raw: r.raw, total: storeNumber(r.result) } });
        prepend(s, { type: 'chooseDefense', player: b.currentDefender, target: b.currentAttacker });
        queueHooks(s, hooks); break;
      }
      case 'chooseDefense': {
        const b = s.battle;
        if (!b || b.currentDefender !== id || b.currentAttacker !== task.target) break;
        if (asNumber(unit(s, id).hp) <= 0 || asNumber(unit(s, b.currentAttacker!).hp) <= 0) { finishBattle(s); break; }
        choose(s, id, 'defense', t('engine.prompt.defense', { attack: displayValue(b.attackRoll!) }), [{ value: 'def', label: t('engine.label.defense_option', { value: signedAttribute(stat(s, id, 'def')) }) }, { value: 'evd', label: t('engine.label.evade_option', { value: signedAttribute(stat(s, id, 'evd')) }) }]); break;
      }
      case 'endTurn': {
        // FB-078 的兜底：半路被击倒、或没走到 land 就结束回合的那次移动也补一条汇总；
        // land 已经写过时计数器是 0，这里不会重复写。
        logMovementRun(s, current);
        if (s.battle) finishBattle(s);
        // 手牌上限来自角色属性与卡片修正，只用于回合结束整理；抽牌与转交仍可超过它，只受 256 张安全上限约束。
        const handKeep = Number(stat(s, current.id, 'handKeep'));
        if (!current.ko && current.hand.length > handKeep) {
          prepend(s, { type: 'endTurn' });
          choose(s, current.id, 'discard', t('engine.prompt.discard', { count: current.hand.length, limit: handKeep }), current.hand.map(c => ({ value: c.uid, label: s.catalog.cards[c.definitionId]?.name ?? t('engine.label.unknown_card') }))); break;
        }
        prepend(s, hookTask('turnEnd', current.id), { type: 'nextTurn' }); break;
      }
      case 'nextTurn': {
        expire(s, 'turn', current.id);
        const order = turnOrderOf(s);
        const anchor = s.extraTurn ? s.normalTurnPlayer ?? current.id : current.id;
        const anchorPosition = Math.max(0, order.indexOf(anchor));
        const nextExtra = Array.from({ length: order.length }, (_, offset) => order[(anchorPosition + offset) % order.length])
          .find(id => (s.extraTurns?.[id] ?? 0) > 0);
        if (nextExtra) {
          s.extraTurns![nextExtra]--;
          s.extraTurn = true;
          s.normalTurnPlayer = anchor;
          s.turn = s.players.findIndex(player => player.id === nextExtra);
          prepend(s, { type: 'turnStart' });
          break;
        }
        s.extraTurn = false;
        delete s.normalTurnPlayer;
        // FB-095：一章走完的判据是「轮到出手次序里的最后一位」。`s.turn` 照旧是席位表 `players` 的下标
        // （服务端、界面与存档读它的地方一字未改），只是走位按 `turnOrder` 排。
        const position = Math.max(0, order.indexOf(anchor));
        if (position >= order.length - 1) prepend(s, hookTask('chapterEnd', current.id), { type: 'nextChapter' });
        else { s.turn = turnSeatAt(s, position + 1); prepend(s, { type: 'turnStart' }); }
        break;
      }
      // FB-138：章节结束清掉被移除的随从（徽标早已隐藏；这一刀之后它们的 ID 不再被任何读点碰到）。
      case 'nextChapter': expire(s, 'chapter'); tickActives(s, 'round'); for (const p of s.players) if (p.follower?.removed) { removeFollowerActives(s, p.follower.id); delete p.follower; } s.turn = turnSeatAt(s, 0); s.chapter++; prepend(s, { type: 'chapterStart' }, { type: 'turnStart' }); break;
    }
  }
  return s;
}
/** FB-149：多选提交的那组选项值——以 values 为准；旧客户端没有 values 时回落单选（value 本身，跳过哨兵＝空）。 */
function multiCommandIds(command: PlayerCommand): string[] {
  if (command.values) return command.values;
  return command.value !== CHOICE_SKIP_VALUE && command.value ? [command.value] : [];
}
export function applyCommand(initial: GameState, actor: string, command: PlayerCommand): GameState {
  if (initial.ended) throw new Error(t('engine.error_game_ended'));
  const choice = initial.pending;
  // FB-138：随从实例 ID 当 actor 的那几条（随从替战的选卡 / 防御、以及「本人／随从」那次定夺）——
  // 关卡认两种提交者：随从没改过的那条原样 actor（沙盒与测试里就有直接拿 `pending.actor` 提交的），
  // 以及它的主人那一席（联机 tick 与房间快照按 `pendingSeat` 收口）。两者其一命中即可。
  if (!choice || choice.id !== command.choiceId || (choice.actor !== actor && pendingSeat(initial, choice.actor) !== actor)) throw new Error(t('engine.error_action_not_yours'));
  // FB-149：多选 pending——先把这次提交的那组选项值解出来（校验与编码读同一份）。
  const multiIds = choice.multi ? multiCommandIds(command) : undefined;
  if (choice.kind === 'area' && choice.area) transformedRegion(choice.area, command.value);
  // FB-149：多选校验——不重复、每项都在清单里、个数落在 [下限, 上限]（空选只有下限为 0 才合法）。
  else if (multiIds) {
    if (new Set(multiIds).size !== multiIds.length || !multiIds.every(id => choice.options.some(o => o.value === id)) || multiIds.length < choice.multi!.min || multiIds.length > choice.multi!.max) throw new Error(t('engine.error_option_invalid'));
  }
  // 「可选」的「玩家选择」允许提交跳过哨兵（玩家点了「不选择」）；「展示列表」只认这枚哨兵（没有东西可挑）；其余选择照旧必须是清单里的一项。
  else if (choice.displayOnly === true ? command.value !== CHOICE_SKIP_VALUE : !(choice.optional === true && command.value === CHOICE_SKIP_VALUE) && !choice.options.some(o => o.value === command.value)) throw new Error(t('engine.error_option_invalid'));
  let s = structuredClone({ ...initial, events: initial.events.map(({ snapshot: _, ...event }) => event) }); delete s.pending; s.revision++;
  const p = s.players.find(p => p.id === actor);
  // FB-149：多选答案编码成一条 JSON 字符串进答案流（空选＝跳过哨兵）；单选照旧就是 value。
  const value = multiIds ? (multiIds.length ? JSON.stringify(multiIds) : CHOICE_SKIP_VALUE) : command.value;
  switch (choice.kind) {
    case 'area':
    case 'effect': {
      if (!s.effect) throw new Error(t('engine.error_effect_state_lost'));
      s = executeEffect(s, s.effect.activation, [...s.effect.answers, value]).state; break;
    }
    case 'standby': {
      if (!p) throw new Error(t('engine.error_player_missing'));
      s.chainSteps=0;
      if (value === 'move') prepend(s, eventTask('beforeMove', context(s, p.id, p.id, 0, { eventFromPanel: p.position, eventMethod: 'move' })), { type: 'rollMove' });
      else if (value.startsWith('active:')) {
        const instId = value.slice(7);
        const inst = (s.actives ?? []).find(a => a.id === instId);
        if (!inst || !usableActives(s, p.id).some(a => a.id === instId)) throw new Error(t('engine.error_card_uses_exhausted'));
        if (!inst.usesInfinite) { inst.uses--; const d = findActiveDefinition(s.catalog, inst.definitionId); if (d) inst.cooldownRemaining = d.cooldownAmount === 'infinite' ? 1 : d.cooldownAmount; }
        prepend(s, { type: 'standby' });
        s = executeEffect(s, activeActivation(s, p.id, instId)).state;
      } else {
        if (p.cardsPlayed >= Number(stat(s, p.id, 'cardUses'))) throw new Error(t('engine.error_card_uses_exhausted'));
        const c = p.hand.find(c => c.uid === value)!; const def = s.catalog.cards[c.definitionId]; p.cardsPlayed++;
        prepend(s, { type: 'standby' });
        s = executeEffect(s, activation(s, p.id, value)).state;
      }
      break;
    }
    case 'recover': {
      if (!p) break;
      const hooks: HookEvent[] = [];
      const r = roll(s, p.id, 'none', hooks, 1, p.id, 'recover'); log(s, t('engine.log.recover_roll', { name: p.name, raw: r.raw, target: recoveryTarget(p.recovery) }), 'roll', { presentation: { type: 'roll', actor: p.id, purpose: t('engine.s104'), raw: r.raw, total: storeNumber(r.result), dice: r.dice } });
      if (r.raw >= recoveryTarget(p.recovery)) { p.ko = false; p.hp = Number(stat(s, p.id, 'maxHp')); log(s, t('engine.log.revived', { name: p.name }), 'info', { presentation: { type: 'revive', actor: p.id } }); prepend(s, eventTask('onRecover', context(s, p.id, p.id, 0, { eventHp: p.hp, eventMethod: 'recover' })), { type: 'endTurn' }); }
      else { p.recovery = storeNumber(Math.max(1, asNumber(p.recovery) - 1)); prepend(s, { type: 'endTurn' }); }
      queueHooks(s, hooks); break;
    }
    case 'path': if (p) { moveUnit(s, p, value); s.movement--; s.movementSteps++; } break;
    case 'warpNode': if(p)moveUnit(s, p, value, 'warp');break;
    // FB-118（真人 2026-11-28 04:05）：这一格还没交手过的人照原样带进 `challengeRound`，排在停格效果与回合结束之前、
    // 这场战斗的流程之后（`startBattle` 会把战斗那几条压到更前），于是一场打完会自动再问一轮。
    // 名单直接取自这次弹出的选项（去掉「继续移动」与刚挑中的那位），不再另存一份状态，也就不怕中途有人倒下或离场。
    case 'challenge': if (value !== 'pass') { if (!p || !['ice','slide'].includes(panelType(s,p.position))) {s.tasks = s.tasks.filter(t => t.type !== 'homeCheck'); prepend(s, { type: 'land' }, { type: 'endTurn' });} const untouched = choice.options.map(option => option.value).filter(option => option !== 'pass' && option !== value); if (untouched.length) prepend(s, { type: 'challengeRound', player: actor, pool: untouched }); beginBattleWithFollowers(s, actor, value); } break;
    case 'home': if (value === 'stop') s.movement = 0; break;
    case 'norma': if (p) p.norma = value as 'stars' | 'wins'; break;
    case 'discard': if (p) {
      const card = p.hand.find(c => c.uid === value)!;
      p.hand = p.hand.filter(c => c.uid !== value);
      discardCard(s, card);
      // DEV-246：回合末弃牌让礼物卡离开手牌，绑在它身上的主动效果实例跟着删。
      refreshGiftActives(s, p.id);
      logDiscard(s, p.id, 1, t('engine.log.end_turn_discard'));
      prepend(s, eventTask('onDiscard', context(s, p.id, p.id, 0, cardEvent(card))));
    } break;
    case 'battleCard': if (s.battle) s.battle.choices[choice.actor] = value === 'skip' ? null : value; break;
    // FB-138：「可选代替」那次定夺——照它自带的上下文开战斗（答的是随从那一边就换随从上场；
    // 另一边若也有「可选代替」的随从，beginBattleWithFollowers 会再问一轮）。
    case 'battleSide': {
      const battle = choice.battle;
      if (!battle) break;
      beginBattleWithFollowers(s, battle.attacker, battle.defender, { side: battle.side, value });
      break;
    }
    case 'defense': {
      const b = s.battle; if (!b) throw new Error(t('engine.error_battle_state_lost'));
      // FB-138：防御掷骰落在战斗那一边上——随从他打的那场，actor 就是随从实例 ID（玩家打的那场两者相同）。
      const side = choice.actor;
      const hooks: HookEvent[] = [];
      const r = roll(s, side, value as 'def' | 'evd', hooks, 1, b.currentAttacker); const attack = asNumber(b.attackRoll!);
      const damage = combatDamage(attack, r.result, value === 'def');
      log(s, t('engine.log.defend_roll', { name: unitName(s, side), kind: t(value === 'def' ? 'common.stat.def' : 'common.stat.evd'), total: displayValue(storeNumber(r.result)), unhurt: damage === 0 ? t('engine.log.unhurt') : '' }), 'battle', { visual: value === 'def' ? 'defend' : 'evade', presentation: { type: value === 'def' ? 'defend' : 'evade', actor: side, target: b.currentAttacker!, battle: { attacker: b.attacker, defender: b.defender }, raw: r.raw, total: storeNumber(r.result) } });
      // DEV-289：闪避成功（战斗里基础伤害为 0 当且仅当它）「根本不产生伤害」——不调 damageHp，
      // 双方的伤害调整也不参与、更不发事件（防御基础恒 ≥1，被调整压到 0 才照「0 点伤害」发事件）。
      if (damage !== 0) damageHp(s, side, damage, b.currentAttacker!, hooks, true); b.strike++;
      prepend(s, { type: 'attack' }); queueHooks(s, hooks); break;
    }
  }
  return advance(s);
}
export function getPlayerView(s: GameState, viewer: string): PlayerView {
  const { capturePresentation: _capture, rng: _rng, deck, discard, tasks: _tasks, effect: _effect, nextId: _nextId, memory: _memory, chainSteps: _chainSteps, movementOrigin: _movementOrigin, traps, players, npcs, battle, reserves, ...publicState } = structuredClone(s);
  // FB-057：「公开列表」这份等待中的选择标了 publicView，就不再对别人清空选项——所有人看见同一份列表，
  // 只有 actor 提交得动（`applyCommand` 那句 actor 校验就是关卡）。旧客户端读不到这个字段，行为照旧。
  // FB-138：随从实例 ID 当 actor 的那几条，按它的主人那一席判「是不是你的」。
  if (publicState.pending && pendingSeat(s, publicState.pending.actor) !== viewer && !publicState.pending.publicView) { publicState.pending.options = []; delete publicState.pending.area; delete publicState.pending.areaPositions; }
  const confused = s.activeFieldEvents.includes('confusion');
  if (confused && publicState.pending && pendingSeat(s, publicState.pending.actor) === viewer) publicState.pending.options = publicState.pending.options.map(o => players.find(p=>p.id===viewer)?.hand.some(c=>c.uid===o.value) ? { ...o, label: t('engine.plain_29'), card: undefined, cardId: undefined, cardZone: undefined } : o);
  // FB-052：给这个席位注入内置「空白 Hyper 卡」的定义，按查看者角色的 Hyper 卡合成。
  // 卡片选择弹窗、明细、日志都按 `catalog.cards[definitionId]` 渲染，注入之后卡组里那两张不再显示成 `h36` 这种实例 ID。
  // 只写在这份按席位下发的视图目录里：对局状态、存档、房间内容、作品库都不带这件「作品」，版本号一律不动。
  publicState.catalog.cards[BLANK_HYPER_ID] = blankHyperDefinition(s.catalog, players.find(p => p.id === viewer)?.characterId);
  // FB-095 追加口径（真人 2026-11-23 15:2x：名单「按照局内出手次序为准」）：视图里这份名单按**本局的出手次序**排，
  // 不再是席位表顺序——对局里从上往下读就是「谁先动、随后是谁」。席位号与席位色照旧跟着 `p.seat`（界面那两处读的就是它），
  // 所以变的只是行的排列，谁还是几号位没变；等待室那份名单是另一份数据（`room.seats`），照座位排、不受影响。
  // 排法与 `turn` 换位次这一对口径收在 `shared/turnOrder.ts` 的 `orderedRoster`，演出快照用的是同一个。
  const { ordered, turn: viewTurn } = orderedRoster(players, turnOrderOf(s), s.players[s.turn]?.id);
  return {
    ...publicState, music: s.music === undefined ? s.catalog.maps[s.mapId]?.music ?? null : s.music,
    // FB-095 追加口径（名单按出手次序排）之后必须跟着改的一件事：视图里这份 `turn` 改成**那份名单里的位次**，
    // 不再是席位表下标——客户端两处读的都是 `game.players[game.turn]`（Board.tsx:48 取当前行动者、
    // Play.tsx:318 取「我」与当前席位），名单一重排，那个下标就会指到错的人（presentation.spec.ts:940 那条
    // 「未来的 CPU 包不能抢先把状态推走」当场抓到：演出该显示 CPU 2，显示成了 CPU 4）。这一对换算由上面
    // `orderedRoster` 一起给出，演出快照（`shared/presentationState.ts`）走的是同一条，两边不会一个排一个不排。
    // 对局状态与存档里的 `turn` 语义一字未改，这里改的只是下发给浏览器的那份视图，协议里它还是同一个字段。
    turn: viewTurn, events: publicState.events.map(event => event.snapshot ? { ...event, snapshot: projectPresentation(event.snapshot, viewer) } : event), you: viewer, deckCount: deck.length, discardCount: discard.length,
    reserves: reserves?.map(({ memory: _private, ...effect }) => effect),
    // 战斗窗口与玩家状态显示的 ATK/DEF/EVD/REC/生命上限按实时结算下发，客户端不重复规则。
    npcs: npcs.map(npc => ({ ...npc, combat: combatDisplay(s, npc.id) })),
    players: ordered.map(p => {
      const gifts = new Map<string, number>();
      for (const card of p.hand) {
        if (s.catalog.cards[card.definitionId]?.cardType === 'gift') gifts.set(card.definitionId, (gifts.get(card.definitionId) ?? 0) + 1);
      }
      return {
        ...p, handCount: p.hand.length, handKeep: Number(stat(s, p.id, 'handKeep')), cardUses: Number(stat(s, p.id, 'cardUses')), combat: combatDisplay(s, p.id),
        // FB-138：随从的实时战斗显示（与玩家、野怪同一条通道）。随从自己没有手牌——
        // 共用的手牌读的是主人的，那份手牌的可见性规则跟着主人走。被移除的不下发。
        ...(p.follower && !p.follower.removed ? { follower: { ...p.follower, combat: combatDisplay(s, p.follower.id) } } : {}),
        hand: p.id === viewer ? p.hand.map(card => confused ? { uid: card.uid, definitionId: HIDDEN_CARD_DEFINITION_ID } : card) : [],
        // DEV-246：礼物卡实例的可见性按「这张卡在我手里」判（跟着卡走），不再单看 owner——
        // 卡转到别席、或实例滞留时，视图不会显示在错的人手里；别席的非礼物实例照旧按 owner。
        actives: p.id === viewer ? visibleActivesForPlayer(s, p) : [],
        gifts: [...gifts].map(([definitionId, count]) => ({ definitionId, count })),
        // FB-056：只给看自己手牌的那一位下发「修正后的使用费用」和「被谁限制」，
        // 界面（手牌卡面与悬停说明）不再自己重复一遍规则；迷雾状态下这两份都不必给。
        // 动态费用（真人 2026-11-19）多下发一条 `dynamic`：这张卡的费用是它自己的计算子图现算的，
        // 卡面必须跟着这份数走（局外没有对局状态才显示「不定」），所以哪怕这一刻正好等于 `cost` 那格也要下发，
        // 否则界面会退回那格静态数字。按作品 ID 记（与从前一致）：同一个作品在手上有多份、
        // 而费用又按各份实例自己的记录算出不同数时，卡面按**第一份**显示，扣星仍按打出去那一份现算。
        ...(() => {
          if (p.id !== viewer || confused) return {};
          const rules = cardPassiveRules(s, p.id);
          const costs: Record<string, { cost: number; from: string; dynamic?: boolean; adjusted?: boolean }> = {}, blocked: Record<string, string> = {};
          for (const card of p.hand) {
            const definition = s.catalog.cards[card.definitionId];
            if (!definition || Object.hasOwn(costs, definition.id)) continue;
            const base = cardBaseCost(s, definition, p.id, card.uid);
            // 「卡片条件」（真人 2026-12-09）：逐卡评估后，卡面费用、悬停来源与压暗原因都读这份过滤后的规则，
            // 与出卡候选、实际扣星、CPU 挑卡同一份判据。「这笔费用是谁改的」也按这张卡真正生效的来源写。
            const cardRules = cardRulesFor(s, rules, card, p.id);
            const sources = cardCostSources(cardRules);
            const cost = effectiveCardCost(base, cardRules);
            const adjusted = sources.length > 0 && cost !== base;
            // 「动态」这条标记只看那颗开关：关着的时候哪怕那张费用子图还留在作品里，这张卡也是按 `cost` 那格结算的。
            const dynamic = usesDynamicCost(definition);
            if (cost !== definition.cost || dynamic) {
              costs[definition.id] = {
                cost,
                // 「这笔费用是谁改的」：动态卡在没有常驻来源时写「这张卡自己的费用计算」——那一枚星数是图现算的，
                // 不是别处的常驻效果改的（沿用从前那句占位会让明细与悬停看着像有人改过它）。
                from: sources.join(t('effect.statement.card_filter_separator')) || (dynamic ? t('room.ui.cost_from_dynamic') : t('engine.label.unknown_source')),
                // 两条新标记只在动态费用作品上下发：普通卡那份 `cardCosts` 的形状与从前一字不差（界面与旧用例都不用改）。
                ...(dynamic ? { dynamic: true, ...(adjusted ? { adjusted: true } : {}) } : {}),
              };
            }
            const restriction = cardUseRestriction(cardRules, definition, base);
            if (restriction) blocked[definition.id] = restriction.sourceName || t('engine.label.unknown_source');
          }
          return { cardCosts: costs, cardBlocked: blocked };
        })(),
      };
    }),
    traps: traps.map(t => t.hidden ? { panel: t.panel } : { panel: t.panel, owner: t.owner, card: t.card }),
    battle: battle ? { ...battle, choices: Object.fromEntries(Object.entries(battle.choices).filter(([id]) => battle.revealed || id === viewer)) } : undefined,
  };
}

type DefenseMode = 'def' | 'evd';
interface DefenseOutcome { mode: DefenseMode; total: number; lethalCount: number; expectedSum: number }
/**
 * 防御/闪避选择的骰子和分布：枚数来自 diceProfile，点数池按点数限定掩码过滤。
 * 枚数最多 12、每枚最多 6 面，总组合数 ≤ 6^12；计数用 Number 安全保存，比较时转 BigInt 交叉相乘。
 */
function diceSumCounts(faces: number, pool: number[]) {
  let counts = new Map<number, number>([[0, 1]]);
  for (let die = 0; die < faces; die++) {
    const next = new Map<number, number>();
    for (const [sum, count] of counts) for (const face of pool) next.set(sum + face, (next.get(sum + face) ?? 0) + count);
    counts = next;
  }
  return counts;
}
/**
 * 一个防御选项的致死概率与受伤期望。伤害走 damageHp 同一份结算路径：
 * 战斗基础伤害 → 攻击方「造成的」+ 防守方「受到的」战斗伤害调整 → effectiveDamage → bounded 截断；
 * 致死按扣减后的 HP <= 0 判，期望按实际扣减量加权。
 * DEV-289：闪避成功（基础 0）与引擎同一口径——根本不产生伤害，双方的伤害调整也不参与，实际扣减记 0。
 */
function defenseOutcome(s: GameState, defender: string, attacker: string, attack: number, mode: DefenseMode): DefenseOutcome {
  const profile = diceProfile(s, defender, mode);
  const counts = diceSumCounts(profile.faces, profile.pool);
  let total = 0, lethalCount = 0, expectedSum = 0;
  const hp = asNumber(unit(s, defender).hp);
  for (const [sum, count] of counts) {
    total += count;
    const value = sum + profile.modifier;
    const response = value === Infinity ? Infinity : bounded(value, 1);
    const base = combatDamage(attack, response, mode === 'def');
    const actual = base === 0 ? 0 : base === Infinity ? Infinity : bounded(damageAdjusted(s, defender, attacker, base, true));
    if (addNumbers(hp, -actual) <= 0) lethalCount += count;
    expectedSum += count * actual;
  }
  return { mode, total, lethalCount, expectedSum };
}
function compareLethal(a: DefenseOutcome, b: DefenseOutcome) {
  const left = BigInt(a.lethalCount) * BigInt(b.total), right = BigInt(b.lethalCount) * BigInt(a.total);
  return left < right ? -1 : left > right ? 1 : 0;
}
function compareExpected(a: DefenseOutcome, b: DefenseOutcome) {
  const aInf = a.expectedSum === Infinity, bInf = b.expectedSum === Infinity;
  if (aInf || bInf) return aInf === bInf ? 0 : aInf ? 1 : -1;
  const aNum = Number.isNaN(a.expectedSum) ? 0 : a.expectedSum;
  const bNum = Number.isNaN(b.expectedSum) ? 0 : b.expectedSum;
  if (Number.isInteger(aNum) && Number.isInteger(bNum)) {
    const left = BigInt(aNum) * BigInt(b.total), right = BigInt(bNum) * BigInt(a.total);
    return left < right ? -1 : left > right ? 1 : 0;
  }
  return aNum < bNum ? -1 : aNum > bNum ? 1 : 0;
}
/**
 * 真人 2026-12-18 的 CPU 防御策略：任一选项致死概率严格超过 1/3 时，选致死概率最低的；
 * 所有选项都不超过 1/3 时，选受伤期望最低的。恰好 1/3 不算超过。
 * 平手先按另一指标比较，仍平手选防御（沿用旧实现 damage.evd < damage.def ? 'evd' : 'def' 的偏好）。
 */
function chooseDefense(s: GameState, options: { value: string }[], attack: number, defender: string, attacker: string) {
  const candidates = options.filter(option => option.value === 'def' || option.value === 'evd');
  if (!candidates.length) return options[0]?.value;
  const outcomes = candidates.map(option => defenseOutcome(s, defender, attacker, attack, option.value as DefenseMode));
  if (outcomes.length === 1) return outcomes[0].mode;
  const anyRisky = outcomes.some(outcome => BigInt(outcome.lethalCount) * 3n > BigInt(outcome.total));
  let best = outcomes[0];
  for (const candidate of outcomes.slice(1)) {
    const primary = anyRisky ? compareLethal(candidate, best) : compareExpected(candidate, best);
    if (primary < 0) best = candidate;
    else if (primary === 0) {
      const secondary = anyRisky ? compareExpected(candidate, best) : compareLethal(candidate, best);
      if (secondary < 0) best = candidate;
      else if (secondary === 0 && candidate.mode === 'def' && best.mode === 'evd') best = candidate;
    }
  }
  return best.mode;
}
/**
 * FB-070：CPU 在候选里均匀随机挑一项（分叉路线、虫洞目的地这一类没有好坏信号的候选）。
 * 随机走的是引擎自己的种子流 `s.rng`，所以从同一快照重放会挑出同一项，存档续局与逐帧复现都不受影响。
 */
function pickUniform(s: GameState, options: { value: string }[]) {
  if (!options.length) return undefined;
  return options[integer(s, 0, options.length - 1)];
}
/**
 * FB-070：CPU 挑对手用的权重——血量越少越容易被挑（权重 1/(hp+1)）。
 * 原来写死取候选列表第二项（＝席位顺序里的第一个对手），真人说「基本会将目标设为第一个玩家」。
 */
function pickWeakestFoe(s: GameState, foes: { id: string; hp: EffectNumber }[]) {
  const weights = foes.map(foe => 1 / (Math.max(0, asNumber(foe.hp)) + 1));
  let ticket = random(s) * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < foes.length; index++) {
    ticket -= weights[index];
    if (ticket <= 0) return foes[index];
  }
  return foes[foes.length - 1];
}
/**
 * FB-078（真人 2026-11-13 22:15：「目前移动日志显示非常碎，推荐改为一整次移动只显示一条日志（起始与终点，
 * 以及移动的格数）」）：一整次移动（掷骰 → 走完 / 停下）只在结束这一刻写一条日志。
 * 每一步的事件照旧发（棋盘演出、走过的轨迹、分叉预览都按步读它们，见 components/Board.tsx），
 * 只是 `helpers.ts` 的 moveUnit 把走格子那几条标成不进日志。传送不参与这条汇总——它自带一条日志。
 * 计数器一取用就清零，所以 land 写完一条之后 endTurn 不会再补一条；被击倒这类没走到 land 的场合
 * 由 endTurn 兜底补一条，不会重复也不会漏。
 */
function logMovementRun(s: GameState, current: Player) {
  const steps = s.movementRunSteps ?? 0;
  const from = s.movementOrigin;
  s.movementRunSteps = 0;
  if (!steps || !from || from === current.position) return;
  log(s, t('engine.log.move_run', { name: current.name, from, to: current.position, steps }), 'info');
}
export function cpuCommand(s: GameState): PlayerCommand | undefined {
  const choice = s.pending; if (!choice) return;
  // FB-138：随从实例 ID 当 actor 的那几条（随从替战的选卡 / 防御、「本人／随从」定夺）——
  // 按它的主人那一席判 CPU / 断线，策略视图也按那一席取。
  const seatId = pendingSeat(s, choice.actor);
  const actor = s.players.find(p => p.id === seatId);
  if (actor && !actor.cpu && !actor.disconnected) return;
  // 攻击值/当前攻击者取本席位的投影视图；骰子与伤害常驻规则取引擎状态（与既有 stat 读取同口径），不读牌堆顺序或对手选卡。
  const view = getPlayerView(s, seatId); const me = view.players.find(p => p.id === seatId);
  let value = choice.options[0]?.value;
  if (value === undefined) return;
  if (choice.kind === 'defense' && view.battle?.attackRoll !== undefined) {
    const attacker = view.battle.currentAttacker ?? view.battle.attacker;
    value = chooseDefense(s, choice.options, asNumber(view.battle.attackRoll), choice.actor, attacker) ?? value;
  }
  if (choice.kind === 'home') value = 'stop';
  // FB-138：「本人／随从」那次定夺——CPU 固定选随从（获了随从就是为了打；随从不在选项里就本人）。
  if (choice.kind === 'battleSide') value = choice.battle && choice.options.some(option => option.value === choice.battle!.followerId) ? choice.battle!.followerId : 'self';
  // FB-070（真人 2026-11-13 12:12）：分叉路线与虫洞目的地没有好坏信号可判，原来一律取候选第一项
  // （于是 CPU 在同一个分叉口永远往同一个方向拐、也从来不钻虫洞），现在改成在候选里均匀随机。
  if (choice.kind === 'path' || choice.kind === 'warpNode') value = pickUniform(s, choice.options)?.value ?? value;
  if (choice.kind === 'challenge' && me) {
    // 应战条件照旧（我方生命至少比对方高 1 才打），只是在「打谁」这一步不再写死席位顺序里的第一个：
    // 满足条件的对手按血量加权随机，血越少越容易被挑中；一个都不满足仍然 pass。
    const foes = choice.options
      .filter(option => option.value !== 'pass')
      .map(option => view.players.find(p => p.id === option.value))
      .filter((p): p is NonNullable<typeof p> => !!p && asNumber(me.hp) >= asNumber(p.hp) + 1);
    value = foes.length ? pickWeakestFoe(s, foes).id : 'pass';
  }
  if (choice.kind === 'norma' && me) { const goals = tempoNormaGoals(s.settings, me.level); value = me.wins / goals.wins > asNumber(me.stars) / goals.stars ? 'wins' : 'stars'; }
  if ((choice.kind === 'standby' || choice.kind === 'battleCard') && me) {
    // FB-056：CPU 的性价比也算修正后的费用，否则它会挑一张其实付不起的卡，落到人手里反而更差。
    const rules = cardPassiveRules(s, me.id);
    const candidates = choice.options.filter(o => o.value !== 'move' && o.value !== 'skip');
    const candidate = candidates.find(o => {
      const held = me.hand.find(c => c.uid === o.value);
      const c = view.catalog.cards[held?.definitionId ?? ''];
      // 动态费用：CPU 也算这张卡**此刻**的费用（与真人同一份算法），否则它会按一格静态数字挑卡。
      return c && effectiveCardCost(cardBaseCost(s, c, me.id, held?.uid), cardRulesFor(s, rules, held, me.id)) <= Math.max(5, asNumber(me.stars) / 4) && (!c.scripts.some(s => s.body.length > 0 && s.body.every(node => node.op === 'heal' && node.target.op === 'context' && node.target.key === 'self')) || asNumber(me.hp) < Number(stat(s, me.id, 'maxHp')) || choice.kind === 'battleCard');
    });
    value = candidate?.value ?? (choice.kind === 'standby' ? 'move' : 'skip');
  }
  if (choice.kind === 'discard' && me) value = [...choice.options].sort((a, b) => {
    // 弃牌同样按现算的费用比（动态卡的「卡面费用」只是喂给算法的基础值，不代表它此刻值多少星）。
    const cost = (v: string) => {
      const held = me.hand.find(c => c.uid === v);
      return cardBaseCost(s, view.catalog.cards[held?.definitionId ?? ''], me.id, held?.uid);
    };
    return cost(b.value) - cost(a.value);
  })[0].value;
  if (choice.kind === 'effect') {
    // FB-070 复开（真人 2026-11-23 14:03：「实际测试中仍然是针对第一个玩家的情况」）。根因不在「打谁」那一步——那一步
    // 早在 c261980 改成了按血量加权随机；探针 .cache/fb070-probe.ts 跑 60 局：能挑战的对象 97.5% 的时候只有
    // 一个人（`arriveAfterWarp` 只列同一格上的人），打过一遍之后 1 号位被挑到的比例还最低（18.3%，其余三位
    // 25–30%），所以那条修没坏，也本来就没什么可选。真正一直吃第一项的是**效果里那颗「玩家选择」**：
    // 它挂的是 `kind:'effect'` 的 pending，而 cpuCommand 从来没写它的策略 → 一路 `choice.options[0]`。
    // 探针 .cache/fb070-probe2.ts 40 局：这种选择 421 次，**100% 挑第一项**，而第一项 421/421 次就是 1 号位那位
    // （作者接「全部玩家」那种列表时就是按席位排的）——真人看到的「总是针对第一个玩家」正是这里。
    // 改法：均匀随机（走引擎自己的种子流，续局、逐帧复现、观战补播都不受影响）。为什么不判好坏：这份选项是
    // 作者自己接的，可能是「选一个对手造成伤害」也可能是「选一个人回复」，CPU 没有立场替作者假定那个效果是正是负；
    // 要加倾向（优先不选自己／优先最弱的对手）说一声，那是一行判据的事。
    // 「展示列表」例外：没有东西可挑，CPU（与超时接管）直接按「确认」走。
    // FB-138：「重复获得——保留哪一份随从」也是固定档——CPU 一律保留新获得的那份（两个选项的 value 是它的标记）。
    // FB-149：多选——在 [下限, 上限]（夹到选项数）里随机取个数、再随机取那几项；
    // 两取都走引擎种子流（续局、逐帧复现不受影响）。下限 0 时可能取 0 项（空结果）。
    if (choice.multi) {
      const hi = Math.min(choice.multi.max, choice.options.length);
      const lo = Math.min(choice.multi.min, hi);
      const pool = [...choice.options];
      const picked: string[] = [];
      for (let i = 0, count = integer(s, lo, hi); i < count && pool.length; i++) picked.push(pool.splice(integer(s, 0, pool.length - 1), 1)[0].value);
      return { id: `cpu-${choice.id}`, choiceId: choice.id, value: picked[0] ?? CHOICE_SKIP_VALUE, values: picked };
    }
    if (choice.options.length === 2 && choice.options[0]?.value === 'follower-current' && choice.options[1]?.value === 'follower-new') value = 'follower-new';
    else value = choice.displayOnly === true ? CHOICE_SKIP_VALUE : pickUniform(s, choice.options)?.value ?? value;
  }
  return { id: `cpu-${choice.id}`, choiceId: choice.id, value };
}
