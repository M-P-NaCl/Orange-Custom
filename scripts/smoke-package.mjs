import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const root=resolve(process.argv[2] ?? `release/OrangeCustom-${version}-win-x64`);
mkdirSync('.cache', { recursive: true });
assert.equal(existsSync(resolve(root, '停止游戏.cmd')), false);
const cmd = process.env.ComSpec ?? resolve(process.env.SystemRoot ?? 'C:/Windows', 'System32/cmd.exe');
// 当前 Windows 构建里 cmd 的裸名解析不再认「当前目录里的批处理」（PATH 空满都一样），`call X.cmd` 报
// 「不是内部或外部命令」；加 `.\` 前缀走路径限定查找即可。冒烟口径不变：空 PATH、包内 node.exe 启动。
const child=spawn(cmd,['/d','/c','call','.\\启动游戏.cmd'],{cwd:root,windowsHide:true,env:{...process.env,PATH:'',FORGE_NO_BROWSER:'1',FORGE_PORT:'24766',FORGE_ROOM_PORT:'24767',FORGE_DATA_DIR:mkdtempSync(resolve('.cache/package-smoke-'))},stdio:['ignore','pipe','pipe']});
let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
try{
  let config;
  for(let i=0;i<50;i++){try{config=await fetch('http://127.0.0.1:24766/api/config').then(r=>r.json());break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.ok(config?.hostKey,output);
  assert.equal(config.build, readFileSync(resolve(root, 'dist/build-id.txt'), 'utf8').trim());
  assert.equal(child.exitCode, null);
  const page=await fetch('http://127.0.0.1:24766/').then(r=>r.text());assert.match(page,/Orange Custom/);
  // DEV-205 在示例内容里加了一张起步卡（seed-starter），内置定义从 10 件变成 11 件；
  // 这条仍钉「干净新装的内置库就是当前示例内容那一份」，不裁覆盖。
  const pack=await fetch('http://127.0.0.1:24766/api/library').then(r=>r.json());assert.equal(pack.definitions.length,11);
  const denied=await fetch('http://127.0.0.1:24766/api/library',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
  const sample = pack.definitions.find(definition => definition.id === 'seed-rest');
  // 修改原生节点图：接上消耗储备与二次治疗，保存后必须从图重建脚本。
  const graph = structuredClone(sample.effectGraph);
  const eventGraph = graph.graphs[0];
  const entry = eventGraph.nodes.find(node => node.type === 'entry');
  const first = eventGraph.nodes.find(node => node.type === 'action:heal');
  const consume = { id: 'smoke-consume-node', type: 'action:consumeReserve', position: { x: first.position.x, y: first.position.y + 150 }, values: { definition: { $ref: 'reserveDefinition', id: 'seed-brave-reserve' }, amount: 1 }, config: { mode: 'layers' } };
  const second = { id: 'smoke-heal-node', type: 'action:heal', position: { x: first.position.x, y: first.position.y + 300 }, values: { amount: 1 }, config: {} };
  eventGraph.nodes.push(consume, second);
  eventGraph.edges.push(
    { id: 'smoke-edge-exec-1', source: first.id, sourcePort: 'next', target: consume.id, targetPort: 'in', kind: 'exec' },
    { id: 'smoke-edge-data-1', source: entry.id, sourcePort: 'self', target: consume.id, targetPort: 'target', kind: 'data' },
    { id: 'smoke-edge-exec-2', source: consume.id, sourcePort: 'next', target: second.id, targetPort: 'in', kind: 'exec' },
    { id: 'smoke-edge-data-2', source: entry.id, sourcePort: 'self', target: second.id, targetPort: 'target', kind: 'data' },
  );
  const saved = await fetch('http://127.0.0.1:24766/api/library', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forge-Key': config.hostKey },
    body: JSON.stringify({ ...pack, definitions: pack.definitions.map(definition => definition === sample
      ? { ...sample, id: 'smoke-graph-roundtrip', effectGraph: graph, scripts: [] }
      : definition) }),
  });
  assert.equal(saved.status, 200, await saved.text());
  const stored = await fetch('http://127.0.0.1:24766/api/library').then(r => r.json());
  const roundtrip = stored.definitions.find(definition => definition.id === 'smoke-graph-roundtrip');
  assert.ok(roundtrip?.effectGraph.graphs[0].nodes.some(node => node.id === 'smoke-consume-node' && node.values.definition.id === 'seed-brave-reserve'), 'saved effect graph lost the added node');
  const script = roundtrip?.scripts?.find(entry => entry.event === 'onPlay');
  assert.ok(script, 'no onPlay script was rebuilt from the saved graph');
  assert.deepEqual(script.body, [{ op: 'graph', graphId: roundtrip.effectGraph.graphs[0].id, id: roundtrip.effectGraph.graphs[0].id }]);
  const host=await fetch('http://127.0.0.1:24766/api/host',{method:'POST',headers:{'X-Forge-Key':config.hostKey}});assert.equal(host.status,200);
  const health=await fetch('http://127.0.0.1:24767/health').then(r=>r.json());assert.equal(health.service,'Orange Custom room server');
  const guestPage=await fetch('http://127.0.0.1:24767/join');assert.equal(guestPage.status,200);assert.match(await guestPage.text(),/assets\/guest-/);
  const soundCredits = JSON.parse(readFileSync(resolve(root, 'dist/client/sfx/credits.json'), 'utf8'));
  for (const asset of soundCredits.assets) {
    for (const port of [24766, 24767]) {
      const audio = await fetch(`http://127.0.0.1:${port}/sfx/${asset.file}`);
      assert.equal(audio.status, 200);
      assert.equal(audio.headers.get('content-type'), 'audio/ogg');
      assert.deepEqual(Buffer.from(await audio.arrayBuffer()), readFileSync(resolve(root, 'dist/client/sfx', asset.file)));
    }
  }
  assert.equal((await fetch('http://127.0.0.1:24767/api/config')).status,404);
  const quit = await fetch('http://127.0.0.1:24766/api/quit', { method: 'POST', headers: { 'X-Forge-Key': config.hostKey } });
  assert.equal(quit.status, 200);
  await new Promise((resolve,reject)=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(()=>reject(new Error('packaged service did not exit')),5000).unref();});
  assert.equal(child.exitCode, 0);
  console.log('独立运行包验证通过：PATH 为空，使用包内 node.exe 启动；网页、内容、离线图标、房主端口、权限与退出均正常。');
}catch(error){
  // 失败路径同样要终止整棵进程树，否则包内 node.exe 会残留并占用 24766/24767。
  const killer = spawn(cmd, ['/d', '/c', 'taskkill', '/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  await new Promise(done => killer.once('exit', done));
  throw error;
}
