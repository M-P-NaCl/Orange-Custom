import { AiService } from './ai';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { RoomManager, type Connection } from './rooms';
import { APP_VERSION, BUILD_ID, COMMAND_VALUE_LIMIT, CONTENT_VERSION, PROTOCOL_VERSION, RULE_VERSION, type ClientMessage } from '../src/shared/types';
import { definitions } from '../src/shared/sample';
import { EffectLocationError } from '../src/shared/effectErrors';
import { t } from '../src/shared/text';
import { incoming } from './incoming';
import { RelayHost } from './relayHost';
import { configuredRelay } from './relayConfig';

export interface GameServiceOptions {
  root?: string; dataDir?: string; clientDir?: string; localPort?: number; roomPort?: number; cpuMs?: number; dev?: boolean; platform?: 'desktop' | 'android';
  onQuit?: () => void | Promise<void>; onPortBusy?: (port: number) => Promise<boolean>;
}
export interface GameService { localPort: number; roomPort: number; address: string; save(): void; stop(): Promise<void> }

/** Shared host: no desktop subprocesses, CLI prompts, process exits or signal ownership. */
export async function startGameService(options: GameServiceOptions = {}): Promise<GameService> {
  const root = resolve(options.root ?? process.cwd());
  const dataDir = resolve(options.dataDir ?? process.env.FORGE_DATA_DIR ?? join(root, 'data'));
  mkdirSync(dataDir, { recursive: true });
  const manager = new RoomManager(dataDir);
  const relay = new RelayHost(manager, configuredRelay());
  const ai = new AiService(() => definitions(manager.library));
  let localPort = options.localPort ?? Number(process.env.FORGE_PORT ?? 24566);
  let roomPort = options.roomPort ?? Number(process.env.FORGE_ROOM_PORT ?? 24567);
  const dev = options.dev ?? false;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  let networkListening = false;
  const network = createServer((req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://guest.invalid');
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: t('server.http.guest_path') });
      if (url.pathname === '/health') return json(res, 200, { service: 'Orange Custom room server', version: APP_VERSION });
      if (url.pathname === '/') {
        res.writeHead(302, { Location: `/join${url.search}` });
        return res.end();
      }
      if (url.pathname === '/join' || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/sfx/')) {
        if (dev) return json(res, 503, { error: t('server.http.need_build_join') });
        res.setHeader('Referrer-Policy', 'no-referrer');
        return serveClient(req, res, url.pathname === '/join' ? '/guest.html' : url.pathname);
      }
      return json(res, 404, { error: t('server.http.not_found') });
    } catch { return json(res, 400, { error: t('server.http.bad_request') }); }
  });

  function attach(server: ReturnType<typeof createServer>, publicListener = false) {
    server.on('upgrade', (req, socket, head) => {
      const path = (req.url ?? '').split('?')[0];
      const guest = publicListener && path === '/guest-room';
      if (path !== '/room' && !guest) {
        if (publicListener || !dev || path === '/photon-room') socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
        return;
      }
      try {
        const origin = new URL(req.headers.origin ?? '');
        const host = req.headers.host?.toLowerCase();
        const forwardedHost = req.headers['x-forwarded-host']?.toString().split(',')[0].trim().toLowerCase();
        const sameHost = origin.host === host || origin.host === forwardedHost;
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
        const permitted = guest
          ? ['http:', 'https:'].includes(origin.protocol) && sameHost
          : loopback && (publicListener ? !sameHost && origin.port !== String(roomPort) : origin.protocol === 'http:' && Number(origin.port || 80) === localPort);
        if (!permitted) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      } catch { socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, ws => connectSocket(ws, guest));
    });
  }
  attach(network, true);
  function connectSocket(ws: WebSocket, guest: boolean) {
    const connection: Connection = { guest, hashes: new Set(), alive: true, send: message => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)); } };
    let startedAt = Date.now(); let messages = 0;
    const helloTimer = setTimeout(() => { if (!connection.session) ws.close(1008, 'Hello timeout'); }, 10_000);
    ws.on('pong', () => connection.alive = true);
    ws.on('message', bytes => {
      if (Date.now() - startedAt > 10_000) { startedAt = Date.now(); messages = 0; }
      if (++messages > 80) { connection.send({ type: 'error', message: t('server.http.rate_limited') }); return; }
      try { const message = incoming.parse(JSON.parse(bytes.toString())) as ClientMessage; manager.handle(connection, message); }
      catch (error) { connection.send({ type: 'error', message: error instanceof z.ZodError ? t('server.http.bad_message') : error instanceof Error ? error.message : t('server.http.generic_failure') }); }
    });
    ws.on('close', () => { clearTimeout(helloTimer); manager.disconnect(connection); });
    ws.on('error', () => {});
    (ws as WebSocket & { forge?: Connection }).forge = connection;
  }
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const connection = (ws as WebSocket & { forge?: Connection }).forge!;
      if (!connection) { ws.ping(); continue; }
      if (!connection.alive) { ws.terminate(); continue; }
      connection.alive = false; ws.ping();
    }
  }, 5000);
  const cpuTimer = setInterval(() => { manager.tick(); relay.sweep(); }, options.cpuMs ?? Number(process.env.FORGE_CPU_MS ?? 800));

  async function body(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []; let length = 0;
    for await (const chunk of req) { length += chunk.length; if (length > 16 * 1024 * 1024) throw new Error(t('server.http.too_large')); chunks.push(chunk); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  function json(res: ServerResponse, code: number, value: unknown) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); }
  let vite: import('vite').ViteDevServer | undefined;
  if (dev) { const { createServer: createViteServer } = await import('vite'); vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' }); }
  const clientDir = resolve(root, options.clientDir ?? process.env.FORGE_CLIENT_DIR ?? 'dist/client');
  const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.ogg': 'audio/ogg', '.txt': 'text/plain; charset=utf-8' };
  function serveClient(req: IncomingMessage, res: ServerResponse, path: string) {
    const file = resolve(clientDir, `.${decodeURIComponent(path)}`);
    if (!file.startsWith(`${clientDir}${sep}`)) return json(res, 403, { error: t('server.http.bad_path') });
    if (!existsSync(file) || !statSync(file).isFile()) return json(res, file === join(clientDir, 'index.html') ? 503 : 404, { error: t('server.http.missing_page') });
    const extension = extname(file);
    res.writeHead(200, { 'Content-Type': mime[extension] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=3600' });
    res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
  }
  const local = createServer(async (req, res) => {
    try {
      const requestHost = new URL(`http://${req.headers.host ?? ''}`).hostname;
      if (!['localhost', '127.0.0.1', '[::1]'].includes(requestHost)) { json(res, 403, { error: t('server.http.loopback_only') }); return; }
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      if (url.pathname.startsWith('/api/')) {
        if (req.headers.origin && new URL(req.headers.origin).origin !== url.origin) { json(res, 403, { error: t('server.http.origin_mismatch') }); return; }
        if (req.method !== 'GET' && req.headers['x-forge-key'] !== manager.hostKey) { json(res, 403, { error: t('server.http.bad_host_key') }); return; }
        if (url.pathname === '/api/ai/manual/document' && req.method === 'POST') { json(res, 200, ai.manualDocument(await body(req))); return; }
        if (url.pathname === '/api/ai/batch/document' && req.method === 'POST') { json(res, 200, ai.batchDocument(await body(req))); return; }
        // DEV-228：「自定义特效」那颗节点的 AI 编写——需求文档生成（同步）。
        if (url.pathname === '/api/ai/custom/document' && req.method === 'POST') { json(res, 200, ai.customEffectDocument(await body(req))); return; }
        if (url.pathname === '/api/ai/manual/import' && req.method === 'POST') { json(res, 202, ai.importManual(await body(req))); return; }
        if (url.pathname === '/api/ai/batch/import' && req.method === 'POST') { json(res, 202, ai.importBatch(await body(req))); return; }
        if (url.pathname.startsWith('/api/ai/jobs/')) { const id = url.pathname.slice('/api/ai/jobs/'.length); if (req.method === 'GET') { json(res, 200, ai.get(id)); return; } if (req.method === 'DELETE') { json(res, 200, ai.cancel(id)); return; } }
        if (url.pathname === '/api/config' && req.method === 'GET') { json(res, 200, { hostKey: manager.hostKey, networkListening, localPort, roomPort, relayUrl: relay.base, build: BUILD_ID, version: APP_VERSION, protocol: PROTOCOL_VERSION, rules: RULE_VERSION, platform: options.platform ?? 'desktop' }); return; }
        if (url.pathname === '/api/relay/status' && req.method === 'GET') { json(res, 200, relay.status(url.searchParams.get('roomId') ?? undefined)); return; }
        if ((url.pathname === '/api/relay/start' || url.pathname === '/api/relay/stop') && req.method === 'POST') {
          const { roomId } = z.object({ roomId: z.string().regex(/^[A-F0-9]{6}$/) }).parse(await body(req));
          if (!manager.rooms.has(roomId)) throw new Error(t('server.room.not_found'));
          if (url.pathname.endsWith('/start')) json(res, 200, relay.start(roomId));
          else { relay.stop(roomId); json(res, 200, relay.status(roomId)); }
          return;
        }
        if (url.pathname === '/api/library' && req.method === 'GET') { json(res, 200, { format: 'orange-forge', version: CONTENT_VERSION, name: t('server.library.pack_name'), definitions: definitions(manager.library), migrationIssues: manager.migrationIssues }); return; }
        if (url.pathname === '/api/library' && req.method === 'POST') { manager.saveLibrary(await body(req) as import('../src/shared/types').ContentPack); json(res, 200, { ok: true }); return; }
        if (url.pathname === '/api/subgraph-templates') {
          if (req.method === 'POST') manager.saveSubgraphTemplate(await body(req));
          else if (req.method === 'PATCH') manager.renameSubgraphTemplate(await body(req));
          else if (req.method === 'DELETE') manager.deleteSubgraphTemplate(z.object({ id: z.string() }).parse(await body(req)).id);
          else if (req.method !== 'GET') { json(res, 405, { error: t('server.http.not_found') }); return; }
          json(res, 200, manager.subgraphTemplates); return;
        }
        if (url.pathname === '/api/library' && req.method === 'DELETE') {
          const { ids } = z.object({ ids: z.array(z.string().min(1).max(80)).min(1).max(512) }).parse(await body(req));
          manager.deleteLibrary(ids);
          json(res, 200, { ok: true }); return;
        }
        if (url.pathname === '/api/rooms' && req.method === 'DELETE') {
          const { tokens } = z.object({ tokens: z.array(z.string().min(8).max(128)).max(64) }).parse(await body(req));
          json(res, 200, { ok: true, rooms: manager.clearRooms(tokens) }); return;
        }
        if (url.pathname === '/api/checkpoint' && req.method === 'POST') { manager.save(); json(res, 200, { ok: true }); return; }
        if (url.pathname === '/api/quit' && req.method === 'POST') {
          manager.save();
          json(res, 200, { ok: true });
          setTimeout(() => { void stop().then(() => options.onQuit?.()).catch(error => console.error(error)); }, 100);
          return;
        }
        if (url.pathname === '/api/host' && req.method === 'POST') {
          if (!networkListening) await new Promise<void>((resolve, reject) => { network.once('error', reject); network.listen(roomPort, '0.0.0.0', () => { network.removeListener('error', reject); networkListening = true; resolve(); }); });
          const address = network.address(); if (address && typeof address !== 'string') roomPort = address.port;
          json(res, 200, { ok: true, port: roomPort }); return;
        }
        json(res, 404, { error: t('server.http.api_not_found') }); return;
      }
      if (vite) { vite.middlewares(req, res, () => json(res, 404, { error: t('server.http.page_not_found') })); return; }
      serveClient(req, res, url.pathname === '/' ? '/index.html' : url.pathname);
    } catch (error) {
      json(res, 400, {
        error: error instanceof Error ? error.message : t('server.http.request_failed'),
        ...(error instanceof EffectLocationError ? { location: error.location } : {}),
      });
    }
  });
  attach(local);

  let stopping: Promise<void> | undefined;
  function stop(): Promise<void> {
    return stopping ??= (async () => {
      relay.close(); manager.save(); clearInterval(heartbeat); clearInterval(cpuTimer);
      for (const ws of wss.clients) ws.terminate();
      const close = (server: ReturnType<typeof createServer>) => new Promise<void>((done, reject) => {
        if (!server.listening) return done();
        server.close(error => error ? reject(error) : done()); server.closeAllConnections();
      });
      await Promise.all([close(local), close(network), vite?.close()]);
      await new Promise<void>(done => wss.close(() => done()));
    })();
  }
  async function listen() {
    await new Promise<void>((done, reject) => {
      const failed = (error: Error) => { local.off('listening', ready); reject(error); };
      const ready = () => { local.off('error', failed); done(); };
      local.once('error', failed); local.once('listening', ready); local.listen(localPort, '127.0.0.1');
    });
  }
  try {
    try { await listen(); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || !await options.onPortBusy?.(localPort)) throw error;
      await listen();
    }
    const address = local.address(); if (address && typeof address !== 'string') localPort = address.port;
    local.on('error', error => console.error(error));
    return { localPort, get roomPort() { return roomPort; }, address: `http://127.0.0.1:${localPort}/?build=${encodeURIComponent(BUILD_ID)}`, save: () => manager.save(), stop };
  } catch (error) { await stop(); throw error; }
}
