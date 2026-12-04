import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { zipSync, unzipSync } from 'fflate';
import { root, cache, lock, download, files, sha256, versionCode } from './common.mjs';
import { buildId } from '../build-id.mjs';
import { dependencyNotices } from '../release-notices.mjs';

export function stageAndroid() {
  const build = buildId(), version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  if (readFileSync(join(root, 'dist/build-id.txt'), 'utf8').trim() !== build || !existsSync(join(root, 'dist/android.mjs'))) throw new Error('Build is missing or stale; use the verification/build entrypoint first');
  const manifest = JSON.parse(readFileSync(join(root, 'dist/build-manifest.json'), 'utf8'));
  if (manifest.build !== build) throw new Error('Client build does not match current source');
  const clientFiles = files(join(root, 'dist/client'));
  if (clientFiles.length !== Object.keys(manifest.assets).length || clientFiles.some(name => sha256(readFileSync(join(root,'dist/client',name))) !== manifest.assets[name])) throw new Error('Client artifacts changed after build');
  if (clientFiles.some(name => name.endsWith('.js') && readFileSync(join(root,'dist/client',name),'utf8').includes('__FORGE_FUNCTIONAL_VERIFICATION__'))) throw new Error('Refusing to package a verification client');
  const runtime = download(lock.runtime, `nodejs-mobile-android-${lock.runtime.version}.zip`);
  const binaries = unzipSync(readFileSync(runtime), { filter: file => /^bin\/(arm64-v8a|x86_64)\/libnode\.so$/.test(file.name) });
  for (const abi of ['arm64-v8a', 'x86_64']) { const bytes = binaries[`bin/${abi}/libnode.so`]; if (!bytes) throw new Error(`Runtime lacks ${abi}`); mkdirSync(join(cache, 'native', abi), { recursive: true }); writeFileSync(join(cache, 'native', abi, 'libnode.so'), bytes); }
  const stage = resolve(cache, 'stage'); if (!stage.startsWith(resolve(root, '.cache') + sep)) throw new Error('Unsafe staging path');
  rmSync(stage, { recursive: true, force: true }); mkdirSync(join(stage, 'assets'), { recursive: true });
  const entries = {};
  for (const directory of ['dist/client', 'node_modules/ws', 'node_modules/@photonengine/realtime-core', 'licenses']) {
    if (!existsSync(join(root, directory))) continue;
    for (const name of files(join(root, directory))) entries[`${directory}/${name}`] = readFileSync(join(root, directory, name));
  }
  for (const name of ['dist/android.mjs', 'dist/build-id.txt', 'package.json']) entries[name] = readFileSync(join(root, name));
  entries['licenses/NODE-MOBILE-LICENSE.txt'] = readFileSync(download(lock.runtimeLicense,'NODE-MOBILE-LICENSE.txt'));
  entries['licenses/THIRD-PARTY-NOTICES.txt'] = new TextEncoder().encode(`Node.js Mobile ${lock.runtime.version}\n${lock.runtime.source}\nAndroidX core 1.15.0 and WebKit 1.14.0: Apache License 2.0; full license text is included in NODE-MOBILE-LICENSE.txt.\nhttps://developer.android.com/jetpack/androidx\n\n`+dependencyNotices(join(root,'node_modules')));
  const archive = zipSync(entries, { level: 6 });
  writeFileSync(join(stage, 'assets/game.zip'), archive);
  const info = { version, versionCode: versionCode(version), build, runtime: lock.runtime.version, sha256: sha256(archive) };
  writeFileSync(join(stage, 'assets/game.json'), JSON.stringify(info)); writeFileSync(join(stage, 'release.json'), JSON.stringify(info));
  writeFileSync(join(root, 'android/local.properties'), `sdk.dir=${resolve(process.env.ANDROID_SDK_ROOT ?? process.env.ANDROID_HOME ?? join(cache, 'sdk')).replaceAll('\\', '/').replace(':', '\\:')}\n`);
  return info;
}
