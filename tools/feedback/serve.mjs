#!/usr/bin/env node
/**
 * 反馈表的本地服务：把电子表格界面（`web/`）和读写接口跑起来。
 *
 * 只用 Node.js 内置模块，与游戏本体（24566 / 24567）互不影响，默认监听
 * 127.0.0.1:24570。启动：`node tools/feedback/serve.mjs`（加 `--open` 顺带打开浏览器）。
 *
 * 接口一览（都是本机同源，无鉴权）：
 *   GET    /healthz                     存活探测
 *   GET    /api/meta                    列定义、下拉取值、数据文件路径
 *   GET    /api/rows                    全部记录 + 汇总 + 字段提醒
 *   POST   /api/items                   新建（body: { fields, by, note }）
 *   PATCH  /api/items/:id               改字段（body: { fields, by, note }）
 *   POST   /api/items/:id/note          追加处理记录（body: { text, by }）
 *   DELETE /api/items/:id?by=名字        删除一条
 *   GET    /api/export.csv              导出 CSV（带 BOM，Excel/WPS 直接打开）
 *   POST   /api/import?mode=merge       导入 CSV 文本（mode 可为 replace）
 *
 * 每次请求都从磁盘重新读，命令行或 agent 手改 JSON 后界面刷新即可见。
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { createItem, dataDir, deleteItem, importItems, inspect, itemsToCsv, noteItem, parseCsv, patchItem, pathsFor, readStore, sheetMeta, stamp, summarize } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);

function flagValue(name) {
  const index = argv.indexOf(name);
  if (index >= 0 && argv[index + 1]) return argv[index + 1];
  const inline = argv.find((entry) => entry.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : undefined;
}

const port = Number(flagValue('--port') || process.env.FORGE_FEEDBACK_PORT || 24570);
const host = flagValue('--host') || process.env.FORGE_FEEDBACK_HOST || '127.0.0.1';
const dir = flagValue('--data') || process.env.FORGE_FEEDBACK_DATA || dataDir();
const webRoot = join(here, 'web');
const MAX_BODY = 4 * 1024 * 1024;

const CONTENT_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra });
  res.end(payload);
}

function sendError(res, code, message) {
  send(res, code, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('请求体超过 4 MB')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const text = await readBody(req);
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw new Error('请求体不是合法 JSON');
  }
}

function rowsPayload() {
  const store = readStore(dir);
  return { rev: store.rev, updatedAt: store.updatedAt, items: store.items, summary: summarize(store.items), warnings: inspect(store.items), savedAt: stamp() };
}

function byOf(body, url) {
  return String(body.by ?? url.searchParams.get('by') ?? '').slice(0, 48);
}

/** 路由：命中则返回 true。 */
async function handle(req, res, url) {
  const path = url.pathname;
  const method = req.method ?? 'GET';

  if (method === 'GET' && (path === '/favicon.ico' || path === '/apple-touch-icon.png')) {
    // 一个橙色方块 SVG，省掉浏览器默认请求造成的 404 控制台噪声。
    send(res, 200, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="#d1490b"/><path d="M3.5 4.5h9M3.5 8h9M3.5 11.5h9" stroke="#fff" stroke-width="1.4"/></svg>', 'image/svg+xml');
    return true;
  }
  if (method === 'GET' && (path === '/healthz' || path === '/api/healthz')) {
    send(res, 200, { ok: true, tool: 'orange-custom-feedback', port, host, dataDir: dir, at: stamp() });
    return true;
  }
  if (method === 'GET' && path === '/api/meta') {
    const meta = sheetMeta(dir);
    send(res, 200, { ...meta, serverTime: stamp() });
    return true;
  }
  if (method === 'GET' && path === '/api/rows') {
    send(res, 200, rowsPayload());
    return true;
  }
  if (method === 'POST' && path === '/api/items') {
    const body = await readJson(req);
    const { item } = createItem(dir, body.fields ?? body, { by: byOf(body, url) || '开发者', note: body.note });
    send(res, 200, { item, ...rowsPayload() });
    return true;
  }
  const itemMatch = /^\/api\/items\/([^/]+)$/.exec(path);
  if (itemMatch && method === 'PATCH') {
    const body = await readJson(req);
    const result = patchItem(dir, decodeURIComponent(itemMatch[1]), body.fields ?? body, { by: byOf(body, url) || '开发者', note: body.note });
    if (result.missing) sendError(res, 404, `找不到编号 ${result.missing}`);
    else send(res, 200, { item: result.item, ...rowsPayload() });
    return true;
  }
  const noteMatch = /^\/api\/items\/([^/]+)\/note$/.exec(path);
  if (noteMatch && method === 'POST') {
    const body = await readJson(req);
    const result = noteItem(dir, decodeURIComponent(noteMatch[1]), String(body.text ?? ''), { by: byOf(body, url) || '开发者', action: body.action });
    if (result.missing) sendError(res, 404, `找不到编号 ${result.missing}`);
    else send(res, 200, { item: result.item, ...rowsPayload() });
    return true;
  }
  if (itemMatch && method === 'DELETE') {
    const result = deleteItem(dir, decodeURIComponent(itemMatch[1]), { by: url.searchParams.get('by') || '开发者', note: url.searchParams.get('note') || '' });
    if (result.missing) sendError(res, 404, `找不到编号 ${result.missing}`);
    else send(res, 200, { removed: result.removed, ...rowsPayload() });
    return true;
  }
  if (method === 'GET' && path === '/api/export.csv') {
    const csv = itemsToCsv(readStore(dir).items);
    send(res, 200, `\uFEFF${csv}`, 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="feedback.csv"' });
    return true;
  }
  if (method === 'POST' && path === '/api/import') {
    const text = await readBody(req);
    const rows = parseCsv(text);
    if (!rows.length) sendError(res, 400, 'CSV 里没有可导入的数据行（表头需使用界面导出的列名）');
    else {
      const mode = url.searchParams.get('mode') === 'replace' ? 'replace' : 'merge';
      const result = importItems(dir, rows, { mode, by: url.searchParams.get('by') || '开发者' });
      send(res, 200, { added: result.added, updated: result.updated, ...rowsPayload() });
    }
    return true;
  }
  if (method === 'GET' || method === 'HEAD') {
    const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
    const file = join(webRoot, rel);
    if (!file.startsWith(webRoot + '\\') && !file.startsWith(webRoot + '/') && file !== webRoot) return false;
    if (!existsSync(file) || !extname(file)) return false;
    try {
      send(res, 200, readFileSync(file), CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
  handle(req, res, url).then((matched) => {
    if (matched) return;
    sendError(res, 404, `没有这个地址：${req.method} ${url.pathname}`);
  }).catch((error) => {
    const message = String(error?.message ?? error);
    sendError(res, /找不到|不是合法|超过|表头/.test(message) ? 400 : 500, message);
  });
});

const paths = pathsFor(dir);

// 双击启动脚本最容易撞上的一件事：端口已经被另一个实例占着。
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已被占用，多半是反馈表已经在跑了：直接打开 http://${host}:${port}/ 即可。`);
    console.error('确实要多开一个（另一份记录）：node tools/feedback/serve.mjs --port 24571 --data .cache/feedback-player');
  } else {
    console.error(`反馈表服务启动失败：${error.message}`);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  const url = `http://${host}:${port}/`;
  console.log(`优化项与 Bug 反馈表：${url}`);
  console.log(`数据：${paths.json}${existsSync(paths.json) ? '' : '（还没有记录，首次保存时创建）'}`);
  console.log(`CSV 镜像：${paths.csv}｜处理流水：${paths.journal}`);
  console.log('停止：Ctrl+C。命令行用法见 tools/feedback/README.md。');
  if (argv.includes('--open')) {
    try {
      const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
      spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).unref();
    } catch {
      console.log(`打不开浏览器，请手动访问 ${url}`);
    }
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\n已停止反馈表服务。');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 800).unref();
  });
}
