import { describe, expect, it } from 'vitest';
import { validatePack, mergePack } from '../src/shared/content';
import { createGame, getPlayerView } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { context, grantActive, refreshGiftActives, tickActives } from '../src/engine/helpers';
import { previewActiveInstance } from '../src/shared/active';
import { defaultDeck, literal, samplePack, toCatalog, self } from '../src/shared/sample';
import { ref } from '../src/engine/graphObjects';
import { createGraph, createNode, type EffectGraphDocument } from '../src/shared/graph/types';
import { nodeDefinitions } from '../src/shared/graph/registry';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import type { CardDefinition, CharacterDefinition, ContentPack, GameState, Statement, Value } from '../src/shared/types';

function activeDef(id: string, extra: Record<string, unknown> = {}) {
  return { id, kind: 'active', name: id, description: 'd', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn', ...extra };
}
function packWith(defs: unknown[]) { return { format: 'orange-forge', version: 11, name: 't', definitions: defs } as ContentPack; }

describe('active content', () => {
  it('accepts standalone active and character attach ≤3', () => {
    const char = { id: 'c1', kind: 'character', name: 'C', description: '', author: 'a', revision: 1, scripts: [], role: 'player', hp: 10, atk: 1, def: 1, evd: 1, rec: 1, activeIds: ['a1'] };
    expect(() => validatePack(packWith([activeDef('a1'), char]))).not.toThrow();
  });
  it('rejects >3 attach and gift-only host rule', () => {
    const char = { id: 'c1', kind: 'character', name: 'C', description: '', author: 'a', revision: 1, scripts: [], role: 'player', hp: 10, atk: 1, def: 1, evd: 1, rec: 1, activeIds: ['a1', 'a2', 'a3', 'a4'] };
    expect(() => validatePack(packWith([activeDef('a1'), activeDef('a2'), activeDef('a3'), activeDef('a4'), char]))).toThrow();
  });
  // DEV-242：工坊保存只送当前这一件，被引的主动效果在作品库里——「引用的主动效果不存在」
  // 得按目录判（validateReferences），不能拿单包里的 actives 当全集（否则附加一件就保存报错）。
  it('resolves attached actives against the library, not the single saved work', () => {
    const catalog = toCatalog(packWith([activeDef('a1')]));
    const wild = { id: 'w1', kind: 'character', name: 'W', description: '', author: 'a', revision: 1, scripts: [], role: 'wild', hp: 10, atk: 1, def: 1, evd: 1, rec: 1, activeIds: ['a1'] };
    expect(() => mergePack(catalog, packWith([wild]), true)).not.toThrow();
    expect(() => validatePack(packWith([wild]))).not.toThrow();
    const dangling = { ...wild, activeIds: ['nope'] };
    expect(() => mergePack(catalog, packWith([dangling]), true)).toThrow(/不存在/);
  });
  // DEV-241：主动效果实例／定义的引用值要能在作品里存下来（$ref 白名单漏了这两档时，
  // 「使用主动效果」那颗的接线连编译都过不了）。
  it('stores active references in script expressions and packs', () => {
    const pack = packWith([activeDef('a1'), { ...activeDef('a2'), scripts: [{ event: 'onPlay', body: [{ op: 'set', name: 'picked', value: { op: 'literal', value: { $ref: 'activeDefinition', id: 'a1' } } }] }] }]);
    expect(() => validatePack(pack)).not.toThrow();
  });
});

describe('active engine', () => {
  it('grants character actives and ticks cooldown numerically', () => {
    const pack = samplePack();
    const catalog = toCatalog(pack);
    const mapId = Object.keys(catalog.maps)[0];
    const charId = Object.values(catalog.characters).find(c => c.role === 'player')!.id;
    (catalog.actives ??= {})['a1'] = { id: 'a1', kind: 'active', name: 'a1', description: '', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 2, cooldownUnit: 'turn' } as never;
    const s = createGame(catalog, mapId, [{ id: 'p1', name: 'P', characterId: charId, deck: defaultDeck(catalog) }], 1);
    const inst = grantActive(s, 'p1', s.catalog.actives!['a1'], { kind: 'character', sourceId: charId });
    inst.uses = 1; inst.cooldownRemaining = 1;
    tickActives(s, 'turn');
    expect(inst.uses).toBe(2);
    expect(typeof inst.cooldownRemaining).toBe('number');
  });
});

// DEV-241：「使用主动效果」节点的运行时——这份 onPlay 必须真的落在当前状态上
// （原先递归 executeEffect 把结果丢掉，主动效果自己的效果当场蒸发），次数与冷却照扣。
describe('active useActive node', () => {
  function setup() {
    const catalog = toCatalog(samplePack());
    const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }], 42);
    (state.catalog.actives ??= {})['probe-a'] = {
      id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1,
      scripts: [{ event: 'onPlay', body: [{ op: 'change', target: self, stat: 'stars', amount: { op: 'literal', value: 5 } }] }],
      activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn',
    } as never;
    const inst = grantActive(state, 'u0', state.catalog.actives['probe-a'], { kind: 'character', sourceId: 'seed-wanderer' });
    const definition: CardDefinition = { ...catalog.cards['seed-pocket'], id: 'test-graph', name: '节点测试', scripts: [] };
    const graph = createGraph('event', '使用此卡时', 'onPlay');
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const node = (type: string, values: Record<string, Value> = {}) => { const n = createNode(type); n.config = { ...nodeDefinitions.find(n => n.type === type)?.config }; n.values = values; graph.nodes.push(n); return n; };
    const run = (answers: string[] = [], actor = 'u0') => {
      const compiled = requireCompiledGraph(document, definition);
      state.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect };
      return executeEffect(state, { sourceId: definition.id, hook: 'onPlay', context: context(state, actor) }, answers, true);
    };
    return { state, definition, graph, document, node, run, inst };
  }
  it('applies the active onPlay when run directly (control)', () => {
    const s = setup();
    const before = Number(s.state.players[0].stars);
    const result = executeEffect(s.state, { sourceId: 'probe-a', hook: 'onPlay', context: context(s.state, 'u0'), activeInstanceId: s.inst.id }, [], true);
    expect(result.trace.error).toBeUndefined();
    expect(Number(result.state.players[0].stars)).toBe(before + 5);
  });
  // DEV-244：主动效果一被使用就先报一条「使用横幅」演出（activeUse），排在 onPlay 结算之前。
  it('emits an active-use banner presentation when the active runs (DEV-244)', () => {
    const s = setup();
    const result = executeEffect(s.state, { sourceId: 'probe-a', hook: 'onPlay', context: context(s.state, 'u0'), activeInstanceId: s.inst.id }, [], true);
    const cue = result.state.events.find(event => event.presentation?.type === 'activeUse');
    expect(cue).toBeDefined();
    expect(cue?.presentation).toMatchObject({ type: 'activeUse', actor: 'u0', name: '探针' });
  });
  it('applies the active onPlay effect and decrements uses from a graph node', () => {
    const s = setup();
    const use = s.node('action:useActive', { active: { $ref: 'active', id: s.inst.id } });
    s.document.graphs[0].edges.push({ id: 'e-0', source: s.graph.nodes[0].id, sourcePort: 'next', target: use.id, targetPort: 'in', kind: 'exec' });
    const before = Number(s.state.players[0].stars);
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(Number(result.state.players[0].stars)).toBe(before + 5);
    const inst = result.state.actives!.find(a => a.id === s.inst.id)!;
    expect(inst.uses).toBe(2);
    expect(inst.cooldownRemaining).toBe(1);
  });
  it('refuses an instance owned by someone else', () => {
    const s = setup();
    const use = s.node('action:useActive', { active: { $ref: 'active', id: s.inst.id } });
    s.document.graphs[0].edges.push({ id: 'e-0', source: s.graph.nodes[0].id, sourcePort: 'next', target: use.id, targetPort: 'in', kind: 'exec' });
    s.state.actives![0].owner = 'someone-else';
    const before = Number(s.state.players[0].stars);
    const result = s.run();
    expect(result.trace.error).toBeUndefined();
    expect(Number(result.state.players[0].stars)).toBe(before);
  });
  it('allows the useActive node when self is a follower', () => {
    const s = setup();
    const follower = { id: 'follower-node', characterId: 'seed-wild', hp: 8, statuses: [], ko: false, recovery: 2, battleMode: 'forced', scopeDef: true, scopeAtk: true, share: false, swap: false, revive: true };
    s.state.players[0].follower = follower as never;
    (s.state.catalog.actives ??= {})['follower-node-active'] = {
      id: 'follower-node-active', kind: 'active', name: '随从节点探针', description: '', author: 'a', revision: 1,
      scripts: [{ event: 'onPlay', body: [{ op: 'change', target: literal('u0'), stat: 'stars', amount: { op: 'literal', value: 5 } }] }],
      activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn',
    } as never;
    const inst = grantActive(s.state, follower.id, s.state.catalog.actives['follower-node-active'], { kind: 'character', sourceId: follower.characterId });
    const use = s.node('action:useActive', { active: { $ref: 'active', id: inst.id } });
    s.document.graphs[0].edges.push({ id: 'e-follower', source: s.graph.nodes[0].id, sourcePort: 'next', target: use.id, targetPort: 'in', kind: 'exec' });
    const before = Number(s.state.players[0].stars);
    const result = s.run([], follower.id);
    expect(result.trace.error).toBeUndefined();
    expect(Number(result.state.players[0].stars)).toBe(before + 5);
    expect(result.state.actives!.find(active => active.id === inst.id)?.uses).toBe(2);
  });
});

