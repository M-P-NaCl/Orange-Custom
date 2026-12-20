/**
 * 端口检测与关闭工具的核心库（真人 2026-12-21：检测并关闭该项目涉及到的端口，包括各类工具）。
 *
 * 与 `tools/feedback/` 等同性质：**只用 Node.js 内置模块**，不进发布包、不在 build-id 哈希内。
 * 检测走 `netstat -ano`（监听端口的进程号）＋ `Get-CimInstance Win32_Process`（进程名与命令行），
 * 关闭走 `taskkill /PID <pid> /T /F`（连子进程一起，Windows）或 `process.kill`（别的平台）。
 * 判据与 `server/portRelease.ts` 同一口径（那边是启动器腾端口，这边是手动一把清空）。
 *
 * 登记表列的是**项目默认端口**：用 `--port` / `FORGE_*_PORT` 改过端口的实例不在表里，
 * 那种情况用 `cli.mjs close <端口…>` 直接点。
 */
import { execFile } from 'node:child_process';

/** 项目涉及的端口登记表。family 用来整组筛选，label 给人看，env 是改端口的环境变量（只作提示）。 */
export const PROJECT_PORTS = [
  { port: 24566, family: '游戏', label: '本机网页 · 工坊/管理', env: 'FORGE_PORT' },
  { port: 24567, family: '游戏', label: '联机 · LAN 房间', env: 'FORGE_ROOM_PORT' },
  { port: 24570, family: '反馈表', label: '反馈表服务', env: 'FORGE_FEEDBACK_PORT' },
  { port: 24571, family: '文本表', label: '文本词条表服务', env: 'FORGE_TEXTS_PORT' },
  { port: 24572, family: '界面工具', label: '界面管理工具服务', env: 'FORGE_UI_PORT' },
  { port: 24580, family: '界面工具', label: '界面工具 · 隔离实例（本机）', env: '' },
  { port: 24581, family: '界面工具', label: '界面工具 · 隔离实例（房间，常不监听）', env: '' },
  { port: 24780, family: '音效工具', label: '音效选择器', env: 'SFX_PICKER_PORT' },
  { port: 24766, family: '冒烟', label: '包体冒烟 · 本机', env: '' },
  { port: 24767, family: '冒烟', label: '包体冒烟 · 房间', env: '' },
  { port: 24586, family: '安卓验收', label: 'Android 验收转发 · 本机', env: '' },
  { port: 24587, family: '安卓验收', label: 'Android 验收转发 · 房间', env: '' },
  { port: 9223, family: '安卓验收', label: 'WebView 调试（CDP）', env: '' },
];

export const FAMILIES = [...new Set(PROJECT_PORTS.map(entry => entry.family))];

/** 注入点（自检用假 exec）：`exec(file, args) → { code, stdout }`。 */
export function defaultExec(file, args) {
  return new Promise(resolve => {
    execFile(file, args, { windowsHide: true, encoding: 'utf8', timeout: 8000 }, (error, stdout) => {
      const code = error ? Number(error.code ?? 1) : 0;
      resolve({ code: Number.isInteger(code) ? code : 1, stdout: typeof stdout === 'string' ? stdout : '' });
    });
  });
}

/** `netstat -ano` 的全部 LISTENING TCP 行 → Map<端口, pid>（五列：协议/本机/远端/状态/PID）。 */
export function parseListeningTable(text) {
  const table = new Map();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const columns = line.trim().split(/\s+/);
    if (columns.length < 5 || !/^tcp$/i.test(columns[0]) || !/^listening/i.test(columns[3])) continue;
    const local = columns[1].toLowerCase();
    const colon = local.lastIndexOf(':');
    if (colon < 0) continue;
    const port = Number(local.slice(colon + 1));
    const pid = Number(columns[4]);
    if (Number.isInteger(port) && port > 0 && Number.isInteger(pid) && pid > 0) table.set(port, pid);
  }
  return table;
}

/** 单个端口的监听进程号（没有则 0）——与 `server/portRelease.ts` 的 parseListeningPid 同口径。 */
export function parseListeningPid(text, port) {
  return parseListeningTable(text).get(port) ?? 0;
}

