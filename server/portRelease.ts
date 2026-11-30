/**
 * 启动器腾端口（真人 2026-11-30）：本机网页端口被占时，先确认占着它的是不是 Orange Custom 的另一份游戏服务，
 * 是就在命令行窗口里问一句，确认后结束旧实例、腾出端口再启动；不是就只报是谁占的，一律不动手。
 *
 * 两条判据（顺序走，前一条够用就不碰系统工具）：
 *  ① HTTP：`GET /api/config` 应答里 `hostKey` 有值、`localPort` 就是这一台、`networkListening` 是布尔
 *     → 本游戏服务（可能来自另一份游戏包，构建号与版本照实显示）。结束走 `POST /api/quit`，
 *     服务端会先 `manager.save()` 再退出，所以进度不会丢。
 *  ② 端口上没人应答（旧实例假死，或版本太老读不到凭证）：用 `netstat -ano` 反查监听这一端的进程 PID，
 *     再用 `Get-CimInstance Win32_Process` 读进程名与命令行，只有「node 且命令行里是本游戏的
 *     `dist\server.mjs`／`server\index.ts`」才算本游戏服务，确认后 `taskkill /F` 结束。
 *     认不出是游戏服务的第三方程序（浏览器、别的服务器）不结束。
 *
 * 只在真有一个本机游戏服务（或命令行认得出的 node 进程）时才动端口：第三方占用、非交互窗口、
 * 玩家答「不结束」这三种情况都保持今天的写法——报错退出，不猜。
 * 脚本化场景（无人值守重启）可加 `--replace-running` 或 `FORGE_REPLACE_RUNNING=auto` 跳过提问，判据不变；
 * `--replace-running=ask`／`FORGE_REPLACE_RUNNING=ask` 连没有控制台的窗口也照问（自动化核对启动器时用）。
 */
import { execFile } from 'node:child_process';
import { createConnection } from 'node:net';
import { t } from '../src/shared/text';

/** 探测与等待的额度：优雅停止要留出存档时间，强制结束后只需等监听套接字回收。 */
const PROBE_TIMEOUT_MS = 1200, QUIT_TIMEOUT_MS = 3000, QUIT_WAIT_MS = 8000, KILL_WAIT_MS = 5000, POLL_MS = 200, CONNECT_TIMEOUT_MS = 300, EXEC_TIMEOUT_MS = 8000;

/** 已确认是本游戏服务的旧实例：结束它需要的凭证与给人看的标识。 */
export interface BackendInfo { hostKey: string; build?: string; version?: string }
/** 一次腾端口的结局。除 `released` 之外都没有改动别人的端口。 */
export type PortReleaseOutcome = 'released' | 'declined' | 'not-interactive' | 'third-party' | 'no-listener' | 'still-busy' | 'unsupported';

export interface ExecResult { code: number; stdout: string }
export type ExecLike = (file: string, args: string[]) => Promise<ExecResult>;
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface PortReleaseOptions {
  port: number;
  /** `--replace-running`：确认后不再提问（判据与流程一字不变）。 */
  auto?: boolean;
  /** 标准输入是不是可输入的命令行窗口；不是就不提问。 */
  interactive?: boolean;
  platform?: NodeJS.Platform;
  selfPid?: number;
  fetchImpl?: FetchLike;
  exec?: ExecLike;
  isPortFree?: (port: number) => Promise<boolean>;
  ask?: (question: string) => Promise<boolean>;
  log?: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  /** 两条等待额度（单测把假死那条压到几十毫秒，真机仍用下面的默认值）。 */
  quitWaitMs?: number;
  killWaitMs?: number;
}

/** `GET /api/config` 的形状闸门：三条都对才算本游戏服务，缺一条就当别人占的端口。 */
export function parseBackendConfig(value: unknown, port: number): BackendInfo | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const config = value as Record<string, unknown>;
  const hostKey = typeof config.hostKey === 'string' ? config.hostKey.trim() : '';
  if (!hostKey || Number(config.localPort) !== port || typeof config.networkListening !== 'boolean') return null;
  const text = (key: string) => (typeof config[key] === 'string' && config[key] !== '' ? (config[key] as string) : undefined);
  return { hostKey, build: text('build'), version: text('version') };
}

