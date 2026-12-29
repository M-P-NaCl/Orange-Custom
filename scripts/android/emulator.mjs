import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cache, sdk, java, run, toolEnv, prepareTools } from './common.mjs';

export async function ensureEmulator() {
  prepareTools({emulator:true});
  const serial=process.env.ORANGE_ANDROID_SERIAL ?? 'emulator-5580';
  const adb=join(sdk,'platform-tools',process.platform==='win32'?'adb.exe':'adb');
  const query=args=>run(adb,['-s',serial,...args],{stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim();
  let runningName; try { runningName=query(['shell','getprop','ro.boot.qemu.avd_name']); } catch {}
  if(runningName){if(!['OrangeCustomTest','OrangeCustomPortTest'].includes(runningName))throw new Error('The selected device is not an Orange Custom test emulator');return {serial,started:false};}
  if(!/^emulator-\d+$/.test(serial))throw new Error('Start the selected test emulator first');
  const port=Number(serial.slice('emulator-'.length)); if(port<5554||port>5682||port%2)throw new Error('Use an even emulator port between 5554 and 5682');
  const avd=join(cache,'avd');mkdirSync(avd,{recursive:true});const env={...toolEnv,ANDROID_AVD_HOME:avd};
  const name='OrangeCustomPortTest';
  if(!existsSync(join(avd,name+'.avd'))){const tools=join(sdk,'cmdline-tools/latest');run(java,['-Dcom.android.sdkmanager.toolsdir='+tools,'-cp',join(tools,'lib/*'),'com.android.sdklib.tool.AvdManagerCli','create','avd','--name',name,'--package','system-images;android-36;google_apis;x86_64','--device','pixel_6'],{env,input:'no\n',stdio:['pipe','inherit','inherit']});}
  const fd=openSync(join(cache,'emulator.log'),'a');
  const child=spawn(join(sdk,'emulator',process.platform==='win32'?'emulator.exe':'emulator'),['-avd',name,'-port',String(port),'-no-window','-no-audio','-no-boot-anim','-gpu','swiftshader_indirect','-no-snapshot','-no-metrics'],{env,windowsHide:true,detached:true,stdio:['ignore',fd,fd]});closeSync(fd);child.unref();
  let spawnError;child.once('error',error=>spawnError=error);
  const deadline=Date.now()+180000;
  while(Date.now()<deadline){if(spawnError)throw spawnError;if(child.exitCode!==null)throw new Error('Emulator stopped; inspect .cache/android/emulator.log');try{if(query(['shell','getprop','sys.boot_completed'])==='1')return {serial,started:true};}catch{}await new Promise(done=>setTimeout(done,1000));}
  throw new Error('Emulator boot timed out; inspect .cache/android/emulator.log');
}
if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename)console.log(await ensureEmulator());
