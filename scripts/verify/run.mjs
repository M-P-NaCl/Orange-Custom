import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { SCHEMA, hash, changedSince, dependencies, closure, plan, fingerprint, groupInputs, motionSignature } from './model.mjs';
import { GLOBAL, fileOf, isPresentationCSS } from './registry.mjs';

const CACHE = '.cache/verify';
const identity = () => `${resolve('.')}|${process.version}|${process.platform}|${process.arch}`;
function browserIdentity() {
  return ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
    .filter(existsSync).map(p => { const s = statSync(p); return [p, s.size, s.mtimeMs]; });
}
export function nextState(state, { before, after, receipts, complete, diagnostic = false, quick = false, area = false }) {
  if (changedSince(before, after).length) return null;
  // A newer failure on an already accepted input revokes that acceptance.
  // Diagnostic failures also revoke it; diagnostic successes cannot grant acceptance.
  if (!complete && (diagnostic || !changedSince(state.snapshot, before).length)) return { ...state, snapshot: {}, receipts: {} };
  if (diagnostic) return null;
  return { ...state, receipts, snapshot: complete && !quick && !area ? before : state.snapshot };
}
export function validateBrowserReport(report, selected, diagnostic = false) {
  if (!report || report.status !== 'passed' || !report.tests?.length || report.errors?.length || report.tests.some(t => t.status !== 'passed' || t.retry)) throw new Error('Browser batch did not execute and pass every selected test without retries');
  if (!diagnostic) for (const group of selected) if (!report.tests.some(t => t.group === group)) throw new Error(`Browser batch did not execute selected group: ${group}`);
}
export function statusPaths(records) {
  const paths = [];
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    paths.push(record.slice(3));
    if (/[RC]/.test(record.slice(0,2))) paths.push(records[++i]);
  }
  return [...new Set(paths)];
}
export function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.error}`);
  return result.stdout.split('\0').filter(Boolean);
}
export function snapshot() {
  const paths = [...new Set(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']))].sort();
  return Object.fromEntries(paths.filter(p => existsSync(p)).map(p => [p, hash(readFileSync(p))]));
}
export function loadState(path = `${CACHE}/state.json`) {
  try {
    const state = JSON.parse(readFileSync(path, 'utf8'));
    const { checksum, ...body } = state;
    return state.schema === SCHEMA && state.identity === identity() && checksum === hash(body) && state.snapshot && !Array.isArray(state.snapshot) && typeof state.snapshot === 'object' && state.receipts && !Array.isArray(state.receipts) && typeof state.receipts === 'object' ? body : null;
  } catch { return null; }
}
export function atomicJSON(path, value) {
  mkdirSync(path.replace(/[/\\][^/\\]+$/, ''), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n'); renameSync(temp, path);
}
export function saveState(body, path = `${CACHE}/state.json`) { atomicJSON(path, { ...body, checksum: hash(body) }); }
export function artifactHash(dir = 'dist', clientDir) {
  const client = clientDir ?? `${dir}/client`;
  if (!existsSync(`${dir}/server.mjs`) || !existsSync(`${client}/index.html`) || !existsSync(`${client}/guest.html`) || !existsSync(`${dir}/client/index.html`)) return '';
  const entries = [];
  function visit(path) {
    for (const e of readdirSync(path, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
      const p = `${path}/${e.name}`;
      if (e.isDirectory()) visit(p); else entries.push([p, hash(readFileSync(p))]);
    }
  }
  if (clientDir) {
    for (const p of [`${dir}/server.mjs`,`${dir}/server.mjs.map`,`${dir}/android.mjs`,`${dir}/android.mjs.map`,`${dir}/build-manifest.json`,`${dir}/build-id.txt`]) if (existsSync(p)) entries.push([p,hash(readFileSync(p))]);
    visit(client); visit(`${dir}/client`);
  } else visit(dir);
  return hash(entries);
}
const verificationArtifacts = () => artifactHash('dist', `${CACHE}/client`);
export function parseArgs(args) {
  const allowed = new Set(['full', 'quick', 'print', 'no-cache', 'keep-going', 'no-build', 'area', 'areas', 'e2e', 'files', 'grep', 'workers', 'unit']);
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(args[i]);
    if (!m || !allowed.has(m[1])) throw new Error(`Unknown argument: ${args[i]}`);
    if (['areas','e2e','files','grep','workers','unit'].includes(m[1])) {
      const value = m[2] ?? args[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for --${m[1]}`);
      out[m[1]] = value;
    } else { if (m[2] !== undefined) throw new Error(`--${m[1]} takes no value`); out[m[1]] = true; }
  }
  if (out.workers && !/^[1-9]\d*$/.test(out.workers)) throw new Error('--workers must be a positive integer');
  if (out.unit && !['full','changed'].includes(out.unit)) throw new Error('--unit must be full or changed');
  if (out.full && (out.files || out.e2e || out.grep || out.areas || out.area || out.quick || out['no-build'])) throw new Error('--full cannot be narrowed or skip build');
  if (out.full && out.unit === 'changed') throw new Error('--full cannot narrow unit tests');
  if (out.area && !out.areas) throw new Error('--area requires --areas=...');
  if (out.quick && out.areas) throw new Error('--quick cannot be combined with --areas');
  if (out.areas && (out.files || out.e2e || out.grep)) throw new Error('--areas cannot be combined with diagnostic selectors');
  if (out.quick && (out.e2e || out.grep)) throw new Error('--quick cannot select browser tests');
  return out;
}
const csv = text => text ? text.split(',').map(s => s.trim()).filter(Boolean) : [];
// 开发定向默认两个 worker；full 默认四个。每个 worker 的夹具自有独立服务、端口对与数据目录，
// 不再共用一份临时目录，所以 full 可以并行而不牺牲隔离。
const workerCount = options => options.workers ?? (options.full ? 4 : 2);
const node = args => [process.execPath, args];
async function execute(command, env = {}) {
  return await new Promise((resolveResult, reject) => {
    const child = spawn(command[0], command[1], { stdio: 'inherit', windowsHide: true, env: { ...process.env, ...env } });
    child.once('error', reject); child.once('exit', (code, signal) => resolveResult(code ?? (signal ? 130 : 1)));
  });
}
export async function main(args = process.argv.slice(2)) {
  const started = Date.now(), options = parseArgs(args), before = snapshot(), files = Object.keys(before);
  const stored = loadState(), state = stored ?? { schema: SCHEMA, identity: identity(), snapshot: {}, receipts: {} };
  let useCache = !options['no-cache'] && !options.full && !options.areas && !options.files && !options.e2e && !options.grep;
  const fromGit = () => statusPaths(git(['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  const hasBaseline = stored && Object.keys(state.snapshot).length > 0;
  let changed = options.files ? csv(options.files).map(p => p.replaceAll('\\','/')) : hasBaseline && !options['no-cache'] ? changedSince(state.snapshot, before) : fromGit();
  const graph = dependencies(files);
  const motionCSS = Object.fromEntries(files.filter(isPresentationCSS).map(path => [path, motionSignature(readFileSync(path, 'utf8'))]));
  const motionChanged = changed.filter(isPresentationCSS).filter(path => {
    let previous = hasBaseline ? state.motionCSS?.[path] : undefined;
    if (!previous) {
      try { previous = motionSignature(git(['show', `HEAD:${path}`]).join('\0')); }
      catch { return true; } // New or unreadable baseline: keep visual checks conservative.
    }
    return previous !== motionCSS[path];
  });
  const firstClean = !hasBaseline && !changed.length && !options.quick && !options.areas && !options.e2e && !options.files && !options.grep;
  const selection = plan({ files, changed: options.areas ? [] : changed, graph, full: !!options.full, forceGeneral: firstClean, quick: !!options.quick, areas: csv(options.areas), manual: csv(options.e2e), grep: options.grep ?? '', motionChanged });
  if (selection.all) useCache = false;
  if (options.unit === 'full') selection.units = files.filter(p => /^tests\/.*\.test\.ts$/.test(p));
  const configuration = files.filter(p => GLOBAL.test(p) || /^scripts\/build/.test(p));
  const code = files.filter(p => /^(src|server)\//.test(p));
  const steps = [];
  const add = (id, inputs, commands, extra = '', cacheable = true) => {
    const key = fingerprint([...inputs, ...configuration], before, extra);
    const reused = useCache && cacheable && state.receipts[id]?.key === key;
    steps.push({ id, key, reused, commands, extra, cacheable });
  };
  add('verification', files.filter(p => /^scripts\/verify/.test(p)), [node(['--test', ...files.filter(p => /^scripts\/verify\/.*\.test\.mjs$/.test(p))])]);
  add('tsc', files.filter(p => /^(src|server|tests)\/|^(tsconfig|vite\.config|vitest\.config|playwright\.config)/.test(p)), [node(['node_modules/typescript/bin/tsc','--noEmit', ...(options.full ? [] : ['--incremental','--tsBuildInfoFile',`${CACHE}/types.tsbuildinfo`])])]);
  add('text', [...code, ...files.filter(p => /^scripts\/(?:check-text|text-)/.test(p))], [node(['node_modules/tsx/dist/cli.mjs','scripts/text-audit.mjs'])]);
  add('nodes', [...code, 'scripts/node-inventory.ts'], [node(['node_modules/tsx/dist/cli.mjs','scripts/node-inventory.ts','--check'])]);
  if (selection.units.length) add('unit', [...closure(selection.units, graph), ...files.filter(p => /^tests\/fixtures\/|^public\//.test(p))], [node(['node_modules/vitest/vitest.mjs','run', ...selection.units, '--reporter=default', '--reporter=json', `--outputFile=${CACHE}/unit.json`])], selection.units.join('|'));
  const selected = [...selection.groups, ...selection.smoke];
  const buildInputs = files.filter(p => /^(src|server|public|android)\/|\.html$/.test(p));
  const buildKey = fingerprint([...buildInputs, ...configuration], before, 'verification');
  const artifacts = verificationArtifacts();
  const freshBuild = !!artifacts && state.receipts.build?.key === buildKey && state.receipts.build?.artifacts === artifacts;
  if (selected.length) {
    if (options['no-build'] && !freshBuild) throw new Error('--no-build refused: dist has no matching verified input/output fingerprint');
    if (!options['no-build']) {
      add('build', buildInputs, [node(['node_modules/vite/bin/vite.js','build','--mode','verification','--outDir',`${CACHE}/client`]), node(['node_modules/vite/bin/vite.js','build']), node(['scripts/build-server.mjs'])], 'verification-and-production');
      steps.at(-1).reused = !!(useCache && freshBuild);
    }
    for (const group of selected) {
      const smoke = selection.smoke.includes(group);
    add(`e2e:${group}${smoke ? ':smoke' : ''}`, smoke ? [...code, ...buildInputs, ...files.filter(p => /^tests\/e2e\//.test(p))] : groupInputs(group, files, graph), [], JSON.stringify([workerCount(options), options.grep ?? '', smoke, browserIdentity()]), !selection.manual);
    }
  }
  const modeName = selection.manual || options.files ? 'diagnostic' : options.quick ? 'quick' : options.areas ? 'area' : selection.full ? 'full' : selection.all ? 'functional-full' : 'development';
  console.log(`Changed inputs: ${changed.length}; mode: ${modeName}`);
  for (const [path, reason] of selection.reasons) console.log(`  ${path}: ${reason}`);
  for (const step of steps) console.log(`  ${step.id}: ${step.reused ? 'REUSE (previously passed, not executed)' : 'RUN'}`);
  const runnable = steps.filter(s => s.id.startsWith('e2e:') && !s.reused);
  const history = (() => { try { return JSON.parse(readFileSync(`${CACHE}/history.json`, 'utf8')); } catch { return []; } })();
  const signature = hash([steps.filter(s => !s.reused).map(s => [s.id, s.extra]), workerCount(options)]);
  const matching = history.filter(h => h.signature === signature).slice(-10).map(h => h.seconds).sort((a,b)=>a-b);
  console.log(`Estimate: ${matching.length ? matching[Math.floor(matching.length / 2)].toFixed(1) + 's (median of matching runs)' : 'no comparable measurements yet'}; development target 30–60s, cross-region 60–120s. A full suite runs on an explicit test request or before packaging.`);
  if (options.print) return;
  mkdirSync(CACHE, { recursive: true });
  const report = { schema: SCHEMA, started: new Date(started).toISOString(), mode: options, modeName, changed, selection, signature, steps: [], complete: false };
  const receipts = { ...state.receipts };
  let failed = false, e2eRan = false;
  try {
    for (const step of steps) {
      if (step.id.startsWith('e2e:') && e2eRan && !step.reused) continue;
      const mark = Date.now();
      if (step.reused) { report.steps.push({ id: step.id, reused: true, seconds: 0 }); continue; }
      const label = step.id.startsWith('e2e:') ? `e2e batch (${runnable.length} groups)` : step.id;
      console.log(`\n▶ ${label}`);
      let status = 0;
      if (step.id.startsWith('e2e:')) {
        e2eRan = true;
        const projects = runnable.map(s => ({ group: s.id.split(':')[1], smoke: s.id.endsWith(':smoke') }));
        for (const s of runnable) delete receipts[s.id];
        if (existsSync(`${CACHE}/e2e.json`)) unlinkSync(`${CACHE}/e2e.json`);
        const testedArtifacts = verificationArtifacts();
        status = await execute(node(['node_modules/@playwright/test/cli.js','test',`--workers=${workerCount(options)}`, ...(options.grep ? ['--grep', options.grep] : [])]), { FORGE_VERIFY_SELECTION: JSON.stringify(projects), FORGE_VERIFY_REPORT: resolve(`${CACHE}/e2e.json`) });
        if (status === 0) {
          try { validateBrowserReport(JSON.parse(readFileSync(`${CACHE}/e2e.json`, 'utf8')), projects.map(p => p.group), selection.manual); }
          catch (error) { console.error(error.message); status = 1; }
        }
        if (verificationArtifacts() !== testedArtifacts) { console.error('verification artifacts changed during browser verification; results cannot be accepted'); delete receipts.build; status = 1; }
        const seconds = (Date.now() - mark) / 1000;
        report.steps.push({ id: 'e2e', groups: projects, status, seconds });
        // A batch only earns receipts when every selected test passed.
        if (status === 0) for (const s of runnable) if (s.cacheable) receipts[s.id] = { key: s.key };
      } else {
        delete receipts[step.id];
        for (const cmd of step.commands) { status = await execute(cmd); if (status) break; }
        report.steps.push({ id: step.id, status, seconds: (Date.now() - mark) / 1000 });
        if (status === 0) receipts[step.id] = { key: step.key, ...(step.id === 'build' ? { artifacts: verificationArtifacts() } : {}) };
      }
      console.log(`◼ ${label}: ${status ? 'FAILED' : 'passed'} (${((Date.now()-mark)/1000).toFixed(1)}s)`);
      if (status) { failed = true; if (!options['keep-going']) break; }
      // Never run browser tests against a failed build, even with --keep-going.
      if (status && step.id === 'build') break;
    }
    const after = snapshot();
    const moved = changedSince(before, after);
    if (moved.length) { failed = true; report.inputChangedDuringRun = moved; console.error(`Inputs changed during verification; no receipts or baseline saved: ${moved.join(', ')}`); }
    report.complete = !failed;
    const updated = nextState(state, { before, after, receipts, complete: !failed, diagnostic: selection.manual || !!options.files, quick: !!options.quick, area: !!options.areas });
    if (updated) {
      if (!failed && !options.quick && !options.areas && !selection.manual && !options.files) updated.motionCSS = motionCSS;
      saveState(updated);
    }
    if (failed) process.exitCode = 1;
  } finally {
    report.seconds = (Date.now() - started) / 1000;
    if (report.steps.some(s => s.id === 'unit' && !s.reused)) { try { report.unit = JSON.parse(readFileSync(`${CACHE}/unit.json`, 'utf8')); } catch { report.unit = { missing: true }; } }
    if (e2eRan) { try { report.browser = JSON.parse(readFileSync(`${CACHE}/e2e.json`, 'utf8')); } catch { report.browser = { missing: true }; } }
    const previous = matching.length ? matching[Math.floor(matching.length/2)] : null;
    report.growthWarning = previous !== null && report.seconds > previous * 1.2 && report.seconds - previous >= 5;
    report.budgetWarning = !selection.all && report.seconds > (selection.areas.length > 1 ? 120 : 60);
    atomicJSON(`${CACHE}/latest.json`, report);
    if (report.complete) atomicJSON(`${CACHE}/history.json`, [...history, { signature, seconds: report.seconds }].slice(-200));
    console.log(`\nVerification ${report.complete ? 'passed' : 'incomplete/failed'}: ${report.seconds.toFixed(1)}s; report: ${CACHE}/latest.json`);
    if (report.growthWarning || report.budgetWarning) console.log('Timing budget/growth warning: review slow groups; coverage was not reduced.');
  }
}
