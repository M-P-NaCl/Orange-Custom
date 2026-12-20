#!/usr/bin/env node
/**
 * FB-146：界面管理工具的本地服务。
 *
 * 三件事：
 *  1. **隔离实例**：spawn `dist/server.mjs`，数据目录 `.cache/ui-data`、客户端 `.cache/ui-client`
 *     （`vite build --mode ui` 的产物）、独立端口；启动前补齐两份构建产物。
 *  2. **反向代理**：工具服务就是游戏页的源——`/` 转发实例并注入拾取器、`/api/config` 改写 localPort
 *     （游戏才会把 WS 连回代理）、WS `/room` 升级转发并改写 Origin/Host；其余路径原样转发。
 *  3. **ui 接口**（挂在 /ui 下）：拾取解析、已学映射、反馈 CRUD、同句关联、文本预览/写字典、实例状态/重启/重建。
 *
 * 只用 Node.js 内置模块。端口默认 127.0.0.1:24572（`FORGE_UI_PORT` / `--port` 可改）；
 * 只起服务不开浏览器设 `FORGE_UI_NO_OPEN=1`。数据目录 `FORGE_UI_DATA` 可指到别处。
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error build helper is plain .mjs.
import { buildId } from '../../scripts/build-id.mjs';
import {
  freePort, injectPicker, loadMapping, readInstanceMeta, rewriteConfig,
  resolvePick, saveMapping, summarizeFeedback, uiDataDir, uiPathsFor, upgradeHeaders,
  writeInstanceMeta, createFeedback, listFeedback, patchFeedback, repoRoot, FAVICON_SVG,
  COLUMNS, STATUSES, KINDS, SEVERITIES, AREAS, SOURCES,
} from './lib.mjs';
import { planEdits, applyEdits } from '../texts/edit.mjs';
import { buildRows, dataDir as textsDataDir, pathsFor as textsPathsFor, readDictionaryFiles, tableFor } from '../texts/lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = repoRoot;
const webRoot = join(here, 'web');
const argv = process.argv.slice(2);
function flagValue(name) {
  const index = argv.indexOf(name);
  if (index >= 0 && argv[index + 1]) return argv[index + 1];
  const inline = argv.find(entry => entry.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : undefined;
}

const port = Number(flagValue('--port') || process.env.FORGE_UI_PORT || 24572);
const host = flagValue('--host') || process.env.FORGE_UI_HOST || '127.0.0.1';
const noOpen = flagValue('--no-open') !== undefined || process.env.FORGE_UI_NO_OPEN === '1';
process.chdir(root);                                        // buildId() 按 cwd 现算 src/server 哈希

const paths = uiPathsFor(uiDataDir(root));
const textsPaths = textsPathsFor(textsDataDir(root));        // 写字典的备份与流水共用 tools/texts/data
const instanceDir = join(root, '.cache', 'ui-data');
const clientDir = join(root, '.cache', 'ui-client');
const instanceLog = join(root, '.cache', 'ui-instance.log');
const instanceMetaFile = join(root, '.cache', 'ui-instance.json');
const MAX_BODY = 8 * 1024 * 1024;

/* ------------------------------------------------------------------ 构建产物 */

