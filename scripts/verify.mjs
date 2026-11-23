/**
 * 按需验收：只看这次改了什么，跑该跑的那几层（真人 2026-11-23 17:2x：「每次进行改动都会花费很多时间在
 * 检验上，尝试优化检验流程缩短测试时间，以及减少与当次更改无关的项目的检验流程」）。
 *
 * 为什么值得做（本机实测，一份整套全绿的日志 `.cache/fb094-opt1-wave3.log` 用 `node tools/verify-audit.mjs`
 * 拆出来的分布）：五套浏览器共 118 项、进程内 281 秒——app 151s／presentation 67s／graph 49s／ai 8s／
 * room-share 6s，加上起服务与开浏览器的固定开销，一次整套约 4 分 40 秒；而单测 493 项只要约 12 秒、
 * tsc 6.7 秒、词条核对 0.4 秒、节点清单 1.0 秒、`npm run build` 约 35 秒。贵的是"每改一处都把五套跑一遍"，
 * 而那五套里有几套常常与当次改动无关。
 *
 * 分层的规矩写在下面 RULES 里，每条都带一句"为什么要跑这些"，改规矩的人看得见理由。
 * 发版前仍然要一轮 --full（那一轮之外还要跑真实 Photon 云联机，这个脚本不碰云）。
 *
 * 用法：
 *   node scripts/verify.mjs                 # 按当前工作树的改动决定跑什么
 *   node scripts/verify.mjs --print         # 只打印计划（每层的理由与预计耗时），不跑
 *   node scripts/verify.mjs --full          # 全跑（发版前那一轮）
 *   node scripts/verify.mjs --quick         # 只到单测，不起浏览器
 *   node scripts/verify.mjs --unit=changed  # 单测也只跑改动影响到的那些（vitest --changed）
 *   node scripts/verify.mjs --e2e=app       # 手动指定浏览器套（app｜presentation｜graph｜ai｜room-share，逗号分隔）
 *   node scripts/verify.mjs --workers=2     # 浏览器并行（默认沿用 playwright.config.ts 里的 1）
 *   node scripts/verify.mjs --no-build      # 明知 dist 是新的就别重建
 *   node scripts/verify.mjs --keep-going    # 某层红也继续跑完，一次看全部问题
 *   node scripts/verify.mjs --files=src/engine/game.ts,docs/CREATION.md  # 手动给一份改动清单（工作树被别的会话
 *                                                        # 弄得一大堆改动时特别有用：只按你真正动过的那些算计划）
 * 一律用 argv 数组直接起 node，不走 cmd.exe，中文与逗号参数不会被拆坏。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const ALL = ['app', 'presentation', 'graph', 'ai', 'room-share'];
const SUITE_FILE = {
  app: 'tests/e2e/app.spec.ts',
  presentation: 'tests/e2e/presentation.spec.ts',
  graph: 'tests/e2e/graph.spec.ts',
  ai: 'tests/e2e/ai.spec.ts',
  'room-share': 'tests/e2e/room-share.spec.ts',
};
// 预计秒数取自上面那份实测日志的进程内时间，只给 --print 当体感，不参与决策。
const SUITE_COST = { app: 151, presentation: 67, graph: 49, ai: 8, 'room-share': 6 };
const suiteFromE2ePath = path => {
  const name = /tests\/e2e\/([\w-]+)\.spec\.ts$/.exec(path)?.[1];
  return name && SUITE_FILE[name] ? [name] : ALL;
};

/** 改动路径 → 要跑的浏览器套＋理由。从上往下第一条匹配生效（先具体、后宽泛）。 */
const RULES = [
  { test: p => p.startsWith('tests/e2e/'), suites: suiteFromE2ePath, why: '浏览器用例本身：只跑改过的那一份，其余套不受影响' },
  { test: p => p.startsWith('src/engine/'), suites: () => ALL, why: '引擎是五套共同的地基（规则、CPU、存档、演出都读它），一轮都别省' },
  { test: p => p.startsWith('server/'), suites: () => ['app', 'presentation', 'room-share', 'ai'], why: '服务端房间与同步：对局、演出、联机分享要跑；节点图那套不碰服务端' },
  { test: p => p === 'src/shared/types.ts', suites: () => ALL, why: '共享类型改一处，协议、存档、界面与引擎都受影响' },
  { test: p => p.startsWith('src/components/') || p.startsWith('src/guest'), suites: () => ['presentation', 'app', 'room-share'], why: '对局界面、棋盘与访客端：演出那套是主力，联机分享那套验访客' },
  { test: p => p.startsWith('src/workshop/') || p === 'src/shared/mapEditing.ts' || p.startsWith('src/shared/graph/'), suites: () => ['app', 'graph'], why: '工坊、地图编辑器与节点图：app（工坊与沙盒）＋ graph（节点图与作品包）' },
  { test: p => p.endsWith('.css'), suites: () => ['presentation', 'app'], why: '样式：presentation 那套会读 CSS 源文比对时长与布局，app 那套有手机版面' },
  { test: p => p.startsWith('src/shared/text/'), suites: () => [], why: '词条字典本身：闸门 check-text 已经覆盖（死 key／未登记中文），浏览器套不用重跑' },
  { test: p => p.startsWith('src/shared/'), suites: () => ['app', 'presentation'], why: '共享层其余（内容校验、分享、标签）：工坊与对局两套' },
  { test: p => p.startsWith('src/'), suites: () => ['app'], why: '前端其余入口：至少过一遍主力那套' },
  { test: p => p.startsWith('tests/'), suites: () => [], why: '单测与夹具：只跑单测层' },
  { test: p => p.startsWith('tools/') || p.startsWith('scripts/') || p === 'AGENTS.md', suites: () => [], why: '台账工具、仓库脚本与协作说明：只过闸门与类型（脚本本身就在跑，不需要再跑对局套）' },
  { test: p => p.startsWith('docs/'), suites: () => [], why: '文档：不碰代码' },
];
// 这几样一变，缓存与判定全都不可信，直接全套。
const CONFIG_FORCE_FULL = new Set(['playwright.config.ts', 'tsconfig.json', 'vite.config.ts', 'vitest.config.ts', 'package-lock.json']);
// `package.json` 在源码构建哈希里（`scripts/build-id.mjs` 读它），它一变要重建、构建号会变，
// 但**不该因此升级成全套**——否则改验收流程本身（给 scripts 加几条命令）就得先花五分钟跑一遍验收。
const BUILD_HASH_FILES = new Set(['package.json']);

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const opt = (name, fallback) => { const hit = args.find(a => a.startsWith(`--${name}=`)); return hit ? hit.slice(name.length + 3) : fallback; };
const full = flag('full'), quick = flag('quick');
const manual = opt('e2e', '');
const unitMode = opt('unit', 'full');
const workers = opt('workers', '');
const grep = opt('grep', '');

