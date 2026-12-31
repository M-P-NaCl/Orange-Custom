import { resolveRegion, regionHits, regionAnswer, transformedRegion, type Region } from '../shared/regions';
import { isMusicValue, containsMusic } from '../shared/music';
import { COMMAND_VALUE_LIMIT, CHOICE_SKIP_VALUE, EFFECT_LIMIT, EVENT_FIELD_DEFAULTS, type Activation, type CardInstance, type CardDefinition, type CardZone, type CustomEffectCueStep, type CustomEffectStep, type Definition, type EffectContext, type EffectNumber, type EventField, type Expr, type FollowerInstance, type GameState, type Hook, type PassiveEffect, type PassiveStat, type ReserveDefinition, type Script, type Statement, type Value } from '../shared/types';
import { cardUseRestriction, effectiveCardCost, emptyCardPassiveRules, type CardPassiveRules } from '../shared/cardUseRules';
// FB-058：「属性固定」能钉哪些属性、固定值怎么夹，判定与措辞都在 shared/statFixes.ts（与 cardUseRules 同一个思路）。
import { emptyStatFixes, type StatFixes } from '../shared/statFixes';
// FB-131：「伤害调整」的范围勾选与合并顺序——判定与措辞都在 shared/damageRules.ts（同一个思路）。
import { damageScopeMatches, DAMAGE_NO_LIMIT, DAMAGE_AMOUNT_LIMIT, type DamageAdjustment, type DamageDirection } from '../shared/damageRules';
// 2026-12-09：「常驻属性修正」的运算合并——判定与措辞都在 shared/statRules.ts（同一个思路）。
import { effectiveStat, STAT_AMOUNT_LIMIT, defaultStatOperator, type StatAdjustment } from '../shared/statRules';
// DEV-295（真人 2026-12-31）：「目标检测/升级」节点照家园分支那一份节奏口径读 Norma 目标与跳档
//（tempoNormaGoals／tempoNextLevel／tempoBossLevel／isTurboTempo，与 game.ts 的家园判定同源）。
import { isTurboTempo, tempoBossLevel, tempoNormaGoals, tempoNextLevel } from '../shared/matchSettings';
import { t } from '../shared/text';
import { integer, shuffle } from '../shared/random';
import { consumeReserves, endReserves, findReserve, grantReserve } from './reserves';
import { inlineReserveScope } from '../shared/inlineReserves';
import { addNumbers, asNumber, displayValue, isInfinite, storeNumber } from '../shared/effectValues';
import { acceptsEffectHook, acceptsPassiveNode, eventGraphForScript, eventGraphsForHook, graphTriggerLocation, hasOwnTurn, isRecordOnlyEvent, passiveRecipient } from '../shared/effectRoots';
import { activeAvailableTo, bounded, applyWorkMusic, applyFieldMusic, cardAcquireHookEvents, cardEvent, cardPassiveRules, changeHp, changeStars, context, damageHp, discardCard, drawCards, healHp, handHolder, isFollowerInstance, logDiscard, moveUnit, log, player, reconcileMaxHp, refreshDeck, refreshFollowerActives, refreshGiftActives, removeDisabled, removeFollowerActives, reserveGainHookEvent, roll, stat, presentationOrigin, perspectiveCharacterId, uid, unit, unitName, type HookEvent } from './helpers';
import { BLANK_HYPER_ID, resolveCardDefinition } from '../shared/blankHyper';
import { executeGraph, type GraphTraceData } from './graphRuntime';
// 动态费用（真人 2026-11-19）：「使用卡片」节点扣星前要取这张卡此刻的基础费用，与 game.ts 出牌那条同源。
import { cardBaseCost } from './cardCost';
import { DURATION_LABELS, FLASH_KIND_LABELS, SEAT_COLORS, STAT_LABELS } from '../shared/labels';
// DEV-141（FB-121）：「展示特效」那条退让梯子（挂在谁／落在哪格／读不到就退到画面中央）只在
// shared/effectFlashes.ts 写一份，引擎与界面读的是同一个结果——那边只算数据，画法在 components/Board.tsx。
// DEV-228 重设计：「自定义特效」借同一条退让梯子的那段去掉（落点全由代码给）；JS 沙箱与
// CSS 作用域口径在 shared/customEffectRuntime.ts 一份，参数／对局快照／解析器（world）也从那里来。
import { flashColor, resolveFlash } from '../shared/effectFlashes';
import { CUSTOM_EFFECT_LIMITS, runCustomScript, type CustomGameSnapshot, type CustomScriptWorld } from '../shared/customEffectRuntime';
// FB-066：「限时属性调整」内部那份合成储备的定义与「不弹储备窗」的口径集中在 shared/statTuning.ts。
import { GLOBAL_EFFECT_OWNER } from '../shared/types';
import { skipsReservePopup, statTuneDefinition, statTuneId } from '../shared/statTuning';
// DEV-241：内置主动效果挂在角色／礼物卡身上、不进目录 actives——按 ID 反查收在 shared/active.ts 一处。
import { findActiveDefinition } from '../shared/active';
import { findCard, objectId, ref } from './graphObjects';
import { isReference } from '../shared/graph/types';

// DEV-244：主动效果使用弹窗（横幅格式）。待机／战斗选卡打出主动效果、以及「使用主动效果」节点
// 都走这一条——在 onPlay 结算之前先报，于是右上角横幅先出现、效果结算随后。
function logActiveUse(s: GameState, actorId: string, name: string) {
  log(s, t('active.use_cue', { actor: unitName(s, actorId), name }), 'card', { player: actorId, presentation: { type: 'activeUse', actor: actorId, name } });
}

export interface TraceStep { blockId?: string; op: string; variables: Record<string, Value>; step: number; sourceId: string; graph?: GraphTraceData }
export interface EffectTrace { steps: TraceStep[]; operations: number; error?: string; blockId?: string; sourceId?: string; graphDefinitionId?: string; waiting?: boolean }
type ChoiceOption = NonNullable<GameState['pending']>['options'][number];
class NeedChoice extends Error {
  area?: Region;
  areaPositions?: Record<string,{position:string;ko:boolean}>;
  sourceId?: string;
  /** FB-149：「玩家选择（多选）」／「公开列表（多选）」——这次选择挑多项；pending 据此给出多选弹窗、个数提示与「不选择」（下限 0 时）。 */
  multi?: { min: number; max: number };
  /** 「玩家选择」设为「可选」：这次选择可以不选，界面据此给出「不选择」按钮（提交 CHOICE_SKIP_VALUE）。 */
  /** 「展示列表」：只展示给 actor 看、只确认不挑选，界面只留一枚「确认」（同样提交 CHOICE_SKIP_VALUE）。 */
  constructor(public actor: string, public options: ChoiceOption[], public label: string, public publicView?: boolean, public optional?: boolean, public displayOnly?: boolean) { super(label); }
}
class ScriptFault extends Error { constructor(message: string, public sourceId: string, public blockId?: string) { super(message); } }
// FB-021：骰子点数限定的位掩码（1–6 对应 bit 0–5），非法项忽略。
function diceFacesMask(faces?: string[]): number { return (faces ?? []).reduce((bits, face) => { const value = Number(face); return value >= 1 && value <= 6 ? bits | (1 << (value - 1)) : bits; }, 0); }
interface Job { source: Definition; hook: Hook; context: EffectContext; script?: Script }
export function findDefinition(s: GameState, id: string): Definition | undefined { return s.catalog.cards[id] ?? s.catalog.characters[id] ?? s.catalog.maps[id] ?? findReserve(s.catalog, id) ?? findActiveDefinition(s.catalog, id); }
function grantableReservesOf(s: GameState, sourceId: string): ReserveDefinition[] {
  return inlineReserveScope(findDefinition(s, sourceId), [...Object.values(s.catalog.cards), ...Object.values(s.catalog.characters)]);
}

function effectChoices(s: GameState, values: Exclude<Value, Value[]>[], characterId?: string) {
  const groups = new Map<string, Set<string>>();
  const distinct: { text: string; kind: string; value: Exclude<Value, Value[]> }[] = [];
  for (const value of values) {
    const text = displayValue(value);
    const kind = isReference(value) ? value.$ref : isInfinite(value) || typeof value === 'number' ? t('engine.plain_30') : typeof value === 'boolean' ? t('engine.plain_31') : t('engine.plain_32');
    const group = groups.get(text) ?? new Set<string>();
    if (group.has(kind)) continue;
    group.add(kind);
    groups.set(text, group);
    distinct.push({ text, kind, value });
  }
  const used = new Set<string>();
  let sequence = 0;
  return distinct.map(({ text, kind, value }) => {
    // Preserve existing short answer IDs for games saved while waiting on a choice.
    // 「可选」的跳过哨兵也不许被真实选项占用——占了的话「不选择」与「选了那一项」就分不开了。
    let id = text;
    if (id.length > COMMAND_VALUE_LIMIT || id === CHOICE_SKIP_VALUE || used.has(id)) {
      do { id = `effect-option-${sequence++}`; } while (groups.has(id));
    }
    used.add(id);
    // FB-052：卡片引用先按实例上的 definitionId 现取定义（空白 Hyper 走合成那份），取不到才回落成引用原文。
    const cardName = (instanceUid: string) => resolveCardDefinition(s.catalog, findCard(s, instanceUid)?.card.definitionId ?? instanceUid, characterId)?.name;
    const label = isReference(value) ? s.players.find(p => p.id === value.id)?.name ?? cardName(value.id) ?? findReserve(s.catalog, s.reserves?.find(r => r.id === value.id)?.definitionId ?? value.id)?.name ?? value.id : typeof value === 'string'
      ? s.players.find(p => p.id === value)?.name ?? s.npcs.find(n => n.id === value)?.characterId ?? (text || t('engine.plain_33'))
      : text;
    return { value, option: { value: id, label: groups.get(text)!.size > 1 ? `${label}（${kind}）` : label } };
  });
}

function listeners(s: GameState, event: HookEvent): Job[] {
  const jobs: Job[] = [];
  const add = (id: string, self: string, reserveInstanceId?: string, cardInstanceId?: string, ignoreAcquireFilter = false) => {
    const source = findDefinition(s, id);
    // DEV-75（真人 11-19 02:18：「给卡片响应的事件添加一个种类『获得此卡时』。可以用于即时显示卡片标记等状态」）：
    // 这一条只属于**被拿到手里的那一张实例**，所以先按实例 ID 筛掉其余订阅者——作者不用再在图上比
    // 「事件卡片实例 ID == 这张卡片实例」（那是「有玩家获得卡片后」那种全局事件的写法）。
    // 放在最前面：角色、地图、储备效果与已经插到地图上的旗帜手上那份实例根本不存在，一并挡掉，
    // 与 shared/effectRoots.ts 里「只有卡片本体能订阅」那条互为两道门（界面不给出、跑起来也不响）。
    if (event.hook === 'onAcquire' && !ignoreAcquireFilter && cardInstanceId !== event.context.event?.eventCardUid) return;
    // DEV-133（真人 2026-11-30：「给储备效果的响应事件中增加『获得此效果时』的事件」）：同一款做法用在储备上——
    // 这一条只属于**刚被授予的那一份储备实例**，所以先按实例 ID 筛掉其余订阅者。于是同一位玩家身上同定义的
    // 另一份实例（交叉型各实例独立）、别的作品名下那份实例都不会被连带触发；能挂上这条的本来也只有储备效果自己
    // （`shared/effectRoots.ts` 的 acceptsEffectHook 只认 `kind === 'reserve'`），这里是第二道门。
    if (event.hook === 'onReserveGain' && reserveInstanceId !== event.context.reserveInstanceId) return;
    // FB-062（真人 11-13 00:18）：手牌里的 BANNER 只订阅「使用卡片时」。此前它和 GIFT 一样以全功率订阅标准事件全集，
    // 卡在手上就能扣血、扣星、移动，比 FB-020 给普通卡片定的「只读记录」还宽；插上地图（下面遍历 s.banners 那条循环）才开始响应其余事件。
    // GIFT 仍按 FB-020 第六波的既有口径在手上全功率生效；BANNER 的常驻修正本来就只认已放置那份，没在这条循环里。
    // DEV-75 开的一个小口子：手牌里的旗帜卡也能听见「获得此卡时」，但下面 isRecordOnlyEvent 把它按只读记录跑——
    // 旗子在手里能给自己打个标记，仍然改不了血、扣不了星，不与 FB-062 打架。
    // FB-143：场地卡在手未展开时与旗帜同口径——只响应 onPlay/onAcquire（onAcquire 只读记录）；
    // 展开场地后由下面 `s.field` 那条循环按全功率挂上，其余事件才生效。
    const specialHook = event.hook === 'onPlay' || event.hook === 'onAcquire';
    const placedCard = source?.kind === 'card' && (source.cardType === 'banner' || source.cardType === 'field');
    const graphs = source?.kind === 'card' ? eventGraphsForHook(source, event.hook) : [];
    // 新选项按事件图区分响应位置；onPlay/onAcquire 沿用既有专属入口，不做位置过滤。
    if (source && !s.disabled.includes(id) && acceptsEffectHook(source, event.hook)) {
      const scripts = source.scripts.filter(v => v.event === event.hook);
      if (!scripts.length) return;
      // FB-020（第三轮返工）：手牌里的普通卡片（非 GIFT / BANNER）也订阅标准事件，但以「只读记录」模式执行：
      // 绑定这张实例（卡片记录写它自己），triggerRecord 门控禁一切改变游戏状态的操作。GIFT 一并绑定实例便于记录。
      const bind = cardInstanceId !== undefined && (source.kind === 'card');
      // 同一事件的手卡／场上两张图分别生成 Job，避免运行时只认第一张同 hook 的图。
      const split = graphs.length > 1 && !specialHook;
      const candidates = split
        ? scripts.map(script => ({ script, graph: eventGraphForScript(source, script) }))
        : [{ script: undefined, graph: graphs[0] }];
      for (const candidate of candidates) {
        const triggerLocation = graphTriggerLocation(candidate.graph);
        if (placedCard && !specialHook && ((cardInstanceId !== undefined && triggerLocation !== 'hand') || (cardInstanceId === undefined && triggerLocation !== 'field'))) continue;
        jobs.push({ source, hook: event.hook, context: { ...event.context, self, reserveInstanceId, ...(bind ? { cardInstanceId } : {}), ...(bind && isRecordOnlyEvent(source, event.hook, candidate.graph) ? { triggerRecord: true } : {}) }, ...(candidate.script ? { script: candidate.script } : {}) });
      }
    }
  };
  for (const p of s.players) {
    add(p.characterId, p.id);
    for (const c of p.hand) add(c.definitionId, p.id, undefined, c.uid);
  }
  for (const n of s.npcs) if ((s.battle && [s.battle.attacker, s.battle.defender].includes(n.id)) || (event.hook==='afterBattle'&&[event.context.eventPlayer,event.context.target].includes(n.id))) add(n.characterId, n.id);
  // FB-138：随从那件角色照野怪 / Boss 那条订阅事件（在战斗里或「战斗结束后」命中它时才挂上）。
  for (const p of s.players) if (p.follower && !p.follower.removed && ((s.battle && [s.battle.attacker, s.battle.defender].includes(p.follower.id)) || (event.hook==='afterBattle'&&[event.context.eventPlayer,event.context.target].includes(p.follower.id)))) add(p.follower.characterId, p.follower.id);
  add(s.mapId, event.context.eventPlayer);
  for (const banner of s.banners) add(banner.card.definitionId, banner.owner);
  // FB-143：场上唯一生效的场地卡按全功率响应全部事件（展开后不再受在手只读/只响应两条的限制）。
  if (s.field) add(s.field.card.definitionId, s.field.owner, undefined, undefined, true);
  for (const reserve of s.reserves ?? []) add(reserve.definitionId, reserve.owner, reserve.id);
  for (const inst of s.actives ?? []) {
    const source = findDefinition(s, inst.definitionId);
    if (source?.kind === 'active' && event.hook !== 'onPlay' && source.scripts.some(v => v.event === event.hook)) {
      jobs.push({ source, hook: event.hook, context: { ...event.context, self: inst.owner, triggerRecord: true } });
    }
  }
  return jobs;
}

