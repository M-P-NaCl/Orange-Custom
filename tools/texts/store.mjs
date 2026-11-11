/**
 * tools/texts 的本机存储底座（FB-048 拆出来给 notes.json 与 links.json 共用）。
 *
 * 与 `tools/feedback/lib.mjs` 同一套做法：**只用 Node 内置模块**，跨进程文件锁 +
 * 临时文件原子替换，所以网页界面、命令行、agent 手改 JSON 三者可以同时用同一份数据，
 * 谁后写谁生效、不会互相覆盖半个文件。
 */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** 仓库根（tools/texts/ 的上两级）：按脚本位置算，不跟当前目录走。 */
export const repoRoot = join(here, '..', '..');

export function dataDir(root = repoRoot) { return process.env.FORGE_TEXTS_DATA || join(root, 'tools', 'texts', 'data'); }

/** 三份本机文件：批注、关系、写字典前的备份（都在 .gitignore 的 data/ 里）。 */
export function pathsFor(dir) {
  return {
    dir,
    notes: join(dir, 'notes.json'),
    links: join(dir, 'links.json'),
    backups: join(dir, 'backups'),
    journal: join(dir, 'journal.jsonl'),
    csv: join(dir, 'texts.csv'),
  };
}

export function ensureDir(dir) { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }); }

const LOCK_RETRY = 40;
export function lock(dir) {
  ensureDir(dir);
  const file = join(dir, '.lock');
  for (let attempt = 0; attempt < LOCK_RETRY; attempt += 1) {
    try { const fd = openSync(file, 'wx'); closeSync(fd); return file; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); }
  }
  return '';                                        // 拿不到锁也继续读写，最坏是并发覆盖，不炸
}
export function unlock(lockFile) { if (lockFile) rmSync(lockFile, { force: true }); }

/** 临时文件 + rename：读者要么看到旧的完整文件，要么看到新的完整文件。 */
export function atomicWrite(file, text) {
  ensureDir(dirname(file));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, file);
}

export function readJsonSafe(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed ?? fallback;
  } catch {
    // 坏了不炸：整份存成 .bad 让人能捞，然后按空表继续（真人手改 JSON 打错逗号是常事）
    writeFileSync(`${file}.bad`, readFileSync(file, 'utf8'), 'utf8');
    return fallback;
  }
}

/** 读 → 改 → 原子写的通用流程（带文件锁）。edit 返回 undefined 表示只读不改。 */
export function mutateJson(file, fallback, edit, { dir = dirname(file) } = {}) {
  const lockFile = lock(dir);
  try {
    const current = readJsonSafe(file, fallback);
    const next = edit(structuredClone(current)) ?? current;
    atomicWrite(file, `${JSON.stringify(next, null, 2)}\n`);
    return next;
  } finally {
    unlock(lockFile);
  }
}

export function stamp() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

/** 备份名里的时间戳要能排序，也不能带 Windows 文件名里不合法的字符。 */
export function stampDir() { return stamp().replace(/[: ]/g, '-'); }

export function appendJournal(paths, record) {
  ensureDir(paths.dir);
  try { appendFileSync(paths.journal, `${JSON.stringify({ at: stamp(), ...record })}\n`, 'utf8'); } catch { /* 流水写不进去不影响主功能 */ }
}
