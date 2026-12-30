import { describe, expect, it } from 'vitest';
import { asNumber } from '../src/shared/effectValues';
import { applyCommand, cpuCommand, cpuCharacterRoster, createGame, getPlayerView, advance, validateDeck, validateStarter, STAR_GOALS, WIN_GOALS } from '../src/engine/game';
import { DEFAULT_MATCH_SETTINGS } from '../src/shared/matchSettings';
import { executeEffect, evaluatePassiveModifier } from '../src/engine/effects';
import { damageHp, changeStars, context, drawCards, discardCard, refreshDeck, expire, expireReserves, roll, stat, log, type HookEvent } from '../src/engine/helpers';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
import { ref, objectProperty } from '../src/engine/graphObjects';
import { BLANK_HYPER_ID, blankHyperBadge } from '../src/shared/blankHyper';
// FB-095 追加（真人 2026-11-23 18:22）：演出快照那份名单的顺序要与下发名单同源，下面那条用例钉的就是这件事。
import { capturePresentation } from '../src/shared/presentationState';
import { cardTypeLabel } from '../src/shared/labels';
import { RULE_VERSION, CHOICE_SKIP_VALUE, type CardDefinition, type FollowerInstance, type GameState, type Hook, type PassiveEffect, type PlayerSetup, type Statement } from '../src/shared/types';
import type { ObjectReference } from '../src/shared/graph/types';
import { createGraph, createNode } from '../src/shared/graph/types';

