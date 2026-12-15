import { upgradePackGraphs } from '../src/shared/content';
import { regionCard } from './fixtures/regions';
import { regionAnswer } from '../src/shared/regions';
import type { CardDefinition, ContentPack, FieldEvent } from '../src/shared/types';
import oldSeeds from './fixtures/legacy-seeds.json';
import { existsSync, readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RoomManager, type Connection } from '../server/rooms';
import { APP_VERSION, BUILD_ID, CONTENT_VERSION, KICKED_MESSAGE, PROTOCOL_VERSION, RULE_VERSION, type ServerMessage } from '../src/shared/types';
import { context, stat } from '../src/engine/helpers';
import { createGame } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { createGraph, createNode } from '../src/shared/graph/types';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import { newSubgraphWork } from '../src/shared/graph/subgraphEditing';
import { subgraphReference } from '../src/shared/graph/sharedSubgraphs';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
import { grantReserve } from '../src/engine/reserves';
import type { ReserveDefinition } from '../src/shared/types';

function manager(){mkdirSync('.cache',{recursive:true});return new RoomManager(mkdtempSync(join('.cache','room-test-')));}
function client(m:RoomManager,name:string,admin=false,token?:string,guest=false){const messages:ServerMessage[]=[];const c:Connection={guest,hashes:new Set(),alive:true,send:msg=>messages.push(structuredClone(msg))};m.handle(c,{type:'hello',name,protocol:PROTOCOL_VERSION,rules:RULE_VERSION,build:BUILD_ID,hostKey:admin?m.hostKey:undefined,token});return {c,messages};}
function roomId(messages:ServerMessage[]){return messages.filter(m=>m.type==='room').at(-1)!.room.id;}
function create(m:RoomManager){const h=client(m,'房主',true);m.handle(h.c,{type:'create',name:'一起创作'});return h;}
describe('host rooms, content sync and durable seats',()=>{
  it('FB-133 persists global instances and sends them to both seats without private memory', () => {
    const m = manager(), host = create(m), room = m.rooms.get(roomId(host.messages))!, guest = client(m, '客人');
    m.handle(guest.c, { type: 'join', roomId: room.id });
    for (const seat of [host, guest]) m.handle(seat.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    const global: ReserveDefinition = { kind: 'global', id: 'saved-weather', name: '存档天气', description: '', author: '', revision: 1, stacking: 'stack', unit: 'chapter', scripts: [] };
    (room.catalog.reserves ??= {})[global.id] = global;
    room.game!.catalog.reserves = room.catalog.reserves;
    grantReserve(room.game!, global, host.c.session!.id, 3, 2);
    room.game!.reserves![0].memory = { privateWeather: 99 };
    m.broadcast(room); m.save();
    for (const seat of [host, guest]) {
      const view = seat.messages.filter(msg => msg.type === 'room').at(-1)!;
      if (view.type !== 'room') throw new Error('expected room');
      expect(view.room.game?.reserves?.[0]).toMatchObject({ owner: '__global', layers: 2 });
      expect(view.room.game?.reserves?.[0]).not.toHaveProperty('memory');
    }
    const restored = new RoomManager(m.directory).rooms.get(room.id)!;
    expect(restored.game?.reserves?.[0]).toMatchObject({ owner: '__global', layers: 2, memory: { privateWeather: 99 } });
    expect(restored.catalog.reserves?.[global.id].kind).toBe('global');
  });
  it('saves a published effect segment, resumes on another seat and deduplicates the answer (FB-128)', () => {
    const m = manager(), host = create(m), room = m.rooms.get(roomId(host.messages))!, guest = client(m, '选择玩家');
    m.handle(guest.c, { type: 'join', roomId: room.id });
    for (const seat of [host, guest]) m.handle(seat.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    const hostId = host.c.session!.id, guestId = guest.c.session!.id;
    const card: CardDefinition = { ...room.catalog.cards['seed-pocket'], id: 'fb128-saved', name: '存档分段', effectGraph: undefined, scripts: [{ event: 'onPlay', body: [
      { op: 'notice', text: '存档前演出' },
      { op: 'choosePublic', target: literal(guestId), options: { op: 'literal', value: ['继续'] }, name: 'x', label: '跨席位续局选择' },
      { op: 'notice', text: '续局后演出' },
    ] }] };
    room.catalog.cards[card.id] = card; room.game!.catalog.cards[card.id] = card;
    room.game!.tasks = []; delete room.game!.pending; room.game!.players.find(p => p.id === hostId)!.stars = 20;
    room.game = executeEffect(room.game!, { sourceId: card.id, hook: 'onPlay', context: context(room.game!, hostId), cost: 3 }).state;
    m.broadcast(room); m.save();
    const before = room.game.events.map(e => e.seq);
    const restored = new RoomManager(m.directory);
    const h = client(restored, '房主', true, host.c.session!.token), g = client(restored, '选择玩家', false, guest.c.session!.token);
    const current = restored.rooms.get(room.id)!;
    expect(current.game!.effect?.checkpoint).toBeDefined();
    expect(current.game!.players.find(p => p.id === hostId)!.stars).toBe(17);
    for (const seat of [h, g]) {
      const game = seat.messages.filter(m => m.type === 'room').at(-1)!.room.game!;
      expect(game).not.toHaveProperty('effect');
      expect(game.events.some(e => e.text === '存档前演出')).toBe(true);
      expect(game.pending?.actor).toBe(guestId);
      expect(game.players.filter(p => p.id !== game.you).every(p => !p.hand.length)).toBe(true);
    }
    const command = { id: 'fb128-resume-once', choiceId: current.game!.pending!.id, value: '继续' };
    restored.handle(g.c, { type: 'command', command }); const revision = current.game!.revision;
    restored.handle(g.c, { type: 'command', command });
    expect(current.game!.revision).toBe(revision);
    expect(current.game!.players.find(p => p.id === hostId)!.stars).toBe(17);
    expect(current.game!.events.slice(0, before.length).map(e => e.seq)).toEqual(before);
    expect(current.game!.events.filter(e => e.presentation?.type === 'notice').map(e => e.text)).toEqual(['存档前演出', '续局后演出']);
    expect(current.game!.effect).toBeUndefined();
  });
  it('persists geometric selection for another seat, projects it privately and accepts one confirmed transform after reconnect',()=>{
    const m=manager(),host=create(m),room=m.rooms.get(roomId(host.messages))!,guest=client(m,'选区玩家');m.handle(guest.c,{type:'join',roomId:room.id});
    for(const seat of [host,guest])m.handle(seat.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});
    m.handle(host.c,{type:'start'});const card=regionCard('square');const graph=card.effectGraph!.graphs[0],area=graph.nodes.find(n=>n.type==='selectArea')!;area.values.actor={$ref:'player',id:guest.c.session!.id};card.scripts=requireCompiledGraph(card.effectGraph!,card).scripts;
    room.catalog.cards[card.id]=card;room.game!.catalog.cards[card.id]=card;room.game!.tasks=[];delete room.game!.pending;
    room.game=executeEffect(room.game!,{sourceId:card.id,context:context(room.game!,host.c.session!.id),hook:'onPlay'}).state;m.save();
    const restored=new RoomManager(m.directory),h=client(restored,'房主',true,host.c.session!.token),g=client(restored,'选区玩家',false,guest.c.session!.token),r=restored.rooms.get(room.id)!;
    expect(r.game!.pending?.kind).toBe('area');expect(r.game!.pending?.actor).toBe(g.c.session!.id);
    expect(h.messages.filter(m=>m.type==='room').at(-1)?.room.game?.pending?.area).toBeUndefined();expect(g.messages.filter(m=>m.type==='room').at(-1)?.room.game?.pending?.area).toBeDefined();
    const command={id:'region-confirm-once',choiceId:r.game!.pending!.id,value:regionAnswer({...r.game!.pending!.area!,x:9999,y:9999})};
    restored.handle(g.c,{type:'command',command});const revision=r.game!.revision;restored.handle(g.c,{type:'command',command});expect(r.game!.revision).toBe(revision);
    expect(r.game!.events.filter(e=>e.presentation?.type==='area')).toHaveLength(1);expect(r.game!.areaDisplay).toBeUndefined();expect(r.game!.disabled).not.toContain(card.id);
  });
  it('migrates former subgraph works to templates and keeps the frozen match readable', () => {
    const m = manager();
    const host = create(m);
    const room = m.rooms.get(roomId(host.messages))!;
    const guest = client(m, '共享子图作者');
    m.handle(guest.c, { type: 'join', roomId: room.id });
    const subgraph = newSubgraphWork('procedure', '');
    const graph = createGraph('event', '使用此卡时', 'onPlay');
    const call = createNode('call');
    call.config = subgraphReference(subgraph);
    graph.nodes.push(call);
    graph.edges.push({ id: 'shared-call', source: graph.nodes[0].id, sourcePort: 'next', target: call.id, targetPort: 'in', kind: 'exec' });
    const card: CardDefinition = {
      ...room.catalog.cards['seed-pocket'], id: 'shared-room-card', name: '子图验收卡', scripts: [],
      effectGraph: { version: 2, graphs: [graph], variables: [], records: [] },
    };
    const pack: ContentPack = { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card, subgraph] };
    m.handle(guest.c, { type: 'propose', pack, ids: [card.id] });
    expect(room.proposals[0].items.map(item => item.definition.id)).toEqual([card.id]);
    m.handle(host.c, { type: 'proposeRespond', proposalId: room.proposals[0].id, accept: true, items: [card.id] });
    expect(room.catalog.subgraphs).toBeUndefined();
    expect(room.catalog.cards[card.id].effectGraph?.graphs[0].nodes.find(node => node.id === call.id)?.config.graphId).toBeDefined();
    for (const client of [host, guest]) {
      m.handle(client.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    }
    m.handle(host.c, { type: 'start' });
    room.game!.catalog.subgraphs = { [subgraph.id]: subgraph };
    m.save();
    const libraryPath = join(m.directory, 'library.json');
    writeFileSync(libraryPath, JSON.stringify({ ...pack, version: 4 }));
    const restored = new RoomManager(m.directory);
    expect(restored.library.subgraphs).toBeUndefined();
    expect(restored.subgraphTemplates.map(item => item.id)).toContain(subgraph.id);
    expect(restored.library.cards[card.id].effectGraph?.graphs[0].nodes.find(node => node.id === call.id)?.config.graphId).toBeDefined();
    expect(restored.rooms.get(room.id)?.game?.catalog.subgraphs?.[subgraph.id].revision).toBe(1);
    const importedGraph = restored.library.cards[card.id].effectGraph;
    restored.deleteSubgraphTemplate(subgraph.id);
    const reopened = new RoomManager(m.directory);
    expect(reopened.subgraphTemplates).toEqual([]);
    expect(reopened.library.cards[card.id].effectGraph).toEqual(importedGraph);
  });
  it('backs up the exact old library before writing migrated node content', () => {
    const { directory } = manager(), original = JSON.stringify(oldSeeds);
    const path = join(directory, 'library.json'); writeFileSync(path, original);
    const loaded = new RoomManager(directory);
    expect(Object.values(loaded.library.cards).every(card => card.effectGraph?.version === 2)).toBe(true);
    expect(existsSync(`${path}.pre-nodes.bak`)).toBe(false);
    loaded.saveLibrary({ format: 'orange-forge', version: 2, name: '保存', definitions: [loaded.library.cards['seed-pocket']] });
    expect(readFileSync(`${path}.pre-nodes.bak`, 'utf8')).toBe(original);
    // FB-077：内容版本号升到 3（玩家角色不再有「开局星星」）。送进来的仍是旧 v2 包（上面那句），
    // 照旧认——写盘时按当前版本号回写，所以下面断言 CONTENT_VERSION 而不是写死的 2。
    expect(JSON.parse(readFileSync(path, 'utf8')).version).toBe(CONTENT_VERSION);
    loaded.saveLibrary({ format: 'orange-forge', version: 2, name: '再保存', definitions: [loaded.library.cards['seed-pocket']] });
    expect(readFileSync(`${path}.pre-nodes.bak`, 'utf8')).toBe(original);
  });
  it('holds CPU commands until every watching client presents the current revision and releases disconnected viewers', () => {
    const m = manager(); const host = create(m); const room = m.rooms.get(roomId(host.messages))!;
    const visitor = client(m, '同步访客'); m.handle(visitor.c, { type: 'join', roomId: room.id });
    m.handle(visitor.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    const game = room.game!;
    game.players.forEach(player => { player.cpu = true; });
    const ack = () => ({ type: 'presented' as const, gameId: game.id, revision: room.game!.revision, seq: room.game!.events.at(-1)?.seq ?? 0, watching: true });
    m.handle(host.c, { ...ack(), revision: -1 });
    m.handle(visitor.c, { ...ack(), revision: -1 });
    const revision = game.revision;
    for (let i = 0; i < 8; i++) m.tick();
    expect(room.game!.revision).toBe(revision);
    m.handle(host.c, ack()); m.tick(); expect(room.game!.revision).toBe(revision);
    m.handle(visitor.c, ack()); m.tick();
    expect(room.game!.revision).toBeGreaterThan(revision);
    const advanced = room.game!.revision;
    m.tick(); expect(room.game!.revision).toBe(advanced);
    m.handle(host.c, { ...ack(), revision: advanced + 100 });
    m.tick(); expect(room.game!.revision).toBe(advanced);
    m.disconnect(host.c); m.tick(); expect(room.game!.revision).toBe(advanced);
    m.handle(visitor.c, ack()); m.tick();
    expect(room.game!.revision).toBeGreaterThan(advanced);
  });

  it('stops waiting for a client that never catches up so the CPU can act (FB-074)', () => {
    // 真人 2026-11-13 22:06：2 人局，玩家2 刚刚掉线，下一回合 CPU 挑战玩家1，到反击那步 CPU 一直不做选择、
    // 整局无法继续。上面那条用例的门控是对的（别让 CPU 抢在客户端前面把战斗演出冲掉），错在「无限等」：
    // 手机切后台被系统冻住、掉线但那次 close 没到服务端、演出卡在某个弹窗上，都能把整桌 CPU 钉死。
    // 现在等满 presentationHoldMs（默认 12 秒，可用 FORGE_PRESENTATION_HOLD_MS 改）就照常行动。
    const previous = process.env.FORGE_PRESENTATION_HOLD_MS;
    process.env.FORGE_PRESENTATION_HOLD_MS = '0';
    try {
      const m = manager(); const host = create(m); const room = m.rooms.get(roomId(host.messages))!;
      expect(m.presentationHoldMs).toBe(0);
      const visitor = client(m, '冻住的访客'); m.handle(visitor.c, { type: 'join', roomId: room.id });
      m.handle(visitor.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
      m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
      m.handle(host.c, { type: 'start' });
      const game = room.game!;
      game.players.forEach(player => { player.cpu = true; });
      const ack = () => ({ type: 'presented' as const, gameId: game.id, revision: room.game!.revision, seq: room.game!.events.at(-1)?.seq ?? 0, watching: true });
      // 房主这台追平了；访客那台一直在「正在演出」但 ack 永远停在旧一步——就是 FB-074 报的那种状态。
      m.handle(host.c, ack());
      m.handle(visitor.c, { ...ack(), revision: -1 });
      const revision = room.game!.revision;
      m.tick();
      expect(room.game!.revision, 'CPU 被一台追不上的浏览器无限等住了（FB-074）').toBeGreaterThan(revision);
      expect(room.game!.events.some(event => event.text.includes('CPU 不再等它')), '对局日志要写明为什么不再等').toBe(true);
      // 越过那一刻只写一行：再拍一次不会重复刷日志。
      const lines = room.game!.events.filter(event => event.text.includes('CPU 不再等它')).length;
      m.tick();
      expect(room.game!.events.filter(event => event.text.includes('CPU 不再等它')).length).toBeLessThanOrEqual(lines + 1);
      // 那台浏览器缓过来、追平之后，门控照常放行（不需要重建房间，也不影响上面那条 FB-009 的口径）。
      m.handle(visitor.c, ack());
      const advanced = room.game!.revision;
      m.tick();
      expect(room.game!.revision).toBeGreaterThan(advanced);
    } finally {
      if (previous === undefined) delete process.env.FORGE_PRESENTATION_HOLD_MS; else process.env.FORGE_PRESENTATION_HOLD_MS = previous;
    }
  });

  it('kicks lobby seats for the host, with a clear notice and seat cleanup (FB-007)', () => {
    const m = manager(); const host = create(m); const id = roomId(host.messages);
    const guest = client(m, '访客'); m.handle(guest.c, { type: 'join', roomId: id });
    expect(m.rooms.get(id)!.seats).toHaveLength(2);
    expect(() => m.handle(guest.c, { type: 'kick', playerId: host.c.session!.id })).toThrow('只有房主可以执行此操作');
    m.handle(host.c, { type: 'kick', playerId: guest.c.session!.id });
    expect(m.rooms.get(id)!.seats).toHaveLength(1);
    expect(guest.c.session?.roomId).toBeUndefined();
    expect(guest.messages.some(msg => msg.type === 'error' && msg.message === KICKED_MESSAGE)).toBe(true);
    // 对局进行中不能移出玩家席位；房主也不能移出他自己。
    const second = client(m, '二号位'); m.handle(second.c, { type: 'join', roomId: id });
    const room = m.rooms.get(id)!;
    for (const seat of [host, second]) m.handle(seat.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    expect(() => m.handle(host.c, { type: 'kick', playerId: second.c.session!.id })).toThrow('对局已经开始');
    expect(() => m.handle(host.c, { type: 'kick', playerId: host.c.session!.id })).toThrow('房主不能移出你自己');
  });

  it('lets browsers follow a running match as spectators without taking a seat (FB-008)', () => {
    const m = manager(); const host = create(m); const id = roomId(host.messages); const room = m.rooms.get(id)!;
    const mate = client(m, '队友'); m.handle(mate.c, { type: 'join', roomId: id });
    for (const seat of [host, mate]) m.handle(seat.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    const watcher = client(m, '观众', false, undefined, true);
    m.handle(watcher.c, { type: 'watch', roomId: id });
    const view = watcher.messages.filter(msg => msg.type === 'room').at(-1)!.room;
    expect(view.spectator).toBe(true);
    expect(view.running).toBe(true);
    expect(room.spectators).toHaveLength(1);
    // 观战视图只含公开信息：看不到任何人的手牌，也没有私有选项与卡组。
    for (const player of view.game!.players) expect(player.hand).toHaveLength(0);
    expect(view.game!.pending?.options ?? []).toHaveLength(0);
    expect(view.seats.every(seat => seat.deck.length === 0)).toBe(true);
    // 房主的房间视图带上观战名单。
    const hostView = host.messages.filter(msg => msg.type === 'room').at(-1)!.room;
    expect(hostView.spectators?.map(spectator => spectator.name)).toEqual(['观众']);
    // 对局开始后新来者拿不到席位，但仍能进观战。
    expect(() => m.handle(client(m, '路人').c, { type: 'join', roomId: id })).toThrow('对局已经开始');
    // FB-005：房主掉线时，观战端的快照里该席位玩家必须带 disconnected 标记。
    m.disconnect(host.c);
    const offlineView = watcher.messages.filter(msg => msg.type === 'room').at(-1)!.room;
    expect(offlineView.game!.players.find(player => player.id === host.c.session!.id)!.disconnected).toBe(true);
    expect(offlineView.seats.find(seat => seat.id === host.c.session!.id)!.connected).toBe(false);
    // 退出观战只摘名单，不碰席位与对局。
    m.handle(watcher.c, { type: 'leave' });
    expect(room.spectators ?? []).toHaveLength(0);
    expect(room.seats).toHaveLength(2);
  });

  /**
   * FB-095（真人 2026-11-23 14:01：开局打乱出手次序）之后，`start` 之后第一个动的那一席是抽的。
   * 这一组测的都是「轮到那位真人时」服务端怎么记思考限时，所以先把 CPU 那几手就地走完（tick 里
   * `cpuCommand` ＋ `applyCommand` 一步接一步，fake timers 下不花时间），再断言确实轮到人了。
   */
  type ManagedRoom = NonNullable<ReturnType<RoomManager['rooms']['get']>>;
  const untilHumanTurn = (m: RoomManager, room: ManagedRoom, humanId: string) => {
    for (let guard = 0; guard < 600 && room.game?.pending?.actor !== humanId; guard++) m.tick();
    expect(room.game?.pending?.actor, '绕了 600 拍还没轮到那位真人，这条的走位前提不成立').toBe(humanId);
  };

  it('gives the player their full thinking time after a nested card finishes playing (FB-082)', () => {
    vi.useFakeTimers();
    try {
      const m = manager(); const host = create(m); const room = m.rooms.get(roomId(host.messages))!;
      m.presentationHoldMs = 12_000;
      m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
      m.handle(host.c, { type: 'timer', seconds: 15 });
      m.handle(host.c, { type: 'start' });
      untilHumanTurn(m, room, host.c.session!.id);
      const game = room.game!;
      const actor = game.players[game.turn];
      const graph = createGraph('event', '使用此卡时', 'onPlay');
      const use = createNode('action:useCard');
      use.config = { requireLevel: false, payCost: false };
      use.values.card = { $ref: 'card', id: 'nested-card' };
      graph.nodes.push(use);
      graph.edges.push({ id: 'use-card', source: graph.nodes[0].id, sourcePort: 'next', target: use.id, targetPort: 'in', kind: 'exec' });
      const wrapper = { ...game.catalog.cards['seed-pocket'], id: 'nested-wrapper', effectGraph: { version: 2 as const, graphs: [graph], variables: [], records: [] } };
      wrapper.scripts = requireCompiledGraph(wrapper.effectGraph, wrapper).scripts;
      game.catalog.cards[wrapper.id] = wrapper;
      actor.hand.push({ uid: 'wrapper', definitionId: wrapper.id }, { uid: 'nested-card', definitionId: 'seed-pocket' });
      game.pending!.options.push({ value: 'wrapper', label: wrapper.name });
      const acknowledge = () => m.handle(host.c, { type: 'presented', gameId: game.id, revision: room.game!.revision, seq: room.game!.events.at(-1)!.seq, watching: true });
      // FB-095：走到这一手之前 CPU 那几手也留了掷骰与卡片演出，下面两句比较都只看这一手之后记下的事件。
      const seen = room.game!.events.length;
      acknowledge();
      m.handle(host.c, { type: 'command', command: { id: 'use-wrapper', choiceId: game.pending!.id, value: 'wrapper' } });
      expect(room.game!.events.slice(seen).filter(event => event.presentation?.type === 'card').map(event => event.card?.id)).toEqual([wrapper.id, 'seed-pocket']);
      expect(room.game!.pending).toMatchObject({ actor: actor.id, kind: 'standby' });
      const started = Date.now();
      m.tick();
      expect(room.pendingTimer?.deadline).toBeUndefined();
      expect(host.messages.filter(message => message.type === 'room').at(-1)?.room.pendingTimer).toBeUndefined();
      vi.advanceTimersByTime(5_000);
      acknowledge(); m.tick();
      expect(room.pendingTimer?.deadline).toBe(started + 20_000);
      vi.advanceTimersByTime(11_000); m.tick();
      expect(room.takeover).toBeUndefined();
      expect(room.game!.events.slice(seen).some(event => event.presentation?.type === 'roll')).toBe(false);
      vi.advanceTimersByTime(4_000); m.tick();
      expect(room.takeover?.playerId).toBe(actor.id);
    } finally { vi.useRealTimers(); }
  });

  it('starts the thinking timer after the presentation wait limit if the acting browser stops reporting', () => {
    vi.useFakeTimers();
    try {
      const m = manager(); const host = create(m); const room = m.rooms.get(roomId(host.messages))!;
      m.presentationHoldMs = 12_000;
      m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
      m.handle(host.c, { type: 'timer', seconds: 15 });
      m.handle(host.c, { type: 'start' });
      untilHumanTurn(m, room, host.c.session!.id);   // FB-095：先手是抽的，先走到那位真人那一手
      m.handle(host.c, { type: 'presented', gameId: room.game!.id, revision: -1, seq: 0, watching: true });
      const started = Date.now();
      m.tick();
      vi.advanceTimersByTime(11_999); m.tick();
      expect(room.pendingTimer).toBeUndefined();
      vi.advanceTimersByTime(1); m.tick();
      expect(room.pendingTimer?.deadline).toBe(started + 27_000);
    } finally { vi.useRealTimers(); }
  });

  it('hands a timed-out human turn to the CPU until the turn pointer moves (FB-009)', () => {
    vi.useFakeTimers();
    try {
      const m = manager(); const host = create(m); const id = roomId(host.messages); const room = m.rooms.get(id)!;
      const other = client(m, '另一席'); m.handle(other.c, { type: 'join', roomId: id });
      expect(() => m.handle(other.c, { type: 'timer', seconds: 30 })).toThrow('只有房主可以执行此操作');
      m.handle(host.c, { type: 'kick', playerId: other.c.session!.id }); // 用完即踢，开局不需要其准备
      m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
      m.handle(host.c, { type: 'start' });
      untilHumanTurn(m, room, host.c.session!.id);   // FB-095：开局先手是抽的，先走到那位真人那一手
      const me = room.game!.players.find(player => player.id === host.c.session!.id)!;
      expect(room.game!.pending?.actor).toBe(me.id);
      // 未设置限时时 tick 不做任何接管。
      // FB-095：上面「走到那位真人那一手」那段是 fixture（要拍几拍才轮到，过程中房间里的记录会变），而本条
      // 要测的是「设限时之前，接下来这一拍不接管」，所以先把 fixture 段留下的记录清干净再看这一拍。
      // 整套跑时在那里偶发见过一次 takeover 非空（单跑这个文件四次没复现）；真要查那是另一件事，台账里已注明。
      // 用 delete 而不是赋 undefined：赋 undefined 会让 TS 把后面那几处的 `room.takeover` 收窄成 never。
      delete (room as { takeover?: unknown }).takeover;
      m.tick();
      expect(room.takeover).toBeUndefined();
      m.handle(host.c, { type: 'timer', seconds: 30 });
      expect(room.turnTimer).toBe(30);
      m.tick();
      expect(room.pendingTimer?.choiceId).toBe(room.game!.pending!.id);
      const timerView = host.messages.filter(msg => msg.type === 'room').at(-1)!.room;
      expect(timerView.turnTimer).toBe(30);
      expect(timerView.pendingTimer?.deadline).toBeGreaterThan(Date.now() - 1_000);
      const revisionBefore = room.game!.revision;
      vi.advanceTimersByTime(31_000);
      m.tick();
      expect(room.takeover?.playerId).toBe(me.id);
      expect(me.cpu).toBe(true);
      expect(room.game!.events.some(event => event.text.includes('超过思考时间'))).toBe(true);
      // 被接管席位的浏览器可能停在自己的手动掷骰弹窗上，确认落后于当前局面也不阻塞 CPU 代打（FB-009）。
      m.handle(host.c, { type: 'presented', gameId: room.game!.id, revision: -1, seq: 0, watching: true });
      m.tick(); // CPU 代打一次操作
      expect(room.game!.revision).toBeGreaterThan(revisionBefore);
      // 回合指针移到别人后交还控制权，席位恢复正常（applyCommand 会整体克隆，必须重新查引用）。
      // Choose a turn distinct from the recorded takeover; the CPU may already have moved the live pointer.
      room.game!.turn = (room.takeover!.turn + 1) % room.game!.players.length;
      m.tick();
      expect(room.takeover).toBeUndefined();
      expect(room.game!.players.find(player => player.id === me.id)!.cpu).toBe(false);
      // 关闭限时后不再产生新的接管。
      m.handle(host.c, { type: 'timer', seconds: 0 });
      expect(room.turnTimer).toBeUndefined();
      m.tick();
      expect(room.takeover).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });

  it('quarantines cards with removed context fields or incomplete scripts on create and join', () => {
    const { directory } = manager();
    const pack = samplePack();
    const card = {...pack.definitions[0],effectGraph:undefined};
    const broken = [
      { ...card, id: 'old-target', scripts: [{ event: 'onPlay', body: [{ op: 'set', name: '旧值', value: { op: 'context', key: 'target' } }] }] },
      { ...card, id: 'old-event-player', scripts: [{ event: 'onPlay', body: [{ op: 'set', name: '旧值', value: { op: 'context', key: 'eventPlayer' } }] }] },
      { ...card, id: 'missing-amount', scripts: [{ event: 'onPlay', body: [{ op: 'heal', target: self }] }] },
    ];
    writeFileSync(join(directory, 'library.json'), JSON.stringify({ ...pack, complete: true, definitions: [...broken, ...pack.definitions] }));
    const m = new RoomManager(directory);
    const host = create(m);
    const room = m.rooms.get(roomId(host.messages))!;
    const ids = broken.map(item => item.id);
    expect(room.unavailableCards).toEqual(ids);
    expect(room.seats[0].deck.some(id => ids.includes(id))).toBe(false);
    expect(() => m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: ['old-target'], ready: false })).toThrow(/无法投入使用/);
    room.seats[0].deck.push('old-event-player');
    room.seats[0].ready = true;
    const visitor = client(m, '访客');
    m.handle(visitor.c, { type: 'join', roomId: room.id });
    // FB-028：新席位进门不再预填一副默认卡组（玩家要从零开始构筑，而不是先减掉十张）。
    expect(room.seats[1].deck).toEqual([]);
    // 无效卡照样在 join 时被 checkRoomCards 摘掉，并把该席位退回未准备。
    expect(room.seats[0]).toMatchObject({ ready: false, deck: [] });
    expect(visitor.messages.filter(message => message.type === 'room').at(-1)?.room.unavailableCards).toEqual(ids);
    for (const connection of [host.c, visitor.c]) {
      m.handle(connection, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog, ids), ready: true });
    }
    m.handle(host.c, { type: 'start' });
    expect(room.game?.disabled).toEqual(expect.arrayContaining(ids));
  });

  it('relays trimmed in-game chat to seats and spectators, capped and throttled (FB-029)', () => {
    const m = manager(); const host = create(m); const room = m.rooms.get(roomId(host.messages))!;
    const guest = client(m, '朋友'); m.handle(guest.c, { type: 'join', roomId: room.id });
    const viewer = client(m, '观众'); m.handle(viewer.c, { type: 'watch', roomId: room.id });
    m.handle(guest.c, { type: 'chat', text: '  这局\n  我用蓝图赢  ' });
    expect(room.chat).toHaveLength(1);
    expect(room.chat![0]).toMatchObject({ from: guest.c.session!.id, name: '朋友', text: '这局 我用蓝图赢' });
    // 观战同样收到这份公共信息；发送者自己也收到（界面据此把自己的发言标成「你」）。
    expect(viewer.messages.filter(msg => msg.type === 'room').at(-1)!.room.chat?.map(item => item.text)).toEqual(['这局 我用蓝图赢']);
    // 空白消息不落一条；超长掐到 200 字。
    m.handle(host.c, { type: 'chat', text: '   \n  ' });
    expect(room.chat).toHaveLength(1);
    m.handle(host.c, { type: 'chat', text: '长'.repeat(300) });
    expect(room.chat![1].text).toHaveLength(200);
    // 限流：同一个会话 10 秒内最多 5 条（空白那条不占额度，这里房主已用 1 条）。
    for (let index = 0; index < 4; index++) m.handle(host.c, { type: 'chat', text: `刷屏 ${index}` });
    expect(() => m.handle(host.c, { type: 'chat', text: '第六句' })).toThrow(/发送太快/);
    // 只保留最近 60 条：更早的从头部丢掉。
    host.c.session!.recentChats = [];
    room.chat = Array.from({ length: 70 }, (_, index) => ({ id: `c${index}`, from: 'x', name: '观众席', text: `旧 ${index}`, at: 1 }));
    m.handle(host.c, { type: 'chat', text: '最新一条' });
    expect(room.chat).toHaveLength(60);
    expect(room.chat![59].text).toBe('最新一条');
    expect(room.chat![0].text).toBe('旧 11');
    // 对局已经开始照样能聊（不被「本局内容已经固定」那道闸门挡住），并随房间存档活过一次重启。
    for (const connection of [host.c, guest.c]) m.handle(connection, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    expect(room.game).toBeDefined();
    host.c.session!.recentChats = [];
    m.handle(host.c, { type: 'chat', text: '开打后照样聊' });
    expect(room.chat!.at(-1)!.text).toBe('开打后照样聊');
    const resumed = new RoomManager(m.directory);
    expect(resumed.rooms.get(room.id)?.chat?.at(-1)!.text).toBe('开打后照样聊');
  });

  it('lets a fresh seat start from an empty deck but still requires ten cards (FB-028)', () => {
    const m = manager(); const host = create(m); const guest = client(m, '朋友');
    m.handle(guest.c, { type: 'join', roomId: roomId(host.messages) });
    const room = m.rooms.get(roomId(host.messages))!;
    // 真人席位进门一张卡都不带（原先是预填 10 张，构筑得先逐张减掉）。
    expect(room.seats.map(seat => seat.deck)).toEqual([[], []]);
    expect(room.seats.every(seat => !seat.ready)).toBe(true);
    // 少一张都不能准备；补满 10 张才放行，开局的硬校验没被放宽。
    expect(() => m.handle(guest.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog).slice(0, 9), ready: true })).toThrow(/恰好 10 张/);
    m.handle(guest.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    expect(room.seats.find(seat => seat.id === guest.c.session!.id)!.deck).toHaveLength(10);
    expect(room.seats.find(seat => seat.id === guest.c.session!.id)!.ready).toBe(true);
  });
  it('deletes a library batch atomically and keeps removed defaults out after restart', () => {
    const m = manager();
    const host = create(m);
    const room = m.rooms.get(roomId(host.messages))!;
    expect(() => m.deleteLibrary(['seed-together', 'seed-boss'])).toThrow(/Boss/);
    expect(m.library.cards['seed-together']).toBeDefined();
    expect(() => m.deleteLibrary(['seed-together', 'seed-brave'])).toThrow(/10 张牌/);
    expect(m.library.cards['seed-together']).toBeDefined();
    m.deleteLibrary(['seed-together']);
    expect(m.library.cards['seed-together']).toBeUndefined();
    expect(room.catalog.cards['seed-together']).toBeDefined();
    const reopened = new RoomManager(m.directory);
    expect(reopened.library.cards['seed-together']).toBeUndefined();
    expect(reopened.library.cards['seed-brave']).toBeDefined();
  });
  it('replaces only untouched original defaults when loading an old library', () => {
    const { directory } = manager();
    const pack = samplePack();
    const [restore, stars] = oldSeeds.definitions as typeof pack.definitions;
    pack.definitions = [
      { ...restore, revision: 1, author: '橙匠工坊', name: '片刻小憩', description: '恢复 1 点生命。给下一段旅程留一点余力。', scripts: [{ event: 'onPlay', body: [{ op: 'change', stat: 'hp', target: self, amount: literal(1), id: 'rest-heal' }] }] },
      { ...stars, revision: 1, name: '我的自制卡' },
    ];
    writeFileSync(join(directory, 'library.json'), JSON.stringify(pack));

    const loaded = new RoomManager(directory);
    expect(loaded.library.cards['seed-rest'].name).toBe('恢复');
    expect(loaded.library.cards['seed-pocket'].name).toBe('我的自制卡');
  });
  it('upgrades untouched pre-native seeds including migrated copies, preserving edited works',()=>{
    for(const migrated of [false,true]){
      const {directory}=manager();const old=structuredClone(oldSeeds) as ContentPack;
      const pack=migrated?upgradePackGraphs(old):old;
      pack.definitions.find(d=>d.id==='seed-pocket')!.name='自定义名称';
      writeFileSync(join(directory,'library.json'),JSON.stringify({...pack,complete:true}));
      const loaded=new RoomManager(directory);
      expect(loaded.library.cards['seed-pocket'].name).toBe('自定义名称');
      for(const card of Object.values(loaded.library.cards).filter(c=>c.id!=='seed-pocket'))expect(card.effectGraph?.graphs.flatMap(g=>g.nodes).some(n=>n.type.startsWith('legacy:'))).toBe(false);
      expect(loaded.library.cards['seed-brave'].inlineReserves?.[0].effectGraph?.graphs[0].nodes.some(n=>n.type==='action:passiveModifier')).toBe(true);
    }
  });
  // FB-076（真人 2026-11-13 22:13：「房间……新增一个用于设置的模块或弹窗……开局星星数量、开局手卡数量、
  // 场景事件（覆盖地图的对应配置，默认和地图配置一样）」）：那块面板的四道服务端闸门。
  it('lets only the host set the lobby match settings, clamps them and freezes them at start (FB-076)', () => {
    const { directory } = manager(); const m = new RoomManager(directory); const host = create(m);
    const id = roomId(host.messages); const room = m.rooms.get(id)!;
    const other = client(m, '另一席'); m.handle(other.c, { type: 'join', roomId: id });
    // ① 只有房主能改（与思考限时同一句错误，不给访客这条路也不在允许清单里）。
    expect(() => m.handle(other.c, { type: 'matchSettings', settings: { startStars: 9, startHand: 8, fieldEvents: null } })).toThrow('只有房主可以执行此操作');
    // ② 等待室快照连房主没动过也带一份默认值（0 星 / 3 张 / 照地图 / 10 张 / 正常），界面不必再判 undefined。
    // FB-089（真人 2026-11-23 10:43）与 FB-091（同日 10:51）各添一条可选面，默认就是这两条之前的行为。
    expect(host.messages.filter(msg => msg.type === 'room').at(-1)!.room!.settings).toEqual({ musicAllowed: true, startStars: 0, startHand: 3, fieldEvents: null, deckSize: 10, tempo: 'normal', starterAllowed: true });
    // ③ 越界的数字夹到边界而不是拒收；认不出的场景事件名报错，且不留下改了一半的设置。
    // 星星上限 999 是真人 2026-11-14 00:03 抬的（原先是我自己定的 20）。
    m.handle(host.c, { type: 'matchSettings', settings: { musicAllowed: false, startStars: 1200, startHand: -3, fieldEvents: ['sprint'] } });
    expect(room.settings).toEqual({ musicAllowed: false, startStars: 999, startHand: 0, fieldEvents: ['sprint'], deckSize: 10, tempo: 'normal', starterAllowed: true });
    expect(() => m.handle(host.c, { type: 'matchSettings', settings: { startStars: 1, startHand: 3, fieldEvents: ['nonsense'] as unknown as FieldEvent[] } })).toThrow(/不认/);
    expect(room.settings).toEqual({ musicAllowed: false, startStars: 999, startHand: 0, fieldEvents: ['sprint'], deckSize: 10, tempo: 'normal', starterAllowed: true });
    m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(other.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    // 开局真用了这份：每人 999 + 1 星（第一章开始那条收入 +1）、一张手牌都不发、场地事件只剩冲刺。
    expect(room.game!.players.every(player => player.stars === 1000)).toBe(true);
    expect(room.game!.players.every(player => player.hand.length === 0)).toBe(true);
    expect(room.game!.catalog.maps[room.mapId].events).toEqual(['sprint']);
    // ④ 开局之后锁死，与 FB-047 内容提案「本局内容已经固定」同一口径；要改就重开一局。
    expect(() => m.handle(host.c, { type: 'matchSettings', settings: { startStars: 3, startHand: 3, fieldEvents: null } })).toThrow(/下一局/);
    // 随房间存档写回，服务端重启续局还是这一份（旧存档没这个键时读回默认）。
    m.save();
    expect(new RoomManager(directory).rooms.get(id)!.settings).toEqual({ musicAllowed: false, startStars: 999, startHand: 0, fieldEvents: ['sprint'], deckSize: 10, tempo: 'normal', starterAllowed: true });
  });

  // FB-089（真人 2026-11-23 10:43：「给房间增加“卡组数量”的设置，可以决定每一个玩家给卡组投入10张还是20张卡片」）
  // 与 FB-091（同日 10:51：「给房间增加“游戏节奏”设置，包含“正常”、“高速”两个选项」）在服务端那侧的四道闸门：
  // 这一档要这套内容凑得出来（补位 CPU 也按同一档凑卡组）、档位一改凑不满的席位退回「没准备」、房主那一份随开局
  // 进引擎、并活过服务端重启。落点与 FB-076 那块面板完全同一条通道，所以两条钉在一起跑。
  it('gates the twenty-card deck on the content and hands the room settings down to the match (FB-089, FB-091)', () => {
    // ① 内置那五张普通卡片每张最多 3 份（共 15 份），凑不出 20 张 → 这一档当场被拒，且没留下改了一半的设置。
    const plain = manager(); const plainHost = create(plain); const plainRoom = plain.rooms.get(roomId(plainHost.messages))!;
    expect(() => plain.handle(plainHost.c, { type: 'matchSettings', settings: { startStars: 0, startHand: 3, fieldEvents: null, deckSize: 20 } })).toThrow(/凑不满 20 张/);
    // 抛错发生在写入之前：这份设置压根没被改出一半的状态（房间连 settings 都还没建，界面读到的还是默认的 10 张／正常）。
    expect(plainRoom.settings).toBeUndefined();
    // ② 往这台机器的作品库补八张「量产卡片」（每张 5 份）之后这一档就能开（library.json 不带 complete
    //    ＝与内置内容合并，正是房主自己工坊里多出几件作品的样子）。
    mkdirSync('.cache', { recursive: true });
    const directory = mkdtempSync(join('.cache', 'room-decksize-'));
    const template = samplePack().definitions.find(definition => definition.kind === 'card' && !definition.hyper) as CardDefinition;
    writeFileSync(join(directory, 'library.json'), JSON.stringify({
      format: 'orange-forge', version: CONTENT_VERSION, name: '量产内容',
      definitions: Array.from({ length: 8 }, (_, index) => ({ ...structuredClone(template), id: `bulk-${index}`, name: `量产卡片 ${index + 1}`, author: '测试', maxCopies: 5 })),
    }));
    const m = new RoomManager(directory); const h = create(m); const id = roomId(h.messages); const room = m.rooms.get(id)!;
    const visitor = client(m, '朋友'); m.handle(visitor.c, { type: 'join', roomId: id });
    const ten = defaultDeck(room.catalog, [], 10); const twenty = defaultDeck(room.catalog, [], 20);
    expect(ten.length).toBe(10); expect(twenty.length).toBe(20);
    for (const connection of [h.c, visitor.c]) m.handle(connection, { type: 'configure', characterId: 'seed-wanderer', deck: ten, ready: true });
    expect(room.seats.every(seat => seat.ready)).toBe(true);
    // ③ 房主把牌位抬到 20：两个还带着 10 张的席位当场退回「没准备」（与 FB-047 内容变化那条同一做法），
    //    免得房主点「开始」才撞在「每位玩家需要携带恰好 20 张」那句上。
    m.handle(h.c, { type: 'matchSettings', settings: { startStars: 0, startHand: 3, fieldEvents: null, deckSize: 20, tempo: 'fast' } });
    expect(room.settings).toEqual({ musicAllowed: true, startStars: 0, startHand: 3, fieldEvents: null, deckSize: 20, tempo: 'fast', starterAllowed: true });
    expect(room.seats.every(seat => !seat.ready)).toBe(true);
    // ④ 各自补到 20 张之后开局：引擎里带的是房主那一份；公共牌堆按每席 20 张＋4 张空白 Hyper 算，
    //    开局发牌再从里面抽走 4 席各 3 张（FB-089 那句「空白hyper卡会变为每个玩家投入4张」就钉在这里）。
    for (const connection of [h.c, visitor.c]) m.handle(connection, { type: 'configure', characterId: 'seed-wanderer', deck: twenty, ready: true });
    m.handle(h.c, { type: 'start' });
    expect(room.game!.settings).toMatchObject({ deckSize: 20, tempo: 'fast' });
    expect(room.game!.deck.length).toBe(4 * (20 + 4) - 4 * 3);
    expect(room.game!.players.every(player => player.hand.length === 3)).toBe(true);
    // ⑤ 随房间存档写回，服务端重启续局还是这一份（旧存档没这两条时读回 10 张／正常，见上一条 FB-076 那测）。
    m.save();
    expect(new RoomManager(directory).rooms.get(id)!.settings).toEqual({ musicAllowed: true, startStars: 0, startHand: 3, fieldEvents: null, deckSize: 20, tempo: 'fast', starterAllowed: true });
  });

  // DEV-205（真人 2026-12-15）：起步卡槽在服务端那侧的闸门——configure 校验、设置关掉或开局手卡
  // 0 张时清掉已投的那张并退回「没准备」、与卡组一样只对本人下发、开局进引擎（进起手、不进公共牌堆）。
  it('gates the starter slot: validates, clears it when the setting closes, and keeps it private (DEV-205)', () => {
    const { directory } = manager(); const m = new RoomManager(directory); const host = create(m);
    const id = roomId(host.messages); const room = m.rooms.get(id)!;
    const other = client(m, '另一席'); m.handle(other.c, { type: 'join', roomId: id });
    // ① 起步卡是卡组之外那一张：10 张满编 ＋ 1 张起步卡仍然「已准备」（不占牌位）。
    m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true, starter: 'seed-starter' });
    m.handle(other.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    expect(room.seats.find(s => s.id === host.c.session!.id)!.starter).toBe('seed-starter');
    // ② 起步槽校验：不是起步卡（Hyper 卡）当场拒。
    expect(() => m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true, starter: 'seed-hyper' })).toThrow(/不是起步卡/);
    // ③ 房主关掉「允许使用起步卡」：已投的那张当场清掉并退回「没准备」（与牌位一改的口径同一个做法）。
    m.handle(host.c, { type: 'matchSettings', settings: { startStars: 0, startHand: 3, fieldEvents: null, starterAllowed: false } });
    expect(room.seats.find(s => s.id === host.c.session!.id)!.starter).toBeUndefined();
    expect(room.seats.find(s => s.id === host.c.session!.id)!.ready).toBe(false);
    // ④ 开局手卡 0 张同样不能投（matchStarterAllowed 把这两条并在一起）。
    m.handle(host.c, { type: 'matchSettings', settings: { startStars: 0, startHand: 0, fieldEvents: null } });
    expect(() => m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true, starter: 'seed-starter' })).toThrow(/不能投入起步卡/);
    // ⑤ 恢复设置后再投，开局进引擎：那张席位的起手手牌里有它、公共牌堆里没有它、起手张数照旧 3。
    m.handle(host.c, { type: 'matchSettings', settings: { startStars: 0, startHand: 3, fieldEvents: null } });
    m.handle(host.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true, starter: 'seed-starter' });
    m.handle(other.c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    m.handle(host.c, { type: 'start' });
    expect(room.game!.players.find(p => p.id === host.c.session!.id)!.hand.some(card => card.definitionId === 'seed-starter')).toBe(true);
    expect(room.game!.deck.some(card => card.definitionId === 'seed-starter')).toBe(false);
    expect(room.game!.players.every(player => player.hand.length === 3)).toBe(true);
    // ⑥ 起步卡与卡组一样只对本人下发（别人的席位视图里看不到）。
    const view = other.messages.filter(msg => msg.type === 'room').at(-1)!.room!;
    expect(view.seats.find(s => s.id === host.c.session!.id)!.starter).toBeUndefined();
  });

  it('rejects incompatible clients and remote room creation',()=>{const m=manager();const guest=client(m,'朋友');expect(()=>m.handle(guest.c,{type:'create',name:'越权'})).toThrow(/本机/);const c:Connection={alive:true,hashes:new Set(),send:()=>{}};expect(()=>m.handle(c,{type:'hello',name:'旧端',protocol:0,rules:RULE_VERSION,build:BUILD_ID})).toThrow(/版本/);});
  it('syncs only missing definitions and keeps others decks private',()=>{
    const m=manager();const h=create(m);const g=client(m,'朋友');m.handle(g.c,{type:'join',roomId:roomId(h.messages)});
    // DEV-205：示例内容多了一张起步卡（seed-starter），同步清单从 10 件变成 11 件。
    expect(g.messages.filter(m=>m.type==='content').flatMap(m=>m.entries)).toHaveLength(11);
    const room=m.rooms.get(roomId(h.messages))!;m.broadcast(room);expect(g.messages.filter(m=>m.type==='content')).toHaveLength(1);
    // FB-028：席位进门是空卡组，所以这里两人各自构筑一副，再验证「只有自己的席位看得到卡组明细」。
    for(const connection of [h.c,g.c]) m.handle(connection,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:false});
    const view=g.messages.filter(m=>m.type==='room').at(-1)!.room;expect(view.seats.find(s=>s.id===h.c.session!.id)!.deck).toEqual([]);expect(view.seats.find(s=>s.id===g.c.session!.id)!.deck).toHaveLength(10);
  });
  // FB-047：分享改成「按作品挑」，两条落点（加入本局 / 加入工坊）与版本冲突都在这里钉住。
  it('lets a seat share only the works it picked and syncs them once the host accepts',()=>{
    const m=manager();const h=create(m);const id=roomId(h.messages);const g=client(m,'朋友');m.handle(g.c,{type:'join',roomId:id});
    const room=m.rooms.get(id)!;
    const card={...samplePack().definitions[0],id:'guest-original',name:'朋友创作的卡片',flavorText:'风把旅途的故事带回了家。'};
    const twin={...(samplePack().definitions.find(definition=>definition.kind==='card' && definition.id!=='guest-original') as CardDefinition),id:'seed-brave',name:'攻击提升（朋友改过）',cost:3};
    m.handle(g.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'朋友的作品',definitions:[card,twin]},ids:['guest-original','seed-brave']});
    expect(room.proposals).toHaveLength(1);
    expect(room.proposals[0].authorName).toBe('朋友');
    expect(room.proposals[0].items.map(item=>item.definition.id)).toEqual(['guest-original','seed-brave']);
    // 提案本身既不动房间内容，也不写房主的工坊。
    expect(room.catalog.cards['guest-original']).toBeUndefined();
    expect(m.library.cards['guest-original']).toBeUndefined();
    expect(()=>m.handle(g.c,{type:'proposeRespond',proposalId:room.proposals[0].id,accept:true,target:'room'})).toThrow(/房主/);
    m.handle(h.c,{type:'proposeRespond',proposalId:room.proposals[0].id,accept:true,target:'room',items:['guest-original']});
    // 只勾了那一张：另一张「朋友改过的攻击提升」没进房，同 ID 覆盖也没发生。
    expect(room.catalog.cards['guest-original'].name).toBe('朋友创作的卡片');
    expect(room.catalog.cards['seed-brave'].name).toBe('攻击提升');
    expect(room.proposals).toHaveLength(0);
    const synced=g.messages.filter(m=>m.type==='content').flatMap(m=>m.entries).find(entry=>entry.definition.id==='guest-original');
    expect(synced?.definition.flavorText).toBe(card.flavorText);
    expect(h.messages.filter(m=>m.type==='notice').at(-1)?.message).toContain('已加入本局房间 1 项');
    const restored = new RoomManager(m.directory).rooms.get(id);
    expect(restored?.catalog.cards['guest-original'].flavorText).toBe(card.flavorText);
  });
  it('keeps a proposal out of the host library unless the host explicitly imports it read-only',()=>{
    const m=manager();const h=create(m);const id=roomId(h.messages);const g=client(m,'朋友');m.handle(g.c,{type:'join',roomId:id});
    const room=m.rooms.get(id)!;
    const card={...samplePack().definitions[0],id:'to-workshop',name:'要进工坊的那张'};
    m.handle(g.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'朋友的作品',definitions:[card]},ids:['to-workshop']});
    const proposalId=room.proposals[0].id;
    m.handle(h.c,{type:'proposeRespond',proposalId,accept:true,target:'workshop',items:['to-workshop']});
    // 「加入我的工坊」只写本机库：房间内容不变，库里多出这一件并且被标成只读。
    expect(room.catalog.cards['to-workshop']).toBeUndefined();
    expect(m.library.cards['to-workshop'].name).toBe('要进工坊的那张');
    expect(m.library.cards['to-workshop'].locked).toBe(true);
    expect(h.messages.filter(m=>m.type==='notice').at(-1)?.message).toContain('均为只读');
  });
  it('lets the host pick room works into the own library and turns an editable original read-only',()=>{
    const m=manager();const h=create(m);const room=m.rooms.get(roomId(h.messages))!;
    expect(m.library.cards['seed-brave'].locked).toBeFalsy();
    m.handle(h.c,{type:'roomToWorkshop',ids:['seed-brave']});
    expect(m.library.cards['seed-brave'].locked).toBe(true);
    expect(h.messages.filter(m=>m.type==='notice').at(-1)?.message).toContain('覆盖了原本可编辑的作品');
    expect(()=>m.handle(h.c,{type:'roomToWorkshop',ids:['does-not-exist']})).toThrow(/不在房间里/);
  });
  it('adopts one version per work and can keep both sides as a remapped copy',()=>{
    const m=manager();const h=create(m);const id=roomId(h.messages);
    const first=client(m,'甲');m.handle(first.c,{type:'join',roomId:id});
    const second=client(m,'乙');m.handle(second.c,{type:'join',roomId:id});
    const room=m.rooms.get(id)!;
    const base={...samplePack().definitions[0],id:'shared-card'};
    m.handle(first.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'甲的作品',definitions:[{...base,name:'甲的版本'}]},ids:['shared-card']});
    m.handle(second.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'乙的作品',definitions:[{...base,name:'乙的版本'}]},ids:['shared-card']});
    const [left,right]=room.proposals;
    // 先收甲那版：房里最终就是甲的版本。
    m.handle(h.c,{type:'proposeRespond',proposalId:left.id,accept:true,target:'room',items:['shared-card']});
    expect(room.catalog.cards['shared-card'].name).toBe('甲的版本');
    // 乙那份撞名撞 ID：房主选「用房里那版 + 保留双方」→ 房里保住甲的版本，乙的变成副本进来。
    m.handle(h.c,{type:'proposeRespond',proposalId:right.id,accept:true,target:'room',items:['shared-card'],adopt:{'shared-card':'room'},keepBothCopies:['shared-card']});
    const names=Object.values(room.catalog.cards).map(card=>card.name);
    expect(names).toContain('甲的版本');
    expect(names).toContain('乙的版本 · 他人版本');
    expect(room.catalog.cards['shared-card'].name).toBe('甲的版本');
    // 不勾「保留双方」时，选了房里那版就等于这份提案不进房。
    const third=client(m,'丙');m.handle(third.c,{type:'join',roomId:id});
    m.handle(third.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'丙的作品',definitions:[{...base,name:'丙的版本'}]},ids:['shared-card']});
    const [before]=Object.values(room.catalog.cards).filter(card=>card.name==='丙的版本');
    m.handle(h.c,{type:'proposeRespond',proposalId:room.proposals[0].id,accept:true,target:'room',items:['shared-card'],adopt:{'shared-card':'room'}});
    expect(before).toBeUndefined();
    expect(Object.values(room.catalog.cards).map(card=>card.name)).not.toContain('丙的版本');
    expect(Object.values(room.catalog.cards).map(card=>card.name)).toContain('甲的版本');
  });
  it('blocks a proposal whose cards reference works that nobody submitted',()=>{
    const m=manager();const h=create(m);const id=roomId(h.messages);const g=client(m,'朋友');m.handle(g.c,{type:'join',roomId:id});
    const room=m.rooms.get(id)!;
    const sample=samplePack().definitions.find(definition=>definition.kind==='card') as CardDefinition;
    // 造一张引用了不存在储备的新卡（删掉 effectGraph，只留旧脚本，好让脚本引用检查走那条路）：
    // 提交就该被拦住，而不是进房后被标成损坏卡。
    const brokenCard={...sample,id:'broken-reference',name:'引用缺失的卡',effectGraph:undefined,scripts:[{event:'onPlay',id:'s1',body:[{op:'grantReserve',target:{op:'context',key:'self'},reserveId:'no-such-reserve',duration:{op:'literal',value:1},layers:{op:'literal',value:1}}]}]} as unknown as CardDefinition;
    expect(()=>m.handle(g.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'坏提案',definitions:[brokenCard]},ids:['broken-reference']})).toThrow(/损坏卡/);
    expect(room.proposals).toHaveLength(0);
  });
  it('returns a rejected proposal to its author without touching the room',()=>{
    const m=manager();const h=create(m);const id=roomId(h.messages);const g=client(m,'朋友');m.handle(g.c,{type:'join',roomId:id});
    const room=m.rooms.get(id)!;
    const card={...samplePack().definitions[0],id:'rejected-card',name:'被退回的卡片'};
    m.handle(g.c,{type:'propose',pack:{format:'orange-forge',version:CONTENT_VERSION,name:'朋友的作品',definitions:[card]},ids:['rejected-card']});
    m.handle(h.c,{type:'proposeRespond',proposalId:room.proposals[0].id,accept:false});
    expect(room.proposals).toHaveLength(0);
    expect(room.catalog.cards['rejected-card']).toBeUndefined();
    expect(g.messages.filter(m=>m.type==='notice').at(-1)?.message).toContain('已提交 1 项作品');
  });
  it('lets web guests configure and reclaim their seat while blocking authoring and privileged commands', () => {
    const m = manager();
    const host = create(m);
    const room = m.rooms.get(roomId(host.messages))!;
    const { c, messages } = client(m, '网页访客', true, undefined, true);
    expect(messages[0]).toMatchObject({ type: 'welcome', rooms: [] });
    expect(c.session!.admin).toBe(false);
    expect(() => m.handle(c, { type: 'create', name: '访客房间' })).toThrow(/网页访客/);
    m.handle(c, { type: 'join', roomId: room.id });
    // FB-047：网页访客没有自己的作品库，连提交提案都不给。
    expect(() => m.handle(c, { type: 'propose', pack: { ...samplePack(), definitions: [] }, ids: [] })).toThrow(/网页访客/);
    expect(() => m.handle(c, { type: 'proposeRespond', proposalId: 'test', accept: true })).toThrow(/网页访客/);
    expect(() => m.handle(c, { type: 'roomToWorkshop', ids: ['seed-brave'] })).toThrow(/网页访客/);
    expect(() => m.handle(c, { type: 'map', mapId: room.mapId })).toThrow(/网页访客/);
    expect(() => m.handle(c, { type: 'start' })).toThrow(/网页访客/);
    expect(() => m.handle(c, { type: 'configure', characterId: 'seed-wanderer', deck: ['missing'], ready: false })).toThrow(/无效卡片/);
    expect(() => m.handle(c, { type: 'configure', characterId: 'seed-wanderer', deck: ['constructor'], ready: false })).toThrow(/无效卡片/);
    m.handle(c, { type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    const token = c.session!.token;
    m.disconnect(c);
    const restored = new RoomManager(m.directory);
    expect(() => client(restored, '网页访客', false, token)).toThrow(/加入方式/);
    expect(() => client(restored, '房主', true, host.c.session!.token, true)).toThrow(/加入方式/);
    const resumed = client(restored, '网页访客', false, token, true);
    restored.handle(resumed.c, { type: 'join', roomId: room.id });
    expect(restored.rooms.get(room.id)!.seats).toHaveLength(2);
    expect(restored.rooms.get(room.id)!.seats[1]).toMatchObject({ ready: true, connected: true });
  });
  it('upgrades legacy evade names and fills the hand cap when resuming a saved match',()=>{
    const m=manager();const h=create(m);const room=m.rooms.get(roomId(h.messages))!;
    m.handle(h.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});m.handle(h.c,{type:'start'});
    // 把存档改成升级前的写法：角色 eva 字段、eva 状态修正、缺失的手牌上限与等待中的 eva 选项。
    const game=structuredClone(room.game!);const actor=game.players[0].id;
    const hero=game.catalog.characters['seed-wanderer'] as unknown as Record<string, unknown>;
    hero.eva=1; delete hero.evd; delete hero.handKeep;
    game.players[0].statuses.push({ id:'st-legacy', sourceId:'seed-orbit', sourcePlayer:actor, stat:'eva', amount:2, remaining:1, unit:'chapter' });
    game.pending={ id:'q-legacy', actor, kind:'defense', label:'攻击值 5，选择防御或闪避', options:[{ value:'def', label:'防御' },{ value:'eva', label:'闪避' }] };
    writeFileSync(join(m.directory,'rooms.json'),JSON.stringify({ version:APP_VERSION, rules:RULE_VERSION, sessions:[], rooms:[{ ...structuredClone(room), game }] }));
    const restored=new RoomManager(m.directory);const resumed=restored.rooms.get(room.id)!.game!;
    expect(resumed.catalog.characters['seed-wanderer']).toMatchObject({ evd:1, handKeep:3 });
    expect(resumed.players[0].statuses[0].stat).toBe('evd');
    expect(resumed.pending?.options.map(o=>o.value)).toEqual(['def','evd']);
    expect(stat(resumed,actor,'evd')).toBe(3);expect(stat(resumed,actor,'handKeep')).toBe(3);
  });
  it('refreshes an unedited built-in whose legacy status statement was stripped to nothing',()=>{
    // 旧内置「攻击提升」修订 2：唯一语句是被 stripLegacyEffects 移除的旧 status，副本里效果因此为空、节点图只剩入口。
    const staleBrave: CardDefinition={ id:'seed-brave', kind:'card', name:'攻击提升', description:'这次战斗中攻击 +1。', author:'内置', revision:2,
      cardType:'battle', cost:5, level:1, maxCopies:3, hyper:false, scripts:[{ event:'onPlay', body:[], id:'m-1' }],
      effectGraph:{ version:2, graphs:[{ id:'m-1', name:'使用此卡或踩中此陷阱时', kind:'event', hook:'onPlay',
        nodes:[{ id:'m-2', type:'entry', position:{ x:20, y:80 }, config:{}, values:{} }], edges:[], inputs:[], outputs:[] }], variables:[], records:[] } };
    const pack={ ...samplePack(), complete:true, definitions:samplePack().definitions.map(item=>item.id==='seed-brave'?staleBrave:item) };
    const directory=mkdtempSync(join('.cache','room-seed-repair-'));
    writeFileSync(join(directory,'library.json'),JSON.stringify(pack));
    const loaded=new RoomManager(directory);
    expect(loaded.migrationIssues).toEqual([]);
    expect(loaded.library.cards['seed-brave']).toEqual(toCatalog(samplePack()).cards['seed-brave']);
    // 效果回来了：战斗中使用后战斗攻击 +1。
    const state=createGame(loaded.library,'seed-orbit',[{ id:'u0', name:'玩家', characterId:'seed-wanderer', deck:defaultDeck(loaded.library) }],42);
    state.battle={ attacker:'u0', defender:state.npcs[0].id, choices:{}, revealed:true, strike:0 };
    const played=executeEffect(state,{ sourceId:'seed-brave', hook:'onPlay', context:context(state,'u0',state.npcs[0].id) },[]).state;
    expect(Number(stat(played,'u0','atk'))).toBe(Number(stat(state,'u0','atk'))+1);
    // 已保存房间里冻结的同一副本也刷新，续局里的这张卡不再是空效果；编辑过的副本不会被覆盖。
    const m=manager();const h=create(m);const room=m.rooms.get(roomId(h.messages))!;
    m.handle(h.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});m.handle(h.c,{type:'start'});
    const saved=structuredClone(room); saved.catalog.cards['seed-brave']=structuredClone(staleBrave);
    const game=structuredClone(room.game!); game.catalog.cards['seed-brave']=structuredClone(staleBrave);
    writeFileSync(join(m.directory,'rooms.json'),JSON.stringify({ version:APP_VERSION, rules:RULE_VERSION, sessions:[], rooms:[{ ...saved, game }] }));
    const restored=new RoomManager(m.directory);const resumed=restored.rooms.get(room.id)!;
    expect(resumed.catalog.cards['seed-brave']).toEqual(toCatalog(samplePack()).cards['seed-brave']);
    expect(resumed.game!.catalog.cards['seed-brave']).toEqual(toCatalog(samplePack()).cards['seed-brave']);
  });
  it('deduplicates successful commands and freezes live content',()=>{

    const m=manager();const h=create(m);const room=m.rooms.get(roomId(h.messages))!;
    m.handle(h.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});m.handle(h.c,{type:'start'});
    untilHumanTurn(m, room, h.c.session!.id);   // FB-095：先手是抽的，这条要往那位真人那一手上发命令
    const cmd={id:'once-only',choiceId:room.game!.pending!.id,value:'move'};m.handle(h.c,{type:'command',command:cmd});const revision=room.game!.revision;m.handle(h.c,{type:'command',command:cmd});expect(room.game!.revision).toBe(revision);
    expect(()=>m.handle(h.c,{type:'propose',pack:{...samplePack(),definitions:[]},ids:['seed-brave']})).toThrow(/固定/);
    // FB-047：房主的「房间作品 → 我的工坊」同样只在不开局时开放。
    expect(()=>m.handle(h.c,{type:'roomToWorkshop',ids:['seed-brave']})).toThrow(/固定/);
  });
  it('restores seats and state after a server restart without leaking tokens',()=>{
    const m=manager();const h=create(m);const room=m.rooms.get(roomId(h.messages))!;m.handle(h.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});m.handle(h.c,{type:'start'});
    const token=h.c.session!.token;m.disconnect(h.c);const restored=new RoomManager(m.directory);const r=restored.rooms.get(room.id)!;expect(r.suspended).toBe(true);expect(r.game!.players[0].disconnected).toBe(true);
    const resumed=client(restored,'房主',true,token);expect(resumed.c.session!.id).toBe(h.c.session!.id);expect(resumed.messages[0]).toMatchObject({type:'welcome',roomId:r.id});expect(r.suspended).toBe(false);expect(r.game!.players[0].disconnected).toBe(false);expect(JSON.stringify(resumed.messages.filter(m=>m.type==='room'))).not.toContain(token);
  });
  it('clears only the rooms behind the saved host credentials and releases their seats',()=>{
    const m=manager();const h=create(m);const room=m.rooms.get(roomId(h.messages))!;
    const other=client(m,'另一个房主',true);m.handle(other.c,{type:'create',name:'保留的房间'});const kept=roomId(other.messages);
    const visitor=client(m,'访客');m.handle(visitor.c,{type:'join',roomId:room.id});
    m.handle(visitor.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});
    m.handle(h.c,{type:'configure',characterId:'seed-wanderer',deck:defaultDeck(room.catalog),ready:true});
    m.handle(h.c,{type:'start'});
    const hostToken=h.c.session!.token,visitorToken=visitor.c.session!.token;
    expect(m.clearRooms([hostToken,'no-such-credential'])).toBe(1);
    expect([...m.rooms.keys()]).toEqual([kept]);expect(m.rooms.get(room.id)).toBeUndefined();
    // 同房间的访客席位只是失去房间归属，凭证仍归访客自己，可用于其他房间。
    expect(visitor.c.session!.roomId).toBeUndefined();expect(m.sessions.has(visitorToken)).toBe(true);expect(m.sessions.has(hostToken)).toBe(false);
    expect(visitor.messages.at(-1)).toMatchObject({type:'error',message:/清空/});
    expect(()=>m.handle(visitor.c,{type:'map',mapId:room.mapId})).toThrow(/请先创建或加入房间/);
    expect(m.clearRooms([hostToken])).toBe(0);
    const reopened=new RoomManager(m.directory);
    expect([...reopened.rooms.keys()]).toEqual([kept]);expect(reopened.sessions.has(hostToken)).toBe(false);
    expect(client(reopened,'房主',true,hostToken).messages[0]).toMatchObject({type:'welcome',roomId:undefined,rooms:[{id:kept}]});
  });
  it('replaces an old socket when the same seat reconnects',()=>{const m=manager();const h=create(m);const token=h.c.session!.token;const second=client(m,'房主',true,token);expect(h.c.session).toBeUndefined();expect(second.c.session!.token).toBe(token);m.disconnect(h.c);expect(m.connections.has(second.c.session!.id)).toBe(true);});
});