/** 旧实例的命令行里有没有本游戏的入口（安装目录可以是另一份游戏包，所以只认文件名那一截）。 */
export function isForgeCommandLine(commandLine: string): boolean {
  return /(?:^|[\s"'])(?:"?[^\s"']*?[\\/])?(?:dist[\\/]server\.mjs|server[\\/]index\.ts)(?=$|[\s"'])/i.test(commandLine);
}

export function isNodeExecutable(name: string): boolean { return /^node(?:\.exe)?$/i.test(name.trim()); }

/** 玩家回答的判定：只有明确说要才动手（直接回车、N、别的输入都算不结束）。候选答复走词条，不在代码里写死中文。 */
export function answerIsYes(answer: string, accepted: readonly string[] = t('server.port.yes_answers').split(',')): boolean {
  const value = answer.trim().toLowerCase();
  return value !== '' && accepted.includes(value);
}

/** `netstat -ano` 里监听这一端口的进程号（五列：协议／本机地址／远端地址／状态／PID）；没有则 0。 */
export function parseListeningPid(text: string, port: number): number {
  const suffix = `:${port}`;
  for (const line of text.split(/\r?\n/)) {
    const columns = line.trim().split(/\s+/);
    if (columns.length < 5 || !/^tcp$/i.test(columns[0]) || !/^listening/i.test(columns[3])) continue;
    if (!columns[1].toLowerCase().endsWith(suffix)) continue;
    const pid = Number(columns[4]);
    if (Number.isInteger(pid) && pid > 0) return pid;
  }
  return 0;
}

/** PowerShell 那一行的回读（第一行进程名，`CMD:` 那行是命令行；进程已经没了就没有输出）。 */
export function parseProcessRow(text: string): { name: string; commandLine: string } | null {
  const lines = text.split(/\r?\n/).map(line => line.trim());
  const name = lines.find(line => line && !line.startsWith('CMD:'));
  if (!name) return null;
  const command = lines.find(line => line.startsWith('CMD:'));
  return { name, commandLine: command ? command.slice(4).replace(/^null$/i, '') : '' };
}

function defaultExec(file: string, args: string[]): Promise<ExecResult> {
  return new Promise(resolve => {
    execFile(file, args, { windowsHide: true, encoding: 'utf8', timeout: EXEC_TIMEOUT_MS }, (error, stdout) => {
      const code = error ? Number((error as { code?: unknown }).code ?? 1) : 0;
      resolve({ code: Number.isInteger(code) ? (code as number) : 1, stdout: typeof stdout === 'string' ? stdout : '' });
    });
  });
}

/** 端口通不通：连得上说明还在别人手里，连不上（拒连／超时）才算释放了。 */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    const finish = (free: boolean) => { socket.destroy(); resolve(free); };
    socket.setTimeout(CONNECT_TIMEOUT_MS);
    socket.once('connect', () => finish(false));
    socket.once('timeout', () => finish(true));
    socket.once('error', () => finish(true));
  });
}

export async function probeBackend(port: number, fetch: FetchLike = globalThis.fetch as unknown as FetchLike): Promise<BackendInfo | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/config`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    if (!response.ok) return null;
    return parseBackendConfig(await response.json(), port);
  } catch { return null; }
}

/** 请旧实例自己存档退出。返回假＝它不答应或者根本没回话。 */
export function requestQuit(port: number, hostKey: string, fetch: FetchLike = globalThis.fetch as unknown as FetchLike): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/api/quit`, { method: 'POST', headers: { 'x-forge-key': hostKey }, signal: AbortSignal.timeout(QUIT_TIMEOUT_MS) })
    .then(response => response.ok).catch(() => false);
}

function findListeningPid(exec: ExecLike, port: number): Promise<number> {
  return exec('netstat.exe', ['-ano']).then(result => parseListeningPid(result.stdout, port)).catch(() => 0);
}

