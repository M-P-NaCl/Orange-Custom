#!/usr/bin/env node
/**
 * 端口工具的自检：`node tools/ports/selftest.mjs`
 *
 * 不需要 npm ci、不进 vitest。用假 exec（内存里的 netstat / 进程表 / taskkill）验：
 * netstat 解析、进程行回读、占用者识别、筛选、登记表完整性，以及 scan / close 的整条链路。
 * 全部通过打印「自检通过」并 exit 0。
 */
import assert from 'node:assert/strict';
import {
  FAMILIES, PROJECT_PORTS, parseListeningPid, parseListeningTable, parseProcessRow,
  identifyOccupant, selectPorts, scan, close,
} from './lib.mjs';

let passed = 0;
const check = (name, run) => { run(); passed += 1; console.log(`  ok  ${name}`); };
const section = label => console.log(`\n${label}`);

section('① netstat 与进程行解析');

const NETSTAT = [
  'Active Connections',
  '',
  '  Proto  Local Address          Foreign Address        State           PID',
  '  TCP    127.0.0.1:24566        0.0.0.0:0              LISTENING       990002',
  '  TCP    0.0.0.0:24567          0.0.0.0:0              LISTENING       990002',
  '  TCP    127.0.0.1:24572        0.0.0.0:0              LISTENING       990001',
  '  TCP    127.0.0.1:52110        127.0.0.1:24566        ESTABLISHED     990002',
  '  TCP    127.0.0.1:52111        127.0.0.1:24567        TIME_WAIT       0',
  '  UDP    0.0.0.0:5353           *:*                                    999',
].join('\r\n');

check('parseListeningTable 只收 LISTENING 的 TCP 行', () => {
  const table = parseListeningTable(NETSTAT);
  assert.equal(table.get(24566), 990002);
  assert.equal(table.get(24567), 990002);
  assert.equal(table.get(24572), 990001);
  assert.equal(table.has(52110), false, 'ESTABLISHED 不算监听');
  assert.equal(table.has(5353), false, 'UDP 不算');
});

check('parseListeningPid 单端口（与 portRelease 同口径）', () => {
  assert.equal(parseListeningPid(NETSTAT, 24566), 990002);
  assert.equal(parseListeningPid(NETSTAT, 24572), 990001);
  assert.equal(parseListeningPid(NETSTAT, 24999), 0, '没监听就是 0');
});

check('parseProcessRow：进程名＋CMD 命令行', () => {
  const row = parseProcessRow('node.exe\r\nCMD:node D:\\g\\tools\\ui\\serve.mjs\r\n');
  assert.equal(row.name, 'node.exe');
  assert.equal(row.commandLine, 'node D:\\g\\tools\\ui\\serve.mjs');
  assert.equal(parseProcessRow(''), null, '进程没了就没输出');
});

section('② 占用者识别与筛选');

check('identifyOccupant 认出各工具，认不出回进程名', () => {
  assert.equal(identifyOccupant('node.exe', 'node tools/ui/serve.mjs'), '界面管理工具');
  assert.equal(identifyOccupant('node.exe', 'node tools/feedback/serve.mjs'), '反馈表');
  assert.equal(identifyOccupant('node.exe', 'node tools/texts/serve.mjs'), '文本表');
  assert.equal(identifyOccupant('node.exe', 'node tools/sfx-picker/server.mjs'), '音效选择器');
  assert.equal(identifyOccupant('node.exe', 'node dist/server.mjs'), '游戏服务');
  assert.equal(identifyOccupant('chrome.exe', 'chrome --foo'), 'chrome.exe', '认不出就回进程名');
  assert.equal(identifyOccupant('', ''), '未知进程');
});

check('裸 serve.mjs（.cmd 先 cd 再启动）用端口 family 兜底', () => {
  assert.equal(identifyOccupant('node.exe', 'node serve.mjs --open', '反馈表'), '反馈表');
  assert.equal(identifyOccupant('node.exe', '"C:\\node.exe" server.mjs', '音效工具'), '音效工具');
  assert.equal(identifyOccupant('node.exe', 'node serve.mjs'), 'node 服务', '没 family 就回通用名');
});

