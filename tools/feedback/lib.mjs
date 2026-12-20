/**
 * 反馈表核心库：优化项与 Bug 反馈的字段定义、读写、CSV 互转与处理记录。
 *
 * 与游戏本体互不依赖：只用 Node.js 内置模块，不需要 npm ci，也不参与
 * `scripts/build-id.mjs` 的源码哈希和 `scripts/package-win.mjs` 的打包。
 * 数据默认落在 `tools/feedback/data/`（已加入 .gitignore，只留本机）。
 *
 * 写入统一走 `mutateStore`：跨进程文件锁 + 临时文件原子替换，浏览器界面与
 * `cli.mjs` 可以同时使用同一份数据，agent 手改 JSON 也不会被覆盖。
 */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 反馈条目的类别。 */
export const KINDS = ['Bug', '优化', '其他'];

/** 严重度（Bug）与优先级（优化项）共用一列。 */
export const SEVERITIES = ['阻断', '严重', '一般', '轻微'];

/**
 * 状态流转：待确认 → 已确认 → 处理中 → 待验证 → 已完成 → 已发布。
 * 与 docs/DEVELOPMENT.md 的「源码已实现 / 检查通过 / 人工验收 / 已打包」口径对齐：
 * 代码改完但没人复验用「待验证」，人工验收过了才「已完成」，随发布包出去才「已发布」。
 */
export const STATUSES = ['待确认', '已确认', '处理中', '待验证', '已完成', '已发布', '暂不处理', '重复'];

/** 未处理完的状态，界面与命令行默认只看这些。 */
export const OPEN_STATUSES = ['待确认', '已确认', '处理中', '待验证'];

/** 涉及模块，取自 docs/DEVELOPMENT.md 的能力表。 */
export const AREAS = ['对局与演出', '联机与续局', '工坊与分享', '节点语言', 'AI辅助', 'Windows发布', '测试与自动化', '文档', '其他'];

/** 反馈来源。 */
export const SOURCES = ['真人试玩', '玩家反馈', '开发自查', 'agent复查', '其他'];

/** 常见复现环境，仅作参考（该列可自由填写）。 */
export const ENVS = ['Windows x64 源码', 'Windows 游戏包', 'Android 手机浏览器', 'iOS 手机浏览器', 'macOS', 'Linux'];

/** 表格列定义，界面、CSV 与校验共用这一份。 */
export const COLUMNS = [
  { key: 'id', label: '编号', type: 'id', width: 82, readOnly: true },
  { key: 'status', label: '状态', type: 'enum', options: STATUSES, width: 110 },
  { key: 'kind', label: '类别', type: 'enum', options: KINDS, width: 76 },
  { key: 'severity', label: '严重度/优先级', type: 'enum', options: SEVERITIES, width: 118 },
  { key: 'title', label: '标题', type: 'text', width: 260 },
  { key: 'area', label: '涉及模块', type: 'enumfree', options: AREAS, width: 122 },
  { key: 'source', label: '来源', type: 'enumfree', options: SOURCES, width: 106 },
  { key: 'reporter', label: '报告人', type: 'text', width: 96 },
  { key: 'env', label: '环境/设备', type: 'enumfree', options: ENVS, width: 148 },
  { key: 'detail', label: '现象与需求', type: 'multiline', width: 330 },
  { key: 'repro', label: '复现步骤 / 期望', type: 'multiline', width: 300 },
  { key: 'devTask', label: '对应待办', type: 'text', width: 96 },
  { key: 'fixRef', label: '修复标识', type: 'text', width: 140 },
  { key: 'verify', label: '验证方式与结果', type: 'multiline', width: 300 },
  { key: 'reportedAt', label: '提出日期', type: 'date', width: 104 },
  { key: 'confirmedBy', label: '确认人', type: 'text', width: 96 },
  { key: 'updatedAt', label: '最近更新', type: 'stamp', width: 142, readOnly: true },
  { key: 'log', label: '处理记录', type: 'log', width: 260 },
];

