#!/usr/bin/env node
/**
 * 反馈表命令行：给开发者快速记录，也给 agent 做确认与状态更新（不需要开浏览器）。
 *
 * 用法：`node tools/feedback/cli.mjs <命令> [参数]`，命令表见 `--help`。
 * 直接读写 `data/feedback.json`（走与服务端同一套文件锁），服务在不在都能用。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { COLUMNS, createItem, dataDir, deleteItem, importItems, inspect, itemsToCsv, noteItem, OPEN_STATUSES, parseCsv, patchItem, pathsFor, readStore, STATUSES, summarize } from './lib.mjs';

// 命令行选项 → 记录字段
const FIELD_OPTIONS = {
  '--kind': 'kind', '--status': 'status', '--severity': 'severity', '--title': 'title', '--area': 'area',
  '--source': 'source', '--reporter': 'reporter', '--env': 'env', '--detail': 'detail', '--repro': 'repro',
  '--dev-task': 'devTask', '--fix-ref': 'fixRef', '--verify': 'verify', '--date': 'reportedAt', '--confirmed-by': 'confirmedBy',
};
const RESERVED = new Set([...Object.keys(FIELD_OPTIONS), '--by', '--note', '--all', '--limit', '--sort', '--grep', '--out', '--replace', '--yes', '--data', '--help', '-h']);
const SEVERITY_WEIGHT = new Map([['阻断', 0], ['严重', 1], ['一般', 2], ['轻微', 3], ['', 4]]);

const HELP = `优化项与 Bug 反馈表 命令行

  list      列出记录（默认只看未处理完的）
              --all 含已关闭 --status/--kind/--area/--severity 过滤 --grep 关键词
              --sort updated|severity|id（默认 severity 后 updated） --limit N
  show      看一条记录的完整字段与处理记录          cli.mjs show FB-001
  add       新建一条                                cli.mjs add --kind Bug --title "掉线后无法重连" --detail "…" --reporter 小明
  update    改字段（可带 --note 追加处理记录）      cli.mjs update FB-001 --severity 严重 --area 联机与续局 --by agent
  confirm   确认记录（状态 → 已确认）               cli.mjs confirm FB-001 --by agent --note "本地复现成功"
  resolve   修完待人工复验（状态 → 待验证）         cli.mjs resolve FB-001 --fix-ref 1592234 --verify "npm test 通过" --by agent
  close     人工验收通过（状态 → 已完成）           cli.mjs close FB-001 --fix-ref 1592234 --verify "真人联机复验通过"
  publish   已随发布包出去（状态 → 已发布）         cli.mjs publish FB-001 --fix-ref 0.1.1-preview.1
  note      只追加一条处理记录                      cli.mjs note FB-001 "等待真人试玩" --by agent
  delete    删除一条（需 --yes）                    cli.mjs delete FB-001 --yes --by agent
  stats     按状态与类别汇总                        cli.mjs stats
  check     字段完整性提醒                          cli.mjs check
  export    另存一份 CSV                            cli.mjs export --out 反馈.csv
  import    导入 CSV（默认按编号合并）              cli.mjs import 反馈.csv [--replace]

公共参数：--by 名字（写入处理记录的署名，默认 dev）、--note 说明、--data 目录（覆盖 FORGE_FEEDBACK_DATA）。
多行内容里写 \\n 会换行。状态取值：${STATUSES.join(' / ')}。`;

function parseArgv(argv) {
  const args = { _: [], flags: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) { args._.push(token); continue; }
    const eq = token.indexOf('=');
    const name = eq > 0 ? token.slice(0, eq) : token;
    if (!RESERVED.has(name)) { console.error(`未知参数：${name}`); process.exit(2); }
    if (eq > 0) { args.flags[name] = token.slice(eq + 1); continue; }
    if (name === '--all' || name === '--replace' || name === '--yes' || name === '--help' || name === '-h') { args.flags[name] = true; continue; }
    const value = argv[index + 1] ?? '';
    if (value.startsWith('--') && RESERVED.has(value)) { console.error(`参数 ${name} 缺少取值`); process.exit(2); }
    args.flags[name] = value;
    index += 1;
  }
  return args;
}

/** 换行转义：命令行里写 \n 即换行。 */
function unescapeText(value) {
  return String(value ?? '').replace(/\\r\\n|\\n/g, '\n');
}

function fieldsFrom(flags) {
  const fields = {};
  for (const [option, key] of Object.entries(FIELD_OPTIONS)) {
    if (flags[option] !== undefined) fields[key] = unescapeText(flags[option]);
  }
  return fields;
}

function context(flags) {
  return { by: flags['--by'] || 'dev', note: flags['--note'] ? unescapeText(flags['--note']) : undefined };
}

function storeDir(flags) {
  return flags['--data'] || process.env.FORGE_FEEDBACK_DATA || dataDir();
}

