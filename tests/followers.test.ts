import { describe, expect, it } from 'vitest';
import { advance, applyCommand, cpuCommand, createGame, getPlayerView } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { context, damageHp, followersOf, followerOwnerById, handHolder, stat, unit, unitName, type HookEvent } from '../src/engine/helpers';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
import { asNumber } from '../src/shared/effectValues';
import { DEFAULT_MATCH_SETTINGS, type MatchSettings } from '../src/shared/matchSettings';
import { nodeDefinitions } from '../src/shared/graph/registry';
import { createGraph, createNode, type EffectGraphDocument, type GraphNode } from '../src/shared/graph/types';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import { lookupObject } from '../src/engine/graphObjects';
import type { CardDefinition, CharacterDefinition, GameState, Hook, Statement, Value } from '../src/shared/types';

/**
 * FB-138（真人 2026-12-14「引入随从功能」）：随从是挂在玩家身上的第三种单位。
 * 这一份钉住：语句层的获得 / 交换 / 失去（含「保留哪一份」那次 NeedChoice）、
 * 节点层的四颗随从节点（获得 / 交换 / 失去 / 查询）、战斗代替三档与场合勾选、
 * 共用手牌时随从没主人手牌里选战斗卡、主人回合开始的自动恢复、被移除与章节清理，
 * 以及视图里那份随从的实时战斗显示。
 */
