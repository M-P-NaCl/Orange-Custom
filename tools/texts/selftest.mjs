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
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  buildRows, domainOf, dropNote, exportJson, groupOf, importRows, mutateNotes, noteEntry, parseCsv,
  pathsFor, placeholdersOf, readNotes, rowsToCsv, tableFor, topLevelParamNames,
} from './lib.mjs';
import { decodeDictValue, encodeDictValue, reviewValue } from './value.mjs';
import { excludeAutoGroup, groupSignature, groupsFor, linkKeys, readLinks, unexcludeAutoGroup, unlinkKeys } from './links.mjs';
import { applyEdits, planEdits } from './edit.mjs';
import { buildCommand, describePending, pendingChanges, runBuild } from './apply.mjs';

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

section('④ FB-048：相关关系与「预览 → 确认」的安全写盘');

check('字典行的编解码互逆（引号、反斜杠、换行、看不见的 U+00A0）', () => {
  const cases = ["含'引号'的值", '反斜杠 \\ 与 \\\\ 混排', '两行\n第二行', '尾随\u00A0空格\u00A0', '普通中文 {count}', '带\t制表符'];
  for (const value of cases) assert.equal(decodeDictValue(encodeDictValue(value)), value, `不互逆：${JSON.stringify(value)}`);
  assert.ok(encodeDictValue('a\u00A0b').includes('\\u00A0'), 'U+00A0 要写成转义，源码里才看得见');
  assert.ok(!encodeDictValue('换行\n第二行').includes('\n'), '值里的换行不能真换行，否则字典那一行的结构就散了');
});

check('reviewValue：占位符增减是硬伤，可疑写法只提醒', () => {
  const row = { key: 'x.y', value: '获得 {count} 张' };
  assert.ok(reviewValue(row, '只说名字').hard.some(text => text.includes('{count}')), '丢了调用点还要传的参数');
  assert.equal(reviewValue(row, '获得 {count} 张卡片').hard.length, 0);
  assert.ok(reviewValue(row, '获得 {count} 张 {extra}').hard.some(text => text.includes('{extra}')));
  assert.ok(reviewValue(row, '   ').hard.some(text => text.includes('空的')));
  assert.ok(reviewValue(row, '花括号 { 没名字 }').warn.length > 0, '不成名的花括号要提醒（与核对闸门同一口径）');
  assert.ok(reviewValue(row, '获得 {count} 张，值里带"引号"').warn.length === 0);
});

