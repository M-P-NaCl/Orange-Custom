import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cache } from './common.mjs';

export async function verifyNativeFiles(page,device,stem) {
  const name=stem+'.ojgraph';
  async function tap(match,label) {
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){
      device(['shell','uiautomator','dump','/sdcard/orange-window.xml']);
      const xml=device(['shell','cat','/sdcard/orange-window.xml']);writeFileSync(join(cache,'file-picker.xml'),xml);
      const node=[...xml.matchAll(/<node\b[^>]*>/g)].map(value=>value[0]).find(match);
      if(node){const bounds=/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);if(bounds){device(['shell','input','tap',String(Math.floor((Number(bounds[1])+Number(bounds[3]))/2)),String(Math.floor((Number(bounds[2])+Number(bounds[4]))/2))]);return;}}
      await new Promise(done=>setTimeout(done,400));
    }
    throw new Error('Native file picker control missing: '+label);
  }
  await page.getByRole('button',{name:'导出/保存子图',exact:true}).click();
  await page.getByRole('dialog',{name:'导出/保存子图'}).getByRole('button',{name:'导出整页快照',exact:true}).click();
  await tap(node=>node.includes('text="保存文件"'),'save file');
  await tap(node=>/resource-id="[^"]*:id\/action_menu_save"/.test(node)||/text="(SAVE|保存)"/.test(node),'document save');
  let payload;
  await expect.poll(()=>{try{payload=device(['shell','cat','/sdcard/Download/'+name]);return JSON.parse(payload).name===stem;}catch{return false;}},{timeout:20000}).toBe(true);
  const parsed=JSON.parse(payload);assert.equal(parsed.format,'orange-node-graph');assert.equal(parsed.kind,'snapshot');assert.equal(parsed.name,stem);
  assert.equal(parsed.document.graphs[0].nodes.length,2);
  await page.locator('.graph-toolbar .graph-file').click();
  await tap(node=>node.includes(`text="${name}"`)||node.includes(`content-desc="${name}`),'exported graph');
  const imported=page.getByRole('dialog',{name:'导入节点图快照'});await expect(imported).toBeVisible();
  await imported.getByRole('button',{name:'取消',exact:true}).click();
}