function game(count = 2, seed = 42, settings: MatchSettings = DEFAULT_MATCH_SETTINGS): GameState {
  const catalog = toCatalog(samplePack());
  return createGame(catalog, 'seed-orbit', Array.from({ length: count }, (_, i) => ({ id: `u${i}`, name: `玩家${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: i === 1 })), seed, 'local', false, settings);
}
/** 一件「随从角色作品」挂进目录（任何 role 都能当随从——语句那条另有一条拿缺省配置的）。 */
function character(s: GameState, id: string, name: string, extra: Partial<CharacterDefinition> = {}): CharacterDefinition {
  const character = { ...s.catalog.characters['seed-wild'], id, name, role: 'follower', hp: 8, atk: 1, def: 1, evd: 0, rec: 2, stars: undefined, scripts: [], ...extra } as CharacterDefinition;
  s.catalog.characters[id] = character;
  return character;
}
/** 一张只在指定席位手里、带这份脚本的测试卡（与 engine.test.ts 同款 harness）。 */
function card(s: GameState, body: Statement[], owner = 0) {
  s.catalog.cards['test-effect'] = { ...s.catalog.cards['seed-pocket'], id: 'test-effect', name: '测试效果', cost: 0, scripts: [{ event: 'onPlay', body }] };
  return { sourceId: 'test-effect', hook: 'onPlay' as Hook, context: context(s, s.players[owner].id) };
}
const run = (s: GameState, body: Statement[], owner = 0) => executeEffect(s, card(s, body, owner));
const grant = (characterId: string, partial: Record<string, unknown> = {}): Statement => ({ op: 'grantFollower', target: self, characterId, ...partial } as Statement);

describe('FB-138 follower statements', () => {
  it('grants a follower instance with the five configs copied at the moment of grant', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 2 });
    const result = run(s, [grant('test-follower', { battleMode: 'optional', scopeDef: true, scopeAtk: false, share: true, swap: true, revive: false })]);
    expect(result.trace.error).toBeUndefined();
    const follower = result.state.players[0].follower!;
    expect(follower.characterId).toBe('test-follower');
    expect(follower.hp).toBe(8);
    expect(follower.ko).toBe(false);
    expect(follower.statuses).toEqual([]);
    expect(follower.recovery).toBe(2);
    expect([follower.battleMode, follower.scopeDef, follower.scopeAtk, follower.share, follower.swap, follower.revive]).toEqual(['optional', true, false, true, true, false]);
    expect(followersOf(result.state)).toHaveLength(1);
    expect(unitName(result.state, follower.id)).toBe('随从小队');
  });

  it('applies the turbo REC reduction to a follower granted mid-match', () => {
    // 随从角色本来就在目录里、开局已按极速减量（seed-wanderer REC 5 → 4）；局内「获得随从」读的正是这份，
    // 所以随从中途生成也照常吃到 REC−1——恢复目标与恢复属性都读减量后的值。正常照旧 5。
    const turboState = run(game(1, 42, { ...DEFAULT_MATCH_SETTINGS, tempo: 'turbo' }), [grant('seed-wanderer')]).state;
    const turboFollower = turboState.players[0].follower!;
    expect(turboFollower.recovery).toBe(4);
    expect(stat(turboState, turboFollower.id, 'rec')).toBe(4);
    const normalState = run(game(1), [grant('seed-wanderer')]).state;
    const normalFollower = normalState.players[0].follower!;
    expect(normalFollower.recovery).toBe(5);
    expect(stat(normalState, normalFollower.id, 'rec')).toBe(5);
  });

  it('defaults the configs when the statement omits them', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队');
    const result = run(s, [grant('test-follower')]);
    const follower = result.state.players[0].follower!;
    expect([follower.battleMode, follower.scopeDef, follower.scopeAtk, follower.share, follower.swap, follower.revive]).toEqual(['none', true, true, false, false, true]);
  });

  it('rejects a definition that is not a character', () => {
    const s = game(1);
    const result = run(s, [grant('seed-pocket')]);
    expect(result.trace.error).toBeDefined();
    expect(s.players[0].follower).toBeUndefined();
  });

  it('asks which one to keep when granted again, and discards the loser (statuses clear with it)', () => {
    const s = game(1);
    character(s, 'old-one', '旧随从', { hp: 6 });
    character(s, 'new-one', '新随从', { hp: 9 });
    const first = run(s, [grant('old-one')]).state;
    first.players[0].follower!.statuses = [{ id: 'st-1', sourceId: 'test-follower', sourcePlayer: 'u0', stat: 'atk', amount: 2, remaining: 3, unit: 'chapter' }];
    const waiting = executeEffect(first, card(first, [grant('new-one')]));
    expect(waiting.trace.waiting).toBe(true);
    expect(waiting.state.pending!.kind).toBe('effect');
    expect(waiting.state.pending!.options.map(option => option.value)).toEqual(['follower-current', 'follower-new']);
    // 选项文案带着名字与生命（真人要的那份「保留哪一份」清单）。
    expect(waiting.state.pending!.options[0].label).toContain('旧随从');
    expect(waiting.state.pending!.options[1].label).toContain('新随从');
    // 保留旧的：新那份根本不进场。
    const kept = executeEffect(waiting.state, card(waiting.state, [grant('new-one')]), ['follower-current']);
    expect(kept.trace.error).toBeUndefined();
    expect(kept.state.players[0].follower!.characterId).toBe('old-one');
    expect(kept.state.players[0].follower!.statuses).toHaveLength(1);
    // 保留新的：旧那份被丢弃——它的状态随实例清空（新实例从空状态开始）。
    const replaced = executeEffect(waiting.state, card(waiting.state, [grant('new-one')]), ['follower-new']);
    expect(replaced.trace.error).toBeUndefined();
    expect(replaced.state.players[0].follower!.characterId).toBe('new-one');
    expect(replaced.state.players[0].follower!.hp).toBe(9);
    expect(replaced.state.players[0].follower!.statuses).toEqual([]);
  });

  it('swaps the player and follower characters, clamping each hp to the new body', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 2 });
    const granted = run(s, [grant('test-follower', { swap: true })]).state;
    granted.players[0].hp = 3;
    granted.players[0].follower!.hp = 7;
    const swapped = run(granted, [{ op: 'swapFollower', target: self } as Statement]).state;
    expect(swapped.players[0].characterId).toBe('test-follower');
    expect(swapped.players[0].follower!.characterId).toBe('seed-wanderer');
    // 生命各得对方当前数值、夹在新身体上限内：玩家拿随从的 7 点（上限 8 → 7），随从拿玩家的 3 点（上限 5 → 3）。
    expect(asNumber(swapped.players[0].hp)).toBe(7);
    expect(asNumber(swapped.players[0].follower!.hp)).toBe(3);
    expect(swapped.players[0].ko).toBe(false);
    expect(swapped.players[0].follower!.ko).toBe(false);
    // 配置不随交换改变。
    expect(swapped.players[0].follower!.swap).toBe(true);
    // 再交换一次换得回来。
    const back = run(swapped, [{ op: 'swapFollower', target: self } as Statement]).state;
    expect(back.players[0].characterId).toBe('seed-wanderer');
    expect(back.players[0].follower!.characterId).toBe('test-follower');
  });

  it('refuses a swap without the 可交换 config or without a follower', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8 });
    expect(run(s, [{ op: 'swapFollower', target: self } as Statement]).trace.error).toBeDefined();
    const granted = run(s, [grant('test-follower')]).state; // 缺省 swap=false
    expect(run(granted, [{ op: 'swapFollower', target: self } as Statement]).trace.error).toBeDefined();
  });

  it('swaps only the character: the instance keeps its configs, statuses and reserves, and a 可交换 follower stays downed on KO even without 可复活 (真人 2026-12-14)', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 2, atk: 3, def: 2 });
    const granted = run(s, [grant('test-follower', { swap: true, revive: false })]).state;
    granted.players[0].follower!.statuses = [{ id: 'st-1', sourceId: 'test-follower', sourcePlayer: 'u0', stat: 'atk', amount: 1, remaining: 3, unit: 'chapter' }];
    const swapped = run(granted, [{ op: 'swapFollower', target: self } as Statement]).state;
    const follower = swapped.players[0].follower!;
    // 实例的五份配置原样保留——交换只换 characterId，「不可复活 / 可交换」不被改掉。
    expect([follower.revive, follower.swap]).toEqual([false, true]);
    // 状态留在各自身体上：随从那份状态跟着实例走。
    expect(follower.statuses).toHaveLength(1);
    // 属性跟着新角色走：随从现在拿着玩家原角色（seed-wanderer，maxHp 5 / rec 5 / atk 0）。
    expect(Number(stat(swapped, follower.id, 'maxHp'))).toBe(5);
    expect(stat(swapped, follower.id, 'rec')).toBe(5);
    // 交换后随从倒下：**可交换**的随从即使没勾可复活也不移出——保持倒下的状态（ko 留着、removed 不上）。
    const knocked = run(swapped, [{ op: 'change', stat: 'hp', target: { op: 'literal', value: follower.id }, amount: literal(-99) } as Statement]).state;
    expect(knocked.players[0].follower!.ko).toBe(true);
    expect(knocked.players[0].follower!.removed).toBeUndefined();
    // 倒下的它照旧能被「复活」节点救回。
    const revived = run(knocked, [{ op: 'revive', target: { op: 'literal', value: follower.id }, hp: literal(4) } as Statement]).state;
    expect(revived.players[0].follower!.ko).toBe(false);
    expect(asNumber(revived.players[0].follower!.hp)).toBe(4);
  });

  it('removes the follower on 失去随从 and on KO without 可复活', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8 });
    const granted = run(s, [grant('test-follower', { revive: false })]).state;
    const follower = granted.players[0].follower!;
    // 失去随从：标 removed（徽标隐藏、查询不返回；实例本身还在——日志还按它的 ID 查名字）。
    const lost = run(granted, [{ op: 'loseFollower', target: self } as Statement]).state;
    expect(lost.players[0].follower!.removed).toBe(true);
    expect(unit(lost, follower.id).id).toBe(follower.id);
    expect(followersOf(lost).filter(item => !item.removed)).toHaveLength(0);
    // 没勾可复活的随从被打倒：直接移除。
    const knocked = run(granted, [{ op: 'change', stat: 'hp', target: { op: 'literal', value: follower.id }, amount: literal(-99) } as Statement]).state;
    expect(knocked.players[0].follower!.ko).toBe(true);
    expect(knocked.players[0].follower!.removed).toBe(true);
  });
});

describe('FB-138 follower graph nodes', () => {
  function setup() {
    const catalog = toCatalog(samplePack());
    let state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }], 42);
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-graph', name: '节点测试', scripts: [] };
    const graph = createGraph('event', '使用此卡时', 'onPlay');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const node = (type: string, config: Record<string, unknown> = {}, values: Record<string, Value> = {}) => {
      const n = createNode(type); n.config = { ...nodeDefinitions.find(n => n.type === type)?.config, ...config }; n.values = values; graph.nodes.push(n); return n;
    };
    let edgeCount = 0;
    const edge = (from: GraphNode, fromPort: string, to: GraphNode, toPort: string, kind: 'data' | 'exec' = 'data') => graph.edges.push({ id: `e-${edgeCount++}`, source: from.id, sourcePort: fromPort, target: to.id, targetPort: toPort, kind });
    // 每跑一次都从「上一次的结果」接着跑（节点链要跨节点累积状态），目录里的测试卡照旧现挂。
    const run = (answers: string[] = []) => {
      const compiled = requireCompiledGraph(document, definition);
      state.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect };
      const result = executeEffect(state, { sourceId: definition.id, hook: 'onPlay', context: context(state, 'u0') }, answers, true);
      state = result.state;
      return result;
    };
    return { getState: () => state, definition, graph, node, edge, run };
  }

  it('runs 获得随从 → 随从交换 → 失去随从 through the node path', () => {
    const h = setup();
    character(h.getState(), 'test-follower', '随从小队', { hp: 8, rec: 2 });
    const grant = h.node('action:grantFollower', { battleMode: 'forced', share: true, swap: true }, { target: { $ref: 'player', id: 'u0' }, definition: { $ref: 'character', id: 'test-follower' } });
    h.edge(h.graph.nodes[0], 'next', grant, 'in', 'exec');
    const swap = h.node('action:swapFollower', {}, { target: { $ref: 'player', id: 'u0' } });
    h.edge(grant, 'next', swap, 'in', 'exec');
    const lose = h.node('action:loseFollower', {}, { target: { $ref: 'player', id: 'u0' } });
    h.edge(swap, 'next', lose, 'in', 'exec');
    const result = h.run();
    expect(result.trace.error).toBeUndefined();
    const follower = result.state.players[0].follower!;
    // 获得那一刻复制进实例的五份配置。
    expect([follower.battleMode, follower.share, follower.swap, follower.revive]).toEqual(['forced', true, true, true]);
    // 交换：玩家的角色与随从的角色互换（此刻 follower.characterId 已经是交换后的那一份）。
    expect(result.state.players[0].characterId).toBe('test-follower');
    expect(follower.characterId).toBe('seed-wanderer');
    // 失去：标 removed。
    expect(follower.removed).toBe(true);
  });

  it('runs 获取随从 → 属性修正：查询结果直接喂给单位操作', () => {
    const h = setup();
    character(h.getState(), 'test-follower', '随从小队', { hp: 8 });
    const grant = h.node('action:grantFollower', {}, { target: { $ref: 'player', id: 'u0' }, definition: { $ref: 'character', id: 'test-follower' } });
    h.edge(h.graph.nodes[0], 'next', grant, 'in', 'exec');
    // 查询是纯节点：它不进执行链——「属性修正」那颗从它的结果端口拉值时才求值。
    const change = h.node('action:change', { stat: 'hp' }, { amount: -2 });
    h.edge(grant, 'next', change, 'in', 'exec');
    const query = h.node('getFollower', {}, { target: { $ref: 'player', id: 'u0' } });
    h.edge(query, 'value', change, 'target');
    const result = h.run();
    expect(result.trace.error).toBeUndefined();
    expect(asNumber(result.state.players[0].follower!.hp)).toBe(6);
  });

  it('gives an empty value when the player has no follower (unwrap reports it)', () => {
    const h = setup();
    const query = h.node('getFollower', {}, { target: { $ref: 'player', id: 'u0' } });
    const unwrap = h.node('unwrap', {}, {});
    const capture = h.node('capture', {}, {});
    h.edge(h.graph.nodes[0], 'next', capture, 'in', 'exec');
    h.edge(query, 'value', unwrap, 'value');
    h.edge(unwrap, 'value', capture, 'value');
    const result = h.run();
    expect(result.trace.error).toBeDefined();
  });

  it('excludes removed followers from the query', () => {
    const h = setup();
    character(h.getState(), 'test-follower', '随从小队', { hp: 8 });
    const grant = h.node('action:grantFollower', {}, { target: { $ref: 'player', id: 'u0' }, definition: { $ref: 'character', id: 'test-follower' } });
    h.edge(h.graph.nodes[0], 'next', grant, 'in', 'exec');
    const lose = h.node('action:loseFollower', {}, { target: { $ref: 'player', id: 'u0' } });
    h.edge(grant, 'next', lose, 'in', 'exec');
    const query = h.node('getFollower', {}, { target: { $ref: 'player', id: 'u0' } });
    const unwrap = h.node('unwrap', {}, {});
    const capture = h.node('capture', {}, {});
    h.edge(lose, 'next', capture, 'in', 'exec');
    h.edge(query, 'value', unwrap, 'value');
    h.edge(unwrap, 'value', capture, 'value');
    const result = h.run();
    // 查询给空值 → unwrap 当场报错（整趟失败，状态退回开跑前）。
    expect(result.trace.error).toBeDefined();
  });
});

describe('FB-138 battle substitution', () => {
  const startBattleTask = (s: GameState, attacker: string, target: string) => { s.tasks = [{ type: 'beginBattle', player: attacker, target }]; delete s.pending; return advance(s); };
  const optionalFollower = (s: GameState, owner: number, partial: Record<string, unknown> = {}) => {
    character(s, 'test-follower', '随从小队', { hp: 8 });
    return run(s, [grant('test-follower', { battleMode: 'optional', ...partial })], owner).state;
  };

  it('forced mode puts the follower straight into the battle', () => {
    const s = optionalFollower(game(2), 0, { battleMode: 'forced' });
    const fought = startBattleTask(s, 'u0', 'u1');
    expect(fought.battle!.attacker).toBe(s.players[0].follower!.id);
    expect(fought.battle!.defender).toBe('u1');
  });

  it('optional mode asks the owner and honours the "self" answer', () => {
    const s = optionalFollower(game(2), 0);
    const asked = startBattleTask(s, 'u0', 'u1');
    expect(asked.pending!.kind).toBe('battleSide');
    expect(asked.pending!.actor).toBe('u0');
    expect(asked.pending!.battle).toEqual({ attacker: 'u0', defender: 'u1', side: 'attacker', followerId: s.players[0].follower!.id });
    expect(asked.pending!.options.map(option => option.value)).toEqual(['self', s.players[0].follower!.id]);
    const bySelf = applyCommand(asked, 'u0', { id: 'c-self', choiceId: asked.pending!.id, value: 'self' });
    expect(bySelf.battle!.attacker).toBe('u0');
  });

  it('optional mode: the follower answer puts it in, and CPU picks the follower', () => {
    const s = optionalFollower(game(2), 0);
    const asked = startBattleTask(s, 'u0', 'u1');
    const withFollower = applyCommand(asked, 'u0', { id: 'c-follower', choiceId: asked.pending!.id, value: s.players[0].follower!.id });
    expect(withFollower.battle!.attacker).toBe(s.players[0].follower!.id);
    // CPU 的固定档：可选代替一律选随从。
    const cpu = optionalFollower(game(2, 43), 0);
    cpu.players[0].cpu = true;
    const cpuAsked = startBattleTask(cpu, 'u0', 'u1');
    expect(cpuAsked.pending!.kind).toBe('battleSide');
    expect(cpuCommand(cpuAsked)?.value).toBe(cpu.players[0].follower!.id);
  });

  it('scope checkboxes: 全不勾＝任何战斗都算；只勾一边＝只顶那一边', () => {
    // 只勾防守：u0 当防守方才替战。
    const defOnly = optionalFollower(game(2), 0, { battleMode: 'forced', scopeAtk: false });
    expect(startBattleTask(defOnly, 'u0', 'u1').battle!.attacker).toBe('u0');
    expect(startBattleTask(defOnly, 'u1', 'u0').battle!.defender).toBe(defOnly.players[0].follower!.id);
    // 只勾进攻：u0 当进攻方才替战。
    const atkOnly = optionalFollower(game(2), 0, { battleMode: 'forced', scopeDef: false });
    expect(startBattleTask(atkOnly, 'u0', 'u1').battle!.attacker).toBe(atkOnly.players[0].follower!.id);
    expect(startBattleTask(atkOnly, 'u1', 'u0').battle!.defender).toBe('u0');
  });

  it('a KO or removed follower never substitutes', () => {
    const s = optionalFollower(game(2), 0, { battleMode: 'forced' });
    s.players[0].follower!.ko = true;
    expect(startBattleTask(s, 'u0', 'u1').battle!.attacker).toBe('u0');
    const removed = optionalFollower(game(2), 0, { battleMode: 'forced' });
    removed.players[0].follower!.removed = true;
    expect(startBattleTask(removed, 'u0', 'u1').battle!.attacker).toBe('u0');
  });

  it('shared hand: the follower picks battle cards from the owner hand, keyed to its own side', () => {
    const s = optionalFollower(game(2), 0, { battleMode: 'forced', share: true });
    // 一张「可以在战斗中使用」的卡放进主人手牌（候选列表按主人判星 / 等级 / 用卡限制）。
    s.catalog.cards['test-battle-card'] = { ...s.catalog.cards['seed-pocket'], id: 'test-battle-card', name: '测试战斗卡', cardType: 'boost', cost: 0, level: 1, battleUsable: true, scripts: [] };
    s.players[0].hand = [{ uid: 'test-card-1', definitionId: 'test-battle-card' }, { uid: 'test-card-2', definitionId: 'test-battle-card' }];
    s.players[0].stars = 20;
    const fought = startBattleTask(s, 'u0', 'u1');
    // 随从那一边的选卡 pending：actor 是随从实例 ID，选项来自主人的手牌。
    expect(fought.pending!.kind).toBe('battleCard');
    expect(fought.pending!.actor).toBe(s.players[0].follower!.id);
    expect(fought.pending!.options.some(option => option.value === 'test-card-1')).toBe(true);
    // 主人那一席提交（关卡按主人对）：选择记在随从那一边的 ID 上。
    const answered = applyCommand(fought, 'u0', { id: 'c-card', choiceId: fought.pending!.id, value: 'test-card-1' });
    expect(answered.battle!.choices[s.players[0].follower!.id]).toBe('test-card-1');
  });

  it('accepts the raw follower actor as the submitting seat (the sandbox submits pending.actor directly)', () => {
    // 真人 2026-12-14 复验报的这条：沙盒的 choose() 把 `pending.actor`（随从实例 ID）原样交给
    // applyCommand，关卡以前只认主人那一席，于是随从替战的选卡当场「已失效」。现在两种提交者都认。
    const s = optionalFollower(game(2), 0, { battleMode: 'forced', share: true });
    const fought = startBattleTask(s, 'u0', 'u1');
    expect(fought.pending!.kind).toBe('battleCard');
    expect(fought.pending!.actor).toBe(s.players[0].follower!.id);
    const raw = applyCommand(fought, fought.pending!.actor, { id: 'c-raw', choiceId: fought.pending!.id, value: 'skip' });
    expect(raw.battle!.choices[s.players[0].follower!.id]).toBeNull();
    // 别人提交照旧被拦。
    expect(() => applyCommand(fought, 'u1', { id: 'c-other', choiceId: fought.pending!.id, value: 'skip' })).toThrow();
  });

  it('unshared hand: the follower does not pick battle cards (same as wild monsters)', () => {
    const s = optionalFollower(game(2), 0, { battleMode: 'forced' }); // share 缺省 false
    const fought = startBattleTask(s, 'u0', 'u1');
    expect(fought.battle!.choices[s.players[0].follower!.id]).toBeNull();
  });

  it('hands the battle to the follower: attack and defense roll on the follower side', () => {
    const s = optionalFollower(game(2), 0, { battleMode: 'forced', share: true });
    s.players[1].hp = 20;
    const fought = startBattleTask(s, 'u0', 'u1');
    // 把这场跑到「随从那一边的防御选择」出现为止（两边的选卡都跳过、对手那边的防御随便应）。
    let step = fought;
    let followerDefense = false;
    const followerId = s.players[0].follower!.id;
    for (let guard = 0; guard < 24 && step.battle && !followerDefense; guard++) {
      if (!step.pending) { step = advance(step); continue; }
      const pending = step.pending;
      if (pending.kind === 'battleCard') {
        const seat = pending.actor === followerId ? 'u0' : pending.actor;
        step = applyCommand(step, seat, { id: `c-${step.revision}`, choiceId: pending.id, value: 'skip' });
      } else if (pending.kind === 'defense' && pending.actor === followerId) {
        followerDefense = true;
      } else {
        step = applyCommand(step, pending.actor, { id: `c-${step.revision}`, choiceId: pending.id, value: 'def' });
      }
    }
    expect(followerDefense).toBe(true);
    expect(step.pending!.actor).toBe(followerId);
    expect(step.battle!.currentDefender).toBe(followerId);
    // 防御掷骰落在随从身上——应一次确认不报错（这回合打完战斗可能就收场了）。
    applyCommand(step, 'u0', { id: 'c-def', choiceId: step.pending!.id, value: 'def' });
  });
});

describe('FB-138 follower recovery and lifecycle', () => {
  it('revives at the owner turn start automatically when 可复活 is on', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 1 }); // 目标 1 → 必成
    const granted = run(s, [grant('test-follower')]).state;
    const follower = granted.players[0].follower!;
    damageHp(granted, follower.id, 99, 'u0', [] as HookEvent[], false);
    expect(follower.ko).toBe(true);
    expect(follower.removed).toBeUndefined();
    // 主人的回合开始：随从没弹出选择、走引擎自己掷——成功满血。
    granted.tasks = [{ type: 'turnStart' }];
    const afterTurn = advance(granted);
    expect(afterTurn.players[0].follower!.ko).toBe(false);
    expect(asNumber(afterTurn.players[0].follower!.hp)).toBe(Number(stat(afterTurn, follower.id, 'maxHp')));
  });

  it('keeps the follower down and lowers its recovery target on a failed roll', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 6 }); // 目标 6 → 只有掷到 6 才成
    const granted = run(s, [grant('test-follower')]).state;
    const follower = granted.players[0].follower!;
    damageHp(granted, follower.id, 99, 'u0', [] as HookEvent[], false);
    granted.tasks = [{ type: 'turnStart' }];
    const afterTurn = advance(granted);
    const now = afterTurn.players[0].follower!;
    if (!now.ko) {
      // 掷成了：满血、恢复目标照旧。
      expect(asNumber(now.hp)).toBe(Number(stat(afterTurn, now.id, 'maxHp')));
      expect(asNumber(now.recovery)).toBe(6);
    } else {
      // 没掷成：恢复目标 −1，下回合再试。
      expect(asNumber(now.recovery)).toBe(5);
    }
  });

  it('never revives when 可复活 is off — the KO removes it', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 1 });
    const granted = run(s, [grant('test-follower', { revive: false })]).state;
    const follower = granted.players[0].follower!;
    damageHp(granted, follower.id, 99, 'u0', [] as HookEvent[], false);
    expect(follower.ko).toBe(true);
    expect(follower.removed).toBe(true);
    granted.tasks = [{ type: 'turnStart' }];
    const afterTurn = advance(granted);
    // 移除的那位不参与自动恢复。
    expect(afterTurn.players[0].follower!.removed).toBe(true);
  });

  it('cleans removed followers at the next chapter', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8 });
    const granted = run(s, [grant('test-follower')]).state;
    const lost = run(granted, [{ op: 'loseFollower', target: self } as Statement]).state;
    expect(lost.players[0].follower!.removed).toBe(true);
    lost.tasks = [{ type: 'nextChapter' }];
    const afterChapter = advance(lost);
    expect(afterChapter.players[0].follower).toBeUndefined();
  });

  it('the script revive node brings a removed follower back and clears removed', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8, rec: 1 });
    const granted = run(s, [grant('test-follower', { revive: false })]).state;
    const follower = granted.players[0].follower!;
    damageHp(granted, follower.id, 99, 'u0', [] as HookEvent[], false);
    expect(follower.removed).toBe(true);
    const revived = run(granted, [{ op: 'revive', target: { op: 'literal', value: follower.id }, hp: literal(4) } as Statement]).state;
    expect(revived.players[0].follower!.ko).toBe(false);
    expect(revived.players[0].follower!.removed).toBe(false);
    expect(asNumber(revived.players[0].follower!.hp)).toBe(4);
  });
});

describe('FB-138 follower views', () => {
  it('sends the follower with live combat display, and marks removed ones', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8 });
    const granted = run(s, [grant('test-follower')]).state;
    const view = getPlayerView(granted, 'u0');
    expect(view.players[0].follower?.characterId).toBe('test-follower');
    expect(view.players[0].follower?.combat).toBeDefined();
    expect(asNumber(view.players[0].follower!.combat!.maxHp)).toBe(Number(stat(granted, view.players[0].follower!.id, 'maxHp')));
    // 被移除的随从：视图里那份标着 removed（界面按它隐藏）。
    const lost = run(granted, [{ op: 'loseFollower', target: self } as Statement]).state;
    expect(getPlayerView(lost, 'u0').players[0].follower?.removed).toBe(true);
  });

  it('hands resolve to the owner: shared hand, owner lookup and unit resolution', () => {
    const s = game(1);
    character(s, 'test-follower', '随从小队', { hp: 8 });
    const granted = run(s, [grant('test-follower')]).state;
    const follower = granted.players[0].follower!;
    expect(handHolder(granted, follower.id)?.id).toBe('u0');
    expect(handHolder(granted, 'u0')?.id).toBe('u0');
    expect(followerOwnerById(granted, follower.id)?.id).toBe('u0');
    expect(unit(granted, follower.id)).toBe(follower);
    // 随从没有星星：stat 读出来按 0。
    expect(stat(granted, follower.id, 'stars')).toBe(0);
    // 「获取随从」那条查询的判据（lookupObject 的 follower 分支）。
    expect(lookupObject(granted, 'follower', follower.id, context(granted, 'u0'))).toBeDefined();
  });
});

describe('follower character active effects', () => {
  function activeState(activeType: 'normal' | 'battle' = 'battle'): GameState {
    const s = game(2);
    (s.catalog.actives ??= {})['follower-probe'] = {
      id: 'follower-probe', kind: 'active', name: '随从探针', description: '', author: 'a', revision: 1,
      scripts: [{ event: 'onPlay', body: [{ op: 'log', text: '随从主动已执行' }] }],
      activeType, level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn',
    } as never;
    character(s, 'test-follower', '携带主动的随从', { activeIds: ['follower-probe'] });
    return s;
  }
  function grantedActiveState(activeType: 'normal' | 'battle' = 'battle'): GameState {
    return run(activeState(activeType), [grant('test-follower', { battleMode: 'forced' })]).state;
  }

  it('grants the follower character actives and carries them in the owner view', () => {
    const state = grantedActiveState();
    const follower = state.players[0].follower!;
    const inst = state.actives?.find(active => active.owner === follower.id);
    expect(inst).toMatchObject({ definitionId: 'follower-probe', owner: follower.id, source: { kind: 'character', sourceId: 'test-follower' } });
    const view = getPlayerView(state, 'u0');
    expect(view.players[0].actives?.some(active => active.id === inst?.id)).toBe(true);
  });

  it('lets a non-shared follower use its battle active and run the corresponding onPlay', () => {
    const state = grantedActiveState('battle');
    state.tasks = [{ type: 'beginBattle', player: 'u0', target: 'u1' }];
    delete state.pending;
    const fought = advance(state);
    expect(fought.pending?.kind).toBe('battleCard');
    const option = fought.pending!.options.find(item => item.value.startsWith('active:'));
    expect(option).toBeDefined();
    let step = applyCommand(fought, 'u0', { id: 'follower-active', choiceId: fought.pending!.id, value: option!.value });
    // 另一方的战斗卡选择先跳过，才会到 revealCards 结算这份主动效果。
    for (let guard = 0; guard < 4 && step.pending?.kind === 'battleCard'; guard++) {
      const pending = step.pending;
      step = applyCommand(step, pending.actor, { id: `follower-skip-${guard}`, choiceId: pending.id, value: 'skip' });
    }
    expect(step.events.some(event => event.text === '随从主动已执行')).toBe(true);
    const inst = step.actives?.find(active => active.id === option!.value.slice(7));
    expect(inst?.uses).toBe(2);
  });

  it('lets the owner use a normal follower active during standby', () => {
    const state = grantedActiveState('normal');
    const follower = state.players[0].follower!;
    const inst = state.actives!.find(active => active.owner === follower.id)!;
    state.pending = { id: 'standby-follower-active', actor: 'u0', kind: 'standby', label: '待机选择', options: [{ value: 'move', label: '移动' }, { value: `active:${inst.id}`, label: '随从探针' }] };
    const result = applyCommand(state, 'u0', { id: 'standby-follower-active-command', choiceId: state.pending.id, value: `active:${inst.id}` });
    expect(result.events.some(event => event.text === '随从主动已执行')).toBe(true);
    expect(result.actives?.find(active => active.id === inst.id)?.uses).toBe(2);
  });
});
