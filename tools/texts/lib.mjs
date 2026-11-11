#!/usr/bin/env node
/**
 * FB-046 第 4 波：文本词条管理工具的核心库。
 *
 * 与 `tools/feedback/` 同性质：**只用 Node.js 内置模块**，不参与 `npm.cmd run build`、
 * `scripts/package-win.mjs` 与 `scripts/build-id.mjs` 的源码哈希（那两个只碰 src/ 与 server/），
 * 也不进发布包。本机数据在 `tools/texts/data/`，已加进 .gitignore。
 *
 * 表里的行**不是另存一份清单**，而是每次从源码现扫：
 *  - 「当前中文」来自 `src/shared/text/` 的按域字典（唯一的真相源）；
 *  - 「引用位置」来自 `src/` `server/` `tests/` `scripts/` 里对该 key 的调用（只读，改源码才会变）；
 *  - 「备注」与「忽略的标记」是本机批注，存在 `data/notes.json`。
 * 所以源码改了、词条加了，重跑就能看到新增 key，不会出现清单与代码脱节。
 *
 * 标记（flags）就是台账 FB-046 第 ⑦ 条要的那几样红格：重复 key、缺 key、占位符对不上、死 key、
 * 值里出现不该有的字样。`check` 命令与网页表格共用这一份判定。
 */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** 仓库根（tools/texts/ 的上两级）。 */
export const repoRoot = join(here, '..', '..');

/** 词条层目录与其中不参与「内容」的三个文件。 */
export const TEXT_DIR = 'src/shared/text';
const TEXT_HELPERS = new Set(['index.ts', 'entries.ts', 'core.ts']);

/** 扫描引用时要看的源码范围。 */
export const REFERENCE_ROOTS = ['src', 'server', 'tests', 'scripts'];

/**
 * 分组：按**字典文件**归类（一个域一个文件，与核对闸门报的「17 个域文件」同一口径）。
 * 不用 key 前缀分组是因为前缀与文件不是一一对应——`uiRoom.ts` 里就有 `workshop.placeholder.*`，
 * `nodeDocs.ts` 里装着 `port.*` / `node.*` / `convenience.*` 三家。
 * 分组的意义是让「改一处文案要扫几十个文件」变成「按文件筛出来一次改完」。
 */
export const GROUPS = [
  { label: '对局与演出', files: ['engine.ts', 'engineGenerated.ts', 'engineInput.ts', 'engineConvenience.ts'] },
  { label: '节点与图', files: ['engineGraph.ts', 'graph.ts', 'graphNode.ts', 'nodeDocs.ts', 'effect.ts'] },
  { label: '房间与界面', files: ['room.ts', 'uiRoom.ts', 'lobby.ts'] },
  { label: '工坊', files: ['workshop.ts'] },
  { label: '联机与服务端', files: ['server.ts'] },
  { label: 'AI 编写', files: ['ai.ts'] },
  { label: '共用与校验', files: ['common.ts', 'validate.ts'] },
];
const FILE_TO_GROUP = new Map(GROUPS.flatMap(group => group.files.map(file => [file, group.label])));
export function groupOfFile(file) {
  const name = String(file).split('/').pop();
  return FILE_TO_GROUP.get(name) ?? '其它';
}
/** key 的域前缀（`engine.log.x` → `engine`）：只作为一列展示，不拿来分组。 */
export function domainOf(key) { return key.includes('.') ? key.slice(0, key.indexOf('.')) : '(无前缀)'; }
export const groupOf = groupOfFile;

/** 表格列定义（网页、CSV、校验共用这一份）。 */
export const COLUMNS = [
  { key: 'key', label: 'key', type: 'text', width: 240, readOnly: true },
  { key: 'group', label: '分组', type: 'enum', options: [...GROUPS.map(group => group.label), '其它'], width: 110, readOnly: true },
  { key: 'file', label: '字典文件', type: 'text', width: 150, readOnly: true },
  { key: 'prefix', label: 'key 前缀', type: 'text', width: 110, readOnly: true },
  { key: 'value', label: '当前中文', type: 'multiline', width: 420, readOnly: true },
  { key: 'placeholders', label: '占位符', type: 'text', width: 110, readOnly: true },
  { key: 'refs', label: '引用数', type: 'text', width: 70, readOnly: true },
  { key: 'locations', label: '引用位置（只读）', type: 'multiline', width: 300, readOnly: true },
  { key: 'flags', label: '标记', type: 'multiline', width: 220, readOnly: true },
  { key: 'note', label: '备注', type: 'multiline', width: 260 },
];

