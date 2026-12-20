#!/usr/bin/env node
/**
 * 界面管理工具命令行：给 agent 读反馈、管实例（不需要开浏览器）。
 *
 * 用法：`node tools/ui/cli.mjs <命令> [参数]`，命令表见 `--help`。
 * 直接读写 `tools/ui/data/`（走与服务端同一套文件锁），服务在不在都能用。
 * 反馈编号是 `UI-xxx`（与主反馈表的 `FB-xxx` 分开维护）。
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  COLUMNS, OPEN_STATUSES, STATUSES, createFeedback, deleteFeedback, listFeedback, loadMapping,
  noteFeedback, patchFeedback, readInstanceMeta, repoRoot, summarizeFeedback, uiDataDir, uiPathsFor,
} from './lib.mjs';

const FIELD_OPTIONS = {
  '--kind': 'kind', '--status': 'status', '--severity': 'severity', '--title': 'title', '--area': 'area',
  '--source': 'source', '--reporter': 'reporter', '--env': 'env', '--detail': 'detail', '--repro': 'repro',
  '--dev-task': 'devTask', '--fix-ref': 'fixRef', '--verify': 'verify', '--date': 'reportedAt', '--confirmed-by': 'confirmedBy',
};
const RESERVED = new Set([...Object.keys(FIELD_OPTIONS), '--by', '--note', '--all', '--limit', '--grep', '--status', '--data', '--yes', '--help', '-h']);
const SEVERITY_WEIGHT = new Map([['阻断', 0], ['严重', 1], ['一般', 2], ['轻微', 3], ['', 4]]);

const HELP = `界面管理工具 命令行（FB-146）

  list      列出反馈（默认只看未处理完的）   --all --status/--kind/--area/--severity 过滤 --grep 关键词
  show      看一条的完整字段与处理记录        cli.mjs show UI-001
  add       新建一条                           cli.mjs add --title "…" --detail "…" [--kind 其他]
  update    改字段（可带 --note）              cli.mjs update UI-001 --status 处理中 --by agent
  confirm   确认（→ 已确认）                    cli.mjs confirm UI-001 --by agent --note "…"
  resolve   修完待复验（→ 待验证）             cli.mjs resolve UI-001 --fix-ref <构建号> --verify "…"
  close     验收通过（→ 已完成）               cli.mjs close UI-001 --verify "…"
  note      只追加处理记录                     cli.mjs note UI-001 "说明" --by agent
  delete    删除（需 --yes）                   cli.mjs delete UI-001 --yes
  stats     按状态与类别汇总                   cli.mjs stats
  mapping   看已学映射（text → key）           cli.mjs mapping
  instance  实例状态 / 停掉 / 清空数据         cli.mjs instance status|stop|reset

公共参数：--by 名字（默认 dev）、--note 说明、--data 目录（覆盖 FORGE_UI_DATA）。状态取值：${STATUSES.join(' / ')}。`;

function parseArgv(argv) {
  const args = { _: [], flags: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) { args._.push(token); continue; }
    const eq = token.indexOf('=');
    const name = eq > 0 ? token.slice(0, eq) : token;
    if (!RESERVED.has(name)) { console.error(`未知参数：${name}`); process.exit(2); }
    if (eq > 0) { args.flags[name] = token.slice(eq + 1); continue; }
    if (['--all', '--yes', '--help', '-h'].includes(name)) { args.flags[name] = true; continue; }
    const value = argv[index + 1] ?? '';
    if (value.startsWith('--') && RESERVED.has(value)) { console.error(`参数 ${name} 缺少取值`); process.exit(2); }
    args.flags[name] = value;
    index += 1;
  }
  return args;
}
const unescapeText = value => String(value ?? '').replace(/\\r\\n|\\n/g, '\n');
function fieldsFrom(flags) {
  const fields = {};
  for (const [option, key] of Object.entries(FIELD_OPTIONS)) if (flags[option] !== undefined) fields[key] = unescapeText(flags[option]);
  return fields;
}
const context = flags => ({ by: flags['--by'] || 'dev', note: flags['--note'] ? unescapeText(flags['--note']) : undefined });
const storeDir = flags => flags['--data'] || uiDataDir();

function padCell(text, width) {
  const value = String(text ?? '');
  let w = 0; for (const ch of value) w += /[\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60]/.test(ch) ? 2 : 1;
  const clipped = w > width ? `${value.slice(0, Math.max(1, width - 3))}…` : value;
  return clipped + ' '.repeat(Math.max(1, width - w));
}
function printTable(items) {
  if (!items.length) { console.log('（没有匹配的记录）'); return; }
  const widths = [8, 8, 6, 6, 12, 40, 20];
  console.log(['编号', '状态', '类别', '严重', '模块', '标题', '最近更新'].map((c, i) => padCell(c, widths[i])).join('').trimEnd());
  for (const item of items) console.log([padCell(item.id, widths[0]), padCell(item.status, widths[1]), padCell(item.kind, widths[2]), padCell(item.severity, widths[3]), padCell(item.area, widths[4]), padCell(item.title, widths[5]), item.updatedAt].join(' '));
  console.log(`\n共 ${items.length} 条。`);
}
function printItem(item) {
  for (const column of COLUMNS) {
    if (column.type === 'log') continue;
    const value = item[column.key];
    if (column.type === 'multiline') { console.log(`${column.label}：`); for (const line of String(value || '（空）').split('\n')) console.log(`  ${line}`); }
    else console.log(`${column.label}：${value || '（空）'}`);
  }
  console.log('处理记录：');
  if (!item.log.length) console.log('  （空）');
  for (const entry of item.log) console.log(`  ${entry.at}  ${entry.by}  [${entry.action}]  ${entry.text}`);
}
const requireItem = result => { if (result.missing) { console.error(`找不到编号 ${result.missing}`); process.exit(2); } return result.item; };

function instanceStatus() {
  const meta = readInstanceMeta(join(repoRoot, '.cache', 'ui-instance.json'));
  if (!meta) { console.log('实例：没有记录（还没起过，或换了数据目录）。'); return; }
  console.log(`实例：pid ${meta.pid} · http://127.0.0.1:${meta.localPort}/ · 房间端口 ${meta.roomPort}`);
  console.log(`数据：${meta.dataDir} · 客户端：${meta.clientDir} · build ${meta.buildId}`);
  console.log(`起于：${new Date(meta.startedAt).toLocaleString('zh-CN')}`);
  try { process.kill(meta.pid, 0); console.log('进程：还在。'); } catch { console.log('进程：已经不在了（重启工具或 instance/restart）。'); }
}

function main() {
  const args = parseArgv(process.argv.slice(2));
  const command = args._[0] ?? (args.flags['--help'] || args.flags['-h'] ? 'help' : 'list');
  const flags = args.flags;
  const dir = storeDir(flags);
  const paths = uiPathsFor(dir);

  if (command === 'help' || flags['--help'] || flags['-h']) { console.log(HELP); return; }

  if (command === 'list') {
    const store = listFeedback(dir);
    let items = [...store.items];
    if (!flags['--all']) items = items.filter(item => OPEN_STATUSES.includes(item.status));
    for (const [option, key] of [['--status', 'status'], ['--kind', 'kind'], ['--area', 'area'], ['--severity', 'severity']]) {
      if (flags[option]) items = items.filter(item => String(item[key]).toLowerCase() === String(flags[option]).toLowerCase());
    }
    if (flags['--grep']) {
      const needle = String(flags['--grep']).toLowerCase();
      items = items.filter(item => [item.id, item.title, item.detail, item.verify, item.area, item.devTask, ...(item.log ?? []).map(e => `${e.by} ${e.text}`)].join('\n').toLowerCase().includes(needle));
    }
    items.sort((a, b) => (SEVERITY_WEIGHT.get(a.severity) ?? 9) - (SEVERITY_WEIGHT.get(b.severity) ?? 9) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const limit = Number(flags['--limit'] || 0); if (limit > 0) items = items.slice(0, limit);
    printTable(items);
    if (!flags['--all']) console.log('（已隐藏已完成的记录，看全部加 --all）');
    return;
  }
  if (command === 'show') {
    const store = listFeedback(dir);
    const item = store.items.find(other => other.id === String(args._[1] ?? '').toUpperCase());
    if (!item) { console.error(`找不到编号 ${args._[1] ?? ''}`); process.exit(2); }
    printItem(item);
    return;
  }
  if (command === 'add') {
    const fields = fieldsFrom(flags);
    if (!fields.title) { console.error('add 需要 --title "…"'); process.exit(2); }
    const meta = context(flags);
    const { item } = createFeedback(fields, meta, dir);
    console.log(`已记录 ${item.id}　${item.status}｜${item.kind}｜${item.severity}｜${item.title}`);
    console.log(`数据：${paths.json}`);
    return;
  }
  if (command === 'update') {
    const ids = args._.slice(1); if (!ids.length) { console.error('update 需要编号'); process.exit(2); }
    const fields = fieldsFrom(flags); const meta = context(flags);
    if (!Object.keys(fields).length && !meta.note) { console.error('没有要改的字段'); process.exit(2); }
    for (const id of ids) { const item = requireItem(patchFeedback(id, fields, meta, dir)); console.log(`${item.id} 已更新　${item.status}｜${item.title}　(${item.updatedAt})`); }
    return;
  }
  if (['confirm', 'resolve', 'close'].includes(command)) {
    const ids = args._.slice(1); if (!ids.length) { console.error(`缺少编号，例如：cli.mjs ${command} UI-001`); process.exit(2); }
    const status = command === 'confirm' ? '已确认' : command === 'resolve' ? '待验证' : '已完成';
    const extra = fieldsFrom(flags); const meta = context(flags);
    if (!meta.note && extra.fixRef) meta.note = `修复标识 ${extra.fixRef}`;
    for (const id of ids) { const item = requireItem(patchFeedback(id, { status, ...extra }, meta, dir)); console.log(`${item.id} 状态 → ${item.status}（${item.title}）${meta.note ? `　说明：${meta.note}` : ''}`); }
    return;
  }
  if (command === 'note') {
    const id = args._[1]; const text = args._[2] ?? flags['--note'];
    if (!id || !text) { console.error('用法：cli.mjs note UI-001 "说明" --by agent'); process.exit(2); }
    const item = requireItem(noteFeedback(id, unescapeText(text), context(flags), dir));
    console.log(`已为 ${item.id} 追加处理记录（${item.updatedAt}）`);
    return;
  }
  if (command === 'delete') {
    const id = args._[1];
    if (!id) { console.error('用法：cli.mjs delete UI-001 --yes'); process.exit(2); }
    if (!flags['--yes']) { console.error('删除会同时去掉处理记录，确认请加 --yes'); process.exit(2); }
    const result = deleteFeedback(id, context(flags), dir);
    if (result.missing) { console.error(`找不到编号 ${id}`); process.exit(2); }
    console.log(`已删除 ${result.removed.id}｜${result.removed.title}`);
    return;
  }
  if (command === 'stats') {
    const store = listFeedback(dir);
    const summary = summarizeFeedback(store);
    console.log(`数据：${paths.json}${existsSync(paths.json) ? '' : '（还没有记录）'}`);
    console.log(`共 ${summary.total} 条，未处理完 ${summary.open} 条`);
    console.log('状态：' + Object.entries(summary.status).filter(([, c]) => c).map(([n, c]) => `${n} ${c}`).join('、'));
    console.log('类别：' + Object.entries(summary.kind).filter(([, c]) => c).map(([n, c]) => `${n} ${c}`).join('、'));
    return;
  }
  if (command === 'mapping') {
    const mapping = loadMapping(paths);
    const keys = Object.keys(mapping);
    if (!keys.length) { console.log('（还没有已学映射）'); return; }
    for (const key of keys) console.log(`${mapping[key]}　←　${key}`);
    console.log(`\n共 ${keys.length} 条。数据：${paths.mapping}`);
    return;
  }
  if (command === 'instance') {
    const sub = args._[1] ?? 'status';
    if (sub === 'status') return instanceStatus();
    if (sub === 'stop') {
      const meta = readInstanceMeta(join(repoRoot, '.cache', 'ui-instance.json'));
      if (!meta?.pid) { console.log('实例：没有记录。'); return; }
      try { process.kill(meta.pid); console.log(`已停掉实例 pid ${meta.pid}。`); } catch { console.log(`进程 ${meta.pid} 已经不在了。`); }
      return;
    }
    if (sub === 'reset') {
      rmSync(join(repoRoot, '.cache', 'ui-data'), { recursive: true, force: true });
      console.log('已清空 .cache/ui-data（下次起实例回到 samplePack 播种）。');
      return;
    }
    console.error(`未知子命令：${sub}（status|stop|reset）`); process.exit(2);
    return;
  }
  console.error(`未知命令：${command}`); console.log(HELP); process.exit(2);
}

main();