/** 东亚宽字符按两列计，命令行表格才对得齐。 */
function displayWidth(text) {
  let width = 0;
  for (const char of String(text)) width += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(char) ? 2 : 1;
  return width;
}

function padCell(text, width) {
  const value = String(text ?? '');
  const clipped = displayWidth(value) > width ? `${value.slice(0, Math.max(1, width - 3))}…` : value;
  return clipped + ' '.repeat(Math.max(1, width - displayWidth(clipped)));
}

function printTable(items) {
  if (!items.length) { console.log('（没有匹配的记录）'); return; }
  const widths = [7, 8, 6, 8, 12, 40, 20];
  const header = ['编号', '状态', '类别', '严重', '模块', '标题', '最近更新'];
  console.log(header.map((cell, index) => padCell(cell, widths[index])).join('').trimEnd());
  console.log('-'.repeat(Math.min(110, widths.reduce((sum, width) => sum + width + 1, 0))));
  for (const item of items) {
    console.log([padCell(item.id, widths[0]), padCell(item.status, widths[1]), padCell(item.kind, widths[2]), padCell(item.severity, widths[3]), padCell(item.area, widths[4]), padCell(item.title, widths[5]), String(item.updatedAt)].join(' '));
  }
  console.log(`\n共 ${items.length} 条。`);
}

function printItem(item) {
  for (const column of COLUMNS) {
    if (column.type === 'log') continue;
    const value = item[column.key];
    if (column.type === 'multiline') {
      console.log(`${column.label}：`);
      for (const line of String(value || '（空）').split('\n')) console.log(`  ${line}`);
    } else console.log(`${column.label}：${value || '（空）'}`);
  }
  console.log('处理记录：');
  if (!item.log.length) console.log('  （空）');
  for (const entry of item.log) console.log(`  ${entry.at}  ${entry.by}  [${entry.action}]  ${entry.text}`);
}

function requireItem(result) {
  if (result.missing) { console.error(`找不到编号 ${result.missing}`); process.exit(2); }
  return result.item;
}