const fixture = mkdtempSync(join(tmpdir(), 'texts-fixture-'));
const fixtureData = mkdtempSync(join(tmpdir(), 'texts-fixture-data-'));
const freshPaths = tag => pathsFor(mkdtempSync(join(tmpdir(), `texts-fixture-${tag}-`)));
const dictRowsOf = root => buildRows(root).rows.map(row => ({ key: row.key, file: row.file, line: row.line, value: row.value }));
const alphaFile = join(fixture, 'src', 'shared', 'text', 'alpha.ts');
try {
  mkdirSync(join(fixture, 'src', 'shared', 'text'), { recursive: true });
  writeFileSync(alphaFile, [
    'export const alphaTexts: Record<string, string> = {',
    "  'alpha.ok': '增益',",
    "  'alpha.twin': '增益',",
    "  'alpha.count': '获得 {count} 张',",
    '};',
    '',
  ].join('\n'), 'utf8');
  writeFileSync(join(fixture, 'src', 'shared', 'text', 'beta.ts'), [
    'export const betaTexts: Record<string, string> = {',
    "  'beta.other': '另一个意思',",
    '};',
    '',
  ].join('\n'), 'utf8');
  writeFileSync(join(fixture, 'src', 'caller.ts'), [
    "import { t } from './shared/text';",
    "export const a = t('alpha.ok');",
    "export const b = t('alpha.count', { count: 3 });",
    "export const c = t('alpha.twin');",
    "export const d = t('beta.other');",
    '',
  ].join('\n'), 'utf8');
  const fixtureRows = buildRows(fixture).rows;

  check('夹具本身扫得动（3 + 1 条词条、没有死 key）', () => {
    assert.equal(fixtureRows.length, 4, fixtureRows.map(row => row.key).join(','));
    assert.deepEqual(buildRows(fixture).missing, []);
  });

  check('值完全相同自动成「同句」组；手工组把字面不同的也算相关', () => {
    const plain = groupsFor(fixtureRows);
    const same = plain.groups.filter(group => group.source === '同句');
    assert.deepEqual(same.map(group => group.keys), [['alpha.ok', 'alpha.twin']]);
    const paths2 = freshPaths('group');
    linkKeys(paths2, ['alpha.ok', 'beta.other'], { note: '同义' });
    const linked = groupsFor(fixtureRows, readLinks(paths2));
    assert.ok(linked.byKey.get('alpha.ok').some(item => item.key === 'beta.other' && item.source === '手工'));
    assert.ok(linked.byKey.get('beta.other').some(item => item.key === 'alpha.ok' && item.source === '手工'), '关系要双向都能查到');
    assert.equal(groupsFor(fixtureRows, readLinks(paths2)).groups.filter(group => group.source === '手工').length, 1,
      '手工关系不该因为值不同就消失');
    // 字典里删掉一条之后，手工组不能靠一个不存在的成员继续撑着
    const staleMember = groupsFor(fixtureRows, { groups: [{ id: 'mX', keys: ['alpha.ok', 'alpha.gone'] }], excluded: [] });
    assert.equal(staleMember.groups.filter(group => group.source === '手工').length, 0, '成员只剩一条就不算一组');
    assert.ok(!staleMember.byKey.has('alpha.ok') || !staleMember.byKey.get('alpha.ok').some(item => item.key === 'alpha.gone'));
  });

  check('「故意分开」挡掉同句组，取消后又回来', () => {
    const paths3 = freshPaths('exclude');
    excludeAutoGroup(paths3, ['alpha.ok', 'alpha.twin'], { note: '一个是界面标签，一个是引擎回退' });
    assert.equal(groupsFor(fixtureRows, readLinks(paths3)).groups.filter(group => group.source === '同句').length, 0);
    unexcludeAutoGroup(paths3, ['alpha.ok', 'alpha.twin']);
    assert.equal(groupsFor(fixtureRows, readLinks(paths3)).groups.filter(group => group.source === '同句').length, 1);
    // 命令行只给一个 key 也要能取消（早先只比对整组签名，结果报「已取消」而记录还在）
    excludeAutoGroup(paths3, ['alpha.ok', 'alpha.twin']);
    assert.equal(readLinks(paths3).excluded.length, 1);
    unexcludeAutoGroup(paths3, ['alpha.twin']);
    assert.equal(readLinks(paths3).excluded.length, 0, '按成员里的任意一个 key 就该删掉那条排除记录');
    assert.equal(groupsFor(fixtureRows, readLinks(paths3)).groups.filter(group => group.source === '同句').length, 1);
    // 签名跟着成员走：成员换了就该不再命中那条排除
    excludeAutoGroup(paths3, ['alpha.ok', 'alpha.twin']);
    const moved = fixtureRows.map(row => row.key === 'alpha.twin' ? { ...row, value: '增益（引擎回退）' } : row);
    assert.ok(!groupsFor(moved, readLinks(paths3)).groups.some(group => group.keys.includes('alpha.twin')),
      '两条已经不是一句了，不该还成组');
    assert.ok(groupSignature(['a', 'b']) !== groupSignature(['a', 'c']), '签名要随成员变');
  });

  check('unlink 摘到只剩一条就把手工组删掉', () => {
    const paths4 = freshPaths('unlink');
    linkKeys(paths4, ['alpha.ok', 'alpha.twin', 'beta.other']);
    unlinkKeys(paths4, ['beta.other']);
    assert.deepEqual(readLinks(paths4).groups[0].keys, ['alpha.ok', 'alpha.twin']);
    unlinkKeys(paths4, ['alpha.twin']);
    assert.equal(readLinks(paths4).groups.length, 0);
  });

  check('预览一个字都不写；确认写入才改，并留下改前的整份备份', () => {
    const before = readFileSync(alphaFile, 'utf8');
    const plan = planEdits(fixture, dictRowsOf(fixture), [{ key: 'alpha.ok', value: '增益（新）' }]);
    assert.equal(plan.items.length, 1);
    assert.ok(plan.items[0].newLine.includes("'alpha.ok': '增益（新）',"));
    assert.equal(readFileSync(alphaFile, 'utf8'), before, '预览阶段绝不能动文件');
    const result = applyEdits(fixture, plan, { paths: pathsFor(fixtureData), check: false });
    assert.ok(result.ok, result.reason);
    const after = readFileSync(alphaFile, 'utf8');
    assert.ok(after.includes('增益（新）') && after.includes("'alpha.twin': '增益',"), '只能动那一行');
    assert.equal(readFileSync(join(result.backup, 'alpha.ts'), 'utf8'), before, '备份里要能看到改前的整份文件');
    writeFileSync(alphaFile, before, 'utf8');
  });

  check('预览之后文件被别人改过 → 整批不写，并说清哪一行变了', () => {
    const plan = planEdits(fixture, dictRowsOf(fixture), [{ key: 'alpha.twin', value: '一起改' }]);
    const mine = readFileSync(alphaFile, 'utf8');
    writeFileSync(alphaFile, mine.replace("'alpha.twin': '增益',", "'alpha.twin': '别人先改了',"), 'utf8');
    const result = applyEdits(fixture, plan, { paths: pathsFor(fixtureData), check: false });
    assert.equal(result.ok, false);
    assert.equal(result.stale.length, 1, JSON.stringify(result.stale));
    assert.ok(result.stale[0].includes('别人先改了'));
    assert.ok(readFileSync(alphaFile, 'utf8').includes('别人先改了'), '别人的改动不能被覆盖');
    writeFileSync(alphaFile, mine, 'utf8');
  });

  check('丢占位符的改动默认拦下，明确允许后才写', () => {
    const blocked = planEdits(fixture, dictRowsOf(fixture), [{ key: 'alpha.count', value: '只说名字' }]);
    assert.equal(blocked.items.length, 0);
    assert.ok(blocked.blockers[0].includes('{count}'), JSON.stringify(blocked.blockers));
    const forced = planEdits(fixture, dictRowsOf(fixture), [{ key: 'alpha.count', value: '只说名字' }], { allowHard: ['alpha.count'] });
    assert.equal(forced.items.length, 1);
    const before = readFileSync(alphaFile, 'utf8');
    assert.ok(applyEdits(fixture, forced, { paths: pathsFor(fixtureData), check: false }).ok);
    writeFileSync(alphaFile, before, 'utf8');
  });

  check('写进去的引号 / 换行 / U+00A0 再扫回来一字不差', () => {
    const tricky = "叫「增益」的 带 空格 与'引号' 还有\\反斜杠";
    const plan = planEdits(fixture, dictRowsOf(fixture), [{ key: 'alpha.twin', value: tricky }]);
    assert.ok(applyEdits(fixture, plan, { paths: pathsFor(fixtureData), check: false }).ok);
    const line = readFileSync(alphaFile, 'utf8').split('\n')[2];
    assert.ok(!line.includes('\u00A0'), `U+00A0 要以转义留在源码里：${JSON.stringify(line)}`);
    const back = buildRows(fixture).rows.find(row => row.key === 'alpha.twin');
    assert.equal(back.value, tricky, `往返不一致：${JSON.stringify(back.value)}`);
    writeFileSync(alphaFile, readFileSync(alphaFile, 'utf8').replace(line, "  'alpha.twin': '增益',"), 'utf8');
  });
} finally {
  rmSync(fixture, { recursive: true, force: true });
  rmSync(fixtureData, { recursive: true, force: true });
}