function effectRunner(
  s: GameState,
  sourceId: () => string,
  tick: (node?: { id?: string; op?: string }, vars?: Record<string, Value>, graph?: GraphTraceData) => void,
  hooks: HookEvent[],
  jobs: Job[],
  answers: string[],
  // FB-056：常驻图里除了「属性修正」这条数值通道，还要能收集「使用卡片限制 / 使用费用修正」这两条规则，
  // 所以求值上下文既能按 stat 取一个数，也能按 rules 收一批记录（`stat: 'cardRules'` 那趟查询就走后者）。
  // FB-058：再加第三种收集模式 `stat: 'statFixes'` —— 收的是「属性固定」那份属性→固定值的表（fixes）。
  // FB-131：第四种 `stat: 'damageRules'` —— 收的是「伤害调整」那批记录（damage）；`combat` 与
  // `damageDirection` 是这趟查询的口径（哪种伤害、哪个方向），收集时按它们过滤。
  // 2026-12-09：第五种形态——`adjustments` 数组收「常驻属性修正」的逐颗运算记录（stat 仍是那条属性 /
  // 骰子数量），合并顺序与「能力固定最后」在 shared/statRules.ts 里做，这里只负责收集。
  passive?: { stat: PassiveStat | 'cardRules' | 'statFixes' | 'damageRules'; recipient: string; isPlayer: boolean; defaultTarget: Expr | 'all'; total: number; purpose?: string; rules?: CardPassiveRules; fixes?: StatFixes; damage?: DamageAdjustment[]; combat?: boolean; damageDirection?: DamageDirection; adjustments?: StatAdjustment[]; /** FB-138：共用随从的那趟查询里多看一眼它的主人——「self / all / seat」对主人那份来源也成立。 */ sharedOwner?: string },
  // FB-020：正在使用、已离开手牌与牌堆的卡片实例（出牌瞬间仍要能读写卡片记录）。
  find: (state: GameState, id: string) => ReturnType<typeof findCard> = findCard,
  useCard: (value: Value, actor: string, config: Record<string, unknown>) => boolean = () => { throw new Error(t('engine.error_operation_not_passive')); },
  // DEV-241 修复：「使用主动效果」节点要在**当前状态**上就地跑那份 onPlay（与「使用卡片」同一条在途通道）。
  // 原先它递归调 executeEffect 并把返回值丢掉——主动效果自己的效果跑在一份克隆上、当场蒸发。
  runJob: (job: Job) => void = () => {},
) {
  let answerIndex = 0;
  const numeric = (v: Value) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(t('engine.error_value_not_finite')); return bounded(v, -1_000_000); };
  const ordered = (value: Value) => isInfinite(value) ? asNumber(value) : numeric(value);
  const resultNumber = (value: number) => Number.isFinite(value) ? storeNumber(bounded(value, -1_000_000)) : storeNumber(value);
  const textId = (v: Value) => { if (typeof v !== 'string') throw new Error(t('engine.error_id_not_text')); return v; };
  const list = (v: Value): Value[] => { if (!Array.isArray(v) || v.length > 256) throw new Error(t('engine.error_list_too_long')); return v; };
  const reserveFor = (ctx: EffectContext) => s.reserves?.find(effect => effect.id === ctx.reserveInstanceId);
  function giveCard(ctx: EffectContext, target: string, cardId: string): Value {
    const recipient = player(s, target);
    const blank = cardId === BLANK_HYPER_ID;
    if (blank) cardId = s.catalog.characters[recipient.characterId]?.hyperId ?? BLANK_HYPER_ID;
    if (!s.catalog.cards[cardId]) throw new Error(t('engineconv.1043', { p0: cardId }));
    if (recipient.hand.length >= 256) throw new Error(t('engine.error_hand_overflow_limit'));
    if (s.disabled.includes(cardId)) return null;
    const card: CardInstance = { uid: uid(s, 'c'), definitionId: cardId, generated: true, ...(blank && { blank: true }) };
    recipient.hand.push(card);
    refreshGiftActives(s, recipient.id);
    // DEV-75：效果「生成卡片」发到手，同样算这张卡被获得（空白定义生成的那份也一样）。
    hooks.push(...cardAcquireHookEvents(s, context(s, recipient.id, recipient.id, 0, { ...cardEvent(card), eventActor: ctx.self, eventMethod: 'generate' })));
    // FB-144：生成卡片留一条对局日志并弹一次窗（「生成了 N 张卡片」，与抽牌／弃牌同档）。来源标签照 presentationOrigin 那套。
    const origin = presentationOrigin(s, sourceId());
    log(s, t('engine.log.card_generated', { count: 1 }), 'card', { player: recipient.id, sourceId: sourceId(), presentation: { type: 'cardGenerated', actor: recipient.id, count: 1, ...(origin && { source: origin }) } });
    return ref('card', card.uid);
  }
  // FB-020：卡片实例随行的记录存储（记忆 scope 'card'、写入与手牌标记共用）。
  const cardRecord = (ctx: EffectContext): Record<string, Value> => {
    if (!ctx.cardInstanceId) throw new Error(t('engine.error_card_memory_needs_instance'));
    const found = find(s, ctx.cardInstanceId);
    if (!found) throw new Error(t('engine.error_card_instance_gone'));
    return found.card.memory ??= Object.create(null);
  };
  function evaluate(expr: Expr, ctx: EffectContext, vars: Record<string, Value>, depth = 0): Value {
    if (passive && !acceptsPassiveNode(expr)) throw new Error(t('engine.error_expression_not_passive'));
    tick(expr); if (depth > 48) throw new Error(t('engine.error_expression_too_deep'));
    const ev = (e: Expr) => evaluate(e, ctx, vars, depth + 1);
    switch (expr.op) {
      case 'literal': return expr.value;
      case 'variable': if (!Object.hasOwn(vars, expr.name)) throw new Error(t('engineconv.1048', { p0: expr.name })); return vars[expr.name];
      // FB-020：scope 'card' 读写卡片实例随行的记录；触发记录里禁用随机与投骰。
      case 'memory': {
        if (expr.scope === 'card') return (ctx.cardInstanceId ? find(s, ctx.cardInstanceId)?.card.memory : undefined)?.[expr.name] ?? 0;
        return (ctx.reserveInstanceId ? reserveFor(ctx)?.memory : s.memory[`${sourceId()}:${ctx.self}`])?.[expr.name] ?? 0;
      }
      case 'context':
        if (expr.key === 'chapter') return s.chapter;
        if (expr.key === 'layers') return reserveFor(ctx)?.layers ?? 0;
        if (expr.key === 'cardInstance') return ctx.cardInstanceId ?? '';
        if (expr.key === 'players') return s.players.map(p => p.id);
        if (expr.key === 'opponents') return s.players.filter(p => p.id !== ctx.self).map(p => p.id);
        if (expr.key === 'panels') return s.catalog.maps[s.mapId].panels.map(p => p.id);
        if (expr.key === 'hand') return s.players.find(p => p.id === ctx.self)?.hand.map(c => c.uid) ?? [];
        if (expr.key === 'battleOpponent') {
          const pair = ctx.battleParticipants ?? (s.battle && [s.battle.attacker, s.battle.defender]);
          return pair?.[0] === ctx.self ? pair[1] : pair?.[1] === ctx.self ? pair[0] : '';
        }
        if (expr.key === 'eventActor') return ctx.event?.eventActor ?? ctx.eventPlayer;
        if (expr.key === 'eventTarget') return ctx.event?.eventTarget ?? ctx.target;
        if (Object.hasOwn(EVENT_FIELD_DEFAULTS, expr.key)) {
          const key = expr.key as EventField;
          return ctx.event?.[key] ?? EVENT_FIELD_DEFAULTS[key];
        }
        if (expr.key === 'self' || expr.key === 'amount' || expr.key === 'panel') return ctx[expr.key];
        throw new Error(t('engine.error_context_field_removed'));
      case 'read': return stat(s, textId(ev(expr.target)), expr.stat, !passive);
      case 'reserveLayers': {
        const target = unit(s, textId(ev(expr.target)));
        return (s.reserves ?? []).reduce((total, reserve) => reserve.owner === target.id && reserve.definitionId === expr.reserveId
          ? total + reserve.layers : total, 0);
      }
      case 'random': { if (ctx.triggerRecord) throw new Error(t('engine.error_random_in_trigger_record')); const min = numeric(ev(expr.min)); const max = numeric(ev(expr.max)); if (max < min) throw new Error(t('engine.s100')); return integer(s, min, max); }
      case 'rollDie': {
        if (ctx.triggerRecord) throw new Error(t('engine.error_roll_in_trigger_record'));
        const id = textId(ev(expr.target));
        const name = unitName(s, id);
        if (hooks.length + jobs.length >= 1024) throw new Error(t('engine.error_effect_queue_overflow'));
        const { raw, dice: rolledDice } = roll(s, id, 'none', hooks, 1, ctx.self, 'script');
        log(s, t('engine.log.effect_roll', { name, raw }), 'roll', { player: id, die: raw, presentation: { type: 'roll', actor: id, purpose: t('engine.s101'), raw, total: raw, dice: rolledDice } });
        return raw;
      }
      case 'not': return !ev(expr.value);
      case 'list': return expr.items.map(ev);
      case 'length': return list(ev(expr.list)).length;
      case 'at': { const items = list(ev(expr.list)); const i = numeric(ev(expr.index)); if (i < 0 || i >= items.length) throw new Error(t('engine.error_list_index_out_of_range')); return items[i]; }
      case 'binary': {
        const left = ev(expr.left); const right = ev(expr.right);
        switch (expr.operator) {
          // FB-067（真人 11-13 01:23，11-13 02:0x 改口径：拼接进现有算法表，不另开一档模式）：
          // 两个操作数按 displayValue 那套现成读法转成文本再首尾相连（对象引用取它的 ID、数字按界面那样写）。
          case 'concat': if (containsMusic(left) || containsMusic(right)) throw new Error(t('music.only_property')); return displayValue(left) + displayValue(right);
          case '==': return isInfinite(left) && isInfinite(right) ? left.infinity === right.infinity : left === right;
          case '!=': return isInfinite(left) && isInfinite(right) ? left.infinity !== right.infinity : left !== right;
          case 'and': return !!left && !!right; case 'or': return !!left || !!right;
          // FB-019：「包含」让条件分支直接判断标签列表是否含某文本，或文本是否含子串。
          case 'contains': return Array.isArray(left) ? left.some(item => JSON.stringify(item) === JSON.stringify(right)) : typeof left === 'string' && typeof right === 'string' && right.length > 0 && left.includes(right);
          case '+': return resultNumber(addNumbers(ordered(left), ordered(right)));
          case '-': return resultNumber(addNumbers(ordered(left), -ordered(right)));
          case '*': {
            const product = ordered(left) * ordered(right);
            if (Number.isNaN(product)) return 0;
            return resultNumber(product);
          }
          case '/':
          case '%': {
            const dividend = ordered(left);
            const divisor = ordered(right);
            if (divisor === 0) throw new Error(t('engine.error_divide_by_zero'));
            if (expr.operator === '/') return Number.isFinite(divisor) ? resultNumber(dividend / divisor) : 0;
            if (!Number.isFinite(dividend)) return 0;
            return Number.isFinite(divisor) ? storeNumber(dividend % divisor) : dividend;
          }
          case '<': return ordered(left) < ordered(right); case '<=': return ordered(left) <= ordered(right);
          case '>': return ordered(left) > ordered(right); case '>=': return ordered(left) >= ordered(right);
        }
      }
    }
  }
  function run(nodes: Statement[], ctx: EffectContext, vars: Record<string, Value>, depth = 0): void {
    if (depth > 32) throw new Error(t('engine.error_node_too_deep'));
    const ev = (expr: Expr) => evaluate(expr, ctx, vars);
    // FB-057：「玩家选择」与「公开列表」共用这一份选项准备——选项全是卡片时要标出卡片定义与来源区域，
    // 界面才画得出卡面与「来源 · 卡组」那类标签（FB-025 / 027 / 052 一路口径，这里只是搬出来共用，判据一字未改）。
    // 真人 2026-12-15：「玩家选择」多了一颗「操作者」输入——选项的视角（卡片在谁手里算 ownHand、
    // 空白 Hyper 按谁的视角命名）改按**进行选择的这位玩家**算；缺省仍是效果拥有者（ctx.self），
    // 「公开列表」「展示列表」与没接操作者的旧作品一字不变。
    const cardPickOf = (value: Exclude<Value, Value[]>, perspective: string): { definitionId: string; zone: CardZone } | undefined => {
      const id = typeof value === 'string' ? value : isReference(value) ? value.id : '';
      if (!id) return undefined;
      const found = find(s, id);
      if (found) {
        const zone: CardZone = found.owner ? (found.owner.id === perspective ? 'ownHand' : 'otherHand')
          : found.location === 'deck' ? 'deck'
          : found.location === 'discard' ? 'discard'
          : found.location === 'trap' ? 'trap'
          : found.location === 'banner' ? 'banner'
          : found.location === 'field' ? 'field' : 'playing';
        return { definitionId: found.card.definitionId, zone };
      }
      return isReference(value) && value.$ref === 'cardDefinition' && s.catalog.cards[id] ? { definitionId: id, zone: 'definition' } : undefined;
    };
    const preparedChoices = (options: Expr, perspective = ctx.self) => {
      const values = list(ev(options)).map(value => { if (Array.isArray(value)) throw new Error(t('engine.error_choice_value_type')); return value; });
      const choices = effectChoices(s, values, perspectiveCharacterId(s, perspective));
      if (!choices.length) throw new Error(t('engine.error_no_choices'));
      const picked = choices.map(choice => cardPickOf(choice.value, perspective));
      const allCards = choices.length > 0 && picked.every(card => card !== undefined);
      // FB-136：只给同一种、可在棋盘定位的对象列表加标记；回答仍提交原选项值。
      const targets = choices.map(({ value }) => {
        const id = typeof value === 'string' ? value : isReference(value) ? value.id : '';
        const kind = isReference(value) ? value.$ref : undefined;
        if ((!kind || kind === 'player' || kind === 'unit') && s.players.some(player => player.id === id)) return { kind: 'player' as const, id };
        if ((!kind || kind === 'panel') && s.catalog.maps[s.mapId].panels.some(panel => panel.id === id)) return { kind: 'panel' as const, id };
        return undefined;
      });
      const allTargets = targets.every(target => target && target.kind === targets[0]?.kind)
        && new Set(targets.map(target => target?.id)).size === choices.length;
      // FB-052：卡名按视角角色的定义现取，空白 Hyper 那份写「空白 · X」而不是实例 ID（原来是 h36 这种）。
      const marked = choices.map((choice, index) => allCards
        ? { ...choice.option, label: resolveCardDefinition(s.catalog, picked[index]!.definitionId, perspectiveCharacterId(s, perspective))?.name ?? choice.option.label, card: true, cardId: picked[index]!.definitionId, cardZone: picked[index]!.zone }
        : allTargets ? { ...choice.option, boardTarget: targets[index] } : choice.option);
      return { choices, marked };
    };
    const chosenOf = (choices: ReturnType<typeof effectChoices>, answer: string) => choices.find(choice => choice.option.value === answer)
      ?? (answer.length > COMMAND_VALUE_LIMIT ? choices.find(choice => displayValue(choice.value) === answer) : undefined);
    // FB-149：多选的「下限 / 上限」——把两颗端口的值夹进 [0, 选项数]（下限 ≤ 上限）。
    // 无穷上限＝全选、无穷下限＝0；非数值回退缺省（1 / 256）。
    const multiBounds = (minExpr: Expr | undefined, maxExpr: Expr | undefined, count: number) => {
      const num = (expr: Expr | undefined, fallback: number) => {
        if (expr === undefined) return fallback;
        const value = ev(expr);
        if (isInfinite(value)) return value.infinity === 1 ? count : 0;
        const n = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(n) ? n : fallback;
      };
      const lo = bounded(num(minExpr, 1), 0, count);
      return { min: lo, max: bounded(num(maxExpr, 256), lo, count) };
    };
    // FB-149：解码多选提交的答案——跳过哨兵＝空选（只有下限为 0 才合法）；否则是选项值组成的 JSON 数组。
    // 返回按**清单顺序**排好的被选项（变量写入的就是这些选项的原值），个数与边界不符当场报错。
    const parseMulti = (answer: string, choices: ReturnType<typeof effectChoices>, bounds: { min: number; max: number }) => {
      const invalid = () => new Error(t('engine.error_choice_invalid'));
      if (answer === CHOICE_SKIP_VALUE) { if (bounds.min > 0) throw invalid(); return []; }
      let ids: unknown;
      try { ids = JSON.parse(answer); } catch { throw invalid(); }
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw invalid();
      const unique = [...new Set(ids)];
      const byId = new Map(choices.map(choice => [choice.option.value, choice]));
      if (unique.some(id => !byId.has(id)) || unique.length < bounds.min || unique.length > bounds.max) throw invalid();
      const picked = new Set(unique);
      return choices.filter(choice => picked.has(choice.option.value));
    };
    for (const node of nodes) {
      if (passive && !acceptsPassiveNode(node)) throw new Error(t('engine.error_operation_not_passive'));
      // FB-020：在手触发只执行记录类操作（图入口 'graph' 内部的语句仍逐个过本白名单），任何改变游戏状态的行为都在此拦截。
      if (ctx.triggerRecord && !['remember', 'set', 'if', 'log', 'notice', 'showEffect', 'customEffect', 'setMarker', 'graph'].includes(node.op)) throw new Error(t('engine.error_hand_trigger_record_only'));
      tick(node, vars);
      const currentSource = sourceId();
      switch (node.op) {
        case 'graph': {
          const definition = findDefinition(s, sourceId());
          if (!definition?.effectGraph) throw new Error(t('engine.error_graph_document_missing'));
          executeGraph(definition.effectGraph, node.graphId, {
            state: s, context: ctx, definition, passive: !!passive,
            // FB-020：图运行期同样解析「正在使用」的在途卡片实例。
            findCard: find,
            tick: (entry, graph, variables, data) => tick({ id: entry.id, op: entry.type }, variables, data),
            evaluate: (expression, variables) => evaluate(expression, ctx, variables),
            execute: (statement, variables) => run([statement], ctx, variables, depth + 1),
            operation: (op, inputs, config, variables, id) => {
              // FB-020：这几条特例会在进入 run() 白名单前先改状态，触发上下文里直接拒绝。
              // FB-032：notice 与 log 一样只发布信息、不动游戏状态，所以在手记录图里也允许。
              // DEV-141（FB-121）：showEffect 同理——只往棋盘上画一次，不写状态、不产生等待。
              // DEV-228：customEffect 同档放行（只读记录图里也播得了一次自定义特效）。
              if (ctx.triggerRecord && op !== 'setMarker' && op !== 'log' && op !== 'notice' && op !== 'showEffect' && op !== 'customEffect') throw new Error(t('engine.error_hand_trigger_record_only'));
              if (op === 'selectArea') {
                if (passive || ctx.triggerRecord) throw new Error(t('engine.error_operation_not_passive'));
                const panels = s.catalog.maps[s.mapId].panels;
                const baseRegion = resolveRegion(config, inputs, value => {
                  if (!isReference(value) || !['player','unit','panel'].includes(value.$ref)) throw new Error(t('region.invalid'));
                  const id = value.$ref === 'panel' ? value.id : s.players.find(p => p.id === value.id)?.position;
                  const point = panels.find(p => p.id === id); if (!point) throw new Error(t('region.invalid')); return point;
                });
                const actor = inputs.actor === null ? ctx.self : isReference(inputs.actor) && ['player','unit'].includes(inputs.actor.$ref) ? inputs.actor.id : '';
                if (!s.players.some(p => p.id === actor)) throw new Error(t('region.invalid'));
                if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
                const interactive = baseRegion.movable || baseRegion.rotatable && !(baseRegion.shape === 'sector' && baseRegion.aperture === 360);
                const answer = interactive ? answers[answerIndex++] : undefined;
                if (answer === undefined && interactive) {
                  const choice = new NeedChoice(actor, [{value:regionAnswer(baseRegion),label:t('region.confirm')}], t('region.title')); choice.area = baseRegion; choice.areaPositions = Object.fromEntries(s.players.map(p=>[p.id,{position:p.position,ko:p.ko}])); throw choice;
                }
                const region = answer === undefined ? baseRegion : transformedRegion(baseRegion, answer);
                s.areaDisplay = region;
                log(s, t('region.ready'), 'info', {player:actor, sourceId:sourceId(), presentation:{type:'area',actor,region}});
                const hits = regionHits(region, panels, s.players);
                return [hits.units.map(id => ref('unit',id)), hits.panels.map(id => ref('panel',id))];
              }
              if (op === 'useActive') {
                const inst = (s.actives ?? []).find(a => a.id === objectId(inputs.active));
                const def = inst && findDefinition(s, inst.definitionId);
                const p = handHolder(s, ctx.self);
                // DEV-241：与待机候选（game.ts 的 usableActives）同一份口径——实例属于操作者、礼物那份
                // 还在它手里、过「使用卡片限制」；等级／费用／战斗场合再按节点配置判。原先这颗谁都能
                // 拿别人的实例、礼物离场了也照用、限制也不看。
                if (!inst || !def || def.kind !== 'active' || !p) return false;
                if (!activeAvailableTo(s, inst, ctx.self, !!s.battle) || !inst.usable || (!inst.usesInfinite && inst.uses <= 0)) return false;
                if (def.activeType === 'battle' && !s.battle) return false;
                const rules = cardPassiveRules(s, ctx.self);
                if (cardUseRestriction(rules, def as never, def.cost)) return false;
                if (config.requireLevel !== false && p.level < def.level) return false;
                const cost = config.payCost === false ? 0 : effectiveCardCost(def.cost, rules);
                if (cost && asNumber(p.stars) < cost) return false;
                if (cost) changeStars(p, -cost, s, undefined, hooks);
                if (!inst.usesInfinite) { inst.uses--; inst.cooldownRemaining = def.cooldownAmount === 'infinite' ? 1 : def.cooldownAmount; }
                // DEV-241 修复：就地跑这份 onPlay（runJob 在当前状态上执行、归位来源、挂起时点名），
                // 不再递归 executeEffect 把结果丢掉。DEV-244：先报一条使用横幅、再结算。
                logActiveUse(s, ctx.self, def.name);
                runJob({ source: def, hook: 'onPlay', context: { ...context(s, ctx.self, s.battle ? (s.battle.attacker === ctx.self ? s.battle.defender : s.battle.attacker) : ctx.self), activeInstanceId: inst.id } });
                return true;
              }
              if (op === 'setActiveUses' || op === 'setActiveCooldown' || op === 'setActiveUsable' || op === 'activeUses' || op === 'activeCooldown' || op === 'activeUsable') {
                const inst = (s.actives ?? []).find(a => a.id === objectId(inputs.target ?? inputs.active));
                const def = inst && findDefinition(s, inst.definitionId);
                if (!inst || !def || def.kind !== 'active') return op.startsWith('active') ? (op === 'activeUsable' ? false : 0) : null;
                if (op === 'activeUses') return inst.usesInfinite ? { infinity: 1 } : inst.uses;
                if (op === 'activeCooldown') return inst.cooldownRemaining;
                if (op === 'activeUsable') return inst.usable;
                if (op === 'setActiveUsable') { inst.usable = !!inputs.value; return null; }
                if (op === 'setActiveCooldown') { inst.cooldownRemaining = def.cooldownAmount === 'infinite' ? 1 : Math.max(1, Math.min(def.cooldownAmount, Math.trunc(numeric(inputs.amount)))); return null; }
                if (config.infinite) {
                  if (config.mode === 'sub') { inst.uses = 0; inst.usesInfinite = false; }
                  else if (def.maxUses === 'infinite') inst.usesInfinite = true;
                  else { inst.uses = def.maxUses; inst.usesInfinite = false; }
                } else {
                  const amount = Math.trunc(numeric(inputs.amount));
                  inst.uses = config.mode === 'add' ? inst.uses + amount : config.mode === 'sub' ? inst.uses - amount : amount;
                  if (def.maxUses !== 'infinite') inst.uses = Math.max(0, Math.min(def.maxUses, inst.uses));
                  else inst.uses = Math.max(0, inst.uses);
                  inst.usesInfinite = false;
                }
                if (inst.uses >= (def.maxUses === 'infinite' ? Infinity : def.maxUses) || inst.usesInfinite) inst.cooldownRemaining = def.cooldownAmount === 'infinite' ? 1 : def.cooldownAmount;
                else if (!inst.usesInfinite && inst.uses < (def.maxUses === 'infinite' ? Infinity : def.maxUses)) inst.cooldownRemaining = def.cooldownAmount === 'infinite' ? 1 : def.cooldownAmount;
                return null;
              }
              if (op === 'useCard') return useCard(inputs.card, ctx.self, config);
              if (op === 'battle') {
                // FB-138：战斗对手可以是随从（第三种单位）——「发起战斗」的目标端口认 follower 引用。
                if (!isReference(inputs.target) || !['unit', 'player', 'npc', 'follower'].includes(inputs.target.$ref)) return false;
                const target = inputs.target.id;
                const attacker = s.players.find(p => p.id === ctx.self);
                const defender = s.players.find(p => p.id === target) ?? s.npcs.find(n => n.id === target) ?? s.players.find(p => p.follower?.id === target)?.follower;
                if (!attacker || attacker.ko || asNumber(attacker.hp) <= 0 || !defender || asNumber(defender.hp) <= 0 || ('ko' in defender && defender.ko) || target === ctx.self || s.battle) return false;
                s.tasks.unshift({ type: 'beginBattle', player: ctx.self, target });
                return true;
              }
              // DEV-73：「结束战斗」「结束回合」都不当场改写流程，只往事务队列排一条任务：正在处理的
              // 效果（这张图剩下的节点、嵌套用卡与本次触发的监听）全部结算完，才由 `game.ts` 的主循环中止。
              // 没有正在进行的战斗时「结束战斗」无事可做，连任务都不排（同一效果里排在后面才开的那场战斗照旧开）。
              // 「结束回合」结束的是**当前回合**（不管这个效果挂在谁身上），所以任务不带 player，
              // 由主循环照既有 endTurn 的口径落到当回合的那个席位上。
              if (op === 'endBattle' || op === 'endTurn') {
                if (op === 'endBattle' && !s.battle) return false;
                s.tasks.unshift({ type: op === 'endTurn' ? 'abortTurn' : 'abortBattle', sourceId: sourceId() });
                return true;
              }
              // FB-143（真人 2026-12-16）：「清除场地」——废弃当前展开的场地。没有场地时什么都不做、也不报错；
              // 有场地时旧场地卡走 discardCard（与替换同一口径：不触发「丢弃此卡时」，起步卡移除、生成卡消失），
              // 并写一条清除日志——DEV-214 追记（真人 2026-12-16）：来源取「清除场地这个效果」（sourceId()，
              // 与「结束战斗」同口径），不是场地本身；音乐也直接中止（追记：真人澄清「暂停是说直接中止」——
              // 与回退链末端同一写法：显式清空＋隐藏日志）。
              if (op === 'clearField') {
                const field = s.field;
                if (!field) return false;
                const source = s.catalog.cards[field.card.definitionId];
                s.field = undefined;
                discardCard(s, field.card);
                log(s, t('engine.log.field_cleared', { owner: unitName(s, ctx.self), card: source?.name ?? field.card.definitionId }), 'card', { player: ctx.self, sourceId: sourceId() });
                s.music = null;
                log(s, t('music.changed'), 'info', { logHidden: true });
                return true;
              }
              if (op === 'extraTurn') {
                if (passive || ctx.triggerRecord) throw new Error(t('engine.error_operation_not_passive'));
                const target = inputs.target;
                if (!isReference(target) || !['player', 'unit'].includes(target.$ref) || !s.players.some(p => p.id === target.id)) return false;
                const count = Math.max(0, Math.min(9999, Math.trunc(numeric(inputs.count))));
                if (count) (s.extraTurns ??= {})[target.id] = Math.min(9999, (s.extraTurns?.[target.id] ?? 0) + count);
                return count > 0;
              }
              if (op === 'playMusic') {
                const value = inputs.music;
                if (value !== null && !isMusicValue(value)) throw new Error(t('music.invalid'));
                s.music = value === null ? null : structuredClone(value.$music);
                log(s, t('music.changed'), 'info', { logHidden: true });
                return null;
              }
              if (op === 'giveCard') return giveCard(ctx, objectId(inputs.target), objectId(inputs.definition));
              if (op === 'discardCard' || op === 'transferCard') {
                const found = findCard(s, objectId(inputs.card));
                if (!found?.owner) throw new Error(t('engine.error_card_not_in_hand'));
                const owner = found.owner;
                if (op === 'transferCard') {
                  const recipient = player(s, objectId(inputs.target));
                  if (recipient.id === owner.id) return null;
                  if (recipient.hand.length >= 256) throw new Error(t('engine.error_target_hand_overflow'));
                  owner.hand = owner.hand.filter(c => c.uid !== found.card.uid); recipient.hand.push(found.card);
                  refreshGiftActives(s, owner.id); refreshGiftActives(s, recipient.id);
                  // DEV-75：从别席手里转过来的那一张也认「获得此卡时」（绑收到那一席手里的实例）。
                  hooks.push(...cardAcquireHookEvents(s, context(s, recipient.id, recipient.id, 0, { ...cardEvent(found.card), eventActor: owner.id, eventMethod: 'transfer' })));
                  // FB-144：移交卡片留一条对局日志并弹一次窗（「{recipient} 获得了 {owner} 的卡片」，真人拍板不带卡名）。
                  const origin = presentationOrigin(s, currentSource);
                  log(s, t('engine.log.card_transfered', { recipient: unitName(s, recipient.id), owner: unitName(s, owner.id) }), 'card', { player: recipient.id, sourceId: currentSource, presentation: { type: 'cardTransfer', actor: recipient.id, from: owner.id, ...(origin && { source: origin }) } });
                } else {
                  owner.hand = owner.hand.filter(c => c.uid !== found.card.uid); discardCard(s, found.card); refreshGiftActives(s, owner.id); logDiscard(s, owner.id, 1, presentationOrigin(s, currentSource));
                  hooks.push({ hook: 'onDiscard', context: context(s, owner.id, owner.id, 0, { ...cardEvent(found.card), eventActor: ctx.self }) });
                }
                return null;
              }
              if (op === 'endReserveInstance' || op === 'consumeReserveInstance') {
                const reserve = s.reserves?.find(r => r.id === objectId(inputs.reserve));
                if (!reserve) throw new Error(t('engine.error_reserve_instance_gone'));
                const definition = findReserve(s.catalog, reserve.definitionId);
                const mode = config.mode === 'duration' ? 'duration' : 'layers';
                const before = mode === 'layers' ? reserve.layers : reserve.remaining === 'permanent' ? 0 : Number(reserve.remaining);
                if (op === 'endReserveInstance') s.reserves = s.reserves?.filter(r => r.id !== reserve.id);
                else consumeReserves(s, [reserve], mode, Math.max(0, numeric(inputs.amount)));
                // FB-022：指定实例的结束与消耗同样弹窗。
                if (definition) {
                  const still = s.reserves?.some(item => item.id === reserve.id);
                  const after = still ? (mode === 'layers' ? reserve.layers : reserve.remaining === 'permanent' ? 0 : Number(reserve.remaining)) : 0;
                  const origin = presentationOrigin(s, currentSource);
                  if (op === 'endReserveInstance' || before - after > 0) {
                    const unitLabel = mode === 'layers' ? t('engine.reserve.unit_layers') : t('engine.reserve.unit_duration');
                    log(s, op === 'endReserveInstance'
                      ? t('roomx.5263', { p0: unitName(s, reserve.owner), p1: definition.name })
                      : t('engine.log.reserve_consumed', { owner: unitName(s, reserve.owner), name: definition.name, count: before - after, unit: unitLabel }), 'info',
                    { player: reserve.owner, ...(skipsReservePopup(definition.id) ? {} : { presentation: { type: 'reserve', actor: reserve.owner, reserveId: definition.id, name: definition.name, action: op === 'endReserveInstance' ? 'end' : 'consume', ...(op === 'endReserveInstance' ? { amount: before } : { amount: before - after, detail: unitLabel }), ...(origin && { source: origin }) } }) });
                  }
                }
                return null;
              }
              // DEV-228 重设计：「自定义特效」——把已解析的输入端口（param*，保留 {$ref,id} 原值）
              // 收成 params 喂脚本（脚本按位置取 ctx.params、自己决定怎么用）；config 里的 paramCount／
              // 三段代码原样带过去。不走通用那条「逐端口转字面量」的路（那条会把引用压成 id 串）。
              if (op === 'customEffect') {
                run([{ ...config, op, params: inputs, id } as unknown as Statement], ctx, variables, depth + 1);
                return null;
              }
              const globalOp = ({ grantGlobal: 'grantReserve', endGlobal: 'endReserve', consumeGlobal: 'consumeReserve' } as Record<string, string>)[op];
              const statement: Record<string, unknown> = { ...config, op: globalOp ?? op, id };
              if (globalOp) {
                const definition = findReserve(s.catalog, objectId(inputs.definition));
                if (definition?.kind !== 'global') throw new Error(t('global.node_help'));
                statement.target = { op: 'literal', value: GLOBAL_EFFECT_OWNER };
              }
              for (const [key, value] of Object.entries(inputs)) {
                // DEV-67：「加入卡组」的两个端口都是可选的，只接「卡片列表」是常态（尤其接「获取弃牌堆顶 X 张」这类
                // 现成实例的查询）。定义端口空着不该抛「需要游戏对象引用」，干脆不带 cardId，让语句那一条去判
                // 「列表与定义至少要有一个」。其它节点的「定义」端口是必填，空值照旧当场点名。
                if (key === 'definition' && op === 'addToDeck' && (value === null || value === undefined)) continue;
                if (key === 'definition') statement[op === 'addToDeck' ? 'cardId' : op === 'grantFollower' ? 'characterId' : 'reserveId'] = objectId(value);
                else if((op === 'log' || op === 'notice') && key === 'text') statement.text = String(value);
                else statement[key] = { op: 'literal', value: isReference(value) ? value.id : value };
              }
              run([statement as unknown as Statement], ctx, variables, depth + 1);
              return null;
            },
          }, vars);
          break;
        }
        case 'passiveModifier':
          if (!passive) throw new Error(t('engine.error_modifier_only_passive'));
          // 2026-12-09：骰子数量查询同时收旧「倍率」语句（stat: diceMultiply）——它们按「×」参与合并，
          // 否则只写了倍率的旧作品（含简单通道迁移出来的那条语句）会丢。
          if ((node.stat === passive.stat || (passive.stat === 'diceCount' && node.stat === 'diceMultiply'))
            && (!Array.isArray(node.purposes) || node.purposes.length === 0
            // FB-021：限定了场合的修正只在匹配的投掷中结算；未限定的场合通用。
            || (passive.purpose !== undefined && node.purposes.includes(passive.purpose)))) {
            const target = node.target ?? passive.defaultTarget;
            if (target === 'all' ? passive.isPlayer || passive.sharedOwner !== undefined : textId(ev(target)) === passive.recipient || (passive.sharedOwner !== undefined && textId(ev(target)) === passive.sharedOwner)) {
              if (passive.stat === 'diceFaces') {
                const mask = diceFacesMask(node.faces);
                if (mask) passive.total = mask;
              } else if (passive.adjustments) {
                // 2026-12-09：「运算」修正——每颗节点收一条（运算缺省按属性推断：骰子倍率旧值＝×、
                // 其余＝＋；与「伤害调整」同一条口径：数值按作者写的原值参与、只判有限并限幅 ±100 万，
                // 中途不取整）。合并顺序与「能力固定最后」在 shared/statRules.ts 里做。
                const operator = node.operator ?? defaultStatOperator(node.stat);
                const raw = ev(node.amount);
                if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(t('engine.error_value_not_finite'));
                passive.adjustments.push({ operator, amount: Math.max(-STAT_AMOUNT_LIMIT, Math.min(STAT_AMOUNT_LIMIT, raw)), sourceId: sourceId(), sourceName: '' });
              } else passive.total += numeric(ev(node.amount));
            }
          }
          break;
        case 'restrictDiceFaces': {
          // FB-021（复验改进）：独立「限制骰子点数」节点，语义同 diceFaces 常驻修正（后结算者为准）。
          if (!passive) throw new Error(t('engine.error_dice_faces_only_passive'));
          if (passive.stat === 'diceFaces' && (!Array.isArray(node.purposes) || node.purposes.length === 0
            || (passive.purpose !== undefined && node.purposes.includes(passive.purpose)))) {
            const target = node.target ?? passive.defaultTarget;
            if (target === 'all' ? passive.isPlayer || passive.sharedOwner !== undefined : textId(ev(target)) === passive.recipient || (passive.sharedOwner !== undefined && textId(ev(target)) === passive.sharedOwner)) {
              const mask = diceFacesMask(node.faces);
              if (mask) passive.total = mask;
            }
          }
          break;
        }
        case 'restrictCardUse': {
          // FB-056：「使用卡片限制」——只在常驻图里出现，条件写死在节点上，收集成一条规则给判定层。
          if (!passive) throw new Error(t('engine.error_card_rule_only_passive'));
          if (passive.rules) {
            const target = node.target ?? passive.defaultTarget;
            if (target === 'all' ? passive.isPlayer || passive.sharedOwner !== undefined : textId(ev(target)) === passive.recipient || (passive.sharedOwner !== undefined && textId(ev(target)) === passive.sharedOwner)) {
              passive.rules.restrictions.push({
                mode: node.mode === 'canOnly' ? 'canOnly' : 'cannot',
                cardType: node.cardType, hyper: node.hyper,
                costMin: node.costMin, costMax: node.costMax, levelMin: node.levelMin, levelMax: node.levelMax,
                tags: node.tags, tagMode: node.tagMode,
                // 「卡片条件」那颗计算子图（真人 2026-12-09）：收集时只带 ID，逐卡评估在 engine/cardConditions.ts。
                conditionGraphId: node.conditionGraphId || undefined,
                sourceId: sourceId(), sourceName: '',
              });
            }
          }
          break;
        }
        case 'adjustCardCost': {
          // FB-056：「使用费用修正」——加值可为负、倍率逐条乘，合并与取整在判定层做（cardUseRules.ts）。
          if (!passive) throw new Error(t('engine.error_card_rule_only_passive'));
          if (passive.rules) {
            const target = node.target ?? passive.defaultTarget;
            if (target === 'all' ? passive.isPlayer || passive.sharedOwner !== undefined : textId(ev(target)) === passive.recipient || (passive.sharedOwner !== undefined && textId(ev(target)) === passive.sharedOwner)) {
              // 真人 11-12 15:29 复验打回的那条：写「乘 0.33333」想降费用，结果费用直接变 0。
              // 根因是这里用了通用的 numeric()——它内部走 bounded()，一律 Math.trunc 成整数（那是给
              // 星级、伤害这类结算数值定的口径），于是 0.33333 一进门就被压成 0，任何倍率都成了「乘 0」。
              // 费用修正这条要的是「按作者写的原值参与、只在最后一步向下取整」，所以这里只限幅、不取整。
              const raw = ev(node.amount);
              if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(t('engine.error_value_not_finite'));
              passive.rules.adjustments.push({ mode: node.mode === 'multiply' ? 'multiply' : 'add', amount: Math.max(-1000, Math.min(1000, raw)), conditionGraphId: node.conditionGraphId || undefined, sourceId: sourceId(), sourceName: '' });
            }
          }
          break;
        }
        case 'adjustDamage': {
          // FB-131（真人 2026-12-05）：常驻「伤害调整」——收这颗节点的那份贡献；方向与范围勾选在
          // 收集时就过滤（这趟查询带着 combat 与方向），合并、上下限与「负数按 0」在判定层做
          // （damageRules.ts）。与「使用费用修正」同一条口径：数值按作者写的原值参与
          // （只判有限并限幅到 ±100 万），中途不取整。
          if (!passive) throw new Error(t('engine.error_damage_adjust_only_passive'));
          // 方向与运算的缺省与注册表那份一致（dealt / +）：与「使用费用修正」的 mode 缺省同一条做法——
          // 图里存下来的节点带着完整 config 是常态，但旧存档或手改过的 JSON 缺这两格时按缺省走，不当场装没这条。
          const direction = node.direction ?? 'dealt';
          if (passive.damage && direction === passive.damageDirection && damageScopeMatches(node.scopes, passive.combat === true)) {
            const target = node.target ?? passive.defaultTarget;
            if (target === 'all' ? passive.isPlayer || passive.sharedOwner !== undefined : textId(ev(target)) === passive.recipient || (passive.sharedOwner !== undefined && textId(ev(target)) === passive.sharedOwner)) {
              const raw = ev(node.amount);
              if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(t('engine.error_value_not_finite'));
              passive.damage.push({ direction, operator: node.operator ?? '+', amount: Math.max(-DAMAGE_AMOUNT_LIMIT, Math.min(DAMAGE_AMOUNT_LIMIT, raw)), min: node.min ?? DAMAGE_NO_LIMIT, max: node.max ?? DAMAGE_NO_LIMIT, sourceId: sourceId(), sourceName: '' });
            }
          }
          break;
        }
        case 'fixStat': {
          // FB-058（真人 11-12 18:16）：常驻「属性固定」。与常驻属性修正同一条通道、同一种收件人口径，
          // 但它不参与累加：把「这一项属性在生效期间就该是多少」收进一张表，结算时顶掉那笔合计（helpers.stat()）。
          if (!passive) throw new Error(t('engine.error_stat_fix_only_passive'));
          if (passive.fixes) {
            const target = node.target ?? passive.defaultTarget;
            if (target === 'all' ? passive.isPlayer || passive.sharedOwner !== undefined : textId(ev(target)) === passive.recipient || (passive.sharedOwner !== undefined && textId(ev(target)) === passive.sharedOwner)) {
              // numeric() 这条只判有限并限幅到 ±100 万：整数截断与语义上下限都不在这一步做
              // （上下限由 helpers.stat() 按各条既有规则夹），与 FB-056 那条
              // 「常驻规则的数值输入按作者写的原值参与、不在中途取整」的口径一致。
              const amount = numeric(ev(node.amount));
              passive.fixes[node.stat] = Math.max(-1_000_000, Math.min(1_000_000, amount));
            }
          }
          break;
        }
        case 'grantReserve': {
          const targetId = textId(ev(node.target));
          const target = targetId === GLOBAL_EFFECT_OWNER ? { id: GLOBAL_EFFECT_OWNER } : unit(s, targetId);
          // FB-054：与卡片同一条口径——独立储备谁都能授予，内置储备归所属那件作品那一圈。
          // 真人 2026-11-25：这一圈放开到整件作品，所以本体（那张卡片 / 那个角色）与它名下每一份
          // 内置储备互相都能授予；换一件作品照样授予不了。
          const definition = s.catalog.reserves?.[node.reserveId] ?? grantableReservesOf(s, currentSource).find(reserve => reserve.id === node.reserveId);
          if (!definition) throw new Error(t('engineconv.1041', { p0: node.reserveId }));
          if ((definition.kind === 'global') !== (target.id === GLOBAL_EFFECT_OWNER)) throw new Error(t('global.node_help'));
          const time = ev(node.duration);
          const duration = isInfinite(time) && time.infinity === 1 ? 'permanent' : bounded(numeric(time), 1, 9999);
          const layers = bounded(numeric(ev(node.layers)), 1, 9999);
          if (!s.disabled.includes(definition.id)) {
            const gained = grantReserve(s, definition, target.id, duration, layers);
            // FB-022：获得储备效果时给玩家一条弹窗演出。
            const origin = presentationOrigin(s, currentSource);
            log(s, t('engine.log.reserve_gain', { owner: unitName(s, target.id), name: definition.name, layers, duration: duration === 'permanent' ? t('engine.reserve.duration_permanent') : t('engine.reserve.duration_counted', { count: duration, unit: DURATION_LABELS[definition.unit] }) }), 'info', { player: target.id, presentation: { type: 'reserve', actor: target.id, reserveId: definition.id, name: definition.name, action: 'gain', amount: layers, ...(origin && { source: origin }) } });
            // DEV-133（真人 2026-11-30）：每一次「授予储备」都登记一条「获得此效果时」，叠层刷新那次也算获得，
            // 事件参数 `eventStacked` 区分（0＝多出一份新实例，1＝在已有实例上叠层）。走 `hooks` 这条事件队列，
            // 所以是本次效果（含这颗节点之后的节点）跑完才轮到这份储备自己的图，不会插进授予动作中间。
            hooks.push(reserveGainHookEvent(s, ctx, gained));
          }
          break;
        }
        case 'adjustStatTimed': {
          // FB-066（真人 11-13 01:19）：一次「限时属性调整」＝授予一份引擎自带的合成储备（shared/statTuning.ts）：
          // 方向由增 / 减决定、层数＝调整幅度的绝对值、合成定义的 passive 写这一项属性的 ±1，
          // 于是现成的常驻收集（passiveSources + passiveModifier 的 total + layers * value）直接把它算进读数，
          // 到期、结束、消耗、叠层（stacking: stack，同一属性同一方向重复调整会合并）全走储备那套现成规则。
          const target = unit(s, textId(ev(node.target)));
          const amount = numeric(ev(node.amount));
          if (!amount) {
            // 幅度算成 0：什么都不改，只留一行日志说明这次没起作用（不抛错，免得把整段效果带崩）。
            log(s, t('engine.log.stat_tune_zero', { owner: unitName(s, target.id), stat: STAT_LABELS[node.stat] }), 'info', { player: target.id, sourceId: currentSource });
            break;
          }
          const time = ev(node.duration);
          const duration = isInfinite(time) && time.infinity === 1 ? 'permanent' : bounded(numeric(time), 1, 9999);
          const tuned = statTuneDefinition(statTuneId(node.stat, amount > 0 ? 'up' : 'down', node.unit))!;
          const layers = bounded(Math.abs(amount), 1, 9999);
          if (!s.disabled.includes(tuned.id)) {
            const gained = grantReserve(s, tuned, target.id, duration, layers);
            // 这类内部储备不弹储备窗（真人：「该类储备效果可以考虑简化或不进行弹窗演出」），只在日志留一行；
            // 来源按 FB-033 那条口径由日志条目的 sourceId 现算，正文里不再重复一遍。
            log(s, t('engine.log.stat_tune_gain', {
              owner: unitName(s, target.id),
              stat: STAT_LABELS[node.stat],
              amount: layers,
              direction: amount > 0 ? t('engine.stat_tune.rising_word') : t('engine.stat_tune.falling_word'),
              duration: duration === 'permanent' ? t('engine.reserve.duration_permanent') : t('engine.reserve.duration_counted', { count: duration, unit: DURATION_LABELS[tuned.unit] }),
            }), 'info', { player: target.id, sourceId: currentSource });
            // DEV-133（真人 2026-11-30）：同一条登记也给「限时属性调整」内部那份合成储备——它没有作品定义、
            // 也没有任何脚本订阅，所以这条派发到 listeners 那一圈就自然走空，只是让「每一次授予都登记一次获得」
            // 这一条口径不分叉，日后那份定义带上脚本也照得响。
            hooks.push(reserveGainHookEvent(s, ctx, gained));
          }
          break;
        }
        case 'endReserve': {
          const targetId = textId(ev(node.target));
          const target = targetId === GLOBAL_EFFECT_OWNER ? { id: GLOBAL_EFFECT_OWNER } : unit(s, targetId);
          if (!findReserve(s.catalog, node.reserveId)) throw new Error(t('engineconv.1042', { p0: node.reserveId }));
          const removed = (s.reserves ?? []).filter(effect => effect.owner === target.id && effect.definitionId === node.reserveId).length;
          endReserves(s, target.id, node.reserveId);
          if (removed) {
            const definition = findReserve(s.catalog, node.reserveId)!;
            const origin = presentationOrigin(s, currentSource);
            log(s, t('engine.log.reserve_ended_all', { owner: unitName(s, target.id), name: definition.name }), 'info', { player: target.id, ...(skipsReservePopup(definition.id) ? {} : { presentation: { type: 'reserve', actor: target.id, reserveId: definition.id, name: definition.name, action: 'end', amount: removed, ...(origin && { source: origin }) } }) });
          }
          break;
        }
        case 'consumeReserve': {
          const targetId = textId(ev(node.target));
          const target = targetId === GLOBAL_EFFECT_OWNER ? { id: GLOBAL_EFFECT_OWNER } : unit(s, targetId);
          const matching = (s.reserves ?? []).filter(effect => effect.owner === target.id && effect.definitionId === node.reserveId &&
            (node.mode === 'layers' || effect.remaining !== 'permanent'));
          const beforeTotal = matching.reduce((total, effect) => total + (node.mode === 'layers' ? effect.layers : Number(effect.remaining)), 0);
          if (matching.length) consumeReserves(s, matching, node.mode, numeric(ev(node.amount)));
          const afterTotal = (s.reserves ?? []).filter(effect => effect.owner === target.id && effect.definitionId === node.reserveId)
            .reduce((total, effect) => total + (node.mode === 'layers' ? effect.layers : effect.remaining === 'permanent' ? 0 : Number(effect.remaining)), 0);
          const consumed = Math.max(0, beforeTotal - afterTotal);
          if (consumed) {
            const definition = findReserve(s.catalog, node.reserveId);
            if (definition) {
              const origin = presentationOrigin(s, currentSource);
              const unitLabel = node.mode === 'layers' ? t('engine.reserve.unit_layers') : t('engine.reserve.unit_duration');
              log(s, t('engine.log.reserve_consumed', { owner: unitName(s, target.id), name: definition.name, count: consumed, unit: unitLabel }), 'info', { player: target.id, ...(skipsReservePopup(definition.id) ? {} : { presentation: { type: 'reserve', actor: target.id, reserveId: definition.id, name: definition.name, action: 'consume', amount: consumed, detail: unitLabel, ...(origin && { source: origin }) } }) });
            }
          }
          break;
        }
        case 'set': vars[node.name] = ev(node.value); break;
        case 'remember': {
          if (node.scope === 'card') {
            const cardMemory = cardRecord(ctx);
            if (Object.keys(cardMemory).length >= 64 && !Object.hasOwn(cardMemory, node.name)) throw new Error(t('engine.error_card_memory_too_many'));
            cardMemory[node.name] = ev(node.value); break;
          }
          const key = `${currentSource}:${ctx.self}`;
          const reserve = reserveFor(ctx);
          if (ctx.reserveInstanceId && !reserve) break;
          const memory = reserve ? (reserve.memory ??= Object.create(null)) : (s.memory[key] ??= Object.create(null));
          if (Object.keys(memory).length >= 128 && !Object.hasOwn(memory, node.name)) throw new Error(t('engine.error_memory_too_many'));
          memory[node.name] = ev(node.value); break;
        }
        case 'setMarker': {
          // FB-020：把一段文本钉在持有者的手牌上（卡片实例记录 __marker）。
          const marker = ev(node.value);
          cardRecord(ctx).__marker = marker === null || marker === undefined ? '' : String(typeof marker === 'object' ? displayValue(marker) : marker).slice(0, 40);
          break;
        }
        case 'revive': {
          // FB-138：目标扩到随从（第三种单位）——恢复口径与事件那条与玩家一字不差；
          // 被移除的随从救回时一并把 removed 摘掉（作者主动救回就让它回来）。
          const target = unit(s, textId(ev(node.target)));
          if ('ko' in target && target.ko) {
            target.ko = false;
            if (isFollowerInstance(target) && target.removed) target.removed = false;
            target.hp = bounded(ordered(ev(node.hp)), 1, Number(stat(s, target.id, 'maxHp')));
            hooks.push({ hook: 'onRecover', context: context(s, target.id, target.id, 0, { eventActor: ctx.self, eventHp: target.hp, eventMethod: 'script' }) });
          }
          break;
        }
        case 'knockOut': {
          const id = textId(ev(node.target));
          changeHp(s, id, -asNumber(unit(s, id).hp), ctx.self, hooks, presentationOrigin(s, currentSource));
          break;
        }
        case 'battle': {
          const target = textId(ev(node.target)); const attacker = player(s, ctx.self); const defender = unit(s, target);
          if (attacker.ko || asNumber(defender.hp) <= 0 || target === ctx.self || s.battle) throw new Error(t('engine.error_battle_not_allowed'));
          s.tasks.unshift({ type: 'beginBattle', player: ctx.self, target }); break;
        }
        // DEV-295（真人 2026-12-31）：「目标检测/升级」——让指定玩家进行一次 Norma 检测，与停在家园格那次
        // 一字一样：按他当前的 Norma 方式（星星／胜利数）对照本级目标（tempoNormaGoals 与家园分支读同一张表），
        // 达成就升级（tempoNextLevel 跳档照旧；5 级达成即获胜），Boss 排期、极速打底、onNorma 事件与
        // Norma 再选全部照 game.ts 家园那条分支的口径走；未达成只留一条「未达到 Norma」日志。
        // 「无视目标」（ignoreGoal，缺省关）跳过对照、始终视为达成——星星与胜利数两样都照样不动。
        case 'normaCheck': {
          const p = player(s, textId(ev(node.target)));
          const goals = tempoNormaGoals(s.settings, p.level);
          const goal = p.norma === 'stars' ? goals.stars : goals.wins;
          const met = node.ignoreGoal === true || (p.norma === 'stars' ? asNumber(p.stars) : p.wins) >= goal;
          if (!met) { log(s, t('engine.log.norma_failed', { name: p.name }), 'norma'); break; }
          if (p.level === 5) { s.winner = p.id; s.ended = true; log(s, t('engine.log.winner', { name: p.name }), 'norma', { presentation: { type: 'victory', actor: p.id } }); break; }
          p.level = tempoNextLevel(s.settings, p.level);
          s.music = s.catalog.characters[p.characterId]?.music ?? s.catalog.maps[s.mapId]?.music ?? null;
          log(s, t('engine.log.norma_up', { name: p.name, level: p.level }), 'norma', { presentation: { type: 'norma', actor: p.id, level: p.level } });
          if (p.level >= tempoBossLevel(s.settings) && !s.bossActive && !s.bossDefeated) s.bossScheduled = true;
          // 极速打底与家园分支同一条：有玩家升到 5 级时，不到 3 级的玩家一起抬到 3 级，
          // 每位被抬者按席位顺序各排一次 Norma 选择（达成者已在 5 级、不受影响）。
          if (isTurboTempo(s.settings) && p.level === 5) {
            const lifted = s.players.filter(other => other.level < 3);
            for (const other of lifted) { other.level = 3; log(s, t('engine.log.norma_floor', { name: other.name, level: 3 }), 'norma'); }
            if (lifted.length) s.tasks.unshift(...lifted.map(other => ({ type: 'chooseNorma', player: other.id })));
          }
          // 与家园同序：onNorma 事件在前（本效果的钩子在执行完这趟后统一结算），Norma 再选排进任务队列。
          hooks.push({ hook: 'onNorma', context: context(s, p.id, p.id, 0, { eventLevel: p.level, eventMethod: p.norma }) });
          s.tasks.unshift({ type: 'chooseNorma', player: p.id });
          break;
        }
        case 'transferCard': {
          const p = player(s, ctx.self); const target = player(s, textId(ev(node.target))); const cardUid = textId(ev(node.card));
          const index = p.hand.findIndex(c => c.uid === cardUid); if (index < 0) throw new Error(t('engine.error_transfer_card_not_owned'));
          if (target.hand.length >= 256) throw new Error(t('engine.error_target_hand_overflow'));
          const [card] = p.hand.splice(index, 1);
          target.hand.push(card);
          // DEV-246：转移之后两边都重同步——主动效果跟着卡走（owner 跟到收件人）。
          refreshGiftActives(s, p.id); refreshGiftActives(s, target.id);
          // DEV-75：旧式「转移卡片」语句同样登记这一条（与上面那份 transferCard 同一个途径）。
          hooks.push(...cardAcquireHookEvents(s, context(s, target.id, target.id, 0, { ...cardEvent(card), eventActor: p.id, eventMethod: 'transfer' })));
          // FB-144：旧式「转移卡片」语句同样留日志＋弹窗（与上面那颗节点同档）。
          const origin = presentationOrigin(s, currentSource);
          log(s, t('engine.log.card_transfered', { recipient: unitName(s, target.id), owner: unitName(s, p.id) }), 'card', { player: target.id, sourceId: currentSource, presentation: { type: 'cardTransfer', actor: target.id, from: p.id, ...(origin && { source: origin }) } });
          break;
        }
        case 'change': {
          const id = textId(ev(node.target)); const value = ev(node.amount); const p = unit(s, id);
          const amount = node.stat === 'hp' || node.stat === 'stars' ? ordered(value) : numeric(value);
          if (node.stat === 'hp') changeHp(s, id, amount, ctx.self, hooks, presentationOrigin(s, currentSource));
          else if (node.stat === 'maxHp') {
            const previousMax = Number(stat(s, id, 'maxHp'));
            p.statuses.push({ id: uid(s), sourceId: currentSource, sourcePlayer: ctx.self, stat: 'maxHp', amount, remaining: 1_000_000, unit: 'chapter' });
            reconcileMaxHp(s, p, previousMax);
          }
          else if (node.stat === 'stars') changeStars(p, amount, s, presentationOrigin(s, currentSource), hooks);
          else if (node.stat === 'wins') { const winner = player(s, id); winner.wins = bounded(winner.wins + amount); }
          // FB-061（真人 11-12 22:49）：手牌上限已经从这颗节点删掉（它走常驻效果那条通道）。
          // 旧作品或旧存档里真读到这一项就当错误报出来，不再悄悄加到胜利数上。
          else throw new Error(t('engine.plain_62'));
          break;
        }
        case 'heal': healHp(s, textId(ev(node.target)), ordered(ev(node.amount)), presentationOrigin(s, currentSource)); break;
        case 'damage': damageHp(s, textId(ev(node.target)), ordered(ev(node.amount)), ctx.self, hooks, false, presentationOrigin(s, currentSource)); break;
        case 'draw': drawCards(s, textId(ev(node.target)), numeric(ev(node.count)), node.mode, hooks, ctx.self, presentationOrigin(s, currentSource)); break;
        case 'giveCard': giveCard(ctx, textId(ev(node.target)), node.cardId); break;
        case 'discard': {
          const p = player(s, textId(ev(node.target))); const count = bounded(numeric(ev(node.count)), 0, 256);
          let discarded = 0;
          for (let i = 0; i < count && p.hand.length; i++) {
            const card = p.hand.shift()!;
            discardCard(s, card);
            discarded++;
            hooks.push({ hook: 'onDiscard', context: context(s, p.id, p.id, 0, { ...cardEvent(card), eventActor: ctx.self }) });
          }
          // 与抽牌同样只发一条暗牌演出：公布张数，不公布丢弃了哪张卡。
          // DEV-246：弃掉的礼物卡离开手牌，绑在它身上的主动效果实例跟着删。
          refreshGiftActives(s, p.id);
          logDiscard(s, p.id, discarded, presentationOrigin(s, currentSource));
          break;
        }
        // FB-018：卡组（公共牌堆）查询与整理。列表元素是「查看卡组顶 / 筛选」拿到的卡片实例引用。
        case 'deckToHand': {
          const p = player(s, textId(ev(node.target)));
          const handValue = ev(node.cards);
          if (!Array.isArray(handValue)) throw new Error(t('engine.error_deck_to_hand_needs_list'));
          const refs = handValue;
          if (!refs.length) break;
          if (p.hand.length + refs.length > 256) throw new Error(t('engine.error_hand_overflow_limit'));
          const picked = refs.map((item): CardInstance => { const found = findCard(s, objectId(item)); if (found?.location !== 'deck') throw new Error(t('engine.error_card_not_in_deck')); return found.card; });
          const pickedUids = new Set(picked.map(card => card.uid));
          s.deck = s.deck.filter(card => !pickedUids.has(card.uid));
          // FB-064（真人 11-13 00:49）：这一次把卡组端空了就当场刷新（refreshDeck 自己会先看卡组是否已空）。
          refreshDeck(s);
          const origin = presentationOrigin(s, currentSource);
          for (const card of picked) {
            // FB-138：角色没有 hyperId 时（交换后玩家可能换成没有 Hyper 的随从角色）空白 Hyper 保持空白身份。
            if (card.definitionId === BLANK_HYPER_ID) { const hyperId = s.catalog.characters[p.characterId].hyperId; if (hyperId) card.definitionId = hyperId; }
            p.hand.push(card);
            // DEV-75：「将卡组卡片加入手牌」不占抽牌，但这条不放过（真人 11-19 定的口径：所有进手途径都算）。
            hooks.push(...cardAcquireHookEvents(s, context(s, p.id, p.id, 0, { ...cardEvent(card), eventActor: ctx.self, eventMethod: 'deck' })));
          }
          // DEV-246：「将卡组卡片加入手牌」也是进手途径——礼物卡的主动效果实例跟着这张卡发出来。
          refreshGiftActives(s, p.id);
          log(s, t('engine.log.deck_to_hand_cards', { name: p.name, count: picked.length }), 'card', { player: p.id, presentation: { type: 'draw', actor: p.id, count: picked.length, ...(origin && { source: origin }) } });
          break;
        }
        case 'deckToDiscard': {
          const p = player(s, textId(ev(node.target)));
          const discardValue = ev(node.cards);
          if (!Array.isArray(discardValue)) throw new Error(t('engine.error_deck_to_discard_needs_list'));
          let discarded = 0;
          for (const item of discardValue) {
            const index = s.deck.findIndex(card => card.uid === objectId(item));
            if (index < 0) throw new Error(t('engine.error_card_not_in_deck'));
            const [card] = s.deck.splice(index, 1);
            // DEV-205：起步卡从卡组进弃牌堆也照「弃牌即移除」（起步卡本来不进公共牌堆，
            // 这一条兜住「加入卡组」塞进去的起步卡实例与手改的存档）。
            if (!s.catalog.cards[card.definitionId]?.starter) s.discard.push(card);
            discarded++;
            hooks.push({ hook: 'onDiscard', context: context(s, p.id, p.id, 0, { ...cardEvent(card), eventActor: ctx.self }) });
          }
          logDiscard(s, p.id, discarded, presentationOrigin(s, currentSource));
          // FB-064：这批一弃完卡组就见底 → 当场刷新。刚丢弃的这几张会被洗回新卡组，并按 FB-063 清掉随实例走的记录。
          refreshDeck(s);
          break;
        }
        case 'addToDeck': {
          const incoming: CardInstance[] = [];
          const cardsValue = node.cards === undefined ? null : ev(node.cards);
          if (cardsValue !== null) {
            if (!Array.isArray(cardsValue)) throw new Error(t('engine.error_add_to_deck_needs_list'));
            for (const item of cardsValue) {
              const found = findCard(s, objectId(item));
              if (!found) throw new Error(t('engine.error_card_instance_gone'));
              if (found.owner) found.owner.hand = found.owner.hand.filter(card => card.uid !== found.card.uid);
              else if (found.location === 'deck') s.deck = s.deck.filter(card => card.uid !== found.card.uid);
              else if (found.location === 'discard') s.discard = s.discard.filter(card => card.uid !== found.card.uid);
              else if (found.location === 'field') s.field = undefined;
              else { s.traps = s.traps.filter(trap => trap.card.uid !== found.card.uid); s.banners = s.banners.filter(trap => trap.card.uid !== found.card.uid); }
              incoming.push(found.card);
            }
          }
          if (node.cardId) {
            if (!s.catalog.cards[node.cardId]) throw new Error(t('engineconv.1043', { p0: node.cardId }));
            if (!s.disabled.includes(node.cardId)) incoming.push({ uid: uid(s, 'c'), definitionId: node.cardId, generated: true });
          }
          if (!incoming.length) throw new Error(t('engine.error_add_to_deck_needs_work'));
          s.deck = (node.position ?? 'top') === 'top' ? [...incoming, ...s.deck] : [...s.deck, ...incoming];
          break;
        }
        case 'shuffleDeck': {
          s.deck = shuffle(s, s.deck);
          log(s, t('engine.plain_34'), 'info');
          break;
        }
        case 'move': {
          const p = player(s, textId(ev(node.target))); const panel = textId(ev(node.panel));
          if (!s.catalog.maps[s.mapId].panels.some(t => t.id === panel)) throw new Error(t('engineconv.1044', { p0: panel }));
          const eventFromPanel = p.position;
          moveUnit(s, p, panel, 'warp');
          hooks.push({ hook: 'afterMove', context: context(s, p.id, p.id, 0, { eventActor: ctx.self, eventFromPanel, eventMethod: 'script' }) }); break;
        }
        case 'panel': { const panel = textId(ev(node.panel)); if (!s.catalog.maps[s.mapId].panels.some(t => t.id === panel)) throw new Error(t('engine.error_panel_not_found')); s.panelOverrides[panel] = node.panelType; break; }
        case 'if': run(ev(node.condition) ? node.then : node.else, ctx, vars, depth + 1); break;
        case 'repeat': { const count = bounded(numeric(ev(node.count)), 0); for (let i = 0; i < count; i++) { tick(node); run(node.body, ctx, vars, depth + 1); } break; }
        case 'while': while (ev(node.condition)) { tick(node); run(node.body, ctx, vars, depth + 1); } break;
        case 'forEach': for (const item of list(ev(node.list))) { tick(node); vars[node.name] = item; run(node.body, ctx, vars, depth + 1); } break;
        case 'choose': {
          // 真人 2026-12-15：「操作者」输入——由这位玩家来进行选择。没接（或接出来是空值 / 不是文本与
          // 对象引用）就照旧由效果拥有者选择：pending 挂 ctx.self，选项视角也按他算，旧作品全是这一档。
          const operatorValue: Value = node.operator === undefined ? null : ev(node.operator);
          const operator = typeof operatorValue === 'string' && operatorValue ? operatorValue
            : isReference(operatorValue) && operatorValue.id ? operatorValue.id : ctx.self;
          const { choices, marked } = preparedChoices(node.options, operator);
          if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
          const answer = answers[answerIndex++];
          if (answer === undefined) throw new NeedChoice(operator, marked, node.label, undefined, node.optional === true);
          // 「可选」（节点上新增的属性）：玩家能在不选择任何选项的状态下完成这次选择——界面提交的是
          // CHOICE_SKIP_VALUE。变量写哨兵本身，节点图那侧据此走「未选择」出口（graphRuntime 把哨兵
          // 归一成空值再交给「结果」端口）。CPU 不主动跳过、照旧必挑一项（cpuCommand 那条口径没变）。
          if (node.optional === true && answer === CHOICE_SKIP_VALUE) {
            vars[node.name] = CHOICE_SKIP_VALUE;
            log(s, t('engine.log.choice_skipped', { name: unitName(s, operator) }), 'info', { player: operator, sourceId: currentSource });
            break;
          }
          const chosen = chosenOf(choices, answer);
          if (!chosen) throw new Error(t('engine.error_choice_invalid'));
          vars[node.name] = chosen.value;
          break;
        }
        // FB-149：「玩家选择（多选）」——操作者与 choose 同口径；「结果」是被选项组成的列表。
        // 下限为 0 时界面给「不选择」（提交跳过哨兵，变量写空列表）；只有一个「然后」出口，没有分支。
        case 'chooseMany': {
          const operatorValue: Value = node.operator === undefined ? null : ev(node.operator);
          const operator = typeof operatorValue === 'string' && operatorValue ? operatorValue
            : isReference(operatorValue) && operatorValue.id ? operatorValue.id : ctx.self;
          const { choices, marked } = preparedChoices(node.options, operator);
          const bounds = multiBounds(node.min, node.max, choices.length);
          if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
          const answer = answers[answerIndex++];
          if (answer === undefined) { const need = new NeedChoice(operator, marked, node.label); need.multi = bounds; throw need; }
          const picked = parseMulti(answer, choices, bounds);
          vars[node.name] = picked.map(choice => choice.value);
          // 下限 0 且一项都没选（界面那枚「不选择」）：留一条日志，与「可选」跳过同口径。
          if (!picked.length) log(s, t('engine.log.choice_skipped', { name: unitName(s, operator) }), 'info', { player: operator, sourceId: currentSource });
          break;
        }
        case 'choosePublic': {
          // FB-057：「公开列表」——列表对全部席位可见，其中由「选择者」输入指定的那个人挑。
          // 选择者那一路与「玩家选择」完全一致（同一份 pending、同一套卡片窗口、同一份答案校验），
          // 差别只是下发的 pending 带上 publicView：别的席位也看得见这份选项，但只有 actor 提交得动。
          const { choices, marked } = preparedChoices(node.options);
          if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
          const chooser = node.target === undefined ? '' : textId(ev(node.target));
          if (!chooser) {
            // 没接选择者＝纯展示（真人 11-12 05:1x 第三条）：不挂 pending、不等答案、直接走「然后」，
            // 「存入变量」写空值；这份列表靠一条公告级演出全员弹一次，不进思考限时也不会被 CPU 代打。
            vars[node.name] = '';
            log(s, t('engine.log.public_list_display', { name: unitName(s, ctx.self), items: marked.map(option => option.label).join(t('effect.statement.card_filter_separator')) }), 'info', {
              player: ctx.self, sourceId: currentSource,
              presentation: { type: 'publicList', actor: ctx.self, title: node.label, descriptionKind: findDefinition(s, currentSource)?.kind, description: findDefinition(s, currentSource)?.description?.trim() || undefined, items: marked },
            });
            break;
          }
          const answer = answers[answerIndex++];
          if (answer === undefined) throw new NeedChoice(chooser, marked, node.label, true);
          const chosen = chosenOf(choices, answer);
          if (!chosen) throw new Error(t('engine.error_choice_invalid'));
          vars[node.name] = chosen.value;
          // 口径第四条：日志写清是谁选的、选了什么（别人那份窗口随 pending 消失自动收起）。
          log(s, t('engine.log.public_choice', { name: unitName(s, chooser), label: chosen.option.label }), 'info', { player: chooser, sourceId: currentSource });
          break;
        }
        // FB-149：「公开列表（多选）」——接了选择者就由那位玩家从中挑多项（结果＝列表，日志写清选了哪些）；
        // 没接＝纯展示：不挂 pending、不等答案，「结果」写空列表，这份列表靠公告级演出全员弹一次。
        case 'choosePublicMany': {
          const { choices, marked } = preparedChoices(node.options);
          const bounds = multiBounds(node.min, node.max, choices.length);
          const chooser = node.target === undefined ? '' : textId(ev(node.target));
          if (!chooser) {
            vars[node.name] = [];
            log(s, t('engine.log.public_list_display', { name: unitName(s, ctx.self), items: marked.map(option => option.label).join(t('effect.statement.card_filter_separator')) }), 'info', {
              player: ctx.self, sourceId: currentSource,
              presentation: { type: 'publicList', actor: ctx.self, title: node.label, descriptionKind: findDefinition(s, currentSource)?.kind, description: findDefinition(s, currentSource)?.description?.trim() || undefined, items: marked },
            });
            break;
          }
          if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
          const answer = answers[answerIndex++];
          if (answer === undefined) { const need = new NeedChoice(chooser, marked, node.label, true); need.multi = bounds; throw need; }
          const picked = parseMulti(answer, choices, bounds);
          vars[node.name] = picked.map(choice => choice.value);
          // 与单选版同口径：日志写清是谁选的、选了什么；一项都没选（下限 0）时写跳过那条。
          if (picked.length) log(s, t('engine.log.public_choice', { name: unitName(s, chooser), label: picked.map(choice => choice.option.label).join(t('effect.statement.card_filter_separator')) }), 'info', { player: chooser, sourceId: currentSource });
          else log(s, t('engine.log.choice_skipped', { name: unitName(s, chooser) }), 'info', { player: chooser, sourceId: currentSource });
          break;
        }
        case 'displayList': {
          // 「展示列表」（真人 2026-12-12）：这份列表只给「玩家」端口指定的那一个人看，而且只是展示——
          // 对方不从中挑选项，界面只留一枚「确认」，按下（提交跳过哨兵）才继续后续效果。
          // 没有变量可写（没有结果），日志只留一条「谁确认了列表」。
          // DEV-212（真人 2026-12-16）：「玩家」端口可选——没接（或接出来是空值）默认由效果拥有者
          // 来看，与「玩家选择」的「操作者」同一条口径。
          const targetValue: Value = node.target === undefined ? null : ev(node.target);
          const chooser = typeof targetValue === 'string' && targetValue ? targetValue
            : isReference(targetValue) && targetValue.id ? targetValue.id : ctx.self;
          const { marked } = preparedChoices(node.options);
          if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
          const answer = answers[answerIndex++];
          if (answer === undefined) throw new NeedChoice(chooser, marked, node.label, undefined, undefined, true);
          log(s, t('engine.log.list_confirmed', { name: unitName(s, chooser) }), 'info', { player: chooser, sourceId: currentSource });
          break;
        }
        // FB-138（真人 2026-12-14）：「获得随从」——目标玩家获得「作品」指定的那件角色作品作为随从。
        // 每人只能持有一份：已有时会问「保留现有还是新的」（NeedChoice 挂起这条效果、答完继续），
        // 落选那份丢弃（实例直接被换掉，它的状态随实例清空）。五个配置在获得那一刻复制进实例。
        case 'grantFollower': {
          const target = player(s, textId(ev(node.target)));
          const definition = s.catalog.characters[node.characterId];
          if (!definition || definition.kind !== 'character') throw new Error(t('engine.error.follower_character_missing', { id: node.characterId }));
          const mode = node.battleMode ?? 'none';
          const scopeDef = node.scopeDef ?? true, scopeAtk = node.scopeAtk ?? true;
          const share = node.share ?? false, swap = node.swap ?? false, revive = node.revive ?? true;
          const current = target.follower && !target.follower.removed ? target.follower : undefined;
          if (current) {
            if (answerIndex >= 64) throw new Error(t('engine.error_choice_limit'));
            const answer = answers[answerIndex++];
            if (answer === undefined) throw new NeedChoice(target.id, [
              { value: 'follower-current', label: `${unitName(s, current.id)} · ${t('common.stat.hp')} ${asNumber(current.hp)}` },
              { value: 'follower-new', label: `${definition.name} · ${t('common.stat.hp')} ${asNumber(definition.hp)}` },
            ], t('engine.prompt.follower_keep'));
            if (answer !== 'follower-new') {
              log(s, t('engine.log.follower_keep_current', { name: unitName(s, current.id) }), 'info', { player: target.id, sourceId: currentSource });
              break;
            }
            removeFollowerActives(s, current.id);
            target.follower = undefined; // 保留新的：落选那份丢弃。
          } else if (target.follower) {
            // 已移除但尚未清理的旧随从，换新随从时一并清掉它的主动效果。
            removeFollowerActives(s, target.follower.id);
          }
          const follower: FollowerInstance = { id: uid(s, 'f'), characterId: definition.id, hp: definition.hp, statuses: [], ko: false, recovery: definition.rec, battleMode: mode, scopeDef, scopeAtk, share, swap, revive };
          target.follower = follower;
          refreshFollowerActives(s, target.id);
          const origin = presentationOrigin(s, currentSource);
          // DEV-249：弹窗不再押在来源标签上——署名可选（与卡片移交／储备／弹窗提示同一档），来源解析不到也照弹。
          log(s, t('engine.log.follower_gained', { owner: unitName(s, target.id), name: definition.name }), 'info', { player: target.id, sourceId: currentSource, presentation: { type: 'follower', actor: follower.id, action: 'gain', name: definition.name, ...(origin && { source: origin }) } });
          break;
        }
        // FB-138：「随从交换」——玩家的角色与随从的角色互换（生命各得对方当前的数值、夹在新身体上限内）；
        // 手牌 / 储备 / 星星留在原玩家，状态各自留在各自身体，随从的配置不随交换改变。
        case 'swapFollower': {
          const target = player(s, textId(ev(node.target)));
          const follower = target.follower && !target.follower.removed ? target.follower : undefined;
          if (!follower) throw new Error(t('engine.error.follower_missing', { name: unitName(s, target.id) }));
          if (!follower.swap) throw new Error(t('engine.error.follower_not_swappable', { name: unitName(s, follower.id) }));
          const followerName = unitName(s, follower.id);
          const ownerHp = asNumber(target.hp), followerHp = asNumber(follower.hp);
          const ownerCharacter = target.characterId;
          target.characterId = follower.characterId;
          follower.characterId = ownerCharacter;
          refreshFollowerActives(s, target.id);
          target.hp = bounded(Math.min(followerHp, Number(stat(s, target.id, 'maxHp'))));
          follower.hp = bounded(Math.min(ownerHp, Number(stat(s, follower.id, 'maxHp'))));
          target.ko = asNumber(target.hp) <= 0;
          follower.ko = asNumber(follower.hp) <= 0;
          const origin = presentationOrigin(s, currentSource);
          log(s, t('engine.log.follower_swapped', { owner: unitName(s, target.id), name: followerName }), 'info', { player: target.id, sourceId: currentSource, presentation: { type: 'follower', actor: follower.id, action: 'swap', name: followerName, ...(origin && { source: origin }) } });
          break;
        }
        // FB-138：「失去随从」——移除这位玩家现有的随从（标 removed：徽标隐藏、查询不返回，
        // 实例留到章节结束或下一次获得时再清——战斗收尾与日志里可能还按它的 ID 查名字）。
        case 'loseFollower': {
          const target = player(s, textId(ev(node.target)));
          const follower = target.follower && !target.follower.removed ? target.follower : undefined;
          if (!follower) throw new Error(t('engine.error.follower_missing', { name: unitName(s, target.id) }));
          follower.removed = true;
          const origin = presentationOrigin(s, currentSource);
          log(s, t('engine.log.follower_lost', { owner: unitName(s, target.id), name: unitName(s, follower.id) }), 'info', { player: target.id, sourceId: currentSource, presentation: { type: 'follower', actor: follower.id, action: 'lose', name: unitName(s, follower.id), ...(origin && { source: origin }) } });
          break;
        }
        case 'log': log(s, node.text, 'card', { sourceId: currentSource }); break;
        // FB-032：「弹窗提示」——日志照 log 留一条，另外带一次纯文字演出（不进任何规则结算）。
        // 来源标签与星星 / 抽牌那套同源：引擎只下发格式化好的文字，界面原样显示。
        case 'playMusic': { const value = ev(node.music); if (value !== null && !isMusicValue(value)) throw new Error(t('music.invalid')); s.music = value === null ? null : structuredClone(value.$music); log(s, t('music.changed'), 'info', { logHidden: true }); break; }
        case 'notice': { const origin = presentationOrigin(s, currentSource); log(s, node.text, 'card', { player: ctx.self, sourceId: currentSource, presentation: { type: 'notice', actor: ctx.self, text: node.text, ...(origin && { source: origin }) } }); break; }
        // DEV-141（真人 2026-11-30 的 FB-121「展示特效」节点）：走的是「播放音乐」那条通道，不是「弹窗提示」那条——
        // 隐藏日志一条、不进演出队列、不占那 7 项额度、不被 `blocksChoice` 按住待选择，也不产生任何等待
        // （真人原话「也不产生等待」）。差别只是把这次特效的数据挂在事件的 `fx` 字段上，由棋盘层画一次
        // （口径全写在 `shared/types.ts` 的 `EffectFlash` 与 `shared/effectFlashes.ts`）。
        // **落点解析不到一律就地退让、不抛错**：一颗装饰不该把作者这条效果剩下的节点全打断（⑨ 那条）。
        case 'showEffect': {
          // 可选端口留空时求值出来的是 null（不是缺字段），所以这里不能直接用别处那种 `textId(ev(...))`——
          // 那会在「没接目标」这一最常见的写法上抛「需要文本 ID」。非文本一律当「没填」，交给退让梯子。
          const idOf = (expr?: Expr) => {
            if (!expr) return '';
            const value = ev(expr);
            return typeof value === 'string' ? value : '';
          };
          const rawText = node.text === undefined ? null : ev(node.text);
          const flash = resolveFlash({
            kind: node.effect, power: node.power, tone: node.tone, anchor: node.anchor,
            text: rawText === null || rawText === undefined ? '' : displayValue(rawText),
            unit: idOf(node.target), panel: idOf(node.panel),
          }, {
            self: ctx.self,
            selfPanel: s.players.find(p => p.id === ctx.self)?.position,
            isPlayer: id => s.players.some(p => p.id === id),
            isPanel: id => s.catalog.maps[s.mapId].panels.some(p => p.id === id),
          });
          log(s, t('engine.log.show_effect', { name: FLASH_KIND_LABELS[flash.kind] }), 'info', { logHidden: true, ...(ctx.self && { player: ctx.self }), fx: flash });
          break;
        }
        // DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法、
        // 一条特效含数个段按偏移排先后」）：「自定义特效」——自足节点，进演出队列并等待。引擎执行到它时
        // 把端口喂进来的 params 整成位置数组、现构对局快照与解析器（world），把受限 JS 跑完（ctx／helpers
        // 契约在 shared/customEffectRuntime.ts）；逐段解析 at→x／y、color 缺省落触发者席位色→中性灰；
        // 没返回 steps 兜底铺一层棋盘段（节点静态代码）。退让梯子去掉——落点全由代码给。脚本抛错退让成
        // 兜底段＋一条隐藏日志，一颗装饰不该打断作者这条效果。
        case 'customEffect': {
          const paramCount = Number.isInteger(node.paramCount) ? Math.max(0, Math.min(CUSTOM_EFFECT_LIMITS.paramMax, node.paramCount!)) : 0;
          const params: Value[] = Array.from({ length: paramCount }, (_, i) => node.params?.[`param${i}`] ?? null);
          const panels = s.catalog.maps[s.mapId].panels;
          // 一个 id（格子／单位／玩家／随从）→ 棋盘坐标：格子读那格，单位／玩家／随从读那位（或其主人）所在格。
          const pointOf = (id: string) => {
            const panel = panels.find(item => item.id === id);
            if (panel) return { x: panel.x, y: panel.y };
            const creature = s.players.find(unit => unit.id === id) ?? s.players.find(unit => unit.follower?.id === id);
            const home = creature?.position ? panels.find(item => item.id === creature.position) : undefined;
            return home ? { x: home.x, y: home.y } : null;
          };
          const seatColorOf = (value: Value) => {
            const id = isReference(value) ? value.id : typeof value === 'string' ? value : '';
            const creature = id ? s.players.find(unit => unit.id === id) ?? s.players.find(unit => unit.follower?.id === id) : undefined;
            return creature ? SEAT_COLORS[creature.seat] : undefined;
          };
          const nameOf = (value: Value) => {
            const id = isReference(value) ? value.id : typeof value === 'string' ? value : '';
            return id ? s.players.find(unit => unit.id === id)?.name ?? unitName(s, id) : undefined;
          };
          const world: CustomScriptWorld = {
            seatColor: seatColorOf,
            point: value => { const id = isReference(value) ? value.id : typeof value === 'string' ? value : ''; return id ? pointOf(id) : null; },
            name: nameOf,
          };
          // 触发者席位色与坐标（color 缺省与 ctx.x／y 的兜底）。
          const selfColor = seatColorOf(ctx.self);
          const selfPoint = pointOf(ctx.self);
          // 对局快照（口径④）：轮次／当前玩家／各席位（maxHp 读那位角色的基础生命，读不到退当前生命）。
          const game: CustomGameSnapshot = {
            chapter: s.chapter, turn: s.turn, ...(s.players[s.turn] && { currentPlayer: s.players[s.turn].id }),
            players: s.players.map(p => ({ id: p.id, seat: p.seat, ...(p.position && { position: p.position }), hp: asNumber(p.hp), maxHp: s.catalog.characters[p.characterId]?.hp ?? asNumber(p.hp), ko: p.ko, name: p.name })),
          };
          // 脚本里的 rand 走这个种子（确定性：同一章同一回合同一段代码每次执行结果相同）。
          const seed = (s.chapter * 100003 + s.turn * 31 + paramCount * 7 + node.script.length) >>> 0;
          const result = runCustomScript(node.script, {
            seq: seed, ...(ctx.self && { self: ctx.self }), params, game,
            ...(selfPoint && { x: selfPoint.x, y: selfPoint.y }),
          }, seed, world);
          // 逐段解析：at→x／y（panel→那格、unit→那位所在格、x／y 直给；都缺→留空由界面落画面中央），
          // color 缺省落触发者席位色→中性灰；一段都没返回时兜底铺一层棋盘段（节点上那两段静态代码照画）。
          const resolvePoint = (at?: CustomEffectStep['at']): { x?: number; y?: number } => {
            if (!at) return {};
            const resolved = at.panel ? pointOf(at.panel) : at.unit ? pointOf(at.unit) : null;
            if (resolved) return resolved;
            return { ...(at.x !== undefined && { x: at.x }), ...(at.y !== undefined && { y: at.y }) };
          };
          const rawSteps: CustomEffectStep[] = result.steps ?? [{ delayMs: 0, durationMs: result.durationMs, scope: 'board', markup: node.markup, css: node.css }];
          const steps: CustomEffectCueStep[] = rawSteps.map(step => {
            const point = resolvePoint(step.at);
            return {
              delayMs: step.delayMs, durationMs: step.durationMs ?? result.durationMs, ...(step.scope && { scope: step.scope }),
              markup: step.markup ?? '', css: step.css ?? '',
              color: step.color ?? flashColor('seat', selfColor),
              ...(point.x !== undefined && { x: point.x }), ...(point.y !== undefined && { y: point.y }),
              ...(step.camera && { camera: step.camera }),
              ...(step.exitOverview && { exitOverview: true }),
            };
          });
          const origin = presentationOrigin(s, currentSource);
          log(s, result.error ? t('engine.error_custom_script_invalid') : t('engine.log.custom_effect'), result.error ? 'error' : 'info', {
            logHidden: true, ...(ctx.self && { player: ctx.self }), ...(origin && { sourceId: currentSource }),
            presentation: { type: 'customEffect', actor: ctx.self, durationMs: result.durationMs, steps, ...(origin && { source: origin }) },
          });
          break;
        }
      }
      if (hooks.length + jobs.length > 1024) throw new Error(t('engine.error_effect_queue_overflow'));
    }
  }
  return { run, reserveFor, evaluate };
}

