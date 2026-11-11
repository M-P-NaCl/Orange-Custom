#!/usr/bin/env node
/**
 * 文本词条管理工具的命令行：`node tools/texts/cli.mjs <命令> …`
 *
 * 与网页表格（`node tools/texts/serve.mjs`）读同一份现扫结果与同一份本机批注，谁后写谁生效。
 * 表里的「当前中文」与「引用位置」都是每次从源码现读的，源码改了重跑就能看到新增 key。
 *
 * 命令：
 *   list [选项]            列词条（默认只列有标记的）
 *   search <文字>          按中文或 key 搜
 *   show <key>             一条词条的原文、所在行、引用位置、调用点参数、备注
 *   stats                  按域 / 按分组汇总 + 标记计数
 *   check                  只报问题（重复 key、缺 key、占位符不符、值可疑、死 key）
 *   export [--json|--csv 路径]  导出一份清单（默认写 data/texts.csv）
 *   import <路径> [--replace]   按 key 合并导入备注（JSON 数组或 CSV 文本）
 *   note <key> <文字> [--by 名字]   给一条词条写备注
 *   ignore <key> <标记…>   某条标记是故意的，标成忽略（如内置作品的示例文案）
 *   unignore <key>         取消忽略
 *   refresh                只跑一遍扫描，打印条数（配合 CI 冒烟用）
 * 通用选项：--data <目录>（默认 tools/texts/data）、--root <仓库根>、--all（list 连没标记的一起列）
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  COLUMNS, EXPORT_COLUMNS, GROUPS, dataDir, dropNote, exportJson, importRows, noteEntry,
  pathsFor, repoRoot, tableFor,
} from './lib.mjs';

const argv = process.argv.slice(2);
const command = argv[0] ?? 'help';
function flagValue(name) {
  const index = argv.indexOf(name);
  if (index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--')) return argv[index + 1];
  const inline = argv.find(entry => entry.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : undefined;
}
const has = name => argv.includes(name);
// 仓库根从脚本位置往上两级算，不用 process.cwd()：双击 `打开文本表.cmd` 会先 cd 进 tools/texts，
// 那种时候按 cwd 找 src/shared/text 会扫出 0 条词条（serve.mjs 同一个坑，一起改了）。
const root = flagValue('--root') || repoRoot;
const paths = pathsFor(flagValue('--data') || dataDir(root));

const table = tableFor(root, paths);
const rows = table.rows;

const need = (name, value) => {
  if (!value) { console.error(`命令 ${command} 缺少 ${name}`); process.exit(2); }
  return value;
};
const positionals = argv.slice(1).filter(entry => !entry.startsWith('--') && !isValueOf(entry));
function isValueOf(entry) {
  // 去掉「选项的值」：前一个 token 以 -- 开头且带值
  const index = argv.indexOf(entry);
  return index > 0 && argv[index - 1].startsWith('--') && !argv[index - 1].includes('=') && argv[index - 1] !== '--all';
}

const line = row => `${row.key.padEnd(34)} [${row.group}] ${row.value.replace(/\s+/g, ' ').slice(0, 72)}${row.flags ? `  ← ${row.flags}` : ''}`;

function filterRows() {
  const domain = flagValue('--domain');
  const group = flagValue('--group');
  const search = flagValue('--search') ?? (command === 'search' ? positionals[0] : '');
  const onlyFlagged = !has('--all') && command === 'list';
  return rows.filter(row => {
    if (onlyFlagged && !row.flags) return false;
    if (domain && !row.domain.startsWith(domain)) return false;
    if (group && row.group !== group) return false;
    if (search) {
      const needle = String(search).toLowerCase();
      if (!row.key.toLowerCase().includes(needle) && !row.value.toLowerCase().includes(needle)) return false;
    }
    return true;
  });
}

switch (command) {
  case 'list': {
    const limit = Number(flagValue('--limit') ?? (has('--all') ? 40 : 60));
    const picked = filterRows();
    console.log(`词条共 ${rows.length} 条；本次筛出 ${picked.length} 条${has('--all') ? '' : '（只列有标记的，--all 列全部）'}`);
    for (const row of picked.slice(0, Number.isFinite(limit) ? limit : picked.length)) console.log(line(row));
    if (picked.length > limit) console.log(`…另有 ${picked.length - limit} 条，加大 --limit 或加 --json 自己筛`);
    break;
  }
  case 'search': {
    const picked = filterRows();
    console.log(`搜到 ${picked.length} 条`);
    for (const row of picked.slice(0, Number(flagValue('--limit') ?? 80))) console.log(line(row));
    break;
  }
  case 'show': {
    const key = need('key', positionals[0]);
    const row = rows.find(item => item.key === key);
    if (!row) { console.error(`字典里没有 ${key}`); process.exit(1); }
    console.log(`key        ${row.key}`);
    console.log(`分组       ${row.group}`);
    console.log(`字典文件   ${row.file}（key 前缀 ${row.prefix}）`);
    console.log(`所在       ${row.source}`);
    console.log(`中文       ${row.value}`);
    console.log(`占位符     ${row.placeholders || '（无）'}`);
    console.log(`引用       ${row.refs} 处（其中界面/服务端 ${row.outsideRefs} 处）；调用点传的参数：${row.called || '（无）'}`);
    for (const where of String(row.locations).split('\n').filter(Boolean)) console.log(`           ${where}`);
    console.log(`硬伤       ${row.allHard || '（无）'}`);
    console.log(`提醒       ${row.allSoft || '（无）'}`);
    if (row.ignored.length) console.log(`已忽略     ${row.ignored.join('、')}`);
    console.log(`备注       ${row.note || '（无）'}${row.updatedAt ? `  （${row.editor} · ${row.updatedAt}）` : ''}`);
    break;
  }
  case 'stats': {
    const byFile = new Map();
    const byGroup = new Map();
    const flagCount = new Map();
    for (const row of rows) {
      byFile.set(row.file, (byFile.get(row.file) ?? 0) + 1);
      byGroup.set(row.group, (byGroup.get(row.group) ?? 0) + 1);
      for (const flag of `${row.hard}；${row.soft}`.split('；').filter(Boolean)) {
        const label = flag.replace(/：.*$/, '').replace(/（.*$/, '').replace(/\s*\{.*$/, '');
        flagCount.set(label, (flagCount.get(label) ?? 0) + 1);
      }
    }
    console.log(`共 ${rows.length} 条词条，${byFile.size} 个字典文件（与核对闸门报的域文件数应一致）`);
    console.log('\n按分组：');
    for (const [label, count] of [...byGroup].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(5)}  ${label}`);
    console.log('\n按字典文件：');
    for (const [label, count] of [...byFile].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(5)}  ${label}`);
    console.log('\n标记（未忽略的）：');
    if (!flagCount.size) console.log('  （没有）');
    for (const [label, count] of [...flagCount].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(5)}  ${label}`);
    if (table.problems.length) {
      console.log('\n结构性问题（key 本身对不上）：');
      for (const problem of table.problems.slice(0, 20)) console.log(`  ${problem}`);
    }
    console.log(`\n需要处理的标记 ${table.hardCount} 条；只算提醒的 ${table.softCount} 条；另有 ${rows.filter(row => row.ignored.length).length} 条把标记标成了「故意如此」（备注里写了理由）`);
    break;
  }
  case 'check': {
    for (const problem of table.problems) console.log(`问题  ${problem}`);
    for (const row of rows.filter(item => item.hard)) console.log(`硬伤  ${row.key}  ${row.hard}`);
    const soft = rows.filter(item => item.soft);
    if (has('--soft')) for (const row of soft) console.log(`提醒  ${row.key}  ${row.soft}`);
    const failed = table.problems.length || table.hardCount;
    console.log(failed
      ? `\n未通过：${table.problems.length} 条结构问题、${table.hardCount} 条硬伤标记${has('--soft') ? '' : `（另有 ${soft.length} 条只是提醒，加 --soft 展开）`}`
      : `\n通过：${rows.length} 条词条里没有重复 key、缺 key、死 key、占位符不符或可疑文案${soft.length ? `；${soft.length} 条提醒（加 --soft 看）` : ''}。`);
    process.exit(failed ? 1 : 0);
  }
  case 'export': {
    const asJson = has('--json');
    const target = flagValue('--json') || flagValue('--csv') || (asJson ? join(paths.dir, 'texts.json') : paths.csv);
    mkdirSync(dirname(target), { recursive: true });
    const text = asJson ? exportJson(table) : rowsToCsvLocal(rows);
    writeFileSync(target, text, 'utf8');
    console.log(`已导出 ${rows.length} 条 → ${target}`);
    break;
  }
  case 'import': {
    const file = need('路径', positionals[0]);
    const payload = readFileSync(file, 'utf8');
    const result = importRows(paths, payload, { mode: has('--replace') ? 'replace' : 'merge' });
    console.log(`按 key 合并了 ${result.changed} 条批注（来自 ${file}）`);
    if (!result.changed) console.log('一条都没落：文件里要含 key 列（表头写 key，或导出的 JSON 数组）');
    break;
  }
  case 'note': {
    const key = need('key', positionals[0]);
    const text = need('备注文字', positionals.slice(1).join(' '));
    noteEntry(paths, key, { note: text, editor: flagValue('--by') || 'agent' });
    console.log(`已给 ${key} 记下备注`);
    break;
  }
  case 'ignore': {
    const key = need('key', positionals[0]);
    const labels = positionals.slice(1);
    if (!labels.length) { console.error('要写忽略哪些标记，例如：ignore engine.log.demo 死 key'); process.exit(2); }
    const row = rows.find(item => item.key === key);
    if (!row) { console.error(`字典里没有 ${key}`); process.exit(1); }
    const merged = [...new Set([...row.ignored, ...labels])];
    noteEntry(paths, key, { ignored: merged, editor: flagValue('--by') || 'agent' });
    console.log(`${key}：已忽略标记 ${merged.join('、')}（写进 data/notes.json，只在这台机器上生效）`);
    break;
  }
  case 'unignore': {
    const key = need('key', positionals[0]);
    noteEntry(paths, key, { ignored: [] });
    console.log(`${key}：已取消忽略标记`);
    break;
  }
  case 'forget': {
    const key = need('key', positionals[0]);
    dropNote(paths, key);
    console.log(`${key}：已删掉本机批注`);
    break;
  }
  case 'refresh': {
    console.log(`现扫 ${rows.length} 条词条、${COLUMNS.length} 列、${GROUPS.length} 个分组`);
    break;
  }
  default: {
    console.log(`文本词条管理工具（FB-046 第 4 波）\n\n${Object.entries({}).length ? '' : ''}命令：`);
    for (const usage of [
      'list [--all] [--domain 名] [--group 名] [--search 文字] [--limit N]',
      'search <文字>', 'show <key>', 'stats', 'check [--dead]',
      'export [--json|--csv 路径]', 'import <路径> [--replace]',
      'note <key> <文字> [--by 名字]', 'ignore <key> <标记…>', 'unignore <key>', 'forget <key>', 'refresh',
    ]) console.log(`  ${usage}`);
    console.log('\n网页表格：node tools/texts/serve.mjs --open');
    break;
  }
}

/** 本地包一层，避免在文件顶部为了一个函数再引一次 lib。 */
function rowsToCsvLocal(list) {
  const cell = value => {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = EXPORT_COLUMNS.map(name => COLUMNS.find(column => column.key === name)?.label ?? name);
  const lines = [header.map(cell).join(',')];
  for (const row of list) lines.push(EXPORT_COLUMNS.map(name => cell(row[name])).join(','));
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
