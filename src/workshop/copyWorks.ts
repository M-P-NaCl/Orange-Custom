import type { Definition } from '../shared/types';
import { authoredContentLinks, contentLinkMarkup } from '../shared/contentLinks';
import { walkEffectNodes } from '../shared/effectNodes';
import { cloneGraphDocument, graphDocumentIds } from '../shared/graph/editing';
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
  // FB-141（真人 2026-12-15：「复制卡片了之后，我的子图有的是消失了……提示使用不存在的端口」）：
  // 带卡内储备的作品里，主图与每一页储备共用同一套子图／记录／局部变量 ID（`shareGraphLibrary` 的不变量）。
  // 逐页各克隆一份会让共享子图在每一页拿到**不同**的新 ID——打开副本那一刻 `synchronizeCardLibrary`
  // 把各页的函数库统一成主图那份，储备页里的调用节点就指向一张已不存在的图（「请选择子图」／坏端口）。
  // 所以主图与每一页共用同一张 ID 表：命中的（共享子图等）落到同一个新 ID，各页独有的才各自拿新 ID。
  function rewrite(definition: Definition, sharedIds?: ReadonlyMap<string, string>) {
    definition.id = remap(definition.id);
    delete definition.workspace;
    if (definition.kind === 'subgraph') {
      const entry = definition.effectGraph.graphs.findIndex(graph => graph.id === definition.entryGraphId);
      definition.effectGraph = cloneGraphDocument(definition.effectGraph, definition.entryGraphId);
      definition.entryGraphId = definition.effectGraph.graphs[entry].id;
      remapGraphReferences(definition.effectGraph, ids);
    } else if (definition.effectGraph) {
      // FB-141：「费用计算」子图的入参端口按 ID 绑定（引擎按 user／card／base／game 同名喂参数）——
      // 主图重编号时那张图的端口要稳住（stablePortGraphId），否则副本的费用图四个入参全成了「不认识的端口」。
      definition.effectGraph = cloneGraphDocument(definition.effectGraph, definition.kind === 'card' ? definition.costGraphId : undefined, sharedIds);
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
    const sharedIds = supportsInlineReserves(copy) && copy.effectGraph ? graphDocumentIds(copy.effectGraph, copy.kind === 'card' ? copy.costGraphId : undefined) : undefined;
    rewrite(copy, sharedIds);
    // FB-141：「费用来自动态计算」绑的那张专属子图在主图里（`costGraphId` 指向图 ID）——
    // 主图重编号之后这条绑定也要跟着重映射，否则副本的动态费用当场报「找不到费用计算子图」。
    if (sharedIds && copy.kind === 'card' && copy.costGraphId) copy.costGraphId = sharedIds.get(copy.costGraphId) ?? copy.costGraphId;
    if (supportsInlineReserves(copy)) for (const reserve of copy.inlineReserves ?? []) rewrite(reserve, sharedIds ? new Map(sharedIds) : undefined);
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
