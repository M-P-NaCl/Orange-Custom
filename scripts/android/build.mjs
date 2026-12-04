import { cpSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { root, cache, gradle, prepareTools, signing, sha256, run } from './common.mjs';
import { stageAndroid } from './stage.mjs';
import { buildId } from '../build-id.mjs';

export function buildAndroid({ debug = false, output, abi = debug ? 'x86_64' : 'arm64-v8a' } = {}) {
  output ??= debug ? join(cache,'tests') : join(root,'release');
  prepareTools(); const info = stageAndroid(); const identity = debug ? undefined : signing();
  gradle([`-PorangeAbi=${abi}`, debug ? ':app:assembleDebug' : ':app:assembleRelease'], identity?.env);
  if (buildId() !== info.build) throw new Error('Source changed during Android build');
  const kind = debug ? 'debug' : 'release';
  const apk = join(root, 'android/app/build/outputs/apk', kind, `app-${kind}.apk`);
  const bytes = readFileSync(apk); mkdirSync(output, { recursive: true });
  const name = `OrangeCustom-${info.version}-android-${abi}${debug ? '-debug' : ''}.apk`;
  const destination = join(output, name); cpSync(apk, destination);
  writeFileSync(destination + '.sha256', `${sha256(bytes)}  ${name}\n`);
  const report = { ...info, abi, file: name, bytes: bytes.length, sha256: sha256(bytes), signature: identity?.fingerprint, debug };
  writeFileSync(destination + '.json', JSON.stringify(report, null, 2) + '\n');
  console.log(`Android APK: ${destination}`); return { ...report, path: destination };
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  if (!existsSync(join(root,'dist/build-manifest.json')) || JSON.parse(readFileSync(join(root,'dist/build-manifest.json'),'utf8')).build !== buildId()) run(process.execPath,['scripts/verify.mjs','--e2e=app-shell']);
  buildAndroid({ debug: process.argv.includes('--debug'), output: process.env.ORANGE_RELEASE_DIR });
}
