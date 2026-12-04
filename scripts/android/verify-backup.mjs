import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { expect } from '@playwright/test';
import { cache } from './common.mjs';
import { tapNative } from './native-ui.mjs';
export async function verifyBackup(page,browser,device){
  await page.evaluate(()=>localStorage.setItem('android-backup-sentinel','original'));
  await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('button',{name:'导出完整备份',exact:true}).click();
  const xml=await tapNative(device,node=>node.includes('text="保存文件"'),'backup save');
  const name=/text="(OrangeCustom-backup-\d+\.ojbackup)"/.exec(xml)?.[1];assert.ok(name,'Backup filename missing');
  await tapNative(device,node=>/text="(SAVE|保存)"/.test(node),'save document');
  const local=join(cache,'roundtrip.ojbackup');
  await expect.poll(()=>{try{device(['pull','/sdcard/Download/'+name,local]);return !!readFileSync(local).length;}catch{return false;}},{timeout:20000}).toBe(true);
  const archive=unzipSync(readFileSync(local));assert.ok(archive['rooms.json']);assert.ok(archive['host-key']);
  const saved=JSON.parse(Buffer.from(archive['browser.json']).toString());assert.equal(saved.local['android-backup-sentinel'],'original');
  await page.evaluate(async()=>{
    localStorage.setItem('android-backup-sentinel','changed');const config=await fetch('/api/config').then(response=>response.json()),pack=await fetch('/api/library').then(response=>response.json());
    const definition={...pack.definitions.find(item=>item.id==='seed-pocket'),id:'after-backup',name:'Created after backup'};
    const response=await fetch('/api/library',{method:'POST',headers:{'Content-Type':'application/json','X-Forge-Key':config.hostKey},body:JSON.stringify({format:'orange-forge',version:5,name:'after backup',definitions:[definition]})});if(!response.ok)throw new Error('Could not prepare restore check');
  });
  // Keep Playwright from automatically dismissing the native WebView confirmation.
  page.once('dialog',()=>{});
  await page.getByText('恢复完整备份',{exact:true}).click();await tapNative(device,node=>node.includes(`text="${name}"`)||node.includes(`content-desc="${name}`),'backup file');
  await tapNative(device,node=>node.includes('resource-id="android:id/button1"')&&node.includes('package="io.orangecustom.game.test"'),'confirm restore');
  let restored;
  await expect.poll(()=>{restored=browser.contexts()[0].pages().find(candidate=>candidate!==page&&!candidate.isClosed()&&candidate.url().startsWith('http://127.0.0.1:24566'));return !!restored;},{timeout:45000}).toBe(true);
  await restored.waitForLoadState('domcontentloaded');assert.equal(await restored.evaluate(()=>localStorage.getItem('android-backup-sentinel')),'original');
  const library=await restored.evaluate(()=>fetch('/api/library').then(response=>response.json()));assert.ok(!library.definitions.some(item=>item.id==='after-backup'));
  const drafts=await restored.evaluate(()=>new Promise((done,reject)=>{const request=indexedDB.open('orange-forge-drafts',1);request.onsuccess=()=>{const db=request.result;const get=db.transaction('drafts').objectStore('drafts').getAll();get.onsuccess=()=>{db.close();done(get.result);};get.onerror=()=>reject(get.error);};request.onerror=()=>reject(request.error);}));
  assert.deepEqual(drafts,saved.databases.find(item=>item.name==='orange-forge-drafts').rows.map(row=>row.value));
  return restored;
}