/** PowerShell 那一行的回读（第一行进程名，`CMD:` 那行是命令行；进程没了就没输出）。 */
export function parseProcessRow(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim());
  const name = lines.find(line => line && !line.startsWith('CMD:'));
  if (!name) return null;
  const command = lines.find(line => line.startsWith('CMD:'));
  return { name, commandLine: command ? command.slice(4).replace(/^null$/i, '') : '' };
}

export async function findListeningTable(exec = defaultExec) {
  return parseListeningTable((await exec('netstat.exe', ['-ano'])).stdout);
}

export async function processInfo(exec, pid) {
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$p=Get-CimInstance Win32_Process -Filter "ProcessId=${pid}";if($p){$p.Name;Write-Output ('CMD:'+$p.CommandLine)}`;
  return parseProcessRow((await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])).stdout);
}

/** 把占用者的命令行认成人话：认得出是哪个工具/服务就点名，认不出用端口 family 兜底，再认不出回进程名。 */
export function identifyOccupant(name, commandLine = '', family = '') {
  const known = [
    [/tools[\\/]ui[\\/]serve\.mjs/i, '界面管理工具'],
    [/tools[\\/]feedback[\\/]serve\.mjs/i, '反馈表'],
    [/tools[\\/]texts[\\/]serve\.mjs/i, '文本表'],
    [/tools[\\/]sfx-picker[\\/]server\.mjs/i, '音效选择器'],
    [/dist[\\/]server\.mjs|server[\\/]index\.ts/i, '游戏服务'],
    [/adb\.exe/i, 'adb'],
  ];
  for (const [pattern, label] of known) if (pattern.test(commandLine)) return label;
  // 各工具的 .cmd 会先 cd 进自己目录再 `node serve.mjs`，命令行里只剩裸文件名——认不出具体哪个工具，
  // 就用端口所属的 family 兜底（node 服务挂在项目端口上，基本就是那一档）。
  if (/\b(?:serve|server)\.mjs\b/i.test(commandLine)) return family || 'node 服务';
  return name || '未知进程';
}

/** 关一个进程：Windows 连子进程一起强制结束；别的平台发 SIGTERM。以「进程还在不在」为准——
 *  子进程可能已被上一课的树杀（taskkill /T）顺带带走，那时 taskkill 退出码非零但其实已经关了。 */
export async function killPid(exec, platform, pid) {
  if (platform === 'win32') await exec('taskkill.exe', ['/PID', String(pid), '/T', '/F']).catch(() => {});
  else { try { process.kill(pid); } catch { /* 可能已经没了 */ } }
  try { process.kill(pid, 0); return false; } catch { return true; }
}

/** 按筛选词挑端口：空＝全部；数字＝那个端口；否则按 family 名（可多个）。 */
export function selectPorts(filters = []) {
  const wanted = filters.map(String).filter(Boolean);
  if (!wanted.length) return [...PROJECT_PORTS];
  return PROJECT_PORTS.filter(entry => wanted.includes(String(entry.port)) || wanted.includes(entry.family));
}

/** 扫一遍登记表：每个端口占没占、谁占的、是什么。 */
export async function scan({ filters = [], exec = defaultExec } = {}) {
  const table = await findListeningTable(exec);
  const rows = [];
  for (const entry of selectPorts(filters)) {
    const pid = table.get(entry.port) ?? 0;
    let name = '';
    let occupant = '';
    if (pid) {
      const info = await processInfo(exec, pid).catch(() => null);
      name = info?.name ?? '';
      occupant = identifyOccupant(name, info?.commandLine ?? '', entry.family);
    }
    rows.push({ ...entry, used: Boolean(pid), pid, name, occupant });
  }
  return rows;
}

/** 关掉选中端口背后的进程（按 pid 去重，连子进程一起）。返回每个 pid 的结局。 */
export async function close({ filters = [], exec = defaultExec, platform = process.platform } = {}) {
  const rows = await scan({ filters, exec });
  const inUse = rows.filter(row => row.used);
  const unique = [...new Map(inUse.map(row => [row.pid, row])).values()];
  const results = [];
  for (const row of unique) {
    const ok = await killPid(exec, platform, row.pid);
    results.push({ pid: row.pid, ok, ports: inUse.filter(item => item.pid === row.pid).map(item => item.port), occupant: row.occupant });
  }
  return { rows, inUse, results };
}