function runNpm(script) {
  const started = Date.now();
  const run = process.platform === 'win32'
    ? spawnSync(`npm.cmd run ${script}`, { cwd: root, encoding: 'utf8', shell: true, timeout: 10 * 60 * 1000 })
    : spawnSync('npm', ['run', script], { cwd: root, encoding: 'utf8', timeout: 10 * 60 * 1000 });
  const lines = `${run.stdout ?? ''}${run.stderr ?? ''}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return { ok: run.status === 0, code: run.status, seconds: ((Date.now() - started) / 1000).toFixed(1), logTail: lines.slice(-12) };
}
const uiBuildFresh = () => {
  const mark = join(clientDir, '.ui-build-id');
  return existsSync(join(clientDir, 'index.html')) && existsSync(mark) && readFileSync(mark, 'utf8').trim() === buildId();
};
function ensureBuilds(log) {
  const results = [];
  if (!existsSync(join(root, 'dist', 'server.mjs'))) { log('dist/server.mjs 缺失，先跑 npm run build…'); results.push(['build', runNpm('build')]); }
  if (!uiBuildFresh()) { log('ui 产物陈旧或缺失，跑 npm run build:ui…'); results.push(['build:ui', runNpm('build:ui')]); writeFileSync(join(clientDir, '.ui-build-id'), `${buildId()}\n`); }
  return results;
}

/* ------------------------------------------------------------------ 隔离实例 */

let instance;                                                // { child, localPort, roomPort, startedAt }

function waitForHttp(targetPort, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = httpRequest({ host: '127.0.0.1', port: targetPort, path: '/', method: 'GET' }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', () => { if (Date.now() > deadline) reject(new Error('实例启动超时')); else setTimeout(tick, 250); });
      req.end();
    };
    tick();
  });
}

async function startInstance(log) {
  stopInstance();
  const localPort = await freePort(24580);
  const roomPort = await freePort(24581);
  const logFd = openSync(instanceLog, 'a');
  const child = spawn(process.execPath, [join(root, 'dist', 'server.mjs')], {
    cwd: root,
    env: { ...process.env, FORGE_DATA_DIR: instanceDir, FORGE_CLIENT_DIR: clientDir, FORGE_PORT: String(localPort), FORGE_ROOM_PORT: String(roomPort), FORGE_NO_BROWSER: '1' },
    stdio: ['ignore', logFd, logFd],
  });
  child.on('exit', code => { log(`实例退出（code ${code}）`); if (instance?.child === child) instance = undefined; });
  await waitForHttp(localPort, 25000);
  instance = { child, localPort, roomPort, startedAt: Date.now() };
  writeInstanceMeta(instanceMetaFile, { pid: child.pid, localPort, roomPort, dataDir: instanceDir, clientDir, buildId: buildId(), startedAt: instance.startedAt });
  log(`实例已就绪：http://127.0.0.1:${localPort}/（数据 ${instanceDir}）`);
  return instance;
}
function stopInstance() {
  if (!instance) return;
  try { instance.child.kill(); } catch { /* 已退出 */ }
  instance = undefined;
}
function instanceStatus() {
  const meta = readInstanceMeta(instanceMetaFile);
  return { running: Boolean(instance), localPort: instance?.localPort ?? meta?.localPort ?? null, roomPort: instance?.roomPort ?? meta?.roomPort ?? null, pid: instance?.child?.pid ?? meta?.pid ?? null, dataDir: instanceDir, clientDir, uiBuildFresh: uiBuildFresh(), buildId: buildId() };
}

/* ------------------------------------------------------------------ 字典 / 关联缓存 */

let dictCache = { at: 0, rows: null };
function dictRows() {
  if (dictCache.rows && Date.now() - dictCache.at < 4000) return dictCache.rows;
  dictCache = { at: Date.now(), rows: readDictionaryFiles(root) };
  return dictCache.rows;
}
let tableCache = { at: 0, table: null };
function relatedTable() {
  if (tableCache.table && Date.now() - tableCache.at < 4000) return tableCache.table;
  tableCache = { at: Date.now(), table: tableFor(root, textsPaths) };
  return tableCache.table;
}
const invalidate = () => { dictCache = { at: 0, rows: null }; tableCache = { at: 0, table: null }; };
const publicRow = row => row && ({ key: row.key, file: row.file, line: row.line, value: row.value, placeholders: (row.placeholders ?? []).join(' '), group: row.group });

/* ------------------------------------------------------------------ HTTP 工具 */

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra });
  res.end(payload);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY) { reject(new Error('body 太大')); req.destroy(); return; } chunks.push(chunk); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function sendAsset(res, file, type) {
  try { send(res, 200, readFileSync(join(webRoot, file)), type); } catch { send(res, 404, { error: `没有 ${file}` }); }
}