/** 词条 value 里的占位符名（与 core.ts 的 PLACEHOLDER 同一口径）。 */
export function placeholdersOf(value) {
  const found = [];
  for (const match of String(value).matchAll(/\{([A-Za-z0-9_]+)\}/g)) if (!found.includes(match[1])) found.push(match[1]);
  return found;
}

function walk(dir, filter, skip = []) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    if (!existsSync(current)) continue;
    for (const entry of readdirSafe(current)) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (!skip.includes(entry.name) && !full.split(sep).includes('node_modules')) stack.push(full);
      } else if (filter.test(entry.name)) out.push(full);
    }
  }
  return out;
}
function readdirSafe(dir) {
  try { return require_readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}
// 具名导入在文件头已经给全，这里只是给 readdirSafe 用一个稳定的引用
import { readdirSync as require_readdirSync } from 'node:fs';

const DICT_LINE = /^ {2}'([a-z][a-z0-9_.]*)': '((?:[^'\\]|\\.)*)',$/;
/** 读一份按域字典文件，产出 { key, domain, file, line, value }。 */
export function readDictionaryFiles(root = repoRoot) {
  const dir = join(root, TEXT_DIR);
  const rows = [];
  if (!existsSync(dir)) return rows;
  for (const entry of readdirSafe(dir).filter(item => item.isFile() && item.name.endsWith('.ts') && !TEXT_HELPERS.has(item.name))) {
    const rel = `${TEXT_DIR}/${entry.name}`;
    const text = readFileSync(join(dir, entry.name), 'utf8');
    text.replace(/\r\n/g, '\n').split('\n').forEach((line, index) => {
      const match = line.match(DICT_LINE);
      if (!match) return;
      rows.push({
        key: match[1],
        prefix: domainOf(match[1]),
        file: rel,
        group: groupOfFile(rel),
        line: index + 1,
        value: match[2].replace(/\\'/g, "'"),
        placeholders: placeholdersOf(match[2].replace(/\\'/g, "'")),
      });
    });
  }
  return rows;
}

/** 找一行里真正的 `//` 起点：JSX 正文里的 `http://…` 是文字，不是注释（这个坑搬文案时踩过一次，扫描口径要一致）。 */
function commentSlash(text) {
  for (let index = text.indexOf('//'); index >= 0; index = text.indexOf('//', index + 2)) {
    if (text[index - 1] === ':') continue;
    return index;
  }
  return -1;
}

/** 去掉注释：块注释按字符抹平保住行号，行注释只在引号成对时才截断（URL、`'//'` 这类不算）。 */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
    .split('\n')
    .map(line => {
      const index = commentSlash(line);
      if (index < 0) return line;
      const before = line.slice(0, index);
      const quotes = (before.match(/['"`]/g) ?? []).length;
      return quotes % 2 === 0 ? before : line;
    })
    .join('\n');
}

const CALL_PATTERN = /\b(?:t|tx|textRaw)\(\s*['"]([a-z][a-z0-9_.]*)['"]/g;
const ANY_KEY_PATTERN = /['"]([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)['"]/g;

/**
 * 扫源码：每个 key 的引用位置 + 调用点实际传出去的参数名。
 * 字典目录自己也扫（与 `scripts/text-audit.mjs` 同一口径：字典之间互引也算引用，
 * 否则这边会报出「死 key」而闸门说没有，两边数字对不上）；但引用会标出「只在字典里出现」。
 * 参数名从 `t('key', { p0: … })` 的**顶层键**取，够判定「占位符对不上」这一类。
 */
export function scanReferences(root = repoRoot, dictKeys = null) {
  const known = dictKeys ? new Set(dictKeys) : null;
  const refs = new Map();
  const calledParams = new Map();
  const unknown = new Map();
  const roots = [...REFERENCE_ROOTS.map(base => join(root, base)), join(root, TEXT_DIR)];
  // 同一行里一个 key 可能被两把正则各抓一次（`t('key')` 既是调用也是字符串），
  // 去重后引用数才是真实处数，界面上也不会出现连着两行一模一样的位置。
  const seen = new Map();
  const record = (key, where, insideDict) => {
    const mark = `${where.file}:${where.line}:${insideDict ? 'd' : 'c'}`;
    const marks = seen.get(key) ?? new Set();
    if (marks.has(mark)) return;
    marks.add(mark);
    seen.set(key, marks);
    const list = refs.get(key) ?? [];
    if (list.length < 500) list.push({ ...where, insideDict });
    refs.set(key, list);
  };
  for (const dir of roots) {
    for (const file of walk(dir, /\.(ts|tsx|mts)$/)) {
      const rel = relative(root, file).split(sep).join('/');
      const insideDict = rel.startsWith(`${TEXT_DIR}/`);
      // tests/ 与 scripts/ 里的引用只当「在哪被提到」，不参与判定：
      // 测试会故意引用不存在的 key（tests/text.test.ts 里的 common.hook.no_such_hook），
      // 也会故意多传参数去验证 t() 抛错，这些都不是线上问题。
      const production = !insideDict && (rel.startsWith('src/') || rel.startsWith('server/'));
      const text = stripComments(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
      const lines = text.split('\n');
      lines.forEach((line, index) => {
        for (const match of line.matchAll(CALL_PATTERN)) {
          const key = match[1];
          if (known && !known.has(key)) {
            if (production) {                                   // 字典里拼错的 key 由核对闸门管，这里只报线上的
              const list = unknown.get(key) ?? [];
              if (list.length < 20) list.push(`${rel}:${index + 1}`);
              unknown.set(key, list);
            }
            continue;
          }
          record(key, { file: rel, line: index + 1 }, insideDict);
          // 这条调用传了哪些参数名：必须紧跟 `,` 再接对象字面量，否则同一行后面别的 `{` 会误判
          const after = line.slice(match.index + match[0].length);
          if (!production || !/^\s*,\s*\{/.test(after)) continue;
          const names = topLevelParamNames(after);
          if (names.length) {
            const bag = calledParams.get(key) ?? new Set();
            for (const name of names) bag.add(name);
            calledParams.set(key, bag);
          }
        }
        // 字典之间还会以别的形式互引（条件选词、按 key 取原文），一律算引用；
        // 注意这里不能用 `continue`——它在 forEach 的回调里，不在循环体内（第一轮就是这么炸的）。
        if (known) for (const match of line.matchAll(ANY_KEY_PATTERN)) {
          if (!known.has(match[1])) continue;
          record(match[1], { file: rel, line: index + 1 }, insideDict);
        }
      });
    }
  }
  return { refs, calledParams, unknown };
}

/** 取一段文本里深度为 0 的第一个冒号位置（嵌套在 {} () [] 里的不算）。 */
function topLevelColon(segment) {
  let inner = 0;
  for (let index = 0; index < segment.length; index += 1) {
    const ch = segment[index];
    if (ch === '{' || ch === '(' || ch === '[') inner += 1;
    else if (ch === '}' || ch === ')' || ch === ']') inner -= 1;
    else if (ch === ':' && inner <= 0) return index;
  }
  return -1;
}

/**
 * 从 `…, { p0: x, p1: y })` 这段文本里取顶层参数名。
 * 先按深度 0 的逗号切成「一条条属性」，再在每条里取深度 0 冒号**左边**的名字：
 * 早先是边扫边把「逗号或冒号前的片段」当名字，结果最后一个属性的**值**也被当成名字
 * （`{ count: drawn }` 里报出个不存在的参数 drawn），一堆假硬伤就是这么来的。
 * 整条没有冒号的按简写属性处理（`{ seat }`），带点的、展开的（`...extra`）都不是名字。
 */
export function topLevelParamNames(text) {
  const start = text.indexOf('{');
  if (start < 0) return [];
  let depth = 0;
  let end = -1;
  for (let index = start; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (depth === 0) { end = index; break; } }
    else if (ch === ')' && depth === 0) return [];                 // 对象字面量之前就把调用收尾了
  }
  if (end < 0) return [];                                          // 跨行写的调用：这行取不到，留给 show 核对
  const segments = [];
  let inner = 0;
  let buffer = '';
  for (const ch of text.slice(start + 1, end)) {
    if (ch === '{' || ch === '(' || ch === '[') inner += 1;
    else if (ch === '}' || ch === ')' || ch === ']') inner -= 1;
    if (ch === ',' && inner <= 0) { segments.push(buffer); buffer = ''; continue; }
    buffer += ch;
  }
  segments.push(buffer);
  const names = [];
  for (const segment of segments) {
    const colon = topLevelColon(segment);
    const candidate = (colon < 0 ? segment : segment.slice(0, colon)).trim();
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(candidate)) names.push(candidate);
  }
  return names;
}

/**
 * 现扫一遍源码与字典，产出表格行 + 标记。
 * 标记分两级，跟核对闸门的口径对齐：
 *  - **hard**：闸门会判失败的那类（值为空、key 不合规范、没人引用的死 key、占位符与调用点对不上、
 *    写法可疑、值里出现 undefined 这种字样）；
 *  - **soft**：只是提醒（同一句话登记了两条、只在字典里互引没进界面）。
 */
export function buildRows(root = repoRoot) {
  const dict = readDictionaryFiles(root);
  const { refs, calledParams, unknown } = scanReferences(root, dict.map(row => row.key));
  const seenValue = new Map();
  const rows = dict.map(row => {
    const hard = [];
    const soft = [];
    const locations = refs.get(row.key) ?? [];
    const outsideDict = locations.filter(where => !where.insideDict);
    const called = calledParams.get(row.key);
    if (!row.value) hard.push('值为空');
    if (!/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(row.key)) hard.push('key 不合规范（要 域.小写蛇形）');
    if (row.key.includes('__')) hard.push('key 里有连续下划线');
    if (!locations.length) hard.push('死 key：源码里没人引用');
    else if (!outsideDict.length) soft.push('只在字典里互引，界面上没用到');
    // 跨行写的调用（`t('key', {\n p0: x })`）我这行级扫描取不到参数名，所以「没传值」只当提醒；
    // 反过来「多传了」是精确命中的，t() 会当场抛错，算硬伤。
    for (const name of row.placeholders) if (called && !called.has(name)) soft.push(`占位符 {${name}} 没在任何调用点取到（多半是跨行写法，去 show 里核对）`);
    if (called) for (const name of called) if (!row.placeholders.includes(name)) hard.push(`调用点多传了用不上的参数：${name}`);
    if (/\{(?![A-Za-z0-9_]+\})[^}]*\}/.test(row.value)) hard.push('占位符写法可疑');
    if (/undefined|null|\[object Object\]/.test(row.value)) hard.push('值里出现了不该有的字样');
    // 尾随 / 首部空格是**故意**的（副本名后缀、「 · 他人版本」前面那个空格、notice 分隔符都靠它拼出原句），
    // 所以这里不报 trim 类问题——tests/text.test.ts 也专门钉了这点。
    const twin = seenValue.get(row.value);
    if (twin) soft.push(`与 ${twin} 是同一句话（可以共用一条）`);
    else seenValue.set(row.value, row.key);
    return {
      ...row,
      placeholdersText: row.placeholders.join(' '),
      refCount: locations.length,
      outsideRefCount: outsideDict.length,
      locations: locations.slice(0, 8).map(where => `${where.file}:${where.line}${where.insideDict ? '（字典内）' : ''}`),
      called: [...(called ?? [])],
      hard,
      soft,
    };
  });
  const duplicates = dict.filter((row, index) => dict.findIndex(other => other.key === row.key) !== index)
    .map(row => `重复 key：${row.key}（${row.file}:${row.line}）`);
  const missing = [...unknown].map(([key, where]) => `引用了字典里没有的 key：${key}（${where.join(', ')}）`);
  return { rows, duplicates, missing };
}

/* ------------------------------------------------------------------ 本机批注存储 */

export function dataDir(root = repoRoot) { return process.env.FORGE_TEXTS_DATA || join(root, 'tools', 'texts', 'data'); }
export function pathsFor(dir) { return { dir, notes: join(dir, 'notes.json'), csv: join(dir, 'texts.csv'), journal: join(dir, 'journal.jsonl') }; }

function ensureDir(dir) { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }); }

/**
 * 读批注表：{ key: { note, ignored, updatedAt, editor } }。文件坏了不炸，备份后重来。
 */
export function readNotes(paths) {
  if (!existsSync(paths.notes)) return {};
  try {
    const parsed = JSON.parse(readFileSync(paths.notes, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    const broken = `${paths.notes}.bad`;
    writeFileSync(broken, readFileSync(paths.notes, 'utf8'), 'utf8');
    return {};
  }
}

const LOCK_RETRY = 40;
function lock(dir) {
  const file = join(dir, '.lock');
  for (let attempt = 0; attempt < LOCK_RETRY; attempt += 1) {
    try { const fd = openSync(file, 'wx'); closeSync(fd); return file; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); }
  }
  return '';
}

/** 跨进程安全写入：文件锁 + 临时文件原子替换，网页与命令行可以同时用同一份数据。 */
export function mutateNotes(paths, edit) {
  ensureDir(paths.dir);
  const lockFile = lock(paths.dir);
  try {
    const current = readNotes(paths);
    const next = edit(structuredClone(current)) ?? current;
    const tmp = `${paths.notes}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    renameSync(tmp, paths.notes);
    return next;
  } finally {
    if (lockFile) rmSync(lockFile, { force: true });
  }
}

export function stamp() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

export function noteEntry(paths, key, { note, ignored, editor = 'agent' } = {}) {
  if (!key) throw new Error('缺 key');
  return mutateNotes(paths, store => {
    const entry = store[key] ?? {};
    if (note !== undefined) entry.note = String(note).slice(0, 4000);
    if (ignored !== undefined) entry.ignored = Array.isArray(ignored) ? ignored.map(String) : [];
    entry.updatedAt = stamp();
    entry.editor = editor;
    store[key] = entry;
    return store;
  })[key];
}

export function dropNote(paths, key) {
  return mutateNotes(paths, store => { delete store[key]; return store; });
}

export function appendJournal(paths, record) {
  ensureDir(paths.dir);
  appendFileSync(paths.journal, `${JSON.stringify({ at: stamp(), ...record })}\n`, 'utf8');
}

/* ------------------------------------------------------------------ 导出与导入 */

/** 把现扫结果与批注合成「表」——网页、CSV、JSON 三种出口共用这一份。 */
export function tableFor(root = repoRoot, paths = pathsFor(dataDir(root))) {
  const { rows, duplicates, missing } = buildRows(root);
  const notes = readNotes(paths);
  const merged = rows.map(row => {
    const note = notes[row.key] ?? {};
    const ignored = (note.ignored ?? []).map(String);
    const kept = level => row[level].filter(flag => !ignored.some(label => flag.startsWith(label)));
    const hard = kept('hard');
    const soft = kept('soft');
    return {
      key: row.key,
      group: row.group,
      file: row.file.replace(`${TEXT_DIR}/`, ''),
      prefix: row.prefix,
      value: row.value,
      placeholders: row.placeholdersText,
      refs: String(row.refCount),
      outsideRefs: String(row.outsideRefCount),
      locations: row.locations.slice(0, 6).join('\n') + (row.locations.length > 6 ? `\n…共 ${row.locations.length} 处` : ''),
      called: row.called.join(' '),
      flags: [...hard, ...soft].join('；'),
      hard: hard.join('；'),
      soft: soft.join('；'),
      allHard: row.hard.join('；'),
      allSoft: row.soft.join('；'),
      note: note.note ?? '',
      ignored,
      updatedAt: note.updatedAt ?? '',
      editor: note.editor ?? '',
      source: `${row.file}:${row.line}`,
    };
  });
  return {
    rows: merged,
    duplicates,
    missing,
    problems: [...duplicates, ...missing],
    hardCount: merged.filter(item => item.hard).length,
    softCount: merged.filter(item => item.soft).length,
  };
}

const csvCell = value => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** 导出 CSV（带 BOM，Excel / WPS 直接打开不乱码）。列是「key / 分组 / 字典文件 / 中文 / 占位符 / 备注」，改完再 import 回来只动批注。 */
export const EXPORT_COLUMNS = ['key', 'group', 'file', 'value', 'placeholders', 'note'];
export function rowsToCsv(rows, columns = EXPORT_COLUMNS) {
  const header = columns.map(name => COLUMNS.find(column => column.key === name)?.label ?? name);
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) lines.push(columns.map(name => csvCell(row[name])).join(','));
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function parseCsv(text) {
  const clean = text.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const pushCell = () => { row.push(cell); cell = ''; };
  const pushRow = () => { if (row.length) { rows.push(row); row = []; } };
  for (let index = 0; index < clean.length; index += 1) {
    const ch = clean[index];
    if (quoted) {
      if (ch === '"') {
        if (clean[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { pushCell(); continue; }
    if (ch === '\n') { pushCell(); pushRow(); continue; }
    cell += ch;
  }
  // 结尾：文件以换行收尾（我们的导出就是这么写的），此时不要再补一个空行，
  // 否则导入会多出一条 key 为空白的记录。
  if (cell !== '' || row.length) { pushCell(); pushRow(); }
  if (rows.length < 2) return [];
  const header = rows[0].map(name => name.trim());
  return rows.slice(1).map(values => Object.fromEntries(header.map((name, index) => [name, values[index] ?? ''])));
}

/** 列名既认表头中文，也认导出口里的英文字段名。 */
function fieldFor(name) {
  const clean = String(name).trim();
  const byKey = COLUMNS.find(column => column.key === clean);
  if (byKey) return byKey.key;
  const byLabel = COLUMNS.find(column => column.label === clean || column.label.split('（')[0] === clean);
  return byLabel ? byLabel.key : '';
}

/**
 * 按 key 合并导入（JSON 数组或 CSV 文本都行）。只动本机批注那两列（备注、忽略的标记），
 * 「当前中文」不改——它的真相源是字典文件，要改就改字典，回头这张表自己会跟着变。
 */
export function importRows(paths, payload, { mode = 'merge' } = {}) {
  // 三种输入都要认：数组（界面里 JSON.parse 过的）、JSON 文本（以 [ 或 { 开头）、CSV 文本。
  // 早先只按 CSV 解析，结果把导出的 JSON 文本当 CSV 读，一行都对不上 key，导入安静地落了 0 条。
  let list = payload;
  if (typeof list === 'string') {
    const trimmed = list.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try { list = JSON.parse(trimmed); } catch { list = []; }
    }
    if (typeof list === 'string') list = parseCsv(list);
  }
  if (!Array.isArray(list)) list = [];
  const normalized = [];
  for (const raw of list) {
    const entry = {};
    let key = '';
    for (const [name, value] of Object.entries(raw ?? {})) {
      const field = fieldFor(name);
      if (field === 'key') { key = String(value).trim(); continue; }
      if (field === 'note') { entry.note = String(value ?? ''); continue; }
      // 「已忽略的标记」不在 COLUMNS 里（它是批注的一部分），要按名字认；JSON 导出的是数组，CSV 里用「；」分隔
      if (name === 'ignored' || name === '已忽略') {
        entry.ignored = Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[；;]/).map(text => text.trim()).filter(Boolean);
        continue;
      }
      if (field === 'flags' || field === 'group' || field === 'file' || field === 'prefix' || field === 'value' || field === 'placeholders' || field === 'refs' || field === 'locations' || field === 'hard' || field === 'soft') continue;
    }
    if (!key) continue;
    // 只落真的带了批注的行：CSV 导出给每一行都写了备注列（多数是空的），
    // 不加这道判断的话，整表导回来会把 2729 条空备注灌进 notes.json。
    // 代价：CSV / JSON 导入不能用来「清空」某条备注，清空走界面或 `forget <key>`。
    if ((entry.note === undefined || entry.note === '') && entry.ignored === undefined) continue;
    normalized.push({ key, ...entry });
  }
  const store = mutateNotes(paths, current => {
    if (mode === 'replace') current = {};
    for (const item of normalized) {
      const existing = current[item.key] ?? {};
      current[item.key] = { ...existing, ...item, updatedAt: stamp(), editor: '导入' };
    }
    return current;
  });
  return { changed: normalized.length, keys: normalized.map(item => item.key), store };
}

/** 导出 JSON。批注为空就不写那两个字段，这样这份导出再 import 回来是个幂等空操作，不会把空备注灌满整张表。 */
export function exportJson(table) {
  return `${JSON.stringify(table.rows.map(row => {
    const item = { key: row.key, group: row.group, value: row.value, placeholders: row.placeholders, source: row.source };
    if (row.note) item.note = row.note;
    if (row.ignored.length) item.ignored = row.ignored;
    return item;
  }), null, 2)}\n`;
}
