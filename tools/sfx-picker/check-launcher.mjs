// Actual Windows CMD checks, with isolated state and no browser windows.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

assert.equal(process.platform, 'win32', 'This check exercises Windows cmd.exe');
const here = path.dirname(fileURLToPath(import.meta.url));
const launcher = path.join(here, '启动工具.cmd');
const bytes = await readFile(launcher);
assert(bytes.every(byte => byte < 128), 'Keep the batch commands ASCII');
assert(!/(?<!\r)\n/.test(bytes.toString('ascii')), 'CMD must use CRLF');
const dataRoot = path.resolve(here, '../../.cache', `sfx-launcher-check-${randomUUID()}`, '含 空格');
await mkdir(dataRoot, { recursive: true });
const children = [];
const comspec = process.env.ComSpec ?? path.join(process.env.SystemRoot, 'System32', 'cmd.exe');
function launch(port, noNode = false) {
  const child = spawn(comspec, ['/d', '/c', 'call', launcher], {
    cwd: dataRoot, windowsHide: true,
    env: { ...process.env, PATH: noNode ? dataRoot : path.dirname(process.execPath), SFX_PICKER_PORT: String(port), SFX_PICKER_DATA_DIR: dataRoot, SFX_PICKER_NO_BROWSER: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.text = '';
  child.stdout.on('data', chunk => child.text += chunk.toString('utf8'));
  child.stderr.on('data', chunk => child.text += chunk.toString('utf8'));
  children.push(child);
  return child;
}
async function waitFor(child, predicate) {
  const until = Date.now() + 12000;
  while (!predicate()) {
    if (Date.now() > until || child.exitCode !== null) throw Error(`Unexpected CMD result (${child.exitCode}): ${child.text}`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}
async function ended(child) {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`CMD did not exit: ${child.text}`)), 10000);
    child.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
}
function terminateOwnedChild(child) {
  if (child.exitCode === null && Number.isInteger(child.pid) && child.pid > 0) {
    const result = spawnSync(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10000 });
    if (result.error) throw result.error;
  }
}
let other;
try {
  const running = launch(0);
  await waitFor(running, () => /http:\/\/127\.0\.0\.1:\d+/.test(running.text));
  const address = running.text.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const response = await fetch(`${address}/api/catalog`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).events.length, 30);
  assert.equal(running.exitCode, null, 'A new service must remain running');
  const repeated = launch(new URL(address).port);
  assert.equal(await ended(repeated), 0);
  assert(repeated.text.includes('已在运行'), repeated.text);
  assert.equal((await fetch(`${address}/api/catalog`)).status, 200, 'Closing a reused launcher must not stop the owner');
  const saved = await (await fetch(`${address}/api/selection`)).json();
  saved.volume = 0.37;
  assert.equal((await fetch(`${address}/api/selection`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved) })).status, 200);
  // Terminate only CMD, not its process tree: Windows may orphan Node this way.
  running.kill();
  await ended(running);
  const untilClosed = Date.now() + 8000;
  while (true) {
    try { await fetch(`${address}/api/catalog`, { signal: AbortSignal.timeout(500) }); }
    catch { break; }
    assert(Date.now() < untilClosed, 'The picker must stop when its owning CMD exits');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const reopened = launch(new URL(address).port);
  await waitFor(reopened, () => reopened.text.includes('关闭此命令行窗口'));
  assert.equal((await (await fetch(`${address}/api/selection`)).json()).volume, 0.37, 'Saved decisions survive shutdown/relaunch');
  const missing = launch(0, true);
  await waitFor(missing, () => missing.text.includes('Node.js was not found'));
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(missing.exitCode, null, 'Missing Node must pause instead of flashing closed');
  missing.stdin.write('\r\n');
  assert.equal(await ended(missing), 1);
  other = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end('{"unrelated":true}'); });
  await new Promise(resolve => other.listen(0, '127.0.0.1', resolve));
  const conflict = launch(other.address().port);
  await waitFor(conflict, () => conflict.text.includes('The SFX picker could not start'));
  assert.equal(conflict.exitCode, null, 'An unrelated port conflict must leave the error visible');
  conflict.stdin.write('\r\n');
  assert.equal(await ended(conflict), 1);
  console.log(JSON.stringify({ cases: ['start from a different Unicode working directory', 'reuse running picker without stopping owner', 'owner CMD exit stops backend and frees port', 'relaunch retains saved decisions', 'missing Node pauses', 'unrelated port conflict pauses'], asciiCRLF: true, realDecisionsUntouched: true, dataRoot }));
} finally {
  for (const child of children) terminateOwnedChild(child);
  if (other) { other.closeAllConnections(); await new Promise(resolve => other.close(resolve)); }
}
