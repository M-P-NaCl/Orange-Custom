import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nodeDefinitions } from '../src/shared/graph/registry';
import { catalogIdentityText, createNodeCatalog, nodePresets } from '../src/workshop/nodeCatalog';
import { nodeCatalogProblems } from '../src/workshop/nodeCatalogAudit';
import { compareCategories, metadataFor } from '../src/shared/graph/catalogMetadata';

// Validate the common metadata before producing or checking any documentation.
const problems = nodeCatalogProblems();
if (problems.length) throw new Error(problems.join('\n'));
// Keep this section reproducible without loading a player's library or save data.
const target = fileURLToPath(new URL('../docs/NODES.md', import.meta.url));
const begin = '<!-- node-inventory:start -->', end = '<!-- node-inventory:end -->';
const groups = new Map<string, typeof nodeDefinitions>();
for (const node of [...nodeDefinitions].sort((a, b) => compareCategories(metadataFor(a.type), metadataFor(b.type)))) groups.set(node.category, [...(groups.get(node.category) ?? []), node]);
const kits = nodeDefinitions.filter(node => node.type.startsWith('kit:')).length;
const catalog = createNodeCatalog(undefined, undefined, [], true);
const lines = [begin, '', `注册表共 **${nodeDefinitions.length}** 种节点：基础节点 **${nodeDefinitions.length - kits}** 种、便捷节点（\`kit:\`）**${kits}** 种；最终目录共 **${new Set(nodeDefinitions.map(node => node.category.split('/')[0])).size}** 个大类、**${groups.size}** 个末级目录。`, '',
  '| 当前目录 | 数量 |', '| --- | ---: |', ...[...groups].map(([category, nodes]) => `| ${category} | ${nodes.length} |`), '',
  '模式：pure＝按需求值；action＝执行动作；control＝控制流程；entry＝入口。只读标记是注册表默认值，变量作用域、调用目标和图的上下文还会进一步限制可用性。', '',
  '| 当前目录 | 节点名称 | 稳定类型 ID | 模式 | 默认只读可用 | 添加方式 |', '| --- | --- | --- | --- | --- | --- |'];
for (const [category, nodes] of groups) for (const node of nodes) {
  const availability = catalogIdentityText(catalog.find(item => item.key === node.type)!);
  lines.push(`| ${category} | ${node.label} | \`${node.type}\` | ${node.mode} | ${node.passive ? '是' : '否'} | ${availability} |`);
}
const presets = nodePresets();
lines.push('', `固定配置快捷入口 **${presets.length}** 项（不计入注册节点数量；文本目录仅用于快捷入口）：`, '',
  '| 快捷入口 | 添加目录 | 实际类型 | 预设配置 |', '| --- | --- | --- | --- |',
  ...presets.map(item => `| ${item.label} | ${item.category} | \`${item.type}\` | \`${JSON.stringify(item.config)}\` |`), '', end);
const section = lines.join('\n');
const document = readFileSync(target, 'utf8').replaceAll('\r\n', '\n');
const start = document.indexOf(begin), stop = document.indexOf(end);
if (start < 0 || stop < start) throw new Error('Missing node inventory markers');
const updated = document.slice(0, start) + section + document.slice(stop + end.length);
if (process.argv.includes('--write')) {
  writeFileSync(target, updated);
  console.log(`Updated docs/NODES.md: ${nodeDefinitions.length} nodes, ${groups.size} folders`);
} else if (process.argv.includes('--check')) {
  if (updated !== document) throw new Error('Node inventory changed; run npx tsx scripts/node-inventory.ts --write');
  console.log(`Node inventory matches: ${nodeDefinitions.length} nodes, ${groups.size} folders`);
} else console.log(section);
