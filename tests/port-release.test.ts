import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { createServer as createHttp } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  answerIsYes, isForgeCommandLine, isNodeExecutable, parseBackendConfig, parseListeningPid, parseProcessRow,
  portIsFree, probeBackend, releaseBusyPort, type ExecResult, type FetchLike,
} from '../server/portRelease';

// 启动器腾端口（真人 2026-11-30）：判据、答复口径与「第三方一律不许误杀」这条线钉在这里。
// 端口占用与释放走真的 TCP 监听（起一台占住端口，关掉就是空了），只有系统工具
// （netstat / CIM / taskkill）与 HTTP 应答走注入的假货，免得单测真去结束别人的进程。

async function busyPort(): Promise<{ port: number; close: () => Promise<void> }> {
  const listener: Server = createServer();
  const sockets = new Set<Socket>();
  listener.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = (listener.address() as AddressInfo).port;
  const close = () => new Promise<void>(resolve => { listener.close(() => resolve()); for (const socket of sockets) socket.destroy(); });
  return { port, close };
}

/** 一份会应答的旧游戏服务：GET /api/config 给凭证，POST /api/quit 才执行 onQuit（真监听跟着关掉）。 */
function fakeService(port: number, onQuit: () => void, hostKey = 'abc123') {
  const calls: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    if (url.endsWith('/api/config')) {
      calls.push('config');
      return { ok: true, json: async () => ({ hostKey, networkListening: false, localPort: port, roomPort: port + 1, build: 'deadbeefcafe1234', version: '0.1.1-preview.17', protocol: 3, rules: 'oj-normal-3.30.1-forge-1' }) };
    }
    if (url.endsWith('/api/quit')) {
      calls.push('quit');
      if (init?.method !== 'POST' || init.headers?.['x-forge-key'] !== hostKey) return { ok: false, json: async () => ({ error: '本机操作凭证无效' }) };
      onQuit();
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: false, json: async () => ({}) };
  };
  return { fetch, calls };
}

/** 什么都不回、只把 PID 与进程名报给 netstat／CIM 的占用者；taskkill 记下参数。 */
function fakeSystemTools(stdout: { netstat: string; process: string }, killed: string[]) {
  return {
    killed,
    exec: async (file: string, args: string[]): Promise<ExecResult> => {
      if (file === 'netstat.exe') return { code: 0, stdout: stdout.netstat };
      if (file === 'powershell.exe') return { code: 0, stdout: stdout.process };
      if (file === 'taskkill.exe') { killed.push(args.join(' ')); return { code: 0, stdout: '' }; }
      throw new Error(`不该调用 ${file}`);
    },
  };
}

const instantSleep = async () => {};
const listenRow = (port: number, pid: number) => `  TCP    127.0.0.1:${port}    0.0.0.0:0              LISTENING       ${pid}\n  TCP    [::1]:${port}       [::]:0                 LISTENING       ${pid}\n`;

