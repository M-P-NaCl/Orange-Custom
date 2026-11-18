import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';

// Stage only inside .cache: never overwrite an existing release ZIP or user data.
mkdirSync('.cache', { recursive: true });
const stage = mkdtempSync(resolve('.cache/photon-package-'));
cpSync('dist', join(stage, 'dist'), { recursive: true });
cpSync('node_modules/ws', join(stage, 'node_modules/ws'), { recursive: true });
cpSync('node_modules/@photonengine/realtime-core', join(stage, 'node_modules/@photonengine/realtime-core'), { recursive: true });
mkdirSync(join(stage, 'runtime'), { recursive: true });
cpSync(process.execPath, join(stage, 'runtime/node.exe'));
const executable = join(stage, 'runtime/node.exe');
const env = { ...process.env, PATH: '', FORGE_NO_BROWSER: '1', FORGE_DATA_DIR: join(stage, 'data'), FORGE_PHOTON_APP_ID: '' };
async function run(args, extra = {}) {
  const child = spawn(executable, args, { cwd: stage, env: { ...env, ...extra }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', data => output += data); child.stderr.on('data', data => output += data);
  return { child, output: () => output };
}
const module = await run(['--input-type=module', '-e', "import {createRealtimeClient,getVersion} from '@photonengine/realtime-core'; const client=await createRealtimeClient({appId:'11111111-1111-4111-8111-111111111111',appVersion:'offline-package'}); console.log((await getVersion()).native);client.dispose();"]);
await new Promise((resolve, reject) => { module.child.once('error', reject); module.child.once('exit', code => code === 0 ? resolve() : reject(new Error(module.output()))); });
assert.match(module.output(), /6\.0\.2/);
const probe = createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
const server = await run(['dist/server.mjs'], { FORGE_PORT: String(port) });
try {
  let config;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { config = await fetch(`http://127.0.0.1:${port}/api/config`).then(r => r.json()); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.ok(config?.hostKey, server.output());
  assert.equal(config.build, readFileSync('dist/build-id.txt', 'utf8').trim());
  const state = await fetch(`http://127.0.0.1:${port}/api/photon`).then(r => r.json());
  assert.equal(state.phase, 'idle'); assert.equal(state.config.appId, '');
  const denied = await fetch(`http://127.0.0.1:${port}/api/photon`, { method: 'POST', body: '{}' }); assert.equal(denied.status, 403);
  await fetch(`http://127.0.0.1:${port}/api/quit`, { method: 'POST', headers: { 'X-Forge-Key': config.hostKey } });
  console.log(`Photon package offline smoke passed: ${stage}`);
} finally { if (server.child.exitCode === null) server.child.kill(); }