check('本仓库此刻确实有可成组的同句词条（工具不会空转）', () => {
  assert.ok(table.groups.length >= 100, `分组太少：${table.groups.length}`);
  assert.ok(table.relatedCount >= 300, `相关条目太少：${table.relatedCount}`);
  for (const row of table.rows.filter(item => item.related.length).slice(0, 6)) {
    for (const item of row.related) {
      assert.ok(table.rows.find(other => other.key === item.key), `${row.key} 的相关词条 ${item.key} 不在表里`);
      assert.ok(['同句', '手工'].includes(item.source), `来源不明：${item.source}`);
    }
  }
});

section('⑤ FB-049：正式应用文本（只重新构建，不动进程、不碰 git）');

check('待应用清单按「构建时间 vs 写入流水」算，构建过就归零', () => {
  const root = mkdtempSync(join(tmpdir(), 'texts-apply-root-'));
  const paths = freshPaths('apply-data');
  mkdirSync(join(root, 'dist'), { recursive: true });
  const buildIdFile = join(root, 'dist', 'build-id.txt');
  const pad = value => String(value).padStart(2, '0');
  const at = offsetMinutes => {
    const when = new Date(Date.now() + offsetMinutes * 60 * 1000);
    return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;
  };
  const writeJournal = lines => {
    mkdirSync(paths.dir, { recursive: true });
    writeFileSync(paths.journal, lines.map(entry => JSON.stringify(entry)).join('\n') + '\n', 'utf8');
  };

  // 还没构建过：全都算待应用
  writeJournal([{ at: at(-10), action: 'edit', entries: ['a.b（src/shared/text/x.ts:1）'] }]);
  let state = pendingChanges(paths, root);
  assert.equal(state.pendingCount, 1, JSON.stringify(state));
  assert.equal(state.buildId, '');

  // 构建时间晚于写入 → 归零
  writeFileSync(buildIdFile, 'abcd1234abcd1234\n', 'utf8');
  const future = new Date(Date.now() + 60 * 60 * 1000);
  utimesSync(buildIdFile, future, future);
  state = pendingChanges(paths, root);
  assert.equal(state.pendingCount, 0, `构建之后不该还有待应用：${JSON.stringify(state.pending)}`);
  assert.equal(state.buildId, 'abcd1234abcd1234');

  // 构建之后又写了一条（还有一条是构建之前的）→ 只数新那条，且 apply 流水不重复计数
  writeJournal([
    { at: at(-120), action: 'edit', entries: ['old.key（src/shared/text/x.ts:2）'] },
    { at: at(120), action: 'edit', entries: ['new.one（src/shared/text/x.ts:3）', 'new.two（src/shared/text/x.ts:4）'] },
    { at: at(120), action: 'apply', entries: ['new.one（src/shared/text/x.ts:3）', 'new.two（src/shared/text/x.ts:4）'] },
  ]);
  state = pendingChanges(paths, root);
  assert.equal(state.pendingCount, 2, `同一次写入的两条流水只该数一次：${JSON.stringify(state.pending)}`);
  assert.ok(describePending(paths, root).includes('2 条'));
  // 同一条改几遍只算一条（流水是按写入记的，界面上要数的是「还有几条词条没进产物」）
  writeJournal([
    { at: at(130), action: 'edit', entries: ['same.key（src/shared/text/x.ts:5）'] },
    { at: at(131), action: 'edit', entries: ['same.key（src/shared/text/x.ts:5）'] },
  ]);
  state = pendingChanges(paths, root);
  assert.equal(state.pendingCount, 1, `重复写入被数成 ${state.pendingCount} 条`);
  assert.equal(state.writes, 2);
  assert.equal(state.pending[0].where, 'same.key（src/shared/text/x.ts:5）');
  rmSync(root, { recursive: true, force: true });
  rmSync(paths.dir, { recursive: true, force: true });
});

