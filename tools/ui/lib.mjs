/**
 * FB-146：界面管理工具的核心库。
 *
 * 与 `tools/feedback/`、`tools/texts/` 同性质：**只用 Node.js 内置模块**，不参与
 * `npm.cmd run build`、`scripts/package-win.mjs` 与 `scripts/build-id.mjs` 的源码哈希，
 * 也不进发布包。本机数据在 `tools/ui/data/`（已加进 .gitignore）。
 *
 * 这里放的是可单测的纯函数与本机存储：
 *  - **拾取解析**（resolvePick）：标记 key → 已学映射 → 精确/占位符反查，候选 ≤10；
 *  - **反馈存储**：复用 `tools/feedback/lib.mjs` 的字段定义与「锁＋原子写」底座，编号走 `UI-` 前缀；
 *  - **已学映射**（mapping.json）：人定一次「这段文字→这个 key」就记住，之后自动命中；
 *  - **隔离实例**：空闲端口、实例元数据读写、`/api/config` 的 localPort 改写、index.html 注入。
 *
 * 文本修改（预览→写字典）不在这里，直接复用 `tools/texts/edit.mjs` 的 planEdits / applyEdits。
 */
import { createServer as createNetServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWrite, ensureDir, mutateJson, readJsonSafe } from '../texts/store.mjs';
import {
  COLUMNS, STATUSES, KINDS, SEVERITIES, AREAS, SOURCES, OPEN_STATUSES,
  createItem, deleteItem, findItem, noteItem, patchItem, readStore, summarize,
} from '../feedback/lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
/** 仓库根（tools/ui/ 的上两级）：按脚本位置算，不跟当前目录走。 */
export const repoRoot = join(here, '..', '..');

/** 界面管理工具的本机数据目录（默认 tools/ui/data，FORGE_UI_DATA 可指到别处）。 */
export function uiDataDir(root = repoRoot) {
  return process.env.FORGE_UI_DATA || join(root, 'tools', 'ui', 'data');
}

/** 数据文件路径：反馈三件（json/csv/journal）＋已学映射 mapping.json。 */
export function uiPathsFor(dir = uiDataDir()) {
  return {
    dir,
    json: join(dir, 'feedback.json'),
    csv: join(dir, 'feedback.csv'),
    journal: join(dir, 'journal.jsonl'),
    mapping: join(dir, 'mapping.json'),
  };
}

export { COLUMNS, STATUSES, KINDS, SEVERITIES, AREAS, SOURCES, OPEN_STATUSES };

/* ------------------------------------------------------------------ 反馈存储（UI- 编号） */

// 这几个都收**数据目录**（不是仓库根）：cli 用 `--data` 指到别处、serve 用默认的 tools/ui/data，
// 传进来就直接是 readStore/createItem 要的 dir，不再套一层 uiDataDir。
export function listFeedback(dir = uiDataDir()) { return readStore(dir); }
export function findFeedback(store, id) { return findItem(store, id); }
export function createFeedback(fields = {}, meta = {}, dir = uiDataDir()) {
  return createItem(dir, fields, meta, { idPrefix: 'UI' });
}
export function patchFeedback(id, fields = {}, meta = {}, dir = uiDataDir()) {
  return patchItem(dir, id, fields, meta);
}
export function noteFeedback(id, text, meta = {}, dir = uiDataDir()) {
  return noteItem(dir, id, text, meta);
}
export function deleteFeedback(id, meta = {}, dir = uiDataDir()) {
  return deleteItem(dir, id, meta);
}
export function summarizeFeedback(store) { return summarize(store.items); }

/* ------------------------------------------------------------------ 已学映射（text → key） */

export function loadMapping(paths) { return readJsonSafe(paths.mapping, {}); }
export function saveMapping(paths, text, key) {
  const value = String(text).trim();
  if (!value || !key) return loadMapping(paths);
  return mutateJson(paths.mapping, {}, store => { store[value] = String(key); return store; });
}

/* ------------------------------------------------------------------ 拾取解析 */

/** 把词条值里的 `{name}` 转成正则通配（先转义正则元字符，再把 `\{name\}` 换成 `(.+?)`）。 */
export function placeholderPattern(value) {
  const escaped = String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escaped.replace(/\\\{([A-Za-z0-9_]+)\\\}/g, '(.+?)');
}

