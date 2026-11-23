// 验收流程优化前的现状测量：五套浏览器每一套花多久、check/unit/build 各多久。
// 跑法：node .cache/verify-audit.mjs [日志文件…]（默认读 .cache/fb094-opt1-wave3.log）
import { readFileSync, existsSync } from 'node:fs';
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['.cache/fb094-opt1-wave3.log'];
for (const file of files) {
  if (!existsSync(file)) { console.log(`（没有 ${file}）`); continue; }
  // PowerShell 的 Tee-Object 写出来的是 UTF-16LE，node 直接按 utf8 读会得到一堆 \u0000，正则全不匹配。
  const raw = readFileSync(file);
  const text = (raw.includes(0) ? raw.toString('utf16le') : raw.toString('utf8')).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const byFile = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(ok|x)\s+\d+\s+tests[\\/]+e2e[\\/]+([\w-]+)\.spec\.ts:.*\((\d+(?:\.\d+)?)(ms|s|m)\)\s*$/.exec(line.trimEnd());
    if (!m) continue;
    let seconds = Number(m[3]);
    if (m[4] === 'ms') seconds /= 1000;
    if (m[4] === 'm') seconds *= 60;
    const entry = byFile.get(m[2]) ?? { count: 0, seconds: 0, slowest: 0, red: 0 };
    entry.count++; entry.seconds += seconds; entry.slowest = Math.max(entry.slowest, seconds);
    if (m[1] === 'x') entry.red++;
    byFile.set(m[2], entry);
  }
  console.log(`\n### ${file}`);
  let total = 0;
  for (const [name, entry] of [...byFile].sort((a, b) => b[1].seconds - a[1].seconds)) {
    total += entry.seconds;
    console.log(`${name.padEnd(14)} ${String(entry.count).padStart(3)} 项  ${entry.seconds.toFixed(0).padStart(4)} 秒  最慢单项 ${entry.slowest.toFixed(1)}s  红 ${entry.red}`);
  }
  console.log(`${'合计'.padEnd(13)} ${String([...byFile.values()].reduce((n, e) => n + e.count, 0)).padStart(3)} 项  ${total.toFixed(0).padStart(4)} 秒（进程内测试时间，不含起服务与浏览器启动的开销）`);
}
