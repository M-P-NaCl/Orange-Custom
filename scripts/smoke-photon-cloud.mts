import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { WebSocket } from 'ws';
import { PhotonService } from '../server/photon.ts';
import { RoomManager } from '../server/rooms.ts';
import { BUILD_ID, CONTENT_VERSION, PROTOCOL_VERSION, RULE_VERSION, type ClientMessage, type ServerMessage } from '../src/shared/types.ts';
import { defaultDeck } from '../src/shared/sample.ts';

// Explicit opt-in: reads configuration only when --config is provided; all writes
// go to fresh .cache directories. Never changes the user's running game or saves.
const configIndex = process.argv.indexOf('--config');
const config = configIndex >= 0 ? JSON.parse(readFileSync(process.argv[configIndex + 1], 'utf8')) : { appId: process.env.FORGE_PHOTON_APP_ID, region: 'hk' };
assert.ok(config.appId, 'Provide FORGE_PHOTON_APP_ID or --config <photon.json>');
mkdirSync('.cache', { recursive: true });
const root = mkdtempSync(resolve('.cache/photon-cloud-'));
// Opt-in fault injection affects only sockets in this isolated smoke process.
// Keep real SDK reconnect behavior: the in-memory adapter cannot reproduce 1039.
const interruptTransport = process.argv.includes('--interrupt-transport');
const cloudSockets = new Set<WebSocket>();
let abnormalCloses = 0;
const originalEmit = WebSocket.prototype.emit;
if (interruptTransport) WebSocket.prototype.emit = function (event: string | symbol, ...args: any[]) {
  if (event === 'open') cloudSockets.add(this);
  if (event === 'close') { cloudSockets.delete(this); if (args[0] === 1006) abnormalCloses++; }
  return originalEmit.call(this, event, ...args);
};
class HarnessSocket extends EventEmitter {
  readyState = 1;
  messages: ServerMessage[] = [];
  pause() {} resume() {}
  send(value: string) { this.messages.push(JSON.parse(value)); }
  close() { if (this.readyState === 1) { this.readyState = 3; this.emit('close'); } }
  input(value: ClientMessage) { this.emit('message', Buffer.from(JSON.stringify(value))); }
  welcome() { return this.messages.filter(m => m.type === 'welcome').at(-1); }
  view() { return this.messages.filter(m => m.type === 'room').at(-1); }
}
async function until(check: () => unknown, label: string, timeout = 30_000) {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > timeout) throw new Error(`Timeout: ${label}`); await new Promise(resolve => setTimeout(resolve, 50)); }
}
// A valid block can use four 10-second ACK waits. Large queued content and the
// hello behind it must outlive that transport budget; 30s stopped live transfers
// mid-retry (observed at 81,920 / 99,856 bytes), before the adapter could finish.
const transferTimeout = 60_000;
const instances: { service: PhotonService; manager: RoomManager; ws: HarnessSocket }[] = [];
const deadline = setTimeout(() => { console.error('Cloud smoke timed out'); instances.forEach(i => i.service.stop()); process.exitCode = 1; }, 150_000);
try {
  for (let i = 0; i < 4; i++) {
    const directory = join(root, `player-${i}`); mkdirSync(directory);
    const manager = new RoomManager(directory), service = new PhotonService(manager);
    instances.push({ manager, service, ws: new HarnessSocket() });
    await service.control({ action: 'config', config: { appId: config.appId, enabled: true, region: config.region ?? 'hk' } });
  }
  const host = instances[0];
  const hello = (i: number): ClientMessage => ({ type: 'hello', name: `cloud-${i}`, build: BUILD_ID, protocol: PROTOCOL_VERSION, rules: RULE_VERSION });
  await host.service.attach(host.ws as unknown as WebSocket, { mode: 'host', region: config.region ?? 'hk' });
  host.ws.input(hello(0)); await until(() => host.ws.welcome(), 'host hello');
  host.ws.input({ type: 'create', name: 'Photon cloud smoke' }); await until(() => host.ws.view(), 'create room');
  const code = host.service.state().invite!;
  console.log('PASS create private room');
  const visitor = instances[1];
  await visitor.service.control({ action: 'lobby', region: config.region ?? 'hk' });
  assert.ok(!visitor.service.state().rooms.some(r => r.code === code));
  await host.service.control({ action: 'visibility', visible: true });
  await until(() => visitor.service.state().rooms.some(r => r.code === code), 'public lobby listing');
  await host.service.control({ action: 'visibility', visible: false });
  console.log('PASS lobby visibility');
  for (let i = 1; i < 4; i++) {
    const { service, ws } = instances[i];
    await service.attach(ws as unknown as WebSocket, { mode: 'join', region: config.region ?? 'hk', code });
    ws.input(hello(i)); await until(() => ws.welcome(), `hello ${i}`);
    ws.input({ type: 'join', roomId: code }); await until(() => ws.view()?.room.seats.length === i + 1, `join ${i}`);
  }
  console.log('PASS four players join');
  const room = host.manager.rooms.get(host.ws.view()!.room.id)!;
  const pixel = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
  const artwork = Buffer.alloc(74_000); pixel.copy(artwork); artwork.writeUInt32LE(artwork.length - 8, 4); artwork.write('JUNK', pixel.length); artwork.writeUInt32LE(artwork.length - pixel.length - 8, pixel.length + 4);
  const card = { ...structuredClone(room.catalog.cards['seed-pocket']), id: 'cloud-smoke-card', name: 'Cloud smoke artwork', image: `data:image/webp;base64,${artwork.toString('base64')}` };
  visitor.ws.input({ type: 'propose', ids: [card.id], pack: { format: 'orange-forge', version: CONTENT_VERSION, name: 'cloud-smoke', definitions: [card] } });
  await until(() => room.proposals.length === 1, 'artwork upload', transferTimeout);
  host.ws.input({ type: 'proposeRespond', proposalId: room.proposals[0].id, accept: true, target: 'room', items: [card.id] });
  await until(() => room.catalog.cards[card.id], 'accept artwork');
  await until(() => instances.slice(1).every(i => i.ws.messages.some(m => m.type === 'content' && m.entries.some(e => e.definition.id === card.id && e.definition.image === card.image))), 'artwork download', transferTimeout);
  console.log('PASS near-limit artwork round trip');
  for (const { ws } of instances) ws.input({ type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
  await until(() => room.seats.every(s => s.ready), 'ready'); host.ws.input({ type: 'start' });
  await until(() => instances.every(i => i.ws.view()?.room.game), 'match start');
  for (const { ws } of instances) { const game = ws.view()!.room.game!; assert.ok(game.players.filter(p => p.id !== game.you).every(p => p.hand.length === 0)); }
  const pending = room.game!.pending!;
  const actor = instances.find(i => i.ws.welcome()!.playerId === pending.actor)!;
  actor.ws.input({ type: 'command', command: { id: 'cloud-command', choiceId: pending.id, value: pending.options[0].value } });
  await until(() => room.game!.pending?.id !== pending.id, 'game command');
  console.log('PASS match start, private hands and game command');
  if (interruptTransport) {
    const actors = instances.map(i => i.ws.welcome()!.playerId);
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal(cloudSockets.size, instances.length);
      const closes = abnormalCloses;
      const welcomes = instances.map(i => i.ws.messages.filter(m => m.type === 'welcome').length);
      for (const socket of cloudSockets) socket.terminate();
      // Per-client callbacks need not expose the same transient phase at once.
      await until(() => abnormalCloses === closes + instances.length, 'abnormal socket closes');
      await until(() => cloudSockets.size === instances.length && instances.every(i => i.service.state().phase === 'room'), 'cloud transport recovery');
      await until(() => instances.slice(1).every((i, n) => i.ws.messages.filter(m => m.type === 'welcome').length > welcomes[n + 1]), 'fresh guest handshakes');
      await until(() => !room.suspended && room.seats.every(seat => seat.connected), 'seat recovery');
      assert.equal(host.service.state().invite, code);
      assert.deepEqual(instances.map(i => i.ws.welcome()!.playerId), actors);
      for (const { ws } of instances) {
        const game = ws.view()!.room.game!;
        assert.ok(game.players.filter(p => p.id !== game.you).every(p => p.hand.length === 0));
      }
      console.log(`PASS 1039 transport recovery ${attempt}/3: original room, seats and private hands`);
    }
  }
  const token = visitor.ws.welcome()!.token, playerId = visitor.ws.welcome()!.playerId;
  visitor.ws.close(); visitor.ws = new HarnessSocket();
  await visitor.service.attach(visitor.ws as unknown as WebSocket, { mode: 'join', region: config.region ?? 'hk', code });
  visitor.ws.input({ ...hello(1), token } as ClientMessage);
  await until(() => visitor.ws.welcome(), 'browser refresh', transferTimeout);
  assert.equal(visitor.ws.welcome()!.playerId, playerId);
  visitor.service.stop(); visitor.service = new PhotonService(visitor.manager); visitor.ws = new HarnessSocket();
  await visitor.service.attach(visitor.ws as unknown as WebSocket, { mode: 'join', region: config.region ?? 'hk', code });
  assert.equal(visitor.ws.readyState, 1, visitor.service.state().error);
  visitor.ws.input({ ...hello(1), token } as ClientMessage);
  await until(() => visitor.ws.welcome(), 'player process restart', transferTimeout);
  assert.equal(visitor.ws.welcome()!.playerId, playerId);
  console.log('PASS browser refresh and player process restart');
  console.log('Cloud smoke passed', { directory: root, diagnostics: host.service.state().diagnostics });
} finally {
  clearTimeout(deadline); instances.forEach(i => i.service.stop());
  if (interruptTransport) WebSocket.prototype.emit = originalEmit;
}
