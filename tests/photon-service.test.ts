import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RealtimeClient, CreateClientOptions, CreateRoomOptions, EventOptions, JoinRoomOptions, Properties } from '@photonengine/realtime-core';
import { WebSocket, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhotonService } from '../server/photon';
import { RoomManager } from '../server/rooms';
import { BUILD_ID, CONTENT_VERSION, PROTOCOL_VERSION, RULE_VERSION, type ClientMessage, type ServerMessage } from '../src/shared/types';
import { defaultDeck } from '../src/shared/sample';
import { PHOTON_DEFAULT_APP_ID } from '../src/shared/photon';

const APP_ID = '11111111-1111-4111-8111-111111111111';
class LocalSocket extends EventEmitter {
  readyState = 1;
  messages: (ServerMessage | { type: 'photon'; phase: string })[] = [];
  pause() {} resume() {}
  send(data: string) { this.messages.push(JSON.parse(data)); }
  close() { if (this.readyState !== 1) return; this.readyState = 3; this.emit('close'); }
  input(value: ClientMessage) { this.emit('message', Buffer.from(JSON.stringify(value))); }
  welcome() { return this.messages.filter(m => m.type === 'welcome').at(-1)!; }
  view() { return this.messages.filter(m => m.type === 'room').at(-1)!; }
}
interface CloudRoom { name: string; props: Properties; visible: boolean; open: boolean; players: Map<number, FakeClient>; next: number }
class FakeCloud {
  rooms = new Map<string, CloudRoom>(); clients: FakeClient[] = [];
  factory = async (options: CreateClientOptions) => { const client = new FakeClient(this, options); this.clients.push(client); return client as unknown as RealtimeClient; };
}
class FakeClient extends EventEmitter {
  isConnected = false; isDisposed = false; userId = ''; bestRegion = ''; number = 0; cloudRoom?: CloudRoom;
  constructor(private cloud: FakeCloud, readonly options: CreateClientOptions) { super(); }
  once(event: string | symbol, listener: ((...args: any[]) => void) | { signal: AbortSignal }): any {
    if (typeof listener === 'function') return super.once(event, listener);
    return new Promise((resolve, reject) => {
      const cleanup = () => { this.off(event, joined); listener.signal.removeEventListener('abort', aborted); };
      const joined = () => { cleanup(); resolve(undefined); };
      const aborted = () => { cleanup(); reject(new Error('Aborted')); };
      this.on(event, joined); listener.signal.addEventListener('abort', aborted, { once: true });
    });
  }
  onEvent(code: number, callback: (event: { senderNumber: number; data: Uint8Array }) => void) { this.on(`event:${code}`, callback); }
  async availableRegions() { return [{ code: 'hk' }, { code: 'eu' }]; }
  async selectRegion(region: string) { this.bestRegion = region; }
  async connect(options: { auth: { userId: string }; serverAddress: string }) {
    expect(options.serverAddress).toBe('ns.photonengine.io:443');
    expect(this.options.useAlternativePorts).toBe(true);
    this.userId = options.auth.userId; this.isConnected = true;
  }
  async reconnect() { this.isConnected = true; }
  get isInRoom() { return this.isConnected && !!this.cloudRoom; }
  get localPlayer() { return { number: this.number, userId: this.userId, isInactive: !this.isConnected }; }
  get cachedRoomList() { return [...this.cloud.rooms.values()].filter(r => r.visible).map(r => ({ name: r.name, isOpen: r.open, customProperties: r.props })); }
  get room() {
    const r = this.cloudRoom; if (!r || !this.isConnected) return null;
    return {
      name: r.name, customProperties: r.props, get isVisible() { return r.visible; },
      getPlayer: (number: number) => { const p = r.players.get(number); return p && { number, userId: p.userId, isInactive: !p.isConnected }; },
      setProperties: (props: Properties) => { Object.assign(r.props, props); return true; },
      setVisible: (visible: boolean) => { r.visible = visible; return true; },
      setOpen: (open: boolean) => { r.open = open; return true; },
    };
  }
  async createRoom(name: string, options: CreateRoomOptions) {
    if (this.cloud.rooms.has(name)) throw { code: 'roomAlreadyExists' };
    const room: CloudRoom = { name, props: { ...options.customProperties }, visible: !!options.isVisible, open: !!options.isOpen, players: new Map(), next: 1 };
    this.cloud.rooms.set(name, room); this.enter(room); return this.room;
  }
  async joinRoom(name: string, options?: JoinRoomOptions) {
    const room = this.cloud.rooms.get(name); if (!room) throw { code: 'roomNotFound' };
    const old = [...room.players.values()].find(player => player.userId === this.userId);
    if (old && !old.isConnected && !options?.rejoin) throw { code: 'alreadyJoined', codeValue: 25 };
    if (options?.rejoin && !old) throw { code: 'rejoinNotFound' };
    this.enter(room); return this.room;
  }
  async leaveRoom(willComeBack = false) {
    const room = this.cloudRoom; this.cloudRoom = undefined;
    if (!willComeBack) room?.players.delete(this.number);
    for (const peer of room?.players.values() ?? []) peer.emit('playerLeft', { playerNumber: this.number, isInactive: willComeBack });
  }
  private enter(room: CloudRoom) {
    this.cloudRoom = room;
    this.number = [...room.players.entries()].find(([, p]) => p.userId === this.userId)?.[0] ?? room.next++;
    room.players.set(this.number, this);
    for (const peer of room.players.values()) if (peer !== this) peer.emit('playerJoined', { player: this.localPlayer });
  }
  sendEvent(code: number, data: Uint8Array, options: EventOptions) {
    for (const actor of options.targetPlayers ?? []) {
      const peer = this.cloudRoom?.players.get(actor);
      if (peer?.isConnected) queueMicrotask(() => peer.emit(`event:${code}`, { senderNumber: this.number, data: data.slice() }));
    }
    return true;
  }
  lose() { this.isConnected = false; this.emit('disconnected', { cause: 'timeoutDisconnect' }); for (const peer of this.cloudRoom?.players.values() ?? []) if (peer !== this) { peer.emit('playerLeft', { playerNumber: this.number, isInactive: true }); peer.emit('masterClientChanged', { oldMasterNumber: this.number, newMasterNumber: peer.number }); } }
  dispose() { this.isDisposed = true; this.lose(); }
}

