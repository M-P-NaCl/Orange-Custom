import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { chromium, expect } from '@playwright/test';
import { root, cache, sdk, java, run, sha256 } from './common.mjs';
import { buildId } from '../build-id.mjs';
import { verifyNetworking } from './verify-network.mjs';
import { verifyNativeFiles } from './verify-files.mjs';
import { verifyBackup } from './verify-backup.mjs';

const option = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
const apk = option('--apk'); assert.ok(apk, 'Provide --apk <path>');
mkdirSync(cache, { recursive: true });
const results = [], started = new Date().toISOString();
let browser;
const artifact = unzipSync(readFileSync(apk));
const info = JSON.parse(Buffer.from(artifact['assets/game.json']).toString());
const step = async (name, action) => { await action(); results.push({name,passed:true}); console.log('PASS ' + name); };
function binary(name) { return join(sdk,'build-tools/35.0.0', name + (process.platform === 'win32' ? '.exe' : '')); }
const serial=option('--serial') ?? process.env.ORANGE_ANDROID_SERIAL ?? 'emulator-5580';
const adb=join(sdk,'platform-tools',process.platform==='win32'?'adb.exe':'adb');
const device=(args,options={})=>run(adb,['-s',serial,...args],{stdio:['ignore','pipe','pipe'],encoding:'utf8',...options})?.trim();
const wait=async(check,label,timeout=45_000)=>{ const end=Date.now()+timeout; while(Date.now()<end){try{const result=await check();if(result)return result;}catch{}await new Promise(done=>setTimeout(done,300));}throw new Error('Timed out: '+label); };
try {
  await step('APK contains the current build and verified shared resources',async()=>{
    assert.equal(info.build,buildId()); assert.equal(sha256(artifact['assets/game.zip']),info.sha256);
    const game=unzipSync(artifact['assets/game.zip']);
    for(const file of ['dist/android.mjs','dist/client/index.html','dist/client/guest.html','node_modules/@photonengine/realtime-core/dist/native/realtimecore.wasm','node_modules/ws/index.js']) assert.ok(game[file],file);
    assert.ok(!Object.keys(game).some(name=>name.startsWith('data/')));
  });
  await step('APK signature and 16 KB ZIP alignment',async()=>{
    const signature=run(java,['-jar',join(sdk,'build-tools/35.0.0/lib/apksigner.jar'),'verify','--verbose','--print-certs',apk],{stdio:['ignore','pipe','pipe'],encoding:'utf8'});
    const badging=run(binary('aapt2'),['dump','badging',apk],{stdio:['ignore','pipe','pipe'],encoding:'utf8'});
    if (/package: name='io\.orangecustom\.game'/.test(badging)) {
      assert.ok(!badging.includes('application-debuggable'),'Release APK must not be debuggable');
      const expected=JSON.parse(readFileSync(join(root,'android/signing-identity.json'),'utf8')).certificateSha256;
      assert.equal(/Signer #1 certificate SHA-256 digest:\s*([a-f0-9]+)/i.exec(signature)?.[1],expected);
    }
    run(binary('zipalign'),['-c','-P','16','4',apk]);
    const libraries=Object.entries(artifact).filter(([name])=>/^lib\/.+\.so$/.test(name)); assert.ok(libraries.some(([name])=>name.endsWith('/libc++_shared.so')));
    for(const [name,bytes] of libraries){const file=join(cache,'elf-check.so');writeFileSync(file,bytes);const output=run(join(sdk,'ndk/27.3.13750724/toolchains/llvm/prebuilt/windows-x86_64/bin/llvm-readelf.exe'),['-l','--wide',file],{stdio:['ignore','pipe','pipe'],encoding:'utf8'});for(const line of output.split('\n').filter(line=>/^\s*LOAD\s/.test(line)))assert.ok(parseInt(line.trim().split(/\s+/).at(-1),16)>=16384,`${name} not 16 KB aligned`);}
  });
  if (!process.argv.includes('--artifacts-only')) {
    const badging=run(binary('aapt2'),['dump','badging',apk],{stdio:['ignore','pipe','pipe'],encoding:'utf8'});
    const pkg=/package: name='([^']+)'/.exec(badging)?.[1];
    assert.equal(pkg,'io.orangecustom.game.test','Runtime verification only installs the isolated .test package');
    const avd=device(['shell','getprop','ro.boot.qemu.avd_name']);
    assert.ok(['OrangeCustomTest','OrangeCustomPortTest'].includes(avd),`Refusing to modify unrelated device ${serial} / ${avd}`);
    await step('Install isolated test app and start the native game service',async()=>{
      device(['install','-r',apk]); device(['shell','am','force-stop',pkg]); device(['shell','pm','clear',pkg]);
      device(['shell','pm','grant',pkg,'android.permission.POST_NOTIFICATIONS']);
      device(['shell','am','start','-n',`${pkg}/io.orangecustom.game.MainActivity`]);
      device(['forward','tcp:24586','tcp:24566']);device(['forward','tcp:24587','tcp:24567']);
      const config=await wait(()=>fetch('http://127.0.0.1:24586/api/config').then(response=>response.json()),'embedded Node startup');
      assert.equal(config.build,info.build);assert.equal(config.platform,'android');
    });
    const connect=async()=>{
      const pid=await wait(()=>device(['shell','pidof',pkg]),'WebView process');
      device(['forward','tcp:9223',`localabstract:webview_devtools_remote_${pid.split(' ')[0]}`]);
      await wait(()=>fetch('http://127.0.0.1:9223/json').then(response=>response.json()).then(pages=>pages.length),'WebView debugger');
      browser=await chromium.connectOverCDP('http://127.0.0.1:9223',{noDefaults:true});
      return browser.contexts()[0].pages().find(page=>page.url().startsWith('http://127.0.0.1:24566'));
    };
    let page=await connect();assert.ok(page,'Full local game page is missing');
    const exportStem='AndroidRoundTrip-'+Date.now();
    await page.evaluate(()=>{localStorage.setItem('forge-presentation-pace','none');localStorage.setItem('forge-auto-roll','true');localStorage.setItem('forge-sound-enabled','false');localStorage.setItem('forge-music-enabled','false');});await page.reload();
    await step('Full workshop remains editable in Android WebView',async()=>{
      await page.getByRole('button',{name:'内容工坊',exact:true}).click();await page.getByRole('button',{name:'新卡片',exact:true}).click();
      await page.getByLabel('作品名称',{exact:true}).fill(exportStem);
      await page.getByRole('button',{name:/效果节点/}).click();
      const editor=page.locator('.graph-editor');await expect(editor).not.toHaveClass(/readonly/);await expect(editor.locator('.react-flow__node')).toHaveCount(2);
      await page.getByRole('button',{name:'选择全部节点',exact:true}).click();await page.getByRole('button',{name:'复制节点',exact:true}).click();await page.getByRole('button',{name:'粘贴节点',exact:true}).click();
      await expect(editor.locator('.react-flow__node')).toHaveCount(3);await page.getByRole('button',{name:'撤销',exact:true}).click();await expect(editor.locator('.react-flow__node')).toHaveCount(2);
      await page.getByRole('button',{name:'保存作品',exact:true}).click();await expect(page.getByRole('status')).toContainText('作品已保存');
      await page.evaluate(()=>localStorage.setItem('android-upgrade-sentinel','preserved'));
    });
    await step('Native bridge transfers files and copies text',async()=>{
      const result=await page.evaluate(async()=>{
        const port=window.OrangeNative; if(!port)throw new Error('Native bridge missing');
        const old=port.onmessage;let id=0;const calls=new Map();port.onmessage=event=>{const value=JSON.parse(event.data);const call=calls.get(value.id);if(call){calls.delete(value.id);value.error?call.reject(new Error(value.error)):call.resolve(value.value);}else old?.(event);};
        const ask=(op,args)=>new Promise((resolve,reject)=>{const key='native-smoke-'+(++id);calls.set(key,{resolve,reject});port.postMessage(JSON.stringify({id:key,op,args}));});
        try {await ask('clipboard',{text:'Android clipboard smoke'});const token=await ask('begin',{name:'android-smoke.ojgraph',mime:'application/json',size:2});await ask('chunk',{token,data:'e30='});await ask('abort',{token});return true;}finally{port.onmessage=old;}
      });assert.equal(result,true);
    });
    await step('Native document save and file picker round-trip a real graph export',()=>verifyNativeFiles(page,device,exportStem));
    let savedRoom;
    await step('The full Android UI creates and starts an offline game',async()=>{
      await page.getByRole('button',{name:'开始游戏',exact:true}).click();await page.getByRole('button',{name:'创建房间',exact:true}).click();
      await expect(page.locator('.room-info-strip')).toBeVisible();savedRoom=await page.locator('.room-info-strip strong').innerText();
      const ready=page.getByRole('button',{name:'我准备好了',exact:true});
      await expect(page.locator('.deck-row').first()).toBeVisible();
      for(let i=0;i<50&&!await ready.isEnabled();i++){const buttons=page.locator('.deck-row .step-button').filter({hasText:'+'});let added=false;for(let j=0;j<await buttons.count();j++){if(await buttons.nth(j).isEnabled()){await buttons.nth(j).click();added=true;break;}}if(!added)await page.waitForTimeout(250);}
      await expect(ready).toBeEnabled();await ready.click();await page.getByRole('button',{name:'开始对局',exact:true}).click();await expect(page.locator('.game-page')).toBeVisible();
    });
    await step('Complete backup restores native saves, browser settings and independent drafts',async()=>{page=await verifyBackup(page,browser,device);});
    await step('Android/Windows LAN hosting, Photon cloud and private state',()=>verifyNetworking({origin:'http://127.0.0.1:24586',roomOrigin:'http://127.0.0.1:24587',page,build:info.build}));
    await step('Background and Activity recreation preserve the local service',async()=>{
      device(['shell','input','keyevent','3']);await new Promise(done=>setTimeout(done,2500));
      const config=await fetch('http://127.0.0.1:24586/api/config').then(response=>response.json());assert.equal(config.build,info.build);
      device(['shell','am','start','-n',`${pkg}/io.orangecustom.game.MainActivity`]);
    });
    const before=await fetch('http://127.0.0.1:24586/api/library').then(response=>response.json());
    await browser.close();browser=undefined;
    await step('Same-key APK replacement and process restart retain library and browser state',async()=>{
      device(['shell','am','force-stop',pkg]);device(['install','-r',apk]);device(['shell','am','start','-n',`${pkg}/io.orangecustom.game.MainActivity`]);
      await wait(()=>fetch('http://127.0.0.1:24586/api/config').then(response=>response.json()),'upgrade restart');
      page=await connect();await page.waitForLoadState('domcontentloaded');
      assert.equal(await page.evaluate(()=>localStorage.getItem('android-upgrade-sentinel')),'preserved');
      const after=await fetch('http://127.0.0.1:24586/api/library').then(response=>response.json());assert.deepEqual(after.definitions,before.definitions);
      await page.getByRole('button',{name:'开始游戏',exact:true}).click();await page.getByRole('button',{name:'继续房间',exact:true}).click();await expect(page.locator('.game-page')).toBeVisible();
      await page.screenshot({path:join(cache,'webview.png')});
    });
    await browser.close();browser=undefined;
    device(['shell','am','force-stop',pkg]);
  }
  writeFileSync(join(cache,'verification.json'),JSON.stringify({started,apk,build:info.build,results,hardwarePending:true},null,2)+'\n');
} catch(error) {
  writeFileSync(join(cache,'verification.json'),JSON.stringify({started,apk,build:info.build,results,error:String(error)},null,2)+'\n');
  try{writeFileSync(join(cache,'app-logcat.txt'),device(['logcat','-d','-s','OrangeNode:I','OrangeGame:E','AndroidRuntime:E']));}catch{}
  throw error;
} finally { if(browser)await browser.close(); }