describe('port release identity checks (launcher port handoff)', () => {
  it('accepts only a config response that is unmistakably this game service', () => {
    const ours = { hostKey: 'k1', networkListening: true, localPort: 24566, roomPort: 24567, build: 'b1', version: '0.1.1-preview.17' };
    expect(parseBackendConfig(ours, 24566)).toEqual({ hostKey: 'k1', build: 'b1', version: '0.1.1-preview.17' });
    // 端口号对不上、凭证是空的、不是这套接口形状的一概不算本游戏服务。
    expect(parseBackendConfig({ ...ours, localPort: 24780 }, 24566)).toBeNull();
    expect(parseBackendConfig({ ...ours, hostKey: '  ' }, 24566)).toBeNull();
    expect(parseBackendConfig({ ...ours, networkListening: 'yes' }, 24566)).toBeNull();
    expect(parseBackendConfig({ app: 'sfx-picker', catalogId: 'x' }, 24566)).toBeNull();
    expect(parseBackendConfig(null, 24566)).toBeNull();
    expect(parseBackendConfig([ours], 24566)).toBeNull();
    // 版本旧的实例没有 version 也算本游戏服务，只是少报一行版本。
    expect(parseBackendConfig({ hostKey: 'k1', networkListening: false, localPort: 24566, build: 'b1' }, 24566)?.version).toBeUndefined();
  });

  it('probes a real listener over HTTP with the default fetch', async () => {
    const foreign = createHttp((_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ app: 'sfx-picker' })); });
    await new Promise<void>(resolve => foreign.listen(0, '127.0.0.1', resolve));
    expect(await probeBackend((foreign.address() as AddressInfo).port)).toBeNull();
    await new Promise<void>(resolve => { foreign.close(() => resolve()); });

    let port = 0;
    const ours = createHttp((_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ hostKey: 'kk', networkListening: false, localPort: port, build: 'b1', version: 'v1' })); });
    await new Promise<void>(resolve => ours.listen(0, '127.0.0.1', resolve));
    port = (ours.address() as AddressInfo).port;
    expect(await probeBackend(port)).toEqual({ hostKey: 'kk', build: 'b1', version: 'v1' });
    await new Promise<void>(resolve => { ours.close(() => resolve()); });
    // 端口空着／不是 HTTP：都只是认不出，不抛。
    expect(await probeBackend(port)).toBeNull();
  });

  it('recognises only this game backend in a silent listener command line', () => {
    expect(isForgeCommandLine('"D:\\游戏包\\runtime\\node.exe" "D:\\游戏包\\dist\\server.mjs" --open-browser')).toBe(true);
    expect(isForgeCommandLine('"C:\\Program Files\\nodejs\\node.exe" dist/server.mjs')).toBe(true);
    expect(isForgeCommandLine('node D:\\repo\\server\\index.ts --dev')).toBe(true);
    // 别的 mjs／别的入口不算，免得把邻居项目的 node 服务当成自家旧实例结束掉。
    expect(isForgeCommandLine('node D:\\other\\server.mjs')).toBe(false);
    expect(isForgeCommandLine('node D:\\other\\dist\\server-worker.mjs')).toBe(false);
    expect(isForgeCommandLine('C:\\Windows\\System32\\notepad.exe')).toBe(false);
    expect(isNodeExecutable('node.exe') && isNodeExecutable('NODE')).toBe(true);
    expect(isNodeExecutable('notepad.exe') || isNodeExecutable('node-windows.exe')).toBe(false);
  });

  it('treats only an explicit yes as consent, reading the accepted answers from the dictionary', () => {
    for (const answer of ['y', 'Y', ' yes ', '是', '好']) expect(answerIsYes(answer)).toBe(true);
    for (const answer of ['', '   ', 'n', 'N', '不', '随便']) expect(answerIsYes(answer)).toBe(false);
  });

  it('reads the listening PID and the process row out of the Windows tool output', () => {
    const text = `Active Connections\n\n  Proto  Local Address          Foreign Address        State           PID\n${listenRow(24566, 38344)}  TCP    127.0.0.1:24567    127.0.0.1:52110        ESTABLISHED     38344\n  TCP    127.0.0.1:52110    127.0.0.1:24566        TIME_WAIT       0\n`;
    expect(parseListeningPid(text, 24566)).toBe(38344);
    expect(parseListeningPid(text, 24567)).toBe(0); // ESTABLISHED／TIME_WAIT 那两行都不算占用
    expect(parseListeningPid('', 24566)).toBe(0);
    const row = parseProcessRow('node.exe\nCMD:"D:\\repo\\runtime\\node.exe" "D:\\repo\\dist\\server.mjs" --open-browser\n');
    expect(row?.name).toBe('node.exe');
    expect(isForgeCommandLine(row!.commandLine)).toBe(true);
    expect(parseProcessRow('notepad.exe\nCMD:null\n')).toEqual({ name: 'notepad.exe', commandLine: '' });
    expect(parseProcessRow('')).toBeNull(); // 进程已经没了就没有输出
  });

  it('reports a port as free only once nothing is accepting on it', async () => {
    const { port, close } = await busyPort();
    expect(await portIsFree(port)).toBe(false);
    await close();
    expect(await portIsFree(port)).toBe(true);
  });
});

