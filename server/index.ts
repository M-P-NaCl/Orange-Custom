import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { startGameService } from './service';
import { answerIsYes, releaseBusyPort } from './portRelease';
import { t } from '../src/shared/text';

const replaceFlag = process.argv.includes('--replace-running=ask') ? 'ask' : process.argv.includes('--replace-running') ? 'auto' : (process.env.FORGE_REPLACE_RUNNING ?? '').trim().toLowerCase();
async function ask(question: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return answerIsYes(await new Promise<string>(done => rl.question(question + '\n', done))); }
  finally { rl.close(); process.stdin.pause(); }
}
try {
  const service = await startGameService({ dev: process.argv.includes('--dev'), onQuit: () => process.exit(0),
    onPortBusy: async port => await releaseBusyPort({ port, auto: ['auto', '1', 'true', 'yes'].includes(replaceFlag), interactive: !!process.stdin.isTTY || replaceFlag === 'ask', ask, log: line => console.log(line) }) === 'released',
  });
  console.log([t('server.console.banner_title'), t('server.console.banner_address', { address: service.address }), t('server.console.banner_room_port', { port: service.roomPort }), t('server.console.banner_data_dir', { path: resolve(process.env.FORGE_DATA_DIR ?? 'data') }), t('server.console.banner_exit')].join('\n'));
  if (process.platform === 'win32' && process.argv.includes('--open-browser') && process.env.FORGE_NO_BROWSER !== '1') {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', service.address], { windowsHide: true }, error => { if (error) console.error(t('server.http.browser_blocked', { address: service.address })); }).unref();
  }
  const quit = () => { void service.stop().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); }); };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, quit);
} catch (error) {
  console.error(t('server.console.startup_failed_prefix'), (error as Error).message);
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') console.error(t('server.http.port_busy', { port: Number(process.env.FORGE_PORT ?? 24566) }));
  process.exitCode = 1;
}
