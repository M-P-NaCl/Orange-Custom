#!/usr/bin/env node
/**
 * 文本词条管理工具的本地服务：把表格界面（`web/`）和读写接口跑起来。
 *
 * 只用 Node.js 内置模块。端口默认 127.0.0.1:24571（24566/24567 是游戏，24570 是反馈表）。
 * 启动：双击同目录的 `打开文本表.cmd`（起服务并开浏览器），或
 * `node tools/texts/serve.mjs --open`；只起服务不开浏览器就设 `FORGE_TEXTS_NO_OPEN=1`。
 *
 * 接口一览（都是本机同源，无鉴权）：
 *   GET    /healthz                 存活探测
 *   GET    /api/meta                列定义、分组、字典条数、扫描耗时、数据文件路径
 *   GET    /api/rows                整张表（现扫 + 批注）+ 结构问题 + 计数
 *   GET    /api/row?key=…           单条详情（含全部引用位置）
 *   POST   /api/note                写备注（body: { key, note, by }）
 *   POST   /api/ignore              设置忽略的标记（body: { key, ignored: […], by }）
 *   DELETE /api/note?key=…&by=名字  删掉本机批注
 *   GET    /api/export.csv          导出 CSV（带 BOM，Excel / WPS 直接打开）
 *   GET    /api/export.json         导出 JSON（可直接 import 回来）
 *   POST   /api/import              导入（body: { payload, mode, by }；payload 是 JSON 数组或 CSV 文本）
 *
 * 「当前中文」与「引用位置」每次请求都从源码现扫，所以浏览器里刷新一下就能看到刚加的词条；
 * 工具**不改**源码，改文案仍然是在 `src/shared/text/<域>.ts` 里改一条。
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import {
  COLUMNS, EXPORT_COLUMNS, GROUPS, dataDir, dropNote, exportJson, importRows, noteEntry,
  pathsFor, repoRoot, rowsToCsv, tableFor, buildRows,
} from './lib.mjs';
import { applyEdits, planEdits } from './edit.mjs';
import { excludeAutoGroup, linkKeys, unexcludeAutoGroup, unlinkKeys } from './links.mjs';
import { pendingChanges, runBuild, describePending } from './apply.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
function flagValue(name) {
  const index = argv.indexOf(name);
  if (index >= 0 && argv[index + 1]) return argv[index + 1];
  const inline = argv.find(entry => entry.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : undefined;
}

const port = Number(flagValue('--port') || process.env.FORGE_TEXTS_PORT || 24571);
const host = flagValue('--host') || process.env.FORGE_TEXTS_HOST || '127.0.0.1';
// 默认从**仓库根**现扫，不吃当前目录：双击 `打开文本表.cmd` 会先 cd 到 tools/texts，
// 那时候如果按 process.cwd() 找 src/shared/text，扫到的是 0 条词条，表就是空白的。
const root = flagValue('--root') || repoRoot;
const paths = pathsFor(flagValue('--data') || dataDir(root));
const webRoot = join(here, 'web');
const MAX_BODY = 8 * 1024 * 1024;

const CONTENT_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('body 太大')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** 现扫一遍要一两秒，网页不该每次点一下都等：同一毫秒级的请求合并，改完文件自然会变。 */
let cache = { at: 0, table: null };
function currentTable(force = false) {
  if (!force && cache.table && Date.now() - cache.at < 4000) return cache.table;
  cache = { at: Date.now(), table: tableFor(root, paths) };
  return cache.table;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const path = url.pathname;
  try {
    if (path === '/healthz') return send(res, 200, { ok: true, entries: currentTable().rows.length });

    if (path === '/api/meta') {
      return send(res, 200, {
        columns: COLUMNS, groups: GROUPS.map(group => group.label), exportColumns: EXPORT_COLUMNS,
        dataDir: paths.dir, notesFile: paths.notes, textDir: 'src/shared/text',
      });
    }
    if (path === '/api/rows') {
      const table = currentTable(req.url.includes('refresh=1'));
      return send(res, 200, {
        rows: table.rows, problems: table.problems, hardCount: table.hardCount, softCount: table.softCount,
        scannedAt: new Date(cache.at).toLocaleString('zh-CN'),
      });
    }
    if (path === '/api/row') {
      const key = url.searchParams.get('key') ?? '';
      const row = currentTable().rows.find(item => item.key === key);
      return row ? send(res, 200, { row }) : send(res, 404, { error: `字典里没有 ${key}` });
    }
    // ---- FB-048：相关关系与「预览 → 确认才写字典」
    if (path === '/api/groups') {
      const table = currentTable(req.url.includes('refresh=1'));
      return send(res, 200, {
        groups: table.groups, manualGroups: table.manualGroups, excludedGroups: table.excludedGroups,
        relatedCount: table.relatedCount,
      });
    }
    if (path === '/api/preview' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const keys = [...new Set([body.key, ...(body.syncKeys ?? [])].map(String).filter(Boolean))];
      if (!keys.length) return send(res, 400, { error: '缺 key' });
      const dict = buildRows(root).rows.map(row => ({ key: row.key, file: row.file, line: row.line, value: row.value, source: `${row.file}:${row.line}` }));
      const value = String(body.value ?? '');
      const plan = planEdits(root, dict, keys.map(key => ({ key, value })), { allowHard: body.allowRisk ?? [] });
      return send(res, 200, { plan });
    }
    if (path === '/api/apply' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const result = applyEdits(root, body.plan, { paths, expectedToken: body.token ?? '' });
      cache = { at: 0, table: null };                  // 字典刚变过，下一次请求要重扫
      appendJournalSafe({ action: result.ok ? 'apply' : 'apply-failed', entries: result.written ?? [], reason: result.reason ?? '' });
      return send(res, result.ok ? 200 : 409, result);
    }
    if (path === '/api/link' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const wanted = [...new Set((body.keys ?? []).map(String))];
      const known = new Set(currentTable().rows.map(row => row.key));
      const unknown = wanted.filter(key => !known.has(key));
      if (unknown.length) return send(res, 400, { error: `字典里没有这些 key：${unknown.join('、')}` });
      const store = linkKeys(paths, wanted, { note: body.note ?? '', editor: body.by || 'agent' });
      appendJournalSafe({ action: 'link', keys: body.keys ?? [], by: body.by || 'agent' });
      cache = { at: 0, table: null };
      return send(res, 200, { groups: store.groups });
    }
    if (path === '/api/unlink' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const store = unlinkKeys(paths, body.keys ?? [], { editor: body.by || 'agent' });
      cache = { at: 0, table: null };
      return send(res, 200, { groups: store.groups });
    }
    if (path === '/api/exclude' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const store = (body.restore ? unexcludeAutoGroup : excludeAutoGroup)(paths, body.keys ?? [], { note: body.note ?? '', editor: body.by || 'agent' });
      cache = { at: 0, table: null };
      return send(res, 200, { excluded: store.excluded });
    }

    // ---- FB-049：正式应用文本（只重新构建，不动进程、不碰 git）
    if (path === '/api/apply-status') {
      return send(res, 200, { state: pendingChanges(paths, root), summary: describePending(paths, root) });
    }
    if (path === '/api/apply-build' && req.method === 'POST') {
      const result = runBuild({ root });
      appendJournalSafe({ action: 'build', ok: result.ok, buildId: result.buildId, seconds: result.seconds });
      cache = { at: 0, table: null };
      return send(res, result.ok ? 200 : 500, result);
    }

    if (path === '/api/note' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      if (!body.key) return send(res, 400, { error: '缺 key' });
      const entry = noteEntry(paths, body.key, { note: body.note ?? '', editor: body.by || 'agent' });
      appendJournalSafe({ action: 'note', key: body.key, by: body.by || 'agent' });
      return send(res, 200, { entry });
    }
    if (path === '/api/note' && req.method === 'DELETE') {
      dropNote(paths, url.searchParams.get('key') ?? '');
      appendJournalSafe({ action: 'forget', key: url.searchParams.get('key') ?? '', by: url.searchParams.get('by') || 'agent' });
      return send(res, 200, { ok: true });
    }
    if (path === '/api/ignore' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      if (!body.key) return send(res, 400, { error: '缺 key' });
      const entry = noteEntry(paths, body.key, { ignored: body.ignored ?? [], editor: body.by || 'agent' });
      appendJournalSafe({ action: 'ignore', key: body.key, ignored: body.ignored ?? [], by: body.by || 'agent' });
      return send(res, 200, { entry });
    }
    if (path === '/api/export.csv') {
      return send(res, 200, rowsToCsv(currentTable().rows, EXPORT_COLUMNS), 'text/csv; charset=utf-8', {
        'content-disposition': 'attachment; filename="texts.csv"',
      });
    }
    if (path === '/api/export.json') {
      return send(res, 200, exportJson(currentTable()), 'application/json; charset=utf-8', {
        'content-disposition': 'attachment; filename="texts.json"',
      });
    }
    if (path === '/api/import' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      let payload = body.payload;
      if (typeof payload === 'string') {
        const trimmed = payload.trim();
        try { payload = JSON.parse(trimmed); } catch { payload = trimmed; }        // 不是 JSON 就当 CSV 文本
      }
      const result = importRows(paths, payload, { mode: body.mode === 'replace' ? 'replace' : 'merge' });
      appendJournalSafe({ action: 'import', changed: result.changed, mode: body.mode ?? 'merge', by: body.by || 'agent' });
      return send(res, 200, { changed: result.changed, keys: result.keys.slice(0, 50) });
    }

    // 静态文件
    const rel = path === '/' ? '/index.html' : path;
    const file = join(webRoot, rel.slice(1));
    if (!file.startsWith(webRoot + require_sep()) || !existsSync(file)) return send(res, 404, '没有这个页面', 'text/plain; charset=utf-8');
    return send(res, 200, readFileSync(file), CONTENT_TYPES[extname(file)] ?? 'application/octet-stream');
  } catch (error) {
    return send(res, 500, { error: String(error?.message ?? error) });
  }
});

function require_sep() {
  // join 已经处理分隔符，这里只是把「必须在 web/ 里面」这个判断写清楚
  return process.platform === 'win32' ? '\\' : '/';
}
function appendJournalSafe(record) {
  try { import('./lib.mjs').then(({ appendJournal }) => appendJournal(paths, record)); } catch { /* 批注流水写不进去不影响主功能 */ }
}

server.listen(port, host, () => {
  const table = currentTable();
  console.log(`文本词条表：http://${host}:${port}（字典 ${table.rows.length} 条，硬伤 ${table.hardCount}，提醒 ${table.softCount}）`);
  console.log(`批注文件：${paths.notes}`);
  console.log('工具不改源码：改文案是改 src/shared/text/<域>.ts，这张表每次请求都现扫。');
});

if (argv.includes('--open')) {
  const url = `http://${host}:${port}`;
  const child = process.platform === 'win32'
    ? spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true })
    : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true });
  child.unref();
}