describe('port release flow (launcher port handoff)', () => {
  it('asks, lets the old service save first, and frees the port without touching system tools', async () => {
    const { port, close } = await busyPort();
    const service = fakeService(port, () => { void close(); });
    const execSeen: string[] = [];
    const lines: string[] = [];
    let question = '';
    const outcome = await releaseBusyPort({
      port, interactive: true, platform: 'win32', selfPid: 1, fetchImpl: service.fetch,
      exec: async file => { execSeen.push(file); return { code: 0, stdout: '' }; },
      ask: async text => { question = text; return true; },
      log: line => lines.push(line), sleep: instantSleep,
    });
    expect(outcome).toBe('released');
    expect(service.calls).toEqual(['config', 'quit']);
    expect(execSeen).toEqual([]); // 会应答的旧实例用不着 netstat／CIM／taskkill
    expect(question).toContain('输入 Y 后回车');
    expect(question).toContain('会自动保存本机内容与房间进度');
    const log = lines.join('\n');
    expect(log).toContain('deadbeefcafe1234');
    expect(log).toContain('0.1.1-preview.17');
    expect(lines.at(-1)).toContain('已腾出');
    await close();
  });

  it('does nothing when the player declines, when the window cannot answer, and when there is no listener', async () => {
    const { port, close } = await busyPort();
    const service = fakeService(port, () => { void close(); });
    let asked = 0;
    const declined = await releaseBusyPort({
      port, interactive: true, platform: 'win32', selfPid: 1, fetchImpl: service.fetch,
      exec: async () => ({ code: 0, stdout: '' }), ask: async () => { asked++; return false; }, log: () => {}, sleep: instantSleep,
    });
    expect(declined).toBe('declined');
    expect(asked).toBe(1);
    expect(service.calls).toEqual(['config']); // 没问过就不该碰 /api/quit
    expect(await portIsFree(port)).toBe(false);

    // 非交互窗口（e2e、脚本化启动）：一个字都不改，照今天的写法报错退出。
    const quiet = await releaseBusyPort({ port, platform: 'win32', selfPid: 1, fetchImpl: fakeService(port, () => {}).fetch, exec: async () => ({ code: 0, stdout: '' }), sleep: instantSleep });
    expect(quiet).toBe('not-interactive');

    // 端口上查不到监听进程（刚关掉、或权限读不到）→ 不动手也不提问。
    const gone = await releaseBusyPort({
      port, interactive: true, platform: 'win32', selfPid: 1, fetchImpl: async () => { throw new Error('connect ECONNREFUSED'); },
      exec: async () => ({ code: 0, stdout: '  TCP    127.0.0.1:1    0.0.0.0:0              LISTENING       7\n' }),
      ask: async () => { throw new Error('不该提问'); }, log: () => {}, sleep: instantSleep,
    });
    expect(gone).toBe('no-listener');
    await close();
  });

  it('leaves a third-party listener alone and says who holds the port', async () => {
    const { port, close } = await busyPort();
    const tools = fakeSystemTools({ netstat: listenRow(port, 4321), process: 'notepad.exe\nCMD:"C:\\Windows\\System32\\notepad.exe"\n' }, []);
    const lines: string[] = [];
    const outcome = await releaseBusyPort({
      port, interactive: true, platform: 'win32', selfPid: 1,
      fetchImpl: async () => { throw new Error('socket hang up'); }, exec: tools.exec,
      ask: async () => { throw new Error('第三方占用不该提问'); }, log: line => lines.push(line), sleep: instantSleep,
    });
    expect(outcome).toBe('third-party');
    expect(tools.killed).toEqual([]);
    expect(await portIsFree(port)).toBe(false); // 第三方那台照旧活着
    const log = lines.join('\n');
    expect(log).toContain('notepad.exe');
    expect(log).toContain('不会替你结束它');
    await close();
  });

  it('force ends a silent game backend by PID after consent, and only that process', async () => {
    const { port, close } = await busyPort();
    const tools = fakeSystemTools({ netstat: listenRow(port, 4242), process: 'node.exe\nCMD:"D:\\旧包\\runtime\\node.exe" "D:\\旧包\\dist\\server.mjs" --open-browser\n' }, []);
    const lines: string[] = [];
    const outcome = await releaseBusyPort({
      port, interactive: true, platform: 'win32', selfPid: 1,
      fetchImpl: async () => { throw new Error('socket hang up'); },
      exec: async (file, args) => {
        if (file !== 'taskkill.exe') return tools.exec(file, args);
        tools.killed.push(args.join(' '));
        await close(); // 真把这台占端口的关掉
        return { code: 0, stdout: '' };
      },
      ask: async () => true, log: line => lines.push(line), sleep: instantSleep,
    });
    expect(outcome).toBe('released');
    expect(tools.killed).toEqual(['/PID 4242 /T /F']);
    expect(lines.join('\n')).toContain('命令行指向本游戏');
    expect(await portIsFree(port)).toBe(true);
  });

  it('falls back from a graceful stop to a forced end when the old service never lets go', async () => {
    const { port, close } = await busyPort();
    // /api/quit 答应了但端口还占着（存档卡住）→ 再查一次占用者并按 PID 强制结束。
    const service = fakeService(port, () => {});
    const killed: string[] = [];
    const lines: string[] = [];
    let free = false;
    const outcome = await releaseBusyPort({
      port, auto: true, platform: 'win32', selfPid: 1, quitWaitMs: 60, killWaitMs: 60,
      fetchImpl: service.fetch,
      exec: async (file, args) => {
        if (file === 'netstat.exe') return { code: 0, stdout: listenRow(port, 99) };
        if (file === 'taskkill.exe') { killed.push(args.join(' ')); free = true; return { code: 0, stdout: '' }; }
        return { code: 0, stdout: '' };
      },
      isPortFree: async () => free, log: line => lines.push(line), sleep: instantSleep,
    });
    expect(outcome).toBe('released');
    expect(killed).toEqual(['/PID 99 /T /F']);
    expect(lines.join('\n')).toContain('旧实例没有回话，改为结束进程 99');
    // --replace-running 只跳过提问，判据一字未变（还是走凭证那条）。
    expect(service.calls).toEqual(['config', 'quit']);
    await close();
  });

  it('never targets its own PID and gives up where the Windows tooling is missing', async () => {
    const { port, close } = await busyPort();
    const own = await releaseBusyPort({
      port, interactive: true, platform: 'win32', selfPid: 7,
      fetchImpl: async () => { throw new Error('socket hang up'); },
      exec: async () => ({ code: 0, stdout: listenRow(port, 7) }),
      ask: async () => { throw new Error('自己的进程不该提问'); }, log: () => {}, sleep: instantSleep,
    });
    expect(own).toBe('no-listener');
    const linux = await releaseBusyPort({
      port, interactive: true, platform: 'linux', selfPid: 1,
      fetchImpl: async () => { throw new Error('socket hang up'); },
      exec: async () => { throw new Error('非 Windows 不该调用系统工具'); },
      ask: async () => { throw new Error('认不出占用者不该提问'); }, log: () => {}, sleep: instantSleep,
    });
    expect(linux).toBe('unsupported');
    await close();
  });
});
