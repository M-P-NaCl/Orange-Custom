import type { Definition } from '../shared/types';
import { authoredContentLinks, contentLinkMarkup } from '../shared/contentLinks';
import { walkEffectNodes } from '../shared/effectNodes';
import { cloneGraphDocument } from '../shared/graph/editing';
import { remapGraphReferences } from '../shared/graph/migration';
import { supportsInlineReserves } from '../shared/inlineReserves';
import { t } from '../shared/text';

// 复制作品并自动重映射引用：批量复制（Workshop）与 FB-047 的「保留双方：未采用的版本另存副本加入房间」
// 共用这一份口径——两处都必须做到「换了 ID 之后，节点图里的引用、说明里的跳转链接、脚本里的
// 储备 / 卡片 ID、地图的 Boss / 野怪 / 布雷 / 孢子、角色的 Hyper 卡」一起跟着走，否则副本会指向原作。
const newId = (kind: string) => `${kind}-${crypto.randomUUID().slice(0, 12)}`;

export function copyDefinitions(items: Definition[], nameSuffix = t('workshop.s223')): Definition[] {
  const ids = new Map<string, string>();
  for (const item of items) {
    ids.set(item.id, newId(item.kind));
    // FB-054：卡片与角色都能带卡内储备，复制时这一层的 ID 同样要换（否则副本会指回原作的储备）。
    if (supportsInlineReserves(item)) for (const reserve of item.inlineReserves ?? []) ids.set(reserve.id, newId('reserve'));
  }
  const remap = (id: string) => ids.get(id) ?? id;
  function rewrite(definition: Definition) {
    definition.id = remap(definition.id);
    delete definition.workspace;
    if (definition.kind === 'subgraph') {
      const entry = definition.effectGraph.graphs.findIndex(graph => graph.id === definition.entryGraphId);
      definition.effectGraph = cloneGraphDocument(definition.effectGraph, definition.entryGraphId);
      definition.entryGraphId = definition.effectGraph.graphs[entry].id;
      remapGraphReferences(definition.effectGraph, ids);
    } else if (definition.effectGraph) {
      definition.effectGraph = cloneGraphDocument(definition.effectGraph);
      remapGraphReferences(definition.effectGraph, ids);
    }
    definition.description = authoredContentLinks(definition.description).map(part => typeof part === 'string'
      ? part : contentLinkMarkup(part.kind, part.label, remap(part.id))).join('');
    for (const body of [...definition.scripts.map(script => script.body), definition.passiveEffect?.body ?? []]) walkEffectNodes(body, node => {
      if (node.op === 'grantReserve' || node.op === 'endReserve' || node.op === 'reserveLayers' || node.op === 'consumeReserve') node.reserveId = remap(node.reserveId);
      if (node.op === 'giveCard') node.cardId = remap(node.cardId);
    });
  }
  return items.map(item => {
    const copy = structuredClone(item);
    copy.name = `${item.name.slice(0, 75)}${nameSuffix}`;
    copy.revision = 1;
    rewrite(copy);
    if (supportsInlineReserves(copy)) for (const reserve of copy.inlineReserves ?? []) rewrite(reserve);
    if (copy.kind === 'character' && copy.hyperId) copy.hyperId = remap(copy.hyperId);
    if (copy.kind === 'map') {
      copy.bossId = remap(copy.bossId);
      copy.wildIds = copy.wildIds.map(remap);
      if (copy.mineCardId) copy.mineCardId = remap(copy.mineCardId);
      if (copy.sporeCardIds) copy.sporeCardIds = copy.sporeCardIds.map(remap);
    }
    return copy;
  });
}
