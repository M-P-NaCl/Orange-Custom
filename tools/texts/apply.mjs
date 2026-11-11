/**
 * FB-049：「正式应用文本」——把字典改动重新构建进 dist/ 产物。
 *
 * 背景就是真人这次撞上的那件事：工具确实把文案写进了字典（也提交了），可他看的界面读的是
 * 13:03 那次构建的 `dist/`，产物里还是旧字样，所以「改了没生效」。
 * 这一层把最后那一步搬进工具里，但**只做一件事：跑 `npm.cmd run build`**。
 * 不动正在跑的游戏进程（那是别人的对局），也不碰 git（提交时机归真人）。
 *
 * 「待应用」怎么算：不看产物里嵌了哪句（猜不准），而是拿 `dist/build-id.txt` 的修改时间与
 * `data/journal.jsonl` 里 action=edit 的写入流水比——比那次构建更晚的写入就是还没进产物的改动。
 * 流水是工具自己写的，等于自带证据。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { repoRoot } from './store.mjs';

const BUILD_ID_FILE = 'dist/build-id.txt';

/** 上一次构建的时间；没构建过返回 0（那就都算待应用）。 */
export function lastBuildAt(root = repoRoot) {
  const file = join(root, BUILD_ID_FILE);
  if (!existsSync(file)) return { at: 0, buildId: '' };
  const buildId = readFileSync(file, 'utf8').trim();
  return { at: statSync(file).mtimeMs, buildId };
}

/**
 * 待应用的改动清单。edits 只认工具自己写的写入流水（applyEdits 记的），
 * 手工编辑字典的人不走这里——那种情况按钮会显示「0 条」但构建照样能跑，不会因为
 * 流水缺失就撒谎说「产物是新的」（另外给了 hint 说明这条边界）。
 */
export function pendingChanges(paths, root = repoRoot) {
  const { at, buildId } = lastBuildAt(root);
  const edits = [];
  if (existsSync(paths.journal)) {
    for (const line of readFileSync(paths.journal, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      if (record.action !== 'edit' && record.action !== 'apply') continue;
      if (record.action === 'apply') continue;              // edit 与 apply 是同一次写入的两条流水，只算 edit
      edits.push({ at: Date.parse(record.at.replace(' ', 'T')) || 0, entries: record.entries ?? [], backup: record.backup ?? '' });
    }
  }
  const pending = edits.filter(entry => entry.at > at);
  // 流水是「每次写一条都记一行」，同一条改几遍就有几行；这里按 key 归并，
  // 报的是「还有几条词条没进产物」，不然同一条重复写四次会被数成四条。
  const byKey = new Map();
  for (const entry of pending) {
    for (const text of entry.entries) {
      const key = String(text).split('（')[0].trim();
      if (!key) continue;
      const seen = byKey.get(key);
      if (!seen || entry.at > seen.at) byKey.set(key, { key, at: entry.at, where: text, backup: entry.backup });
    }
  }
  const stale = existsSync(join(root, 'src/shared/text')) && at === 0;
  return {
    buildId,
    builtAt: at ? new Date(at).toLocaleString('zh-CN') : '（还没构建过）',
    pendingCount: byKey.size,
    writes: pending.length,
    pending: [...byKey.values()],
    noBuildYet: stale,
    hint: '手工改的字典不走流水，这里只数工具写过的改动；不确定就直接点「应用文本」跑一次构建。',
  };
}

/** 拼构建命令。Windows 上 npm 是 npm.cmd，必须走 shell 才找得到；--dry 只回命令不跑。 */
export function buildCommand(root = repoRoot) {
  return process.platform === 'win32'
    ? { file: 'npm.cmd', args: ['run', 'build'], cwd: root }
    : { file: 'npm', args: ['run', 'build'], cwd: root };
}

/**
 * 跑 `npm run build`（内含 tsc --noEmit、vite build、scripts/build-server.mjs）。
 * 失败**不回滚字典**：编译不过通常是别处的问题，文案改动本身没丢，回日志尾部让人自己判断。
 */
export function runBuild({ root = repoRoot, dry = false, timeoutMs = 10 * 60 * 1000 } = {}) {
  const command = buildCommand(root);
  if (dry) return { ok: true, dry: true, command: `${command.file} ${command.args.join(' ')}`, cwd: command.cwd };
  const started = Date.now();
  const before = lastBuildAt(root).buildId;
  // Windows 上 npm 是 .cmd，得走 shell；但 shell:true 时传参数数组会吃 Node 的 DEP0190 警告
  // （参数只做拼接不做转义），所以这里在 Windows 上拼成一条命令字符串、不带 args 过去。
  const run = process.platform === 'win32'
    ? spawnSync(`${command.file} ${command.args.join(' ')}`, { cwd: command.cwd, encoding: 'utf8', shell: true, timeout: timeoutMs })
    : spawnSync(command.file, command.args, { cwd: command.cwd, encoding: 'utf8', timeout: timeoutMs });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const after = lastBuildAt(root);
  const ok = run.status === 0;
  return {
    ok,
    dry: false,
    command: `${command.file} ${command.args.join(' ')}`,
    seconds,
    buildIdBefore: before,
    buildId: after.buildId,
    changed: Boolean(after.buildId) && after.buildId !== before,
    reason: ok ? '' : (run.error?.message ?? `构建退出码 ${run.status}`),
    logTail: output.slice(-12),
    // 生效边界写清楚，别让「构建成功」被理解成「哪儿都变了」
    notes: [
      '读 dist 的方式（启动游戏.cmd / npm start）：构建完刷新页面就能看到新文案。',
      '用 npm run dev：浏览器端本来就热更新，这一步只是把产物对齐到源码（打包前必跑）。',
      '服务端与引擎产的文案（对局日志、演出、选牌提示、校验错误）还要**重启本机游戏服务进程**才换——dev 里的 tsx 不会自动重启。',
      '已经写进 rooms.json 的旧句子不回溯（事件文本是成品句子），重开一局才用新文案。',
    ],
  };
}

/** 给界面/命令行用的一行摘要。 */
export function describePending(paths, root = repoRoot) {
  const state = pendingChanges(paths, root);
  if (!state.pendingCount) return `产物是最新的（build ${state.buildId || '未知'}，构建于 ${state.builtAt}）`;
  const keys = state.pending.map(entry => entry.where).slice(0, 6);
  return `有 ${state.pendingCount} 条词条还没进产物${state.writes > state.pendingCount ? `（共 ${state.writes} 次写入）` : ''}（上次构建 ${state.buildId || '未知'} 于 ${state.builtAt}）：${keys.join('；')}${state.pendingCount > keys.length ? ' …' : ''}`;
}