check('selectPorts：空＝全部、family、端口号、可多个', () => {
  assert.equal(selectPorts().length, PROJECT_PORTS.length);
  assert.deepEqual(selectPorts(['界面工具']).map(row => row.port), [24572, 24580, 24581]);
  assert.deepEqual(selectPorts(['24566']).map(row => row.port), [24566]);
  assert.deepEqual(selectPorts(['游戏', '24570']).map(row => row.port), [24566, 24567, 24570]);
  assert.deepEqual(selectPorts(['不存在的组']), []);
});

check('登记表完整：端口不重复、family 都在 FAMILIES 里', () => {
  const ports = PROJECT_PORTS.map(row => row.port);
  assert.equal(new Set(ports).size, ports.length, '端口号有重复');
  for (const row of PROJECT_PORTS) assert.ok(FAMILIES.includes(row.family), `${row.port} 的 family 不在 FAMILIES`);
  assert.ok(FAMILIES.length >= 5, `family 太少：${FAMILIES.length}`);
});

section('③ scan / close 整条链路（假 exec）');

const fakeExec = (calls, { listening = new Map([[24572, 990001], [24566, 990002]]) } = {}) => async (file, args) => {
  calls.push(`${file} ${args.join(' ')}`);
  if (file === 'netstat.exe') return { code: 0, stdout: netstatFrom(listening) };
  if (file === 'powershell.exe') {
    const pid = Number(/ProcessId=(\d+)/.exec(args.join(' '))?.[1]);
    if (pid === 990001) return { code: 0, stdout: 'node.exe\r\nCMD:node tools/ui/serve.mjs\r\n' };
    if (pid === 990002) return { code: 0, stdout: 'node.exe\r\nCMD:node dist/server.mjs\r\n' };
    return { code: 1, stdout: '' };
  }
  if (file === 'taskkill.exe') {
    const pid = Number(args[1]);
    for (const [port, owner] of listening) if (owner === pid) listening.delete(port);
    return { code: 0, stdout: '' };
  }
  return { code: 1, stdout: '' };
};
const netstatFrom = listening => {
  const rows = ['  Proto  Local Address          Foreign Address        State           PID'];
  for (const [port, pid] of listening) rows.push(`  TCP    127.0.0.1:${port}        0.0.0.0:0              LISTENING       ${pid}`);
  return rows.join('\r\n');
};

const runScan = async () => {
  const calls = [];
  const listening = new Map([[24572, 990001], [24566, 990002]]);
  const rows = await scan({ exec: fakeExec(calls, { listening }) });
  const byPort = Object.fromEntries(rows.map(row => [row.port, row]));
  assert.equal(byPort[24572].used, true);
  assert.equal(byPort[24572].occupant, '界面管理工具');
  assert.equal(byPort[24566].occupant, '游戏服务');
  assert.equal(byPort[24570].used, false, '没监听就是空闲');
  assert.equal(byPort[24570].pid, 0);
};
check('scan 标出占用与占用者', runScan);

const runClose = async () => {
  const calls = [];
  const listening = new Map([[24572, 990001], [24566, 990002]]);
  const { inUse, results } = await close({ filters: ['界面工具'], exec: fakeExec(calls, { listening }), platform: 'win32' });
  assert.deepEqual(inUse.map(row => row.port), [24572], '只关界面工具那档');
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);
  assert.deepEqual(results[0].ports, [24572]);
  assert.ok(calls.some(call => call.startsWith('taskkill.exe /PID 990001 /T /F')), '要 taskkill /T /F 连子进程');
  assert.equal(listening.has(24572), false, '关掉的端口从监听表消失');
  assert.equal(listening.has(24566), true, '没选中的游戏端口不动');
};
check('close 按筛选关、taskkill /T /F、没选中的不动', runClose);

console.log(`\n自检通过：${passed} 项。`);
