/**
 * FB-048：把「在表里改词条」变成一次安全的写盘。
 *
 * 真人定的口径是**预览之后还要最后一次确认才真正写入**，所以这里拆成两步：
 *  - `planEdits()` 只算计划（哪条、哪一行、改前改后的源码行长什么样、有什么风险），一个字都不写；
 *  - `applyEdits()` 带着预览的凭据来写：写之前重新读文件、逐行确认「那一行现在仍是预览时看到的原文」，
 *    对不上就整批不写（防止预览期间有人手工改过字典）；写之前把整份文件备份到 data/backups/，
 *    写完跑一次 `scripts/check-text.mjs`，不过就从备份回滚。
 *
 * 工具只动字典那一个文件的对应那一行：不重排、不碰注释、不动别的 key、不改 key 名、不动调用点。
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWrite, appendJournal, ensureDir, repoRoot, stampDir } from './store.mjs';
import { encodeDictValue, reviewValue } from './value.mjs';

/** 字典定义行的形状：两个空格 + 'key': 'value', ——不匹配就拒绝写，绝不盲改。 */
const LINE_SHAPE = /^ {2}'([a-z][a-z0-9_.]*)': '((?:[^'\\]|\\.)*)',$/;

const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 16);

function readLines(file) {
  const raw = readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  return { raw, eol, lines: raw.replace(/\r\n/g, '\n').split('\n') };
}

/** 预览一次改动。rows 用 tableFor / buildRows 的结果（要有 key / file / line / value）。 */
export function planEdits(root, rows, edits, { allowHard = [] } = {}) {
  const byKey = new Map(rows.map(row => [row.key, row]));
  const allowed = new Set(allowHard);
  const items = [];
  const blockers = [];
  for (const edit of edits) {
    const row = byKey.get(edit.key);
    if (!row) { blockers.push(`${edit.key}：字典里没有这条`); continue; }
    const newValue = String(edit.value ?? '');
    const review = reviewValue(row, newValue);
    if (review.hard.length && !allowed.has(row.key)) {
      blockers.push(`${row.key}：${review.hard.join('；')}`);
      continue;
    }
    const file = join(root, row.file);
    const { lines } = readLines(file);
    const oldLine = lines[row.line - 1] ?? '';
    const shape = oldLine.match(LINE_SHAPE);
    if (!shape || shape[1] !== row.key) {
      blockers.push(`${row.file}:${row.line} 现在不是 ${row.key} 的定义行（文件被改过或行号漂了，先重新扫一遍再来）`);
      continue;
    }
    const newLine = `  '${row.key}': '${encodeDictValue(newValue)}',`;
    items.push({
      key: row.key,
      file: row.file,
      line: row.line,
      source: row.source,
      oldValue: row.value,
      newValue,
      oldLine,
      newLine,
      changed: oldLine !== newLine,
      hard: review.hard,
      warn: review.warn,
    });
  }
  const token = hash(items.map(item => `${item.file}:${item.line}:${item.oldLine}`).join('\n'));
  const untouched = items.filter(item => !item.changed).map(item => item.key);
  return { items, blockers, token, untouched, checkedAt: Date.now() };
}

/** 带上预览的凭据正式写入。{check:false} 用于自检（夹具目录里没有核对脚本）。 */
export function applyEdits(root, plan, { paths, check = true, expectedToken = '' } = {}) {
  if (!plan?.items?.length) return { ok: false, reason: '没有要写的条目（预览时被拦掉了？）', stale: [] };
  if (expectedToken && plan.token && expectedToken !== plan.token) {
    return { ok: false, reason: '预览凭据对不上，请重新预览一次', stale: [] };
  }

  // ① 逐行复核：预览之后文件要是被人改过（哪怕改了同一文件的别处），整批都不写
  const files = new Map();
  const stale = [];
  for (const item of plan.items) {
    if (!files.has(item.file)) files.set(item.file, readLines(join(root, item.file)));
    const current = files.get(item.file).lines[item.line - 1] ?? '';
    if (current !== item.oldLine) stale.push(`${item.file}:${item.line} 已变成「${current.trim().slice(0, 60)}」，与预览时不一致`);
  }
  if (stale.length) return { ok: false, reason: '预览之后文件变过，这一批没有写入', stale };

  const backupDir = paths ? join(paths.backups, stampDir()) : '';
  if (backupDir) ensureDir(backupDir);
  const written = [];
  const rollback = [];
  try {
    // ② 备份 + 按行替换 + 原子写（保持文件原本的换行风格）
    for (const [file, snapshot] of files) {
      const edits = plan.items.filter(item => item.file === file);
      if (!edits.length) continue;
      if (backupDir) atomicWrite(join(backupDir, file.split('/').pop()), snapshot.raw);
      const lines = [...snapshot.lines];
      for (const item of edits) lines[item.line - 1] = item.newLine;
      const next = lines.join(snapshot.eol);
      rollback.push({ file, before: snapshot.raw });
      atomicWrite(join(root, file), next);
      written.push(...edits.map(item => `${item.key}（${item.file}:${item.line}）`));
    }
  } catch (error) {
    for (const entry of rollback) atomicWrite(join(root, entry.file), entry.before);
    return { ok: false, reason: `写入失败，已回滚：${error?.message ?? error}`, stale: [] };
  }

  // ③ 写完就跑核对闸门；不过就把改前的原文写回去
  if (check) {
    const audit = spawnSync(process.execPath, ['scripts/check-text.mjs'], { cwd: root, encoding: 'utf8' });
    if (audit.status !== 0) {
      for (const entry of rollback) atomicWrite(join(root, entry.file), entry.before);
      const why = `${audit.stdout ?? ''}${audit.stderr ?? ''}`.split(/\r?\n/).filter(Boolean).slice(-4).join(' / ');
      return { ok: false, reason: `核对未通过，已回滚这一批：${why}`, stale: [], rolledBack: true };
    }
  }

  if (paths) appendJournal(paths, { action: 'edit', entries: written, backup: backupDir || '（没备份）' });
  return { ok: true, written, backup: backupDir, stale: [] };
}