const FIELD_BY_KEY = new Map(COLUMNS.map((column) => [column.key, column]));
const FIELD_BY_LABEL = new Map(COLUMNS.flatMap((column) => {
  // 表头认完整列名，也认「严重度/优先级」这类斜杠列名的任一半，手写 CSV 不必一字不差。
  const names = [column.label, ...column.label.split('/').map((part) => part.trim())];
  return [...new Set(names.filter(Boolean))].map((name) => [name, column]);
}));

const MAX_TEXT = 4000;

export function toolDir() {
  return dirname(fileURLToPath(import.meta.url));
}

/** 数据目录：默认 `tools/feedback/data`，可用 `FORGE_FEEDBACK_DATA` 指到别处（自检与隔离验证用）。 */
export function dataDir() {
  return process.env.FORGE_FEEDBACK_DATA || join(toolDir(), 'data');
}

export function pathsFor(dir = dataDir()) {
  return { dir, json: join(dir, 'feedback.json'), csv: join(dir, 'feedback.csv'), journal: join(dir, 'journal.jsonl'), lock: join(dir, '.lock') };
}

const pad = (n) => String(n).padStart(2, '0');

/** 本机时间戳，字典序即时间序。 */
export function stamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function day(date = new Date()) {
  return stamp(date).slice(0, 10);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 跨进程排他锁：`.lock` 以 O_EXCL 抢占，超过 15 秒视为残留锁自动清理。 */
function withLock(dir, run) {
  const paths = pathsFor(dir);
  mkdirSync(paths.dir, { recursive: true });
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const fd = openSync(paths.lock, 'wx');
      writeFileSync(fd, `${process.pid} ${stamp()}\n`);
      closeSync(fd);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let age = Infinity;
      try { age = Date.now() - statSync(paths.lock).mtimeMs; } catch { /* 刚好被别人释放，继续抢 */ }
      if (age > 15000) { try { rmSync(paths.lock, { force: true }); } catch { /* 忽略 */ } continue; }
      if (Date.now() > deadline) throw new Error(`反馈表数据正被其他进程写入，请稍后重试：${paths.lock}`);
      sleepSync(30);
    }
  }
  try {
    return run();
  } finally {
    try { rmSync(paths.lock, { force: true }); } catch { /* 忽略 */ }
  }
}

function cleanText(value, limit = MAX_TEXT) {
  const text = value === undefined || value === null ? '' : String(value);
  return text.replace(/\r\n/g, '\n').trimEnd().slice(0, limit);
}

/** 单条处理记录：{ at, by, action, text }。 */
function normalizeLogEntry(entry) {
  return {
    at: cleanText(entry?.at, 32),
    by: cleanText(entry?.by, 48),
    action: cleanText(entry?.action, 24),
    text: cleanText(entry?.text, MAX_TEXT),
  };
}

/** 补全一条记录的字段、限制长度、把处理记录规整为可渲染的结构。 */
export function normalizeItem(raw = {}) {
  const item = {};
  for (const column of COLUMNS) {
    if (column.type === 'log') continue;
    if (column.type === 'id') item.id = cleanText(raw.id, 24).toUpperCase();
    else item[column.key] = cleanText(raw[column.key], column.type === 'date' || column.type === 'stamp' ? 32 : MAX_TEXT);
  }
  item.log = (Array.isArray(raw.log) ? raw.log : []).map(normalizeLogEntry).filter((entry) => entry.text || entry.action);
  if (!item.reportedAt) item.reportedAt = day();
  return item;
}

export function emptyStore() {
  return { version: 1, rev: 0, updatedAt: stamp(), items: [] };
}

/** 读盘并规整；文件不存在时返回空表，解析失败时报出文件路径。 */
export function readStore(dir = dataDir()) {
  const paths = pathsFor(dir);
  if (!existsSync(paths.json)) return emptyStore();
  let raw;
  try {
    raw = JSON.parse(readFileSync(paths.json, 'utf8'));
  } catch (error) {
    throw new Error(`反馈表数据无法解析：${paths.json}（${error.message}）`);
  }
  const items = Array.isArray(raw?.items) ? raw.items.map(normalizeItem) : [];
  const seen = new Set();
  for (const item of items) {
    if (!item.id) item.id = nextId(items.filter((other) => other !== item && other.id));
    while (seen.has(item.id)) item.id = bumpId(item.id);
    seen.add(item.id);
  }
  return { version: 1, rev: Number.isFinite(raw?.rev) ? raw.rev : 0, updatedAt: cleanText(raw?.updatedAt, 32) || stamp(), items };
}