function game(count = 1, cpu = false, seed = 42) {
  const catalog = toCatalog(samplePack());
  const seats: PlayerSetup[] = Array.from({ length: count }, (_, i) => ({ id: `u${i}`, name: `玩家${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu }));
  return createGame(catalog, 'seed-orbit', seats, seed);
}
function card(s: GameState, body: Statement[], scripts?: CardDefinition['scripts']) {
  s.catalog.cards['test-effect'] = { ...s.catalog.cards['seed-pocket'], id: 'test-effect', name: '测试效果', cost: 3, scripts: scripts ?? [{ event: 'onPlay', body }] };
  return { sourceId: 'test-effect', hook: 'onPlay' as Hook, context: context(s, s.players[0].id) };
}
function choose(s: GameState, value: string) { return applyCommand(s, s.pending!.actor, { id: `test-${s.revision}`, choiceId: s.pending!.id, value }); }
/** 一张只在指定人手里、带这份常驻图的 GIFT：常驻规则的收件人按「读它的那个席位」收口。 */
function gift(s: GameState, id: string, name: string, body: Statement[], hand: number) {
  s.catalog.cards[id] = { ...s.catalog.cards['seed-pocket'], id, name, cardType: 'gift', cost: 0, passiveEffect: { target: { kind: 'self' }, body } } as CardDefinition;
  s.players[hand].hand = [{ uid: `${id}-card`, definitionId: id }, ...(s.players[hand].hand ?? [])];
  return id;
}
/** CPU 防御选择的测试局面：攻击掷骰已定，防守方 HP 与攻防躲属性可控。 */
function defenseState(attackRoll: number, hp: number, defStat: number, evdStat: number) {
  const s = game(2, true);
  const character = s.catalog.characters['seed-wanderer'];
  character.def = defStat; character.evd = evdStat;
  s.players[1].hp = hp;
  s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: true, strike: 0, currentAttacker: 'u0', currentDefender: 'u1', attackRoll };
  s.pending = { id: 'defense', actor: 'u1', kind: 'defense', label: '选择', options: [{ value: 'def', label: '防御' }, { value: 'evd', label: '闪避' }] };
  return s;
}
/** FB-118 那条要用：把一场战斗按「双方都不用卡片、防御一律硬抗」跑到收场。
 *  中途冒出别的选择（例如这一场打完又问要不要挑战同格下一位）就交回调用处判断，不替它做决定。 */
function fightToFinish(s: GameState, limit = 24) {
  for (let step = 0; step < limit && s.battle; step++) {
    if (!s.pending) { s = advance(s); continue; }
    if (s.pending.kind === 'battleCard') { s = choose(s, 'skip'); continue; }
    if (s.pending.kind === 'defense') { s = choose(s, 'def'); continue; }
    break;
  }
  return s;
}

describe('normal rules and deterministic games', () => {
  it('inserts extra turns by normal-turn priority without advancing the chapter', () => {
    let s = game(3);
    s.turnOrder = ['u1', 'u2', 'u0'];
    s.turn = 1;
    s.players.forEach(player => { player.hand = []; });
    s.extraTurns = { u0: 1, u1: 2, u2: 1 };
    const next = () => {
      s.pending = undefined;
      s.tasks = [{ type: 'nextTurn' }];
      s = advance(s);
      return [s.players[s.turn].id, s.extraTurn === true, s.chapter] as const;
    };
    expect(next()).toEqual(['u1', true, 1]);
    expect(objectProperty(s, ref('game', s.id), 'extraTurn', context(s, 'u1'), false)).toBe(true);
    expect(next()).toEqual(['u1', true, 1]);
    expect(next()).toEqual(['u2', true, 1]);
    expect(next()).toEqual(['u0', true, 1]);
    expect(next()).toEqual(['u2', false, 1]);
    expect(objectProperty(s, ref('game', s.id), 'extraTurn', context(s, 'u2'), false)).toBe(false);
  });
  it('waits until extra turns finish before starting the next chapter', () => {
    let s = game(4);
    s.turnOrder = ['u0', 'u1', 'u2', 'u3'];
    s.turn = 3;
    s.extraTurns = { u0: 1 };
    s.pending = undefined;
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect([s.players[s.turn].id, s.chapter, s.extraTurn]).toEqual(['u0', 1, true]);
    s.pending = undefined;
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect([s.players[s.turn].id, s.chapter, s.extraTurn]).toEqual(['u0', 2, false]);
  });
  it('lets CPU choose empty text and keeps text and number choices distinct', () => {
    const s = game(1, true);
    const longText = '长'.repeat(200);
    const activation = card(s, [
      { op: 'choose', options: { op: 'list', items: [literal(''), literal(1), literal('1'), literal(1), literal(longText)] }, name: '选项', label: '选一项' },
      { op: 'remember', name: '结果', value: { op: 'variable', name: '选项' } },
    ]);
    const waiting = executeEffect(s, activation).state;
    expect(waiting.pending?.options.map(option => option.label)).toEqual(['空文本', '1（数值）', '1（文本）', longText]);
    expect(cpuCommand(waiting)?.value).toBe('');
    expect(executeEffect(s, activation, ['']).state.memory['test-effect:u0'].结果).toBe('');
    expect(executeEffect(s, activation, ['1']).state.memory['test-effect:u0'].结果).toBe(1);
    expect(executeEffect(s, activation, [waiting.pending!.options[2].value]).state.memory['test-effect:u0'].结果).toBe('1');
    const longAnswer = waiting.pending!.options[3].value;
    expect(longAnswer.length).toBeLessThanOrEqual(160);
    expect(executeEffect(s, activation, [longAnswer]).state.memory['test-effect:u0'].结果).toBe(longText);
  });
  it('writes one movement log for the whole move instead of one per panel (FB-078)', () => {
    // 真人 2026-11-13 22:15：「目前移动日志显示非常碎，推荐改为一整次移动只显示一条日志（起始与终点，
    // 以及移动的格数）」。改前每走一格写一条「玩家x 移动至 p7」，一次移动七八条。
    // 现在棋盘要的逐步事件仍在（镜头与走过的轨迹按步走），只是标成 logHidden，日志只剩汇总那一条。
    let s = game(1, true, 7);
    expect(s.pending?.kind).toBe('standby');
    const origin = s.players[0].position;
    s = choose(s, 'move');
    const walkSteps = s.events.filter(event => event.presentation?.type === 'move' && (event.presentation as { method?: string }).method === 'walk');
    expect(walkSteps.length, '掷完骰这一步应该真的走过若干格').toBeGreaterThan(1);
    expect(walkSteps.every(step => step.logHidden), '逐步的走格事件要标成不进日志').toBe(true);
    const summary = s.events.filter(event => event.text.includes('移动到'));
    expect(summary).toHaveLength(1);
    expect(summary[0].logHidden, '汇总那一条必须是看得见的日志').toBeFalsy();
    expect(summary[0].text).toContain('玩家0');
    expect(summary[0].text).toContain(origin);
    expect(summary[0].text).toContain(`（${walkSteps.length} 格）`);
    // 汇总写的是「走完那次移动」的落点：seed 7 这一动落在 p6（传送格），之后那次传送是另一回事，
    // 它自己占一条日志（传送是一次突变，不该并进「走了几格」里去）。
    expect(summary[0].text).toContain((walkSteps.at(-1)!.presentation as { path: string[] }).path[1]);
    // 可见日志里再也找不到逐步那种「移动至 pX」的行；传送那种仍然自己占一条（那是一次突变，不该并进「走了几格」）。
    const visible = s.events.filter(event => !event.logHidden);
    expect(visible.filter(event => event.text.includes('移动至')).length).toBe(0);
    expect(s.movementRunSteps ?? 0, '汇总写过一次之后计数器要清零，别让 endTurn 再补一条').toBe(0);
    const summaries = visible.filter(event => event.text.includes('移动到')).length;
    s = advance(s);
    expect(visible.filter(event => event.text.includes('移动到')).length).toBe(summaries);
  });

  it('limits pre-movement card plays to the cardUses attribute and honors modifiers (FB-020)', () => {
    let s = game(2, true);
    // 引擎命令按不可变方式返回新状态，每步都要从当前 s 上重新取玩家引用。
    const u0 = () => s.players.find(pl => pl.id === 'u0')!;
    u0().level = 5; u0().stars = 99;
    u0().hand = [{ uid: 'k1', definitionId: 'seed-rest' }, { uid: 'k2', definitionId: 'seed-rest' }, { uid: 'k3', definitionId: 'seed-rest' }];
    const standby = () => { s.pending = undefined; s.tasks = [{ type: 'standby' }]; s = advance(s); };
    s.turn = 0; standby();
    // 默认 1 次：第一次待机能出卡。
    expect(s.pending?.kind).toBe('standby');
    expect(s.pending?.options.some(o => o.value === 'k1')).toBe(true);
    s = choose(s, 'k1'); standby();
    // 用完次数：只剩掷骰。
    expect(s.pending?.label).toBe('掷骰移动');
    expect(s.pending?.options.map(o => o.value)).toEqual(['move']);
    // 属性升到 2：可用两张，第三张不再提供。
    s.catalog.characters['seed-wanderer'].cardUses = 2;
    u0().cardsPlayed = 0; standby();
    expect(s.pending?.options.some(o => o.value === 'k2')).toBe(true);
    s = choose(s, 'k2'); standby();
    expect(s.pending?.options.some(o => o.value === 'k3')).toBe(true);
    s = choose(s, 'k3'); standby();
    expect(s.pending?.options.map(o => o.value)).toEqual(['move']);
    // 直接指令越界也会被引擎拒绝（不弹选项硬闯）。
    u0().cardsPlayed = 1; s.catalog.characters['seed-wanderer'].cardUses = 1; u0().stars = 99;
    u0().hand.push({ uid: 'k4', definitionId: 'seed-rest' });
    s.pending = { id: 'stale-1', actor: 'u0', kind: 'standby', label: '', options: [{ value: 'k4', label: '恢复' }] };
    expect(() => applyCommand(s, 'u0', { id: 'x', choiceId: 'stale-1', value: 'k4' })).toThrow('本回合移动前可用卡片次数已用完');
    // 常驻修正把 1 压到 0：完全不给出卡项（战斗内每窗口一张不受影响）。
    const q = u0(); q.cardsPlayed = 0; q.stars = 99;
    q.statuses.push({ id: 'st-cu', sourceId: 'test-lock', sourcePlayer: 'u0', stat: 'cardUses', amount: -1, remaining: 3, unit: 'turn' });
    standby();
    expect(s.pending?.options.map(o => o.value)).toEqual(['move']);
    // DEV-287：属性本身写成 0（不靠修正压）——待机同样完全不给出卡项。
    u0().statuses = u0().statuses.filter(st => st.id !== 'st-cu');
    s.catalog.characters['seed-wanderer'].cardUses = 0;
    u0().cardsPlayed = 0; u0().stars = 99;
    standby();
    expect(s.pending?.options.map(o => o.value)).toEqual(['move']);
  });
  it('records standard-event subscriptions on ordinary cards while in hand (FB-020)', () => {
    let s = game(1);
    // 起手随机：挑一张真正在手的普通卡（非 GIFT / BANNER）作为记录载体。
    const instance = s.players[0].hand.find(c => !c.blank && s.catalog.cards[c.definitionId] && !['gift', 'banner'].includes(s.catalog.cards[c.definitionId]!.cardType))!;
    const def = s.catalog.cards[instance.definitionId];
    def.scripts = [{
      event: 'onDamage',
      body: [
        { op: 'remember', scope: 'card', name: '受伤次数', value: { op: 'binary', operator: '+', left: { op: 'memory', scope: 'card', name: '受伤次数' }, right: { op: 'literal', value: 1 } } },
        { op: 'setMarker', value: { op: 'context', key: 'cardInstance' } },
      ],
    }];
    // 与 GIFT / BANNER 同一条通道：受伤产生标准 onDamage 钩子队列，由 executeEffect 派发。
    const fire = (state: GameState) => {
      const hooks: HookEvent[] = [];
      damageHp(state, 'u0', 1, '', hooks);
      for (const h of hooks) state = executeEffect(state, { sourceId: '__hook', hook: h.hook, context: h.context }, [], true).state;
      return state;
    };
    s = fire(s);
    const held = () => s.players[0].hand.find(c => c.uid === instance.uid)!;
    expect(held().memory?.['受伤次数']).toBe(1);
    // 「这张卡片实例」上下文让作者能判断事件是否与这张牌自身相关。
    expect(held().memory?.__marker).toBe(instance.uid);
    s = fire(s); s = fire(s);
    expect(held().memory?.['受伤次数']).toBe(3);
    // 使用这张卡：onPlay 脚本读取同一份卡片记录，≥3 次则恢复 3 HP。
    // 注意：executeEffect 返回克隆新状态，跨步必须从当前 s 重新取定义引用（旧 def 引用已失效）。
    const defNow = s.catalog.cards[instance.definitionId]!;
    defNow.scripts = [...defNow.scripts, { event: 'onPlay', body: [{ op: 'if', condition: { op: 'binary', operator: '>=', left: { op: 'memory', scope: 'card', name: '受伤次数' }, right: { op: 'literal', value: 3 } }, then: [{ op: 'heal', target: { op: 'context', key: 'self' }, amount: { op: 'literal', value: 3 } }], else: [] }] }];
    const before = asNumber(s.players[0].hp);
    const playedEffect = executeEffect(s, { sourceId: defNow.id, hook: 'onPlay', context: context(s, 'u0'), cardUid: instance.uid }, [], true);
    expect(playedEffect.trace.error).toBeUndefined();
    const played = playedEffect.state;
    expect(asNumber(played.players[0].hp)).toBe(before + 3);
    // 记录体越权（恢复）被白名单拦截：静默跳过，不改状态、不禁用来源、也不拖垮同事件的其他响应。
    played.catalog.cards[defNow.id]!.scripts = [{ event: 'onDamage', body: [{ op: 'remember', scope: 'card', name: '记到了', value: { op: 'literal', value: 1 } }, { op: 'heal', target: { op: 'context', key: 'self' }, amount: { op: 'literal', value: 2 } }] }];
    s = played;
    const hpBefore = asNumber(s.players[0].hp);
    s = fire(s);
    expect(held().memory?.['记到了']).toBe(1);
    expect(asNumber(s.players[0].hp)).toBe(hpBefore - 1); // 伤害照常扣，越权的 heal 没执行
    expect(s.disabled).not.toContain(def.id);
    // 换成 GIFT：同一个 onDamage 脚本恢复全功率生效（回 2 点，封顶 maxHp）。
    let s2 = game(1);
    const carrier = s2.players[0].hand.find(c => !c.blank && s2.catalog.cards[c.definitionId])!;
    const giftDef = s2.catalog.cards[carrier.definitionId];
    giftDef.cardType = 'gift';
    giftDef.scripts = [{ event: 'onDamage', body: [{ op: 'heal', target: { op: 'context', key: 'self' }, amount: { op: 'literal', value: 2 } }] }];
    s2 = fire(s2);
    expect(asNumber(s2.players[0].hp)).toBe(5); // 5 - 1 伤害 + 2 恢复，封顶 5
    expect(s2.disabled).not.toContain(giftDef.id);
    // FB-062（真人 11-13 00:18）：BANNER 在手上只响应「使用卡片时」，插到地图上之后才开始响应其余标准事件。
    let s3 = game(1);
    const flagCarrier = s3.players[0].hand.find(c => !c.blank && s3.catalog.cards[c.definitionId])!;
    const bannerDef = s3.catalog.cards[flagCarrier.definitionId];
    bannerDef.cardType = 'banner';
    bannerDef.scripts = [
      { event: 'onDamage', body: [{ op: 'heal', target: { op: 'context', key: 'self' }, amount: { op: 'literal', value: 2 } }] },
      { event: 'onPlay', body: [{ op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 1 } }] },
    ];
    const flagHp = asNumber(s3.players[0].hp);
    const inHand = fire(s3);
    expect(asNumber(inHand.players[0].hp)).toBe(flagHp - 1); // 只有伤害那一下，在手的 BANNER 不该跳出恢复
    // 出牌那一刻这张卡还在手里，onPlay 仍照常响应。
    const playedFlag = executeEffect(inHand, { sourceId: bannerDef.id, hook: 'onPlay', context: context(inHand, 'u0'), cardUid: flagCarrier.uid }, [], true);
    expect(playedFlag.trace.error).toBeUndefined();
    expect(asNumber(playedFlag.state.players[0].stars)).toBe(asNumber(inHand.players[0].stars) + 1);
    // 插到地图上（s.banners）之后，同一条 onDamage 恢复全功率：-1 伤害 + 2 恢复，净 +1。
    const placed = structuredClone(inHand);
    placed.banners.push({ card: { uid: 'placed-flag', definitionId: bannerDef.id }, owner: 'u0', panel: placed.players[0].position, hidden: false });
    // fire() 直接在传进去的状态上扣血，所以先记下此刻的血量再比对。
    const placedHp = asNumber(placed.players[0].hp);
    const afterPlace = fire(placed);
    expect(asNumber(afterPlace.players[0].hp)).toBe(placedHp + 1);
  });
  it('lets a hand-selected banner graph record in hand and stop responding after placement', () => {
    let s = game(1);
    const graph = createGraph('event', '手牌记录', 'onDamage'); graph.triggerLocation = 'hand';
    const definition: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-hand-banner', name: '手牌旗帜', cardType: 'banner', effectGraph: { version: 2, graphs: [graph], variables: [], records: [] }, scripts: [{ event: 'onDamage', id: graph.id, body: [
      { op: 'remember', scope: 'card', name: 'count', value: { op: 'literal', value: 1 } },
      { op: 'setMarker', value: { op: 'literal', value: '手牌标记' } },
      { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 100 } },
    ] }] };
    s.catalog.cards[definition.id] = definition;
    s.players[0].hand = [{ uid: 'hand-banner', definitionId: definition.id }];
    const fire = (state: GameState) => executeEffect(state, { sourceId: '__hook', hook: 'onDamage', context: context(state, 'u0') }, [], true).state;
    const stars = asNumber(s.players[0].stars);
    s = fire(s);
    expect(s.players[0].hand[0].memory?.count).toBe(1);
    expect(s.players[0].hand[0].memory?.__marker).toBe('手牌标记');
    expect(asNumber(s.players[0].stars)).toBe(stars);
    const played = executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0'), cardUid: 'hand-banner', discard: true, place: 'banner' }, [], true);
    s = played.state;
    s = fire(s);
    expect(s.banners[0].card.memory?.count).toBe(1);
    expect(s.banners[0].card.memory?.__marker).toBe('手牌标记');
    expect(asNumber(s.players[0].stars)).toBe(stars);
  });

  it('lets a hand-selected field graph record before unfolding', () => {
    let s = game(1);
    const graph = createGraph('event', '手牌场地记录', 'onDamage'); graph.triggerLocation = 'hand';
    const definition: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-hand-field', name: '手牌场地', cardType: 'field', effectGraph: { version: 2, graphs: [graph], variables: [], records: [] }, scripts: [{ event: 'onDamage', id: graph.id, body: [
      { op: 'remember', scope: 'card', name: 'count', value: { op: 'literal', value: 1 } },
      { op: 'setMarker', value: { op: 'literal', value: '手牌标记' } },
      { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 100 } },
    ] }] };
    s.catalog.cards[definition.id] = definition;
    s.players[0].hand = [{ uid: 'hand-field', definitionId: definition.id }];
    const stars = asNumber(s.players[0].stars);
    s = executeEffect(s, { sourceId: '__hook', hook: 'onDamage', context: context(s, 'u0') }, [], true).state;
    expect(s.players[0].hand[0].memory?.count).toBe(1);
    expect(s.players[0].hand[0].memory?.__marker).toBe('手牌标记');
    expect(asNumber(s.players[0].stars)).toBe(stars);
  });

  it('keeps a field-selected field graph off hand and full-power after unfolding', () => {
    let s = game(1);
    const graph = createGraph('event', '场地伤害', 'onDamage');
    const definition: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-field-location', name: '场上场地', cardType: 'field', effectGraph: { version: 2, graphs: [graph], variables: [], records: [] }, scripts: [{ event: 'onDamage', id: graph.id, body: [
      { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 2 } },
    ] }] };
    s.catalog.cards[definition.id] = definition;
    s.players[0].hand = [{ uid: 'field-card', definitionId: definition.id }];
    const fire = (state: GameState) => executeEffect(state, { sourceId: '__hook', hook: 'onDamage', context: context(state, 'u0') }, [], true).state;
    const stars = asNumber(s.players[0].stars);
    s = fire(s);
    expect(asNumber(s.players[0].stars)).toBe(stars);
    const played = executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0'), cardUid: 'field-card', discard: true, place: 'field' }, [], true);
    s = played.state;
    s = fire(s);
    expect(asNumber(s.players[0].stars)).toBe(stars + 2);
  });

  it('dispatches hand and field graphs for the same event independently', () => {
    let s = game(1);
    const hand = createGraph('event', '手牌响应', 'onDamage'); hand.triggerLocation = 'hand';
    const field = createGraph('event', '场上响应', 'onDamage'); field.triggerLocation = 'field';
    const definition: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-multiple-runtime-graphs', name: '多图旗帜', cardType: 'banner', effectGraph: { version: 2, graphs: [hand, field], variables: [], records: [] }, scripts: [
      { event: 'onDamage', id: hand.id, body: [
        { op: 'remember', scope: 'card', name: 'count', value: { op: 'literal', value: 1 } },
        { op: 'setMarker', value: { op: 'literal', value: '手牌标记' } },
      ] },
      { event: 'onDamage', id: field.id, body: [
        { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 2 } },
      ] },
    ] };
    s.catalog.cards[definition.id] = definition;
    s.players[0].hand = [{ uid: 'multi-graph-banner', definitionId: definition.id }];
    const fire = (state: GameState) => executeEffect(state, { sourceId: '__hook', hook: 'onDamage', context: context(state, 'u0') }, [], true).state;
    const stars = asNumber(s.players[0].stars);
    s = fire(s);
    expect(s.players[0].hand[0].memory?.count).toBe(1);
    expect(s.players[0].hand[0].memory?.__marker).toBe('手牌标记');
    expect(asNumber(s.players[0].stars)).toBe(stars);
    const played = executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0'), cardUid: 'multi-graph-banner', discard: true, place: 'banner' }, [], true);
    s = played.state;
    s = fire(s);
    expect(s.banners[0].card.memory?.count).toBe(1);
    expect(asNumber(s.players[0].stars)).toBe(stars + 2);
  });

  // FB-143（真人 2026-12-16）：场地卡展开/替换/全功率响应与「没有 onPlay 效果也展开」。
  it('unfolds a field card on play, replaces the old field, and makes the field respond to all events (FB-143)', () => {
    let s = game(2);
    const fieldDef: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-field-a', name: '场地甲', cardType: 'field', scripts: [
      { event: 'onDamage', body: [{ op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 1 } }] },
      { event: 'onPlay', body: [{ op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 2 } }] },
    ] } as CardDefinition;
    s.catalog.cards[fieldDef.id] = fieldDef;
    s.players[0].hand.push({ uid: 'field-a', definitionId: fieldDef.id });
    const fire = (state: GameState) => {
      const hooks: HookEvent[] = [];
      damageHp(state, 'u0', 1, '', hooks);
      for (const h of hooks) state = executeEffect(state, { sourceId: '__hook', hook: h.hook, context: h.context }, [], true).state;
      return state;
    };
    const starsBefore = asNumber(s.players[0].stars);
    // 在手未展开：场地卡只响应 onPlay/onAcquire，其余事件（onDamage）不生效。
    const inHand = fire(s);
    expect(asNumber(inHand.players[0].stars)).toBe(starsBefore);
    // 使用场地卡：移出手牌、展开场地（即使有 onPlay 效果也照常执行），并写展开日志。
    const played = executeEffect(inHand, { sourceId: fieldDef.id, hook: 'onPlay', context: context(inHand, 'u0'), cardUid: 'field-a', discard: true, place: 'field' }, [], true);
    expect(played.trace.error).toBeUndefined();
    expect(played.state.field?.card.uid).toBe('field-a');
    expect(played.state.field?.owner).toBe('u0');
    expect(played.state.players[0].hand.some(c => c.uid === 'field-a')).toBe(false);
    expect(asNumber(played.state.players[0].stars)).toBe(starsBefore + 2);
    expect(played.state.events.some(event => event.text.includes('展开了场地'))).toBe(true);
    // 展开后场地全功率响应其余事件。
    const unfolded = fire(played.state);
    expect(asNumber(unfolded.players[0].stars)).toBe(starsBefore + 3);
    // 新场地展开：旧场地失效（旧卡进弃牌堆、写替换日志），旧场地不再响应事件，新场地生效。
    const fieldDef2: CardDefinition = { ...fieldDef, id: 'test-field-b', name: '场地乙', scripts: [
      { event: 'onDamage', body: [{ op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 10 } }] },
    ] } as CardDefinition;
    unfolded.catalog.cards[fieldDef2.id] = fieldDef2;
    unfolded.players[0].hand.push({ uid: 'field-b', definitionId: fieldDef2.id });
    const replaced = executeEffect(unfolded, { sourceId: fieldDef2.id, hook: 'onPlay', context: context(unfolded, 'u0'), cardUid: 'field-b', discard: true, place: 'field' }, [], true);
    expect(replaced.trace.error).toBeUndefined();
    expect(replaced.state.field?.card.uid).toBe('field-b');
    expect(replaced.state.discard.some(c => c.uid === 'field-a')).toBe(true);
    expect(replaced.state.events.some(event => event.text.includes('原场地'))).toBe(true);
    const starsBeforeReplace = asNumber(replaced.state.players[0].stars);
    const afterReplace = fire(replaced.state);
    expect(asNumber(afterReplace.players[0].stars)).toBe(starsBeforeReplace + 10);
    // 没有 onPlay 脚本的场地卡：使用后照样展开场地并替换旧场地。
    const bareDef: CardDefinition = { ...fieldDef, id: 'test-field-bare', name: '无效果场地', scripts: [] } as CardDefinition;
    afterReplace.catalog.cards[bareDef.id] = bareDef;
    afterReplace.players[0].hand.push({ uid: 'field-bare', definitionId: bareDef.id });
    const barePlay = executeEffect(afterReplace, { sourceId: bareDef.id, hook: 'onPlay', context: context(afterReplace, 'u0'), cardUid: 'field-bare', discard: true, place: 'field' }, [], true);
    expect(barePlay.trace.error).toBeUndefined();
    expect(barePlay.state.field?.card.uid).toBe('field-bare');
    expect(barePlay.state.discard.some(c => c.uid === 'field-b')).toBe(true);
  });
  // FB-143：场地卡在手 onAcquire 按只读记录（与旗帜同口径），onDraw 等其余事件不响应。
  it('keeps a field card in hand to onPlay/onAcquire with onAcquire as a read-only record (FB-143)', () => {
    const s = game(2);
    const fieldDef: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-field-acquire', cardType: 'field', scripts: [
      { event: 'onDraw', body: [{ op: 'setMarker', value: { op: 'literal', value: '抽到不该响' } }] },
      { event: 'onAcquire', body: [
        { op: 'setMarker', value: { op: 'literal', value: '场地到手' } },
        { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 100 } },
      ] },
    ] } as CardDefinition;
    s.catalog.cards[fieldDef.id] = fieldDef;
    s.deck.unshift({ uid: 'field-acq', definitionId: fieldDef.id });
    const starsBefore = asNumber(s.players[0].stars);
    const run = executeEffect(s, card(s, [{ op: 'draw', target: self, count: literal(1), mode: 'draw' }]), [], true);
    expect(run.trace.error).toBeUndefined();
    expect(run.state.players[0].hand.find(c => c.uid === 'field-acq')?.memory?.__marker).toBe('场地到手');
    expect(asNumber(run.state.players[0].stars)).toBe(starsBefore);
    expect(run.state.events.some(event => event.text.includes('跳过在手记录'))).toBe(true);
  });
  // FB-143：场地卡常驻效果只在展开后生效；「使用卡片」节点也能展开场地并替换旧场地。
  it('applies field passive effects only after unfolding and unfolds via action:useCard (FB-143)', () => {
    const s = game(2);
    const baseAtk = asNumber(stat(s, 'u0', 'atk'));
    const fieldDef: CardDefinition = { ...s.catalog.cards['seed-pocket'], id: 'test-field-passive', cardType: 'field', passive: { atk: 3 } } as CardDefinition;
    s.catalog.cards[fieldDef.id] = fieldDef;
    s.players[0].hand.push({ uid: 'field-passive', definitionId: fieldDef.id });
    expect(asNumber(stat(s, 'u0', 'atk'))).toBe(baseAtk);
    const played = executeEffect(s, { sourceId: fieldDef.id, hook: 'onPlay', context: context(s, 'u0'), cardUid: 'field-passive', discard: true, place: 'field' }, [], true);
    expect(played.trace.error).toBeUndefined();
    expect(asNumber(stat(played.state, 'u0', 'atk'))).toBe(baseAtk + 3);
    // action:useCard 节点：从手牌使用场地卡，展开场地（即使没有 onPlay 脚本）。
    const s2 = game(2);
    const bareDef: CardDefinition = { ...s2.catalog.cards['seed-pocket'], id: 'test-field-use', cardType: 'field', scripts: [] } as CardDefinition;
    s2.catalog.cards[bareDef.id] = bareDef;
    s2.players[0].hand.push({ uid: 'field-use', definitionId: bareDef.id });
    const graph = createGraph('event', '使用场地', 'onPlay');
    const useNode = createNode('action:useCard');
    useNode.values.card = ref('card', 'field-use');
    graph.nodes.push(useNode);
    graph.edges.push({ id: 'exec-use', source: graph.nodes[0].id, sourcePort: 'next', target: useNode.id, targetPort: 'in', kind: 'exec' });
    const hostDef = s2.catalog.cards['seed-pocket'];
    hostDef.effectGraph = { version: 2, graphs: [graph], variables: [], records: [] };
    hostDef.scripts = [{ event: 'onPlay', body: [{ op: 'graph', graphId: graph.id }] }];
    const used = executeEffect(s2, { sourceId: hostDef.id, hook: 'onPlay', context: context(s2, 'u0') }, [], true);
    expect(used.trace.error).toBeUndefined();
    expect(used.state.field?.card.uid).toBe('field-use');
    expect(used.state.players[0].hand.some(c => c.uid === 'field-use')).toBe(false);
    expect(used.state.events.some(event => event.text.includes('展开了场地'))).toBe(true);
  });
  // DEV-75（真人 2026-11-19 02:18）：「给卡片响应的事件添加一个种类『获得此卡时』。可以用于即时显示卡片标记等状态。」
  // 单测钉三件事：① 六种进手途径都登记这条，进手那一刻标记就写好（不必等下一个事件才看得见）；
  // ② 只有被拿到那一张实例响应——同作品另一张在手的、别的作品在手的都不跟着打标记；
  // ③ 这条同样受「在手只读记录」那套约束，并且手牌里的旗帜卡只听见这一条（FB-062 其余事件照旧不响）。
  it('marks a card the moment it is acquired, on every route into hand (DEV-75)', () => {
    const carrier = 'seed-rest';
    const armed = () => {
      const state = game(2);
      // 标记正文直接写「进手方式」，这样哪条途径触发的当场就能读出来。
      state.catalog.cards[carrier] = { ...state.catalog.cards[carrier], scripts: [{
        event: 'onAcquire', body: [{ op: 'setMarker', value: { op: 'context', key: 'eventMethod' } }],
      }] };
      return state;
    };
    const markerOf = (state: GameState, cardUid: string) => state.players[0].hand.find(c => c.uid === cardUid)?.memory?.__marker;
    // ①② 抽牌与「取牌」（`draw` 节点的两种模式，牌堆顶先摆上这张卡）
    for (const mode of ['draw', 'take'] as const) {
      const s = armed();
      s.deck.unshift({ uid: `in-${mode}`, definitionId: carrier });
      const fired = executeEffect(s, card(s, [{ op: 'draw', target: self, count: literal(1), mode }]), [], true);
      expect(fired.trace.error, `抽牌 / 取牌这条途径 ${mode}`).toBeUndefined();
      expect(markerOf(fired.state, `in-${mode}`), mode).toBe(mode);
    }
    // ③ 效果「生成卡片」
    const given = armed();
    const generated = executeEffect(given, card(given, [{ op: 'giveCard', target: self, cardId: carrier }]), [], true);
    expect(generated.trace.error).toBeUndefined();
    expect(generated.state.players[0].hand.some(c => c.definitionId === carrier && c.memory?.__marker === 'generate'),
      '效果生成的那张一进手就该有标记').toBe(true);
    // ④ 转交给另一席（旧式「转移卡片」是从自己手里给人，所以这张先在 u0 手里）——收到那一席手里的实例响。
    const handed = armed();
    handed.players[0].hand.push({ uid: 'to-u1', definitionId: carrier });
    const moved = executeEffect(handed, card(handed, [{ op: 'transferCard', target: literal('u1'), card: literal('to-u1') }]), [], true);
    expect(moved.trace.error).toBeUndefined();
    expect(moved.state.players[1].hand.find(c => c.uid === 'to-u1')?.memory?.__marker, '收到那张才算被获得').toBe('transfer');
    expect(moved.state.players[0].hand.some(c => c.uid === 'to-u1'), '卡片已经离开 u0 的手').toBe(false);
    // ⑤ 「将卡组卡片加入手牌」——不占抽牌，同样算获得
    const hoisted = armed();
    hoisted.deck.unshift({ uid: 'from-deck', definitionId: carrier });
    const toHand = executeEffect(hoisted, card(hoisted, [{ op: 'deckToHand', target: self, cards: { op: 'literal', value: [ref('card', 'from-deck')] } }]), [], true);
    expect(toHand.trace.error).toBeUndefined();
    expect(markerOf(toHand.state, 'from-deck')).toBe('deck');
    // ⑥ 踩格拾取（宝藏 Hyper / 孢子那两种拾取物，走 `game.ts` 的 land 分支）
    const picked = armed();
    picked.turn = 0;
    picked.pending = undefined;
    picked.pickups = [{ panel: picked.players[0].position, kind: 'hyper', cardId: carrier }];
    picked.tasks = [{ type: 'land' }];
    const landed = advance(picked);
    const lifted = landed.players[0].hand.find(c => c.definitionId === carrier && c.memory?.__marker);
    expect(lifted?.memory?.__marker, '拾取到手也该有标记').toBe('pickup');
    // 只有这一张实例响应：同一件作品另一张已在手的、以及别的作品那一张都不跟着写标记。
    const scoped = armed();
    scoped.players[0].hand.push({ uid: 'already-held', definitionId: carrier }, { uid: 'other-work', definitionId: 'seed-pocket' });
    scoped.deck.unshift({ uid: 'arriving', definitionId: carrier });
    const arrived = executeEffect(scoped, card(scoped, [{ op: 'draw', target: self, count: literal(1), mode: 'draw' }]), [], true);
    expect(arrived.trace.error).toBeUndefined();
    expect(markerOf(arrived.state, 'arriving')).toBe('draw');
    expect(markerOf(arrived.state, 'already-held'), '同作品的另一张不该被连带打上').toBeUndefined();
    expect(markerOf(arrived.state, 'other-work'), '别的作品更不该响').toBeUndefined();
  });

  it('keeps the acquisition entry a read-only hand record and lets a banner in hand hear only it (DEV-75)', () => {
    const carrier = 'seed-rest';
    // 只读那一档照旧：标记写好，改状态的节点被静默跳过，来源作品不被禁用，日志留一行「跳过在手记录」。
    const strict = game(2);
    strict.catalog.cards[carrier] = { ...strict.catalog.cards[carrier], scripts: [{
      event: 'onAcquire', body: [
        { op: 'setMarker', value: { op: 'literal', value: '已获得' } },
        { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 100 } },
      ],
    }] };
    strict.deck.unshift({ uid: 'strict-card', definitionId: carrier });
    const starsBefore = asNumber(strict.players[0].stars);
    const strictRun = executeEffect(strict, card(strict, [{ op: 'draw', target: self, count: literal(1), mode: 'draw' }]), [], true);
    expect(strictRun.state.players[0].hand.find(c => c.uid === 'strict-card')?.memory?.__marker).toBe('已获得');
    expect(asNumber(strictRun.state.players[0].stars)).toBe(starsBefore);
    expect(strictRun.state.disabled).not.toContain(carrier);
    expect(strictRun.state.events.some(event => event.text.includes('跳过在手记录'))).toBe(true);
    // 真人 11-19 当面定的口径：手牌里的旗帜卡也能听见这一条，但按只读记录跑。
    // 同一条定义上再挂一条「有玩家抽牌后」——那条按 FB-062 在手不响，所以标记是「旗子到手」而不是它，正好一起钉住。
    const flagState = game(2);
    const banner: CardDefinition = { ...flagState.catalog.cards[carrier], id: 'test-flag', cardType: 'banner', scripts: [
      { event: 'onDraw', body: [{ op: 'setMarker', value: { op: 'literal', value: '抽到就该不响' } }] },
      { event: 'onAcquire', body: [
        { op: 'setMarker', value: { op: 'literal', value: '旗子到手' } },
        { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: { op: 'literal', value: 100 } },
      ] },
    ] };
    flagState.catalog.cards[banner.id] = banner;
    flagState.deck.unshift({ uid: 'flag-card', definitionId: banner.id });
    const flagStars = asNumber(flagState.players[0].stars);
    const flagRun = executeEffect(flagState, card(flagState, [{ op: 'draw', target: self, count: literal(1), mode: 'draw' }]), [], true);
    expect(flagRun.state.players[0].hand.find(c => c.uid === 'flag-card')?.memory?.__marker).toBe('旗子到手');
    expect(asNumber(flagRun.state.players[0].stars)).toBe(flagStars);
    // 已经插到地图上的旗帜不再响应这一条：它手上那份实例早就不在了（没有可绑的实例 ID）。
    const placedOnly = game(2);
    placedOnly.catalog.cards['test-flag2'] = { ...banner, id: 'test-flag2', scripts: [
      { event: 'onAcquire', body: [{ op: 'remember', name: '听见了', value: { op: 'context', key: 'eventCardUid' } }] },
    ] };
    placedOnly.banners.push({ card: { uid: 'placed-flag2', definitionId: 'test-flag2' }, owner: 'u0', panel: placedOnly.players[0].position, hidden: false });
    placedOnly.deck.unshift({ uid: 'unrelated', definitionId: carrier });
    const placedRun = executeEffect(placedOnly, card(placedOnly, [{ op: 'draw', target: self, count: literal(1), mode: 'draw' }]), [], true);
    expect(placedRun.trace.error).toBeUndefined();
    expect(placedRun.state.memory['test-flag2:u0'], '地图上的那面旗不该替新拿到那张做事').toBeUndefined();
  });

  // DEV-133（真人 2026-11-30）：「给储备效果的响应事件中增加『获得此效果时』的事件……同一个储备效果增加层数也算
  // 『获得』，会触发此事件，但需要用一个事件参数进行区分」。钉六件事：
  // ① 第一次授予响一次、`eventStacked` 是 0；② 叠加型（stack）再授予也算获得，同一份实例上再响一次且它是 1；
  // ③ 只有刚被获得那一份实例响应——交叉型（cross）两份实例各响一次（不是三次），别的作品名下那份不连带；
  // ④ 授予到别的席位身上同样算，事件里的「授予者」与入口的「自己」分得开；
  // ⑤ 卡内储备与独立储备同一条口径（都是 `kind === 'reserve'`），照样响；
  // ⑥ 消耗层数、把实例结束掉都不补触发（只有「授予」那一刻算获得）。
  it('hears 获得此效果时 on every grant and separates a fresh grant from a stack refresh (DEV-133)', () => {
    const gainId = 'test-reserve-gain';
    const grant = (target: string, layers = 1): Statement => ({ op: 'grantReserve', target: literal(target), reserveId: gainId, duration: literal(3), layers: literal(layers) });
    // 计数记在**储备实例自己**那份存储上（储备效果的 `remember` 不带 scope 时按 `reserveInstanceId` 落到那一份实例的
    // `memory`，见 `effects.ts` 的 remember 分支），于是「这一份实例响了几次」直接读得出来；
    // 事件参数那两条也原样存下来，读得到才证明派发时真的填进去了。
    const hear = (name = '听见'): Statement => ({ op: 'remember', name, value: { op: 'binary', operator: '+', left: { op: 'memory', name }, right: literal(1) } });
    const body: Statement[] = [
      hear(),
      { op: 'if', condition: { op: 'binary', operator: '==', left: { op: 'context', key: 'eventStacked' }, right: literal(1) }, then: [hear('叠层')], else: [hear('新获得')] },
      { op: 'remember', name: '授予者', value: { op: 'context', key: 'eventActor' } },
      { op: 'remember', name: '持有者', value: { op: 'context', key: 'self' } },
    ];
    const build = (stacking: 'stack' | 'cross') => {
      const s = game(2);
      (s.catalog.reserves ??= {})[gainId] = { id: gainId, kind: 'reserve', name: '叠层测试', author: '', description: '', revision: 1, unit: 'turn', stacking, scripts: [{ event: 'onReserveGain', body }] };
      return s;
    };
    const heldBy = (s: GameState, definitionId = gainId, owner = 'u0') => (s.reserves ?? []).filter(effect => effect.definitionId === definitionId && effect.owner === owner);
    // 每份实例一组计数，按实例在状态里的顺序排：[听见, 新获得, 叠层]
    const counts = (s: GameState, definitionId = gainId, owner = 'u0') => heldBy(s, definitionId, owner).map(effect => [effect.memory?.听见 ?? 0, effect.memory?.新获得 ?? 0, effect.memory?.叠层 ?? 0]);
    // ①② 叠加型：两次授予合并成一份实例（层数 2），但「获得」这一条响两次，参数把两种情况分开。
    const stacked = build('stack');
    const merged = executeEffect(stacked, card(stacked, [grant('u0'), grant('u0')]), [], true);
    expect(merged.trace.error).toBeUndefined();
    expect(merged.state.reserves?.filter(effect => effect.definitionId === gainId)).toHaveLength(1);
    expect(merged.state.reserves?.[0].layers).toBe(2);
    expect(counts(merged.state)).toEqual([[2, 1, 1]]);
    expect([heldBy(merged.state)[0].memory?.授予者, heldBy(merged.state)[0].memory?.持有者]).toEqual(['u0', 'u0']);
    // ③ 交叉型：两份实例各算一次「新获得」。派发若不按储备实例 ID 筛，第二次授予会把已在场那份也算进去（变成 3 次）。
    const crossed = build('cross');
    const twice = executeEffect(crossed, card(crossed, [grant('u0'), grant('u0')]), [], true);
    expect(twice.trace.error).toBeUndefined();
    expect(twice.state.reserves?.filter(effect => effect.definitionId === gainId)).toHaveLength(2);
    // 两份实例各响一次：派发若不按储备实例 ID 筛，第二次授予会把已在场那一份也算进去（变成 [2, …]）。
    expect(counts(twice.state)).toEqual([[1, 1, 0], [1, 1, 0]]);
    // ③′ 别的作品名下那份实例不跟着响：另一份储备定义也订阅这一条，先给它一份实例，再授予上面那份。
    const others = build('cross');
    (others.catalog.reserves ??= {})['test-other-gain'] = { id: 'test-other-gain', kind: 'reserve', name: '别的作品', author: '', description: '', revision: 1, unit: 'turn', stacking: 'cross', scripts: [{ event: 'onReserveGain', body: [hear()] }] };
    const otherRun = executeEffect(others, card(others, [{ op: 'grantReserve', target: literal('u0'), reserveId: 'test-other-gain', duration: literal(3), layers: literal(1) }, grant('u0')]), [], true);
    expect(otherRun.trace.error).toBeUndefined();
    // 两边各响自己那一次：别的作品名下那份实例没有被连带，这一份也没替它响。
    expect(counts(otherRun.state, gainId)).toEqual([[1, 1, 0]]);
    expect(counts(otherRun.state, 'test-other-gain')).toEqual([[1, 0, 0]]);
    // ④ 授予到 u1 身上：这份效果的图挂在 u1 名下，事件里写的授予者仍是执行这次效果的 u0。
    const given = build('stack');
    const toRival = executeEffect(given, card(given, [grant('u1')]), [], true);
    expect(toRival.trace.error).toBeUndefined();
    expect(counts(toRival.state, gainId, 'u1')).toEqual([[1, 1, 0]]);
    expect([heldBy(toRival.state, gainId, 'u1')[0].memory?.持有者, heldBy(toRival.state, gainId, 'u1')[0].memory?.授予者]).toEqual(['u1', 'u0']);
    expect(heldBy(toRival.state, gainId, 'u0'), 'u0 自己身上没有这份效果，不该响').toHaveLength(0);
    // ⑤ 卡内储备：内层那份同样是 `kind === 'reserve'`，本体授予它的那一刻它自己就能听见。
    const host = game(1);
    const brave = host.catalog.cards['seed-brave'];
    brave.effectGraph = undefined;
    brave.scripts = [{ event: 'onPlay', body: [{ op: 'grantReserve', target: self, reserveId: 'seed-brave-reserve', duration: literal(1), layers: literal(1) }] }];
    brave.inlineReserves![0].scripts = [{ event: 'onReserveGain', body: [hear()] }];
    const played = executeEffect(host, { sourceId: 'seed-brave', hook: 'onPlay', context: context(host, 'u0') }, [], true);
    expect(played.trace.error).toBeUndefined();
    expect(counts(played.state, 'seed-brave-reserve', 'u0'), '卡内储备同样要响这一条').toEqual([[1, 0, 0]]);
    // ⑥ 消耗层数与结束实例都不补触发：只有「授予」那一刻登记一次获得。
    const drained = build('stack');
    const grantedOnce = executeEffect(drained, card(drained, [grant('u0', 2)]), [], true);
    expect(grantedOnce.trace.error).toBeUndefined();
    expect(counts(grantedOnce.state)).toEqual([[1, 1, 0]]);
    const afterDrain = executeEffect(grantedOnce.state, card(grantedOnce.state, [
      { op: 'consumeReserve', target: self, reserveId: gainId, mode: 'layers', amount: literal(1) },
    ]), [], true);
    expect(afterDrain.trace.error).toBeUndefined();
    expect(heldBy(afterDrain.state)[0].layers, '扣掉一层，实例还在（剩 1 层）').toBe(1);
    expect(counts(afterDrain.state), '扣层数不算再获得一次').toEqual([[1, 1, 0]]);
    const ended = executeEffect(afterDrain.state, card(afterDrain.state, [{ op: 'endReserve', target: self, reserveId: gainId }]), [], true);
    expect(ended.trace.error).toBeUndefined();
    expect(ended.state.reserves?.some(effect => effect.definitionId === gainId), '结束掉也不补触发（实例与它的计数一起没了）').toBe(false);
  });

  // DEV-290（真人 2026-12-30）：「玩家星星变化时」——星星**真正变了**（delta ≠ 0）才响，登记点只有
  // `changeStars` 一个漏斗。钉五件事：
  // ① 效果加星星响一次，三颗参数都填对（操作者＝星星变了的单位、变化量带符号、变化后＝落定后的数）；
  // ② 出卡扣费那一笔照响，变化量是负的；③ 没真变（幅度 0）不响；扣到夹在 0 上照响一次（变化量记实际扣掉的）；
  // ④ 野怪／Boss 也响（操作者就是那只野怪），随从没有星星什么都不响；
  // ⑤ 击倒抢星那两笔各响一次（输家掉星在前、赢家抢星在后）。
  it('hears 玩家星星变化时 on every star change with the signed delta and the new total (DEV-290)', () => {
    const hear: Statement[] = [
      { op: 'remember', name: '听见', value: { op: 'binary', operator: '+', left: { op: 'memory', name: '听见' }, right: literal(1) } },
      { op: 'remember', name: '操作者', value: { op: 'context', key: 'eventActor' } },
      { op: 'remember', name: '变化量', value: { op: 'context', key: 'amount' } },
      { op: 'remember', name: '变化后', value: { op: 'context', key: 'eventStars' } },
    ];
    // 订阅挂在玩家角色身上：事件参数那几条原样存下来，读得到才证明派发时真的填进去了。
    const subscribe = (s: GameState) => { s.catalog.characters['seed-wanderer'].scripts = [{ event: 'onStarsChange', body: hear }]; };
    const heard = (s: GameState) => s.memory['seed-wanderer:u0'];
    // ① 效果加星星：响一次，操作者是 u0、变化量 +5、变化后是加完的那个数。
    const s = game(2);
    subscribe(s);
    const before = asNumber(s.players[0].stars);
    const gained = executeEffect(s, card(s, [{ op: 'change', target: self, stat: 'stars', amount: literal(5) }]), [], true);
    expect(gained.trace.error).toBeUndefined();
    expect(heard(gained.state).听见).toBe(1);
    expect([heard(gained.state).操作者, heard(gained.state).变化量, heard(gained.state).变化后]).toEqual(['u0', 5, before + 5]);
    // ② 出卡扣费那一笔照响（变化量为负）；③ 幅度 0 那笔不响。
    const paid = executeEffect(gained.state, { ...card(gained.state, []), cost: 2 }, [], true);
    expect(paid.trace.error).toBeUndefined();
    expect(heard(paid.state).听见).toBe(2);
    expect([heard(paid.state).变化量, heard(paid.state).变化后]).toEqual([-2, before + 3]);
    const still = executeEffect(paid.state, card(paid.state, [{ op: 'change', target: self, stat: 'stars', amount: literal(0) }]), [], true);
    expect(still.trace.error).toBeUndefined();
    expect(heard(still.state).听见, '幅度 0 不算变化，不补响').toBe(2);
    // ③′ 扣到夹在 0 上：照响一次，变化量记**实际**扣掉的那部分（4 → 0 是 −4，不是 −100）。
    const clamped = executeEffect(still.state, card(still.state, [{ op: 'change', target: self, stat: 'stars', amount: literal(-100) }]), [], true);
    expect(clamped.trace.error).toBeUndefined();
    expect([heard(clamped.state).听见, heard(clamped.state).变化量, heard(clamped.state).变化后]).toEqual([3, -4, 0]);
    // ④ 野怪／Boss 也响（操作者就是那只野怪）；随从没有星星，一笔都不登记。
    const direct = game(2);
    const npcHooks: HookEvent[] = [];
    const npc = direct.npcs[0];
    const npcBefore = asNumber(npc.stars);
    changeStars(npc, 3, direct, undefined, npcHooks);
    expect(npcHooks).toHaveLength(1);
    expect(npcHooks[0].hook).toBe('onStarsChange');
    expect([npcHooks[0].context.event?.eventActor, npcHooks[0].context.amount, npcHooks[0].context.event?.eventStars]).toEqual([npc.id, 3, npcBefore + 3]);
    const flatHooks: HookEvent[] = [];
    changeStars(npc, 0, direct, undefined, flatHooks);
    expect(flatHooks, '幅度 0 不登记').toHaveLength(0);
    const followerHooks: HookEvent[] = [];
    changeStars({ battleMode: 'optional' } as unknown as FollowerInstance, 3, direct, undefined, followerHooks);
    expect(followerHooks, '随从没有星星，什么都不响').toHaveLength(0);
    // ⑤ 击倒抢星：输家掉星（−2）在前、赢家抢星（+2）在后，操作者各是各的。
    const fight = game(2);
    fight.players[1].stars = 4;
    fight.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: true, strike: 0 };
    const fightHooks: HookEvent[] = [];
    damageHp(fight, 'u1', 5, 'u0', fightHooks, true);
    const stolen = fightHooks.filter(hook => hook.hook === 'onStarsChange');
    expect(stolen).toHaveLength(2);
    expect([stolen[0].context.event?.eventActor, stolen[0].context.amount]).toEqual(['u1', -2]);
    expect([stolen[1].context.event?.eventActor, stolen[1].context.amount]).toEqual(['u0', 2]);
  });

  it('refills the deck the moment it runs empty and clears per-instance records on the way in (FB-063 / FB-064)', () => {
    const s = game(1);
    // 造现场：卡组只剩最后一张，其余都在弃牌堆里，其中一张带着作者写的卡片记录与手牌标记。
    const all = s.deck;
    const [lastCard] = all;
    const marked = { ...all[1], memory: { 受伤次数: 2, __marker: '旧标记' } };
    s.deck = [lastCard];
    s.discard = [marked, ...all.slice(2)];
    const hooks: HookEvent[] = [];
    drawCards(s, 'u0', 1, 'draw', hooks);
    // FB-064（真人 11-13 00:49）：抽掉最后一张的当场就把弃牌堆洗回来了，不再留着「卡组 0 张」等下次抽牌。
    expect(s.deck).toHaveLength(all.length - 1);
    expect(s.discard).toHaveLength(0);
    expect(s.players[0].hand.map(c => c.uid)).toContain(lastCard.uid);
    // FB-063（真人 11-13 00:48）：洗进新卡组的每一张剥掉随实例走的记录（卡片记录变量与手牌标记都在 memory 里），身份字段留着。
    const reborn = s.deck.find(c => c.uid === marked.uid)!;
    expect(reborn.memory).toBeUndefined();
    expect(reborn.definitionId).toBe(marked.definitionId);
    // 日志顺序：先「获得 N 张卡片」，再补一行「卡组被重新洗切」，措辞沿用「洗切卡组」那颗节点那一条。
    const texts = s.events.map(e => e.text);
    expect(texts.filter(text => text === '卡组被重新洗切')).toHaveLength(1);
    expect(texts.indexOf('卡组被重新洗切')).toBeGreaterThan(texts.findIndex(text => text.includes('获得 1 张卡片')));
    // 「卡组 → 弃牌堆」把卡组抽空时同样当场刷新：刚丢弃那几张随之洗回新卡组，记录也一并清掉。
    const drained = game(1);
    const drainedDefinition = drained.deck[0].definitionId;
    drained.deck = [{ uid: 'top-1', definitionId: drainedDefinition, memory: { 计数: 5 } }];
    drained.discard = [{ uid: 'gone-1', definitionId: drainedDefinition }];
    const drainedRun = executeEffect(drained, card(drained, [{ op: 'deckToDiscard', target: self, cards: { op: 'literal', value: [ref('card', 'top-1')] } }]));
    expect(drainedRun.trace.error).toBeUndefined();
    expect(drainedRun.state.discard).toHaveLength(0);
    expect(drainedRun.state.deck.map(c => c.uid).sort()).toEqual(['gone-1', 'top-1']);
    expect(drainedRun.state.deck.find(c => c.uid === 'top-1')?.memory).toBeUndefined();
    // 对照组：效果把弃牌堆里那张直接插回卡组（不是刷新）时，记录原样跟着走（真人 11-13 定的「只限刷新那一次重置」）。
    const moved = game(1);
    moved.discard = [{ uid: 'keep-1', definitionId: 'seed-rest', memory: { 计数: 7 } }];
    moved.deck = [];
    const movedRun = executeEffect(moved, card(moved, [{ op: 'addToDeck', cards: { op: 'literal', value: [ref('card', 'keep-1')] }, position: 'top' }]));
    expect(movedRun.trace.error).toBeUndefined();
    expect(movedRun.state.deck.find(c => c.uid === 'keep-1')?.memory?.计数).toBe(7);
    // 两边都空：卡组留 0 张，不报错也不卡流程。
    const empty = game(1);
    empty.deck = [];
    empty.discard = [];
    const emptyHooks: HookEvent[] = [];
    expect(() => drawCards(empty, 'u0', 3, 'draw', emptyHooks)).not.toThrow();
    expect(empty.deck).toHaveLength(0);
    expect(empty.discard).toHaveLength(0);
  });
  it('concatenates text through the concat operator of the binary expression (FB-067)', () => {
    const s = game(1);
    // FB-067（真人 11-13 01:23，11-13 02:0x 改口径：拼接进现有算法表，不另开「数值 / 文本」模式）：
    // 两个操作数按界面显示读法转成文本再首尾相连，对象引用取它的 ID；数值那一路一字不变。
    const act = card(s, [
      { op: 'remember', name: '拼属性', value: { op: 'binary', operator: 'concat', left: { op: 'literal', value: '等级' }, right: { op: 'read', target: self, stat: 'level' } } },
      { op: 'remember', name: '拼数字', value: { op: 'binary', operator: 'concat', left: { op: 'literal', value: 1 }, right: { op: 'literal', value: '级' } } },
      { op: 'remember', name: '含', value: { op: 'binary', operator: 'contains', left: { op: 'memory', name: '拼属性' }, right: { op: 'literal', value: '1' } } },
      { op: 'remember', name: '等', value: { op: 'binary', operator: '==', left: { op: 'literal', value: '等级1' }, right: { op: 'memory', name: '拼属性' } } },
      { op: 'remember', name: '对象', value: { op: 'binary', operator: 'concat', left: { op: 'literal', value: '单位 ' }, right: { op: 'context', key: 'self' } } },
      { op: 'remember', name: '数值档', value: { op: 'binary', operator: '+', left: { op: 'literal', value: 2 }, right: { op: 'literal', value: 3 } } },
    ]);
    const run = executeEffect(s, act);
    expect(run.trace.error).toBeUndefined();
    const stored = run.state.memory['test-effect:u0'];
    expect(stored.拼属性).toBe('等级1');
    expect(stored.拼数字).toBe('1级');
    expect(stored.含).toBe(true);
    expect(stored.等).toBe(true);
    expect(stored.对象).toBe('单位 u0');
    expect(stored.数值档).toBe(5);
    // 「加法」这一路仍只吃数值：拿文本进去照旧按「需要有限数值」报出来，不会被悄悄拼成字符串。
    const strict = game(1);
    const plus = executeEffect(strict, card(strict, [{ op: 'remember', name: '加', value: { op: 'binary', operator: '+', left: { op: 'literal', value: 'a' }, right: { op: 'literal', value: 1 } } }]));
    expect(plus.trace.error).toContain('需要有限数值');
  });
  it('marks only the fixed system actions as primary options (FB-023)', () => {
    let s = game(2, true);
    const u0 = () => s.players.find(pl => pl.id === 'u0')!;
    s.turn = 0;
    u0().stars = 99;
    u0().hand = [{ uid: 'k1', definitionId: 'seed-rest' }, { uid: 'k2', definitionId: 'seed-rest' }, { uid: 'k3', definitionId: 'seed-rest' }, { uid: 'k4', definitionId: 'seed-rest' }, { uid: 'k5', definitionId: 'seed-rest' }];
    // 待机弹窗：只有「掷骰前进」带 primary，出卡等并列项不再抢高亮。
    s.pending = undefined; s.tasks = [{ type: 'standby' }]; s = advance(s);
    expect(s.pending?.kind).toBe('standby');
    expect(s.pending?.options[0]).toMatchObject({ value: 'move', label: '掷骰前进', primary: true });
    expect(s.pending!.options.slice(1).every(option => option.primary === undefined)).toBe(true);
    // 回合结束的弃牌整理是并列选牌：任何一项都不高亮。
    s.pending = undefined; s.tasks = [{ type: 'endTurn' }]; s = advance(s);
    expect(s.pending?.kind).toBe('discard');
    expect(s.pending!.options.length).toBeGreaterThan(0);
    expect(s.pending!.options.every(option => option.primary === undefined)).toBe(true);
    // 恢复掷骰是系统推进项：保留高亮。
    s.pending = undefined; s.tasks = [{ type: 'recover' }]; s = advance(s);
    expect(s.pending?.kind).toBe('recover');
    expect(s.pending?.options[0]?.primary).toBe(true);
  });
  it('pops reserve gain, consume and expire presentations (FB-022)', () => {
    let s = game(1);
    const reserveCues = () => s.events.filter(e => (e.presentation as { type?: string } | undefined)?.type === 'reserve')
      .map(e => (e.presentation as unknown as { action: string }).action);
    // 「攻击提升」战斗卡的常驻图授予每场 1 层储备：使用后立即出现获得弹窗。
    s = executeEffect(s, { sourceId: 'seed-brave', hook: 'onPlay', context: context(s, 'u0') }, [], false).state;
    expect(s.reserves?.length).toBe(1);
    expect(reserveCues()).toContain('gain');
    // 消耗层数出「consume」弹窗（角色定义不吃 onPlay 激活，这里把消耗脚本挂到卡片上）。
    s.catalog.cards['seed-brave'].scripts = [{ event: 'onPlay', body: [{ op: 'consumeReserve', target: { op: 'context', key: 'self' }, reserveId: 'seed-brave-reserve', mode: 'layers', amount: { op: 'literal', value: 1 } }] }];
    s = executeEffect(s, { sourceId: 'seed-brave', hook: 'onPlay', context: context(s, 'u0') }, [], false).state;
    expect(s.reserves?.length ?? 0).toBe(0);
    expect(reserveCues()).toContain('consume');
    // 战斗计时储备在战斗结束计时到期时出「expire」弹窗。
    s = game(1);
    s = executeEffect(s, { sourceId: 'seed-brave', hook: 'onPlay', context: context(s, 'u0') }, [], false).state;
    expect(reserveCues()).toContain('gain');
    expireReserves(s, 'battle');
    expect(reserveCues()).toContain('expire');
  });
  it('pops an author-written notice without touching the rules (FB-032)', () => {
    const s = game(1);
    const activation = card(s, [{ op: 'notice', text: '陷阱已埋好' }]);
    const result = executeEffect(s, activation, [], false);
    const cues = result.state.events.filter(event => (event.presentation as { type?: string } | undefined)?.type === 'notice');
    expect(cues).toHaveLength(1);
    // 弹窗带作者写的原文、来源标签（FB-004 那套 presentationOrigin），署名是效果拥有者。
    expect(cues[0].presentation).toMatchObject({ type: 'notice', actor: 'u0', text: '陷阱已埋好', source: `卡片「${s.catalog.cards['test-effect']!.name}」` });
    // 与「记录消息」一样只留信息：日志有这行字，规则数值一项都没动。
    expect(cues[0].text).toBe('陷阱已埋好');
    expect({
      hp: result.state.players[0].hp, stars: result.state.players[0].stars,
      position: result.state.players[0].position, movement: result.state.movement,
    }).toEqual({ hp: s.players[0].hp, stars: s.players[0].stars, position: s.players[0].position, movement: s.movement });
  });
  // FB-144（真人 2026-12-20）：移交卡片与生成卡片各弹一次窗——移交写「{recipient} 获得了 {owner} 的卡片」（不带卡名）、
  // 生成写「生成了 1 张卡片」（只报张数）。与抽牌／弃牌同档：同一条事件既留对局日志又带弹窗演出。
  it('pops transfer and generate card presentations with the agreed wording (FB-144)', () => {
    // 移交：u0 手里那张转交给 u1——卡片真的移过去，弹窗与日志都写「玩家1 获得了 玩家0 的卡片」。
    const s = game(2);
    s.players[0].hand.push({ uid: 'to-u1', definitionId: 'seed-rest' });
    const transferred = executeEffect(s, card(s, [{ op: 'transferCard', target: literal('u1'), card: literal('to-u1') }]), [], false);
    expect(transferred.state.players[1].hand.some(c => c.uid === 'to-u1'), '卡片确实转到 u1 手里').toBe(true);
    const transferCue = transferred.state.events.find(event => (event.presentation as { type?: string } | undefined)?.type === 'cardTransfer');
    expect(transferCue, '移交应弹一条 cardTransfer').toBeDefined();
    expect(transferCue!.presentation).toMatchObject({ type: 'cardTransfer', actor: 'u1', from: 'u0', source: '卡片「测试效果」' });
    expect(transferCue!.text).toBe('玩家1 获得了 玩家0 的卡片');
    // 生成：效果给自己生成一张——卡进手，弹窗与日志都写「生成了 1 张卡片」。
    const g = game(2);
    const generated = executeEffect(g, card(g, [{ op: 'giveCard', target: self, cardId: 'seed-rest' }]), [], false);
    expect(generated.state.players[0].hand.some(c => c.definitionId === 'seed-rest' && c.generated), '生成的那张进了 u0 手牌').toBe(true);
    const genCue = generated.state.events.find(event => (event.presentation as { type?: string } | undefined)?.type === 'cardGenerated');
    expect(genCue, '生成应弹一条 cardGenerated').toBeDefined();
    expect(genCue!.presentation).toMatchObject({ type: 'cardGenerated', actor: 'u0', count: 1, source: '卡片「测试效果」' });
    expect(genCue!.text).toBe('生成了 1 张卡片');
  });
  it('settles passive dice modifiers per roll purpose with last-wins faces (FB-021)', () => {
    const s = game(1);
    // 常驻数值（角色定义上的 plain passive）：骰子数量 +1、点数限定为 {4,5}。
    const character = s.catalog.characters['seed-wanderer'];
    character.passive = { ...(character.passive ?? {}), diceCount: 1, diceFaces: 0b011000 };
    const hookList: HookEvent[] = [];
    for (let i = 0; i < 10; i++) {
      const r = roll(s, 'u0', 'move', hookList);
      expect(r.dice).toBe(2);
      expect(r.raw).toBeGreaterThanOrEqual(8);
      expect(r.raw).toBeLessThanOrEqual(10);
    }
    // 场合限定：只在勾选的投掷场合计入。
    const gated: PassiveEffect = { body: [{ op: 'passiveModifier', stat: 'diceCount', amount: { op: 'literal', value: 2 }, purposes: ['攻击'] }] };
    expect(evaluatePassiveModifier(s, 'test-dice', gated, context(s, 'u0'), 'diceCount', 'u0', true, '攻击')).toBe(2);
    expect(evaluatePassiveModifier(s, 'test-dice', gated, context(s, 'u0'), 'diceCount', 'u0', true, '移动')).toBe(0);
    // 点数限定为「最后结算到的一个为准」，不做并集。
    const lastWins: PassiveEffect = { body: [
      { op: 'passiveModifier', stat: 'diceFaces', amount: { op: 'literal', value: 0 }, faces: ['1', '2'] },
      { op: 'passiveModifier', stat: 'diceFaces', amount: { op: 'literal', value: 0 }, faces: ['6'] },
    ] as Statement[] };
    expect(evaluatePassiveModifier(s, 'test-faces', lastWins, context(s, 'u0'), 'diceFaces', 'u0', true, '卡片效果')).toBe(0b100000);
    // 倍率常驻修正：默认 1，按乘算，未命中场合不生效。
    const doubled: PassiveEffect = { body: [{ op: 'passiveModifier', stat: 'diceMultiply', amount: { op: 'literal', value: 3 } }] };
    expect(evaluatePassiveModifier(s, 'test-mul', doubled, context(s, 'u0'), 'diceMultiply', 'u0', true, '格子')).toBe(3);
    // FB-021 复验改进：独立的「限制骰子点数」语句——后结算覆盖前值，场合限定照常生效。
    const standalone: PassiveEffect = { body: [
      { op: 'restrictDiceFaces', target: { op: 'context', key: 'self' }, faces: ['3', '4'] },
      { op: 'restrictDiceFaces', target: { op: 'context', key: 'self' }, faces: ['6'], purposes: ['攻击'] },
    ] };
    expect(evaluatePassiveModifier(s, 'test-standalone', standalone, context(s, 'u0'), 'diceFaces', 'u0', true, '攻击')).toBe(0b100000);
    expect(evaluatePassiveModifier(s, 'test-standalone', standalone, context(s, 'u0'), 'diceFaces', 'u0', true, '移动')).toBe(0b001100);
    // 独立节点同样参与真实投掷：非攻击场合仍按 {3,4} 限定（数量修正来自上面的 plain passive）。
  });
  it('uses the last seat for the end of a chapter and the first for the next start', () => {
    let s = game(4);
    s.catalog.characters['seed-wanderer'].scripts = (['chapterStart', 'chapterEnd'] as const).map(event => ({
      event, turnScope: 'self', body: [{ op: 'remember', name: event, value: { op: 'context', key: 'chapter' } }],
    }));
    // FB-095 之后「本章最后一位」是按**出手次序**算的，不再是席位表的最后一格。这条测的是章节边界，
    // 所以先把次序钉回席位顺序（打乱之后边界跟着走，由下面那条 FB-095 用例专门钉）。
    s.turnOrder = s.players.map(p => p.id);
    s.turn = 3;
    s.pending = undefined;
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect(s.memory['seed-wanderer:u3']).toEqual({ chapterEnd: 1 });
    expect(s.memory['seed-wanderer:u0']).toEqual({ chapterStart: 2 });
    expect(s.turn).toBe(0);
  });
  it('shuffles who moves first at game start without touching the seat list or the dealt hands (FB-095)', () => {
    // 真人 2026-11-23 14:01：「现在游戏开始时玩家顺序与房间中的顺序一致，应当进行打乱」。
    // 钉四件事：席位表本身不动（席位号、席位色、存档里各席的位置都不受影响）、出手次序是一份完整的席位排列、
    // `turn` 仍是席位表下标且指向这份次序的第一位、同一颗种子下发给每席的牌一张没变（抽排在发牌之后、
    // 用的又是独立种子流，所以后面的掷骰与抽卡序列也逐点不变）。
    const firsts = new Set<string>();
    for (let seed = 1; seed <= 24; seed++) {
      const s = game(4, true, seed);
      expect(s.players.map(p => p.id), '席位表不该被打乱').toEqual(['u0', 'u1', 'u2', 'u3']);
      expect(s.turnOrder, '出手次序必须正好覆盖四席').toEqual(expect.arrayContaining(['u0', 'u1', 'u2', 'u3']));
      expect(new Set(s.turnOrder).size).toBe(4);
      expect(s.players[s.turn].id, '先手就是这份次序的第一位').toBe(s.turnOrder![0]);
      firsts.add(s.players[s.turn].id);
      const pinned = game(4, true, seed);
      pinned.turnOrder = pinned.players.map(p => p.id);
      expect(s.players.map(p => p.hand.map(c => c.definitionId)), '发牌不能因为打乱而变').toEqual(
        pinned.players.map(p => p.hand.map(c => c.definitionId)));
    }
    expect(firsts.size, '24 局里不该总是同一席先手').toBeGreaterThan(1);
  });
  it('ends the chapter at the last entry of the shuffled order and resumes at its first (FB-095)', () => {
    let s = game(4);
    s.turnOrder = ['u2', 'u0', 'u3', 'u1'];
    s.turn = s.players.findIndex(p => p.id === 'u3');
    s.pending = undefined;
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect(s.players[s.turn].id).toBe('u1');
    s.turn = s.players.findIndex(p => p.id === 'u1');
    s.pending = undefined;
    s.tasks = [{ type: 'nextTurn' }];
    s = advance(s);
    expect(s.chapter, '走完这份次序的最后一位就该换章').toBe(2);
    expect(s.players[s.turn].id, '新一章从次序的第一位重新开始').toBe('u2');
  });
  it('lists players in move order while every seat number stays on its own row (FB-095 追加口径)', () => {
    // 真人 2026-11-23 15:2x 对「名单要不要跟着出手次序排」给的口径：「按照局内出手次序为准」。
    // 排的是下发的这份视图名单（对局侧栏、玩家明细、观战与沙盒读的都是它），席位号与席位色仍跟着 `p.seat`。
    const s = game(4, true, 42);
    s.turnOrder = ['u2', 'u0', 'u3', 'u1'];
    const view = getPlayerView(s, 'u0');
    expect(view.players.map(p => p.id), '从上往下就是谁先动、随后是谁').toEqual(['u2', 'u0', 'u3', 'u1']);
    expect(view.players.map(p => p.seat), '只是换了行，每行还是自己那一席').toEqual([2, 0, 3, 1]);
    // 名单一重排，下发那份 `turn` 就得跟着变成**这份名单里的位次**：客户端两处读的都是
    // `game.players[game.turn]`（棋盘取当前行动者、界面取「我」与当前席位），不跟着改就会指到错的人
    // （presentation.spec.ts:940 那条演出用例实测抓到过：该显示 CPU 2 的那一手显示成了 CPU 4）。
    s.turn = s.players.findIndex(p => p.id === 'u3');
    const turned = getPlayerView(s, 'u0');
    expect(turned.players[turned.turn].id, '视图里的 turn 指向的必须是当前行动者').toBe('u3');
    expect(turned.players[turned.turn].seat).toBe(3);
    // 旧存档读不到这份次序 → 照席位顺序，与从前一字不差；那份表长度跟席位数对不上也照样退回，不猜。
    delete s.turnOrder;
    expect(getPlayerView(s, 'u0').players.map(p => p.id)).toEqual(['u0', 'u1', 'u2', 'u3']);
    s.turnOrder = ['u1', 'u0'];
    expect(getPlayerView(s, 'u0').players.map(p => p.id)).toEqual(['u0', 'u1', 'u2', 'u3']);
  });
  it('captures presentation snapshots with that same roster order (FB-095 追加)', () => {
    // 真人 2026-11-23 18:22：「开局后第一个玩家完成回合后，玩家列表部分会更改显示顺序，应当一开始就是实际的顺序」。
    // 根因不在实时视图（上面那条早就钉过它按出手次序排），在**演出快照**：演出队列跑完之前界面一份一份读的
    // 是事件带的快照（`playbackSteps` 拿 `presentationFields` 覆盖 `players` 与 `turn`），而快照当时排的是
    // 席位顺序——两份顺序不同源，列表就在演出追上实时那一刻整体跳一次。开局那一串发牌与首个回合的演出最长，
    // 所以看上去正好是「第一位玩家走完这一手之后才换顺序」。
    const s = game(4, true, 42);
    s.turnOrder = ['u2', 'u0', 'u3', 'u1'];
    s.turn = s.players.findIndex(p => p.id === 'u0');
    const view = getPlayerView(s, 'u0');
    const snap = capturePresentation(s);
    expect(snap.players.map(p => p.id), '快照那份名单必须与下发名单同一个顺序').toEqual(view.players.map(p => p.id));
    expect(snap.players.map(p => p.seat), '快照里每行还是自己那一席').toEqual([2, 0, 3, 1]);
    // 快照里的 `turn` 同样得是**那份名单里的位次**：客户端两处读的都是 `game.players[game.turn]`
    // （棋盘取当前行动者、界面取当前席位），排了名单不换 turn 就会指到错的人，不换名单换 turn 也一样错。
    expect(snap.players[snap.turn].id).toBe('u0');
    expect(snap.turn, '与实时视图同一个位次，演出与实时之间不会错位').toBe(view.turn);
    // 旧存档读不到那份次序：两边都退回席位顺序，与打乱之前一字不差。
    delete s.turnOrder;
    expect(capturePresentation(s).players.map(p => p.id)).toEqual(['u0', 'u1', 'u2', 'u3']);
    expect(getPlayerView(s, 'u0').players.map(p => p.id)).toEqual(['u0', 'u1', 'u2', 'u3']);
  });
  it('retains the battle opponent through battle end and returns empty text outside combat', () => {
    let s = game(4);
    s.catalog.characters['seed-wanderer'].scripts = [{
      event: 'afterBattle', body: [{ op: 'remember', name: '对手', value: { op: 'context', key: 'battleOpponent' } }],
    }];
    s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: true, strike: 2 };
    s.pending = undefined;
    s.tasks = [{ type: 'attack' }];
    s = advance(s);
    expect(s.memory['seed-wanderer:u0'].对手).toBe('u1');
    expect(s.memory['seed-wanderer:u1'].对手).toBe('u0');
    expect(s.memory['seed-wanderer:u2'].对手).toBe('');
    const activation = card(s, [{ op: 'remember', name: '对手', value: { op: 'context', key: 'battleOpponent' } }]);
    expect(executeEffect(s, activation).state.memory['test-effect:u0'].对手).toBe('');
  });
  it('passes the source, recipient and card instance through the acquisition queue', () => {
    const s = game(2);
    const sent = s.players[0].hand[0];
    s.catalog.maps[s.mapId].scripts = [{
      event: 'onTake',
      body: [{ op: 'remember', name: '获得', value: { op: 'list', items: [
        { op: 'context', key: 'eventActor' }, { op: 'context', key: 'eventTarget' },
        { op: 'context', key: 'eventCard' }, { op: 'context', key: 'eventCardUid' },
        { op: 'context', key: 'eventMethod' },
      ] } }],
    }];
    const result = executeEffect(s, card(s, [{ op: 'transferCard', target: literal('u1'), card: literal(sent.uid) }])).state;
    expect(result.memory[`${s.mapId}:u1`].获得).toEqual(['u0', 'u1', sent.definitionId, sent.uid, 'transfer']);
  });
  it('captures damage results when the events occur, before any listener runs', () => {
    const s = game(2);
    s.players[1].hp = 5;
    s.catalog.maps[s.mapId].scripts = [{
      event: 'onDamage',
      body: [{ op: 'remember', name: '生命快照', value: {
        op: 'binary', operator: '+', left: { op: 'context', key: 'eventHp' }, right: { op: 'memory', name: '生命快照' },
      } }],
    }];
    const result = executeEffect(s, card(s, [
      { op: 'damage', target: literal('u1'), amount: literal(1) },
      { op: 'damage', target: literal('u1'), amount: literal(2) },
    ])).state;
    expect(result.memory[`${s.mapId}:u1`].生命快照).toBe(6);
  });
  it('runs the shared dice response for attack and defense with unmodified dice points', () => {
    let s = game(2);
    s.catalog.maps[s.mapId].scripts = [{
      event: 'onEffectRoll',
      body: [{ op: 'remember', name: '点数', value: { op: 'context', key: 'amount' } },
        { op: 'remember', name: '修正', value: { op: 'context', key: 'eventRollTotal' } }],
    }];
    s.pending = undefined;
    s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: true, strike: 0 };
    s.tasks = [{ type: 'attack' }];

    s = advance(s);
    expect(s.pending).toMatchObject({ kind: 'defense', actor: 'u1' });
    const attack = s.memory[`${s.mapId}:u0`].点数;
    expect(attack).toBeGreaterThanOrEqual(1);
    expect(attack).toBeLessThanOrEqual(6);
    expect(s.memory[`${s.mapId}:u0`].修正).toBe(s.battle!.attackRoll);

    s = choose(s, 'def');
    const defense = s.memory[`${s.mapId}:u1`].点数;
    expect(defense).toBeGreaterThanOrEqual(1);
    expect(defense).toBeLessThanOrEqual(6);
  });
  it('opens the battle card window to cards marked battleUsable without turning them into battle cards', () => {
    // 卡片属性「可以在战斗中使用」（battleUsable）只多开一个使用场合：非战斗卡能进战斗那张秘密选卡窗口，
    // 卡片类型一字未改——待机窗口照旧收它，战斗卡照旧进不了待机（判定在 shared/cardUseRules.ts）。
    let s = game(2);
    const marker: Statement[] = [{ op: 'remember', name: '打过', value: literal(1) }];
    s.catalog.cards['ready-boost'] = { ...s.catalog.cards['seed-pocket'], id: 'ready-boost', name: '战时可用的增益', cost: 1, battleUsable: true, scripts: [{ event: 'onPlay', body: marker }] };
    s.catalog.cards['plain-boost'] = { ...s.catalog.cards['seed-pocket'], id: 'plain-boost', name: '普通增益', cost: 1, scripts: [{ event: 'onPlay', body: marker }] };
    const u0 = s.players[0];
    u0.level = 5; u0.stars = 99; u0.cardsPlayed = 0;
    u0.hand = [
      { uid: 'k-battle', definitionId: 'seed-brave' },
      { uid: 'k-ready', definitionId: 'ready-boost' },
      { uid: 'k-plain', definitionId: 'plain-boost' },
    ];
    s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: false, strike: 0 };
    s.pending = undefined; s.tasks = [{ type: 'battleCard', player: 'u0' }];
    s = advance(s);
    expect(s.pending?.kind).toBe('battleCard');
    // 战斗卡照旧在、勾了那条的增益卡进来了、没勾的那张进不来。
    expect(s.pending!.options.map(option => option.value)).toEqual(['skip', 'k-battle', 'k-ready']);
    // 同一份手牌在待机窗口里：这张卡本来就能出，战斗卡仍然被挡在外面。
    delete s.battle;
    s.pending = undefined; s.tasks = [{ type: 'standby' }];
    s = advance(s);
    expect(s.pending?.kind).toBe('standby');
    expect(s.pending!.options.map(option => option.value)).toEqual(['move', 'k-ready', 'k-plain']);
    // 在战斗窗口里把这张增益卡当战斗卡打出去：扣星、离开手牌、进弃牌堆，效果照它自己那份结算。
    const stars = asNumber(u0.stars);
    s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: false, strike: 0 };
    s.pending = undefined;
    s.tasks = [{ type: 'battleCard', player: 'u0' }, { type: 'battleCard', player: 'u1' }, { type: 'revealCards' }, { type: 'attack' }];
    s = advance(s);
    expect(s.pending?.actor).toBe('u0');
    s = choose(s, 'k-ready');
    expect(s.pending?.actor).toBe('u1');
    s = choose(s, 'skip');
    expect(s.memory['ready-boost:u0'].打过).toBe(1);
    expect(s.players[0].hand.some(card => card.uid === 'k-ready')).toBe(false);
    expect(s.discard.some(card => card.uid === 'k-ready')).toBe(true);
    expect(asNumber(s.players[0].stars)).toBe(stars - 1);
    expect(s.players[0].hand.some(card => card.uid === 'k-plain'), '没勾那条的卡不该被顺手打出去').toBe(true);
  });
  it('keeps a battleUsable trap place under its owner when played from the battle card window', () => {
    // 口径（真人 2026-11-18 当面拍）：带这条属性的卡在战斗里仍按**自己类型**的落点结算——
    // 陷阱还是放在脚下那一格、不进弃牌堆，与「使用卡片」节点在战斗中出非战斗卡同一口径。
    let s = game(2);
    s.catalog.cards['ready-trap'] = { ...s.catalog.cards['seed-trip'], id: 'ready-trap', name: '战时陷阱', cost: 1, battleUsable: true };
    const u0 = s.players[0];
    u0.level = 5; u0.stars = 99;
    u0.hand = [{ uid: 'k-trap', definitionId: 'ready-trap' }];
    s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: false, strike: 0 };
    s.pending = undefined;
    s.tasks = [{ type: 'battleCard', player: 'u0' }, { type: 'battleCard', player: 'u1' }, { type: 'revealCards' }, { type: 'attack' }];
    s = advance(s);
    expect(s.pending?.options.map(option => option.value)).toEqual(['skip', 'k-trap']);
    s = choose(s, 'k-trap');
    s = choose(s, 'skip');
    const placed = s.traps.find(item => item.card.uid === 'k-trap');
    expect(placed?.panel).toBe(s.players[0].position);
    expect(placed?.owner).toBe('u0');
    expect(s.discard.some(card => card.uid === 'k-trap')).toBe(false);
    // 陷阱的效果等踩中时才结算，战斗窗口里打出这一张只是「放下一张陷阱」。
    expect(s.memory['ready-trap:u0']).toBeUndefined();
  });
  it('lets a player stop on a shared tile challenge each opponent there once (FB-118)', () => {
    // FB-118（真人 2026-11-28 04:05：「当移动至存在多个玩家的格子时，目前只能挑战其中一个玩家，应当可以对同格的每一个玩家都选择一次挑战」）。
    // 改前实测（取证 `.cache/fb118/repro.mjs`）：四位同人挤在一格，落地那一位第一轮确实被列出「继续移动／挑战 u1／u2／u3」，
    // 可一跟 u1 打完，队列里只剩停格效果与回合结束——同格那两位从头到尾没被再问过。
    let s = game(4);
    const tile = s.catalog.maps[s.mapId].panels.find(panel => panel.type === 'neutral')!.id;
    for (const p of s.players) { p.position = tile; p.hp = 999; }
    s.turn = 0; s.pending = undefined; s.tasks = [{ type: 'arriveAfterWarp' }];
    s = advance(s);
    const foes = ['u1', 'u2', 'u3'];
    for (const [index, target] of foes.entries()) {
      expect(s.pending?.kind, `与 ${foes.slice(0, index).join('、') || ' nobody'} 交手之后，该再问一次要不要挑战`).toBe('challenge');
      expect(s.pending?.actor, '每一轮都还是问落地那一位').toBe('u0');
      expect(s.pending?.options.map(option => option.value), `第 ${index + 1} 轮只该列出还没交手过的那几位（应剩 ${foes.slice(index).join('、')}）`)
        .toEqual(['pass', ...foes.slice(index)]);
      s = choose(s, target);
      expect(s.battle?.defender, `这一场该是与 ${target} 交手`).toBe(target);
      s = fightToFinish(s);
      expect(s.battle, `与 ${target} 那场该收场了`).toBeFalsy();
    }
    expect(s.pending?.kind, '三位都挑战过就不该再问第四次').not.toBe('challenge');
  });
  it('ends a battle before the card pick when a battle-start effect already downs one side (FB-119)', () => {
    // FB-119（真人 2026-11-28 04:06：「当战斗在使用卡片前（例如说，战斗开始时的效果）就有一方倒下时，战斗应该在使用卡片前结束。现在存活的一方还能使用卡片」）。
    // 改前实测（取证 `.cache/fb119/repro.mjs`）：开场那条监听把 u1 打倒之后，`battleCard` 只判「选卡这一方自己是否倒地」，
    // 于是活着的 u0 照样被弹出秘密选卡窗口，还能扣星打一张打给一个已经倒地的人。
    let s = game(2);
    s.catalog.characters['seed-reaper'] = {
      ...s.catalog.characters['seed-wanderer'], id: 'seed-reaper', name: '开场处刑',
      // 「战斗开始时」这条监听里，对手读的是 `eventTarget`（用错字段会被引擎当场禁用整张脚本）。
      scripts: [{ event: 'beforeBattle', body: [{ op: 'damage', target: { op: 'context', key: 'eventTarget' }, amount: literal(999) } as Statement] }],
    };
    s.players[0].characterId = 'seed-reaper';
    s.players[0].hp = 999; s.players[1].hp = 999;
    const starsBefore = asNumber(s.players[0].stars), foeStarsBefore = asNumber(s.players[1].stars);
    s.battle = { attacker: 'u0', defender: 'u1', choices: {}, revealed: false, strike: 0 };
    s.pending = undefined;
    s.tasks = [{ type: 'hook', hook: 'beforeBattle', player: 'u0', target: 'u1' }, { type: 'battleCard', player: 'u0' }, { type: 'battleCard', player: 'u1' }, { type: 'revealCards' }, { type: 'attack' }];
    s = advance(s);
    expect(s.players[1].ko, '战斗开始时的效果该先把 u1 打倒').toBe(true);
    expect(s.battle, '一方在选卡之前就倒了，战斗应当场结束').toBeFalsy();
    expect(s.pending?.kind, '活着那一方不该再被问要不要用卡片').not.toBe('battleCard');
    expect(s.events.some(event => event.text.includes('战斗结束')), '要有那条战斗结束的收尾').toBe(true);
    // 这一倒地是「战斗开始时的效果」造成的，不是战斗击杀：星星与胜利数都不转移（RULES.md 原有口径，别被这条改动带偏）。
    // 开局本来就发一颗星（上面 `game()` 建的局），所以这里比的是「与开场那一刻一样」，不是零。
    expect(s.players[0].wins, '效果导致的倒地不算战斗胜利').toBe(0);
    expect(asNumber(s.players[0].stars), '效果导致的倒地不抢星').toBe(starsBefore);
    expect(asNumber(s.players[1].stars), '被打倒那一方的星星也没被抢走').toBe(foeStarsBefore);
  });
  it('limits healing but preserves extra HP from direct increases', () => {
    let s = game();
    const heal: Statement = { op: 'heal', target: self, amount: literal(4) };
    s.players[0].hp = 4;
    s = executeEffect(s, card(s, [heal])).state;
    expect(s.players[0].hp).toBe(5);

    s = executeEffect(s, card(s, [{ op: 'change', stat: 'hp', target: self, amount: literal(3) }, heal])).state;
    expire(s, 'chapter');
    expect(s.players[0].hp).toBe(8);
    expect(stat(s, 'u0', 'maxHp')).toBe(5);
  });

  it('discards down to the character hand limit and lets cards change it', () => {
    const finish = (state: GameState) => { state.pending = undefined; state.tasks = [{ type: 'endTurn' }]; return advance(state); };
    const s = game();
    s.catalog.characters['seed-wanderer'].handKeep = 1;
    expect(stat(s, 'u0', 'handKeep')).toBe(1);
    let after = finish(s);
    expect(after.pending?.kind).toBe('discard');
    expect(after.pending?.label).toBe('手牌 3/1，选择一张丢弃');
    // 每回合只弃一张，直到手牌数降回上限。
    for (let discarded = 1; discarded < 3; discarded++) {
      expect(after.pending?.kind).toBe('discard');
      expect(after.pending?.label).toBe(`手牌 ${4 - discarded}/1，选择一张丢弃`);
      after = choose(after, after.players[0].hand[0].uid);
    }
    expect(after.players[0].hand).toHaveLength(1);
    expect(after.pending?.kind).not.toBe('discard');

    // DEV-287：手牌上限本身写成 0——回合结束逐张弃到空手为止，之后照常走回合结束结算。
    const zero = game();
    zero.catalog.characters['seed-wanderer'].handKeep = 0;
    expect(stat(zero, 'u0', 'handKeep')).toBe(0);
    let z = finish(zero);
    expect(z.pending?.kind).toBe('discard');
    expect(z.pending?.label).toBe('手牌 3/0，选择一张丢弃');
    for (let discarded = 0; discarded < 3; discarded++) {
      expect(z.pending?.kind).toBe('discard');
      z = choose(z, z.players[0].hand[0].uid);
    }
    expect(z.players[0].hand).toHaveLength(0);
    expect(z.pending?.kind).not.toBe('discard');

    // FB-061（真人 11-12 22:49）：手牌上限不再归「调整属性」管。旧作品或旧存档里真读到这一项，
    // 执行时按错误报出来（内容与编译期校验本来就拦这一项），不会悄悄落到胜利数上。
    const legacy = game();
    const wrong = executeEffect(legacy, card(legacy, [{ op: 'change', stat: 'handKeep' as never, target: self, amount: literal(2) }]));
    expect(wrong.trace.error).toContain('此属性不能直接调整');
    expect(wrong.state.players[0].wins).toBe(0);

    // 常驻修正同样可以改手牌上限，视图中给出结算后的上限。
    const gifted = game();
    gifted.catalog.characters['seed-wanderer'].handKeep = 2;
    gifted.catalog.cards['test-gift'] = { ...gifted.catalog.cards['seed-pocket'], id: 'test-gift', name: '测试礼物', cardType: 'gift', passive: { handKeep: 1 }, scripts: [] };
    gifted.players[0].hand.push({ uid: 'gift-1', definitionId: 'test-gift' });
    expect(stat(gifted, 'u0', 'handKeep')).toBe(3);
    expect(getPlayerView(gifted, 'u0').players.find(p => p.id === 'u0')?.handKeep).toBe(3);
  });

  it('responds to actual damage but not direct HP loss, and both can cause KO', () => {
    const s = game();
    s.players[0].hp = 8;
    s.catalog.maps[s.mapId].scripts = [{ event: 'onDamage', body: [
      { op: 'change', stat: 'stars', target: self, amount: { op: 'context', key: 'amount' } },
    ] }];
    const direct = (value: number): Statement => ({ op: 'change', stat: 'hp', target: self, amount: literal(-value) });
    const damage = (value: number): Statement => ({ op: 'damage', target: self, amount: literal(value) });
    const initialStars = asNumber(s.players[0].stars);
    const afterDamage = executeEffect(s, card(s, [damage(2)])).state;
    const afterDirect = executeEffect(s, card(s, [direct(2)])).state;
    expect(afterDamage.players[0]).toMatchObject({ hp: 6, stars: initialStars + 2 });
    expect(afterDirect.players[0]).toMatchObject({ hp: 6, stars: initialStars });
    expect(executeEffect(s, card(s, [damage(99)])).state.players[0]).toMatchObject({ hp: 0, ko: true, stars: initialStars + 8 });
    expect(executeEffect(s, card(s, [direct(99)])).state.players[0]).toMatchObject({ hp: 0, ko: true, stars: initialStars });
  });
  it.each([1,2,3,4,5,6,7,8])('%i humans have the correct seat and deck counts', count => {
    const s = game(count); const seats = Math.max(4,count);
    expect(s.players).toHaveLength(seats); expect(s.players.filter(p => p.cpu)).toHaveLength(seats-count);
    expect(s.players.flatMap(p => p.hand).length + s.deck.length + s.discard.length).toBe(12*seats);
    expect(s.players.every(p => p.hand.length === 3)).toBe(true);
  });
  // DEV-205（真人 2026-12-15）：起步卡槽——独立于卡组的单独位置（每副只能投 1 张），
  // 开局必进对应玩家的起手手牌（占 1 个起始手卡位），进入弃牌堆时从游戏中移除。
  it('deals the starter card into the opening hand and removes it from the game when discarded (DEV-205)', () => {
    const catalog = toCatalog(samplePack());
    const seats: PlayerSetup[] = [
      { id: 'u0', name: '玩家0', characterId: 'seed-wanderer', deck: defaultDeck(catalog), starter: 'seed-starter' },
      { id: 'u1', name: '玩家1', characterId: 'seed-wanderer', deck: defaultDeck(catalog) },
    ];
    const s = createGame(catalog, 'seed-orbit', seats, 42);
    // ① 起手手牌里有它、占 1 个起始手卡位（起手张数照旧 3）；公共牌堆里没有它；日志里看得见。
    expect(s.players[0].hand.some(card => card.definitionId === 'seed-starter')).toBe(true);
    expect(s.players[0].hand).toHaveLength(3);
    expect(s.players[1].hand).toHaveLength(3);
    expect(s.deck.some(card => card.definitionId === 'seed-starter')).toBe(false);
    expect(s.events.some(event => event.text.includes('起步卡'))).toBe(true);
    // ② 弃牌即移除：discardCard 之后不进弃牌堆（张数不变、查不到、也不会随 refreshDeck 洗回）。
    const starterCard = s.players[0].hand.find(card => card.definitionId === 'seed-starter')!;
    s.players[0].hand = s.players[0].hand.filter(card => card.uid !== starterCard.uid);
    const discardBefore = s.discard.length;
    discardCard(s, starterCard);
    expect(s.discard).toHaveLength(discardBefore);
    expect(s.discard.some(card => card.uid === starterCard.uid)).toBe(false);
    // ③ 校验：不是起步卡、本局不允许（关设置 / 手卡 0 张）都当场拒。
    expect(() => validateStarter(catalog, 'seed-hyper', [], true)).toThrow(/不是起步卡/);
    expect(() => validateStarter(catalog, 'seed-starter', [], false)).toThrow(/不能投入起步卡/);
    expect(() => createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家0', characterId: 'seed-wanderer', deck: defaultDeck(catalog), starter: 'seed-hyper' }], 42)).toThrow(/不是起步卡/);
    expect(() => createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家0', characterId: 'seed-wanderer', deck: defaultDeck(catalog), starter: 'seed-starter' }], 42, 'local', false, { ...DEFAULT_MATCH_SETTINGS, startHand: 0 })).toThrow(/不能投入起步卡/);
    // ④ 普通卡组里也塞不进起步卡（validateDeck 与 Hyper 卡同一条拒法）。
    expect(() => validateDeck(catalog, [...defaultDeck(catalog).slice(0, 9), 'seed-starter'], true, [], 10)).toThrow(/无效卡片/);
  });
  it('replays identical commands with identical random outcomes', () => {
    const a = game(4,true,2026); const b = game(4,true,2026); let left = a; let right = b;
    // FB-070 之后 CPU 的「打谁 / 往哪走」也走引擎的种子随机流，这份消耗必须在两边对称发生：
    // 同一局面各自问一次策略、两边给出的命令逐字相同，才真叫「同一串命令重放出同一局」。
    for (let i=0;i<250 && !left.ended;i++) { const cmd = cpuCommand(left)!; expect(cpuCommand(right)).toEqual(cmd); left = applyCommand(left,left.pending!.actor,cmd); right = applyCommand(right,right.pending!.actor,cmd); }
    expect(left).toEqual(right);
  });
  it.each([4,8])('%i CPU players can complete a whole match', count => {
    let s = game(count,true,1234);
    for(let i=0;i<10000 && !s.ended;i++) {
      const cmd = cpuCommand(s); expect(cmd, `chapter ${s.chapter}, ${s.pending?.kind}`).toBeDefined();
      s = applyCommand(s,s.pending!.actor,cmd!);
    }
    expect(s.ended).toBe(true); expect(s.winner).toBeTruthy();
  });
  it('rejects out-of-turn, invalid and stale decisions without mutating state', () => {
    const s = game(); const before = JSON.stringify(s);
    expect(() => applyCommand(s,'other',{id:'x',choiceId:s.pending!.id,value:'move'})).toThrow();
    expect(() => applyCommand(s,s.pending!.actor,{id:'x',choiceId:'stale',value:'move'})).toThrow();
    expect(() => choose(s,'invalid')).toThrow(); expect(JSON.stringify(s)).toBe(before);
  });
  it('heals and checks Norma at any home, without consuming stars', () => {
    let s = game(); const p = s.players[0]; p.position = s.players[1].home; p.hp=2; p.stars=30;
    s.pending=undefined; s.tasks=[{type:'panel'}]; s=advance(s);
    expect(s.players[0].level).toBe(2); expect(s.players[0].hp).toBe(3); expect(s.players[0].stars).toBe(30);
    expect(s.pending?.kind).toBe('norma'); s=choose(s,'wins'); expect(s.players[0].norma).toBe('wins');
  });
  it('finishes at the final Norma and schedules Boss at level 4', () => {
    let s=game(); s.players[0].level=3; s.players[0].stars=70; s.players[0].position=s.players[0].home; s.pending=undefined; s.tasks=[{type:'panel'}]; s=advance(s);
    expect(s.bossScheduled).toBe(true);
    s.players[0].level=5;s.players[0].stars=200;s.pending=undefined;s.tasks=[{type:'panel'}];s=advance(s);
    expect(s.winner).toBe('u0');expect(s.ended).toBe(true);expect(STAR_GOALS).toEqual([10,30,70,120,200]);expect(WIN_GOALS).toEqual([0,2,5,9,14]);
  });
  it('transfers half stars and awards two wins for a battle KO', () => {
    const s=game(4);s.players[1].stars=11;
    damageHp(s,'u1',20,'u0',[],true);
    expect(s.players[1].ko).toBe(true);expect(s.players[1].stars).toBe(6);expect(s.players[0].wins).toBe(2);expect(s.players[0].stars).toBe(6);
  });
  it('out-of-battle damage does not transfer stars or grant wins', () => { const s=game(4);s.players[1].stars=11;damageHp(s,'u1',20,'u0',[]);expect(s.players[1].stars).toBe(11);expect(s.players[0].wins).toBe(0); });
  it('recovery succeeds at target one and skips movement', () => {
    // FB-095 之后先手是抽的，这条测的是复活那一手（下一手该轮到 2 号位），所以把出手次序钉回席位顺序。
    let s=game();s.turnOrder=s.players.map(p=>p.id);s.players[0].ko=true;s.players[0].hp=0;s.players[0].recovery=1;s.pending=undefined;s.tasks=[{type:'recover'}];s=advance(s);s=choose(s,'roll');
    expect(s.players[0].ko).toBe(false);expect(s.players[0].hp).toBe(5);expect(s.turn).toBe(1);
  });
  it('hides deck order, seed, opponent hands, battle choices and private options', () => {
    const s=game(4);s.battle={attacker:'u0',defender:'u1',choices:{u0:s.players[0].hand[0].uid,u1:s.players[1].hand[0].uid},revealed:false,strike:0};
    s.pending={id:'q',actor:'u1',kind:'battleCard',label:'秘密选择',options:[{value:s.players[1].hand[0].uid,label:'秘密卡'}]};
    const view=getPlayerView(s,'u0');expect(view.players[1].hand).toEqual([]);expect(view.players[0].hand).toHaveLength(3);expect(view).not.toHaveProperty('rng');expect(view).not.toHaveProperty('deck');expect(view).not.toHaveProperty('effect');expect(view.pending?.options).toEqual([]);expect(view.battle?.choices).not.toHaveProperty('u1');
  });
  it('CPU takes over a disconnected human and yields on reconnect', () => { const s=game();expect(cpuCommand(s)).toBeUndefined();s.players[0].disconnected=true;expect(cpuCommand(s)).toBeDefined();s.players[0].disconnected=false;expect(cpuCommand(s)).toBeUndefined(); });
  it('restores serializable pending effects across a save/reload', () => {
    const s=game();const act=card(s,[{op:'choose',options:{op:'context',key:'players'},name:'x',label:'选一个'},{op:'change',target:{op:'variable',name:'x'},stat:'stars',amount:literal(9)}]);
    const waiting=executeEffect(s,act).state;const restored=JSON.parse(JSON.stringify(waiting)) as GameState;
    const next=choose(restored,'u0');expect(next.players[0].stars).toBe(10);expect(next.effect).toBeUndefined();
  });
  it('marks homogeneous board choices and preserves typed answers (FB-136)', () => {
    const s = game(2);
    const panels = s.catalog.maps[s.mapId].panels.slice(0, 2);
    for (const values of [s.players.map(p => ref('player', p.id)), s.players.map(p => ref('unit', p.id)),
      s.players.map(p => p.id), panels.map(p => ref('panel', p.id)), panels.map(p => p.id)]) {
      const activation = card(s, [{ op: 'choose', options: { op: 'literal', value: values }, name: 'picked', label: '选择目标' },
        { op: 'remember', name: 'picked', value: { op: 'variable', name: 'picked' } }]);
      const waiting = executeEffect(s, activation).state;
      const options = waiting.pending!.options;
      const kind = typeof values[0] === 'string' ? (s.players.some(p => p.id === values[0]) ? 'player' : 'panel')
        : values[0].$ref === 'panel' ? 'panel' : 'player';
      expect(options.map(option => option.boardTarget)).toEqual(values.map(value => ({ kind, id: typeof value === 'string' ? value : value.id })));
      expect(executeEffect(s, activation, [options[1].value]).state.memory['test-effect:u0'].picked).toEqual(values[1]);
    }
    for (const values of [[ref('player', s.players[0].id), ref('panel', panels[0].id)],
      [ref('player', s.players[0].id), '普通文本'], [ref('panel', 'missing')],
      [ref('player', s.players[0].id), ref('unit', s.players[0].id)]]) {
      const activation = card(s, [{ op: 'choose', options: { op: 'literal', value: values }, name: 'x', label: '混合选项' }]);
      expect(executeEffect(s, activation).state.pending!.options.every(option => !option.boardTarget)).toBe(true);
    }
  });

  it('marks choose options that resolve to cards as card picks (FB-025)', () => {
    const s = game(1);
    const uids = s.players[0].hand.map(c => c.uid);
    const names = s.players[0].hand.map(c => s.catalog.cards[c.definitionId]?.name);
    expect(uids.length).toBeGreaterThan(1);
    const act = card(s, [{ op: 'choose', options: { op: 'literal', value: uids }, name: '卡', label: '挑一张牌' }]);
    const waiting = executeEffect(s, act).state;
    expect(waiting.pending?.kind).toBe('effect');
    const options = waiting.pending!.options;
    expect(options.every(option => option.card === true)).toBe(true);
    // 标签换成卡片名而不是实例 ID，并带上卡片定义 ID 供弹窗渲染卡面。
    expect(options.map(option => option.label)).toEqual(names);
    expect(options.map(option => option.cardId)).toEqual(s.players[0].hand.map(c => c.definitionId));
    // FB-027：弹窗里还要显示来源——自己的手牌标 ownHand。
    expect(options.map(option => option.cardZone)).toEqual(s.players[0].hand.map(() => 'ownHand'));
    // 真人追加（不入库）：弹窗的说明文字用触发这次选择的作品描述，不再放通用操作说明。
    expect(waiting.pending?.description).toBe(s.catalog.cards['test-effect'].description);
    const s0 = game(1);
    const bare = card(s0, [{ op: 'choose', options: { op: 'literal', value: s0.players[0].hand.map(c => c.uid) }, name: '卡', label: '挑一张牌' }]);
    s0.catalog.cards['test-effect'].description = '';
    expect(executeEffect(s0, bare).state.pending?.description).toBeUndefined();
    // 选项不是卡片（玩家 ID）时整组不标注，仍走通用按钮。
    const s2 = game(1);
    const act2 = card(s2, [{ op: 'choose', options: { op: 'context', key: 'players' }, name: 'x', label: '选一个' }]);
    expect(executeEffect(s2, act2).state.pending!.options.every(option => option.card === undefined)).toBe(true);
    // 复验返工：选项是「卡片」对象引用（来自「获取属性 → 手牌」这类列表）时同样要标注，
    // 选项值回落成实例 ID 文本，界面才会改走卡片专用弹窗，而不是只显示一串实例 ID 的通用按钮。
    const s3 = game(1);
    const refs = s3.players[0].hand.map(c => ref('card', c.uid));
    const act3 = card(s3, [{ op: 'choose', options: { op: 'literal', value: refs }, name: '卡', label: '挑一张牌' }]);
    const waiting3 = executeEffect(s3, act3).state;
    expect(waiting3.pending!.options.every(option => option.card === true)).toBe(true);
    expect(waiting3.pending!.options.map(option => option.label)).toEqual(names);
    expect(waiting3.pending!.options.map(option => option.value)).toEqual(uids);
    // FB-027：卡片对象引用的列表同样带来源区域，弹窗才写得出一张卡是从哪来的。
    expect(waiting3.pending!.options.map(option => option.cardZone)).toEqual(uids.map(() => 'ownHand'));
    // 真人复验第三轮：待选卡片不在手牌里（例如「获取卡组顶」取到的牌堆顶实例）也要走卡片弹窗，
    // 弹窗按 cardId 渲染卡面，不再要求从手牌栏挑。
    const s4 = game(1);
    const top = s4.deck.slice(0, 2);
    const act4 = card(s4, [{ op: 'choose', options: { op: 'literal', value: top.map(c => ref('card', c.uid)) }, name: '卡', label: '挑一张牌堆顶的牌' }]);
    const waiting4 = executeEffect(s4, act4).state;
    expect(waiting4.pending!.options.every(option => option.card === true)).toBe(true);
    expect(waiting4.pending!.options.map(option => option.cardId)).toEqual(top.map(c => c.definitionId));
    expect(waiting4.pending!.options.map(option => option.label)).toEqual(top.map(c => s4.catalog.cards[c.definitionId]?.name));
    // FB-027：牌堆顶的卡片来源写 `deck`（真人要求弹窗显示「卡组」这类信息）。
    expect(waiting4.pending!.options.map(option => option.cardZone)).toEqual(top.map(() => 'deck'));
    // 「寻找特定卡片」这类流程给出的是卡片定义引用，同样按卡片弹窗展示，来源写 `definition`。
    const s5 = game(1);
    const act5 = card(s5, [{ op: 'choose', options: { op: 'literal', value: [ref('cardDefinition', 'seed-rest'), ref('cardDefinition', 'seed-pocket')] }, name: '卡', label: '挑一种卡' }]);
    const waiting5 = executeEffect(s5, act5).state;
    expect(waiting5.pending!.options.every(option => option.card === true)).toBe(true);
    expect(waiting5.pending!.options.map(option => option.cardId)).toEqual(['seed-rest', 'seed-pocket']);
    expect(waiting5.pending!.options.map(option => option.cardZone)).toEqual(['definition', 'definition']);
    // FB-027：别人手里的卡片区分开来源，免得玩家以为是自己手牌里的卡。
    const s7 = game(2);
    const others = s7.players[1].hand.slice(0, 2).map(c => ref('card', c.uid));
    expect(others.length).toBeGreaterThan(0);
    const act7 = card(s7, [{ op: 'choose', options: { op: 'literal', value: others }, name: '卡', label: '挑一张他的牌' }]);
    expect(executeEffect(s7, act7).state.pending!.options.map(option => option.cardZone)).toEqual(others.map(() => 'otherHand'));
    // 弃牌堆里的卡片来源写 `discard`。
    const s8 = game(1);
    const graveyard = s8.discard.slice(0, 1).map(c => ref('card', c.uid));
    if (graveyard.length) {
      const act8 = card(s8, [{ op: 'choose', options: { op: 'literal', value: graveyard }, name: '卡', label: '挑一张丢弃的牌' }]);
      expect(executeEffect(s8, act8).state.pending!.options.map(option => option.cardZone)).toEqual(['discard']);
    }
    // 卡片与非卡片混在一起时整组不标注（弹窗放不下玩家项）。
    const s6 = game(1);
    const mixed = [ref('card', s6.players[0].hand[0].uid), ...s6.players.map(p => p.id)];
    const act6 = card(s6, [{ op: 'choose', options: { op: 'literal', value: mixed }, name: 'x', label: '选一个' }]);
    expect(executeEffect(s6, act6).state.pending!.options.every(option => option.card === undefined)).toBe(true);
  });
  it('lets an optional 玩家选择 complete without picking anything (可选)', () => {
    // 「可选」的玩家选择：pending 带 optional（界面据此给出「不选择」按钮），提交的是跳过哨兵。
    // 跳过后不报错、日志留一条「没有选择任何选项」；照旧选一项也走得通。
    const s = game(1);
    const act = card(s, [{ op: 'choose', options: { op: 'literal', value: ['甲', '乙'] }, name: 'x', label: '选一个', optional: true }]);
    const waiting = executeEffect(s, act).state;
    expect(waiting.pending?.kind).toBe('effect');
    expect(waiting.pending?.optional).toBe(true);
    const skipped = choose(waiting, CHOICE_SKIP_VALUE);
    expect(skipped.pending).toBeUndefined();
    expect(skipped.events.some(event => event.text.includes('没有选择任何选项'))).toBe(true);
    // 选了真实选项：照旧完成，且不会多出那条跳过日志。
    const s2 = game(1);
    const act2 = card(s2, [{ op: 'choose', options: { op: 'literal', value: ['甲', '乙'] }, name: 'x', label: '选一个', optional: true }]);
    const waiting2 = executeEffect(s2, act2).state;
    const answered = choose(waiting2, waiting2.pending!.options[0].value);
    expect(answered.pending).toBeUndefined();
    expect(answered.events.some(event => event.text.includes('没有选择任何选项'))).toBe(false);
    // 非「可选」的选择照旧必须选一项：跳过哨兵不是一个合法选项。
    const s3 = game(1);
    const act3 = card(s3, [{ op: 'choose', options: { op: 'literal', value: ['甲', '乙'] }, name: 'x', label: '选一个' }]);
    const waiting3 = executeEffect(s3, act3).state;
    expect(waiting3.pending?.optional).toBeUndefined();
    expect(() => choose(waiting3, CHOICE_SKIP_VALUE)).toThrow('不是一个合法选项');
    // 选项的 id 由显示文本派生：就算有人把选项写成哨兵那个样子，也不会和「不选择」相撞。
    const s4 = game(1);
    const act4 = card(s4, [{ op: 'choose', options: { op: 'literal', value: [CHOICE_SKIP_VALUE, '乙'] }, name: 'x', label: '选一个', optional: true }]);
    const waiting4 = executeEffect(s4, act4).state;
    expect(waiting4.pending!.options.map(option => option.value)).not.toContain(CHOICE_SKIP_VALUE);
    // CPU 不主动跳过：即使这次选择标了 optional，也照旧在真实选项里挑一项。
    const s5 = game(2, true, 42);
    s5.pending = { id: 'q-opt', actor: 'u0', kind: 'effect', label: '选一个', optional: true, options: [{ value: '甲', label: '甲' }, { value: '乙', label: '乙' }] };
    const cpuChoice = cpuCommand(s5);
    expect(['甲', '乙']).toContain(cpuChoice?.value);
  });
  it('hands a 玩家选择 to the operator player instead of the effect holder (操作者)', () => {
    // 真人 2026-12-15：「操作者」输入——由这位玩家来选择：pending 挂在他身上、选项只下发给他
    // （效果拥有者的视图里选项是空的，只看到「某人正在选择」）；他提交得动，效果拥有者提交被拦。
    // 注意 game(2) 会补足到四席（另两席是 CPU），所以「全部玩家」那份选项是 4 项。
    const s = game(2);
    const act = card(s, [{ op: 'choose', options: { op: 'context', key: 'players' }, name: 'x', label: '选一个', operator: literal('u1') }]);
    const waiting = executeEffect(s, act).state;
    expect(waiting.pending?.actor).toBe('u1');
    expect(getPlayerView(waiting, 'u1').pending!.options).toHaveLength(4);
    expect(getPlayerView(waiting, 'u0').pending!.options).toHaveLength(0);
    expect(() => applyCommand(waiting, 'u0', { id: 'op-u0', choiceId: waiting.pending!.id, value: waiting.pending!.options[0].value })).toThrow('还没有轮到你');
    const done = applyCommand(waiting, 'u1', { id: 'op-u1', choiceId: waiting.pending!.id, value: waiting.pending!.options[0].value });
    expect(done.pending).toBeUndefined();
    // 「可选」＋操作者：跳过日志写的是操作者，不是效果拥有者。
    const s2 = game(2);
    const waiting2 = executeEffect(s2, card(s2, [{ op: 'choose', options: { op: 'literal', value: ['甲', '乙'] }, name: 'x', label: '选一个', optional: true, operator: literal('u1') }])).state;
    const skipped = applyCommand(waiting2, 'u1', { id: 'op-skip', choiceId: waiting2.pending!.id, value: CHOICE_SKIP_VALUE });
    expect(skipped.pending).toBeUndefined();
    expect(skipped.events.some(event => event.text.includes('没有选择任何选项') && event.player === 'u1')).toBe(true);
    // 没接操作者＝效果拥有者（旧口径）；接出来是空值也回落效果拥有者。
    const s3 = game(2);
    expect(executeEffect(s3, card(s3, [{ op: 'choose', options: { op: 'context', key: 'players' }, name: 'x', label: '选一个' }])).state.pending?.actor).toBe('u0');
    expect(executeEffect(s3, card(s3, [{ op: 'choose', options: { op: 'context', key: 'players' }, name: 'x', label: '选一个', operator: { op: 'literal', value: null } }])).state.pending?.actor).toBe('u0');
    // 选项视角按操作者算：u0 手牌里的卡片在 u1 那份选项里标「其它玩家手牌」，不再标「手牌」。
    const s4 = game(2);
    const uids = s4.players[0].hand.map(c => c.uid);
    const waiting4 = executeEffect(s4, card(s4, [{ op: 'choose', options: { op: 'literal', value: uids }, name: '卡', label: '挑一张', operator: literal('u1') }])).state;
    expect(waiting4.pending!.options.every(option => option.cardZone === 'otherHand')).toBe(true);
  });
  it('lets a 展示列表 wait for the designated player and finish on 确认, defaulting to the effect holder (展示列表)', () => {
    // 「展示列表」（真人 2026-12-12）：只有 target 指定的那一个人看得见这份列表，而且只展示不挑选——
    // 对方提交的是跳过哨兵（界面那枚「确认」），日志留一条「确认了展示列表」；别的席位看到的选项是空的。
    // DEV-212（真人 2026-12-16）：target 可选——没接（或接出来是空值）默认效果拥有者来看。
    const s = game(2);
    const act = card(s, [{ op: 'displayList', options: { op: 'literal', value: ['甲', '乙'] }, target: literal('u1'), label: '看看' }]);
    const waiting = executeEffect(s, act).state;
    expect(waiting.pending?.kind).toBe('effect');
    expect(waiting.pending?.displayOnly).toBe(true);
    expect(waiting.pending?.actor).toBe('u1');
    // 只有指定的那个人看得见列表；其它席位（含观战）那份视图里选项被清空。
    expect(getPlayerView(waiting, 'u1').pending!.options.map(option => option.label)).toEqual(['甲', '乙']);
    expect(getPlayerView(waiting, 'u0').pending!.options).toHaveLength(0);
    // 按「确认」（跳过哨兵）完成：不报错、日志留一条；真实选项反而不是合法答案（没有东西可挑）。
    const confirmed = choose(waiting, CHOICE_SKIP_VALUE);
    expect(confirmed.pending).toBeUndefined();
    expect(confirmed.events.some(event => event.text.includes('确认了展示列表'))).toBe(true);
    const s2 = game(2);
    const waiting2 = executeEffect(s2, card(s2, [{ op: 'displayList', options: { op: 'literal', value: ['甲', '乙'] }, target: literal('u1'), label: '看看' }])).state;
    expect(() => applyCommand(waiting2, 'u1', { id: 'dl-real', choiceId: waiting2.pending!.id, value: '甲' })).toThrow('不是一个合法选项');
    // CPU（与超时接管同一条）没有东西可挑：直接按「确认」。
    const s3 = game(2, true, 42);
    s3.pending = { id: 'q-dl', actor: 'u1', kind: 'effect', label: '看看', displayOnly: true, options: [{ value: '甲', label: '甲' }] };
    expect(cpuCommand(s3)?.value).toBe(CHOICE_SKIP_VALUE);
    // DEV-212：没接 target（或接出空值）＝效果拥有者（ctx.self）来看并按「确认」。
    const s4 = game(2);
    const waiting4 = executeEffect(s4, card(s4, [{ op: 'displayList', options: { op: 'literal', value: ['甲', '乙'] }, label: '看看' }])).state;
    expect(waiting4.pending?.actor).toBe('u0');
    expect(waiting4.pending?.displayOnly).toBe(true);
    expect(choose(waiting4, CHOICE_SKIP_VALUE).events.some(event => event.text.includes('确认了展示列表'))).toBe(true);
    const waiting5 = executeEffect(s4, card(s4, [{ op: 'displayList', options: { op: 'literal', value: ['甲', '乙'] }, target: { op: 'literal', value: null }, label: '看看' }])).state;
    expect(waiting5.pending?.actor).toBe('u0');
  });
  // FB-149：「玩家选择（多选）」——返回值是列表，下限 / 上限决定挑几项；下限 0 时空选（「不选择」）合法。
  it('lets a 玩家选择（多选）pick a list and honours the bounds (FB-149)', () => {
    const s = game(1);
    const act = card(s, [
      { op: 'chooseMany', options: { op: 'literal', value: ['甲', '乙', '丙'] }, min: literal(1), max: literal(2), name: 'x', label: '挑几个' },
      { op: 'remember', name: 'picked', value: { op: 'variable', name: 'x' } },
    ]);
    const waiting = executeEffect(s, act).state;
    expect(waiting.pending?.kind).toBe('effect');
    expect(waiting.pending?.multi).toEqual({ min: 1, max: 2 });
    // 选两项：合法；变量拿到按清单顺序排的列表（不按提交顺序）。
    const done = applyCommand(waiting, 'u0', { id: 'cm-1', choiceId: waiting.pending!.id, value: CHOICE_SKIP_VALUE, values: ['丙', '甲'] });
    expect(done.pending).toBeUndefined();
    expect(done.memory['test-effect:u0'].picked).toEqual(['甲', '丙']);
    // 三项超上限、空选低于下限——都拒。
    expect(() => applyCommand(waiting, 'u0', { id: 'cm-2', choiceId: waiting.pending!.id, value: CHOICE_SKIP_VALUE, values: ['甲', '乙', '丙'] })).toThrow('不是一个合法选项');
    expect(() => applyCommand(waiting, 'u0', { id: 'cm-3', choiceId: waiting.pending!.id, value: CHOICE_SKIP_VALUE, values: [] })).toThrow('不是一个合法选项');
    // 下限 0：空选（「不选择」）合法。
    const s2 = game(1);
    const act2 = card(s2, [
      { op: 'chooseMany', options: { op: 'literal', value: ['甲', '乙'] }, min: literal(0), max: literal(2), name: 'x', label: '挑几个' },
      { op: 'remember', name: 'picked', value: { op: 'variable', name: 'x' } },
    ]);
    const waiting2 = executeEffect(s2, act2).state;
    expect(waiting2.pending?.multi).toEqual({ min: 0, max: 2 });
    expect(() => applyCommand(waiting2, 'u0', { id: 'cm-4', choiceId: waiting2.pending!.id, value: CHOICE_SKIP_VALUE, values: [] })).not.toThrow();
    // CPU：在 [下限, 上限] 里随机取个数、再随机取那几项（不重复、都在清单里）。
    const s3 = game(2, true, 42);
    s3.pending = { id: 'q-cm', actor: 'u0', kind: 'effect', label: '挑几个', multi: { min: 1, max: 2 }, options: [{ value: '甲', label: '甲' }, { value: '乙', label: '乙' }, { value: '丙', label: '丙' }] };
    const cpu = cpuCommand(s3);
    expect(cpu?.values?.length).toBeGreaterThanOrEqual(1);
    expect(cpu?.values?.length).toBeLessThanOrEqual(2);
    expect(cpu?.values?.length).toBe(new Set(cpu?.values).size);
    expect(cpu?.values?.every(value => ['甲', '乙', '丙'].includes(value))).toBe(true);
  });
  // FB-149：「公开列表（多选）」——接了选择者由那位玩家挑多项；不接＝纯展示（空列表、不挂起）。
  it('lets a 公开列表（多选）wait for the chooser and write an empty list without one (FB-149)', () => {
    const s = game(2);
    const act = card(s, [{ op: 'choosePublicMany', options: { op: 'literal', value: ['甲', '乙'] }, target: literal('u1'), min: literal(1), max: literal(2), name: 'x', label: '挑几个' }]);
    const waiting = executeEffect(s, act).state;
    expect(waiting.pending?.actor).toBe('u1');
    expect(waiting.pending?.publicView).toBe(true);
    expect(waiting.pending?.multi).toEqual({ min: 1, max: 2 });
    const done = applyCommand(waiting, 'u1', { id: 'cpm-1', choiceId: waiting.pending!.id, value: CHOICE_SKIP_VALUE, values: ['甲'] });
    expect(done.pending).toBeUndefined();
    expect(done.events.some(event => event.text.includes('从公开列表里选了'))).toBe(true);
    // 不接选择者＝纯展示：结果空列表、不挂起，留一条公告级演出。
    const s2 = game(2);
    const done2 = executeEffect(s2, card(s2, [{ op: 'choosePublicMany', options: { op: 'literal', value: ['甲', '乙'] }, name: 'x', label: '给大家看看' }])).state;
    expect(done2.pending).toBeUndefined();
    expect(done2.events.some(event => event.presentation?.type === 'publicList')).toBe(true);
  });
});

describe('CPU defense policy', () => {
  it('treats exactly 1/3 as safe and chooses the lowest expected damage', () => {
    // 闪避点数限定 {1,3,6}：攻击 2、HP 2、闪避 0 时只有 1 点失败且致死，致死概率恰好 1/3；
    // 防御 2 时伤害恒为 1，致死 0。两者都不超过 1/3，应按期望选闪避（2/3 < 1）。
    const s = defenseState(2, 2, 2, 0);
    s.catalog.characters['seed-wanderer'].passive = { ...(s.catalog.characters['seed-wanderer'].passive ?? {}), diceFaces: 37 };
    expect(cpuCommand(s)?.value).toBe('evd');
  });
  it('chooses the lowest lethal probability when any option exceeds 1/3', () => {
    // 攻击 5、HP 1：防御伤害恒为 1（致死 1）；闪避失败 5/6 致死、成功 1/6 免伤（致死 5/6 > 1/3）。
    // 有选项超过 1/3，选致死最低的闪避，而不是旧期望判断里更低的防御。
    const s = defenseState(5, 1, 4, 0);
    expect(cpuCommand(s)?.value).toBe('evd');
  });
  it('accounts for the defender’s own dice-count modifier', () => {
    // 攻击 3、HP 2、防御 2（伤害恒 1、致死 0）；闪避 0 加一枚骰后失败和 ≤3 的概率 3/36，
    // 致死降到 1/12 ≤1/3，期望 0.25 < 1，选闪避；不加骰时闪避致死 1/2 >1/3，会选防御。
    const s = defenseState(3, 2, 2, 0);
    s.catalog.characters['seed-wanderer'].passive = { ...(s.catalog.characters['seed-wanderer'].passive ?? {}), diceCount: 1 };
    expect(cpuCommand(s)?.value).toBe('evd');
  });
  it('accounts for the defender’s own dice-face restriction', () => {
    // 攻击 5、HP 2、防御 4（伤害恒 1、致死 0）；闪避点数限定只投 6 → 必成功、伤害 0、致死 0，
    // 两者都不超过 1/3，按期望选闪避；不限定点数时闪避致死 5/6 >1/3，会选防御。
    const s = defenseState(5, 2, 4, 0);
    s.catalog.characters['seed-wanderer'].passive = { ...(s.catalog.characters['seed-wanderer'].passive ?? {}), diceFaces: 32 };
    expect(cpuCommand(s)?.value).toBe('evd');
  });
  it('accounts for the attacker’s dealt-damage adjustment', () => {
    // 攻击 5、HP 5、防御 4、闪避 0；攻击方「造成的伤害 +4」后防御伤害 1→5（致死 1），
    // 闪避失败伤害 5→9（致死 5/6）、闪避成功不产生伤害（调整不参与、不致死），两者都超过 1/3，选致死最低的闪避。
    const s = defenseState(5, 5, 4, 0);
    gift(s, 'cpu-atk-dealt', '攻击加伤', [{ op: 'adjustDamage', direction: 'dealt', operator: '+', amount: literal(4) } as Statement], 0);
    expect(cpuCommand(s)?.value).toBe('evd');
  });
  it('accounts for the defender’s received-damage adjustment', () => {
    // 同上，但加伤挂在防守方的「受到的伤害 +4」：防御伤害 1→5（致死 1），闪避失败 5→9（致死 5/6）、
    // 闪避成功不产生伤害（调整不参与、不致死），两者都超过 1/3，选致死最低的闪避。
    const s = defenseState(5, 5, 4, 0);
    gift(s, 'cpu-def-received', '受伤加伤', [{ op: 'adjustDamage', direction: 'received', operator: '+', amount: literal(4) } as Statement], 1);
    expect(cpuCommand(s)?.value).toBe('evd');
  });
  it('prefers def when lethal probabilities tie', () => {
    // 闪避点数限定只投 1：防御与闪避都必致死（致死同为 1），平手按期望比较后仍选防御（旧实现同口径）。
    const s = defenseState(5, 1, 4, 0);
    s.catalog.characters['seed-wanderer'].passive = { ...(s.catalog.characters['seed-wanderer'].passive ?? {}), diceFaces: 1 };
    expect(cpuCommand(s)?.value).toBe('def');
  });
});

describe('DEV-289 zero damage in combat', () => {
  it('evasion success produces no damage at all — adjustments from either side do not participate', () => {
    // 闪避点数限定只投 6、攻击 5 → 闪避必成功（基础伤害 0）；攻击方挂着「造成的伤害 +4」也不参与。
    const s = defenseState(5, 5, 4, 0);
    s.catalog.characters['seed-wanderer'].passive = { ...(s.catalog.characters['seed-wanderer'].passive ?? {}), diceFaces: 32 };
    gift(s, 'evd-dealt', '攻击加伤', [{ op: 'adjustDamage', direction: 'dealt', operator: '+', amount: literal(4) } as Statement], 0);
    const next = choose(s, 'evd');
    expect(asNumber(next.players[1].hp)).toBe(5); // 闪避成功：HP 一点不掉（旧口径会是 0 ＋ 4 ＝ 4 点）
    expect(next.events.some(e => e.kind === 'hp')).toBe(false); // 不发任何伤害事件
    expect(next.events.some(e => e.text.includes('未受伤'))).toBe(true); // 防御掷骰那条带「未受伤」
  });
  it('combat defense pressed to 0 by an adjustment is a real "0 damage" event', () => {
    // 防御 9 → 防御伤害恒为 1；防守方挂「受到的伤害 ×0」压到 0——算「造成了 0 点伤害」，不是「没有伤害」。
    const s = defenseState(5, 50, 9, 0);
    gift(s, 'def-zero', '受伤乘零', [{ op: 'adjustDamage', direction: 'received', operator: '*', amount: literal(0) } as Statement], 1);
    const next = choose(s, 'def');
    expect(asNumber(next.players[1].hp)).toBe(50); // HP 一点不掉
    expect(next.events.some(e => e.kind === 'hp' && e.text.includes('受到 0 点伤害'))).toBe(true); // 0 点伤害日志照发
  });
});

describe('effect sandbox and transactional isolation', () => {
  it('executes conditions, loops, variables and list operations', () => {
    const s=game();const act=card(s,[{op:'forEach',list:{op:'context',key:'players'},name:'p',body:[{op:'change',target:{op:'variable',name:'p'},stat:'stars',amount:literal(4)}]}]);
    const r=executeEffect(s,act);expect(r.trace.error).toBeUndefined();expect(r.state.players.every(p=>p.stars===5)).toBe(true);expect(s.players[0].stars).toBe(1);
  });
  it('publishes the executed segment before a choice without paying again on replay (FB-128)', () => {
    const s=game();s.players[0].stars=10;
    const act={...card(s,[{op:'change',target:self,stat:'stars',amount:literal(2)},{op:'choose',options:{op:'context',key:'players'},name:'x',label:'选择目标'},{op:'change',target:{op:'variable',name:'x'},stat:'hp',amount:literal(-1)}]),cost:3};
    const waiting=executeEffect(s,act);expect(waiting.state.players[0].stars).toBe(9);expect(waiting.state.rng).toBe(s.rng);
    expect(waiting.state.events.filter(e => e.presentation?.type === 'card')).toHaveLength(1);
    const done=executeEffect(waiting.state,act,['cpu-2']);expect(done.state.players[0].stars).toBe(9);expect(done.state.players[1].hp).toBe(4);
    expect(done.state.events.filter(e => e.presentation?.type === 'card')).toHaveLength(1);
  });
  it('resumes multiple serialized segments with identical rolls, draws, IDs and no private checkpoint in views (FB-128)', () => {
    const s = game(); s.tasks = []; s.capturePresentation = true; s.players[0].stars = 20;
    const act = { ...card(s, [
      { op: 'draw', target: self, count: literal(1), mode: 'draw' },
      { op: 'set', name: 'die', value: { op: 'rollDie', target: self } },
      { op: 'choose', options: { op: 'context', key: 'hand' }, name: 'picked', label: '选择抽到的卡片' },
      { op: 'change', target: self, stat: 'stars', amount: { op: 'variable', name: 'die' } },
      { op: 'choosePublic', target: literal('cpu-2'), options: { op: 'literal', value: ['甲', '乙'] }, name: 'next', label: '其他玩家选择' },
      { op: 'notice', text: '结束' },
    ]), cost: 3 };
    const first = executeEffect(s, act).state;
    const answer = first.players[0].hand.at(-1)!.uid;
    expect(first.pending?.options.some(o => o.value === answer && o.cardZone === 'ownHand')).toBe(true);
    expect(first.events.at(-1)?.presentation?.type).toBe('roll');
    const firstEvents = first.events.map(e => e.seq);
    const restored = JSON.parse(JSON.stringify(first)) as GameState;
    restored.players[0].disconnected = true;
    const second = choose(restored, answer);
    expect(second.pending?.actor).toBe('cpu-2');
    expect(second.events.slice(0, firstEvents.length).map(e => e.seq)).toEqual(firstEvents);
    expect(second.events.filter(e => e.presentation?.type === 'roll')).toHaveLength(1);
    expect(second.players[0].disconnected).toBe(true);
    for (const viewer of ['u0', 'cpu-2', 'spectator']) {
      const view = getPlayerView(second, viewer);
      expect(view).not.toHaveProperty('effect');
      expect(view.players.filter(p => p.id !== viewer).every(p => !p.hand.length)).toBe(true);
    }
    const final = choose(JSON.parse(JSON.stringify(second)), '乙');
    const direct = executeEffect(s, act, [answer, '乙']).state;
    expect(final.players.map(p => ({ ...p, disconnected: undefined }))).toEqual(direct.players.map(p => ({ ...p, disconnected: undefined })));
    for (const key of ['rng', 'nextId', 'deck', 'discard', 'memory', 'chainSteps'] as const) expect(final[key]).toEqual(direct[key]);
    expect(final.events.map(({ snapshot: _, ...event }) => event)).toEqual(direct.events.map(({ snapshot: _, ...event }) => event));
    expect(final.effect).toBeUndefined();
  });
  it('retains server notices and takeover while resuming, and rolls back a later fault (FB-128)', () => {
    const s = game(); s.tasks = []; s.players[0].stars = 20;
    const act = { ...card(s, [
      { op: 'notice', text: '选择前' },
      { op: 'choose', options: { op: 'literal', value: ['继续'] }, name: 'x', label: '继续' },
      { op: 'notice', text: '选择后' },
    ]), cost: 3 };
    const waiting = executeEffect(s, act).state;
    waiting.players[0].cpu = true; log(waiting, '接管通知');
    const published = waiting.events.map(e => ({ ...e }));
    const done = choose(waiting, '继续');
    expect(done.players[0].cpu).toBe(true);
    expect(done.players[0].stars).toBe(17);
    expect(done.events.slice(0, published.length)).toEqual(published);
    expect(new Set(done.events.map(e => e.seq)).size).toBe(done.events.length);
    expect(done.events.at(-1)?.seq).toBeGreaterThan(published.at(-1)!.seq);
    const faulty = game(); faulty.tasks = []; faulty.players[0].stars = 20;
    const bad = { ...card(faulty, [
      { op: 'change', target: self, stat: 'stars', amount: literal(10) },
      { op: 'choose', options: { op: 'literal', value: ['继续'] }, name: 'x', label: '继续' },
      { op: 'set', name: 'bad', value: { op: 'binary', operator: '/', left: literal(1), right: literal(0) } },
    ]), cost: 3 };
    const paused = executeEffect(faulty, bad).state;
    const failed = choose(paused, '继续');
    expect(failed.players[0].stars).toBe(20);
    expect(failed.disabled).toContain('test-effect');
    expect(failed.events.slice(0, paused.events.length)).toEqual(paused.events);
    expect(failed.events.at(-1)?.kind).toBe('error');
    expect(failed.effect).toBeUndefined();
  });
  it('continues old pending-effect saves without a checkpoint (FB-128)', () => {
    const s = game(); s.tasks = [];
    const act = card(s, [
      { op: 'choose', options: { op: 'literal', value: ['继续'] }, name: 'x', label: '继续' },
      { op: 'change', target: self, stat: 'stars', amount: literal(2) },
    ]);
    const old = structuredClone(s);
    old.effect = { activation: act, answers: [] };
    old.pending = { id: 'old-effect', actor: 'u0', kind: 'effect', label: '继续', options: [{ value: '继续', label: '继续' }] };
    expect(choose(old, '继续').players[0].stars).toBe(3);
  });
  it('rolls back partial mutations and costs and removes all faulty copies', () => {
    const s=game();s.players[0].stars=20;
    const act={...card(s,[{op:'change',target:self,stat:'stars',amount:literal(99)},{op:'set',name:'bad',value:{op:'binary',operator:'/',left:literal(5),right:literal(0),id:'division-zero'}}]),cost:3};
    for(const p of s.players)p.hand.push({uid:`bad-${p.id}`,definitionId:'test-effect'});s.deck.push({uid:'bad-deck',definitionId:'test-effect'});s.traps.push({panel:'p0',owner:'u0',hidden:true,card:{uid:'bad-trap',definitionId:'test-effect'}});
    const r=executeEffect(s,act,[],true);expect(r.state.players[0].stars).toBe(20);expect(r.state.disabled).toContain('test-effect');expect(r.state.players.flatMap(p=>p.hand).some(c=>c.definitionId==='test-effect')).toBe(false);expect(r.state.traps).toHaveLength(0);expect(s.catalog.cards['test-effect']).toBeDefined();
  });
  it('isolates an infinite empty loop within the shared 10000-step budget', () => {
    const s=game();const act=card(s,[{op:'while',condition:literal(true),body:[],id:'loop-forever'}]);const r=executeEffect(s,act,[],true);
    expect(r.trace.error).toContain('10000');expect(r.trace.blockId).toBeDefined();expect(r.state.disabled).toContain('test-effect');
  });
  it('does not reset the budget across chained draw triggers', () => {
    const s=game();s.players[0].hand.push({uid:'gift-loop',definitionId:'test-effect'});
    const act=card(s,[],[{event:'onPlay',body:[{op:'draw',target:self,count:literal(1),mode:'draw'}]},{event:'onDraw',body:[{op:'discard',target:self,count:literal(1)},{op:'draw',target:self,count:literal(1),mode:'draw'}]}]);
    s.catalog.cards['test-effect'].cardType='gift';s.discard=[...s.deck];s.deck=[];
    // Keep the persistent listener as a character to ensure the loop cannot terminate by discarding its own listener.
    s.catalog.characters['seed-wanderer'].scripts=[{event:'onDraw',body:[{op:'draw',target:self,count:literal(1),mode:'draw'}]}];
    const r=executeEffect(s,act);expect(r.trace.error).toBeTruthy();expect(r.state.disabled.length).toBeGreaterThan(0);
  });
  it('triggers card acquisition for both draw and take, and drawing only for draw', () => {
    const s = game();
    s.catalog.characters['seed-wanderer'].scripts = [
      { event: 'onDraw', body: [{ op: 'change', target: self, stat: 'stars', amount: literal(10) }] },
      { event: 'onTake', body: [{ op: 'change', target: self, stat: 'stars', amount: literal(100) }] },
    ];
    const take = card(s, [{ op: 'draw', target: self, count: literal(1), mode: 'take' }]);
    expect(executeEffect(s, take).state.players[0].stars).toBe(101);
    const draw = card(s, [{ op: 'draw', target: self, count: literal(1), mode: 'draw' }]);
    expect(executeEffect(s, draw).state.players[0].stars).toBe(111);
  });
  it('transforms blank Hyper cards and preserves their identity on discard', () => {
    const s=game();s.deck=[{uid:'h-test',definitionId:'__hyper',blank:true}];const hooks: import('../src/engine/helpers').HookEvent[]=[];drawCards(s,'u0',1,'draw',hooks);
    const hyper=s.players[0].hand.at(-1)!;expect(hyper.definitionId).toBe('seed-hyper');discardCard(s,hyper);expect(s.discard.at(-1)?.definitionId).toBe('seed-hyper');expect(hooks[0].hook).toBe('onDraw');
  });
});

describe('blank Hyper cards are a special card of their own before entering hand (FB-052)', () => {
  // 内置示例 seed-wanderer 的 Hyper 卡是 seed-hyper「目标恢复」（增益 / 费用 10 / 等级 2）。
  // 这里再造一件玩家角色 alt-hero 和它的 Hyper 卡 alt-hyper（陷阱 / 费用 3 / 等级 4 / 标签「异」），
  // 用来钉住「空白 Hyper 的数值跟着读它的那个席位走」这条口径。
  function twoCharacterGame() {
    const catalog = toCatalog(samplePack());
    catalog.cards['alt-hyper'] = { ...catalog.cards['seed-hyper'], id: 'alt-hyper', name: '另一张 Hyper', cardType: 'trap', cost: 3, level: 4, tags: ['异'] };
    catalog.characters['alt-hero'] = { ...catalog.characters['seed-wanderer'], id: 'alt-hero', name: '另一角色', hyperId: 'alt-hyper' };
    const seats: PlayerSetup[] = [
      { id: 'u0', name: '玩家0', characterId: 'seed-wanderer', deck: defaultDeck(catalog) },
      { id: 'u1', name: '玩家1', characterId: 'alt-hero', deck: defaultDeck(catalog) },
    ];
    return createGame(catalog, 'seed-orbit', seats, 42);
  }

  it('lists deck blanks in a card choice as 空白 Hyper instead of their instance id', () => {
    const s = twoCharacterGame();
    // 自己塞一张进公共牌堆，免得结论被开局抽牌抽走了哪张影响。
    s.deck.push({ uid: 'h-fb052', definitionId: BLANK_HYPER_ID, blank: true });
    const blanks = s.deck.filter(entry => entry.blank);
    // 每席往公共牌堆塞两张空白 Hyper（补满四席共八张），开局抽牌可能带走其中一两张，所以只钉「还剩多张」与总数。
    expect(blanks.length).toBeGreaterThanOrEqual(2);
    expect(s.deck.length + s.players.reduce((n, p) => n + p.hand.length, 0)).toBe(12 * s.players.length + 1);
    const act = card(s, [{ op: 'choose', options: { op: 'literal', value: [ref('card', 'h-fb052')] }, name: '卡', label: '挑一张空白 Hyper' }]);
    const options = executeEffect(s, act).state.pending!.options;
    // 原来这里回落成实例 ID（真人看到的「h36」），现在必须是那张内置空白定义给的名字。
    // 名字与徽标的措辞随 29acc43 的「文本修改」统一成「空白 Hyper · 」（这几条用例跟着迁移）。
    expect(options.map(option => option.label)).toEqual(['空白 Hyper · 目标恢复']);
    expect(options.some(option => /^h\d+$/.test(option.label))).toBe(false);
    expect(options.map(option => option.cardId)).toEqual([BLANK_HYPER_ID]);
    expect(options.map(option => option.cardZone)).toEqual(['deck']);
    expect(options.every(option => option.card === true)).toBe(true);
  });

  it('injects the blank definition into the per-seat view and follows that seat character', () => {
    const s = twoCharacterGame();
    const seedHyper = s.catalog.cards['seed-hyper']!;
    const altHyper = s.catalog.cards['alt-hyper']!;
    // 合成定义只存在于按席位下发的视图目录里，对局状态本身不带这件「作品」，版本号一律不动。
    expect(s.catalog.cards[BLANK_HYPER_ID]).toBeUndefined();
    const mine = getPlayerView(s, 'u0').catalog.cards[BLANK_HYPER_ID]!;
    const other = getPlayerView(s, 'u1').catalog.cards[BLANK_HYPER_ID]!;
    expect(mine.name).toBe('空白 Hyper · 目标恢复');
    expect(mine.cardType).toBe(seedHyper.cardType);
    expect(mine.cost).toBe(seedHyper.cost);
    expect(mine.level).toBe(seedHyper.level);
    expect(mine.hyper).toBe(true);
    expect(mine.maxCopies).toBe(0);
    expect(other.name).toBe('空白 Hyper · 另一张 Hyper');
    expect(other.cardType).toBe(altHyper.cardType);
    expect(other.cost).toBe(altHyper.cost);
    expect(other.tags).toEqual(altHyper.tags);
    // 与成品 Hyper 卡在显示上必须分开：名称带「空白 Hyper · 」，种类标签另写一句，徽标另有一枚词条。
    expect(cardTypeLabel(mine)).toBe('空白 Hyper · 增益');
    expect(cardTypeLabel(other)).toBe('空白 Hyper · 陷阱');
    expect(cardTypeLabel(seedHyper)).toBe('Hyper · 增益');
    expect(blankHyperBadge()).toBe('空白 Hyper');
    // 观战这类没有自己角色的视角也给一份，界面不许又退回实例 ID。
    const watching = getPlayerView(s, 'spectator-1').catalog.cards[BLANK_HYPER_ID]!;
    expect(watching.id).toBe(BLANK_HYPER_ID);
    expect(watching.name).toBe('空白 Hyper · 目标恢复');
  });

  it('lets the effect layer read a deck blank definition, tags and blank flag without errors', () => {
    const s = twoCharacterGame();
    const blank = s.deck.find(entry => entry.blank)!;
    const instance = ref('card', blank.uid);
    const asPlayer = context(s, 'u0');
    const definition = objectProperty(s, instance, 'definition', asPlayer, false) as ObjectReference;
    expect(definition).toEqual({ $ref: 'cardDefinition', id: BLANK_HYPER_ID });
    // 这两处原来一个抛「对象不存在」、一个读成空列表。
    expect(objectProperty(s, definition, 'name', asPlayer, false)).toBe('空白 Hyper · 目标恢复');
    expect(objectProperty(s, definition, 'cost', asPlayer, false)).toBe(s.catalog.cards['seed-hyper']!.cost);
    expect(objectProperty(s, definition, 'hyper', asPlayer, false)).toBe(true);
    expect(objectProperty(s, instance, 'tags', asPlayer, false)).toEqual(s.catalog.cards['seed-hyper']!.tags ?? []);
    expect(objectProperty(s, instance, 'blank', asPlayer, false)).toBe(true);
    // 换席位读数就换：同一个实例在 u1 眼里是 alt-hyper 那一份。
    const asOther = context(s, 'u1');
    expect(objectProperty(s, instance, 'tags', asOther, false)).toEqual(s.catalog.cards['alt-hyper']!.tags);
    expect(objectProperty(s, instance, 'definition', asOther, false)).toEqual({ $ref: 'cardDefinition', id: BLANK_HYPER_ID });
    // 执行者是野怪时兜到本局第一个玩家角色，同一局里读数稳定。
    const asNpc = context(s, s.npcs[0].id);
    expect(objectProperty(s, instance, 'tags', asNpc, false)).toEqual(s.catalog.cards['seed-hyper']!.tags ?? []);
    // 已经进手变成成品 Hyper 的那张，「是空白 Hyper」要答 false（实例上的 blank 标记仍留着好还原身份）。
    const inHand = s.players[0].hand[0];
    expect(objectProperty(s, ref('card', inHand.uid), 'blank', asPlayer, false)).toBe(false);
  });

  it('reads the battle-usable flag as a card definition property and answers false for older works', () => {
    // 「获取属性 → 卡片定义 → 可在战斗中使用」：作者能拿它接「按属性筛选对象」，
    // 做「只挑能在战斗里打出的那几张」这类判断（属性清单在 shared/graph/registry.ts）。
    const s = game(2);
    const viewer = context(s, 'u0');
    s.catalog.cards['ready-boost'] = { ...s.catalog.cards['seed-pocket'], id: 'ready-boost', name: '战时可用的增益', battleUsable: true };
    expect(objectProperty(s, ref('cardDefinition', 'ready-boost'), 'battleUsable', viewer, false)).toBe(true);
    // 旧作品没有那一条字段：答「否」而不是空值，否则筛「等于 否」会漏掉所有老卡。
    expect(objectProperty(s, ref('cardDefinition', 'seed-pocket'), 'battleUsable', viewer, false)).toBe(false);
    // 空白 Hyper 那张按视角角色的真卡现取，这一条跟着那张走。
    s.catalog.cards['seed-hyper'] = { ...s.catalog.cards['seed-hyper'], battleUsable: true };
    expect(objectProperty(s, ref('cardDefinition', BLANK_HYPER_ID), 'battleUsable', viewer, false)).toBe(true);
  });

  it('refuses an effect that pins the blank Hyper definition when it runs (FB-052)', () => {
    const s = twoCharacterGame();
    // 可筛不可钉：作品目录里没有这件东西，所以「加入卡组」写死它当场报错（保存时也被静态校验拦下，见 tests/content.test.ts）。
    const act = card(s, [{ op: 'addToDeck', cardId: BLANK_HYPER_ID }]);
    const r = executeEffect(s, act, [], true);
    expect(r.trace.error).toContain('卡片 __hyper 不存在');
    expect(r.state.disabled).toContain('test-effect');
  });

  it('keeps a concrete Hyper through deck moves, shuffling and another player taking it', () => {
    const s = twoCharacterGame();
    const concrete = { uid: 'concrete-hyper', definitionId: 'seed-hyper', blank: true, memory: { count: 2 } };
    s.discard = [concrete];
    const moved = executeEffect(s, card(s, [
      { op: 'addToDeck', cards: { op: 'literal', value: [ref('card', concrete.uid)] }, position: 'top' },
      { op: 'shuffleDeck' },
      { op: 'deckToHand', target: literal('u1'), cards: { op: 'literal', value: [ref('card', concrete.uid)] } },
    ]));
    expect(moved.trace.error).toBeUndefined();
    expect(moved.state.players[1].hand.find(entry => entry.uid === concrete.uid)).toEqual(concrete);
    moved.state.deck = [concrete, { uid: 'ordinary', definitionId: 'seed-hyper' }];
    moved.state.players[1].hand = [];
    drawCards(moved.state, 'u1', 1, 'draw', []);
    expect(moved.state.players[1].hand[0]).toEqual(concrete);
    const discarded = executeEffect(moved.state, card(moved.state, [
      { op: 'addToDeck', cards: { op: 'literal', value: [ref('card', concrete.uid)] }, position: 'top' },
      { op: 'deckToDiscard', target: self, cards: { op: 'literal', value: [ref('card', concrete.uid)] } },
    ]));
    expect(discarded.trace.error).toBeUndefined();
    expect(discarded.state.discard.find(entry => entry.uid === concrete.uid)).toEqual(concrete);
  });

  it('converts blanks on entering hand and keeps concrete identity until recycling', () => {
    const s = twoCharacterGame();
    const blank = s.deck.find(entry => entry.blank)!;
    const act = card(s, [{ op: 'deckToHand', target: { op: 'context', key: 'self' }, cards: { op: 'literal', value: [ref('card', blank.uid)] } }]);
    const next = executeEffect(s, act).state;
    const taken = next.players[0].hand.find(entry => entry.uid === blank.uid)!;
    expect(taken.definitionId).toBe('seed-hyper');
    expect(objectProperty(next, ref('card', taken.uid), 'blank', context(next, 'u0'), false)).toBe(false);
    // 同一份空白卡到了别的席位手里就变成那个角色的 Hyper。
    const second = next.deck.find(entry => entry.blank)!;
    const toOther = card(next, [{ op: 'deckToHand', target: { op: 'literal', value: next.players[1].id }, cards: { op: 'literal', value: [ref('card', second.uid)] } }]);
    const moved = executeEffect(next, toOther).state;
    const back = moved.players[1].hand.find(entry => entry.uid === second.uid)!;
    expect(back.definitionId).toBe('alt-hyper');
    // 弃牌保留具体身份和记录，刷新洗回时才还原空白。
    discardCard(moved, back);
    expect(moved.discard.at(-1)?.definitionId).toBe('alt-hyper');
    expect(moved.discard.at(-1)?.blank).toBe(true);
    expect(moved.discard.at(-1)?.uid).toBe(second.uid);
    moved.players[1].hand = moved.players[1].hand.filter(entry => entry.uid !== back.uid);
    back.memory = { __marker: 'kept', count: 3 };
    expect(moved.discard.at(-1)?.memory).toEqual(back.memory);
    expect(objectProperty(moved, ref('card', back.uid), 'blank', context(moved, 'u0'), false)).toBe(false);
    moved.deck = [];
    expect(refreshDeck(moved)).toBe(true);
    expect(moved.players[0].hand.find(entry => entry.uid === taken.uid)?.definitionId).toBe('seed-hyper');
    const recycled = moved.deck.find(entry => entry.uid === second.uid)!;
    expect(recycled).toEqual({ uid: second.uid, definitionId: BLANK_HYPER_ID, blank: true });
    drawCards(moved, 'u0', 1, 'take', []);
    expect(moved.players[0].hand.find(entry => entry.uid === second.uid)?.definitionId).toBe('seed-hyper');
  });
});

// FB-070（真人 2026-11-13 12:12）：「CPU 似乎总是选择同一个角色并且基本会将目标设为第一个玩家」。
// 两条落点都在引擎里，所以全部用单测钉住：① 不足四人时的补位角色改成按种子随机分配、优先避开真人占用的角色；
// ② CPU 挑对手改为在「满足应战条件」的对手里按血量加权随机，分叉路线与虫洞目的地在候选里均匀随机。
// 随机一律走引擎自己的种子流（不是 Math.random），所以同一局面重放必得同一选择。
describe('FB-070：CPU 的行动不再一味固定', () => {
  /** 目录里有三个玩家角色时补位才有得挑；内置目录只有一个玩家角色，那条另测（退化情形）。 */
  function threeCharacterCatalog() {
    const catalog = toCatalog(samplePack());
    for (const [id, name] of [['alt-hyper', '另一张 Hyper'], ['third-hyper', '第三张 Hyper']] as const) {
      catalog.cards[id] = { ...catalog.cards['seed-hyper'], id, name, cardType: 'trap', cost: 3, level: 4 };
    }
    catalog.characters['alt-hero'] = { ...catalog.characters['seed-wanderer'], id: 'alt-hero', name: '另一角色', hyperId: 'alt-hyper' };
    catalog.characters['third-hero'] = { ...catalog.characters['seed-wanderer'], id: 'third-hero', name: '第三角色', hyperId: 'third-hyper' };
    return catalog;
  }
  function gameWith(catalog: ReturnType<typeof toCatalog>, humans: number, seed = 42) {
    const seats: PlayerSetup[] = Array.from({ length: humans }, (_, index) => ({
      id: `u${index}`, name: `玩家${index}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false,
    }));
    return createGame(catalog, 'seed-orbit', seats, seed);
  }
  it('spreads the spare CPU seats over different characters and prefers ones humans have not taken (FB-070)', () => {
    const catalog = threeCharacterCatalog();
    const s = gameWith(catalog, 1, 42);
    const cpuSeats = s.players.filter(p => p.cpu);
    expect(cpuSeats).toHaveLength(3);
    // 真人占了 seed-wanderer，头两个补位必须是另外两个角色（不重复、不与真人撞）。
    expect(cpuSeats.slice(0, 2).map(p => p.characterId).sort()).toEqual(['alt-hero', 'third-hero']);
    // 角色不够用时才允许复用，且复用的也只能是目录里的玩家角色。
    expect(['alt-hero', 'seed-wanderer', 'third-hero']).toContain(cpuSeats[2].characterId);
    // 每个席位仍是合法玩家角色，卡组照旧是默认那副。
    for (const seat of cpuSeats) expect(Object.values(catalog.characters)[0] && catalog.characters[seat.characterId].role).toBe('player');
  });
  it('keeps the roster stable for one seed, varies it across seeds, and degrades to the only character (FB-070)', () => {
    const catalog = threeCharacterCatalog();
    const pool: readonly string[] = [];
    expect(cpuCharacterRoster(catalog, pool, 3, 2026)).toEqual(cpuCharacterRoster(catalog, pool, 3, 2026));
    const orders = new Set(Array.from({ length: 12 }, (_, index) => cpuCharacterRoster(catalog, pool, 3, index * 977).join('>')));
    expect(orders.size).toBeGreaterThan(1);
    // 真人先占了两个角色，补位就只剩一个可选，仍要避开真人那两个。
    expect(cpuCharacterRoster(catalog, ['seed-wanderer', 'alt-hero'], 2, 7).sort()).toEqual(['seed-wanderer', 'third-hero']);
    // 内置目录只有一个玩家角色：三个补位全都只能发它，与改动前一字不差。
    expect(cpuCharacterRoster(toCatalog(samplePack()), [], 3, 42)).toEqual(['seed-wanderer', 'seed-wanderer', 'seed-wanderer']);
  });
  it('does not disturb the seeded deck order when the CPU roster is randomised (FB-070)', () => {
    const base = toCatalog(samplePack());
    // 补位角色的随机走的是独立的 rng 对象，不碰 s.rng——所以同一局面的洗牌、抽牌结果与改动前完全一致。
    const plain = gameWith(base, 1, 2026);
    const spread = gameWith(threeCharacterCatalog(), 1, 2026);
    expect(spread.deck.map(card => card.definitionId)).toEqual(plain.deck.map(card => card.definitionId));
    expect(spread.players.map(p => p.position)).toEqual(plain.players.map(p => p.position));
    expect(spread.players.map(p => p.hand.map(card => card.definitionId))).toEqual(plain.players.map(p => p.hand.map(card => card.definitionId)));
  });
  /** 手工挂一份「挑战」选择，血量与候选都可控；cpuCommand 只认这份 pending。 */
  function challengeState(hp: [number, number, number]) {
    const s = game(4, true, 42);
    s.players = s.players.slice(0, 3);
    s.players.forEach((p, index) => { p.hp = hp[index]; });
    s.pending = {
      id: 'q-challenge', actor: 'u0', kind: 'challenge', label: '挑战',
      options: [{ value: 'pass', label: '继续前进' }, { value: 'u1', label: '甲' }, { value: 'u2', label: '乙' }],
    };
    return s;
  }
  function picksOver(s: GameState, rounds = 400) {
    const counts: Record<string, number> = {};
    for (let index = 0; index < rounds; index++) {
      const trial = structuredClone(s);
      trial.rng = 5000 + index * 37;
      const value = cpuCommand(trial)?.value ?? '（没有选择）';
      counts[value] = (counts[value] ?? 0) + 1;
    }
    return counts;
  }
  it('still declines when no opponent meets the challenge condition (FB-070)', () => {
    const counts = picksOver(challengeState([1, 20, 2]));
    expect(Object.keys(counts)).toEqual(['pass']);
  });
  it('randomises the challenged target and leans toward the weaker foe (FB-070)', () => {
    const counts = picksOver(challengeState([99, 20, 2]));
    // 只在两个够得着的对手之间挑（不再有别的取值），且两边都被挑到过——不再是「永远第一个玩家」。
    expect(Object.keys(counts).sort()).toEqual(['u1', 'u2']);
    expect(counts.u1).toBeGreaterThan(0);
    // 血量加权：2 血的那位明显比 20 血的那位更容易被挑（权重 1/(hp+1)）。
    expect(counts.u2).toBeGreaterThan(counts.u1 * 3);
  });
  it('answers the same pending with the same choice, twice over (FB-070)', () => {
    const s = challengeState([99, 20, 2]);
    expect(cpuCommand(structuredClone(s))).toEqual(cpuCommand(structuredClone(s)));
    const fork = game(4, true, 42);
    fork.pending = { id: 'q-path', actor: 'u0', kind: 'path', label: '路线', options: ['tile-a', 'tile-b', 'tile-c'].map(value => ({ value, label: value })) };
    expect(cpuCommand(structuredClone(fork))).toEqual(cpuCommand(structuredClone(fork)));
  });
  it('walks fork routes and warp destinations at random instead of always the first option (FB-070)', () => {
    const fork = game(4, true, 42);
    fork.pending = { id: 'q-path', actor: 'u0', kind: 'path', label: '路线', options: ['tile-a', 'tile-b', 'tile-c'].map(value => ({ value, label: value })) };
    expect(Object.keys(picksOver(fork)).sort()).toEqual(['tile-a', 'tile-b', 'tile-c']);
    // 虫洞节点的第一项是「不传送」：过去 CPU 永远取第一项，于是从来不钻虫洞。
    const warp = game(4, true, 42);
    warp.pending = { id: 'q-warp', actor: 'u0', kind: 'warpNode', label: '虫洞', options: [{ value: 'here', label: '不传送' }, { value: 'far', label: '传送' }] };
    const warpPicks = picksOver(warp, 120);
    expect(Object.keys(warpPicks).sort()).toEqual(['far', 'here']);
  });
  it('answers an effect 玩家选择 at random instead of always the first player (FB-070 复开)', () => {
    // 真人 2026-11-23 14:03 把这条退回处理中：「实际测试中仍然是针对第一个玩家的情况」。
    // 「打谁」那一步早在 c261980 就改了（探针 .cache/fb070-probe.ts 60 局：能挑战的人 97.5% 的时候只有一位，
    // 打出去之后 1 号位被挑的比例还最低），一直吃第一项的是**效果里那颗「玩家选择」**——它挂 kind:'effect'，
    // cpuCommand 从来没写它的策略。探针 .cache/fb070-probe2.ts：40 局 421 次这种选择，100% 挑第一项，
    // 而第一项 421/421 次正是 1 号位（作者接「全部玩家」那种列表就是按席位排的）。
    const s = game(4, true, 42);
    s.pending = {
      id: 'q-effect', actor: 'u0', kind: 'effect', label: '选一位玩家',
      options: ['u0', 'u1', 'u2', 'u3'].map(value => ({ value, label: `玩家 ${value}` })),
    };
    const counts = picksOver(s);
    expect(Object.keys(counts).sort(), '四位都得被挑到过，不再是只有 1 号位').toEqual(['u0', 'u1', 'u2', 'u3']);
    // 同一份 pending 问两次答案一致：随机走的是引擎的种子流，续局、逐帧复现与观战补播不受影响。
    expect(cpuCommand(structuredClone(s))).toEqual(cpuCommand(structuredClone(s)));
  });
});