/**
 * DEV-81（真人 2026-11-20 报的 bug：「动态费用直接调用子图时数值是对的，但对局里手牌的显示和实际扣的星没适用上」）。
 * 根因在这条通道上：`binary` 节点的加减乘除、`>` / `<=` 这类比较、文本拼接**不是** `graphRuntime` 自己算的，
 * 而是交回 effects 这一份共享求值器（`graphRuntime.ts` 的 binary 分支调 `host.evaluate`）。
 * 费用计算那条通道原先把 `evaluate` 直接做成「一律抛错」（当时以为它只服务于旧版节点），
 * 于是任何带算术或大小比较的费用图都当场算不出来、按 0 结算——卡面显示 0 星、扣星也是 0。
 * 这里把那份**纯表达式求值器**单独借出去给费用计算用：它本身就只读
 * （`passive` 那条 `acceptsPassiveNode` 守卫照样生效），也不碰状态；
 * 旧版语句（`execute`）与改状态的动作（`operation`）仍旧由调用方自己的宿主挡着。
 */
export function passiveExpressionEvaluator(s: GameState, sourceId: string, recipient: string, isPlayer: boolean) {
  const { evaluate } = effectRunner(s, () => sourceId, () => {}, [], [], [], { stat: 'atk', recipient, isPlayer, defaultTarget: { op: 'literal', value: null }, total: 0 });
  return (expression: Expr, context: EffectContext, variables: Record<string, Value>): Value => evaluate(expression, context, variables);
}

