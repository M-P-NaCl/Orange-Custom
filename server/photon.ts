import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { RealtimeClient, CreateClientOptions } from '@photonengine/realtime-core';
import type { WebSocket } from 'ws';
import { BUILD_ID, PROTOCOL_VERSION, RULE_VERSION, type ClientMessage, type ServerMessage } from '../src/shared/types';
import { PHOTON_DEFAULT_APP_ID, PHOTON_REGIONS, parsePhotonCode, type PhotonConfig, type PhotonOptions, type PhotonSavedRoom, type PhotonState } from '../src/shared/photon';
import { t } from '../src/shared/text';
import { incoming } from './incoming';
import { RoomManager, type Connection } from './rooms';
import { PHOTON_ACK_EVENT, PHOTON_DATA_EVENT, PhotonTransfer, TransferWindow } from './photonTransfer';

const configSchema = z.object({ enabled: z.boolean(), appId: z.union([z.literal(''), z.string().uuid()]), region: z.enum(PHOTON_REGIONS) });
const optionsSchema = z.object({ mode: z.enum(['host', 'join']), region: z.enum(PHOTON_REGIONS), code: z.string().max(100).optional(), visible: z.boolean().optional(), resume: z.string().max(128).optional() });
const appVersion = `oc-photon-1:${PROTOCOL_VERSION}:${RULE_VERSION}:${BUILD_ID}`;
// Core 6.0.2 still defaults its name-server socket to 19093 even with alternative
// ports enabled. Pin the official WSS 443 endpoint; region redirects use 443 too.
const nameServer = 'ns.photonengine.io:443';
const STATUS_EVENT = 123;
type Factory = (options: CreateClientOptions) => Promise<RealtimeClient>;
const factory: Factory = async options => (await import('@photonengine/realtime-core')).createRealtimeClient(options);
interface Saved extends PhotonSavedRoom { appId: string }

