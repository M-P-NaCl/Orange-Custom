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
 *   groups [--min N]       列相关分组（同句自动 + 手工），--min 只看至少几条的组
 *   links [key]            看手工组；给 key 就列它的相关词条
 *   link <k1> <k2> […]     手工把几条归为一组（值不同也算相关，存在本机 links.json）
 *   unlink <k1> <k2> […]   从手工组里摘出去
 *   edit <key> <新文案> [--sync k1 k2 | --all] [--allow-risk] [--yes]
 *                          改词条值：默认只打印预览（每条改前改后与所在行），
 *                          加 --yes 才真写进字典（写前逐行复核、备份、写完跑核对，不过就回滚）
 *   apply [--build] [--dry]  看有没有改动还没进产物；--build 才真跑 npm run build
 *   refresh                只跑一遍扫描，打印条数（配合 CI 冒烟用）
 * 通用选项：--data <目录>（默认 tools/texts/data）、--root <仓库根>、--all（list 连没标记的一起列）
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  COLUMNS, EXPORT_COLUMNS, GROUPS, appendJournal, dataDir, dropNote, exportJson, importRows, noteEntry,
  pathsFor, repoRoot, tableFor,
} from './lib.mjs';
import { applyEdits, planEdits } from './edit.mjs';
import { dropGroup, excludeAutoGroup, linkKeys, readLinks, unexcludeAutoGroup, unlinkKeys } from './links.mjs';
import { describePending, pendingChanges, runBuild } from './apply.mjs';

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
  case 'groups': {
    const min = Number(flagValue('--min') ?? 2);
    const limit = Number(flagValue('--limit') ?? 30);
    const same = table.groups.filter(group => group.source === '同句');
    const picked = table.groups.filter(group => group.keys.length >= min);
    console.log(`相关分组 ${table.groups.length} 组（同句 ${same.length}、手工 ${table.manualGroups.length}）；被标成「故意分开」的 ${table.excludedGroups.length} 组不再列进来`);
    console.log(`带相关词条的条目 ${table.relatedCount} 条；这里只列每组 ≥ ${min} 条的前 ${limit} 组`);
    for (const group of picked.slice(0, limit)) {
      console.log(`\n[${group.source}] ${group.keys.length} 条${group.value ? `  同一句：${group.value.replace(/\s+/g, ' ').slice(0, 60)}` : ''}${group.note ? `  备注：${group.note}` : ''}`);
      for (const member of group.keys) {
        const row = rows.find(item => item.key === member);
        console.log(`   ${member.padEnd(34)} ${row ? `${row.source}  ${row.value.replace(/\s+/g, ' ').slice(0, 44)}` : ''}`);
      }
    }
    if (picked.length > limit) console.log(`\n…另有 ${picked.length - limit} 组，加大 --limit 或按文件筛`);
    break;
  }
  case 'links': {
    const key = positionals[0];
    if (key) {
      const row = rows.find(item => item.key === key);
      if (!row) { console.error(`字典里没有 ${key}`); process.exit(1); }
      if (!row.related.length) { console.log(`${key} 目前没有相关词条；想关联就：link ${key} <别的 key>`); break; }
      console.log(`${key} 的相关词条 ${row.related.length} 条：`);
      for (const item of row.related) {
        const other = rows.find(entry => entry.key === item.key);
        console.log(`   [${item.source}] ${item.key.padEnd(34)} ${other ? other.value.replace(/\s+/g, ' ').slice(0, 52) : ''}`);
      }
      break;
    }
    console.log(`手工组 ${table.manualGroups.length} 个（在 data/links.json，只在本机）；「故意分开」的记录 ${table.excludedGroups.length} 条`);
    for (const group of table.manualGroups) console.log(`  ${group.id}  ${group.keys.join(' + ')}${group.note ? `  —— ${group.note}` : ''}`);
    for (const entry of table.excludedGroups) console.log(`  排除 ${entry.sig}  ${entry.keys.join(' + ')}${entry.note ? `  —— ${entry.note}` : ''}`);
    break;
  }
  case 'link': {
    if (positionals.length < 2) { console.error('用法：link <key1> <key2> […] [--note 理由]'); process.exit(2); }
    const unknown = positionals.filter(key => !rows.some(item => item.key === key));
    if (unknown.length) { console.error(`字典里没有这些 key：${unknown.join('、')}（关联只认表里真有的条目）`); process.exit(1); }
    const store = linkKeys(paths, positionals, { note: flagValue('--note') ?? '', editor: flagValue('--by') || 'dev' });
    console.log(`已归进手工组：${positionals.join(' + ')}`);
    console.log(`links.json 现有 ${store.groups.length} 个手工组（关系不会因为改了文案而散）`);
    break;
  }
  case 'unlink': {
    if (!positionals.length) { console.error('用法：unlink <key> […]'); process.exit(2); }
    const store = unlinkKeys(paths, positionals);
    console.log(`已从手工组摘掉：${positionals.join('、')}（剩 ${store.groups.length} 个组）`);
    break;
  }
  case 'drop-group': {
    const store = dropGroup(paths, need('组 id', positionals[0]));
    console.log(`已删掉那个手工组（剩 ${store.groups.length} 个）`);
    break;
  }
  case 'keep-apart': {
    // 「这一组同句本来就该各留一条」（引擎回退表与界面标签同词那种），挡掉自动组、别再提醒
    const key = need('key', positionals[0]);
    const row = rows.find(item => item.key === key);
    if (!row) { console.error(`字典里没有 ${key}`); process.exit(1); }
    const group = table.groups.find(item => item.source === '同句' && item.keys.includes(key));
    if (!group) {
      const already = readLinks(paths).excluded.find(entry => (entry.keys ?? []).includes(key));
      console.log(already
        ? `${key} 已经被标成「故意分开」了（${already.keys.join(' + ')}）；要恢复就跑 keep-together ${key}`
        : `${key} 没有同句自动组，不用挡`);
      break;
    }
    excludeAutoGroup(paths, group.keys, { note: flagValue('--note') ?? '', editor: flagValue('--by') || 'dev' });
    console.log(`已标成「故意分开」：${group.keys.join(' + ')}`);
    break;
  }
  case 'keep-together': {
    const key = need('key', positionals[0]);
    // 要按 links.json 现在的内容算，不能用开表时那份——中途 keep-apart 写过，旧数据会说谎
    const before = readLinks(paths).excluded.filter(entry => (entry.keys ?? []).includes(key));
    if (!before.length) { console.log(`${key} 本来就没有「故意分开」的记录`); break; }
    unexcludeAutoGroup(paths, [key]);
    console.log(`已取消 ${before.length} 条「故意分开」记录（${before.map(entry => entry.keys.join(' + ')).join('；')}），下一次扫描这组同句会重新出现`);
    break;
  }
  case 'edit': {
    const key = need('key', positionals[0]);
    const newValue = need('新文案', positionals.slice(1).join(' '));
    const syncIndex = argv.indexOf('--sync');
    const syncKeys = [];
    if (syncIndex >= 0) {
      for (let index = syncIndex + 1; index < argv.length; index += 1) {
        if (argv[index].startsWith('--')) break;
        syncKeys.push(argv[index]);
      }
    }
    const row = rows.find(item => item.key === key);
    if (!row) { console.error(`字典里没有 ${key}`); process.exit(1); }
    if (has('--all')) syncKeys.push(...row.related.map(item => item.key));
    // planEdits 要的是字典行（file + line + 现值），从 source 那串 file:line 拆出来即可
    const dictRows = rows.map(item => ({ key: item.key, file: item.source.split(':')[0], line: Number(item.source.split(':')[1]), value: item.value, source: item.source }));
    const edits = [{ key, value: newValue }, ...[...new Set(syncKeys)].filter(k => k !== key).map(k => ({ key: k, value: newValue }))];
    const plan = planEdits(root, dictRows, edits, { allowHard: has('--allow-risk') ? edits.map(item => item.key) : [] });
    console.log(`预览：要改 ${plan.items.length} 条（${key}${syncKeys.length ? ` + 同步 ${syncKeys.length} 条` : ''}）`);
    for (const item of plan.items) {
      console.log(`\n  ${item.key}  ${item.file}:${item.line}${item.changed ? '' : '  ← 值没变'}`);
      console.log(`    改前  ${item.oldValue.replace(/\n/g, '\\n')}`);
      console.log(`    改后  ${item.newValue.replace(/\n/g, '\\n')}`);
      console.log(`    源码  ${item.oldLine.trim()}`);
      console.log(`       →  ${item.newLine.trim()}`);
      for (const warn of item.warn) console.log(`    提醒  ${warn}`);
      for (const hard of item.hard) console.log(`    注意  ${hard}`);
    }
    for (const blocker of plan.blockers) console.log(`\n  拦下  ${blocker}（确认要改就加 --allow-risk）`);
    if (!plan.items.length) { console.log('\n一条都没得写，先按上面的原因改'); process.exit(1); }
    if (!has('--yes')) { console.log('\n（这一遍只预览，字典文件一个字没动）确认无误后加 --yes 再跑一次'); break; }
    const result = applyEdits(root, plan, { paths });
    if (!result.ok) { console.log(`\n没写入：${result.reason}`); for (const line of result.stale) console.log(`  ${line}`); process.exit(1); }
    console.log(`\n已写入：${result.written.join('；')}\n改前的整份文件备份在 ${result.backup}`);
    console.log('注意：写进字典 ≠ 界面已生效。界面上看到要跑 `cli.mjs apply --build` 重新构建（或 npm run dev 走源码）；');
    console.log('引擎与日志类文案还要重启本机游戏服务进程才换，旧房间里已经打出来的那句不会回溯。');
    break;
  }
  case 'apply': {
    const state = pendingChanges(paths, root);
    console.log(describePending(paths, root));
    if (has('--dry')) { const dry = runBuild({ root, dry: true }); console.log(`只打印命令：${dry.command}（在 ${dry.cwd}）`); break; }
    if (!has('--build')) {
      console.log(state.pendingCount ? '加 --build 才真的跑构建（npm run build，约 15 秒）。' : '没什么要应用的。要重跑也可以加 --build。');
      break;
    }
    console.log('跑构建中（tsc --noEmit + vite build + scripts/build-server.mjs）…');
    const result = runBuild({ root });
    appendJournal(paths, { action: 'build', ok: result.ok, buildId: result.buildId, seconds: result.seconds });
    console.log(result.ok
      ? `构建通过（${result.seconds} 秒）：build-id ${result.buildIdBefore} → ${result.buildId}${result.changed ? '' : '（产物标识没变，说明源码与上次构建一致）'}`
      : `构建没过：${result.reason}`);
    for (const line of result.logTail) console.log(`  ${line}`);
    for (const note of result.notes) console.log(`· ${note}`);
    if (!result.ok) console.log('字典没有回滚，改动还在源码里；构建失败一般是别处编译不过。');
    process.exit(result.ok ? 0 : 1);
  }
  default: {
    console.log('文本词条管理工具（FB-046 第 4 波 + FB-048 分组与同步改）\n\n命令：');
    for (const usage of [
      'list [--all] [--domain 名] [--group 名] [--search 文字] [--limit N]',
      'search <文字>', 'show <key>', 'stats', 'check [--soft]',
      'export [--json|--csv 路径]', 'import <路径> [--replace]',
      'note <key> <文字> [--by 名字]', 'ignore <key> <标记…>', 'unignore <key>', 'forget <key>',
      'groups [--min N] [--limit N]', 'links [key]', 'link <k1> <k2> […]', 'unlink <k1> […]', 'drop-group <id>',
      'keep-apart <key> [--note 理由]', 'keep-together <key>',
      'edit <key> <新文案> [--sync k1 k2 | --all] [--allow-risk] [--yes]',
      'apply [--build] [--dry]',
      'refresh',
    ]) console.log(`  ${usage}`);
    console.log('\n网页表格：双击 打开文本表.cmd，或 node tools/texts/serve.mjs --open');
    console.log('edit 默认只打印预览（改前改后 + 所在行），加 --yes 才真的写进字典。');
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