/**
 * FB-056：跑一份常驻图，收集「使用卡片限制 / 使用费用修正」这两类规则（与属性修正是同一条通道、
 * 另一种收集模式：`stat` 传 'cardRules'，累加器换成 `rules`）。与属性修正一样是只读查询：
 * 图里任何一步出错都当作「这份作品这次没贡献规则」，不把整局带崩。
 */
export function evaluatePassiveCardRules(s: GameState, sourceId: string, program: PassiveEffect, ctx: EffectContext, recipient: string, isPlayer: boolean, sharedOwner?: string): CardPassiveRules {
  const rules = emptyCardPassiveRules();
  const passive = { stat: 'cardRules' as const, recipient, isPlayer, purpose: undefined, defaultTarget: passiveRecipient(program.target), total: 0, rules, sharedOwner };
  let operations = 0;
  const tick = () => {
    if (++operations > EFFECT_LIMIT) throw new Error(t('engineconv.1045', { p0: EFFECT_LIMIT }));
  };
  const { run } = effectRunner(s, () => sourceId, tick, [], [], [], passive);
  try {
    run(program.body, ctx, Object.create(null));
    return rules;
  } catch {
    return emptyCardPassiveRules();
  }
}

/**
 * FB-058：跑一份常驻图，收集「属性固定」那张属性→固定值的表（与属性修正、使用卡片规则同一条通道、
 * 第三种收集模式：`stat` 传 'statFixes'，累加器换成 `fixes`）。同样是只读查询：
 * 图里任何一步出错都当作「这份作品这次没贡献固定」，不把整局带崩。
 * 同一个属性被多处固定时后写覆盖前写（真人那条「以最晚的一个为准」，与骰子点数限定同一条口径）。
 */