/** 转发到实例；可选注入 HTML、改写 /api/config 的 localPort。客户端中途断开（ECONNRESET）不能让工具崩。 */
function proxy(req, res, { injectHtml = false, rewrite = false } = {}) {
  if (!instance) return send(res, 502, { error: '隔离实例还没就绪' });
  const up = httpRequest({ host: '127.0.0.1', port: instance.localPort, method: req.method, path: req.url, headers: { ...req.headers } });
  req.on('error', () => up.destroy());
  res.on('error', () => up.destroy());
  up.on('response', ur => {
    ur.on('error', () => res.destroy());
    const chunks = [];
    ur.on('data', chunk => chunks.push(chunk));
    ur.on('end', () => {
      let body = Buffer.concat(chunks);
      const type = ur.headers['content-type'] ?? '';
      if (injectHtml && type.includes('text/html')) body = Buffer.from(injectPicker(body.toString('utf8')), 'utf8');
      if (rewrite && type.includes('application/json')) body = Buffer.from(rewriteConfig(body.toString('utf8'), port), 'utf8');
      const headers = { ...ur.headers };
      delete headers['transfer-encoding'];
      headers['content-length'] = Buffer.byteLength(body);
      try { res.writeHead(ur.statusCode, headers); res.end(body); } catch { /* 客户端已断开 */ }
    });
  });
  up.on('error', error => { if (!res.headersSent) send(res, 502, { error: `实例没接上：${error.message}` }); else res.destroy(); });
  up.end();
}

/* ------------------------------------------------------------------ /ui 路由 */

async function handleUi(req, res, url) {
  const path = url.pathname;
  if (path === '/ui/picker.js') return sendAsset(res, 'picker.js', 'text/javascript; charset=utf-8');
  if (path === '/ui/panel.css') return sendAsset(res, 'panel.css', 'text/css; charset=utf-8');
  if (!path.startsWith('/ui/api/')) return send(res, 404, { error: `没有 ${path}` });
  const route = path.slice('/ui/api/'.length);

  try {
    if (route === 'meta' && req.method === 'GET') {
      return send(res, 200, { toolPort: port, instance: instanceStatus(), dictCount: dictRows().length, dataDir: paths.dir, columns: COLUMNS, enums: { statuses: STATUSES, kinds: KINDS, severities: SEVERITIES, areas: AREAS, sources: SOURCES } });
    }
    if (route === 'pick' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const result = resolvePick({ text: body.text, markedKey: body.markedKey, rows: dictRows(), mapping: loadMapping(paths) });
      return send(res, 200, { ...result, row: publicRow(result.row), candidates: result.candidates.map(item => ({ ...item, row: publicRow(item.row) })), text: body.text, page: body.page ?? '' });
    }
    if (route === 'mapping' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      saveMapping(paths, body.text ?? '', body.key ?? '');
      return send(res, 200, { mapping: loadMapping(paths) });
    }
    if (route === 'feedback' && req.method === 'GET') {
      const store = listFeedback();
      return send(res, 200, { items: store.items, summary: summarizeFeedback(store), columns: COLUMNS });
    }
    if (route === 'feedback' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const pick = body.pick ?? {};
      const detail = [body.detail ?? '', pick.text ? `\n\n[picked] ${pick.text}${pick.key ? ` → ${pick.key}` : ''}${pick.page ? ` · ${pick.page}` : ''}${pick.selector ? ` · ${pick.selector}` : ''}` : ''].join('');
      const { item } = createFeedback({
        title: body.title ?? pick.text ?? '（无标题）', detail, kind: body.kind ?? '其他', severity: body.severity ?? '一般',
        area: body.area ?? '', source: '界面工具', repro: '',
      }, { by: body.by || 'agent', note: body.note });
      return send(res, 200, { item });
    }
    if (route === 'feedback-update' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const result = patchFeedback(body.id, body.fields ?? {}, { by: body.by || 'agent', note: body.note });
      return result.missing ? send(res, 404, { error: `没有 ${body.id}` }) : send(res, 200, { item: result.item });
    }
    if (route === 'related' && req.method === 'GET') {
      const key = url.searchParams.get('key') ?? '';
      const row = relatedTable().rows.find(item => item.key === key);
      return row ? send(res, 200, { key: row.key, value: row.value, source: row.source, related: row.related, relatedText: row.relatedText }) : send(res, 404, { error: `字典里没有 ${key}` });
    }
    if (route === 'texts/preview' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const value = String(body.value ?? '');
      const keys = [...new Set([body.key, ...(body.syncKeys ?? [])].map(String).filter(Boolean))];
      if (!keys.length) return send(res, 400, { error: '缺 key' });
      const dict = buildRows(root).rows.map(row => ({ key: row.key, file: row.file, line: row.line, value: row.value, source: `${row.file}:${row.line}` }));
      return send(res, 200, { plan: planEdits(root, dict, keys.map(key => ({ key, value })), { allowHard: body.allowRisk ?? [] }) });
    }
    if (route === 'texts/apply' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const result = applyEdits(root, body.plan, { paths: textsPaths, expectedToken: body.token ?? '' });
      invalidate();
      return send(res, result.ok ? 200 : 409, result);
    }
    if (route === 'instance' && req.method === 'GET') return send(res, 200, instanceStatus());
    if (route === 'instance/restart' && req.method === 'POST') { await startInstance(console.log); return send(res, 200, instanceStatus()); }
    if (route === 'rebuild' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const full = body.full ? runNpm('build') : null;
      const ui = runNpm('build:ui');
      writeFileSync(join(clientDir, '.ui-build-id'), `${buildId()}\n`);
      invalidate();
      await startInstance(console.log);
      return send(res, ui.ok ? 200 : 500, { ui, full, instance: instanceStatus() });
    }
    return send(res, 404, { error: `没有 ${route}` });
  } catch (error) {
    return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
  }
}

