import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('release/OrangeCustom-0.1.0-win-x64');
mkdirSync('.cache', { recursive: true });
const child=spawn(resolve(root,'runtime/node.exe'),['dist/server.mjs'],{cwd:root,windowsHide:true,env:{...process.env,PATH:'',FORGE_PORT:'24766',FORGE_ROOM_PORT:'24767',FORGE_DATA_DIR:mkdtempSync(resolve('.cache/package-smoke-'))},stdio:['ignore','pipe','pipe']});
let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
function launcherCode(port, { stop = false } = {}) {
  return new Promise((resolveCode, reject) => {
    const shell = resolve(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const launcher = spawn(stop ? 'cmd.exe' : shell, stop
      ? ['/d', '/c', 'call', '停止游戏.cmd']
      : ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/start-game.ps1', '-NoBrowser'],
      { cwd: root, windowsHide: true, env: { ...process.env, FORGE_PORT: String(port) }, stdio: 'ignore' });
    launcher.once('error', reject);
    launcher.once('exit', resolveCode);
  });
}
try{
  let config;
  for(let i=0;i<50;i++){try{config=await fetch('http://127.0.0.1:24766/api/config').then(r=>r.json());break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.ok(config?.hostKey,output);
  assert.equal(config.build, readFileSync(resolve(root, 'dist/build-id.txt'), 'utf8').trim());
  assert.equal(await launcherCode(24766), 0);
  const oldServer = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/api/quit' && req.method === 'POST' && req.headers['x-forge-key'] === 'old-test') {
      res.end(JSON.stringify({ ok: true }));
      oldServer.close();
      return;
    }
    res.end(JSON.stringify({ hostKey: 'old-test', build: 'old-build', localPort: oldServer.address().port, rules: 'old-rules' }));
  });
  await new Promise(resolveListen => oldServer.listen(0, '127.0.0.1', resolveListen));
  try {
    const oldPort = oldServer.address().port;
    assert.equal(await launcherCode(oldPort), 2);
    assert.equal(await launcherCode(oldPort, { stop: true }), 0);
    assert.equal(oldServer.listening, false);
  }
  finally { oldServer.close(); }
  const page=await fetch('http://127.0.0.1:24766/').then(r=>r.text());assert.match(page,/Orange Custom/);
  const pack=await fetch('http://127.0.0.1:24766/api/library').then(r=>r.json());assert.equal(pack.definitions.length,10);
  const media=await fetch('http://127.0.0.1:24766/blockly-media/sprites.svg');assert.equal(media.status,200);assert.match(await media.text(),/<svg/);
  const denied=await fetch('http://127.0.0.1:24766/api/library',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
  const literal = value => ({ op: 'literal', value });
  const sample = pack.definitions.find(definition => definition.id === 'seed-rest');
  const consume = { op: 'consumeReserve', target: { op: 'context', key: 'self' }, reserveId: 'seed-brave-reserve', mode: 'layers', amount: literal(1) };
  const branch = body => ({ op: 'if', condition: literal(true), then: body, else: [] });
  const saved = await fetch('http://127.0.0.1:24766/api/library', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forge-Key': config.hostKey },
    body: JSON.stringify({ ...pack, definitions: [{ ...sample, id: 'smoke-consume', scripts: [
      ...sample.scripts, { event: 'onPlay', body: [branch([branch([consume])])] },
    ] }] }),
  });
  assert.equal(saved.status, 200, await saved.text());
  const host=await fetch('http://127.0.0.1:24766/api/host',{method:'POST',headers:{'X-Forge-Key':config.hostKey}});assert.equal(host.status,200);
  const health=await fetch('http://127.0.0.1:24767/health').then(r=>r.json());assert.equal(health.service,'Orange Custom room server');
  const guestPage=await fetch('http://127.0.0.1:24767/join');assert.equal(guestPage.status,200);assert.match(await guestPage.text(),/assets\/guest-/);
  assert.equal((await fetch('http://127.0.0.1:24767/api/config')).status,404);
  assert.equal(await launcherCode(24766, { stop: true }), 0);
  await new Promise((resolve,reject)=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(()=>reject(new Error('packaged service did not exit')),5000).unref();});
  console.log('独立运行包验证通过：PATH 为空，使用包内 node.exe 启动；网页、内容、离线图标、房主端口、权限与退出均正常。');
}catch(error){child.kill();throw error;}