export function evaluatePassiveStatFixes(s: GameState, sourceId: string, program: PassiveEffect, ctx: EffectContext, recipient: string, isPlayer: boolean, sharedOwner?: string): StatFixes {
  const fixes = emptyStatFixes();
  const passive = { stat: 'statFixes' as const, recipient, isPlayer, purpose: undefined, defaultTarget: passiveRecipient(program.target), total: 0, fixes, sharedOwner };
  let operations = 0;
  const tick = () => {
    if (++operations > EFFECT_LIMIT) throw new Error(t('engineconv.1045', { p0: EFFECT_LIMIT }));
  };
  const { run } = effectRunner(s, () => sourceId, tick, [], [], [], passive);
  try {
    run(program.body, ctx, Object.create(null));
    return fixes;
  } catch {
    return emptyStatFixes();
  }
}

/**
 * FB-131：跑一份常驻图，收这件作品压在这趟查询上的「伤害调整」（第四种收集模式：`stat` 传
 * 'damageRules'，累加器换成 `damage`）。与前三条一样是只读查询：图里任何一步出错都当作
 * 「这份作品这次没贡献调整」，不把整局带崩。`combat` 与 `direction` 是这趟查询的口径：
 * 只收方向相符、且范围勾选含这种伤害的节点（全不勾＝两类通用）；合并顺序与上下限在
 * damageRules.effectiveDamage 里做，这里只负责收集。
 */
