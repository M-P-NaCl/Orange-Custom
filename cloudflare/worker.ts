import { RELAY_CODE, RELAY_MAX_FRAME, RELAY_MAX_MESSAGE, RELAY_VERSION, parseRelayFrame } from '../src/shared/relay';

interface SocketInfo { role: 'pending' | 'host' | 'client'; id: string }
interface Env { ROOMS: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } } }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname.match(/^\/relay\/(host|client)\/([A-F0-9]{16})$/);
    if (!path || !RELAY_CODE.test(path[2])) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(path[2])).fetch(request);
  }
};

// The runtime retains sockets and their attachments while the room hibernates.
export class RelayRoom {
  constructor(private ctx: any) {}
  private sockets(role: SocketInfo['role']): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws: WebSocket) => ws.deserializeAttachment()?.role === role);
  }
  private send(ws: WebSocket, value: unknown) { try { ws.send(JSON.stringify(value)); } catch { /* closed */ } }
  async fetch(request: Request): Promise<Response> {
    const role = new URL(request.url).pathname.split('/')[2] as 'host' | 'client';
    const host = this.sockets('host')[0];
    if (role === 'client' && !host) return new Response('Host unavailable', { status: 503 });
    if (role === 'host' && host) return new Response('Room already online', { status: 409 });
    if (role === 'client' && this.sockets('client').length >= 24) return new Response('Room full', { status: 429 });
    const pair = new (globalThis as any).WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    const id = crypto.randomUUID().replaceAll('-', '');
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: role === 'host' ? 'pending' : 'client', id });
    if (role === 'client') this.send(host!, { type: 'open', id });
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const info = ws.deserializeAttachment() as SocketInfo;
    if (typeof message !== 'string' || new TextEncoder().encode(message).length > RELAY_MAX_FRAME) { ws.close(1009, 'Message too large'); return; }
    if (info.role === 'client') {
      if (new TextEncoder().encode(message).length > RELAY_MAX_MESSAGE) { ws.close(1009, 'Message too large'); return; }
      const host = this.sockets('host')[0];
      if (!host) { ws.close(1013, 'Host unavailable'); return; }
      this.send(host, { type: 'data', id: info.id, data: message }); return;
    }
    try {
      const frame = parseRelayFrame(message);
      if (info.role === 'pending') {
        if (frame.type !== 'init' || frame.version !== RELAY_VERSION || this.sockets('host').length) throw new Error();
        const secret = await this.ctx.storage.get('secret');
        if (secret && secret !== frame.secret) { ws.close(4009, 'Room unavailable'); return; }
        if (!secret) await this.ctx.storage.put('secret', frame.secret);
        await this.ctx.storage.deleteAlarm();
        ws.serializeAttachment({ role: 'host', id: info.id });
        this.send(ws, { type: 'ready', version: RELAY_VERSION }); return;
      }
      if (frame.type === 'stop') {
        for (const client of this.sockets('client')) client.close(1001, 'Room closed');
        await this.ctx.storage.deleteAll(); await this.ctx.storage.deleteAlarm();
        ws.serializeAttachment({ role: 'pending', id: info.id }); ws.close(1000, 'Room closed'); return;
      }
      if (frame.type === 'data' || frame.type === 'close') {
        const client = this.sockets('client').find(socket => (socket.deserializeAttachment() as SocketInfo).id === frame.id);
        if (client) { if (frame.type === 'data') { try { client.send(frame.data); } catch { /* closed */ } } else client.close(1000, 'Connection closed'); }
        return;
      }
      throw new Error();
    } catch { ws.close(1008, 'Invalid relay frame'); }
  }
  async webSocketClose(ws: WebSocket) {
    const info = ws.deserializeAttachment() as SocketInfo | undefined;
    if (!info) return;
    if (info.role === 'client') {
      const host = this.sockets('host')[0];
      if (host) this.send(host, { type: 'close', id: info.id });
    } else if (info.role === 'host') {
      for (const client of this.sockets('client')) client.close(1013, 'Host unavailable');
      await this.ctx.storage.setAlarm(Date.now() + 120_000);
    }
  }
  async webSocketError(ws: WebSocket) { await this.webSocketClose(ws); try { ws.close(1011, 'Connection error'); } catch { /* closed */ } }
  async alarm() { if (!this.sockets('host').length) await this.ctx.storage.deleteAll(); }
}