function writeStoreUnlocked(dir, store) {
  const paths = pathsFor(dir);
  mkdirSync(paths.dir, { recursive: true });
  const tmp = `${paths.json}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`);
  renameSync(tmp, paths.json);
  // CSV 是同一份数据的镜像，方便直接用 Excel/WPS 打开；写失败不影响 JSON 本体。
  try {
    const csvTmp = `${paths.csv}.tmp`;
    writeFileSync(csvTmp, itemsToCsv(store.items));
    renameSync(csvTmp, paths.csv);
  } catch { /* 忽略镜像失败 */ }
}

/** 在文件锁内「读最新 → 改动 → 原子写回」，返回 mutate 的结果与写回后的表。 */
export function mutateStore(dir, mutate, meta = {}) {
  return withLock(dir, () => {
    const store = readStore(dir);
    const result = mutate(store, meta) ?? {};
    store.rev = (Number.isFinite(store.rev) ? store.rev : 0) + 1;
    store.updatedAt = stamp();
    writeStoreUnlocked(dir, store);
    if (Array.isArray(result.entries) && result.entries.length) appendJournal(dir, result.entries);
    return { store, ...result };
  }, meta);
}

function appendJournal(dir, entries) {
  const paths = pathsFor(dir);
  try {
    appendFileSync(paths.journal, `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`);
  } catch { /* 流水只做审计，写失败不阻塞保存 */ }
}