export function evaluatePassiveDamageRules(s: GameState, sourceId: string, program: PassiveEffect, ctx: EffectContext, recipient: string, isPlayer: boolean, combat: boolean, direction: DamageDirection, sharedOwner?: string): DamageAdjustment[] {
  const damage: DamageAdjustment[] = [];
  const passive = { stat: 'damageRules' as const, recipient, isPlayer, purpose: undefined, defaultTarget: passiveRecipient(program.target), total: 0, damage, combat, damageDirection: direction, sharedOwner };
  let operations = 0;
  const tick = () => {
    if (++operations > EFFECT_LIMIT) throw new Error(t('engineconv.1045', { p0: EFFECT_LIMIT }));
  };
  const { run } = effectRunner(s, () => sourceId, tick, [], [], [], passive);
  try {
    run(program.body, ctx, Object.create(null));
    return damage;
  } catch {
    return [];
  }
}

/**
 * 2026-12-09：跑一份常驻图，收这件作品压在这趟查询上的「常驻属性修正」运算记录（第五种收集形态：
 * `stat` 仍是那条属性 / 骰子数量，累加器换成 `adjustments`）。与其余几条一样是只读查询：图里任何
 * 一步出错都当作「这份作品这次没贡献修正」，不把整局带崩。合并顺序（加减→乘除→下限→上限→取余，
 * 2026-12-31 起取余排在上限之后）与
 * 「能力固定最后」在 statRules.effectiveStat 里做，这里只负责收集；掷骰场合（purpose）在收集时过滤。
 */
