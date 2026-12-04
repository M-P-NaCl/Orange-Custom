import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, sep } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { unzipSync } from 'fflate';

export const root = resolve(import.meta.dirname, '../..');
export const cache = join(root, '.cache/android');
export const lock = JSON.parse(readFileSync(join(root, 'android/runtime.lock.json'), 'utf8'));
export const sdk = resolve(process.env.ANDROID_SDK_ROOT ?? process.env.ANDROID_HOME ?? join(cache, 'sdk'));
export const javaHome = process.env.JAVA_HOME;
export const java = javaHome ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
export const toolEnv = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, ANDROID_USER_HOME: join(cache, 'user'), GRADLE_USER_HOME: join(cache, 'gradle-user') };
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export function run(file, args, options = {}) {
  const result = spawnSync(file, args, { cwd: root, env: toolEnv, windowsHide: true, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${file} failed (${result.status ?? result.signal})`);
  return result.stdout;
}
export function versionCode(version) {
  const parts = /^(\d+)\.(\d+)\.(\d+)(?:-preview\.([1-9]\d*))?$/.exec(version);
  if (!parts) throw new Error('Android version must be x.y.z or x.y.z-preview.n');
  const [major, minor, patch, preview] = parts.slice(1).map(value => value === undefined ? undefined : Number(value));
  if (minor > 99 || patch > 99 || preview > 9998) throw new Error('Android version component overflow');
  const code = major * 100000000 + minor * 1000000 + patch * 10000 + (preview ?? 9999);
  if (!Number.isSafeInteger(code) || code < 1 || code > 2100000000) throw new Error('Android versionCode out of range');
  return code;
}
export function download(artifact, filename) {
  const file = join(cache, 'downloads', filename); mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file) && sha256(readFileSync(file)) === artifact.sha256) return file;
  const temporary = file + '.partial';
  console.log(`Downloading ${filename}`);
  run(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-L', '--fail', '--retry', '2', '--silent', '--show-error', '--output', temporary, artifact.url]);
  if (sha256(readFileSync(temporary)) !== artifact.sha256) throw new Error(`Checksum mismatch: ${filename}`);
  renameSync(temporary, file); return file;
}
export function extract(file, destination, filter = () => true) {
  const directory = resolve(destination); mkdirSync(directory, { recursive: true });
  const entries = unzipSync(readFileSync(file), { filter: entry => filter(entry.name) });
  for (const [name, bytes] of Object.entries(entries)) {
    const target = resolve(directory, name);
    if (!target.startsWith(directory + sep)) throw new Error('Archive path escapes destination');
    if (name.endsWith('/')) { mkdirSync(target, { recursive: true }); continue; }
    mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes);
  }
}
export function files(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const relative = prefix + entry.name;
    return entry.isDirectory() ? files(join(directory, entry.name), relative + '/') : [relative];
  });
}
export function prepareTools({ emulator = false } = {}) {
  run(java, ['-version']);
  const gradleDir = join(cache, 'gradle-8.13');
  if (!existsSync(join(gradleDir, 'lib/gradle-launcher-8.13.jar'))) extract(download(lock.gradle, 'gradle-8.13-bin.zip'), cache);
  const tools = join(sdk, 'cmdline-tools/latest');
  if (!existsSync(join(tools, 'lib/sdkmanager-classpath.jar'))) {
    if (process.platform !== 'win32') throw new Error('Automatic SDK bootstrap currently requires Windows; set ANDROID_SDK_ROOT on other hosts');
    extract(download(lock.commandLineTools, 'commandlinetools.zip'), join(cache, 'tools-bootstrap'));
    mkdirSync(dirname(tools), { recursive: true }); renameSync(join(cache, 'tools-bootstrap/cmdline-tools'), tools);
  }
  const packages = ['platforms;android-36', 'build-tools;35.0.0', 'platform-tools', `ndk;${lock.ndk}`, `cmake;${lock.cmake}`];
  if (emulator) packages.push('emulator', 'system-images;android-36;google_apis;x86_64');
  const missing = packages.filter(name => !existsSync(join(sdk, ...name.split(';'), 'package.xml')));
  if (missing.length) {
    const command = ['-Dcom.android.sdklib.toolsdir=' + tools, '-cp', join(tools, 'lib/*'), 'com.android.sdklib.tool.sdkmanager.SdkManagerCli', '--sdk_root=' + sdk];
    run(java, [...command, '--licenses'], { input: 'y\n'.repeat(100), stdio: ['pipe', 'inherit', 'inherit'] });
    run(java, [...command, ...missing], { input: 'y\n'.repeat(100), stdio: ['pipe', 'inherit', 'inherit'] });
  }
  return gradleDir;
}
export function gradle(args, extraEnv = {}) {
  const directory = prepareTools();
  run(java, ['-classpath', join(directory, 'lib/*'), 'org.gradle.launcher.GradleMain', '--no-daemon', '-p', join(root, 'android'), ...args], { env: { ...toolEnv, ...extraEnv } });
}
export function signing() {
  if (!javaHome) throw new Error('JAVA_HOME is required to create or read the signing key');
  const directory = resolve(process.env.ORANGE_SIGNING_DIR ?? join(homedir(), '.orange-custom/signing'));
  const file = join(directory, 'release.jks'), settings = join(directory, 'credentials.json');
  const publicIdentity = join(root,'android/signing-identity.json');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (existsSync(file) !== existsSync(settings)) throw new Error('Signing key/credentials missing; restore the original backup, do not replace the key');
  if (!existsSync(file) && existsSync(publicIdentity)) throw new Error('The release signing key is missing. Restore the original signing directory; a replacement key will not be generated.');
  const keytool = join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
  if (!existsSync(settings)) {
    const credentials = { password: randomBytes(32).toString('hex') };
    writeFileSync(settings, JSON.stringify(credentials), { mode: 0o600, flag: 'wx' });
    run(keytool, ['-genkeypair', '-keystore', file, '-storetype', 'JKS', '-alias', 'orange-custom', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Orange Custom', '-storepass:env', 'ORANGE_STORE_PASSWORD', '-keypass:env', 'ORANGE_KEY_PASSWORD'], { env: { ...toolEnv, ORANGE_STORE_PASSWORD: credentials.password, ORANGE_KEY_PASSWORD: credentials.password } });
  }
  const { password } = JSON.parse(readFileSync(settings, 'utf8'));
  const env = { ORANGE_KEYSTORE: file, ORANGE_STORE_PASSWORD: password, ORANGE_KEY_PASSWORD: password };
  const certificate = run(keytool, ['-exportcert', '-keystore', file, '-alias', 'orange-custom', '-storepass:env', 'ORANGE_STORE_PASSWORD'], { env: { ...toolEnv, ...env }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1024 * 1024 });
  const fingerprint = sha256(certificate);
  if (existsSync(publicIdentity) && JSON.parse(readFileSync(publicIdentity,'utf8')).certificateSha256 !== fingerprint) throw new Error('Signing certificate differs from the project release identity');
  if (!existsSync(publicIdentity)) writeFileSync(publicIdentity,JSON.stringify({applicationId:lock.applicationId,certificateSha256:fingerprint},null,2)+'\n');
  const identity = join(directory, 'identity.json');
  if (existsSync(identity) && JSON.parse(readFileSync(identity, 'utf8')).fingerprint !== fingerprint) throw new Error('Release signing identity changed');
  if (!existsSync(identity)) writeFileSync(identity, JSON.stringify({ applicationId: lock.applicationId, fingerprint }, null, 2));
  return { env, fingerprint, directory };
}
