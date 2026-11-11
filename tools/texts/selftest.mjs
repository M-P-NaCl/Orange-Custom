#!/usr/bin/env node
/**
 * 文本词条管理工具的自检：`node tools/texts/selftest.mjs`
 *
 * 不需要 npm ci、不进 vitest、不影响游戏测试。跑的是两段：
 *  ① 拿临时目录验批注存储（写备注、忽略标记、CSV / JSON 导入合并、坏文件恢复、并发写不丢更新）；
 *  ② 拿**本仓库此刻的源码**验现扫结果（条数与核对闸门一致、没有重复 key、没有引用不存在的 key、
 *     没有空值、占位符判定不误报）。第 ② 段就是「扫描脚本要能重跑」这条要求的兜底。
 * 全部通过打印「自检通过」并 exit 0。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  domainOf, dropNote, exportJson, groupOf, importRows, mutateNotes, noteEntry, parseCsv,
  pathsFor, placeholdersOf, readNotes, rowsToCsv, tableFor, topLevelParamNames,
} from './lib.mjs';

let passed = 0;
const check = (name, run) => { run(); passed += 1; console.log(`  ok  ${name}`); };
const section = label => console.log(`\n${label}`);

section('① 现扫口径的小件');

check('占位符按出现顺序去重', () => {
  assert.deepEqual(placeholdersOf('「{a}」和「{b}」，再说一次「{a}」'), ['a', 'b']);
  assert.deepEqual(placeholdersOf('没有占位符'), []);
  assert.deepEqual(placeholdersOf('{ hour } 不是合法占位符'), []);
});

check('key 前缀与按字典文件分组', () => {
  assert.equal(domainOf('engine.log.cpu_takeover'), 'engine');
  assert.equal(domainOf('没有点的裸串'), '(无前缀)');
  // 分组看的是**文件**，不是 key 前缀：uiRoom.ts 里就有 workshop.placeholder.* 那一条
  assert.equal(groupOf('workshop.ts'), '工坊');
  assert.equal(groupOf('src/shared/text/nodeDocs.ts'), '节点与图');
  assert.equal(groupOf('somethingElse.ts'), '其它');
});

check('调用点顶层参数名：常规、简写、嵌套对象、跨括号', () => {
  assert.deepEqual(topLevelParamNames(', { p0: a, p1: b })'), ['p0', 'p1']);
  assert.deepEqual(topLevelParamNames(', { seat })'), ['seat']);
  assert.deepEqual(topLevelParamNames(', { name: p.name, count: drawn }'), ['name', 'count']);
  assert.deepEqual(topLevelParamNames(', { count: current.hand.length, limit: handKeep })'), ['count', 'limit']);
  assert.deepEqual(topLevelParamNames(", { p0: (x ? { hour: '2-digit' } : y), p1: z })"), ['p0', 'p1']);
  assert.deepEqual(topLevelParamNames(')'), []);
  // 参数名里带连字符的不是合法标识符，不该被当成参数
  assert.deepEqual(topLevelParamNames(', { zh-CN }'), []);
});

section('② 批注存储与导入导出（临时目录）');

const dir = mkdtempSync(join(tmpdir(), 'texts-selftest-'));
const paths = pathsFor(dir);
try {
  check('没建过目录也能读到空表', () => {
    assert.deepEqual(readNotes(paths), {});
  });

  check('写备注：带时间戳与作者', () => {
    const entry = noteEntry(paths, 'engine.log.demo', { note: '这句只出现在测试里', editor: 'dev' });
    assert.equal(entry.note, '这句只出现在测试里');
    assert.equal(entry.editor, 'dev');
    assert.match(entry.updatedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  check('忽略标记是数组、可覆盖', () => {
    noteEntry(paths, 'engine.log.demo', { ignored: ['死 key'] });
    assert.deepEqual(readNotes(paths)['engine.log.demo'].ignored, ['死 key']);
    noteEntry(paths, 'engine.log.demo', { ignored: ['死 key', '与 x 是同一句话'] });
    assert.equal(readNotes(paths)['engine.log.demo'].ignored.length, 2);
  });

  check('删批注', () => {
    dropNote(paths, 'engine.log.demo');
    assert.equal(readNotes(paths)['engine.log.demo'], undefined);
  });

  check('CSV 往返：引号、逗号、换行都不串列', () => {
    const csv = rowsToCsv([
      { key: 'a.b', group: '其它', file: 'common.ts', value: '含,逗号 与"引号"', placeholders: 'p0', note: '第一行\n第二行' },
      { key: 'c.d', group: '工坊', file: 'workshop.ts', value: '普通', placeholders: '', note: '' },
    ]);
    assert.ok(csv.startsWith(''), 'CSV 要带 BOM，Excel / WPS 才不乱码');
    const parsed = parseCsv(csv);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].key, 'a.b');
    assert.equal(parsed[0]['当前中文'], '含,逗号 与"引号"');      // 表头是中文列名
    assert.equal(parsed[0]['备注'], '第一行\n第二行');
  });

  check('按 key 合并导入只动批注，不假装改字典', () => {
    const result = importRows(paths, [
      { key: 'a.b', value: '这条不该写进去', note: '导入的备注' },
      { key: 'c.d', 备注: '表头写中文也要认' },
    ]);
    assert.equal(result.changed, 2);
    const store = readNotes(paths);
    assert.equal(store['a.b'].note, '导入的备注');
    assert.equal(store['a.b'].value, undefined);                  // 「当前中文」不落批注文件
    assert.equal(store['c.d'].note, '表头写中文也要认');
    assert.equal(store['c.d'].ignored, undefined);                // 没给就不该动
  });

  check('replace 模式清空后重来', () => {
    importRows(paths, [{ key: 'only.one', note: '唯一一条' }], { mode: 'replace' });
    const store = readNotes(paths);
    assert.deepEqual(Object.keys(store), ['only.one']);
  });

  check('导出的 JSON 文本能被认出来（不当 CSV 读），且没有批注的行不落盘', () => {
    importRows(paths, [{ key: 'x.y', note: '一条真备注' }, { key: 'i.gnore', ignored: ['死 key'] }]);
    // 整表导出里绝大多数行没有批注字段：导回来必须是 0 改动，不然会把空备注灌满 notes.json
    const snapshot = JSON.stringify([{ key: 'x.y', value: '中文', placeholders: '', source: 'src/shared/text/common.ts:1' }, { key: 'z.w', value: '别的' }]);
    const before = JSON.stringify(readNotes(paths));
    assert.equal(importRows(paths, snapshot).changed, 0);
    assert.equal(JSON.stringify(readNotes(paths)), before, '没有批注就不该动存储');
    assert.equal(importRows(paths, JSON.stringify([{ key: 'x.y', note: '改过的备注' }])).changed, 1);
    assert.equal(readNotes(paths)['x.y'].note, '改过的备注');
    assert.deepEqual(readNotes(paths)['i.gnore'].ignored, ['死 key'], '导入不该顺手抹掉没提到的批注');
  });

  check('手工改 JSON 不会被界面覆盖（每次请求都重读磁盘）', () => {
    writeFileSync(paths.notes, JSON.stringify({ 'hand.edited': { note: 'agent 手改的' } }, null, 2), 'utf8');
    assert.equal(readNotes(paths)['hand.edited'].note, 'agent 手改的');
    noteEntry(paths, 'added.later', { note: '后来又加一条' });
    const store = readNotes(paths);
    assert.equal(store['hand.edited'].note, 'agent 手改的');
    assert.equal(store['added.later'].note, '后来又加一条');
  });

  check('批注文件坏了：备份重来而不是炸', () => {
    writeFileSync(paths.notes, '{ 这不是 JSON', 'utf8');
    assert.deepEqual(readNotes(paths), {});
    assert.ok(readFileSync(`${paths.notes}.bad`, 'utf8').includes('这不是 JSON'));
  });

  check('两个进程同时写不丢更新（模拟 CLI 与网页并发）', () => {
    writeFileSync(paths.notes, '{}', 'utf8');
    // Windows 上 ESM 的 import 说明符必须是 file:// URL，`D:\...` 这种直接import会报 ERR_UNSUPPORTED_ESM_URL_SCHEME
    const libPath = join(process.cwd(), 'tools', 'texts', 'lib.mjs').replace(/\\/g, '/');
    const libUrl = `file:///${libPath}`;
    // 注意：node -e 传的额外参数落在 process.argv[1]，不是 [2]；模板串里也别放反引号（会提前收尾）
    const script = `import { pathsFor, noteEntry } from '${libUrl}';
      noteEntry(pathsFor(${JSON.stringify(dir.replace(/\\/g, '/'))}), process.argv.slice(1)[0], { note: '并发写入' });`;
    const a = spawnSync(process.execPath, ['--input-type=module', '-e', script, 'first.key'], { encoding: 'utf8' });
    const b = spawnSync(process.execPath, ['--input-type=module', '-e', script, 'second.key'], { encoding: 'utf8' });
    assert.equal(a.status, 0, a.stderr);
    assert.equal(b.status, 0, b.stderr);
    const store = readNotes(paths);
    assert.ok(store['first.key'] && store['second.key'], '两次写入都该留下');
  });

  check('mutateNotes 返回的是改完的整份表', () => {
    const store = mutateNotes(paths, current => { current['x.y'] = { note: '直接改' }; return current; });
    assert.equal(store['x.y'].note, '直接改');
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

section('③ 对本仓库此刻的源码现扫');

const table = tableFor();
check(`扫到 ${table.rows.length} 条词条（与核对闸门同量级）`, () => {
  assert.ok(table.rows.length > 2000, `词条太少：${table.rows.length}`);
});

check('每条都有 key / 值 / 所在文件行号 / 分组', () => {
  for (const row of table.rows) {
    assert.ok(row.key && row.value, `空行：${row.key}`);
    assert.match(row.source, /^src\/shared\/text\/[a-zA-Z]+\.ts:\d+$/, `来源不对：${row.source}`);
    assert.ok(row.group, `没分组：${row.key}`);
  }
});

check('没有重复 key', () => {
  assert.deepEqual(table.duplicates, [], table.duplicates.join('\n'));
});

check('没有引用了不存在的 key', () => {
  assert.deepEqual(table.missing, [], table.missing.join('\n'));
});

check('没有值为空或写法可疑的词条', () => {
  const bad = table.rows.filter(row => /值为空|占位符写法可疑|不该有的字样/.test(row.allFlags));
  assert.deepEqual(bad.map(row => `${row.key}：${row.flags}`), []);
});

check('占位符判定不误报（挑几条带参数的现成词条）', () => {
  const samples = ['server.share.notice_submitted', 'common.passive_target.seat_numbered', 'engine.label.norma_stars'];
  for (const key of samples) {
    const row = table.rows.find(item => item.key === key);
    assert.ok(row, `样例词条不见了：${key}`);
    assert.ok(row.placeholders, `${key} 应该带占位符`);
    assert.ok(!/没在任何调用点取到/.test(row.allHard + row.allSoft), `${key} 的占位符判定误报：${row.allHard}${row.allSoft}`);
  }
});

check('带 http:// 的那行照样能扫到引用（以前被当行注释截断）', () => {
  // src/components/WebInvite.tsx:18 一行里同时有 `http://192.168.1.8:{port}` 和 {t('room.ui.jsx.76')}
  const row = table.rows.find(item => item.key === 'room.ui.jsx.76');
  assert.ok(row, 'room.ui.jsx.76 不见了');
  assert.ok(Number(row.outsideRefs) >= 1, `该行没被算进引用：${row.locations}`);
  assert.ok(!/只在字典里互引/.test(row.allSoft), `误判成没人用：${row.allSoft}`);
});

check('闸门口径：字典里没有死 key、也没有引用不存在的 key', () => {
  // scripts/text-audit.mjs 现在会剥掉定义行、也会查 tx( / textRaw( 这两个别名，
  // 这里的现扫结果要和它一致，否则两边数字对不上就说明有一边漏了。
  assert.deepEqual(table.problems, []);
  assert.deepEqual(table.rows.filter(row => row.allHard.includes('死 key')).map(row => row.key), []);
});

check('导出 JSON 的结构可直接回灌', () => {
  const json = JSON.parse(exportJson(table));
  assert.equal(json.length, table.rows.length);
  for (const item of json) assert.ok(item.key && item.value && item.source);
});

console.log(`\n自检通过：${passed} 项。`);