export function evaluatePassiveStatAdjustments(s: GameState, sourceId: string, program: PassiveEffect, ctx: EffectContext, stat: PassiveStat, recipient: string, isPlayer: boolean, purpose?: string, sharedOwner?: string): StatAdjustment[] {
  const adjustments: StatAdjustment[] = [];
  const passive = { stat, recipient, isPlayer, purpose, defaultTarget: passiveRecipient(program.target), total: 0, adjustments, sharedOwner };
  let operations = 0;
  const tick = () => {
    if (++operations > EFFECT_LIMIT) throw new Error(t('engineconv.1045', { p0: EFFECT_LIMIT }));
  };
  const { run } = effectRunner(s, () => sourceId, tick, [], [], [], passive);
  try {
    run(program.body, ctx, Object.create(null));
    return adjustments;
  } catch {
    return [];
  }
}

/**
 * 2026-12-09 起这条委托到 statRules：骰子点数（diceFaces）照旧收掩码（最后结算者为准）；
 * 其余属性与骰子数量收逐颗运算记录后按「加减→乘除→下限→上限→取余」合并（倍率旧值的基数是 1，
 * 与旧实现同一口径）。引擎接线（helpers.passiveAdjustments / stat / roll）走上面那条列表通道，
 * 这条保留给既有调用与单测——语义与旧实现一致（纯加算、纯倍率的旧作品结果不变）。
 */
export function evaluatePassiveModifier(s: GameState, sourceId: string, program: PassiveEffect, ctx: EffectContext, stat: PassiveStat, recipient: string, isPlayer: boolean, purpose?: string, sharedOwner?: string) {
  if (stat === 'diceFaces') {
    const passive = { stat, recipient, isPlayer, purpose, defaultTarget: passiveRecipient(program.target), total: 0, sharedOwner };
    let operations = 0;
    const tick = () => {
      if (++operations > EFFECT_LIMIT) throw new Error(t('engineconv.1045', { p0: EFFECT_LIMIT }));
    };
    const { run } = effectRunner(s, () => sourceId, tick, [], [], [], passive);
    try {
      run(program.body, ctx, Object.create(null));
      return passive.total;
    } catch {
      // Attribute queries are read-only. A failed evaluation contributes no modifier.
      return 0;
    }
  }
  const items = evaluatePassiveStatAdjustments(s, sourceId, program, ctx, stat, recipient, isPlayer, purpose, sharedOwner);
  return effectiveStat(stat === 'diceMultiply' ? 1 : 0, items);
}

