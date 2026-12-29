import { randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';
import { incoming } from './incoming';
import type { Connection, RoomManager } from './rooms';
import type { ClientMessage } from '../src/shared/types';
import { t } from '../src/shared/text';
import { parseRelayFrame, RELAY_MAX_FRAME, RELAY_VERSION, relaySocket } from '../src/shared/relay';

type Phase = 'connecting' | 'online' | 'reconnecting' | 'closed';
interface Entry {
  roomId: string; code: string; secret: string; phase: Phase; socket?: WebSocket;
  clients: Map<string, Connection>; disconnectedAt?: number; retry?: ReturnType<typeof setTimeout>;
  deadline?: ReturnType<typeof setTimeout>; stopped: boolean;
}
export class RelayHost {
  private rooms = new Map<string, Entry>();
  constructor(private manager: RoomManager, readonly base?: string) {}
  status(roomId?: string) {
    const entry = roomId ? this.rooms.get(roomId) : undefined;
    return { configured: !!this.base, phase: entry?.phase ?? 'closed', code: entry?.code };
  }
  start(roomId: string) {
    if (!this.base) throw new Error(t('relay.unconfigured'));
    if (!this.manager.rooms.has(roomId)) throw new Error(t('server.room.not_found'));
    if (this.rooms.has(roomId)) return this.status(roomId);
    const entry: Entry = { roomId, code: randomBytes(8).toString('hex').toUpperCase(),
      secret: randomBytes(32).toString('hex'), phase: 'connecting', clients: new Map(), stopped: false };
    this.rooms.set(roomId, entry);
    this.connect(entry);
    return this.status(roomId);
  }
  private send(entry: Entry, frame: unknown) {
    if (entry.socket?.readyState !== WebSocket.OPEN) return;
    const data = JSON.stringify(frame);
    if (Buffer.byteLength(data) > RELAY_MAX_FRAME) {
      const id = (frame as { id?: string }).id;
      if (id) entry.socket.send(JSON.stringify({ type: 'close', id }));
      return;
    }
    entry.socket.send(data);
  }
  private clearClients(entry: Entry) {
    for (const connection of entry.clients.values()) this.manager.disconnect(connection);
    entry.clients.clear();
  }
  private connect(entry: Entry) {
    if (entry.stopped) return;
    const ws = new WebSocket(relaySocket(this.base!, 'host', entry.code), { maxPayload: 32 * 1024 * 1024, handshakeTimeout: 10_000 });
    entry.socket = ws;
    let alive = true;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    ws.on('open', () => {
      this.send(entry, { type: 'init', version: RELAY_VERSION, secret: entry.secret });
      heartbeat = setInterval(() => {
        if (!alive) { ws.terminate(); return; }
        alive = false; ws.ping();
      }, 15_000);
      heartbeat.unref();
    });
    ws.on('pong', () => { alive = true; });
    ws.on('message', bytes => {
      if (entry.socket !== ws || entry.stopped) return;
      try {
        const frame = parseRelayFrame(bytes.toString());
        if (frame.type === 'ready') {
          if (frame.version !== RELAY_VERSION) throw new Error(t('relay.failed'));
          entry.phase = 'online'; entry.disconnectedAt = undefined; clearTimeout(entry.deadline); return;
        }
        if (entry.phase !== 'online') throw new Error(t('relay.failed'));
        if (frame.type === 'open') {
          if (entry.clients.has(frame.id)) return;
          const connection: Connection = { alive: true, hashes: new Set(),
            send: message => {
              if (message.type === 'welcome') message = { ...message, rooms: [] };
              this.send(entry, { type: 'data', id: frame.id, data: JSON.stringify(message) });
            } };
          entry.clients.set(frame.id, connection); return;
        }
        if (frame.type === 'close') {
          const connection = entry.clients.get(frame.id);
          if (connection) this.manager.disconnect(connection);
          entry.clients.delete(frame.id); return;
        }
        if (frame.type === 'data') {
          const connection = entry.clients.get(frame.id); if (!connection) return;
          try {
            let message = incoming.parse(JSON.parse(frame.data));
            if (message.type === 'hello') {
              // A resumed session must belong to this room. Host credentials never travel through the relay.
              const session = message.token ? this.manager.sessions.get(message.token) : undefined;
              message = { ...message, hostKey: undefined, token: session?.roomId === entry.roomId ? message.token : undefined };
            } else if (message.type === 'join' || message.type === 'watch') {
              if (message.roomId.trim().toUpperCase() !== entry.code && message.roomId.trim().toUpperCase() !== entry.roomId) throw new Error(t('server.room.not_found'));
              message = { ...message, roomId: entry.roomId };
            } else if (message.type !== 'ping') {
              if (message.type === 'create' || connection.session?.roomId !== entry.roomId) throw new Error(t('relay.failed'));
            }
            this.manager.handle(connection, message as ClientMessage);
          } catch (error) {
            connection.send({ type: 'error', message: error instanceof Error ? error.message : t('relay.failed') });
          }
        }
      } catch { ws.close(1008, 'Invalid relay frame'); }
    });
    ws.on('error', () => { /* close schedules retry */ });
    ws.on('close', () => {
      clearInterval(heartbeat);
      if (entry.socket !== ws || entry.stopped) return;
      this.clearClients(entry);
      entry.disconnectedAt ??= Date.now(); entry.phase = 'reconnecting';
      const remaining = 120_000 - (Date.now() - entry.disconnectedAt);
      if (remaining <= 0) { this.stop(entry.roomId); return; }
      clearTimeout(entry.deadline);
      entry.deadline = setTimeout(() => this.stop(entry.roomId), remaining);
      entry.retry = setTimeout(() => this.connect(entry), 2000);
    });
  }
  stop(roomId: string) {
    const entry = this.rooms.get(roomId); if (!entry) return;
    entry.stopped = true; clearTimeout(entry.retry); clearTimeout(entry.deadline);
    this.send(entry, { type: 'stop' }); entry.socket?.close(1000);
    this.clearClients(entry); this.rooms.delete(roomId);
  }
  sweep() { for (const id of this.rooms.keys()) if (!this.manager.rooms.has(id)) this.stop(id); }
  close() { for (const id of [...this.rooms.keys()]) this.stop(id); }
}
