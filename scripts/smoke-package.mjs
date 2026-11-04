import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('release/OrangeCustom-0.1.0-win-x64');
const child=spawn(resolve(root,'runtime/node.exe'),['dist/server.mjs'],{cwd:root,windowsHide:true,env:{...process.env,PATH:'',FORGE_PORT:'24766',FORGE_ROOM_PORT:'24767',FORGE_DATA_DIR:resolve('.cache/package-smoke')},stdio:['ignore','pipe','pipe']});
let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
try{
  let config;
  for(let i=0;i<50;i++){try{config=await fetch('http://127.0.0.1:24766/api/config').then(r=>r.json());break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.ok(config?.hostKey,output);
  const page=await fetch('http://127.0.0.1:24766/').then(r=>r.text());assert.match(page,/Orange Custom/);
  const pack=await fetch('http://127.0.0.1:24766/api/library').then(r=>r.json());assert.equal(pack.definitions.length,10);
  const media=await fetch('http://127.0.0.1:24766/blockly-media/sprites.svg');assert.equal(media.status,200);assert.match(await media.text(),/<svg/);
  const denied=await fetch('http://127.0.0.1:24766/api/library',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
  const host=await fetch('http://127.0.0.1:24766/api/host',{method:'POST',headers:{'X-Forge-Key':config.hostKey}});assert.equal(host.status,200);
  const health=await fetch('http://127.0.0.1:24767/health').then(r=>r.json());assert.equal(health.service,'Orange Custom room server');
  const guestPage=await fetch('http://127.0.0.1:24767/join');assert.equal(guestPage.status,200);assert.match(await guestPage.text(),/assets\/guest-/);
  assert.equal((await fetch('http://127.0.0.1:24767/api/config')).status,404);
  await fetch('http://127.0.0.1:24766/api/quit',{method:'POST',headers:{'X-Forge-Key':config.hostKey}});
  await new Promise((resolve,reject)=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(()=>reject(new Error('packaged service did not exit')),5000).unref();});
  console.log('独立运行包验证通过：PATH 为空，使用包内 node.exe 启动；网页、内容、离线图标、房主端口、权限与退出均正常。');
}catch(error){child.kill();throw error;}