export function executeEffect(base: GameState, activation: Activation, answers: string[] = [], traceEnabled = false): { state: GameState; trace: EffectTrace } {
  if (findDefinition(base, activation.sourceId)?.kind === 'global') activation = { ...activation, context: { ...activation.context, self: GLOBAL_EFFECT_OWNER } };
  // FB-020：卡片实例激活（出牌/陷阱/横幅）时把实例 ID 绑进上下文，脚本可按卡片记录读写。
  if (activation.cardUid && !activation.context.cardInstanceId) activation = { ...activation, context: { ...activation.context, cardInstanceId: activation.cardUid } };
  // DEV-241：主动效果激活同样把实例 ID 绑进上下文（与卡片实例同档）——待机／战斗那条 activation
  // 只把它挂在 Activation 上、没进上下文，脚本里便读不到「这次是哪一份主动效果」。
  if (activation.activeInstanceId && !activation.context.activeInstanceId) activation = { ...activation, context: { ...activation.context, activeInstanceId: activation.activeInstanceId } };
  const checkpoint = base.effect?.checkpoint;
  const origin: GameState = checkpoint ? { ...checkpoint.state, catalog: base.catalog,
    events: base.events.filter(event => event.seq < checkpoint.state.nextId), revision: base.revision,
    capturePresentation: base.capturePresentation } : base;
  const s = structuredClone(origin); delete s.pending; delete s.effect;
  // Seat connectivity/takeover can change while a choice is pending; it is not effect state.
  for (const p of s.players) {
    const live = base.players.find(other => other.id === p.id);
    if (live) { p.cpu = live.cpu; p.disconnected = live.disconnected; }
  }
  const publish = () => {
    if (!checkpoint) return;
    // Server notices (e.g. CPU takeover) may have allocated IDs between answers.
    // Retain the published prefix and its snapshots, append only fresh replay events.
    const offset = Math.max(0, base.nextId - checkpoint.nextId);
    s.events = [...base.events, ...s.events.filter(event => event.seq >= checkpoint.nextId)
      .map(event => ({ ...event, seq: event.seq + offset }))].slice(-300);
    s.nextId = Math.max(base.nextId, s.nextId + offset);
  };
  const trace: EffectTrace = { steps: [], operations: 0 };
  let currentSource = activation.sourceId; let currentBlock: string | undefined;
  const hooks: HookEvent[] = []; const jobs: Job[] = [];
  // FB-020：出牌会先把卡片移出手牌，生成的卡片弃牌时还不进弃牌堆——这份「在途」实例在状态里无处可寻，
  // 于是脚本里的「卡片记录」变量会误报「卡片实例已失效」。这里留一份引用兜底（状态里找得到时仍以状态为准）。
  const inFlight = new Map<string, CardInstance>();
  if (activation.triggeredTrap) inFlight.set(activation.triggeredTrap.uid, structuredClone(activation.triggeredTrap));
  const findActiveCard: typeof findCard = (state, id) => {
    const found = findCard(state, id);
    const active = inFlight.get(id);
    if (active && (!found || found.card.definitionId === BLANK_HYPER_ID)) return { card: active, location: 'playing' };
    return found;
  };
  let currentGraphSite: GraphTraceData | undefined;
  const tick = (node?: { id?: string; op?: string }, vars?: Record<string, Value>, graph?: GraphTraceData) => {
    if (graph || node?.id && node.id !== currentGraphSite?.nodeId) currentGraphSite = graph;
    currentBlock = node?.id ?? currentBlock;
    if (++trace.operations + origin.chainSteps > EFFECT_LIMIT) throw new ScriptFault(t('engineconv.1046', { p0: EFFECT_LIMIT }), currentSource, currentBlock);
    if (traceEnabled && node?.op && trace.steps.length < 2000) trace.steps.push({ blockId: node.id, op: node.op, variables: structuredClone(vars ?? {}), step: trace.operations, sourceId: currentSource, ...(graph ? { graph: structuredClone(graph) } : {}) });
  };
  const { run, reserveFor } = effectRunner(s, () => currentSource, tick, hooks, jobs, answers, undefined, findActiveCard, useCard, runActiveJob);

  // FB-143：展开场地——场上同时只能有一个场地；新场地展开时旧场地失效（旧卡走 discardCard，不触发 onDiscard 钩子）。
  // 旧 uid 与新 uid 相同（从场地槽里再次使用同一张卡）时不弃旧，直接原地刷新。
  function unfoldField(card: CardInstance, ctx: EffectContext) {
    const source = s.catalog.cards[card.definitionId];
    if (s.field && s.field.card.uid !== card.uid) {
      const old = s.field.card;
      discardCard(s, old);
      log(s, t('engine.log.field_replaced', { owner: unitName(s, ctx.self), card: source?.name ?? card.definitionId, old: s.catalog.cards[old.definitionId]?.name ?? old.definitionId }), 'card', { player: ctx.self, sourceId: source?.id });
    }
    s.field = { card, owner: ctx.self };
  }
  function placeOrDiscard(card: CardInstance, ctx: EffectContext, place?: Activation['place']) {
    if (place === 'field') unfoldField(card, ctx);
    else if (place) (place === 'trap' ? s.traps : s.banners).push({ card, panel: ctx.panel, owner: ctx.self, hidden: place === 'trap' });
    else discardCard(s, card);
  }

  function cardPlayed(source: CardDefinition, ctx: EffectContext, cardUid?: string, place?: Activation['place']): EffectContext {
    const cardContext = { ...ctx, event: { ...ctx.event, eventCard: source.id, eventCardUid: cardUid } };
    // 本波：卡片自带音乐属性的触发时机——普通卡（含旗帜）＝**使用时**（出牌这一趟，两条路径——
    // 玩家从手牌打出与「使用卡片」节点——都先过这里再跑 onPlay 图），陷阱＝**触发时**（触发那一趟的
    // activation 没带 place，布防那一趟 place === 'trap'，正好只把前者换歌），礼物＝**获得时**
    // （在 helpers 的 cardAcquireHookEvents 漏斗里换，这里不重复）。没配音乐完全不改动当前音乐。
    if (source.cardType === 'field' && place === 'field') {
      // FB-143：场地卡展开时按 卡片音乐→使用者角色音乐→地图音乐→停止 回退，并写展开日志与出卡演出。
      applyFieldMusic(s, ctx.self, source.music);
      log(s, t('engine.log.field_unfolded', { owner: unitName(s, ctx.self), card: source.name }), 'card', { player: ctx.self, card: { id: source.id, name: source.name }, presentation: { type: 'card', actor: ctx.self, cardId: source.id } });
    } else {
      if (source.cardType !== 'gift' && !(source.cardType === 'trap' && place === 'trap')) applyWorkMusic(s, source.music);
      if (place !== 'trap') {
        const actor = unitName(s, ctx.self);
        const text = source.cardType === 'trap' ? t('roomx.5264', { p0: actor }) : t('roomx.5265', { p0: actor });
        const cueActor = source.cardType === 'trap' ? ctx.target : ctx.self;
        log(s, text, 'card', { player: ctx.self, card: { id: source.id, name: source.name }, presentation: { type: 'card', actor: cueActor, cardId: source.id } });
      }
    }
    if (source.cardType !== 'trap' || place === 'trap') hooks.push({ hook: 'onCardPlayed', context: cardContext });
    return cardContext;
  }

  function logTrap(ctx: EffectContext) {
    const owner = unitName(s, ctx.self);
    log(s, t('engine.log.trap_placed', { owner, panel: ctx.panel }), 'card', {
      presentation: { type: 'trapPlaced', actor: ctx.self, text: t('engine.log.trap_placed_popup', { owner }) },
    });
  }

  function useCard(value: Value, actor: string, config: Record<string, unknown>): boolean {
    if (!isReference(value) || value.$ref !== 'card' || inFlight.has(value.id) || value.id === activation.cardUid) return false;
    const found = findCard(s, value.id);
    const p = s.players.find(p => p.id === actor);
    if (!found || !p) return false;
    const card = found.card;
    const source = s.catalog.cards[card.definitionId === BLANK_HYPER_ID ? s.catalog.characters[p.characterId]?.hyperId ?? '' : card.definitionId];
    if (!source || s.disabled.includes(source.id) || (config.requireLevel !== false && p.level < source.level)) return false;
    const battle = s.battle;
    if (source.cardType === 'battle' && !battle) return false;
    const place = source.cardType === 'trap' ? 'trap' : source.cardType === 'banner' ? 'banner' : source.cardType === 'field' ? 'field' : undefined;
    if (place === 'trap' && s.traps.some(trap => trap.panel === p.position)) return false;
    const rules = cardPassiveRules(s, actor);
    // 动态费用（真人 2026-11-19）：「使用卡片」节点扣的星也与真人出牌同源——
    // 先取这张卡**此刻**的基础费用（还在原区域里，所以「这张卡」那个参数读得到这一份实例），
    // 再过 FB-056 那笔加值与倍率；「使用卡片限制」的费用条件也按这个基础值判。
    const base = cardBaseCost(s, source, actor, card.uid);
    if (cardUseRestriction(rules, source, base)) return false;
    const cost = config.payCost === false ? 0 : effectiveCardCost(base, rules);
    if (cost && asNumber(p.stars) < cost) return false;
    if (inFlight.size >= 32) throw new Error(t('engine.error_nested_card_use_limit'));

    if (cost) changeStars(p, -cost, s, undefined, hooks);
    const remove = (cards: CardInstance[]) => cards.splice(cards.indexOf(card), 1);
    if (found.owner) remove(found.owner.hand);
    else if (found.location === 'deck' || found.location === 'discard') remove(s[found.location]);
    else if (found.location === 'field') s.field = undefined;
    else {
      const placed = found.location === 'trap' ? s.traps : s.banners;
      placed.splice(placed.findIndex(item => item.card === card), 1);
    }
    if (found.location === 'deck') refreshDeck(s);
    card.definitionId = source.id;
    const opponent = battle?.attacker === actor ? battle.defender : battle?.defender === actor ? battle.attacker : actor;
    const ctx = { ...context(s, actor, opponent), cardInstanceId: card.uid };
    inFlight.set(card.uid, card);
    placeOrDiscard(card, ctx, place);
    const cardContext = cardPlayed(source, ctx, card.uid, place);
    if (place === 'trap') logTrap(ctx);
    else {
      const parentSource = currentSource;
      const parentBlock = currentBlock;
      try {
        runJob({ source, hook: 'onPlay', context: cardContext });
      } catch (error) {
        if (error instanceof NeedChoice) error.sourceId ??= source.id;
        throw error;
      }
      currentSource = parentSource;
      currentBlock = parentBlock;
    }
    inFlight.delete(card.uid);
    if (found.location === 'deck') refreshDeck(s);
    return true;
  }

  function runJob(job: Job) {
    currentSource = job.source.id;
    currentBlock = undefined;
    if (s.disabled.includes(currentSource) || (job.context.reserveInstanceId && !reserveFor(job.context))) return;
    tick();
    const vars: Record<string, Value> = Object.create(null);
    for (const script of job.source.scripts) {
      if (script.event !== job.hook || (job.script && script !== job.script)) continue;
      if (job.hook !== 'onPlay' && script.turnScope && script.turnScope !== 'all') {
        const ownTurn = hasOwnTurn(job.source) && job.context.self === s.players[s.turn]?.id;
        if ((script.turnScope === 'self') !== ownTurn) continue;
      }
      // A hand record's fault does not roll back other listeners on the same event.
      try { run(script.body, job.context, vars); } catch (error) {
        if (!job.context.triggerRecord) throw error;
        log(s, t('engine.log.hand_record_skipped', { error: error instanceof Error ? error.message : String(error) }), 'card', { sourceId: job.source.id });
      }
    }
  }
  // DEV-241 修复：「使用主动效果」节点这份 onPlay 的在途执行——与 useCard 同档：就地跑、归位来源与图位、
  // 挂起（NeedChoice）时把来源点名到这份主动效果自己。交进 effectRunner 供 useActive 那颗调用。
  function runActiveJob(job: Job) {
    const parentSource = currentSource;
    const parentBlock = currentBlock;
    try { runJob(job); } catch (error) {
      if (error instanceof NeedChoice) error.sourceId ??= job.source.id;
      throw error;
    }
    currentSource = parentSource;
    currentBlock = parentBlock;
  }

  try {
    if (activation.sourceId === '__hook') {
      jobs.push(...listeners(s, { hook: activation.hook, context: activation.context }));
    } else {
      const source = findDefinition(s, activation.sourceId);
      if (!source) throw new Error(t('engine.error_effect_source_missing'));
      if (s.disabled.includes(source.id) || !acceptsEffectHook(source, activation.hook)) return { state: s, trace };
      if (activation.cost) { const p = handHolder(s, activation.context.self) ?? player(s, activation.context.self); if (asNumber(p.stars) < activation.cost) throw new Error(t('engine.error_stars_insufficient')); changeStars(p, -activation.cost, s, undefined, hooks); }
      if ((activation.discard || activation.place) && activation.cardUid) {
        const p = handHolder(s, activation.context.self) ?? player(s, activation.context.self); const i = p.hand.findIndex(c => c.uid === activation.cardUid);
        if (i < 0) throw new Error(t('engine.error_card_not_in_hand_now')); const [card] = p.hand.splice(i, 1);
        // 引用移出的那张实例本身：非生成卡片会随它进弃牌堆 / 布防区，记录照常留在状态里；
        // 生成的卡片不进弃牌堆，这份引用就作为在途载体承载本次脚本读写记录。
        inFlight.set(card.uid, card);
        placeOrDiscard(card, { ...activation.context, panel: p.position }, activation.place);
        // DEV-246：打出／布防让这张卡离开手牌，绑在它身上的礼物卡主动效果实例跟着删。
        refreshGiftActives(s, p.id);
      }
      const activationContext = source.kind === 'card' && activation.hook === 'onPlay'
        ? cardPlayed(source, activation.context, activation.cardUid, activation.place)
        : activation.context;
      // DEV-244：待机／战斗选卡打出主动效果（activeActivation 带着 activeInstanceId）——先报使用横幅、再结算。
      if (activation.activeInstanceId) logActiveUse(s, activation.context.self, source.name);
      if (activation.place !== 'trap') jobs.push({ source, hook: activation.hook, context: activationContext });
    }
    while (jobs.length || hooks.length) {
      if (!jobs.length) jobs.push(...listeners(s, hooks.shift()!));
      const job = jobs.shift();
      if (job) runJob(job);
    }
    if (activation.place === 'trap') {
      logTrap(activation.context);
    } else if (activation.sourceId !== '__hook' && activation.hook !== 'onPlay') {
      log(s, t('engine.log.settled', { owner: unitName(s, activation.context.self), card: findDefinition(s, activation.sourceId)?.name }), 'card', { sourceId: activation.sourceId });
    }
    if (activation.triggeredTrap) {
      const discard = s.tasks.find(task => task.type === 'trapDiscard' && task.cardUid === activation.cardUid);
      if (discard) discard.triggeredTrap = inFlight.get(activation.triggeredTrap.uid);
    }
    delete s.areaDisplay;
    s.chainSteps = origin.chainSteps + trace.operations;
    publish();
    return { state: s, trace };
  } catch (error) {
    if (error instanceof NeedChoice) {
      const { catalog: _catalog, events: _events, effect: _effect, pending: _pending, ...originalState } = origin;
      const nextId = s.nextId;
      publish();
      const waiting = s;
      waiting.effect = { activation, answers, checkpoint: { state: structuredClone(originalState), nextId } };
      // 真人追加（不入库）：卡片选择窗口的说明改用「触发这次选择的效果」自己的描述
      // （作品说明，卡片 / 储备效果等），没有写描述就不显示这段文字。
      waiting.pending = { id: `effect-${base.revision}-${answers.length}`, actor: error.actor, kind: error.area ? 'area' : 'effect', ...(error.area ? {area:error.area,areaPositions:error.areaPositions} : {}), label: error.label,
        descriptionKind: findDefinition(base, error.sourceId ?? activation.sourceId)?.kind, description: findDefinition(base, error.sourceId ?? activation.sourceId)?.description?.trim() || undefined, options: error.options, ...(error.publicView ? { publicView: true } : {}), ...(error.optional ? { optional: true } : {}), ...(error.displayOnly ? { displayOnly: true } : {}), ...(error.multi ? { multi: error.multi } : {}) };
      waiting.areaDisplay = s.areaDisplay;
      trace.waiting = true; return { state: waiting, trace };
    }
    const failed = structuredClone(origin); delete failed.effect; delete failed.pending; delete failed.areaDisplay;
    // Already displayed events stay in the log even if a later segment faults and rolls back.
    failed.events = structuredClone(base.events); failed.nextId = base.nextId;
    for (const p of failed.players) {
      const live = base.players.find(other => other.id === p.id);
      if (live) { p.cpu = live.cpu; p.disconnected = live.disconnected; }
    }
    failed.chainSteps=0;
    const message = error instanceof Error ? error.message : String(error);
    const sourceId = error instanceof ScriptFault ? error.sourceId : currentSource;
    removeDisabled(failed, sourceId);
    const graphDefinitionId = currentGraphSite?.definitionId;
    const location = graphDefinitionId && sourceId !== graphDefinitionId ? { graphDefinitionId } : {};
    log(failed, t('enginegraph.11145', { p0: findDefinition(failed, sourceId)?.name ?? sourceId, p1: message }), 'error', { sourceId, blockId: currentBlock, ...location });
    trace.error = message; trace.blockId = currentBlock; trace.sourceId = sourceId; Object.assign(trace, location);
    return { state: failed, trace };
  }
}
