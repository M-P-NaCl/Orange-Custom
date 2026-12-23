import type { Definition } from '../types';
import { supportsInlineReserves } from '../inlineReserves';
import { graphId, type EffectGraphDocument } from './types';
import { migrateLegacyEffects } from './migration';

/**
 * 把共享库（计算／执行子图、记录、local 变量）从 `shared` 并进 `document`：
 * 根图留 `document` 自己的，共享库取 `shared` 的；`preserve` 里有、而 `shared` 里没有的
 * 共享项也补回来（`shared` 同 ID 的版本优先）。`preserve` 只给「编辑页不是主作品」
 * 那条路用——主作品没保存的改动（开动态费用生成的费用图等）只存在主作品那份文档里，
 * 储备页发布时不能把它挤掉。
 */
export function shareGraphLibrary(document: EffectGraphDocument, shared: EffectGraphDocument, preserve?: EffectGraphDocument): EffectGraphDocument {
  const functions = shared.graphs.filter(g => g.kind === 'function' || g.kind === 'procedure');
  if (preserve) for (const graph of preserve.graphs) if ((graph.kind === 'function' || graph.kind === 'procedure') && !functions.some(item => item.id === graph.id)) functions.push(structuredClone(graph));
  const localVariables = shared.variables.filter(v => v.scope === 'local');
  if (preserve) for (const variable of preserve.variables) if (variable.scope === 'local' && !localVariables.some(item => item.id === variable.id)) localVariables.push(structuredClone(variable));
  const records = structuredClone(shared.records);
  if (preserve) for (const record of preserve.records) if (!records.some(item => item.id === record.id)) records.push(structuredClone(record));
  const roots = structuredClone(document.graphs.filter(g => g.kind !== 'function' && g.kind !== 'procedure'));
  const occupied = new Set(functions.flatMap(g => [g.id, ...g.nodes.map(n => n.id)]));
  for (const graph of roots) {
    if (occupied.has(graph.id)) graph.id = graphId('g');
    occupied.add(graph.id);
    const renamed = new Map<string, string>();
    for (const node of graph.nodes) { if (occupied.has(node.id)) { const previous = node.id; node.id = graphId(); renamed.set(previous, node.id); } occupied.add(node.id); }
    for (const node of graph.nodes) if (node.group) node.group = renamed.get(node.group) ?? node.group;
    for (const edge of graph.edges) { edge.source = renamed.get(edge.source) ?? edge.source; edge.target = renamed.get(edge.target) ?? edge.target; }
  }
  return { ...document, graphs: [...roots, ...structuredClone(functions)], records, variables: [...document.variables.filter(v => v.scope !== 'local'), ...structuredClone(localVariables)] };
}
/**
 * 作品主图编辑后，把子图 / 结构 / local 变量同步给它携带的每一张卡内储备。
 * FB-054：卡片与角色都有这个容器，函数名里的 card 是历史叫法，判定按 `supportsInlineReserves` 走。
 * 编辑页是储备时，主作品那份文档里独有的共享项（开动态费用生成的费用图等）要保留：
 * `patchEffectPage` 先把 `edited` 落进被编辑的那一页，所以 `definition.effectGraph === edited`
 * 当且仅当编辑的是主作品页；不是主作品页时就以主作品那份文档为 `preserve`。
 */
export function synchronizeCardLibrary(definition: Definition, edited: EffectGraphDocument): Definition {
  if (!supportsInlineReserves(definition)) return definition;
  const mainDocument = migrateLegacyEffects(definition).document;
  const preserve = definition.effectGraph === edited ? undefined : mainDocument;
  return { ...definition,
    effectGraph: shareGraphLibrary(mainDocument, edited, preserve),
    inlineReserves: definition.inlineReserves?.map(r => ({ ...r, effectGraph: shareGraphLibrary(migrateLegacyEffects(r).document, edited, preserve) })),
  };
}
