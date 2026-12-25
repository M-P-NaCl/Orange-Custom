import type { EffectContext, GameState, Value, Stat, CardInstance, CardDefinition, Player } from '../shared/types';
import { t } from '../shared/text';
import { EVENT_FIELD_DEFAULTS, GLOBAL_EFFECT_OWNER } from '../shared/types';
import { isReference, type ObjectKind, type ObjectReference } from '../shared/graph/types';
import { objectProperties } from '../shared/graph/registry';
import { BLANK_HYPER_ID, blankHyperDefinition, resolveCardDefinition } from '../shared/blankHyper';
// 动态费用：「获取属性 → 卡片定义 → 费用」要走那台费用计算机（这一处是唯一需要它的属性读取）。
// 与本文件的循环引用（cardCost → graphRuntime → graphObjects → cardCost）只用到函数声明，
// 模块求值期不读对方的绑定，所以 Node / Vite / esbuild 三份打包都跑得平。
import { cardBaseCost } from './cardCost';
import { perspectiveCharacterId, stat } from './helpers';
import { findReserve } from './reserves';
import { findActiveDefinition } from '../shared/active';

export const ref = ($ref: ObjectKind, id: string): ObjectReference => ({ $ref, id });
export function findCard(s: GameState, id: string): { card: CardInstance; owner?: Player; location: string; panel?: string } | undefined {
  for (const owner of s.players) { const card = owner.hand.find(c => c.uid === id); if (card) return { card, owner, location: 'hand' }; }
  for (const location of ['deck', 'discard'] as const) { const card = s[location].find(c => c.uid === id); if (card) return { card, location }; }
  for (const location of ['trap', 'banner'] as const) { const placed = s[location === 'trap' ? 'traps' : 'banners'].find(c => c.card.uid === id); if (placed) return { card: placed.card, location, panel: placed.panel }; }
  // FB-143：场上唯一生效的场地卡——owner 取展开者对应的玩家（随从展开则取主人），没有格子落点。
  if (s.field && s.field.card.uid === id) {
    const owner = s.players.find(p => p.id === s.field!.owner) ?? s.players.find(p => p.follower?.id === s.field!.owner);
    return { card: s.field.card, owner, location: 'field' };
  }
}
export function resolveObject(s: GameState, kind: ObjectKind, id: string, ctx: EffectContext, locateCard = findCard): unknown {
  switch (kind) {
    // FB-138：随从是第三种单位——unit 档的查找面与 player / npc 一样广，随从档只认随从实例。
    case 'unit': return s.players.find(p => p.id === id) ?? s.npcs.find(p => p.id === id) ?? s.players.find(p => p.follower?.id === id)?.follower;
    case 'player': return s.players.find(p => p.id === id);
    case 'npc': return s.npcs.find(p => p.id === id);
    case 'follower': return s.players.find(p => p.follower?.id === id)?.follower;
    case 'character': return s.catalog.characters[id];
    case 'card': return locateCard(s, id);
    // FB-052：牌堆里那张空白 Hyper 卡（ID `__hyper`）在目录里没有作品，按视角角色现取合成定义，
    // 「获取属性 → 定义 → 名称 / 类型 / 费用 / 标签」才不会报「对象不存在」。作者钉不到它（见 shared/blankHyper.ts）。
    case 'cardDefinition': return id === BLANK_HYPER_ID ? blankHyperDefinition(s.catalog, perspectiveCharacterId(s, ctx.self)) : s.catalog.cards[id];
    case 'panel': return s.catalog.maps[s.mapId].panels.find(p => p.id === id);
    case 'map': return s.catalog.maps[id];
    case 'reserve': return s.reserves?.find(r => r.id === id);
    case 'reserveDefinition': return findReserve(s.catalog, id);
    case 'active': return s.actives?.find(a => a.id === id);
    case 'activeDefinition': return findActiveDefinition(s.catalog, id);
    case 'game': return id === s.id ? s : undefined;
    case 'event': return id === '__event' ? ctx : undefined;
    case 'battle': return id === '__battle' ? s.battle : undefined;
  }
}
export function lookupObject(s: GameState, kind: ObjectKind, id: string, ctx: EffectContext, locateCard = findCard): ObjectReference | null {
  return resolveObject(s, kind, id, ctx, locateCard) ? ref(kind, id) : null;
}
export function objectId(value: Value): string {
  if (!isReference(value)) throw new Error(t('engine.plain_38'));
  return value.id;
}
export function objectProperty(s: GameState, value: Value, key: string, ctx: EffectContext, passive: boolean, locateCard = findCard): Value {
  if (!isReference(value)) throw new Error(t('engine.plain_39'));
  const kind = value.$ref, id = value.id;
  if (!objectProperties[kind].some(p => p.id === key)) throw new Error(t('enginegraph.11148', { p0: key }));
  const object = resolveObject(s, kind, id, ctx, locateCard) as Record<string, unknown> | undefined;
  if (!object) throw new Error(t('engine.plain_40'));
  const reference = (type: ObjectKind, target: unknown) => typeof target === 'string' ? lookupObject(s, type, target, ctx, locateCard) : null;
  if (['unit', 'player', 'npc', 'follower'].includes(kind)) {
    if (['hp', 'maxHp', 'stars', 'atk', 'def', 'evd', 'rec', 'handKeep', 'cardUses', 'move'].includes(key)) return stat(s, id, key as Stat, !passive);
    // FB-020：usedCard 保留为「是否已用卡」派生值，新口径读 cardsPlayed / cardUses。
    if (key === 'usedCard') return Number((object as { cardsPlayed?: number }).cardsPlayed ?? 0) > 0;
    if (key === 'cardsPlayed') return Number((object as { cardsPlayed?: number }).cardsPlayed ?? 0);
    if (key.startsWith('base_')) return (s.catalog.characters[String(object.characterId)] as unknown as Record<string, Value>)[key.slice(5)];
    if (key === 'name') return String(object.name ?? s.catalog.characters[String(object.characterId)]?.name ?? id);
    if (key === 'character') return ref('character', String(object.characterId));
    if (key === 'reserves') return (s.reserves ?? []).filter(r => r.owner === id).map(r => ref('reserve', r.id));
    if (key === 'actives') return (s.actives ?? []).filter(a => a.owner === id).map(a => ref('active', a.id));
    if (key === 'isPlayer') return s.players.some(p => p.id === id);
    if (key === 'isWild' || key === 'boss') { const npc = s.npcs.find(n => n.id === id); return key === 'isWild' ? !!npc && !npc.boss : !!npc?.boss; }
    // FB-138：随从的「主人」与「位置」——主人永远是玩家；位置跟着主人走（随从自己不占格）。
    if (kind === 'follower' && key === 'owner') return reference('player', s.players.find(p => p.follower?.id === id)?.id);
    if (key === 'hand') return Array.isArray(object.hand) ? (object.hand as CardInstance[]).map(c => ref('card', c.uid)) : null;
    if (key === 'position' || key === 'home') {
      const position = typeof object[key] === 'string' ? String(object[key]) : key === 'position' && kind === 'follower' ? s.players.find(p => p.follower?.id === id)?.position : undefined;
      return reference('panel', position);
    }
  }
  // 本波：音乐属性从角色／地图放开到卡片与储备效果的定义（子图没有运行时对象，读不到是常态）。
  if (['character', 'map', 'cardDefinition', 'reserveDefinition'].includes(kind) && key === 'music') return object.music ? { $music: structuredClone(object.music) as import('../shared/music').Music } : null;
  if (kind === 'character' && key === 'hyper') return reference('cardDefinition', object.hyperId);
  if (kind === 'card') {
    const found = locateCard(s, id)!;
    if (key === 'id') return id;
    if (key === 'definition') return reference('cardDefinition', found.card.definitionId);
    // 实例费用（真人 2026-12-09）：定义的「费用」传不进实例，读这一份记录（卡片作用域变量 / 标记）的算法
    // 要么看不见、要么当场抛错落成 0；这一项按**这一份实例**跑费用计算机——在手按持有者算用户
    //（与出牌扣星、手牌卡面同一份算法），不在手按读它的人（ctx.self）算；没接费用子图的卡仍读 `cost` 那格。
    if (key === 'cost') return cardBaseCost(s, resolveCardDefinition(s.catalog, found.card.definitionId, perspectiveCharacterId(s, ctx.self)), found.owner?.id ?? ctx.self, found.card.uid);
    if (key === 'owner') return found.owner ? ref('player', found.owner.id) : null;
    if (key === 'location') return found.location;
    if (key === 'panel') return reference('panel', found.panel);
    // 卡片实例本身不存标签，读 tags 时回落到其卡片定义（FB-019）；空白 Hyper 回落到它将要变成的那张真卡（FB-052）。
    if (key === 'tags') return resolveCardDefinition(s.catalog, found.card.definitionId, perspectiveCharacterId(s, ctx.self))?.tags ?? [];
    // FB-052：「是空白 Hyper」读的是**当前**还是不是牌堆里那张空白卡（实例上的 blank 标记要留到卡组刷新时还原空白身份，
    // 所以不能直接照它回答），免得作者拿它筛手牌时把已经变成成品 Hyper 的那张也算进去。
    if (key === 'blank') return found.card.definitionId === BLANK_HYPER_ID;
    return !!found.card[key as 'generated'];
  }
  // FB-054：「获取属性 → 卡内储备定义」对卡片定义与角色定义都可用（角色这一侧的对象种类就叫 character）。
  if ((kind === 'cardDefinition' || kind === 'character') && key === 'inlineReserves') return ((object.inlineReserves ?? []) as { id: string }[]).map(r => ref('reserveDefinition', r.id));
  // 「可以在战斗中使用」是后加的可选字段：旧作品与旧内容包里没有那一条，读出来要答「否」而不是空值，
  // 否则「按属性筛选对象」里筛「等于 否」会漏掉所有老卡。空白 Hyper 那张按视角角色的真卡现取，跟着那张走。
  if (kind === 'cardDefinition' && key === 'battleUsable') return !!object.battleUsable;
  // 动态费用（真人 2026-11-19）：「获取属性 → 卡片定义 → 费用」读的是**这张卡在这个席位手里此刻的费用**，
  // 也就是那台费用计算机现算出来的基础值（没接费用子图的卡仍读 `cost` 那格，与从前一字不差）。
  // 按「读它的那个人」（`ctx.self`）算，与出牌扣星、手牌卡面、待机候选同一份算法；
  // 极端状态（子图没了、跑出错、递归回这张卡自己）按 0，不报错也不禁用作品。
  if (kind === 'cardDefinition' && key === 'cost') return cardBaseCost(s, object as unknown as CardDefinition, ctx.self);
  if (kind === 'panel') {
    if (key === 'type') {
      if (s.players.some(p => p.home === id)) return 'home';
      const type = s.chapterOverrides[id] ?? s.panelOverrides[id] ?? String(object.type);
      return type === 'encounter' && s.bossActive ? 'boss' : type;
    }
    if (key === 'baseType') return String(object.type);
    if (key === 'label') return String(object.label ?? id);
    if (key === 'multiplier') return Number(object.multiplier ?? 1);
    if (key === 'exits') return (object.exits as string[]).map(i => ref('panel', i));
    if (key === 'players' || key === 'owners') return s.players.filter(p => p[key === 'players' ? 'position' : 'home'] === id).map(p => ref('player', p.id));
  }
  if (kind === 'map') {
    if (key === 'panels') return (object.panels as { id: string }[]).map(p => ref('panel', p.id));
    if (key === 'wilds') return (object.wildIds as string[]).map(i => ref('character', i));
    if (key === 'boss') return reference('character', object.bossId);
  }
  if (kind === 'reserve') {
    if (key === 'owner') return object.owner === GLOBAL_EFFECT_OWNER ? ref('unit', GLOBAL_EFFECT_OWNER) : reference('unit', object.owner);
    if (key === 'definition') return reference('reserveDefinition', object.definitionId);
    if (key === 'permanent') return object.remaining === 'permanent';
    if (key === 'remaining') return object.remaining === 'permanent' ? { infinity: 1 } : Number(object.remaining);
  }
  if (kind === 'active') {
    if (key === 'definition') return reference('activeDefinition', object.definitionId);
    if (key === 'owner') return reference('unit', object.owner);
    if (key === 'uses') return object.usesInfinite ? { infinity: 1 } : Number(object.uses);
    if (key === 'cooldown') return Number(object.cooldownRemaining);
    if (key === 'usable') return !!object.usable;
  }
  if (kind === 'game') {
    if (key === 'extraTurn') return s.extraTurn === true;
    if (key === 'currentPlayer') return ref('player', s.players[s.turn].id);
    if (key === 'players') return s.players.map(p => ref('player', p.id));
    if (key === 'npcs') return s.npcs.map(p => ref('npc', p.id));
    if (key === 'map') return ref('map', s.mapId);
    if (key === 'battle') return s.battle ? ref('battle', '__battle') : null;
    // FB-143（真人 2026-12-16）：对局暴露当前生效的场地卡实例；没有场地时为空值。
    if (key === 'fieldCard') return s.field ? ref('card', s.field.card.uid) : null;
    if (key === 'fieldEvents') return s.activeFieldEvents;
    // FB-018：卡组查询辅助计数（只读，不泄露牌序）。
    if (key === 'deckCount') return s.deck.length;
    if (key === 'discardCount') return s.discard.length;
  }
  if (kind === 'event') {
    if (key === 'amount') return ctx.amount;
    if (key === 'panel') return reference('panel', ctx.panel);
    const eventKey = key as keyof typeof EVENT_FIELD_DEFAULTS;
    const raw = ctx.event?.[eventKey] ?? (key === 'eventActor' ? ctx.eventPlayer : key === 'eventTarget' ? ctx.target : EVENT_FIELD_DEFAULTS[eventKey]);
    if (key === 'eventMethod' || typeof raw !== 'string') return raw ?? null;
    return reference(key === 'eventCard' ? 'cardDefinition' : key === 'eventCardUid' ? 'card' : key === 'eventFromPanel' ? 'panel' : 'unit', raw);
  }
  if (kind === 'battle' && ['attacker', 'defender', 'currentAttacker'].includes(key)) return reference('unit', object[key]);
  return (object[key] ?? null) as Value;
}