/* ------------------------------------------------------------------ 服务 */

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (url.pathname === '/favicon.ico') return send(res, 200, FAVICON_SVG, 'image/svg+xml');
  if (url.pathname.startsWith('/ui/')) return void handleUi(req, res, url);
  if (url.pathname === '/') return proxy(req, res, { injectHtml: true });
  if (url.pathname === '/api/config') return proxy(req, res, { rewrite: true });
  return proxy(req, res, {});
});

server.on('upgrade', (req, socket, head) => {
  const path = (req.url ?? '').split('?')[0];
  if (path !== '/room' || !instance) { socket.destroy(); return; }
  // 浏览器关页面/切走会把 socket RST 掉；两侧都不挂 error 的话，ECONNRESET 会把整个工具打崩。
  socket.on('error', () => socket.destroy());
  const up = httpRequest({ host: '127.0.0.1', port: instance.localPort, path: req.url, method: 'GET', headers: upgradeHeaders(req.headers, instance.localPort) });
  up.on('upgrade', (ur, us, uh) => {
    const headers = Object.entries(ur.headers).map(([key, value]) => `${key}: ${value}`).join('\r\n');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headers}\r\n\r\n`);
    if (head?.length) socket.write(head);
    if (uh?.length) us.write(uh);
    us.on('error', () => us.destroy());
    us.pipe(socket); socket.pipe(us);
  });
  up.on('error', () => socket.destroy());
  up.end();
});

const log = (...args) => console.log(...args);
ensureBuilds(log);
await startInstance(log);
server.listen(port, host, () => {
  const address = `http://${host}:${port}/`;
  log(`界面管理工具：${address}（实例 http://127.0.0.1:${instance.localPort}/，数据 ${instanceDir}）`);
  if (!noOpen && process.platform === 'win32' && process.env.FORGE_NO_BROWSER !== '1') {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', address], { windowsHide: true }, () => {}).unref();
  }
});

let stopping = false;
let parentWatch;
/** 收尾：停掉隔离实例（释放 24580/24581）＋关监听（释放 24572）。Ctrl+C、信号、启动进程消失都走这一条。 */
const stop = () => {
  if (stopping) return;
  stopping = true;
  clearInterval(parentWatch);
  stopInstance();
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 800).unref();
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
if (process.platform === 'win32') {
  // 关掉命令行窗口时 cmd 可能被直接终止、并不转发 Node 信号（sfx-picker 同一条经验）：
  // 监测启动进程，它没了就自己收尾退出并释放端口，不留孤儿实例。
  const launcherPid = process.ppid;
  parentWatch = setInterval(() => {
    try { process.kill(launcherPid, 0); }
    catch (error) { if (error.code === 'ESRCH') stop(); }
  }, 500);
  parentWatch.unref();
}