function applySetStatus(dir, ids, status, meta, extraFields = {}) {
  if (!ids.length) { console.error('缺少编号，例如：cli.mjs confirm FB-001'); process.exit(2); }
  for (const id of ids) {
    const result = patchItem(dir, id, { status, ...extraFields }, meta);
    const item = requireItem(result);
    console.log(`${item.id} 状态 → ${item.status}（${item.kind}｜${item.title}）${meta.note ? `　说明：${meta.note}` : ''}`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const args = parseArgv(argv);
  const command = args._[0] ?? (args.flags['--help'] || args.flags['-h'] ? 'help' : 'list');
  const flags = args.flags;
  const dir = storeDir(flags);
  const paths = pathsFor(dir);

  if (command === 'help' || flags['--help'] || flags['-h']) { console.log(HELP); return; }

  if (command === 'list') {
    const store = readStore(dir);
    let items = [...store.items];
    if (!flags['--all']) items = items.filter((item) => OPEN_STATUSES.includes(item.status));
    for (const [option, key] of [['--status', 'status'], ['--kind', 'kind'], ['--area', 'area'], ['--severity', 'severity']]) {
      const value = flags[option];
      if (value) items = items.filter((item) => String(item[key]).toLowerCase() === String(value).toLowerCase());
    }
    const grep = flags['--grep'];
    if (grep) {
      const needle = String(grep).toLowerCase();
      items = items.filter((item) => [item.id, item.title, item.detail, item.repro, item.verify, item.reporter, item.area, item.devTask, item.fixRef, ...(item.log ?? []).map((entry) => `${entry.by} ${entry.text}`)].join('\n').toLowerCase().includes(needle));
    }
    const sort = flags['--sort'] || 'severity';
    const bySeverity = (a, b) => (SEVERITY_WEIGHT.get(a.severity) ?? 9) - (SEVERITY_WEIGHT.get(b.severity) ?? 9);
    const byUpdated = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
    items.sort(sort === 'id' ? (a, b) => a.id.localeCompare(b.id, 'en') : sort === 'updated' ? byUpdated : (a, b) => bySeverity(a, b) || byUpdated(a, b));
    const limit = Number(flags['--limit'] || 0);
    if (limit > 0) items = items.slice(0, limit);
    printTable(items);
    if (!flags['--all']) console.log('（已隐藏已完成的记录，看全部加 --all）');
    return;
  }

  if (command === 'show') {
    const store = readStore(dir);
    const wanted = String(args._[1] ?? '').toUpperCase();
    const item = store.items.find((other) => other.id === wanted);
    if (!item) { console.error(`找不到编号 ${wanted}`); process.exit(2); }
    printItem(item);
    return;
  }

  if (command === 'add') {
    const fields = fieldsFrom(flags);
    if (!fields.title) { console.error('add 需要 --title "…\"'); process.exit(2); }
    const meta = context(flags);
    const { item } = createItem(dir, fields, { ...meta, by: meta.by === 'dev' ? fields.reporter || 'dev' : meta.by });
    console.log(`已记录 ${item.id}　${item.status}｜${item.kind}｜${item.severity}｜${item.title}`);
    console.log(`数据：${paths.json}`);
    return;
  }

  if (command === 'update') {
    const ids = args._.slice(1);
    if (!ids.length) { console.error('update 需要编号，例如：cli.mjs update FB-001 --status 处理中'); process.exit(2); }
    const fields = fieldsFrom(flags);
    const meta = context(flags);
    if (!Object.keys(fields).length && !meta.note) { console.error('没有要改的字段（用 --status/--severity/--detail/--note 等）'); process.exit(2); }
    for (const id of ids) {
      const item = requireItem(patchItem(dir, id, fields, meta));
      console.log(`${item.id} 已更新　${item.status}｜${item.kind}｜${item.severity}｜${item.title}　(${item.updatedAt})`);
    }
    return;
  }

  if (command === 'confirm' || command === 'progress') {
    applySetStatus(dir, args._.slice(1), command === 'confirm' ? '已确认' : '处理中', context(flags));
    return;
  }
  if (command === 'resolve' || command === 'close' || command === 'publish') {
    const extra = fieldsFrom(flags);
    const meta = context(flags);
    // 修完的东西要能追到提交号 / 构建标识：没写 --note 时把修复标识带进处理记录。
    if (!meta.note && extra.fixRef) meta.note = `修复标识 ${extra.fixRef}`;
    const status = command === 'resolve' ? '待验证' : command === 'close' ? '已完成' : '已发布';
    applySetStatus(dir, args._.slice(1), status, meta, extra);
    return;
  }
  if (command === 'wontfix' || command === 'duplicate') {
    applySetStatus(dir, args._.slice(1), command === 'wontfix' ? '暂不处理' : '重复', context(flags));
    return;
  }

  if (command === 'note') {
    const id = args._[1];
    const text = args._[2] ?? flags['--note'];
    if (!id || !text) { console.error('用法：cli.mjs note FB-001 "说明文本" --by agent'); process.exit(2); }
    const item = requireItem(noteItem(dir, id, unescapeText(text), context(flags)));
    console.log(`已为 ${item.id} 追加处理记录（${item.updatedAt}）`);
    return;
  }

  if (command === 'delete') {
    const id = args._[1];
    if (!id) { console.error('用法：cli.mjs delete FB-001 --yes'); process.exit(2); }
    if (!flags['--yes']) { console.error('删除会同时去掉它的处理记录，确认请加 --yes'); process.exit(2); }
    const result = deleteItem(dir, id, context(flags));
    if (result.missing) { console.error(`找不到编号 ${result.missing}`); process.exit(2); }
    console.log(`已删除 ${result.removed.id}｜${result.removed.title}`);
    return;
  }

  if (command === 'stats') {
    const store = readStore(dir);
    const summary = summarize(store.items);
    console.log(`数据：${paths.json}${existsSync(paths.json) ? '' : '（还没有记录）'}`);
    console.log(`共 ${summary.total} 条，未处理完 ${summary.open} 条`);
    console.log('状态：' + Object.entries(summary.status).filter(([, count]) => count).map(([name, count]) => `${name} ${count}`).join('、'));
    console.log('类别：' + Object.entries(summary.kind).filter(([, count]) => count).map(([name, count]) => `${name} ${count}`).join('、'));
    return;
  }

  if (command === 'check') {
    const store = readStore(dir);
    const warnings = inspect(store.items);
    if (!warnings.length) { console.log('字段检查没有发现需要补的信息。'); return; }
    for (const warning of warnings) console.log(`${warning.id}：${warning.message}`);
    console.log(`\n共 ${warnings.length} 条提醒。`);
    return;
  }

  if (command === 'export') {
    const out = flags['--out'] || paths.csv;
    writeFileSync(out, itemsToCsv(readStore(dir).items));
    console.log(`已导出 CSV：${out}`);
    return;
  }

  if (command === 'import') {
    const file = args._[1];
    if (!file || !existsSync(file)) { console.error(`找不到 CSV 文件：${file ?? '（未给出）'}`); process.exit(2); }
    const rows = parseCsv(readFileSync(file, 'utf8'));
    if (!rows.length) { console.error('CSV 里没有可导入的数据行（表头需使用界面导出的列名）'); process.exit(2); }
    const result = importItems(dir, rows, { mode: flags['--replace'] ? 'replace' : 'merge', by: context(flags).by });
    console.log(`导入完成：新增 ${result.added} 条，更新 ${result.updated} 条　(${paths.json})`);
    return;
  }

  console.error(`未知命令：${command}`);
  console.log(HELP);
  process.exit(2);
}

main();