// DEV-245：礼物卡的主动效果——沙盒把礼物卡直接塞进手牌（不走抽牌）后，startScene 里那次
// refreshGiftActives 要把它附加的主动效果发出来，视图里也带着（手牌栏才排得出来）。
describe('gift card actives in the sandbox (DEV-245)', () => {
  it('grants a gift card\'s actives when it is placed in hand and refreshed, and the view carries them', () => {
    const catalog = toCatalog(samplePack());
    (catalog.actives ??= {})['probe-a'] = { id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' } as never;
    catalog.cards['probe-gift'] = { id: 'probe-gift', kind: 'card', name: '探针礼物', description: '', author: 'a', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], activeIds: ['probe-a'] } as never;
    const mapId = Object.keys(catalog.maps)[0];
    const charId = Object.values(catalog.characters).find(c => c.role === 'player')!.id;
    const state = createGame(catalog, mapId, [{ id: 'u0', name: '玩家', characterId: charId, deck: defaultDeck(catalog, ['probe-gift']) }], 42);
    // 沙盒把礼物卡直接塞进手牌（不走抽牌），再按当前手牌重刷——这正是 startScene 里做的那一步。
    state.players[0].hand = [{ uid: 'sandbox-card', definitionId: 'probe-gift', generated: true }];
    refreshGiftActives(state, 'u0');
    expect(state.actives?.filter(a => a.definitionId === 'probe-a' && a.owner === 'u0')).toHaveLength(1);
    const view = getPlayerView(state, 'u0');
    const me = view.players.find(p => p.id === 'u0')!;
    expect(me.actives?.some(a => a.definitionId === 'probe-a')).toBe(true);
  });
});

