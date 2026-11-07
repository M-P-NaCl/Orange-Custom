#!/usr/bin/env node
/**
 * 反馈表自检：`node tools/feedback/selftest.mjs`（不需要 npm ci，不影响游戏测试）。
 *
 * 用临时目录跑一遍新建、状态更新、CSV 往返、导入合并、agent 手改 JSON 后不丢更新、
 * 重复编号与损坏文件恢复。全部通过时打印「自检通过」并以 0 退出。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createItem, deleteItem, importItems, inspect, itemsToCsv, nextId, noteItem, normalizeItem, parseCsv, patchItem, pathsFor, readStore, summarize } from './lib.mjs';

let passed = 0;
function check(name, run) {
  run();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const dir = mkdtempSync(join(tmpdir(), 'feedback-selftest-'));
const paths = pathsFor(dir);

function section(label) {
  console.log(`\n${label}`);
}

/** 清空数据文件，重新开始一张表（自检各段之间默认不清数据）。 */
function reset() {
  for (const file of [paths.json, paths.csv, paths.journal, `${paths.json}.tmp`]) rmSync(file, { force: true });
}

try {
  reset();
  section('空表与新建');
  check('没有数据文件时读到空表', () => {
    const store = readStore(dir);
    assert.equal(store.items.length, 0);
    assert.equal(store.rev, 0);
  });

  let first;
  check('新建记录自动编号、补默认值并写处理记录', () => {
    first = createItem(dir, { kind: 'Bug', title: '掉线后用同一浏览器无法重连', detail: '房间 3A1B2C\n房主点继续房间后访客卡在等待中', reporter: '小明', area: '联机与续局' }, { by: '小明' }).item;
    assert.equal(first.id, 'FB-001');
    assert.equal(first.status, '待确认');
    assert.equal(first.severity, '一般');
    assert.match(first.reportedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(first.log.length, 1);
    assert.equal(first.log[0].action, '创建');
    assert.match(first.updatedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  check('保存时同时写出 CSV 镜像与处理流水', () => {
    const csv = readFileSync(paths.csv, 'utf8');
    assert.ok(csv.includes('编号,状态,类别'));
    assert.ok(csv.includes('掉线后用同一浏览器无法重连'));
    const journal = readFileSync(paths.journal, 'utf8').trim().split('\n');
    assert.equal(journal.length, 1);
    assert.equal(JSON.parse(journal[0]).id, 'FB-001');
  });

  check('第二条编号顺延', () => {
    const { item } = createItem(dir, { kind: '优化', title: '工坊列表希望按最近使用排序', severity: '轻微' }, { by: '开发者' });
    assert.equal(item.id, 'FB-002');
  });

  section('确认与状态更新（agent 常用）');
  check('状态从待确认改为已确认会记确认人与处理记录', () => {
    const result = patchItem(dir, 'FB-001', { status: '已确认' }, { by: 'agent', note: '本地复现成功' });
    assert.equal(result.item.status, '已确认');
    assert.equal(result.item.confirmedBy, 'agent');
    assert.equal(result.item.log.length, 2);
    assert.match(result.item.log[1].text, /状态：待确认 → 已确认（本地复现成功）/);
    assert.equal(result.entries[0].by, 'agent');
  });

  check('再次改状态不会覆盖已有确认人', () => {
    const result = patchItem(dir, 'FB-001', { status: '处理中' }, { by: '开发者' });
    assert.equal(result.item.confirmedBy, 'agent');
    assert.equal(result.item.log.length, 3);
  });

  check('只追加处理记录不改字段', () => {
    const before = readStore(dir).items.find((item) => item.id === 'FB-001');
    const result = noteItem(dir, 'FB-001', '等待真人联机复验', { by: 'agent' });
    assert.equal(result.item.title, before.title);
    assert.equal(result.item.status, '处理中');
    assert.equal(result.item.log.length, before.log.length + 1);
    assert.equal(result.item.log.slice(-1)[0].action, '说明');
  });

  check('改字段但不改状态时不写状态记录', () => {
    const before = readStore(dir).items.find((item) => item.id === 'FB-001');
    const result = patchItem(dir, 'FB-001', { severity: '严重' }, { by: '开发者' });
    assert.equal(result.item.severity, '严重');
    assert.equal(result.item.log.length, before.log.length);
  });

  section('CSV 往返与导入合并');
  check('导出 CSV 再解析回来，长文本换行与处理记录都保持一致', () => {
    const items = readStore(dir).items;
    const rows = parseCsv(itemsToCsv(items));
    assert.equal(rows.length, items.length);
    const restored = normalizeItem(rows.find((row) => String(row.id).toUpperCase() === 'FB-001'));
    const original = items.find((item) => item.id === 'FB-001');
    assert.equal(restored.detail, original.detail);
    assert.ok(restored.detail.includes('\n'));
    assert.deepEqual(restored.log, original.log);
    assert.equal(restored.status, original.status);
  });

  check('按编号合并导入：已有编号更新、空编号新建', () => {
    const csv = ['编号,状态,标题,严重度', 'FB-002,待验证,工坊列表按最近使用排序,一般', ',Bug,新导入的一条反馈,严重'].join('\r\n');
    const result = importItems(dir, parseCsv(csv), { by: 'agent' });
    assert.equal(result.added, 1);
    assert.equal(result.updated, 1);
    const store = readStore(dir);
    assert.equal(store.items.length, 3);
    assert.equal(store.items.find((item) => item.id === 'FB-002').status, '待验证');
    assert.equal(store.items.find((item) => item.id === 'FB-003').title, '新导入的一条反馈');
  });

  check('手写 CSV 的列名可以只写斜杠列名的一半', () => {
    const rows = parseCsv('编号,状态,严重度,标题\r\nFB-007,已确认,阻断,列名写法宽松\r\n');
    assert.equal(rows[0].severity, '阻断');
    assert.equal(rows[0].status, '已确认');
    assert.equal(rows[0].title, '列名写法宽松');
  });

  check('整表替换导入只留 CSV 里的行', () => {
    const csv = '编号,类别,标题\r\nFB-009,Bug,替换后保留的一条\r\n';
    const result = importItems(dir, parseCsv(csv), { mode: 'replace', by: 'agent' });
    assert.equal(result.added, 1);
    assert.deepEqual(readStore(dir).items.map((item) => item.id), ['FB-009']);
  });

  section('健壮性');
  check('服务外手改 JSON 后写入不会覆盖那条改动', () => {
    createItem(dir, { kind: 'Bug', title: '先有一条' }, { by: '开发者' });
    const store = readStore(dir);
    store.items[0].verify = 'agent 直接写在文件里的验证说明';
    store.rev = 99;
    writeFileSync(paths.json, JSON.stringify(store));
    const result = patchItem(dir, store.items[0].id, { status: '已确认' }, { by: '开发者' });
    assert.equal(result.item.verify, 'agent 直接写在文件里的验证说明');
    assert.equal(result.item.status, '已确认');
    assert.equal(result.store.rev, 100);
  });

  check('手改文件里缺编号与重复编号会被补全', () => {
    const raw = { version: 1, rev: 3, updatedAt: '2026-11-07 20:00:00', items: [{ id: 'FB-002', title: '甲' }, { id: 'FB-002', title: '乙' }, { title: '丙' }] };
    writeFileSync(paths.json, JSON.stringify(raw));
    const store = readStore(dir);
    assert.deepEqual(store.items.map((item) => item.id), ['FB-002', 'FB-003', 'FB-004']);
  });

  check('损坏的 JSON 报错时带上文件路径', () => {
    writeFileSync(paths.json, '{ 这不是 JSON');
    assert.throws(() => readStore(dir), /feedback\.json/);
  });

  check('未知状态与类别保留原值但给出提醒', () => {
    writeFileSync(paths.json, JSON.stringify({ items: [{ id: 'FB-005', title: '状态写错了', status: '待办中', kind: '需求', severity: '一般' }] }));
    const store = readStore(dir);
    assert.equal(store.items[0].status, '待办中');
    const warnings = inspect(store.items);
    assert.ok(warnings.some((warning) => warning.message.includes('未知状态')));
    assert.ok(warnings.some((warning) => warning.message.includes('未知类别')));
  });

  check('已解决但缺修复标识 / 验证方式会被提醒', () => {
    const warnings = inspect([normalizeItem({ id: 'FB-006', title: '已修', status: '已完成' })]);
    assert.equal(warnings.length, 2);
  });

  section('删除与编号');
  check('删除记录会留下流水，编号复用不回退', () => {
    reset();
    const created = createItem(dir, { title: '要删掉的一条' }, { by: '开发者' }).item;
    deleteItem(dir, created.id, { by: 'agent', note: '与 FB-001 重复' });
    assert.equal(readStore(dir).items.length, 0);
    assert.ok(readFileSync(paths.journal, 'utf8').includes('与 FB-001 重复'));
    assert.equal(nextId([{ id: 'FB-012' }, { id: 'FB-007' }]), 'FB-013');
  });

  section('汇总与字段提醒');
  check('按状态与类别计数，未处理数只算未关闭状态', () => {
    reset();
    createItem(dir, { kind: 'Bug', title: '待确认的一条', severity: '严重' }, { by: '小明' });
    const second = createItem(dir, { kind: '优化', title: '已确认的一条' }, { by: '开发者' }).item;
    patchItem(dir, second.id, { status: '已确认' }, { by: 'agent' });
    const third = createItem(dir, { kind: 'Bug', title: '已完成的一条' }, { by: '开发者' }).item;
    patchItem(dir, third.id, { status: '已完成', fixRef: '1592234', verify: 'npm.cmd test 通过' }, { by: '开发者' });
    const summary = summarize(readStore(dir).items);
    assert.equal(summary.total, 3);
    assert.equal(summary.open, 2);
    assert.equal(summary.status['待确认'], 1);
    assert.equal(summary.status['已确认'], 1);
    assert.equal(summary.status['已完成'], 1);
    assert.deepEqual(summary.kind, { Bug: 2, 优化: 1, 其他: 0 });
  });

  check('已解决但信息齐全时不再有提醒', () => {
    assert.deepEqual(inspect(readStore(dir).items.filter((item) => item.status === '已完成')), []);
  });

  console.log(`\n自检通过：${passed} 项。数据目录 ${dir}`);
} catch (error) {
  console.error(`\n自检失败：${error && error.stack ? error.stack : error}`);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
