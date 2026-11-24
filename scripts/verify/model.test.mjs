import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { AREAS, GROUPS, fileOf, validateRegistry } from './registry.mjs';
import { plan, dependencies, closure, fingerprint, changedSince, groupInputs } from './model.mjs';
import { parseArgs, statusPaths, git, loadState, saveState, artifactHash, nextState, validateBrowserReport } from './run.mjs';
const specs = Object.keys(GROUPS).map(fileOf);
const files = [...specs, 'src/workshop/GameSandbox.tsx', 'src/engine/game.ts', 'src/shared/types.ts', 'src/shared/text/common.ts', 'src/components/MusicPanel.tsx', 'src/shared/music.ts', 'src/shared/unrelated.ts', 'tests/music.test.ts', 'tests/engine.test.ts', 'tests/fixtures/data.json', 'docs/DEVELOPMENT.md'];
const graph = new Map([['tests/music.test.ts', new Set(['src/shared/music.ts'])], ['tests/engine.test.ts', new Set(['src/engine/game.ts'])]]);
const select = (changed, extra={}) => plan({ files, changed, graph, ...extra });
test('every spec is registered, unknown and removed registrations fail closed', () => {
  assert.doesNotThrow(() => validateRegistry(specs));
  assert.throws(() => validateRegistry([...specs,'tests/e2e/new.spec.ts']), /unregistered/);
  assert.throws(() => validateRegistry(specs.slice(1)), /missing/);
});
test('sandbox changes select the sandbox and five fixed smoke cases, not mobile or graph regressions', () => {
  const p = select(['src/workshop/GameSandbox.tsx']);
  assert.deepEqual(p.groups,['app-sandbox']);
  assert.deepEqual(p.smoke,['app-workshop','app-network','presentation-data']);
  assert(!p.groups.includes('app-mobile')); assert(!p.groups.includes('graph-edit'));
});
test('related units and transitive import dependencies are included', () => {
  assert.deepEqual(select(['src/shared/music.ts']).units,['tests/music.test.ts']);
  const g = dependencies(['a.ts','lib/index.ts','lib/types.ts'], p => ({'a.ts':"import {x} from './lib'; import('./lib/types');",'lib/index.ts':"export * from './types';",'lib/types.ts':'export const x=1;'}[p]));
  assert.deepEqual([...closure(['a.ts'],g)].sort(),['a.ts','lib/index.ts','lib/types.ts']);
});
test('engine changes retain rules tests and cross-layer smoke without all browser regions', () => {
  const p=select(['src/engine/game.ts']);
  assert(p.units.includes('tests/engine.test.ts')); assert(p.groups.includes('app-network'));
  assert(!p.groups.includes('ai')); assert(!p.groups.includes('music'));
});
test('types, unknown source inputs and verification configuration expand coverage', () => {
  assert.equal(select(['src/shared/types.ts']).groups.length,specs.length);
  assert.equal(select(['unknown.config']).groups.length,specs.length);
  assert.equal(select(['playwright.config.ts']).groups.length,specs.length);
});
test('docs avoid browsers and build; quick omits every browser group', () => {
  assert.deepEqual(select(['docs/DEVELOPMENT.md']).groups,[]);
  const p=select(['src/engine/game.ts'],{quick:true});
  assert.deepEqual(p.groups,[]); assert.deepEqual(p.smoke,[]); assert(p.units.length);
});
test('changed specs select themselves, including previously missing music/sound/photon/catalog', () => {
  for(const name of ['music','sound','photon','node-catalog']) assert(select([fileOf(name)]).groups.includes(name));
});
test('test filenames do not accidentally match product area rules',()=>{
  assert.deepEqual(select(['tests/music.test.ts']).groups,[]);
  assert.deepEqual(select([fileOf('presentation-data')]).groups,['presentation-data']);
});
test('dictionary-only edits use the text gate, related units and fixed smoke without all browser regressions',()=>{
  const path='src/shared/text/common.ts';
  const graph=new Map([[fileOf('music'),new Set([path])],['tests/music.test.ts',new Set([path])]]);
  const p=select([path],{graph});
  assert.deepEqual(p.groups,[]); assert.equal(p.smoke.length,4);
  assert.deepEqual(p.units,['tests/music.test.ts']);
  assert(groupInputs('app-library',files,new Map()).includes(path));
});
test('deletions and fixture data select all surviving tests', () => {
  assert.equal(select(['src/deleted.ts']).groups.length,specs.length);
  assert.equal(select(['src/deleted.ts']).units.length,2);
  assert.equal(select(['tests/fixtures/data.json']).units.length,2);
});
test('full cannot be narrowed; invalid suites/areas/CLI options are rejected', () => {
  assert.throws(()=>select([],{full:true,manual:['music']}));
  assert.throws(()=>select([],{manual:['typo']}));
  assert.throws(()=>select([],{areas:['typo']}));
  for(const args of [['--workers=0'],['--full','--grep=x'],['--full','--no-build'],['--area'],['--wat'],['--files']]) assert.throws(()=>parseArgs(args));
  assert.deepEqual(parseArgs(['--grep','a|b','--workers=2']),{grep:'a|b',workers:'2'});
});
test('area and legacy aliases select complete groups',()=>{
  assert(select([],{areas:['graph']}).groups.includes('node-catalog'));
  assert(select([],{manual:['app']}).groups.includes('app-mobile'));
  assert.equal(select([],{full:true}).groups.length,Object.keys(GROUPS).length);
  assert.deepEqual(select([],{full:true}).smoke,[]);
  assert.deepEqual(select(['playwright.config.ts','src/deleted.ts'],{manual:['music']}).groups,['music']);
});
test('fingerprints invalidate on contents, additions, deletion and environment inputs',()=>{
  const a={a:'one',b:'two'};
  assert.notEqual(fingerprint(['a'],a),fingerprint(['a'],{a:'changed'}));
  assert.notEqual(fingerprint(['a'],a),fingerprint(['a'],{}));
  assert.notEqual(fingerprint(['a'],a,'workers=1'),fingerprint(['a'],a,'workers=2'));
  assert.deepEqual(changedSince(a,{a:'one',c:'new'}),['b','c']);
});
test('NUL git status preserves spaces and Unicode and includes both rename endpoints',()=>{
  assert.deepEqual(statusPaths([' M src/a b.ts','?? src/中文.ts','R  new.ts','old.ts']),['src/a b.ts','src/中文.ts','new.ts','old.ts']);
  assert.throws(()=>git(['definitely-not-a-git-command']),/failed/);
});
mkdirSync('.cache/verify-selftest',{recursive:true});
test('cache records reject corruption, schema/environment mismatch and missing files',()=>{
  const dir=mkdtempSync('.cache/verify-selftest/state-'), path=`${dir}/state.json`;
  assert.equal(loadState(path),null);
  saveState({schema:1,identity:`${resolve('.')}|${process.version}|${process.platform}|${process.arch}`,snapshot:{'x':'hash'},receipts:{}},path);
  assert.equal(loadState(path).snapshot.x,'hash');
  const text=readFileSync(path,'utf8'); writeFileSync(path,text.replace('hash','corrupted'));
  assert.equal(loadState(path),null);
  writeFileSync(path,'{bad'); assert.equal(loadState(path),null);
  saveState({schema:999,identity:'other',snapshot:{},receipts:{}},path); assert.equal(loadState(path),null);
});
test('output fingerprints detect missing, overwritten and extra build artifacts',()=>{
  const dir=mkdtempSync('.cache/verify-selftest/dist-'); mkdirSync(`${dir}/client`);
  assert.equal(artifactHash(dir),'');
  for(const p of ['server.mjs','client/index.html','client/guest.html'])writeFileSync(`${dir}/${p}`,'original');
  const before=artifactHash(dir); writeFileSync(`${dir}/client/index.html`,'stale');
  assert.notEqual(artifactHash(dir),before); writeFileSync(`${dir}/client/new.js`,'new'); assert.notEqual(artifactHash(dir),before);
});
test('only complete automatic verification advances baseline; edits during a run discard all receipts',()=>{
  const state={snapshot:{a:'old'},receipts:{}}, before={a:'new'}, receipts={unit:{key:'passed'}};
  const input={before,after:before,receipts,complete:true};
  assert.deepEqual(nextState(state,input).snapshot,before);
  for(const mode of [{quick:true},{area:true},{complete:false}]) {
    const result=nextState(state,{...input,...mode});
    assert.deepEqual(result.snapshot,state.snapshot); assert.deepEqual(result.receipts,receipts);
  }
  assert.equal(nextState(state,{...input,diagnostic:true}),null);
  assert.equal(nextState(state,{...input,after:{a:'edited during run'}}),null);
});
test('browser receipts require actual results for every group, without skips, errors or retries',()=>{
  const passed={status:'passed',errors:[],tests:[{group:'music',status:'passed',retry:0}]};
  assert.doesNotThrow(()=>validateBrowserReport(passed,['music']));
  assert.throws(()=>validateBrowserReport(passed,['music','sound']),/sound/);
  assert.doesNotThrow(()=>validateBrowserReport(passed,['music','sound'],true));
  for(const bad of [null,{...passed,tests:[]},{...passed,status:'failed'},{...passed,errors:['error']},{...passed,tests:[{group:'music',status:'skipped',retry:0}]},{...passed,tests:[{group:'music',status:'passed',retry:1}]}]) assert.throws(()=>validateBrowserReport(bad,['music']));
});
test('a later failure revokes an unchanged accepted baseline, including failed diagnostic runs',()=>{
  const snapshot={a:'accepted'},state={snapshot,receipts:{unit:{key:'old pass'}}};
  const failed={before:snapshot,after:snapshot,receipts:{},complete:false};
  assert.deepEqual(nextState(state,failed).snapshot,{});
  assert.deepEqual(nextState(state,{...failed,diagnostic:true}).receipts,{});
  assert.equal(nextState(state,{...failed,diagnostic:true,complete:true}),null);
});
test('group receipts invalidate relevant UI and HTML inputs while preserving unrelated UI results',()=>{
  const paths=[...files,'index.html'];
  const original=Object.fromEntries(paths.map(p=>[p,'original']));
  const altered={...original,'src/components/MusicPanel.tsx':'modified'};
  const library=groupInputs('app-library',paths,new Map()), music=groupInputs('music',paths,new Map());
  assert.equal(fingerprint(library,original),fingerprint(library,altered));
  assert.notEqual(fingerprint(music,original),fingerprint(music,altered));
  assert.notEqual(fingerprint(library,original),fingerprint(library,{...original,'index.html':'modified'}));
});
