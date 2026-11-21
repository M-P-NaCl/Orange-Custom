import http from 'node:http';
import { readFile, mkdir, rename, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(here, '../..');

export async function createPickerServer(options = {}) {
  const catalogText = await readFile(path.join(here, 'catalog.json'), 'utf8');
  const catalog = JSON.parse(catalogText);
  const catalogId = createHash('sha256').update(catalogText).digest('hex').slice(0, 16);
  const assets = new Map(catalog.assets.map(a => [a.id, a]));
  const events = new Map(catalog.events.map(e => [e.id, e]));
  const mediaRoot = path.resolve(options.mediaRoot ?? path.join(workspace, '.cache/sfx-library'));
  const dataRoot = path.resolve(options.dataRoot ?? process.env.SFX_PICKER_DATA_DIR ?? path.join(workspace, '.cache/sfx-picker'));
  const selectionPath = path.join(dataRoot, 'selection.json');
  let state = { schemaVersion: 1, catalogId, revision: 0, updatedAt: null, volume: 0.5, selections: {} };
  function validate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('选择文件格式不正确');
    if (!input.selections || typeof input.selections !== 'object' || Array.isArray(input.selections)) throw Error('缺少 selections');
    if (input.catalogId !== catalogId) throw Error('候选清单版本不同，请先导出当前决定，再按新清单选择');
    const selections = {};
    for (const [id, value] of Object.entries(input.selections)) {
      const event = events.get(id);
      if (!event || !value || typeof value !== 'object') throw Error(`无效的操作编号：${id}`);
      if (!['pending', 'selected', 'skip', 'replace'].includes(value.decision)) throw Error(`无效的决定：${id}`);
      if (typeof value.note !== 'string' || value.note.length > 4000) throw Error(`备注过长或格式不正确：${id}`);
      if (value.decision === 'selected' && !event.candidates.includes(value.assetId)) throw Error(`该音效不属于操作 ${id} 的备选`);
      selections[id] = { decision: value.decision, assetId: value.decision === 'selected' ? value.assetId : null, note: value.note };
    }
    if (typeof input.volume !== 'number' || !Number.isFinite(input.volume) || input.volume < 0 || input.volume > 1) throw Error('音量应介于 0 与 1');
    return { selections, volume: input.volume };
  }
  try {
    const stored = JSON.parse(await readFile(selectionPath, 'utf8'));
    state = { ...state, ...validate(stored), revision: stored.revision ?? 0, updatedAt: stored.updatedAt ?? null };
  } catch (error) {
    if (error.code !== 'ENOENT') throw Error(`无法读取本机决定，已保留原文件：${error.message}`);
  }
  let saveTail = Promise.resolve();
  const reply = (res, status, value) => {
    const body = JSON.stringify(value);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return reply(res, 403, { error: '仅允许本机工具页面保存决定' });
      if (req.method === 'GET' && url.pathname === '/api/catalog') return reply(res, 200, { ...catalog, catalogId });
      if (req.method === 'GET' && url.pathname === '/api/selection') return reply(res, 200, state);
      if (req.method === 'PUT' && url.pathname === '/api/selection') {
        if (!req.headers['content-type']?.startsWith('application/json')) return reply(res, 415, { error: '请提交 JSON' });
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 200_000) return reply(res, 413, { error: '选择文件过大' });
        }
        let input;
        try { input = JSON.parse(body); validate(input); } catch (error) { return reply(res, 400, { error: error.message }); }
        const operation = saveTail.catch(() => {}).then(async () => {
          if (input.revision !== state.revision) return reply(res, 409, { error: '另一个窗口已修改决定。请导出本页备份，然后刷新以读取最新决定。' });
          const next = { ...state, ...validate(input), revision: state.revision + 1, updatedAt: new Date().toISOString() };
          await mkdir(dataRoot, { recursive: true });
          const { writeFile } = await import('node:fs/promises');
          await writeFile(`${selectionPath}.tmp`, JSON.stringify(next, null, 2) + '\n');
          await rename(`${selectionPath}.tmp`, selectionPath);
          state = next;
          reply(res, 200, state);
        });
        saveTail = operation;
        await operation;
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) return reply(res, 405, { error: '不支持的操作' });
      let file;
      let type;
      if (['/', '/index.html', '/app.js', '/style.css'].includes(url.pathname)) {
        const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        file = path.join(here, name);
        type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html';
        type += '; charset=utf-8';
      } else if (url.pathname.startsWith('/audio/')) {
        const asset = [...assets.values()].find(a => `/${a.file}` === url.pathname);
        if (!asset) return reply(res, 404, { error: '音效不存在' });
        file = path.resolve(mediaRoot, asset.file);
        if (!file.startsWith(mediaRoot + path.sep)) return reply(res, 403, { error: '路径不正确' });
        type = 'audio/ogg';
      } else return reply(res, 404, { error: '页面不存在' });
      let info;
      try { info = await stat(file); } catch { return reply(res, 404, { error: '缺少本机试听素材，请按 README 准备素材' }); }
      const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      let start = 0, end = info.size - 1;
      if (req.headers.range) {
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        if (!range || Number(range[1]) >= info.size || (range[2] && Number(range[2]) < Number(range[1]))) {
          res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); res.end(); return;
        }
        start = Number(range[1]); end = range[2] ? Math.min(end, Number(range[2])) : end;
        headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
      }
      headers['Content-Length'] = end - start + 1;
      res.writeHead(req.headers.range ? 206 : 200, headers);
      if (req.method === 'HEAD') res.end();
      else createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (!res.headersSent) reply(res, 500, { error: `本机保存失败：${error.message}` });
      else res.destroy();
    }
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createPickerServer();
  const port = Number(process.env.SFX_PICKER_PORT ?? 24780);
  let stopping = false;
  let parentWatch;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(parentWatch);
    // Finish in-flight saves, but never leave the tool running after its window closes.
    const timeout = setTimeout(() => process.exit(0), 3000);
    timeout.unref();
    server.close(() => process.exit(0));
    server.closeIdleConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
  const openBrowser = address => {
    if (process.platform !== 'win32' || !process.argv.includes('--open-browser') || process.env.SFX_PICKER_NO_BROWSER === '1') return;
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', address], { windowsHide: true }, error => {
      if (error) console.error(`浏览器未自动打开，请手动打开：${address}`);
    });
  };
  server.on('error', async error => {
    const address = `http://127.0.0.1:${port}`;
    if (error.code === 'EADDRINUSE') {
      try {
        const response = await fetch(`${address}/api/catalog`, { signal: AbortSignal.timeout(1500) });
        const running = await response.json();
        const expected = createHash('sha256').update(await readFile(path.join(here, 'catalog.json'), 'utf8')).digest('hex').slice(0, 16);
        if (response.ok && running.catalogId === expected) {
          console.log(`音效选择工具已在运行：${address}`);
          openBrowser(address);
          return;
        }
      } catch { /* An unrelated process on this port must not be treated as our tool. */ }
    }
    console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 已被其它程序使用，请设置 SFX_PICKER_PORT 换一个端口。` : error);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    const address = `http://127.0.0.1:${server.address().port}`;
    console.log(`音效选择工具：${address}\n决定保存在本机缓存；关闭此命令行窗口或按 Ctrl+C 退出。`);
    if (process.platform === 'win32') {
      // Closing a terminal can terminate cmd.exe without forwarding a Node signal.
      // Watch only this instance's original launcher; a reused instance owns no server.
      const launcherPid = process.ppid;
      parentWatch = setInterval(() => {
        try { process.kill(launcherPid, 0); }
        catch (error) { if (error.code === 'ESRCH') stop(); }
      }, 500);
      parentWatch.unref();
    }
    openBrowser(address);
  });
}
