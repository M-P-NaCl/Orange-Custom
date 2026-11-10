// FB-046：npm 脚本入口。核对脚本本身用 TypeScript 写（要 import src/shared/text 的字典，
// 源码里的 import 都不带扩展名，只有项目自带的 tsx 能解析），所以这里借 devDependency 里的 tsx 起。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const candidates = [
  join('node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx'),
  join('node_modules', 'tsx', 'dist', 'cli.mjs'),
];
const bin = candidates.find(path => existsSync(path));
if (!bin) {
  console.error('找不到 tsx（devDependency）。先跑 npm install，再用 npm run check:text。');
  process.exit(2);
}
const args = bin.endsWith('.mjs') ? [bin, 'scripts/text-audit.mjs', ...process.argv.slice(2)] : ['scripts/text-audit.mjs', ...process.argv.slice(2)];
// .cmd 必须由 cmd.exe 解释，所以 shell: true；参数都是固定字符串与脚本自带的开关，没有注入面。
const result = spawnSync(bin, args, { stdio: 'inherit', shell: bin.endsWith('.cmd') });
process.exit(result.status ?? 1);