function findProcessInfo(exec: ExecLike, pid: number): Promise<{ name: string; commandLine: string } | null> {
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$p=Get-CimInstance Win32_Process -Filter "ProcessId=${pid}";if($p){$p.Name;Write-Output ('CMD:'+$p.CommandLine)}`;
  return exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]).then(result => parseProcessRow(result.stdout)).catch(() => null);
}

function killProcess(exec: ExecLike, platform: NodeJS.Platform, pid: number): Promise<boolean> {
  if (platform === 'win32') return exec('taskkill.exe', ['/PID', String(pid), '/T', '/F']).then(result => result.code === 0).catch(() => false);
  try { process.kill(pid); return Promise.resolve(true); } catch { return Promise.resolve(false); }
}

async function waitUntilFree(isPortFree: (port: number) => Promise<boolean>, sleep: (ms: number) => Promise<void>, port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await isPortFree(port)) return true;
    if (Date.now() >= deadline) return false;
    await sleep(POLL_MS);
  }
}

/** 占用者的身份：`service`＝会应答的本游戏服务，`silent-service`＝命令行认得出是本游戏服务但不回话（假死或版本太老），`third-party`＝别的程序。 */
interface Occupant { kind: 'service' | 'silent-service' | 'third-party'; backend: BackendInfo | null; pid: number; name: string }

async function identify(options: Pick<PortReleaseOptions, 'port' | 'platform' | 'selfPid' | 'fetchImpl' | 'exec'>): Promise<Occupant | 'unsupported'> {
  const port = options.port;
  const platform = options.platform ?? process.platform;
  const selfPid = options.selfPid ?? process.pid;
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const backend = await probeBackend(port, fetchImpl);
  if (backend) return { kind: 'service', backend, pid: 0, name: '' };
  // 没人应答才去查进程；非 Windows 没有这套系统工具，认不出来就不动手。
  if (platform !== 'win32') return 'unsupported';
  const exec = options.exec ?? defaultExec;
  const pid = await findListeningPid(exec, port);
  if (!pid || pid === selfPid) return { kind: 'third-party', backend: null, pid: 0, name: '' };
  const info = await findProcessInfo(exec, pid);
  if (!info || !isNodeExecutable(info.name) || !isForgeCommandLine(info.commandLine)) return { kind: 'third-party', backend: null, pid, name: info?.name ?? '' };
  return { kind: 'silent-service', backend: null, pid, name: info.name };
}

/** 端口被占之后唯一该走的一步：查证 → 提问 → 结束 → 等端口空出来。调用方拿到 `released` 才可以重试监听。 */
export async function releaseBusyPort(options: PortReleaseOptions): Promise<PortReleaseOutcome> {
  const port = options.port;
  const platform = options.platform ?? process.platform;
  const selfPid = options.selfPid ?? process.pid;
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const exec = options.exec ?? defaultExec;
  const isPortFree = options.isPortFree ?? portIsFree;
  const sleep = options.sleep ?? (async (ms: number) => await new Promise<void>(resolve => setTimeout(resolve, ms)));
  const quitWaitMs = options.quitWaitMs ?? QUIT_WAIT_MS;
  const killWaitMs = options.killWaitMs ?? KILL_WAIT_MS;
  const log = options.log ?? (() => {});

  const occupant = await identify({ port, platform, selfPid, fetchImpl, exec });
  if (occupant === 'unsupported') { log(t('server.port.unsupported')); return 'unsupported'; }
  // `service` 那一支本来就没有 PID（不用查进程就能认出来），只有「查不到占用者」才算没监听。
  if (occupant.kind === 'third-party' && !occupant.pid) { log(t('server.port.no_listener', { port })); return 'no-listener'; }
  if (occupant.kind === 'third-party') {
    log(t('server.port.third_party', { port, name: occupant.name || `PID ${occupant.pid}`, pid: occupant.pid }));
    return 'third-party';
  }
  if (occupant.kind === 'silent-service') log(t('server.port.found_process', { port, name: occupant.name, pid: occupant.pid }));
  else {
    const { build, version } = occupant.backend!;
    log(build ? t('server.port.found_service', { port, build, version: version ? t('server.port.version_suffix', { version }) : '' }) : t('server.port.found_service_old', { port }));
  }

  if (!options.auto) {
    if (!options.interactive || !options.ask) { log(t('server.port.not_interactive')); return 'not-interactive'; }
    if (!await options.ask(t('server.port.ask', { impact: t('server.port.impact') }))) { log(t('server.port.declined')); return 'declined'; }
  }

  let pid = occupant.pid;
  if (occupant.kind === 'service') {
    // 先请它自己存档再退出，这条不丢进度；等不到端口空出来才退到强制结束进程。
    if (await requestQuit(port, occupant.backend!.hostKey, fetchImpl)) {
      log(t('server.port.quitting'));
      if (await waitUntilFree(isPortFree, sleep, port, quitWaitMs)) { log(t('server.port.released', { port })); return 'released'; }
    }
    pid = await findListeningPid(exec, port);
    if (pid && pid !== selfPid) log(t('server.port.force', { pid }));
  }
  if (pid && pid !== selfPid) {
    await killProcess(exec, platform, pid);
    if (await waitUntilFree(isPortFree, sleep, port, killWaitMs)) { log(t('server.port.released', { port })); return 'released'; }
  }
  log(t('server.port.still_busy', { port }));
  return 'still-busy';
}