/**
 * 拾取一段界面文字，定到词典 key。四档依次：
 *  1. **标记 key**（构建期 data-text-key）——最准，直接命中；
 *  2. **已学映射**（人定过一次就记住）；
 *  3. **精确反查**（值逐字相等）；
 *  4. **占位符反查**（`{name}` 当通配，捕获参数值供核对）。
 * 返回 { source, key, row, candidates }：source ∈ mark / learned / reverse / candidates / none。
 * 恰好一条命中（精确或占位符）走 reverse（直接定）；多条才走 candidates（让人挑，挑完落映射）。
 */
export function resolvePick({ text, markedKey = '', rows, mapping = {} }) {
  const known = new Set(rows.map(row => row.key));
  const rowOf = key => rows.find(row => row.key === key) ?? null;
  if (markedKey && known.has(markedKey)) {
    return { source: 'mark', key: markedKey, row: rowOf(markedKey), candidates: [] };
  }
  const needle = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (needle && mapping[needle] && known.has(mapping[needle])) {
    return { source: 'learned', key: mapping[needle], row: rowOf(mapping[needle]), candidates: [] };
  }
  const candidates = [];
  for (const row of rows) {
    if (row.value === needle && needle) {
      candidates.push({ key: row.key, exact: true, score: 1000 + row.value.length });
      continue;
    }
    if (needle && row.placeholders?.length) {
      const match = new RegExp(`^${placeholderPattern(row.value)}$`).exec(needle);
      if (match) candidates.push({ key: row.key, exact: false, score: 500 - row.placeholders.length * 10 + row.value.length, params: match.slice(1) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, 10).map(item => ({ ...item, row: rowOf(item.key) }));
  if (!top.length) return { source: 'none', key: '', row: null, candidates: [] };
  if (top.length === 1) return { source: 'reverse', key: top[0].key, row: top[0].row, candidates: [] };
  return { source: 'candidates', key: '', row: null, candidates: top };
}

/* ------------------------------------------------------------------ 代理用的纯函数 */

/** 把工具端口写进实例 `/api/config` 的 localPort，游戏才会把 WS 连回代理（hostKey/build 等原样保留）。 */
export function rewriteConfig(json, localPort) {
  const config = JSON.parse(json);
  config.localPort = localPort;
  return JSON.stringify(config);
}

/** 工具图标：一张绿色圆点 SVG。数据 URI 给 `<link rel="icon">`，`/favicon.ico` 路由也回它——
 *  Chrome 总要去要一次 /favicon.ico（浏览器级请求，不走页面 response 管道），给它一个 200 就没了那个良性 404。 */
export const FAVICON_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><circle cx='8' cy='8' r='7' fill='#2f6f4f'/></svg>`;
export const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}`;

/** 给实例的 index.html 注入拾取器与面板样式（`</body>` 前；已注入过就不重复注入）。 */
export function injectPicker(html) {
  const tag = `<link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}"><link rel="stylesheet" href="/ui/panel.css"><script type="module" src="/ui/picker.js"></script>`;
  if (html.includes('/ui/picker.js')) return html;
  const index = html.lastIndexOf('</body>');
  return index < 0 ? `${html}${tag}` : `${html.slice(0, index)}${tag}${html.slice(index)}`;
}

/** WS 升级转发时改写给实例的头：实例只认 `origin.port === localPort`，所以 origin/host 都写成实例端口。 */
export function upgradeHeaders(headers, instancePort) {
  return { ...headers, host: `127.0.0.1:${instancePort}`, origin: `http://127.0.0.1:${instancePort}`, upgrade: 'websocket', connection: 'Upgrade' };
}

/** 找空闲端口：首选被占就退回系统随机（listen 0）。 */
export function freePort(preferred) {
  return new Promise(resolve => {
    const first = createNetServer();
    first.once('error', () => {
      const second = createNetServer();
      second.once('error', () => resolve(0));
      second.listen(0, '127.0.0.1', () => { const port = second.address().port; second.close(() => resolve(port)); });
    });
    first.listen(preferred, '127.0.0.1', () => { const port = first.address().port; first.close(() => resolve(port)); });
  });
}

/* ------------------------------------------------------------------ 实例元数据 */

export function readInstanceMeta(file) { return readJsonSafe(file, null); }
export function writeInstanceMeta(file, meta) {
  ensureDir(dirname(file));
  atomicWrite(file, `${JSON.stringify(meta, null, 2)}\n`);
}
