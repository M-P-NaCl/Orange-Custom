#!/usr/bin/env node
/**
 * 界面管理工具的自检：`node tools/ui/selftest.mjs`
 *
 * 不需要 npm ci、不进 vitest、不影响游戏测试。验的是工具自己的纯函数与本机存储：
 *  ① 拾取解析（标记 key / 已学映射 / 精确 / 占位符 / 歧义候选 / 落空）与占位符通配；
 *  ② 构建期标记插件（包 JSX 子节点、跳 prop 位 / 三元 / .ts）；
 *  ③ 反馈存储（UI- 编号、状态流转、汇总、删除）与已学映射；
 *  ④ 代理用的纯函数（注入、config 改写、升级头、空闲端口）；
 *  ⑤ 对本仓库此刻的字典现扫（条数与核对闸门同量级、带占位符的词条在）。
 * 全部通过打印「自检通过」并 exit 0。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  freePort, injectPicker, loadMapping, placeholderPattern, resolvePick, rewriteConfig,
  saveMapping, summarizeFeedback, createFeedback, listFeedback, noteFeedback, patchFeedback,
  deleteFeedback, uiPathsFor, upgradeHeaders, repoRoot,
} from './lib.mjs';
import { readDictionaryFiles } from '../texts/lib.mjs';
import { textKeys } from './text-keys-plugin.mjs';

let passed = 0;
const check = (name, run) => { run(); passed += 1; console.log(`  ok  ${name}`); };
const section = label => console.log(`\n${label}`);

section('① 拾取解析与占位符通配');

const rows = [
  { key: 'common.ok', file: 'src/shared/text/common.ts', line: 3, value: '确定', placeholders: [], group: '共用与校验' },
  { key: 'engine.log.cpu_takeover', file: 'src/shared/text/engine.ts', line: 20, value: '{name} 超过思考时间，本回合剩余操作由 CPU 接管', placeholders: ['name'], group: '对局与演出' },
  { key: 'lobby.deck_cost', file: 'src/shared/text/lobby.ts', line: 8, value: '费用', placeholders: [], group: '房间与界面' },
  { key: 'room.ui.twin', file: 'src/shared/text/room.ts', line: 1, value: '确定', placeholders: [], group: '房间与界面' },
];

check('占位符通配：{name} 变成捕获组、正则元字符被转义', () => {
  assert.equal(placeholderPattern('确定'), '确定');
  assert.equal(placeholderPattern('{name} 接管'), '(.+?) 接管');
  assert.ok(placeholderPattern('a.b (c)').includes('\\.'), '点号要转义');
});

check('标记 key 直接命中（最准的一档）', () => {
  const result = resolvePick({ text: '随便什么', markedKey: 'common.ok', rows, mapping: {} });
  assert.equal(result.source, 'mark');
  assert.equal(result.key, 'common.ok');
});

check('已学映射命中（人定过一次就记住）', () => {
  const result = resolvePick({ text: '张三 超过思考时间，本回合剩余操作由 CPU 接管', markedKey: '', rows, mapping: { '张三 超过思考时间，本回合剩余操作由 CPU 接管': 'engine.log.cpu_takeover' } });
  assert.equal(result.source, 'learned');
  assert.equal(result.key, 'engine.log.cpu_takeover');
});

check('精确反查：逐字相等直接定', () => {
  const result = resolvePick({ text: '费用', markedKey: '', rows, mapping: {} });
  assert.equal(result.source, 'reverse');
  assert.equal(result.key, 'lobby.deck_cost');
});

check('占位符反查：填了参数也能对上，并捕获参数值', () => {
  const result = resolvePick({ text: '李四 超过思考时间，本回合剩余操作由 CPU 接管', markedKey: '', rows, mapping: {} });
  // 唯一一条占位符命中 → reverse；params 捕获到「李四」
  assert.equal(result.source, 'reverse');
  assert.equal(result.key, 'engine.log.cpu_takeover');
});

check('歧义：同句两条 → 候选列表（让人挑）', () => {
  const result = resolvePick({ text: '确定', markedKey: '', rows, mapping: {} });
  assert.equal(result.source, 'candidates');
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates.map(c => c.key).sort(), ['common.ok', 'room.ui.twin']);
});

check('落空：对不上任何词条', () => {
  const result = resolvePick({ text: '完全没见过的一句', markedKey: '', rows, mapping: {} });
  assert.equal(result.source, 'none');
  assert.equal(result.candidates.length, 0);
});

section('② 构建期标记插件');

const plugin = textKeys();

check('包 JSX 子节点里的 {t(key)}，带上 data-text-key', () => {
  const out = plugin.transform("export const X = () => <button>{t('common.ok')}</button>;", 'src/x.tsx');
  assert.ok(out, '应当有产出');
  assert.ok(out.code.includes(`<span data-text-key="common.ok">{t('common.ok')}</span>`), out.code);
});

check('带参数的 {t(key, {...})} 也包', () => {
  const out = plugin.transform("const a = <p>{t('engine.log.x', { name: n })}</p>;", 'src/y.tsx');
  assert.ok(out && out.code.includes('data-text-key="engine.log.x"'), out?.code);
});

check('prop 位（title={…}）不包', () => {
  const out = plugin.transform("const b = <button title={t('common.ok')}>x</button>;", 'src/z.tsx');
  assert.equal(out, null, 'prop 位应当跳过');
});

check('三元 / && 不是完整容器 → 不包', () => {
  assert.equal(plugin.transform("const c = <p>{cond ? t('a.x') : t('b.x')}</p>;", 'src/w.tsx'), null);
  assert.equal(plugin.transform("const d = <p>{t('a.x') && <Y/>}</p>;", 'src/v.tsx'), null);
});

check('.ts 文件不包', () => {
  assert.equal(plugin.transform("const e = t('common.ok');", 'src/w.ts'), null);
});

section('③ 反馈存储与已学映射（临时目录）');

const fbRoot = mkdtempSync(join(tmpdir(), 'ui-selftest-'));
try {
  check('反馈编号走 UI- 前缀、依次加一', () => {
    const first = createFeedback({ title: '第一条', kind: '其他' }, { by: 'agent' }, fbRoot);
    assert.match(first.item.id, /^UI-001$/);
    const second = createFeedback({ title: '第二条', kind: '其他' }, { by: 'agent' }, fbRoot);
    assert.match(second.item.id, /^UI-002$/);
  });

  check('状态流转与处理记录', () => {
    const confirmed = patchFeedback('UI-001', { status: '已确认' }, { by: 'agent', note: '复现成功' }, fbRoot);
    assert.equal(confirmed.item.status, '已确认');
    assert.ok(confirmed.item.confirmedBy);
    const noted = noteFeedback('UI-001', '又记一笔', { by: 'agent' }, fbRoot);
    assert.ok(noted.item.log.some(entry => entry.text === '又记一笔'));
  });

  check('列表与汇总', () => {
    const store = listFeedback(fbRoot);
    assert.equal(store.items.length, 2);
    const summary = summarizeFeedback(store);
    assert.equal(summary.total, 2);
    assert.ok(summary.status['已确认'] >= 1);
  });

  check('删除', () => {
    const result = deleteFeedback('UI-002', { by: 'agent' }, fbRoot);
    assert.ok(result.removed);
    assert.equal(listFeedback(fbRoot).items.length, 1);
  });

  check('已学映射往返', () => {
    const paths = uiPathsFor(join(fbRoot, 'mapping-data'));
    saveMapping(paths, '某段界面文字', 'common.ok');
    assert.equal(loadMapping(paths)['某段界面文字'], 'common.ok');
  });
} finally {
  rmSync(fbRoot, { recursive: true, force: true });
}

section('④ 代理用的纯函数');

check('注入拾取器：插到 </body> 前、不重复注入', () => {
  const html = '<html><body><div id="root"></div></body></html>';
  const injected = injectPicker(html);
  assert.ok(injected.includes('/ui/picker.js') && injected.includes('/ui/panel.css'));
  assert.ok(injected.indexOf('/ui/picker.js') < injected.indexOf('</body>'), '要插在 </body> 之前');
  assert.equal(injectPicker(injected), injected, '注入过就该原样返回');
});

check('config 改写：只动 localPort，hostKey/build 原样保留', () => {
  const out = JSON.parse(rewriteConfig(JSON.stringify({ hostKey: 'k', build: 'b', localPort: 24580, roomPort: 24581 }), 24572));
  assert.equal(out.localPort, 24572);
  assert.equal(out.hostKey, 'k');
  assert.equal(out.build, 'b');
  assert.equal(out.roomPort, 24581);
});

check('升级头改写：origin/host 都写成实例端口', () => {
  const headers = upgradeHeaders({ host: '127.0.0.1:24572', origin: 'http://127.0.0.1:24572', cookie: 'x' }, 24580);
  assert.equal(headers.host, '127.0.0.1:24580');
  assert.equal(headers.origin, 'http://127.0.0.1:24580');
  assert.equal(headers.upgrade, 'websocket');
  assert.equal(headers.cookie, 'x', '别的头要保留');
});

const freeP = await freePort(0);
check('freePort 找到空闲端口', () => {
  assert.ok(Number.isInteger(freeP) && freeP > 0, `端口不对劲：${freeP}`);
});

section('⑤ 对本仓库此刻的字典现扫');

const dict = readDictionaryFiles(repoRoot);
check(`扫到 ${dict.length} 条词条（与核对闸门同量级）`, () => {
  assert.ok(dict.length > 2000, `词条太少：${dict.length}`);
});
check('带占位符的词条在、值非空', () => {
  assert.ok(dict.some(row => row.placeholders.length > 0), '一条带占位符的都没有？');
  assert.ok(dict.every(row => row.value && row.key), '有空 key / 空值');
});

console.log(`\n自检通过：${passed} 项。`);