// DEV-246：礼物卡的主动效果「跟着卡走」——实例的存在与归属绑在卡实例上：转到别席跟过去、
// 打出／弃掉即删（不再滞留等下一次刷新）、视图按「这张卡在我手里」判（不再单看 owner）。
describe('gift card actives follow the card (DEV-246)', () => {
  function giftState() {
    const catalog = toCatalog(samplePack());
    (catalog.actives ??= {})['probe-a'] = { id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' } as never;
    catalog.cards['probe-gift'] = { id: 'probe-gift', kind: 'card', name: '探针礼物', description: '', author: 'a', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], activeIds: ['probe-a'] } as never;
    const mapId = Object.keys(catalog.maps)[0];
    const charId = Object.values(catalog.characters).find(c => c.role === 'player')!.id;
    const state = createGame(catalog, mapId, [
      { id: 'u0', name: '玩家0', characterId: charId, deck: defaultDeck(catalog, ['probe-gift']) },
      { id: 'u1', name: '玩家1', characterId: charId, deck: defaultDeck(catalog) },
    ], 42);
    state.players[0].hand = [{ uid: 'g1', definitionId: 'probe-gift', generated: true }];
    refreshGiftActives(state, 'u0');
    return state;
  }
  const activesOf = (s: GameState, uid: string) => (s.actives ?? []).filter(a => a.source.sourceUid === uid);
  const viewActives = (s: GameState, viewer: string) => getPlayerView(s, viewer).players.find(p => p.id === viewer)!.actives ?? [];

  it('drops the actives immediately when the gift card is played', () => {
    const state = giftState();
    expect(activesOf(state, 'g1')).toHaveLength(1);
    // 把这张礼物卡当「打出的卡」跑一遍出牌结算（discard: true → 离开手牌 → 实例跟着删，不再滞留）。
    const result = executeEffect(state, { sourceId: 'probe-gift', hook: 'onPlay', context: context(state, 'u0'), cardUid: 'g1', discard: true }, [], true);
    expect(result.trace.error).toBeUndefined();
    expect(activesOf(result.state, 'g1')).toHaveLength(0);
    expect(viewActives(result.state, 'u0')).toHaveLength(0);
  });

  it('shows the actives for whoever holds the card, not the stale owner', () => {
    const state = giftState();
    // 模拟「转移没刷」的滞留：owner 还挂在 u0，卡却到了 u1 手里（这一笔不刷）。
    state.players[0].hand = [];
    state.players[1].hand = [{ uid: 'g1', definitionId: 'probe-gift', generated: true }];
    expect(viewActives(state, 'u0')).toHaveLength(0);
    expect(viewActives(state, 'u1')).toHaveLength(1);
  });

  it('transfers the gift card and its actives follow to the recipient', () => {
    const state = giftState();
    // 旧式「转移卡片」语句：g1 从 u0 转给 u1——实例 owner 跟到收件人，视图也跟着换边。
    state.catalog.cards['transfer-test'] = { ...state.catalog.cards['seed-pocket'], id: 'transfer-test', name: '转移', cost: 0, scripts: [{ event: 'onPlay', body: [{ op: 'transferCard', target: literal('u1'), card: literal('g1') }] }] } as never;
    const result = executeEffect(state, { sourceId: 'transfer-test', hook: 'onPlay', context: context(state, 'u0') }, [], true);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[1].hand.some(c => c.uid === 'g1')).toBe(true);
    expect(activesOf(result.state, 'g1')[0]?.owner).toBe('u1');
    expect(viewActives(result.state, 'u0')).toHaveLength(0);
    expect(viewActives(result.state, 'u1')).toHaveLength(1);
  });

  it('grants the actives when an effect adds a gift card from the deck to hand (DEV-246)', () => {
    const state = giftState();
    // 卡组顶摆一张礼物卡，用「将卡组卡片加入手牌」节点把它拉进 u0 的手——实例跟着发出来。
    state.deck.unshift({ uid: 'g2', definitionId: 'probe-gift' });
    state.catalog.cards['deck-test'] = { ...state.catalog.cards['seed-pocket'], id: 'deck-test', name: '拉牌', cost: 0, scripts: [{ event: 'onPlay', body: [{ op: 'deckToHand', target: literal('u0'), cards: { op: 'literal', value: [ref('card', 'g2')] } }] }] } as never;
    const result = executeEffect(state, { sourceId: 'deck-test', hook: 'onPlay', context: context(state, 'u0') }, [], true);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].hand.some(c => c.uid === 'g2')).toBe(true);
    expect(activesOf(result.state, 'g2')).toHaveLength(1);
    expect(viewActives(result.state, 'u0')).toHaveLength(2);
  });

  it('grants the actives when an effect generates a gift card into hand (DEV-246)', () => {
    const state = giftState();
    // 对照：「生成卡片」那条进手途径本来就刷——生成的那张礼物卡也带着自己的主动效果。
    state.catalog.cards['gen-test'] = { ...state.catalog.cards['seed-pocket'], id: 'gen-test', name: '生成', cost: 0, scripts: [{ event: 'onPlay', body: [{ op: 'giveCard', target: literal('u0'), cardId: 'probe-gift' }] }] } as never;
    const result = executeEffect(state, { sourceId: 'gen-test', hook: 'onPlay', context: context(state, 'u0') }, [], true);
    expect(result.trace.error).toBeUndefined();
    const generated = result.state.players[0].hand.find(c => c.definitionId === 'probe-gift' && c.uid !== 'g1');
    expect(generated).toBeDefined();
    expect(activesOf(result.state, generated!.uid)).toHaveLength(1);
  });
});

