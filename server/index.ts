import { AiService } from './ai';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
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
import { PhotonService } from './photon';
import { answerIsYes, releaseBusyPort } from './portRelease';

const root = process.cwd();
const dataDir = resolve(process.env.FORGE_DATA_DIR ?? join(root, 'data'));
mkdirSync(dataDir, { recursive: true });
const manager = new RoomManager(dataDir);
const photon = new PhotonService(manager);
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
    const photonSocket = !publicListener && path === '/photon-room';
    if (path !== '/room' && !guest && !photonSocket) {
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
    wss.handleUpgrade(req, socket, head, ws => {
      if (photonSocket) {
        const url = new URL(req.url!, 'http://localhost');
        void photon.attach(ws, { mode: url.searchParams.get('mode'), region: url.searchParams.get('region'), code: url.searchParams.get('code') ?? undefined, visible: url.searchParams.get('visible') === 'true', resume: url.searchParams.get('resume') ?? undefined });
      } else connectSocket(ws, guest);
    });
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
const cpuTimer = setInterval(() => manager.tick(), Number(process.env.FORGE_CPU_MS ?? 800));

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; if (length > 16 * 1024 * 1024) throw new Error(t('server.http.too_large')); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function json(res: ServerResponse, code: number, value: unknown) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); }
let vite: import('vite').ViteDevServer | undefined;
if (dev) { const { createServer: createViteServer } = await import('vite'); vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' }); }
const clientDir = resolve(root, process.env.FORGE_CLIENT_DIR || 'dist/client');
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
      if (url.pathname === '/api/ai/manual/import' && req.method === 'POST') { json(res, 202, ai.importManual(await body(req))); return; }
      if (url.pathname.startsWith('/api/ai/jobs/')) { const id = url.pathname.slice('/api/ai/jobs/'.length); if (req.method === 'GET') { json(res, 200, ai.get(id)); return; } if (req.method === 'DELETE') { json(res, 200, ai.cancel(id)); return; } }
      if (url.pathname === '/api/config' && req.method === 'GET') { json(res, 200, { hostKey: manager.hostKey, networkListening, localPort, roomPort, build: BUILD_ID, version: APP_VERSION, protocol: PROTOCOL_VERSION, rules: RULE_VERSION }); return; }
      if (url.pathname === '/api/photon') {
        if (req.method === 'GET') json(res, 200, photon.state());
        else if (req.method === 'POST') json(res, 200, await photon.control(await body(req)));
        else json(res, 405, { error: t('server.http.not_found') });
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
// 真人 2026-11-30：端口被占不再只是报错退出。`server/portRelease.ts` 会先查清占端口的是谁，
// 认得出是本游戏的旧实例就在命令行窗口里问一句要不要结束它，腾出端口再监听一次。
// `--replace-running`／`FORGE_REPLACE_RUNNING=auto` 给脚本用（跳过提问），`=ask` 连非交互窗口也问。
const replaceFlag = process.argv.includes('--replace-running=ask') ? 'ask' : process.argv.includes('--replace-running') ? 'auto' : (process.env.FORGE_REPLACE_RUNNING ?? '').trim().toLowerCase();
const replaceAuto = replaceFlag === 'auto' || replaceFlag === '1' || replaceFlag === 'true' || replaceFlag === 'yes';
const replaceAsk = replaceFlag === 'ask';
function listenLocal(): Promise<NodeJS.ErrnoException | null> {
  return new Promise(resolve => {
    const settle = (error: NodeJS.ErrnoException | null) => { local.removeListener('error', failed); local.removeListener('listening', succeeded); resolve(error); };
    const failed = (error: Error) => settle(error as NodeJS.ErrnoException);
    const succeeded = () => settle(null);
    local.once('error', failed); local.once('listening', succeeded);
    local.listen(localPort, '127.0.0.1');
  });
}
async function askYes(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await new Promise<string>(resolve => rl.question(`${question}\n`, resolve));
    return answerIsYes(answer);
  } finally { rl.close(); process.stdin.pause(); }
}
function giveUpStartup(error: NodeJS.ErrnoException) {
  console.error(t('server.console.startup_failed_prefix'), error.message);
  if (error.code === 'EADDRINUSE') console.error(t('server.http.port_busy', { port: localPort }));
  process.exitCode = 1; clearInterval(heartbeat); clearInterval(cpuTimer);
}
function reportReady() {
  const address = `http://127.0.0.1:${localPort}/?build=${encodeURIComponent(BUILD_ID)}`;
  console.log([t('server.console.banner_title'), t('server.console.banner_address', { address }), t('server.console.banner_room_port', { port: roomPort }), t('server.console.banner_data_dir', { path: dataDir }), t('server.console.banner_exit')].join('\n'));
  if (process.platform === 'win32' && process.argv.includes('--open-browser') && process.env.FORGE_NO_BROWSER !== '1') {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', address], { windowsHide: true }, error => {
      if (error) console.error(t('server.http.browser_blocked', { address }));
    }).unref();
  }
}
async function startLocal() {
  let error = await listenLocal();
  if (error?.code === 'EADDRINUSE') {
    const outcome = await releaseBusyPort({ port: localPort, auto: replaceAuto, interactive: !!process.stdin.isTTY || replaceAsk, ask: askYes, log: line => console.log(line) });
    if (outcome === 'released') error = await listenLocal();
  }
  if (error) return giveUpStartup(error);
  reportReady();
  // 已经在监听之后遇到的错误照旧处理，不再走腾端口那一套。
  local.on('error', later => { console.error(t('server.console.startup_failed_prefix'), later.message); process.exitCode = 1; clearInterval(heartbeat); clearInterval(cpuTimer); });
}
void startLocal();
function exit() { photon.stop(); clearInterval(heartbeat); clearInterval(cpuTimer); wss.clients.forEach(ws => ws.close()); local.close(); network.close(); void vite?.close(); process.exit(0); }
function saveAndExit() { manager.save(); exit(); }
process.on('SIGINT', saveAndExit);
process.on('SIGTERM', saveAndExit);
process.on('SIGHUP', saveAndExit);
