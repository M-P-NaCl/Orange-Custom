import { AiService } from './ai';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { RoomManager, type Connection } from './rooms';
import { APP_VERSION, BUILD_ID, COMMAND_VALUE_LIMIT, CONTENT_VERSION, PROTOCOL_VERSION, RULE_VERSION, type ClientMessage } from '../src/shared/types';
import { definitions } from '../src/shared/sample';
import { EffectLocationError } from '../src/shared/effectErrors';
import { t } from '../src/shared/text';

const text = z.string().max(160);
const incoming = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol: z.number().int(), rules: text, build: text, name: z.string().max(24), token: text.optional(), hostKey: text.optional() }),
  z.object({ type: z.literal('create'), name: z.string().max(40) }),
  z.object({ type: z.literal('join'), roomId: text }),
  z.object({ type: z.literal('watch'), roomId: text }),
  z.object({ type: z.literal('kick'), playerId: text }),
  z.object({ type: z.literal('timer'), seconds: z.number().int().min(0).max(120) }),
  // FB-076（真人 2026-11-13 22:13）：等待室那块「对局设置」。这里只管形状——数字给宽一点，
  // 越界由 `shared/matchSettings.ts` 的 normalizeMatchSettings 夹到边界（0–20 星、0–10 张），
  // 认不出的场地事件名由 rooms.ts 那侧报「这张游戏不认的项目」，不在传输层判死客户端。
  z.object({ type: z.literal('matchSettings'), settings: z.object({ startStars: z.number().finite(), startHand: z.number().finite(), fieldEvents: z.union([z.array(text).max(18), z.null()]) }) }),
  z.object({ type: z.literal('configure'), characterId: text, deck: z.array(text).max(10), ready: z.boolean() }),
  z.object({ type: z.literal('map'), mapId: text }),
  // FB-047：等待室里的按作品分享。提交侧带整包快照 + 勾选的作品 ID（服务端只留勾选的那些），
  // pack 本身仍由 validatePack 负责校验，这里只管形状与数量上限。
  z.object({ type: z.literal('propose'), pack: z.unknown(), ids: z.array(text).min(1).max(512) }),
  z.object({
    type: z.literal('proposeRespond'), proposalId: text, accept: z.boolean(),
    target: z.enum(['room', 'workshop']).optional(),
    items: z.array(text).max(512).optional(),
    adopt: z.record(z.string().max(80), z.string().max(80)).optional(),
    keepBothCopies: z.array(text).max(512).optional(),
    adoptRoomAsCopies: z.array(text).max(512).optional(),
  }),
  z.object({ type: z.literal('roomToWorkshop'), ids: z.array(text).min(1).max(512) }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('command'), command: z.object({ id: text, choiceId: text, value: z.string().max(COMMAND_VALUE_LIMIT) }) }),
  // FB-015：presented 是客户端每步演出的回报消息，早前漏加进白名单，
  // 每次回报都被 zod 拒成「消息格式无效」，演出门控也形同虚设。
  z.object({ type: z.literal('presented'), gameId: text, revision: z.number().int(), seq: z.number().int(), watching: z.boolean() }),
  // FB-029：局内文字聊天。服务端还会再清洗一次（折行、掐长度、限流）。
  z.object({ type: z.literal('chat'), text: z.string().max(300) }),
  z.object({ type: z.literal('catalog'), hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(2048) }),
  z.object({ type: z.literal('leave') }), z.object({ type: z.literal('ping') }),
]);
const root = process.cwd();
const dataDir = resolve(process.env.FORGE_DATA_DIR ?? join(root, 'data'));
mkdirSync(dataDir, { recursive: true });
const manager = new RoomManager(dataDir);
const ai = new AiService(() => definitions(manager.library));
const localPort = Number(process.env.FORGE_PORT ?? 24566);
const roomPort = Number(process.env.FORGE_ROOM_PORT ?? 24567);
const dev = process.argv.includes('--dev');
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
    if (url.pathname === '/join' || url.pathname.startsWith('/assets/')) {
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
      if (publicListener || !dev) socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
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
    if (!connection.alive) { ws.terminate(); continue; }
    connection.alive = false; ws.ping();
  }
}, 5000);
const cpuTimer = setInterval(() => manager.tick(), Number(process.env.FORGE_CPU_MS ?? 800));

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; if (length > 16 * 1024 * 1024) throw new Error(t('server.http.too_large')); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function json(res: ServerResponse, code: number, value: unknown) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); }
let vite: import('vite').ViteDevServer | undefined;
if (dev) { const { createServer: createViteServer } = await import('vite'); vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' }); }
const clientDir = resolve(root, 'dist/client');
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };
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
      if (url.pathname === '/api/ai/manual/import' && req.method === 'POST') { json(res, 202, ai.importManual(await body(req))); return; }
      if (url.pathname.startsWith('/api/ai/jobs/')) { const id = url.pathname.slice('/api/ai/jobs/'.length); if (req.method === 'GET') { json(res, 200, ai.get(id)); return; } if (req.method === 'DELETE') { json(res, 200, ai.cancel(id)); return; } }
      if (url.pathname === '/api/config' && req.method === 'GET') { json(res, 200, { hostKey: manager.hostKey, networkListening, localPort, roomPort, build: BUILD_ID, protocol: PROTOCOL_VERSION, rules: RULE_VERSION }); return; }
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
      if (url.pathname === '/api/quit' && req.method === 'POST') {
        manager.save();
        json(res, 200, { ok: true });
        setTimeout(exit, 100);
        return;
      }
      if (url.pathname === '/api/host' && req.method === 'POST') {
        if (!networkListening) await new Promise<void>((resolve, reject) => { network.once('error', reject); network.listen(roomPort, '0.0.0.0', () => { network.removeListener('error', reject); networkListening = true; resolve(); }); });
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
local.listen(localPort, '127.0.0.1', () => {
  const address = `http://127.0.0.1:${localPort}/?build=${encodeURIComponent(BUILD_ID)}`;
  console.log([t('server.console.banner_title'), t('server.console.banner_address', { address }), t('server.console.banner_room_port', { port: roomPort }), t('server.console.banner_data_dir', { path: dataDir }), t('server.console.banner_exit')].join('\n'));
  if (process.platform === 'win32' && process.argv.includes('--open-browser') && process.env.FORGE_NO_BROWSER !== '1') {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', address], { windowsHide: true }, error => {
      if (error) console.error(t('server.http.browser_blocked', { address }));
    }).unref();
  }
});
local.on('error', error => {
  console.error(t('server.console.startup_failed_prefix'), error.message);
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') console.error(t('server.http.port_busy', { port: localPort }));
  process.exitCode = 1; clearInterval(heartbeat); clearInterval(cpuTimer);
});
function exit() { clearInterval(heartbeat); clearInterval(cpuTimer); wss.clients.forEach(ws => ws.close()); local.close(); network.close(); void vite?.close(); process.exit(0); }
function saveAndExit() { manager.save(); exit(); }
process.on('SIGINT', saveAndExit);
process.on('SIGTERM', saveAndExit);
process.on('SIGHUP', saveAndExit);
