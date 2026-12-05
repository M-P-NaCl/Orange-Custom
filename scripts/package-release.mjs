import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { root, cache, prepareTools, signing, sha256 } from './android/common.mjs';
import { buildAndroid } from './android/build.mjs';
import { buildId } from './build-id.mjs';
import { ensureEmulator } from './android/emulator.mjs';
import { archiveOldReleases } from './release-archive.mjs';

// One full gate and one immutable source snapshot for both platforms.
const androidOnly = process.argv.includes('--android');
const version = JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
const release = resolve(root,'release'); mkdirSync(release,{recursive:true});
const expected = [`OrangeCustom-${version}-android-arm64-v8a.apk`, ...androidOnly ? [] : [`OrangeCustom-${version}-win-x64.zip`]];
for(const name of expected) if(existsSync(join(release,name))) throw new Error(`Release already exists: ${name}. Increase the preview version; existing releases are not overwritten.`);
prepareTools();
signing();
const emulator = await ensureEmulator();
function node(args, env = {}) {
  const result=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,...env}});
  if(result.error)throw result.error;if(result.status!==0)throw new Error(`${args[0]} failed (${result.status})`);
}
node(['scripts/verify.mjs','--full','--keep-going']);
const build = buildId();
const stage=mkdtempSync(join(cache,'release-'));
const apk=buildAndroid({output:stage});
node(['--import','tsx','scripts/android/verify.mjs','--apk',apk.path,'--artifacts-only']);
if(!androidOnly) {
  node(['scripts/package-win.mjs'],{ORANGE_RELEASE_DIR:stage});
  node(['scripts/smoke-package.mjs',join(stage,`OrangeCustom-${version}-win-x64`)]);
}
// Native verification never clears the installed release app; it uses a separate test package.
const debug=buildAndroid({debug:true,output:join(cache,'tests')});
node(['--import','tsx','scripts/android/verify.mjs','--apk',debug.path,'--serial',emulator.serial]);
if(buildId()!==build)throw new Error('Source changed during release: no joint release was published');
const artifacts=readdirSync(stage).filter(name=>/\.(apk|zip)$/.test(name)).map(name=>({file:name,sha256:sha256(readFileSync(join(stage,name)))}));
writeFileSync(join(stage,`OrangeCustom-${version}-release.json`),JSON.stringify({version,build,artifacts,android:{...apk,path:undefined},runtimeTests:'x86_64 emulator; arm64 hardware pending'},null,2)+'\n');
for(const name of readdirSync(stage)) { if(existsSync(join(release,name)))throw new Error(`Release target exists: ${name}`); }
for(const name of readdirSync(stage))renameSync(join(stage,name),join(release,name));
// Newest three releases stay side by side in release/; older artifacts move to release/previous/.
archiveOldReleases({ releaseDir: release });
console.log(`Joint release ready: ${version} / ${build}`);