const manualFiles = opt('files', '');
const changed = manualFiles ? manualFiles.split(',').map(p => p.trim()).filter(Boolean) : collectChanged();
const notes = new Map();
let suites = new Set(manual ? manual.split(',').map(s => s.trim()).filter(Boolean) : []);
let everything = full;
for (const path of changed) {
  if (CONFIG_FORCE_FULL.has(path)) { notes.set(path, '跑测试的配置本身变了 → 全套'); everything = true; continue; }
  if (BUILD_HASH_FILES.has(path)) { notes.set(path, '在源码构建哈希里 → 要重建、构建号会变，但不必全套'); continue; }
  const rule = RULES.find(r => r.test(path));
  if (!rule) { notes.set(path, '没命中任何规则 → 保守起见全套'); everything = true; continue; }
  notes.set(path, rule.why);
  if (manual) continue;
  for (const suite of rule.suites(path)) suites.add(suite);
}
if (everything && !manual) suites = new Set(ALL);
const srcChanged = changed.some(p => p.startsWith('src/') || p.startsWith('server/') || CONFIG_FORCE_FULL.has(p) || BUILD_HASH_FILES.has(p));
const needsBuild = srcChanged && !flag('no-build');

const steps = [
  { id: 'tsc', why: '类型检查（约 6.7 秒）：五套共用的地基，永远跑', run: [[process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']]] },
  { id: 'text', why: '词条闸门（约 0.4 秒）：死 key 与未登记的写死中文，几乎免费', run: [[process.execPath, ['scripts/check-text.mjs']]] },
  { id: 'nodes', why: '节点清单（约 1.0 秒）：节点目录、端口与帮助文本的一致性', run: [[process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/node-inventory.ts', '--check']]] },
  unitMode === 'changed'
    ? { id: 'unit:changed', why: '单测只跑改动影响到的那些（vitest --changed）', run: [[process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--changed']]] }
    : { id: 'unit', why: '单测全跑（493 项约 12 秒）：引擎与校验层的回归都在这里，便宜', run: [[process.execPath, ['node_modules/vitest/vitest.mjs', 'run']]] },
];
if (needsBuild) {
  // 浏览器套跑的是 dist/server.mjs（playwright.config.ts 的 webServer），src 或 server 变了就必须重建。
  // 这里拆成 vite ＋ build-server 两步，省掉 `npm run build` 里那一遍重复的 tsc（上面已经跑过）。
  steps.push({ id: 'build', why: '重建 dist（vite 约 20 秒 ＋ 服务端打包）：浏览器套读的就是这份产物', run: [[process.execPath, ['node_modules/vite/bin/vite.js', 'build']], [process.execPath, ['scripts/build-server.mjs']]] });
}
if (!quick) {
  // 为什么挑这些浏览器套：拿第一条命中规则的说明当解释（多文件改动时这就是最先那条理由）。
  var grepHint = '';
  const reasonPath = changed.find(p => notes.has(p) && (p.startsWith('src/') || p.startsWith('server/') || p.startsWith('tests/e2e/')));
  const suiteReason = reasonPath ? notes.get(reasonPath) : '按区域表挑中的（见 scripts/verify.mjs 顶部那张表）';
  if (!srcChanged && !manual && suites.size === 0) console.log('（这次改动没碰 src／server，也没改浏览器用例 → 不起浏览器）');
  for (const suite of suites) {
    const file = SUITE_FILE[suite];
    if (!file) { console.log(`（不认识的套名「${suite}」，跳过。可用：${ALL.join('｜')}）`); continue; }
    if (!existsSync(file)) { console.log(`（找不到 ${file}，跳过）`); continue; }
    const extra = [...(workers ? [`--workers=${workers}`] : []), ...(grep ? [`--grep`, grep] : [])];
    steps.push({ id: `e2e:${suite}`, why: `浏览器套 ${suite}（约 ${SUITE_COST[suite] ?? '?'} 秒）：${suiteReason}`, run: [[process.execPath, ['node_modules/@playwright/test/cli.js', 'test', file, ...extra]]] });
  }
  if (!grep && suites.size > 0) grepHint = '想再省一档（这一轮自愿，发版前那轮 --full 别加）：\n  node scripts/verify.mjs --grep "卡组|预设|沙盒|sandbox|deck"   # 只跑标题对得上的那几项（Playwright 的 --grep 是对测试标题的正则，本仓库标题里都带 FB/DEV 编号或界面名）';
}

console.log(`改动 ${changed.length} 个文件${changed.length ? '：' : '（工作树是干净的，只跑闸门与单测那一层）'}`);
for (const path of changed.slice(0, 30)) console.log(`  ${path}\n      → ${notes.get(path) ?? '没命中规则'}`);
if (changed.length > 30) console.log(`  …另有 ${changed.length - 30} 个`);
console.log(`\n计划：${full ? '全跑（发版前那一轮）' : quick ? '只到单测，不起浏览器' : manual ? `手动指定浏览器套：${manual}` : '按需'}`);
for (const step of steps) console.log(`  · ${step.id.padEnd(16)} ${step.why}`);
console.log(`  预计约 ${estimate()} 秒（进程内时间；另外起服务与开浏览器约 15～25 秒固定开销）`);
if (grepHint) console.log(`\n  ${grepHint}`);
console.log('  发版前：一轮 --full，加真实 Photon 云联机的双人房走查（这个脚本不碰云）。');
if (flag('print')) process.exit(0);

let failed = null;
const started = Date.now();
for (const step of steps) {
  const mark = Date.now();
  process.stdout.write(`\n▶ ${step.id}\n`);
  let status = 0;
  for (const argv of step.run) {
    const result = spawnSync(argv[0], argv[1], { stdio: 'inherit' });
    status = result.status ?? 1;
    if (status !== 0) break;
  }
  process.stdout.write(`◼ ${step.id} ${status === 0 ? '通过' : `失败（退出码 ${status}）`}　${((Date.now() - mark) / 1000).toFixed(1)}s\n`);
  if (status !== 0) { failed = failed ?? step.id; if (!flag('keep-going')) { console.log(`\n停在 ${step.id}；要一次看全部问题就加 --keep-going。`); break; } }
}
console.log(`\n验收用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒${failed ? `，失败于 ${failed}` : '，全部通过'}。`);
process.exit(failed ? 1 : 0);

function estimate() {
  const base = steps.filter(s => !s.id.startsWith('e2e:')).reduce((sum, s) => sum + (s.id === 'build' ? 25 : s.id === 'unit' || s.id === 'unit:changed' ? 12 : 3), 0);
  const e2e = steps.filter(s => s.id.startsWith('e2e:')).reduce((sum, s) => sum + (SUITE_COST[s.id.slice(4)] ?? 60), 0);
  return base + e2e;
}
function collectChanged() {
  const git = argv => { const r = spawnSync('git', argv, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.split('\n').map(l => l.trim()).filter(Boolean) : []; };
  const paths = new Set([...git(['diff', '--name-only', 'HEAD']), ...git(['diff', '--name-only', '--cached']), ...git(['ls-files', '--others', '--exclude-standard'])].map(p => p.replace(/\\/g, '/')));
  return [...paths];
}