// DEV-247：工坊「主动效果卡面预览」那份合成实例——照 grantActive 的口径（满次数、起始冷却、可用），
// 预览才会和对局里刚发出的那颗同一副面孔：次数不亮「不可用」、满次数时冷却行不显示。
describe('active preview instance (DEV-247)', () => {
  it('mirrors a freshly granted instance for finite and infinite uses', () => {
    const finite = previewActiveInstance(activeDef('a1', { maxUses: 3, cooldownAmount: 2 }) as never);
    expect(finite.definitionId).toBe('a1');
    expect(finite.uses).toBe(3);
    expect(finite.cooldownRemaining).toBe(2);
    expect(finite.usable).toBe(true);
    const infinite = previewActiveInstance(activeDef('a2', { maxUses: 'infinite', cooldownAmount: 'infinite' }) as never);
    expect(infinite.uses).toBe(1);
    expect(infinite.cooldownRemaining).toBe(1);
  });
});

// DEV-249（真人 2026-12-25）：用主动效果获得随从时不弹弹窗。根因两处——
// ① `presentationOrigin` 不认 catalog.actives（主动效果也是一类可署名来源），来源标签解析为空；
// ② 随从获得／交换／失去那三条演出押在来源标签上（`...(origin && { presentation })`），标签一空整条不弹。
// 修复：presentationOrigin 补上主动效果一档；那三条改成署名可选（与卡片移交／储备／弹窗提示同一档）。
describe('follower popup from an active effect (DEV-249)', () => {
  function followerState(): GameState {
    const catalog = toCatalog(samplePack());
    const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }], 42);
    state.catalog.characters['test-follower'] = { ...state.catalog.characters['seed-wild'], id: 'test-follower', name: '随从小队', role: 'follower', hp: 8, atk: 1, def: 1, evd: 0, rec: 2, stars: undefined, scripts: [] } as CharacterDefinition;
    return state;
  }
  const grantBody: Statement[] = [{ op: 'grantFollower', target: self, characterId: 'test-follower' }];

  it('pops the follower cue when an active effect grants a follower, labelled with the active', () => {
    const s = followerState();
    (s.catalog.actives ??= {})['probe-a'] = { id: 'probe-a', kind: 'active', name: '探针', description: '', author: 'a', revision: 1, scripts: [{ event: 'onPlay', body: grantBody }], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' } as never;
    const inst = grantActive(s, 'u0', s.catalog.actives['probe-a'], { kind: 'character', sourceId: 'seed-wanderer' });
    const result = executeEffect(s, { sourceId: 'probe-a', hook: 'onPlay', context: context(s, 'u0'), activeInstanceId: inst.id }, [], true);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players[0].follower).toBeDefined();
    const cue = result.state.events.find(event => event.presentation?.type === 'follower');
    expect(cue?.presentation).toMatchObject({ type: 'follower', actor: result.state.players[0].follower!.id, action: 'gain', name: '随从小队', source: '主动效果「探针」' });
  });

  it('keeps popping the follower cue from a card source with its own label (control)', () => {
    const s = followerState();
    s.catalog.cards['test-effect'] = { ...s.catalog.cards['seed-pocket'], id: 'test-effect', name: '测试效果', cost: 0, scripts: [{ event: 'onPlay', body: grantBody }] };
    const result = executeEffect(s, { sourceId: 'test-effect', hook: 'onPlay', context: context(s, 'u0') }, [], true);
    expect(result.trace.error).toBeUndefined();
    const cue = result.state.events.find(event => event.presentation?.type === 'follower');
    expect(cue?.presentation).toMatchObject({ type: 'follower', action: 'gain', name: '随从小队', source: '卡片「测试效果」' });
  });
});