const dirs: string[] = []; const services: PhotonService[] = [];
afterEach(() => { services.splice(0).forEach(service => service.stop()); dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })); });
async function instance(cloud: FakeCloud) {
  const dir = mkdtempSync(join(tmpdir(), 'orange-photon-')); dirs.push(dir);
  const manager = new RoomManager(dir), service = new PhotonService(manager, cloud.factory); services.push(service);
  await service.control({ action: 'config', config: { enabled: true, appId: APP_ID, region: 'hk' } });
  return { manager, service };
}
const hello = (name: string, token?: string): ClientMessage => ({ type: 'hello', name, token, build: BUILD_ID, protocol: PROTOCOL_VERSION, rules: RULE_VERSION });
async function attach(service: PhotonService, options: object, name: string, token?: string) {
  const ws = new LocalSocket(); await service.attach(ws as unknown as WebSocket, options); ws.input(hello(name, token));
  await vi.waitFor(() => expect(ws.welcome()).toBeDefined()); return ws;
}

describe('Photon room adapter with isolated real rule services', () => {
  it('restores the bundled App ID while preserving the saved enable flag and region', async () => {
    vi.stubEnv('FORGE_PHOTON_APP_ID', undefined);
    try {
      const cloud = new FakeCloud(), { service } = await instance(cloud);
      await service.control({ action: 'config', config: { enabled: false, appId: APP_ID, region: 'eu' } });
      const state = await service.control({ action: 'resetAppId' });
      expect(state.config).toEqual({ enabled: false, appId: PHOTON_DEFAULT_APP_ID, region: 'eu' });
      expect(PHOTON_DEFAULT_APP_ID).toMatch(/^[a-f0-9-]{36}$/i);
      expect(cloud.clients).toHaveLength(0);
    } finally { vi.unstubAllEnvs(); }
  });
  it('reports the original disconnect cause instead of a pending-operation error', async () => {
    const cloud = new FakeCloud();
    const directory = mkdtempSync(join(tmpdir(), 'orange-photon-failure-')); dirs.push(directory);
    const service = new PhotonService(new RoomManager(directory), async options => {
      const client = await cloud.factory(options);
      Object.defineProperty(client, 'disconnectCause', { get: () => 'exceptionOnConnect' });
      const failure = () => Object.assign(new Error('Disconnected while operation was pending'), { code: 'disconnected' });
      client.availableRegions = async () => { throw failure(); };
      client.connect = async () => { throw failure(); };
      return client;
    });
    services.push(service);
    await service.control({ action: 'config', config: { enabled: true, appId: APP_ID, region: 'hk' } });
    await expect(service.control({ action: 'lobby', region: 'hk' })).rejects.toThrow('exceptionOnConnect');
    expect(service.state().error).not.toContain('operation was pending');
    expect(cloud.clients[0].isDisposed).toBe(true);
  });
  it('buffers the initial browser hello while the cloud connection is still opening', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud);
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>(resolve => server.once('listening', resolve));
    server.on('connection', ws => { void host.service.attach(ws, { mode: 'host', region: 'hk' }); });
    const address = server.address() as { port: number };
    const browser = new WebSocket(`ws://127.0.0.1:${address.port}`);
    const messages: ServerMessage[] = [];
    browser.on('message', bytes => messages.push(JSON.parse(bytes.toString())));
    try {
      await new Promise<void>(resolve => browser.once('open', () => { browser.send(JSON.stringify(hello('browser'))); resolve(); }));
      await vi.waitFor(() => expect(messages.some(m => m.type === 'welcome')).toBe(true));
    } finally { browser.terminate(); host.service.stop(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });
  it('runs four clients, shares large proposals, protects hands and resumes from disk with a new code', async () => {
    const cloud = new FakeCloud(); const host = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk', visible: true }, 'host');
    h.input({ type: 'create', name: 'Photon test' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const code = host.service.state().invite!, id = h.view().room.id;
    const visitors = await Promise.all([instance(cloud), instance(cloud), instance(cloud)]);
    const sockets: LocalSocket[] = [];
    for (const [i, visitor] of visitors.entries()) {
      const ws = await attach(visitor.service, { mode: 'join', region: 'hk', code }, `player-${i}`);
      ws.input({ type: 'join', roomId: code }); sockets.push(ws);
      await vi.waitFor(() => expect(ws.view()?.room.seats.length).toBe(i + 2));
    }
    const room = host.manager.rooms.get(id)!;
    // A valid 1px WebP with an ignorable RIFF JUNK chunk approaches the image byte cap.
    const pixel = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
    const artwork = Buffer.alloc(74_000); pixel.copy(artwork); artwork.writeUInt32LE(artwork.length - 8, 4); artwork.write('JUNK', pixel.length); artwork.writeUInt32LE(artwork.length - pixel.length - 8, pixel.length + 4);
    const image = `data:image/webp;base64,${artwork.toString('base64')}`;
    const cards = Array.from({ length: 8 }, (_, i) => ({ ...structuredClone(room.catalog.cards['seed-pocket']), id: `photon-${i}`, name: `card-${i}`, image }));
    sockets[0].input({ type: 'propose', ids: cards.map(c => c.id), pack: { format: 'orange-forge', version: CONTENT_VERSION, name: 'large transfer', definitions: cards } });
    await vi.waitFor(() => expect(room.proposals).toHaveLength(1), { timeout: 5000 });
    h.input({ type: 'proposeRespond', proposalId: room.proposals[0].id, accept: true, target: 'room', items: cards.map(c => c.id) });
    await vi.waitFor(() => expect(room.catalog.cards['photon-7']).toBeDefined());
    expect(room.catalog.cards['photon-7'].image).toBe(image);
    for (const ws of [h, ...sockets]) ws.input({ type: 'configure', characterId: 'seed-wanderer', deck: defaultDeck(room.catalog), ready: true });
    await vi.waitFor(() => expect(room.seats.every(s => s.ready)).toBe(true));
    h.input({ type: 'start' }); await vi.waitFor(() => expect(sockets.every(ws => !!ws.view()?.room.game)).toBe(true), { timeout: 5000 });
    for (const ws of sockets) {
      const view = ws.view().room.game!;
      expect(view.players.filter(p => p.id !== view.you).every(p => p.hand.length === 0)).toBe(true);
    }
    expect(cloud.clients[0].room!.isVisible).toBe(false);
    const actor = room.game!.pending!.actor, player = [h, ...sockets].find(ws => ws.welcome().playerId === actor)!;
    const pending = room.game!.pending!;
    player.input({ type: 'command', command: { id: 'photon-command', choiceId: pending.id, value: pending.options[0].value } });
    await vi.waitFor(() => expect(room.game!.pending?.id).not.toBe(pending.id));
    h.close(); expect(room.suspended).toBe(true);
    const h2 = await attach(host.service, { mode: 'host', region: 'hk', visible: true }, 'host', h.welcome().token);
    await vi.waitFor(() => expect(room.suspended).toBe(false));
    expect(h2.view().room.id).toBe(id);
    const saved = host.service.state().saved[0]; host.service.stop();
    const restoredManager = new RoomManager(host.manager.directory), restored = new PhotonService(restoredManager, cloud.factory); services.push(restored);
    await attach(restored, { mode: 'host', region: 'hk', visible: saved.visible, resume: saved.token }, 'host', saved.token);
    expect(restored.state().invite).not.toBe(code); expect(restoredManager.rooms.get(id)?.game).toBeDefined();
  });
  it('defaults to private rooms and lists only public waiting rooms in the selected region', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud), browser = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host'); h.input({ type: 'create', name: 'private' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    await browser.service.control({ action: 'lobby', region: 'hk' }); expect(browser.service.state().rooms).toEqual([]);
    await host.service.control({ action: 'visibility', visible: true }); expect(browser.service.state().rooms[0].name).toBe('private');
    await expect(host.service.control({ action: 'reset' })).rejects.toThrow();
  });
  it('retires a public cloud room before removing the local waiting room (FB-124)', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud), browser = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk', visible: true }, 'host');
    h.input({ type: 'create', name: 'retire public room' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    await browser.service.control({ action: 'lobby', region: 'hk' });
    expect(browser.service.state().rooms).toHaveLength(1);
    const room = cloud.clients[0].cloudRoom!;
    await host.service.control({ action: 'disconnect' });
    expect(host.manager.rooms.has(h.view().room.id)).toBe(false);
    expect(room.props.ready).toBe(false); expect(room.visible).toBe(false); expect(room.open).toBe(false);
    expect(room.players.size).toBe(0); expect(browser.service.state().rooms).toEqual([]);
    expect(host.service.state().phase).toBe('idle');
  });
  it('can disconnect after cloud creation but before a local room exists (FB-124)', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud);
    await attach(host.service, { mode: 'host', region: 'hk' }, 'host');
    await expect(host.service.control({ action: 'disconnect' })).resolves.toMatchObject({ phase: 'idle' });
    expect(cloud.clients[0].isDisposed).toBe(true);
  });
  it('ignores queued cloud events while the SDK room snapshot is unavailable (FB-124, FB-126)', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host');
    h.input({ type: 'create', name: 'room lifecycle' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const client = cloud.clients[0];
    const invalidRoom = { getPlayer: () => { throw new Error('Not in a room: the client has left the room this Room object belongs to'); } };
    const room = vi.spyOn(client, 'room', 'get').mockReturnValue(invalidRoom as never);
    expect(() => client.emit('event:121', { senderNumber: 2, data: new Uint8Array([1]) })).not.toThrow();
    room.mockRestore();
    const leave = vi.spyOn(client, 'leaveRoom').mockImplementation(async () => {
      client.emit('disconnected', { cause: 'disconnectByClientLogic' });
      client.emit('playerLeft', { playerNumber: 2 });
      client.emit('event:121', { senderNumber: 2, data: new Uint8Array([1]) });
    });
    await expect(host.service.control({ action: 'disconnect' })).resolves.toMatchObject({ phase: 'idle' });
    expect(leave).toHaveBeenCalledOnce();
    expect(client.listenerCount('roomJoined')).toBe(0);
  });
  it('forwards a browser hello even if a host pause arrived during attach (FB-126)', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud), visitor = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host');
    h.input({ type: 'create', name: 'pause during handshake' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const ws = new LocalSocket();
    await visitor.service.attach(ws as unknown as WebSocket, { mode: 'join', region: 'hk', code: host.service.state().invite });
    cloud.clients[1].emit('event:123', { senderNumber: 1, data: Buffer.from(JSON.stringify({ paused: true })) });
    expect(visitor.service.state().phase).toBe('reconnecting');
    ws.input(hello('visitor'));
    await vi.waitFor(() => expect(ws.welcome()).toBeDefined());
  });
  it('does not accept a remote host token or grant local management privileges', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud), visitor = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host'); h.input({ type: 'create', name: 'secure' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const ws = await attach(visitor.service, { mode: 'join', region: 'hk', code: host.service.state().invite }, 'visitor');
    ws.input({ type: 'join', roomId: 'ignored' }); await vi.waitFor(() => expect(ws.view()).toBeDefined());
    expect([...host.manager.sessions.values()].filter(s => s.admin).map(s => s.id)).toEqual([h.welcome().playerId]);
    ws.input({ type: 'hello', name: 'spoof', token: h.welcome().token, hostKey: host.manager.hostKey, build: BUILD_ID, protocol: PROTOCOL_VERSION, rules: RULE_VERSION });
    await vi.waitFor(() => expect(host.manager.rooms.get(h.view().room.id)?.seats[1].connected).toBe(false));
    expect(host.manager.rooms.get(h.view().room.id)?.hostId).toBe(h.welcome().playerId);
  });
  it('pauses on host network loss, ignores MasterClient migration and reconnects the original host', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud), visitor = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host'); h.input({ type: 'create', name: 'recovery' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const code = host.service.state().invite!;
    const ws = await attach(visitor.service, { mode: 'join', region: 'hk', code }, 'visitor'); ws.input({ type: 'join', roomId: code }); await vi.waitFor(() => expect(ws.view()).toBeDefined());
    const room = host.manager.rooms.get(h.view().room.id)!;
    const playerId = ws.welcome().playerId;
    ws.close();
    const refreshed = await attach(visitor.service, { mode: 'join', region: 'hk', code }, 'visitor', ws.welcome().token);
    await vi.waitFor(() => expect(refreshed.view()).toBeDefined());
    expect(refreshed.welcome().playerId).toBe(playerId);
    expect(refreshed.welcome().rooms).toEqual([]);
    visitor.service.stop();
    const restarted = new PhotonService(visitor.manager, cloud.factory); services.push(restarted);
    const restartedSocket = await attach(restarted, { mode: 'join', region: 'hk', code }, 'visitor', ws.welcome().token);
    expect(restartedSocket.welcome().playerId).toBe(playerId);
    cloud.clients[0].lose();
    expect(room.suspended).toBe(true); expect(host.service.state().phase).toBe('reconnecting');
    expect(room.hostId).toBe(h.welcome().playerId);
    await vi.waitFor(() => expect(host.service.state().phase).toBe('room'), { timeout: 5000 });
    await vi.waitFor(() => expect(restarted.state().phase).toBe('room'), { timeout: 5000 });
    expect(room.suspended).toBe(false); expect(host.service.state().invite).toBe(code);
    expect(room.hostId).toBe(h.welcome().playerId);
  });
  it('recovers repeated socket loss when Core rejoins but its reconnect promise stays pending', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host');
    h.input({ type: 'create', name: 'pending reconnect' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const client = cloud.clients[0], invite = host.service.state().invite;
    const reconnect = vi.spyOn(client, 'reconnect').mockImplementation(() => {
      client.isConnected = true; queueMicrotask(() => client.emit('roomJoined'));
      return new Promise<void>(() => {});
    });
    for (let i = 0; i < 2; i++) {
      client.lose();
      await vi.waitFor(() => expect(host.service.state().phase).toBe('room'), { timeout: 5000 });
      expect(host.service.state().invite).toBe(invite);
      expect(client.listenerCount('roomJoined')).toBe(0);
    }
    expect(reconnect).toHaveBeenCalledTimes(2);
  });
  it('recovers the guest socket even while already waiting for a disconnected host', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud), visitor = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host');
    h.input({ type: 'create', name: 'both disconnected' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    const ws = await attach(visitor.service, { mode: 'join', region: 'hk', code: host.service.state().invite }, 'visitor');
    ws.input({ type: 'join', roomId: host.service.state().invite! }); await vi.waitFor(() => expect(ws.view()).toBeDefined());
    h.close();
    await vi.waitFor(() => expect(visitor.service.state().phase).toBe('reconnecting'));
    const reconnect = vi.spyOn(cloud.clients[1], 'reconnect');
    cloud.clients[1].lose();
    await vi.waitFor(() => expect(reconnect).toHaveBeenCalledOnce(), { timeout: 5000 });
    await vi.waitFor(() => expect(visitor.service.state().phase).toBe('room'));
  });
  it('does not restore a stopped service after an in-flight reconnect finishes', async () => {
    const cloud = new FakeCloud(), host = await instance(cloud);
    const h = await attach(host.service, { mode: 'host', region: 'hk' }, 'host');
    h.input({ type: 'create', name: 'cancel reconnect' }); await vi.waitFor(() => expect(h.view()).toBeDefined());
    let finish!: () => void;
    const reconnect = vi.spyOn(cloud.clients[0], 'reconnect').mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    cloud.clients[0].lose();
    await vi.waitFor(() => expect(reconnect).toHaveBeenCalledOnce(), { timeout: 5000 });
    host.service.stop(); finish();
    await new Promise(resolve => setImmediate(resolve));
    expect(host.service.state().phase).toBe('idle');
    expect(host.service.state().invite).toBeUndefined();
    expect(cloud.clients[0].listenerCount('roomJoined')).toBe(0);
  });
});
