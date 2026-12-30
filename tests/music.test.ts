import { describe, expect, it } from 'vitest';
import { musicKey, musicSchema, parseMusic, type Music } from '../src/shared/music';
import { assignable, createGraph, createNode, t, valueType, type EffectGraphDocument } from '../src/shared/graph/types';
import { requireCompiledGraph, validValue } from '../src/shared/graph/compiler';
import { nodePlacementProblems } from '../src/shared/graph/placement';
import { nodeDefinitions } from '../src/shared/graph/registry';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import type { CardDefinition, ReserveDefinition } from '../src/shared/types';
import { advance, createGame, getPlayerView } from '../src/engine/game';
import { context, drawCards, log, type HookEvent } from '../src/engine/helpers';
import { grantReserve } from '../src/engine/reserves';
import { objectProperty, ref } from '../src/engine/graphObjects';
import { executeEffect } from '../src/engine/effects';
import { validatePack, encodePack, decodePack } from '../src/shared/content';
import { playbackSteps } from '../src/components/playbackSteps';
import { capturePresentation } from '../src/shared/presentationState';
import { enqueuePresentation } from '../src/components/presentationQueue';
import { normalizeMatchSettings } from '../src/shared/matchSettings';

const mapMusic: Music = { source: 'direct', url: 'https://media.example.test/map.mp3?signature=abc' };
const roleMusic: Music = { source: 'youtube', url: 'https://youtu.be/M7lc1UVf-VE' };
function scene() {
  const catalog = toCatalog(samplePack()); catalog.maps['seed-orbit'].music = mapMusic;
  catalog.characters['seed-wanderer'].music = roleMusic;
  const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: 'P0', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }], 42, 'music-test', true);
  state.pending = undefined; state.tasks = [];
  return state;
}
function upgrade(s = scene(), stars = 100) {
  const p = s.players[0]; p.stars = stars; p.position = p.home;
  s.pending = undefined; s.tasks = [{ type: 'panel', player: p.id }];
  return advance(s);
}
describe('music sources and content', () => {
  it.each([
    mapMusic, roleMusic,
    { source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' },
    { source: 'bilibili', url: 'https://www.bilibili.com/video/BV1B7411m7LV' },
    { source: 'spotify', url: 'https://open.spotify.com/intl-zh/track/0Lr4kGOYn9l83EjuK6cZFQ?si=abc' },
    { source: 'netease', url: 'https://music.163.com/#/song?id=347230' },
    { source: 'netease', url: 'https://music.163.com/#/program?id=2518062432' },
    { source: 'netease', url: 'https://music.163.com/dj?id=2066769326' },
    { source: 'bilibili', url: 'https://www.bilibili.com/video/BV1B7411m7LV?p=2' },
  ] as Music[])('accepts and normalizes $source without network access', music => {
    expect(musicSchema.safeParse(music).success).toBe(true);
    expect(parseMusic(music).key).toContain(`${music.source}:`);
  });
  it('uses resource identity and preserves direct signatures', () => {
    expect(musicKey(roleMusic)).toBe(musicKey({ source: 'youtube', url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=42' }));
    expect(parseMusic(mapMusic).url).toBe(mapMusic.url);
    expect(musicKey({ source: 'netease', url: 'https://music.163.com/song?id=347230' })).toBe(musicKey({ source: 'netease', url: 'https://music.163.com/#/song?id=347230' }));
  });
  it('keeps podcast and video page identities distinct and normalizes equivalent links', () => {
    const netease = (url: string) => musicKey({ source: 'netease', url });
    const bili = (url: string) => musicKey({ source: 'bilibili', url });
    const video = 'https://www.bilibili.com/video/BV1B7411m7LV';
    expect(netease('https://music.163.com/#/program?id=123')).toBe(netease('https://music.163.com/m/program?id=123'));
    expect(netease('https://music.163.com/program?id=123')).not.toBe(netease('https://music.163.com/song?id=123'));
    expect(netease('https://music.163.com/dj?id=2066769326')).toBe(netease('https://music.163.com/#/djradio?id=2066769326'));
    expect(netease('https://music.163.com/dj?id=123')).not.toBe(netease('https://music.163.com/program?id=123'));
    expect(bili(video)).toBe(bili(`${video}?p=1`));
    expect(bili(`${video}?p=2&share=abc`)).toBe(bili('https://m.bilibili.com/video/BV1B7411m7LV?p=2'));
    expect(bili(`${video}?p=2`)).not.toBe(bili(video));
    expect(parseMusic({ source: 'bilibili', url: `${video}?p=2` }).url).toBe(`${video}?p=2`);
  });
  it.each([
    ['youtube', 'https://youtube.com/playlist?list=abc'], ['soundcloud', 'https://soundcloud.com/forss/sets/test'],
    ['spotify', 'https://open.spotify.com/album/0Lr4kGOYn9l83EjuK6cZFQ'], ['bilibili', 'https://b23.tv/example'],
    ['netease', 'https://music.163.com/playlist?id=123'], ['direct', 'https://127.0.0.1/test.mp3'],
    ['netease', 'https://music.163.com/dj?id=abc'], ['netease', 'https://music.163.com/program?id=abc'],
    ['bilibili', 'https://www.bilibili.com/video/BV1B7411m7LV?p=0'],
    ['bilibili', 'https://www.bilibili.com/video/BV1B7411m7LV?p=-2'],
    ['bilibili', 'https://www.bilibili.com/video/BV1B7411m7LV?p=2&p=3'],
    ['direct', 'https://[::1]/test.mp3'], ['direct', 'http://media.example.test/a.mp3'],
    ['youtube', 'https://www.youtube.com.attacker.test/watch?v=M7lc1UVf-VE'], ['direct', 'https://music.163.com/song?id=123'],
  ])('rejects mismatched or unsupported %s links', (source, url) => {
    expect(musicSchema.safeParse({ source, url }).success).toBe(false);
  });
  it('round trips map/character music through the real content pack', async () => {
    const pack = samplePack();
    for (const def of pack.definitions) if (def.kind === 'map' || def.kind === 'character') def.music = mapMusic;
    const validated = validatePack(pack);
    expect(validated.definitions.filter(d => d.kind === 'map' || d.kind === 'character').every(d => 'music' in d && d.music?.url === mapMusic.url)).toBe(true);
    const decoded = await decodePack(await encodePack(validated));
    expect(decoded.definitions.find(d => d.kind === 'map')).toMatchObject({ music: mapMusic });
    expect(validatePack(samplePack()).definitions.find(d => d.kind === 'map')).not.toHaveProperty('music');
  });
});
describe('music selection and graph type', () => {
  it('selects map at start and role on a successful upgrade, at the upgrade snapshot', () => {
    const s = scene(); expect(s.music).toEqual(mapMusic);
    const before = getPlayerView(s, 'u0'); upgrade(s);
    const norma = s.events.find(e => e.presentation?.type === 'norma')!;
    expect(s.music).toEqual(roleMusic); expect(norma.snapshot?.music).toEqual(roleMusic);
    const steps = playbackSteps(before, getPlayerView(s, 'u0'));
    const step = steps.findIndex(v => v.events.at(-1)?.presentation?.type === 'norma');
    expect(step).toBeGreaterThanOrEqual(0); expect(steps[step].music).toEqual(roleMusic);
    expect(steps.slice(0, step).every(v => musicKey(v.music) === musicKey(mapMusic))).toBe(true);
  });
  it('falls back only for absent music and stops when both are absent', () => {
    const s = scene(); delete s.catalog.characters['seed-wanderer'].music;
    upgrade(s); expect(s.music).toEqual(mapMusic);
    delete s.catalog.maps[s.mapId].music; upgrade(s); expect(s.music).toBeNull();
  });
  it('does not switch on a failed upgrade or the final victory', () => {
    const s = scene(); upgrade(s, 0); expect(s.music).toEqual(mapMusic);
    s.players[0].level = 5; upgrade(s, 1000); expect(s.ended).toBe(true); expect(s.music).toEqual(mapMusic);
  });
  it('restores latest selection, explicit stop and legacy map fallback', () => {
    const s = scene(); s.music = roleMusic;
    expect(getPlayerView(JSON.parse(JSON.stringify(s)), 'u0').music).toEqual(roleMusic);
    s.music = null; expect(getPlayerView(s, 'u0').music).toBeNull();
    delete s.music; expect(getPlayerView(s, 'u0').music).toEqual(mapMusic);
    expect(capturePresentation(s).music).toEqual(mapMusic); advance(s); expect(s.music).toEqual(mapMusic);
  });
  it('reads typed music properties; optional empty values and containers validate', () => {
    const s = scene(), ctx = context(s, 'u0');
    const value = objectProperty(s, ref('map', s.mapId), 'music', ctx, false);
    expect(value).toEqual({ $music: mapMusic }); expect(valueType(value)).toEqual(t.music);
    expect(assignable(t.music, t.text)).toBe(false); expect(assignable(t.music, t.number)).toBe(false);
    const doc: EffectGraphDocument = { version: 2, graphs: [], records: [], variables: [] };
    expect(validValue([value, null], t.list(t.music), doc)).toBe(true);
    expect(validValue(value, t.any, doc)).toBe(true);
    delete s.catalog.characters['seed-wanderer'].music;
    expect(objectProperty(s, ref('character', 'seed-wanderer'), 'music', ctx, false)).toBeNull();
  });
  it('compiles and runs property → variable → playMusic, and clears with an unconnected input', () => {
    const s = scene(), definition = { ...s.catalog.cards['seed-pocket'], id: 'music-card', scripts: [] };
    const graph = createGraph('event', 'Music', 'onPlay');
    const property = createNode('property'); property.config = { object: 'map', property: 'music' }; property.values.object = ref('map', s.mapId);
    const set = createNode('setVariable'); set.config.variableId = 'song';
    const get = createNode('variable'); get.config.variableId = 'song';
    const play = createNode('action:playMusic'); graph.nodes.push(property, set, get, play);
    const connect = (source: string, sourcePort: string, target: string, targetPort: string, kind: 'exec' | 'data') => graph.edges.push({ id: `${graph.edges.length}`, source, sourcePort, target, targetPort, kind });
    connect(graph.nodes[0].id, 'next', set.id, 'in', 'exec'); connect(set.id, 'next', play.id, 'in', 'exec');
    connect(property.id, 'value', set.id, 'value', 'data'); connect(get.id, 'value', play.id, 'music', 'data');
    const doc: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [{ id: 'song', name: 'song', type: t.music, scope: 'local', default: null }] };
    const compiled = requireCompiledGraph(doc, definition);
    s.catalog.cards[definition.id] = { ...definition, effectGraph: doc, scripts: compiled.scripts };
    const run = () => executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0') }, [], true);
    const played = run(); expect(played.trace.error).toBeUndefined(); expect(played.state.music).toEqual(mapMusic);
    graph.edges = graph.edges.filter(e => e.target !== play.id || e.kind !== 'data');
    s.catalog.cards[definition.id].effectGraph = doc;
    const stopped = run(); expect(stopped.trace.error).toBeUndefined(); expect(stopped.state.music).toBeNull();
    const last = stopped.state.events.at(-1)!; expect(last.logHidden).toBe(true); expect(enqueuePresentation([], [last])).toEqual([]);
  });
  it('rejects playMusic in passive, function and record-only graphs', () => {
    const s = scene(), node = createNode('action:playMusic'), spec = nodeDefinitions.find(n => n.type === node.type)!;
    for (const kind of ['passive', 'function', 'event'] as const) {
      const graph = createGraph(kind, kind, kind === 'event' ? 'onDraw' : undefined);
      expect(nodePlacementProblems(node, spec, graph, s.catalog.cards['seed-pocket']).length).toBeGreaterThan(0);
    }
  });
  it('lets onNorma music override automatic role music without a presentation wait', () => {
    const s = scene();
    s.catalog.characters['seed-wanderer'].scripts.push({ event: 'onNorma', body: [{ op: 'playMusic', music: { op: 'literal', value: null } }] });
    const result = upgrade(s); expect(result.music).toBeNull();
    const event = s.events.find(e => e.presentation?.type === 'norma'); expect(event?.snapshot?.music).toEqual(roleMusic);
  });
  it('keeps the host prohibition while nodes can update only the logical selection', () => {
    const s = scene(); s.settings = { ...s.settings!, musicAllowed: false };
    s.music = roleMusic; log(s, 'test');
    expect(getPlayerView(s, 'u0').settings?.musicAllowed).toBe(false);
    expect(normalizeMatchSettings({}).musicAllowed).toBe(true);
    expect(normalizeMatchSettings({ musicAllowed: false }).musicAllowed).toBe(false);
  });
  it('does not convert music or music containers into text', () => {
    const s = scene(), card = s.catalog.cards['seed-pocket'];
    for (const value of [{ $music: mapMusic }, [{ $music: mapMusic }]]) {
      card.scripts = [{ event: 'onPlay', body: [{ op: 'set', name: 'text', value: { op: 'binary', operator: 'concat', left: { op: 'literal', value }, right: { op: 'literal', value: '' } } }] }];
      const result = executeEffect(s, { sourceId: card.id, hook: 'onPlay', context: context(s, 'u0') }, [], true);
      expect(result.trace.error).toBeTruthy();
    }
  });
});
describe('work music on cards and reserves', () => {
  const songMusic: Music = { source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' };
  const musicReserve = (music?: Music) => ({ id: 'music-reserve', kind: 'reserve', name: 'm', description: '', author: 'x', revision: 1, scripts: [], stacking: 'stack', unit: 'turn', ...(music ? { music } : {}) }) as ReserveDefinition;

  it('plays reserve music when granted, keeps it on refresh and never falls back to the map', () => {
    const s = scene();
    s.catalog.reserves ??= {}; s.catalog.reserves['music-reserve'] = musicReserve(songMusic);
    grantReserve(s, musicReserve(songMusic), 'u0', 3, 1);
    expect(s.music).toEqual(songMusic);
    // 叠层刷新也算一次获得，音乐仍然指回这份
    grantReserve(s, musicReserve(songMusic), 'u0', 3, 1);
    expect(s.music).toEqual(songMusic);
    // 没配音乐：完全不动当前音乐——不套地图音乐，也不清空
    s.music = mapMusic; grantReserve(s, musicReserve(), 'u0', 3, 1); expect(s.music).toEqual(mapMusic);
    s.music = null; grantReserve(s, musicReserve(), 'u0', 3, 1); expect(s.music).toBeNull();
  });
  it('switches to a card\'s music when it is used and leaves the map music without one', () => {
    const s = scene(), p = s.players[0];
    s.catalog.cards['seed-pocket'].music = songMusic;
    p.hand.push({ uid: 'music-card', definitionId: 'seed-pocket' });
    const played = executeEffect(s, { sourceId: 'seed-pocket', hook: 'onPlay', context: context(s, 'u0'), cardUid: 'music-card', cost: 0, discard: true }, [], true).state;
    expect(played.music).toEqual(songMusic);
    const plain = scene(), plainPlayer = plain.players[0];
    plainPlayer.hand.push({ uid: 'plain-card', definitionId: 'seed-pocket' });
    const noMusic = executeEffect(plain, { sourceId: 'seed-pocket', hook: 'onPlay', context: context(plain, 'u0'), cardUid: 'plain-card', cost: 0, discard: true }, [], true).state;
    expect(noMusic.music).toEqual(mapMusic);
  });
  // FB-143：场地卡展开时按 卡片音乐→使用者角色音乐→地图音乐→停止 回退（即使没配卡片音乐也走这条链）。
  it('plays field card music with card→role→map→stop fallback when unfolding (FB-143)', () => {
    const fieldCard = (music?: Music): CardDefinition => ({
      id: 'music-field', kind: 'card', name: '场地', description: '', author: 'x', revision: 1, scripts: [],
      cardType: 'field', cost: 0, level: 1, maxCopies: 1, hyper: false, ...(music ? { music } : {}),
    } as CardDefinition);
    const playField = (state: ReturnType<typeof scene>, cardMusic?: Music) => {
      state.catalog.cards['music-field'] = fieldCard(cardMusic);
      state.players[0].hand.push({ uid: 'field-music', definitionId: 'music-field' });
      return executeEffect(state, { sourceId: 'music-field', hook: 'onPlay', context: context(state, 'u0'), cardUid: 'field-music', discard: true, place: 'field' }, [], true);
    };
    // ① 卡片音乐优先
    const cardMusic: Music = { source: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' };
    const withCard = playField(scene(), cardMusic);
    expect(withCard.trace.error).toBeUndefined();
    expect(withCard.state.music).toEqual(cardMusic);
    // ② 卡片没配音乐 → 使用者角色音乐
    const roleFallback = playField(scene());
    expect(roleFallback.trace.error).toBeUndefined();
    expect(roleFallback.state.music).toEqual(roleMusic);
    // ③ 角色也没音乐 → 地图音乐
    const mapOnly = scene(); delete mapOnly.catalog.characters['seed-wanderer'].music;
    const mapFallback = playField(mapOnly);
    expect(mapFallback.trace.error).toBeUndefined();
    expect(mapFallback.state.music).toEqual(mapMusic);
    // ④ 三者都没有 → 显式停止（music=null）并留隐藏日志
    const silent = scene(); delete silent.catalog.characters['seed-wanderer'].music; delete silent.catalog.maps['seed-orbit'].music;
    const stopped = playField(silent);
    expect(stopped.trace.error).toBeUndefined();
    expect(stopped.state.music).toBeNull();
    expect(stopped.state.events.some(event => event.logHidden && event.text.includes('音乐选择已更新'))).toBe(true);
  });
  it('leaves the music alone when a trap is placed and switches when it triggers', () => {
    const s = scene(), p = s.players[0];
    s.catalog.cards['seed-trip'].music = songMusic;
    p.hand.push({ uid: 'trap-1', definitionId: 'seed-trip' });
    const placed = executeEffect(s, { sourceId: 'seed-trip', hook: 'onPlay', context: { self: p.id, target: p.id, eventPlayer: p.id, amount: 0, panel: p.position }, cardUid: 'trap-1', place: 'trap' }, [], true).state;
    expect(placed.music).toEqual(mapMusic);
    placed.tasks = [{ type: 'land', player: p.id }];
    expect(advance(placed).music).toEqual(songMusic);
  });
  it('plays gift music when it enters hand, including the opening deal', () => {
    const s = scene();
    s.catalog.cards['music-gift'] = { id: 'music-gift', kind: 'card', name: '礼物', description: '', author: 'x', revision: 1, scripts: [], cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, music: songMusic } as CardDefinition;
    s.deck.unshift({ uid: 'gift-1', definitionId: 'music-gift' });
    const hooks: HookEvent[] = [];
    drawCards(s, 'u0', 1, 'draw', hooks);
    expect(s.music).toEqual(songMusic);
    // 没配音乐的礼物不改变当前音乐
    delete s.catalog.cards['music-gift'].music;
    s.deck.unshift({ uid: 'gift-2', definitionId: 'music-gift' });
    drawCards(s, 'u0', 1, 'draw', hooks);
    expect(s.music).toEqual(songMusic);
    // 开局发牌走同一条获得漏斗
    const catalog = toCatalog(samplePack());
    catalog.cards['music-gift'] = { id: 'music-gift', kind: 'card', name: '礼物', description: '', author: 'x', revision: 1, scripts: [], cardType: 'gift', cost: 0, level: 1, maxCopies: 10, hyper: false, music: songMusic } as CardDefinition;
    const opened = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: 'P0', characterId: 'seed-wanderer', deck: Array.from({ length: 10 }, () => 'music-gift') }], 42, 'gift-music-test', true);
    expect(opened.music).toEqual(songMusic);
  });
  it('reads music from card and reserve definitions', () => {
    const s = scene(), ctx = context(s, 'u0');
    s.catalog.cards['seed-pocket'].music = songMusic;
    const value = objectProperty(s, ref('cardDefinition', 'seed-pocket'), 'music', ctx, false);
    expect(value).toEqual({ $music: songMusic }); expect(valueType(value)).toEqual(t.music);
  });
  it('round trips card, reserve and subgraph music through the real content pack', async () => {
    const pack = samplePack();
    for (const def of pack.definitions) (def as unknown as Record<string, unknown>).music = mapMusic;
    const withInline = pack.definitions.find((d): d is CardDefinition => d.kind === 'card' && d.inlineReserves?.length !== undefined)!;
    for (const inline of withInline.inlineReserves!) inline.music = mapMusic;
    const fn = createGraph('function', 'fn');
    pack.definitions.push({ id: 'music-sub', kind: 'subgraph', entryGraphId: fn.id, name: 'sub', author: 'x', description: '', revision: 1, scripts: [], music: mapMusic, effectGraph: { version: 2, graphs: [fn], variables: [], records: [] } });
    const validated = validatePack(pack);
    expect(validated.definitions.every(d => 'music' in d && d.music?.url === mapMusic.url)).toBe(true);
    const decoded = await decodePack(await encodePack(validated));
    expect(decoded.definitions.find(d => d.kind === 'card')).toMatchObject({ music: mapMusic });
    expect(decoded.definitions.find(d => d.kind === 'subgraph')).toMatchObject({ music: mapMusic });
    expect(decoded.definitions.find((d): d is CardDefinition => d.kind === 'card' && d.inlineReserves?.length !== undefined)?.inlineReserves?.[0]).toMatchObject({ music: mapMusic });
    expect(validatePack(samplePack()).definitions.find(d => d.kind === 'card')).not.toHaveProperty('music');
  });
});
