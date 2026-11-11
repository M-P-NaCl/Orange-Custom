// FB-046：可见文本词条化的核对脚本（挂在 npm run check 上，也单独跑 npm run check:text）。
//
// 两个作用：
//  ① 「逻辑里不留写死的中文」要能被机器核对，不靠自觉：扫 src/ 与 server/ 的 ts/tsx，
//     行内字符串字面量里出现中文就算命中；命中项只有两种合法去处——
//     要么在 src/shared/text/ 字典里，要么在 scripts/text-allow.json 里有明确理由。
//  ② 字典本身要干净：每个 key 都得被真的引用（`t('域.名')`），也不许有代码引了字典里没有的 key。
//
// 用法：node scripts/text-audit.mjs            → 检查，有问题就 exit 1
//       node scripts/text-audit.mjs --report   → 只报告，不改退出码
//       node scripts/text-audit.mjs --baseline → 把当前未迁文件按「待迁」写回豁免清单
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['src', 'server'];
const TEXT_DIR = 'src/shared/text';
const ALLOW_PATH = 'scripts/text-allow.json';
const mode = process.argv.includes('--baseline') ? 'baseline' : process.argv.includes('--report') ? 'report' : 'check';

const files = [];
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(name)) files.push(full.replace(/\\/g, '/'));
  }
};
for (const root of ROOTS) walk(root);

/** 去掉整行注释与行尾的 // 注释，只看真正会执行的代码里的字符串。 */
const codeOnly = line => {
  const trimmed = line.trim();
  if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return '';
  return line.replace(/\/\/(?![^'"]*['"])[^\n]*$/, '');
};
// 词条 key 长这样（`域.小写蛇形`），它不是文本内容，不能算「写死的中文」——
// 比如 t(condition ? 'engine.label.warp' : 'engine.label.walk') 这种按条件选词条的写法。
const isTextKey = value => /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(value);
const literalsWithCjk = line => ((codeOnly(line).match(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g) ?? [])
  .filter(item => /[一-鿿]/.test(item) && !isTextKey(item.slice(1, -1))));

// 豁免清单：exact → 理由；以 / 结尾的按目录前缀豁免
let allow = {};
if (existsSync(ALLOW_PATH)) allow = JSON.parse(readFileSync(ALLOW_PATH, 'utf8'));
const allowReason = file => {
  if (allow[file]) return allow[file];
  for (const [key, value] of Object.entries(allow)) if (key.endsWith('/') && file.startsWith(key)) return `${value}（按 ${key} 目录豁免）`;
  return '';
};

const hits = new Map();
for (const file of files) {
  if (file.startsWith(`${TEXT_DIR}/`)) continue;
  const count = readFileSync(file, 'utf8').split(/\r?\n/).reduce((all, line) => all + literalsWithCjk(line).length, 0);
  if (count) hits.set(file, count);
}
const uncovered = [...hits].filter(([file]) => !allowReason(file));
const covered = [...hits].filter(([file]) => allowReason(file));
const stale = Object.keys(allow).filter(key => !key.endsWith('/') && !hits.has(key));
const totalHits = [...hits.values()].reduce((all, count) => all + count, 0);
const uncoveredTotal = uncovered.reduce((all, [, count]) => all + count, 0);

// 字典自检：key 必须被引用，引用的 key 必须存在
const { texts } = await import(`../${TEXT_DIR}/entries.ts`);
const keys = Object.keys(texts);
const keyPattern = /['"`]([a-z][a-z0-9_]*\.[a-z0-9_.]+)['"`]/g;
const referenced = new Set();
for (const file of [...files, ...readdirSync(TEXT_DIR).filter(name => name.endsWith('.ts')).map(name => `${TEXT_DIR}/${name}`)]) {
  // 字典文件里每行的开头就是 `'key':`，那一条**不算引用**。以前没把它剥掉，
  // 于是每个 key 都被自己那行「引用」了一次，「没人引用的 key」这一项永远是 0，等于没查。
  // 字典之间把某个 key 当值引用（拼句、回退表）仍然算引用。
  const source = file.startsWith(`${TEXT_DIR}/`)
    ? readFileSync(file, 'utf8').replace(/^ {2}'[a-z][a-z0-9_.]*' ?: ?/gm, '')
    : readFileSync(file, 'utf8');
  for (const match of source.matchAll(keyPattern)) if (keys.includes(match[1])) referenced.add(match[1]);
}
const unused = keys.filter(key => !referenced.has(key));
const bogus = new Set();
for (const file of files) {
  // 只认真正在调用的 t(...)：注释里举的例子（core.ts 的用法说明）不算引用。
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!codeOnly(line)) continue;
    for (const match of line.matchAll(/\b(?:t|tx|textRaw)\(\s*['"`]([a-z0-9_.]+)['"`]/g)) if (!keys.includes(match[1])) bogus.add(`${file}: ${match[1]}`);
  }
}

const pendingFiles = covered.filter(([file]) => String(allowReason(file)).startsWith('待迁'));

if (mode === 'baseline') {
  const next = {};
  for (const [file, count] of [...hits].sort((a, b) => b[1] - a[1])) next[file] = allow[file] ?? `待迁：本波未处理（${count} 处）`;
  for (const [key, value] of Object.entries(allow)) if (key.endsWith('/') || hits.has(key)) next[key] = allow[key] ?? value;
  writeFileSync(ALLOW_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  const nextPending = Object.entries(next).filter(([key, value]) => hits.has(key) && !key.endsWith('/') && String(value).startsWith('待迁')).length;
  console.log(`已写回 ${ALLOW_PATH}：${Object.keys(next).length} 条（其中待迁 ${nextPending} 个文件）`);
  process.exit(0);
}

console.log(`文本词条核对（${mode}）`);
console.log(`  字典词条 ${keys.length} 条，分布在 ${readdirSync(TEXT_DIR).filter(name => name.endsWith('.ts') && name !== 'index.ts' && name !== 'core.ts' && name !== 'entries.ts').length} 个域文件`);
console.log(`  逻辑侧中文残留 ${totalHits} 处 / ${hits.size} 个文件；未登记豁免 ${uncovered.length} 个文件（${uncoveredTotal} 处）`);
if (uncovered.length) console.log(uncovered.slice(0, 12).map(([file, count]) => `    · ${file}  ${count} 处`).join('\n'));
if (stale.length) console.log(`  豁免清单里已无命中的条目 ${stale.length} 条：${stale.slice(0, 6).join(', ')}`);
if (unused.length) console.log(`  字典里没人引用的 key ${unused.length} 条：${unused.slice(0, 8).join(', ')}`);
if (bogus.size) console.log(`  代码引用了字典里不存在的 key ${bogus.size} 处：${[...bogus].slice(0, 6).join(' | ')}`);
for (const [key, value] of Object.entries(texts)) {
  const placeholders = [...value.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(match => match[1]);
  const badBrace = /\{(?![A-Za-z0-9_]+\})[^}]*\}/.test(value);
  if (badBrace) console.log(`  词条占位符写法可疑：${key} → ${value}`);
  if (/undefined|null|\[object Object\]/.test(value)) console.log(`  词条值里出现了不该有的字样：${key} → ${value}`);
  void placeholders;
}
console.log(`  已登记待迁 ${pendingFiles.length} 个文件，已豁免 ${covered.length - pendingFiles.length} 个文件`);

if (mode === 'report') process.exit(0);
const failed = uncovered.length || stale.length || unused.length || bogus.size;
console.log(failed ? '核对未通过。' : '核对通过：逻辑里没有未登记的写死中文，字典也没有死 key。');
process.exit(failed ? 1 : 0);