/** 编号形如 `FB-001`，按现有最大序号加一。`prefix` 给别的台账用（如界面管理工具的 `UI-`）。 */
export function nextId(items, prefix = 'FB') {
  let max = 0;
  for (const item of items) {
    const digits = /(\d+)\s*$/.exec(String(item?.id ?? ''));
    if (digits) max = Math.max(max, Number(digits[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

function bumpId(id, prefix = 'FB') {
  const digits = /(\d+)\s*$/.exec(String(id));
  if (!digits) return `${prefix}-${String(Math.floor(Math.random() * 999) + 1).padStart(3, '0')}`;
  return `${String(id).slice(0, digits.index)}${String(Number(digits[1]) + 1).padStart(digits[1].length, '0')}`;
}

function makeEntry(item, action, by, text) {
  return { at: stamp(), id: item.id, by: cleanText(by, 48) || 'dev', action, text: cleanText(text) };
}

function itemSummary(item) {
  return `${item.kind || '?'}｜${item.title || '（无标题）'}`.slice(0, 120);
}

function logEntryOf(entry) {
  return { at: entry.at, by: entry.by, action: entry.action, text: entry.text };
}

/**
 * 写入可编辑字段：状态变化会自动记一条「状态」处理记录，并在首次离开「待确认」时补上确认人。
 * `entries` 收集要写进流水的条目；`note` 是一次补充说明。
 */
function applyPatch(item, fields, { by, note, entries }) {
  const before = item.status;
  for (const [key, value] of Object.entries(fields)) {
    const column = FIELD_BY_KEY.get(key);
    if (!column || column.readOnly || column.type === 'log') continue;
    item[key] = cleanText(value, column.type === 'date' || column.type === 'stamp' ? 32 : MAX_TEXT);
  }
  const statusChanged = Boolean(item.status) && item.status !== before;
  if (statusChanged && (!before || before === '待确认') && STATUSES.indexOf(item.status) > 0 && !item.confirmedBy) {
    item.confirmedBy = cleanText(by, 48) || 'dev';
  }
  if (statusChanged) entries.push(makeEntry(item, '状态', by, `状态：${before || '（新建）'} → ${item.status}${note ? `（${cleanText(note)}）` : ''}`));
  else if (note) entries.push(makeEntry(item, '说明', by, cleanText(note)));
}

export function findItem(store, id) {
  const wanted = String(id ?? '').trim().toUpperCase();
  return store.items.find((item) => item.id === wanted);
}

/** 新建一条反馈，返回 { item, entries }。`idPrefix` 默认 `FB`，界面管理工具传 `UI`。 */
export function createItem(dir, fields = {}, meta = {}, { idPrefix = 'FB' } = {}) {
  const result = mutateStore(dir, (store) => {
    const item = normalizeItem({ ...fields, id: '' });
    item.id = nextId(store.items, idPrefix);
    if (!item.status) item.status = '待确认';
    if (!item.kind) item.kind = 'Bug';
    if (!item.severity) item.severity = '一般';
    if (!item.reporter) item.reporter = cleanText(meta.by, 48) || '';
    item.updatedAt = stamp();
    const entries = [makeEntry(item, '创建', meta.by ?? item.reporter, `提出：${itemSummary(item)}`)];
    if (meta.note) entries.push(makeEntry(item, '说明', meta.by, cleanText(meta.note)));
    item.log = entries.map(logEntryOf);
    store.items.unshift(item);
    return { item, entries };
  }, meta);
  return { item: result.item, entries: result.entries };
}

/** 改动一条反馈的任意可写字段；状态变化或 `note` 会写进处理记录。 */
export function patchItem(dir, id, fields = {}, meta = {}) {
  return mutateStore(dir, (store) => {
    const item = findItem(store, id);
    if (!item) return { missing: String(id) };
    const entries = [];
    applyPatch(item, fields, { by: meta.by, note: meta.note, entries });
    item.log.push(...entries.map(logEntryOf));
    item.updatedAt = stamp();
    return { item, entries };
  }, meta);
}

/** 只追加一条处理记录，不改字段。 */
export function noteItem(dir, id, text, meta = {}) {
  return mutateStore(dir, (store) => {
    const item = findItem(store, id);
    if (!item) return { missing: String(id) };
    const entry = makeEntry(item, meta.action || '说明', meta.by, cleanText(text));
    item.log.push(logEntryOf(entry));
    item.updatedAt = stamp();
    return { item, entries: [entry] };
  }, meta);
}

export function deleteItem(dir, id, meta = {}) {
  return mutateStore(dir, (store) => {
    const item = findItem(store, id);
    if (!item) return { missing: String(id) };
    store.items = store.items.filter((other) => other.id !== item.id);
    const entry = makeEntry(item, '删除', meta.by, `删除：${itemSummary(item)}${meta.note ? `（${cleanText(meta.note)}）` : ''}`);
    return { removed: item, entries: [entry] };
  }, meta);
}

/** 按编号合并导入（编号为空或不存在则新建），`mode: 'replace'` 为整表替换。 */
export function importItems(dir, rows, { mode = 'merge', by, idPrefix = 'FB' } = {}) {
  return mutateStore(dir, (store) => {
    const entries = [];
    let added = 0, updated = 0;
    if (mode === 'replace') store.items = [];
    for (const raw of rows) {
      const incoming = normalizeItem(raw);
      const existing = incoming.id ? findItem(store, incoming.id) : undefined;
      if (existing) {
        const itemEntries = [];
        applyPatch(existing, incoming, { by, entries: itemEntries });
        existing.log.push(...itemEntries.map(logEntryOf));
        for (const entry of (Array.isArray(raw.log) ? raw.log : [])) {
          const normalized = normalizeLogEntry(entry);
          if (normalized.text || normalized.action) existing.log.push(normalized);
        }
        existing.updatedAt = stamp();
        updated += 1;
      } else {
        if (!incoming.id) incoming.id = nextId(store.items, idPrefix);
        if (!incoming.status) incoming.status = '待确认';
        incoming.updatedAt = stamp();
        if (!incoming.log.length) incoming.log = [logEntryOf(makeEntry(incoming, '导入', by, `导入：${itemSummary(incoming)}`))];
        store.items.push(incoming);
        entries.push(makeEntry(incoming, '导入', by, `导入：${itemSummary(incoming)}`));
        added += 1;
      }
    }
    store.items.sort((a, b) => a.id.localeCompare(b.id, 'en'));
    return { added, updated, entries };
  }, {});
}

function csvCell(value) {
  const text = value === undefined || value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 导出为带表头的 CSV；处理记录列是 JSON 文本，可原样导回。 */
export function itemsToCsv(items) {
  const lines = [COLUMNS.map((column) => csvCell(column.label)).join(',')];
  for (const item of items) {
    lines.push(COLUMNS.map((column) => (column.type === 'log' ? csvCell(JSON.stringify(item.log ?? [])) : csvCell(item[column.key]))).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** 解析 CSV：表头认中文列名，也认英文字段名；处理记录列接受 JSON 或纯文本。 */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ',') { row.push(cell); cell = ''; continue; }
    if (char === '\r') continue;
    if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += char;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift();
  if (!header) return [];
  const keys = header.map((name) => {
    const label = String(name ?? '').trim();
    return FIELD_BY_LABEL.get(label)?.key ?? FIELD_BY_KEY.get(label)?.key ?? '';
  });
  const out = [];
  for (const cells of rows) {
    if (!cells.some((value) => String(value ?? '').trim())) continue;
    const raw = { log: [] };
    keys.forEach((key, position) => { if (key) raw[key] = cells[position] ?? ''; });
    const logText = String(raw.log ?? '').trim();
    if (logText.startsWith('[')) {
      try { const parsed = JSON.parse(logText); raw.log = Array.isArray(parsed) ? parsed : []; } catch { raw.log = []; }
    } else if (logText) {
      raw.log = [{ at: stamp(), by: '导入', action: '说明', text: logText }];
    }
    out.push(raw);
  }
  return out;
}

/** 校验字段是否合理（不改数据），供界面提示与命令行 `check` 使用。 */
export function inspect(items) {
  const warnings = [];
  const seen = new Set();
  for (const item of items) {
    if (!item.title) warnings.push({ id: item.id, message: '缺少标题' });
    if (seen.has(item.id)) warnings.push({ id: item.id, message: '编号重复' });
    seen.add(item.id);
    if (item.status && !STATUSES.includes(item.status)) warnings.push({ id: item.id, message: `未知状态「${item.status}」` });
    if (item.kind && !KINDS.includes(item.kind)) warnings.push({ id: item.id, message: `未知类别「${item.kind}」` });
    if ((item.status === '已完成' || item.status === '已发布') && !item.fixRef) warnings.push({ id: item.id, message: '已解决但未写修复标识（提交号或构建标识）' });
    if ((item.status === '已完成' || item.status === '已发布') && !item.verify) warnings.push({ id: item.id, message: '已解决但未写验证方式与结果' });
  }
  return warnings;
}

/** 界面与命令行共用的汇总：按状态与类别计数。 */
export function summarize(items) {
  const status = Object.fromEntries(STATUSES.map((name) => [name, 0]));
  const kind = Object.fromEntries(KINDS.map((name) => [name, 0]));
  for (const item of items) {
    status[item.status] = (status[item.status] ?? 0) + 1;
    kind[item.kind] = (kind[item.kind] ?? 0) + 1;
  }
  return { total: items.length, open: items.filter((item) => OPEN_STATUSES.includes(item.status)).length, status, kind };
}

/** 交给界面构建表头与下拉的元数据（字段定义只在服务端维护一份）。 */
export function sheetMeta(dir = dataDir()) {
  const paths = pathsFor(dir);
  return {
    columns: COLUMNS,
    enums: { kinds: KINDS, severities: SEVERITIES, statuses: STATUSES, openStatuses: OPEN_STATUSES, areas: AREAS, sources: SOURCES, envs: ENVS },
    dataDir: paths.dir,
    json: paths.json,
    csv: paths.csv,
    journal: paths.journal,
    exists: existsSync(paths.json),
  };
}
