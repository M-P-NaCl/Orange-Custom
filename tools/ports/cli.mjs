#!/usr/bin/env node
/**
 * 端口检测与关闭工具 命令行（真人 2026-12-21）。
 *
 *   list [筛选…]            看项目各端口占没占、谁占的（默认全部；筛选＝family 名或端口号）
 *   close [筛选…] [--dry]   关掉选中端口背后的进程（--dry 只预览不动手）
 *
 * 不带筛选＝全部。例：`close 界面工具`、`close 24572 24580`、`close 游戏 反馈表`。
 * 关闭是硬结束（Windows `taskkill /T /F`，连子进程一起）；要游戏优雅存档走它自己的退出。
 */
import { FAMILIES, close, scan } from './lib.mjs';

const HELP = `端口检测与关闭工具（该项目涉及的端口，含各类工具）

  list [筛选…]              看端口占用（筛选＝family 名或端口号，可多个；空＝全部）
  close [筛选…] [--dry]     关掉占用进程（--dry 只预览）

family：${FAMILIES.join(' / ')}
例：node tools/ports/cli.mjs list 界面工具
    node tools/ports/cli.mjs close 界面工具
    node tools/ports/cli.mjs close 24572 24580
    node tools/ports/cli.mjs close --dry`;

/** 东亚宽字符按两列计，命令行表格才对得齐。 */
function displayWidth(text) {
  let width = 0;
  for (const char of String(text)) width += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(char) ? 2 : 1;
  return width;
}
function padCell(text, width) {
  const value = String(text ?? '');
  const clipped = displayWidth(value) > width ? `${value.slice(0, Math.max(1, width - 3))}…` : value;
  return clipped + ' '.repeat(Math.max(1, width - displayWidth(clipped)));
}

function printRows(rows) {
  if (!rows.length) { console.log('（没有匹配的端口）'); return; }
  const widths = [7, 9, 26, 8, 16];
  console.log(['端口', '状态', '用途', 'PID', '占用者'].map((cell, index) => padCell(cell, widths[index])).join('').trimEnd());
  console.log('-'.repeat(Math.min(96, widths.reduce((sum, width) => sum + width + 1, 0))));
  for (const row of rows) {
    console.log([
      padCell(row.port, widths[0]),
      padCell(row.used ? '占用' : '空闲', widths[1]),
      padCell(`${row.family} · ${row.label}`, widths[2]),
      padCell(row.used ? row.pid : '—', widths[3]),
      padCell(row.used ? row.occupant : '', widths[4]),
    ].join(' '));
  }
  const used = rows.filter(row => row.used).length;
  console.log(`\n共 ${rows.length} 个端口，占用 ${used} 个。`);
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'list';
  const flags = new Set(argv.filter(token => token.startsWith('--')));
  const filters = argv.slice(command === 'list' || command === 'close' ? 1 : 0).filter(token => !token.startsWith('--'));
  if (flags.has('--help') || flags.has('-h') || command === 'help') { console.log(HELP); return; }

  if (command === 'list' || command === 'scan') {
    printRows(await scan({ filters }));
    return;
  }

  if (command === 'close') {
    const dry = flags.has('--dry');
    const { rows, inUse, results } = await close({ filters });
    if (!inUse.length) { console.log('选中的端口都空着，没什么可关。'); return; }
    if (dry) {
      console.log(`--dry：会关这些（${inUse.length} 个端口、${results.length} 个进程）：`);
      for (const row of inUse) console.log(`  ${row.port}（${row.family} · ${row.label}）→ PID ${row.pid} ${row.occupant}`);
      return;
    }
    for (const result of results) {
      console.log(`${result.ok ? '已关' : '没关掉'} PID ${result.pid}（${result.occupant}）：端口 ${result.ports.join('、')}`);
    }
    // 停一下再回扫，确认端口真释放了（taskkill 之后套接字回收要一点时间）。
    await new Promise(resolve => setTimeout(resolve, 600));
    const after = (await scan({ filters })).filter(row => row.used);
    if (after.length) { console.log(`\n还有 ${after.length} 个端口占着：${after.map(row => `${row.port}(${row.occupant})`).join('、')}`); process.exitCode = 1; }
    else console.log('\n选中的端口都已释放。');
    return;
  }

  console.error(`未知命令：${command}`);
  console.log(HELP);
  process.exitCode = 2;
}

main();