check('构建命令按平台拼对，dry 模式绝不真跑', () => {
  const command = buildCommand('C:/repo');
  assert.deepEqual(command.args, ['run', 'build']);
  assert.equal(command.cwd, 'C:/repo');
  assert.ok(process.platform === 'win32' ? command.file === 'npm.cmd' : command.file === 'npm');
  const dry = runBuild({ root: 'C:/repo', dry: true });
  assert.ok(dry.dry && dry.command.includes('run build'));
});

check('构建失败也不炸，并把「字典没回滚 + 三类生效边界」说清楚', () => {
  const broken = mkdtempSync(join(tmpdir(), 'texts-apply-broken-'));
  try {
    // 空目录里没有 package.json，npm run build 必然非零退出——正好验失败路径
    const result = runBuild({ root: broken });
    assert.equal(result.ok, false, '空目录里跑构建应该判失败而不是抛异常');
    assert.ok(result.reason, '要给出失败原因');
    assert.ok(result.notes.some(text => text.includes('重启')), '少了「服务端文案要重启进程」这条说明');
    assert.ok(result.notes.some(text => text.includes('rooms.json')), '少了「旧存档里的句子不回溯」这条说明');
    assert.ok(result.notes.some(text => text.includes('dev')), '少了「npm run dev 本来就热更新」这条说明');
    assert.ok(result.command.includes('run build'));
  } finally {
    rmSync(broken, { recursive: true, force: true });
  }
});

console.log(`\n自检通过：${passed} 项。`);
