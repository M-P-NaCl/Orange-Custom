// Run against a local Wrangler instance with npm.cmd run relay:verify.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { WebSocket } from 'ws';
import { startGameService } from '../server/service';
import { APP_VERSION, BUILD_ID, PROTOCOL_VERSION, RULE_VERSION, type ServerMessage } from '../src/shared/types';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { relaySocket } from '../src/shared/relay';

class Peer {
  private queue: ServerMessage[] = [];
  private listeners = new Set<() => void>();
  latest?: Extract<ServerMessage, { type: 'room' }>;
  constructor(readonly ws: WebSocket) {
    ws.on('message', data => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      this.queue.push(message);
      if (message.type === 'room') {
        this.latest = message;
        const game = message.room.game;
        if (game && ws.readyState === WebSocket.OPEN)
          this.send({ type: 'presented', gameId: game.id, revision: game.revision, seq: game.events.at(-1)?.seq ?? 0, watching: false });
      }
      for (const listener of this.listeners) listener();
    });
    ws.on('error', () => {});
  }
  send(value: unknown) { this.ws.send(JSON.stringify(value)); }
  async wait<T extends ServerMessage['type']>(type: T, match: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true): Promise<Extract<ServerMessage, { type: T }>> {
    const location = new Error().stack;
    return new Promise((done, fail) => {
      const check = () => {
        const index = this.queue.findIndex(message => message.type === type && match(message as Extract<ServerMessage, { type: T }>));
        if (index < 0) return;
        clearTimeout(timer); this.listeners.delete(check);
        done(this.queue.splice(index, 1)[0] as Extract<ServerMessage, { type: T }>);
      };
      const timer = setTimeout(() => {
        this.listeners.delete(check);
        fail(new Error(`Timed out waiting for ${type}; queued: ${this.queue.map(message => message.type === 'error' ? message.message : message.type).slice(-12).join(', ')}\n${location}`));
      }, 15000);
      this.listeners.add(check); check();
    });
  }
  close() { this.ws.terminate(); }
}
async function connect(url: string, name: string, hostKey?: string, token?: string, origin?: string) {
  const ws = new WebSocket(url, origin ? { origin } : undefined);
  const peer = new Peer(ws);
  await new Promise<void>((done, fail) => { ws.once('open', done); ws.once('error', fail); });
  peer.send({ type: 'hello', protocol: PROTOCOL_VERSION, rules: RULE_VERSION, build: BUILD_ID, name, hostKey, token });
  return { peer, welcome: await peer.wait('welcome') };
}
test('local Cloudflare relay carries a host-authoritative match and reconnects seats', { timeout: 90000 }, async () => {
  const base = process.env.FORGE_TEST_RELAY_URL ?? 'http://127.0.0.1:8787';
  process.env.FORGE_CLOUDFLARE_RELAY_URL = base;
  mkdirSync('.cache', { recursive: true });
  const directory = mkdtempSync(resolve(join('.cache', 'relay-integration-')));
  const service = await startGameService({ dataDir: directory, localPort: 0, roomPort: 0, cpuMs: 50 });
  const peers: Peer[] = [];
  try {
    const origin = `http://127.0.0.1:${service.localPort}`;
    const config = await (await fetch(`${origin}/api/config`)).json();
    assert.equal(config.version, APP_VERSION);
    const host = await connect(`ws://127.0.0.1:${service.localPort}/room`, '房主', config.hostKey, undefined, origin);
    peers.push(host.peer);
    host.peer.send({ type: 'create', name: '公网联调' });
    const room = (await host.peer.wait('room')).room;
    async function api(action: string, roomId = room.id) {
      const response = await fetch(`${origin}/api/relay/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forge-Key': config.hostKey }, body: JSON.stringify({ roomId }) });
      assert.equal(response.status, 200); return response.json();
    }
    const { code } = await api('start');
    for (let i = 0; i < 100; i++) {
      const status = await (await fetch(`${origin}/api/relay/status?roomId=${room.id}`)).json();
      if (status.phase === 'online') break;
      if (i === 99) throw new Error('Relay did not become online');
      await new Promise(done => setTimeout(done, 100));
    }
    const url = relaySocket(base, 'client', code);
    const otherHost = await connect(`ws://127.0.0.1:${service.localPort}/room`, '另一房主', config.hostKey, undefined, origin);
    peers.push(otherHost.peer);
    otherHost.peer.send({ type: 'create', name: '独立房间' });
    const otherRoom = (await otherHost.peer.wait('room')).room;
    const other = await api('start', otherRoom.id);
    assert.notEqual(other.code, code);
    const guest = await connect(url, '访客'); peers.push(guest.peer);
    assert.deepEqual(guest.welcome.rooms, []);
    guest.peer.send({ type: 'join', roomId: other.code });
    await guest.peer.wait('error');
    guest.peer.send({ type: 'join', roomId: code });
    await guest.peer.wait('room', message => message.room.seats.length === 2);
    const watcher = await connect(url, '观众'); peers.push(watcher.peer);
    watcher.peer.send({ type: 'watch', roomId: code });
    await watcher.peer.wait('room', message => !!message.room.spectator);
    const deck = defaultDeck(toCatalog(samplePack()));
    for (const peer of [host.peer, guest.peer]) peer.send({ type: 'configure', characterId: 'seed-wanderer', deck, ready: true });
    await host.peer.wait('room', message => message.room.seats.every(seat => seat.ready));
    host.peer.send({ type: 'start' });
    const game = await guest.peer.wait('room', message => !!message.room.game);
    assert.equal(game.room.seats.find(seat => seat.id !== guest.welcome.playerId)?.deck.length, 0);
    let turn: { peer: Peer; choice: NonNullable<NonNullable<typeof game.room.game>['pending']>; revision: number } | undefined;
    for (let i = 0; i < 200 && !turn; i++) {
      for (const player of [host, guest]) {
        const current = player.peer.latest?.room.game;
        if (current?.pending?.actor === player.welcome.playerId && current.pending.options.length)
          turn = { peer: player.peer, choice: current.pending, revision: current.revision };
      }
      if (!turn) await new Promise(done => setTimeout(done, 50));
    }
    assert.ok(turn, 'No playable turn arrived');
    turn.peer.send({ type: 'command', command: { id: 'relay-test-command', choiceId: turn.choice.id, value: turn.choice.options[0].value } });
    await turn.peer.wait('room', message => (message.room.game?.revision ?? 0) > turn!.revision);
    guest.peer.send({ type: 'chat', text: '公网聊天' });
    await host.peer.wait('room', message => !!message.room.chat?.some(chat => chat.text === '公网聊天'));
    guest.peer.close();
    const resumed = await connect(url, '访客', undefined, guest.welcome.token); peers.push(resumed.peer);
    assert.equal(resumed.welcome.playerId, guest.welcome.playerId);
    await resumed.peer.wait('room', message => !!message.room.game);
    resumed.peer.send({ type: 'join', roomId: 'FFFFFFFFFFFFFFFF' });
    await resumed.peer.wait('error');
    await api('stop');
    await api('stop', otherRoom.id);
    assert.equal((await (await fetch(`${origin}/api/relay/status?roomId=${room.id}`)).json()).phase, 'closed');
    assert.equal(APP_VERSION.length > 0, true);
  } finally {
    for (const peer of peers) peer.close();
    await service.stop();
    if (dirname(resolve(directory)) === resolve('.cache') && basename(directory).startsWith('relay-integration-'))
      rmSync(directory, { recursive: true, force: true });
  }
});