/** One cloud connection per local game instance; the browser never owns the pump. */
export class PhotonService {
  private config: PhotonConfig;
  private saved: Saved[] = [];
  private identity: string;
  private client?: RealtimeClient;
  private departing = false;
  private epoch = 0;
  private phase: PhotonState['phase'] = 'idle';
  private error?: string;
  private region = 'hk';
  private options?: PhotonOptions;
  private cloudRoom?: string;
  private hostActor?: number;
  private local?: WebSocket;
  private self?: Connection;
  private roomId?: string;
  private peers = new Map<number, { transfer: PhotonTransfer; connection?: Connection; startedAt: number; messages: number }>();
  private window = new TransferWindow();
  private progress?: PhotonState['progress'];
  private lastHello?: Extract<ClientMessage, { type: 'hello' }>;
  private recovering?: ReturnType<typeof setTimeout>;
  private recoveryEpoch?: number;
  private uploading?: number;
  private uploadWaiters: { actor: number; resolve: () => void }[] = [];
  private locked = false;
  private pauseAt?: number;
  private recoveryPlayers = new Set<string>();
  private recoveryDeadline = 0;
  private recoveryHold?: ReturnType<typeof setTimeout>;
  private totals = { sentBytes: 0, receivedBytes: 0, retries: 0, peakQueuedBytes: 0 };
  constructor(private manager: RoomManager, private makeClient: Factory = factory) {
    const defaults = this.defaults();
    this.config = defaults;
    try { this.config = configSchema.parse(JSON.parse(readFileSync(this.path('photon.json'), 'utf8'))); } catch {}
    this.region = this.config.region;
    try { this.saved = JSON.parse(readFileSync(this.path('photon-rooms.json'), 'utf8')); } catch {}
    const identityPath = this.path('photon-identity');
    this.identity = existsSync(identityPath) ? readFileSync(identityPath, 'utf8').trim() : randomUUID();
    if (!existsSync(identityPath)) writeFileSync(identityPath, this.identity);
  }
  private defaults(): PhotonConfig { return { enabled: true, appId: process.env.FORGE_PHOTON_APP_ID ?? PHOTON_DEFAULT_APP_ID, region: 'hk' }; }
  private path(file: string) { return join(this.manager.directory, file); }
  state(): PhotonState {
    return {
      config: { ...this.config }, phase: this.statusPhase(), error: this.error, visible: !!this.options?.visible, region: this.region,
      invite: this.cloudRoom ? `OC1:${this.region}:${this.cloudRoom}` : undefined,
      rooms: this.phase === 'lobby' ? (this.client?.cachedRoomList ?? []).filter(r => r.isOpen && r.customProperties.ready === true && r.customProperties.running === false).map(r => ({
        code: `OC1:${this.region}:${r.name}`, name: String(r.customProperties.name ?? '').slice(0, 40), count: Number(r.customProperties.count ?? 0), running: false,
      })).slice(0, 100) : [],
      saved: this.saved.filter(s => s.appId === this.config.appId && this.manager.rooms.has(s.id)).map(({ appId: _, ...s }) => s), progress: this.progress,
      diagnostics: [...this.peers.values()].reduce((total, peer) => ({ sentBytes: total.sentBytes + peer.transfer.diagnostics.sentBytes, receivedBytes: total.receivedBytes + peer.transfer.diagnostics.receivedBytes, retries: total.retries + peer.transfer.diagnostics.retries, peakQueuedBytes: Math.max(total.peakQueuedBytes, peer.transfer.diagnostics.peakQueuedBytes) }), { ...this.totals }),
    };
  }
  private statusPhase(): PhotonState['phase'] {
    return this.phase === 'room' && this.options?.mode === 'host' && !!this.roomId && !!this.manager.rooms.get(this.roomId)?.suspended ? 'reconnecting' : this.phase;
  }
  private notify() {
    if (this.local?.readyState === 1) this.local.send(JSON.stringify({ type: 'photon', phase: this.statusPhase(), error: this.error, invite: this.state().invite, progress: this.progress }));
  }
  async control(input: unknown) {
    if (this.locked) throw new Error(t('photon.busy'));
    this.locked = true;
    try {
      const request = z.discriminatedUnion('action', [
        z.object({ action: z.literal('config'), config: configSchema }), z.object({ action: z.literal('reset') }),
        z.object({ action: z.literal('resetAppId') }),
        z.object({ action: z.literal('lobby'), region: z.enum(PHOTON_REGIONS) }), z.object({ action: z.literal('disconnect') }),
        z.object({ action: z.literal('visibility'), visible: z.boolean() }),
      ]).parse(input);
      if (request.action === 'disconnect') {
        // Retire discovery before leave can delete the local waiting room.
        this.retireRoom();
        try {
          if (this.options?.mode === 'join' && this.hostActor && this.phase === 'room') await this.peer(this.hostActor).transfer.send({ type: 'leave' }).catch(() => {});
          if (this.options?.mode === 'host' && this.self?.session?.roomId && this.manager.rooms.has(this.self.session.roomId)) this.manager.handle(this.self, { type: 'leave' });
          if (this.client?.isInRoom) {
            this.departing = true;
            let timeout: ReturnType<typeof setTimeout> | undefined;
            try { await Promise.race([this.client.leaveRoom(false).catch(() => {}), new Promise<void>(resolve => { timeout = setTimeout(resolve, 3000); })]); }
            finally { clearTimeout(timeout); }
          }
        } finally { this.stop(); }
      }
      else if (request.action === 'visibility') {
        if (this.options?.mode !== 'host' || !this.roomId) throw new Error(t('photon.busy'));
        this.options.visible = request.visible; this.publish(); this.persist();
      } else {
        if (this.options) throw new Error(t('photon.busy'));
        if (request.action === 'lobby') await this.connect(request.region);
        else { this.stop(); this.config = request.action === 'reset' ? this.defaults() : request.action === 'resetAppId' ? { ...this.config, appId: this.defaults().appId } : request.config; writeFileSync(this.path('photon.json'), JSON.stringify(this.config)); }
      }
      return this.state();
    } catch (error) { this.error = error instanceof Error ? error.message : String(error); throw error; }
    finally { this.locked = false; }
  }
  private async connect(region: string) {
    if (!this.config.enabled || !z.string().uuid().safeParse(this.config.appId).success) throw new Error(t('photon.missing'));
    if (this.client?.isConnected && this.region === region) return;
    this.disposeClient();
    this.departing = false;
    const epoch = this.epoch;
    this.region = region; this.phase = 'connecting'; this.error = undefined; this.notify();
    const client = await this.makeClient({ appId: this.config.appId, appVersion, protocol: 'wss', useAlternativePorts: true, regionSelection: 'select' });
    if (epoch !== this.epoch) { client.dispose(); throw new Error('Photon connection cancelled'); }
    this.client = client;
    client.on('disconnected', ({ cause }) => { if (this.client === client && !this.departing) this.lost(String(cause)); });
    client.on('playerLeft', ({ playerNumber }) => {
      if (this.client !== client || this.departing) return;
      if (this.options?.mode === 'host') this.dropPeer(playerNumber);
      else if (playerNumber === this.hostActor) this.lost(t('photon.host_missing'));
    });
    client.on('playerJoined', ({ player }) => {
      if (this.client !== client || this.departing) return;
      if (this.options?.mode === 'join' && player.number === this.hostActor && this.lastHello) {
        this.phase = 'room'; this.error = undefined; this.dropPeer(player.number); this.sendRemote(this.lastHello); this.notify();
      }
    });
    for (const code of [PHOTON_DATA_EVENT, PHOTON_ACK_EVENT, STATUS_EVENT]) client.onEvent(code, ({ senderNumber, data }) => {
      if (this.client !== client || this.departing || !client.isInRoom || !(data instanceof Uint8Array) || !this.options || senderNumber === client.localPlayer.number) return;
      if (this.options.mode === 'join' && senderNumber !== this.hostActor) return;
      // Core can dispatch queued events while its room snapshot is already gone,
      // before roomLeft/disconnected has completed. Never let that kill Node.
      try { const sender = client.room?.getPlayer(senderNumber); if (!sender || sender.isInactive) return; }
      catch { return; }
      if (code === STATUS_EVENT) {
        if (this.options.mode !== 'join' || data.length > 512) return;
        try {
          const status = z.object({ paused: z.boolean() }).parse(JSON.parse(Buffer.from(data).toString('utf8')));
          this.phase = status.paused ? 'reconnecting' : 'room'; this.error = status.paused ? t('photon.host_missing') : undefined; this.notify();
        } catch { this.lost('Invalid Photon status'); }
        return;
      }
      this.peer(senderNumber).transfer.receive(code, data);
    });
    client.on('error', error => { if (this.client === client && !this.departing) { this.error = error.code; this.notify(); } });
    try {
      const regions = client.availableRegions();
      const connected = client.connect({ auth: { userId: this.identity }, serverAddress: nameServer });
      // Observe both promises immediately: failures must not produce unhandled rejections.
      void connected.catch(() => {});
      const available = await regions;
      if (!available.some(r => r.code === region)) throw new Error(`Photon region unavailable: ${region}`);
      await client.selectRegion(region); await connected;
      if (epoch !== this.epoch) throw new Error('Photon connection cancelled');
      this.phase = 'lobby'; this.error = undefined;
    } catch (error) {
      const cause = client.isDisposed ? undefined : client.disconnectCause;
      if (this.client === client) { this.disposeClient(); this.phase = 'error'; }
      if ((error as { code?: string }).code === 'disconnected' && cause && cause !== 'none') throw new Error(t('photon.connection_failed', { reason: cause }), { cause: error });
      throw error;
    }
  }
  async attach(ws: WebSocket, raw: unknown) {
    if (this.locked) { ws.close(1013); return; }
    ws.pause();
    ws.on('error', () => {});
    this.locked = true;
    try {
      const options = optionsSchema.parse(raw);
      if (this.options && (this.options.mode !== options.mode || this.options.region !== options.region || (options.mode === 'join' && this.options.code !== options.code))) throw new Error(t('photon.busy'));
      if (!this.options) {
        if (options.mode === 'host' && options.resume) {
          const saved = this.saved.find(s => s.appId === this.config.appId && s.token === options.resume);
          if (!saved || !this.manager.rooms.has(saved.id)) throw new Error(t('photon.room_expired'));
          this.roomId = saved.id;
        }
        await this.connect(options.region);
        this.options = options;
        if (options.mode === 'host') {
          for (let attempt = 0; attempt < 4; attempt++) {
            this.cloudRoom = randomBytes(6).toString('hex').toUpperCase();
            try {
              await this.client!.createRoom(this.cloudRoom, { maxPlayers: 24, isVisible: false, isOpen: true, playerTtlMs: 120_000, emptyRoomTtlMs: 120_000, publishUserId: true,
                customProperties: { owner: this.identity, actor: 0, ready: false, running: false, name: '', count: 0 }, lobbyProperties: ['ready', 'running', 'name', 'count'] });
              break;
            } catch (error) { if ((error as { code?: string }).code !== 'roomAlreadyExists' || attempt === 3) throw error; }
          }
          this.hostActor = this.client!.localPlayer.number;
          this.client!.room!.setProperties({ actor: this.hostActor });
        } else {
          const parsed = parsePhotonCode(options.code ?? '');
          if (parsed.region !== options.region) throw new Error(t('photon.invalid_code'));
          this.cloudRoom = parsed.room;
          const room = await this.joinNamedRoom(parsed.room);
          this.hostActor = Number(room.customProperties.actor);
          const host = room.getPlayer(this.hostActor);
          if (!host || host.isInactive || host.userId !== room.customProperties.owner || room.customProperties.ready !== true) throw new Error(t('photon.host_missing'));
        }
      }
      if (ws.readyState !== 1) throw new Error('Photon local connection cancelled');
      const previous = this.local; this.local = ws; previous?.close(1000);
      this.phase = 'room'; this.error = undefined;
      if (options.mode === 'host') {
        if (this.self) this.manager.disconnect(this.self);
        this.self = { hashes: new Set(), alive: true, send: message => this.deliverLocal(message) };
      }
      let inbox = Promise.resolve();
      ws.on('message', bytes => { inbox = inbox.then(async () => {
        if (this.local !== ws) return;
        const message = incoming.parse(JSON.parse(bytes.toString())) as ClientMessage;
        if (message.type === 'hello') this.lastHello = message;
        if (options.mode === 'host') {
          // Only this authenticated loopback socket may assert the host key.
          if (message.type === 'hello') {
            if (this.roomId && this.manager.sessions.get(message.token ?? '')?.id !== this.manager.rooms.get(this.roomId)?.hostId) throw new Error(t('photon.busy'));
            message.hostKey = this.manager.hostKey;
          }
          this.manager.handle(this.self!, message);
          if (this.self?.session?.roomId) this.roomId = this.self.session.roomId;
          if (this.roomId) { this.resumeRoom(); this.persist(); this.publish(); }
        } else {
          if (message.type === 'hello') delete message.hostKey;
          this.sendRemote(message);
        }
        if (message.type === 'leave') { this.pauseRoom(); this.stop(); }
      }).catch(error => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: t('photon.failed', { error: error instanceof Error ? error.message : String(error) }) })); }); });
      ws.on('close', () => {
        if (this.local !== ws) return;
        this.local = undefined;
        if (options.mode === 'host') { this.pauseRoom(); if (this.self) this.manager.disconnect(this.self); }
        else if (this.phase === 'room' && this.hostActor) { void this.peer(this.hostActor).transfer.send({ type: 'transportDetached' }).catch(() => {}); }
      });
      this.notify();
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error); this.phase = 'error';
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: t('photon.failed', { error: this.error }) }));
      ws.close(1008);
      this.stop(false);
    } finally { this.locked = false; ws.resume(); }
  }
  private async joinNamedRoom(name: string) {
    try { return await this.client!.joinRoom(name); }
    catch (error) {
      // A restarted local process still owns its inactive Photon user slot.
      // Cloud 32749 maps to alreadyJoined in Core 6.0.2 (some SDKs use slotError).
      // Explicit rejoin restores that same inactive user slot.
      if (!['alreadyJoined', 'slotError'].includes((error as { code?: string }).code ?? '')) throw error;
      return await this.client!.joinRoom(name, { rejoin: true });
    }
  }
  private peer(actor: number) {
    const existing = this.peers.get(actor); if (existing) return existing;
    if (this.peers.size >= 24) throw new Error('Photon peer limit');
    const peer = { transfer: undefined as unknown as PhotonTransfer, connection: undefined as Connection | undefined, startedAt: Date.now(), messages: 0 };
    peer.transfer = new PhotonTransfer((code, data) => {
      if (!this.client?.isInRoom || !this.client.sendEvent(code, data, { targetPlayers: [actor], reliable: true, caching: 'doNotCache' })) throw new Error('Photon send failed');
    }, async value => {
      if (this.options?.mode === 'host') {
        if (!this.roomId || !this.self?.session || this.phase !== 'room') throw new Error(t('photon.host_missing'));
        if (value && typeof value === 'object' && (value as { type?: string }).type === 'transportDetached') { if (peer.connection) this.manager.disconnect(peer.connection); peer.connection = undefined; return; }
        if (Date.now() - peer.startedAt > 10_000) { peer.startedAt = Date.now(); peer.messages = 0; }
        if (++peer.messages > 80) throw new Error(t('server.http.rate_limited'));
        const message = incoming.parse(value) as ClientMessage;
        if (peer.connection?.session?.roomId && peer.connection.session.roomId !== this.roomId) throw new Error('Photon connection room scope mismatch');
        if (message.type === 'hello') delete message.hostKey;
        if (message.type === 'join' || message.type === 'watch') message.roomId = this.roomId;
        if (message.type === 'hello' && message.token) {
          const session = this.manager.sessions.get(message.token);
          if (session && (session.roomId !== this.roomId || session.id === this.manager.rooms.get(this.roomId)?.hostId)) throw new Error('Photon session scope mismatch');
        }
        if (message.type === 'hello' && peer.connection?.session) { this.manager.disconnect(peer.connection); peer.connection = undefined; }
        if (!peer.connection) peer.connection = { hashes: new Set(), alive: true, send: reply => { void peer.transfer.send(reply.type === 'welcome' ? { ...reply, rooms: [] } : reply).catch(() => {}); } };
        try {
          this.manager.handle(peer.connection, message);
          if (message.type === 'hello' && peer.connection.session) { this.recoveryPlayers.delete(peer.connection.session.id); this.resumeRoom(); }
          this.publish();
        }
        catch (error) { void peer.transfer.send({ type: 'error', message: error instanceof Error ? error.message : String(error) }).catch(() => {}); }
      } else if (value && typeof value === 'object' && (value as { type?: string }).type === 'photonPause') {
        this.phase = (value as { paused?: boolean }).paused ? 'reconnecting' : 'room';
        this.error = this.phase === 'reconnecting' ? t('photon.host_missing') : undefined; this.notify();
      } else this.deliverLocal(value as ServerMessage);
      this.finishUpload(actor);
    }, error => {
      console.warn('Photon transfer failed', { actor, error: error.message }); this.dropPeer(actor);
      if (this.options?.mode === 'join') this.lost(error.message);
    }, this.window, progress => { this.progress = progress; }, 10_000, async total => {
      if (this.options?.mode !== 'host' || total <= 8192) return;
      if (this.uploading !== undefined && this.uploading !== actor) await new Promise<void>(resolve => this.uploadWaiters.push({ actor, resolve }));
      else this.uploading = actor;
    });
    this.peers.set(actor, peer); return peer;
  }
  private sendRemote(message: ClientMessage) {
    // A browser can reattach while the host's pause notification is in flight.
    // Its hello must still reach the host, or no welcome can ever resume it.
    if (!this.hostActor || (this.phase !== 'room' && message.type !== 'hello')) { this.notify(); return; }
    void this.peer(this.hostActor).transfer.send(message).catch(() => {});
  }
  private deliverLocal(message: ServerMessage) {
    if (this.options?.mode === 'join' && message.type === 'welcome' && this.lastHello) this.lastHello = { ...this.lastHello, token: message.token };
    if (this.local?.readyState === 1) this.local.send(JSON.stringify(message));
    if (this.options?.mode === 'host' && message.type === 'room') { this.roomId = message.room.id; this.publish(); }
  }
  private publish() {
    if (this.options?.mode !== 'host' || !this.client?.isInRoom || !this.roomId) return;
    const room = this.manager.rooms.get(this.roomId); if (!room) return;
    const running = !!room.game && !room.game.ended;
    const properties = { name: room.name, count: room.seats.length, running, ready: !room.suspended };
    const current = this.client.room!.customProperties;
    if (Object.entries(properties).some(([key, value]) => current[key] !== value)) this.client.room!.setProperties(properties);
    const visible = !!this.options.visible && !running && !room.suspended;
    if (this.client.room!.isVisible !== visible) this.client.room!.setVisible(visible);
  }
  private retireRoom() {
    if (this.options?.mode !== 'host' || !this.client?.isInRoom) return;
    this.client.room!.setProperties({ ready: false });
    this.client.room!.setVisible(false);
    this.client.room!.setOpen(false);
  }
  private persist() {
    if (!this.roomId || !this.self?.session || this.options?.mode !== 'host') return;
    const room = this.manager.rooms.get(this.roomId); if (!room) return;
    this.saved = this.saved.filter(s => s.id !== this.roomId || s.appId !== this.config.appId);
    this.saved.push({ id: room.id, name: room.name, token: this.self.session.token, appId: this.config.appId, region: this.region, visible: !!this.options.visible });
    const path = this.path('photon-rooms.json'); writeFileSync(path, JSON.stringify(this.saved));
  }
  private pauseRoom() {
    if (this.options?.mode !== 'host' || !this.roomId) return;
    const room = this.manager.rooms.get(this.roomId);
    if (room && !room.suspended) {
      room.suspended = true; this.pauseAt = Date.now(); this.manager.save(); this.publish();
      this.sendPause(true);
    }
  }
  private resumeRoom() {
    if (this.options?.mode !== 'host' || !this.roomId || this.phase !== 'room' || this.local?.readyState !== 1) return;
    const room = this.manager.rooms.get(this.roomId); if (!room) return;
    if (this.recoveryPlayers.size && Date.now() < this.recoveryDeadline) return;
    clearTimeout(this.recoveryHold); this.recoveryHold = undefined; this.recoveryPlayers.clear();
    const paused = !!this.pauseAt || !!room.suspended;
    const elapsed = this.pauseAt ? Date.now() - this.pauseAt : 0;
    if (room.pendingTimer) room.pendingTimer.deadline += elapsed;
    if (room.timerPresentationWait) room.timerPresentationWait.since += elapsed;
    if (room.presentationHold) room.presentationHold.since += elapsed;
    this.pauseAt = undefined; room.suspended = false;
    if (paused) { this.sendPause(false); this.manager.broadcast(room); this.manager.save(); this.publish(); this.notify(); }
  }
  private sendPause(paused: boolean) {
    if (!this.client?.isInRoom) return;
    const data = Buffer.from(JSON.stringify({ paused }));
    for (const actor of this.peers.keys()) this.client.sendEvent(STATUS_EVENT, data, { targetPlayers: [actor], reliable: true, caching: 'doNotCache' });
  }
  private dropPeer(actor: number) {
    const peer = this.peers.get(actor); if (!peer) return;
    peer.transfer.close(); if (peer.connection) this.manager.disconnect(peer.connection);
    this.totals.sentBytes += peer.transfer.diagnostics.sentBytes; this.totals.receivedBytes += peer.transfer.diagnostics.receivedBytes; this.totals.retries += peer.transfer.diagnostics.retries; this.totals.peakQueuedBytes = Math.max(this.totals.peakQueuedBytes, peer.transfer.diagnostics.peakQueuedBytes);
    this.peers.delete(actor);
    this.finishUpload(actor);
    const waiting = this.uploadWaiters.filter(item => item.actor === actor);
    this.uploadWaiters = this.uploadWaiters.filter(item => item.actor !== actor);
    waiting.forEach(item => item.resolve());
  }
  private finishUpload(actor: number) {
    if (this.uploading !== actor) return;
    const next = this.uploadWaiters.shift(); this.uploading = next?.actor; next?.resolve();
  }
  private lost(reason: string) {
    // Waiting for the host and recovering our own cloud socket are distinct:
    // a guest can lose its socket while already displaying the host's pause.
    if (this.recoveryEpoch === this.epoch || this.phase === 'idle') return;
    this.phase = this.options ? 'reconnecting' : 'error'; this.error = reason; this.pauseRoom(); this.notify();
    if (this.options?.mode === 'host') {
      this.recoveryPlayers = new Set([...this.peers.values()].flatMap(peer => peer.connection?.session ? [peer.connection.session.id] : []));
      this.recoveryDeadline = Date.now() + 12_000;
      clearTimeout(this.recoveryHold);
      this.recoveryHold = setTimeout(() => this.resumeRoom(), 12_000);
    }
    for (const actor of [...this.peers.keys()]) this.dropPeer(actor);
    if (!this.options || this.recovering) return;
    const client = this.client, options = this.options, cloudRoom = this.cloudRoom, epoch = this.epoch;
    if (!client || !cloudRoom) return;
    this.recoveryEpoch = epoch;
    const active = () => this.client === client && this.options === options && this.epoch === epoch;
    const retry = async () => {
      if (!active()) return;
      this.recovering = undefined;
      try {
        if (!client.isConnected) {
          // Core 6.0.2 can emit roomJoined after reconnect while leaving the
          // reconnect promise pending. The room event also confirms recovery.
          const controller = new AbortController();
          try {
            const joined = client.once('roomJoined', { signal: controller.signal });
            await Promise.race([client.reconnect(), joined]);
          } finally { controller.abort(); }
        }
        if (!active()) return;
        if (!client.isInRoom) {
          try { await client.joinRoom(cloudRoom, { rejoin: true }); }
          catch (error) { if (!active() || options.mode === 'host') throw error; await client.joinRoom(cloudRoom); }
        }
        if (!active()) return;
        if (options.mode === 'host') {
          if (client.localPlayer.number !== this.hostActor) throw new Error(t('photon.room_expired'));
          this.resumeRoom(); this.publish();
        } else if (!client.room?.getPlayer(this.hostActor!) || client.room.getPlayer(this.hostActor!)?.isInactive) throw new Error(t('photon.host_missing'));
        this.phase = 'room'; this.error = undefined;
        if (options.mode === 'host') { this.resumeRoom(); this.manager.broadcast(this.manager.rooms.get(this.roomId!)!); }
        else if (this.lastHello) this.sendRemote(this.lastHello);
        this.recoveryEpoch = undefined;
        this.notify();
      } catch (error) {
        if (!active()) return;
        const code = (error as { code?: string }).code;
        if (code === 'roomNotFound' || (this.options?.mode === 'host' && code === 'rejoinNotFound')) { this.recoveryEpoch = undefined; this.phase = 'error'; this.error = t('photon.room_expired'); this.notify(); return; }
        this.recovering = setTimeout(() => void retry(), 2000);
      }
    };
    this.recovering = setTimeout(() => void retry(), 2000);
  }
  private disposeClient() { this.epoch++; const client = this.client; this.client = undefined; client?.dispose(); }
  stop(clearError = true) {
    this.departing = true;
    clearTimeout(this.recovering); this.recovering = undefined;
    this.recoveryEpoch = undefined;
    clearTimeout(this.recoveryHold); this.recoveryHold = undefined; this.recoveryPlayers.clear();
    this.pauseRoom(); this.retireRoom();
    for (const actor of [...this.peers.keys()]) this.dropPeer(actor);
    if (this.self) this.manager.disconnect(this.self);
    this.self = undefined; this.disposeClient(); this.options = undefined; this.cloudRoom = undefined; this.hostActor = undefined; this.roomId = undefined;
    this.lastHello = undefined; this.progress = undefined;
    const ws = this.local; this.local = undefined; ws?.close(1000);
    if (clearError) { this.phase = 'idle'; this.error = undefined; }
  }
}
