// FB-141（真人 2026-12-15：「复制子图时一部分节点引用会出错」——复制卡片之后子图消失、
// 「当前储备实例」的上下文断开、提示「使用不存在的端口」、沙盒照旧能用但图检测过不去）。
// 复现探针 `.cache/repro-fb141.ts` 钉住的三处引用全部要跟着副本走：
// ① 主图与各卡内储备页共享的子图／记录／局部变量 ID 必须对齐（shareGraphLibrary 的不变量）；
// ② 卡片的「费用计算」子图绑定（costGraphId）；③ 常驻节点上的「卡片条件」子图（conditionGraphId）。
import { describe, expect, it } from 'vitest';
import type { CardDefinition, Definition, ReserveDefinition, SubgraphDefinition } from '../src/shared/types';
import { samplePack, toCatalog } from '../src/shared/sample';
import { copyDefinitions } from '../src/workshop/copyWorks';
import { compileEffectGraph } from '../src/shared/graph/compiler';
import { synchronizeCardLibrary } from '../src/shared/graph/library';
import { dynamicCostPatch } from '../src/shared/cardCost';
import { subgraphReference, validateSharedSubgraphs } from '../src/shared/graph/sharedSubgraphs';
import { createGraph, createNode, graphId, type EffectGraph, type EffectGraphDocument } from '../src/shared/graph/types';

const errors = (document: EffectGraphDocument, definition: Definition) =>
  compileEffectGraph(document, definition).diagnostics.filter(issue => issue.severity === 'error').map(issue => issue.message);

const seedCard = (): CardDefinition => {
  const catalog = toCatalog(samplePack());
  return structuredClone(catalog.cards['seed-brave']);
};
const doc = (graphs: EffectGraph[]): EffectGraphDocument => ({ version: 2, graphs, variables: [], records: [] });

describe('copyDefinitions keeps every graph reference alive (FB-141)', () => {
  it('aligns shared subgraph IDs between the main graph and every inline reserve page, in both directions', () => {
    const card = seedCard();
    // 主图：onPlay 事件图＋一颗执行子图（1 进 1 出）。主图的调用节点也接上——反方向那一刀要用。
    const mainEvent = createGraph('event', '使用卡片时', 'onPlay');
    const shared = createGraph('procedure', '共享子图');
    const sharedEntry = shared.nodes[0];
    const sharedReturn = createNode('return', { x: 600, y: 120 });
    shared.inputs.push({ id: graphId('p'), label: '入参', type: { kind: 'number' } });
    shared.outputs.push({ id: graphId('p'), label: '结果', type: { kind: 'number' } });
    shared.nodes.push(sharedReturn);
    shared.edges.push({ id: graphId('e'), source: sharedEntry.id, sourcePort: 'next', target: sharedReturn.id, targetPort: 'in', kind: 'exec' });
    shared.edges.push({ id: graphId('e'), source: sharedEntry.id, sourcePort: shared.inputs[0].id, target: sharedReturn.id, targetPort: shared.outputs[0].id, kind: 'data' });
    const mainCall = createNode('call', { x: 300, y: 120 }); mainCall.config.graphId = shared.id;
    const mainConstant = createNode('literal', { x: 100, y: 200 }); mainConstant.config.valueType = 'finite'; mainConstant.values.value = 2;
    mainEvent.nodes.push(mainCall, mainConstant);
    mainEvent.edges.push(
      { id: graphId('e'), source: mainEvent.nodes[0].id, sourcePort: 'next', target: mainCall.id, targetPort: 'in', kind: 'exec' },
      { id: graphId('e'), source: mainConstant.id, sourcePort: 'value', target: mainCall.id, targetPort: shared.inputs[0].id, kind: 'data' },
    );
    // 卡内储备页：onReserveGain 事件图＋共享子图的**同 ID 副本**（shareGraphLibrary 之后的形态）
    // ＋「当前储备实例」上下文接「结束储备实例」＋一颗走执行线的调用节点。
    const reserveEvent = createGraph('event', '获得此效果时', 'onReserveGain');
    const reserveShared = structuredClone(shared);
    const reserveContext = createNode('context', { x: 200, y: 300 }); reserveContext.config.key = 'reserve';
    const endReserve = createNode('action:endReserveInstance', { x: 500, y: 300 });
    const reserveCall = createNode('call', { x: 200, y: 500 }); reserveCall.config.graphId = shared.id;
    const reserveConstant = createNode('literal', { x: 40, y: 560 }); reserveConstant.config.valueType = 'finite'; reserveConstant.values.value = 1;
    reserveEvent.nodes.push(reserveContext, endReserve, reserveCall, reserveConstant);
    reserveEvent.edges.push(
      { id: graphId('e'), source: reserveEvent.nodes[0].id, sourcePort: 'next', target: reserveCall.id, targetPort: 'in', kind: 'exec' },
      { id: graphId('e'), source: reserveConstant.id, sourcePort: 'value', target: reserveCall.id, targetPort: shared.inputs[0].id, kind: 'data' },
      { id: graphId('e'), source: reserveCall.id, sourcePort: 'next', target: endReserve.id, targetPort: 'in', kind: 'exec' },
      { id: graphId('e'), source: reserveContext.id, sourcePort: 'value', target: endReserve.id, targetPort: 'reserve', kind: 'data' },
    );
    card.effectGraph = doc([mainEvent, shared]);
    const reserve: ReserveDefinition = { ...card.inlineReserves![0], effectGraph: doc([reserveEvent, reserveShared]) };
    card.inlineReserves = [reserve];
    expect(errors(card.effectGraph, card)).toEqual([]);
    expect(errors(reserve.effectGraph!, reserve)).toEqual([]);

    const [copy] = copyDefinitions([card]) as CardDefinition[];
    const copiedReserve = copy.inlineReserves![0];
    // 共享子图在每一页都落到同一个新 ID——这正是「各页函数同 ID」的不变量。
    const mainShared = copy.effectGraph!.graphs.find(graph => graph.kind === 'procedure')!;
    expect(copiedReserve.effectGraph!.graphs.find(graph => graph.kind === 'procedure')!.id).toBe(mainShared.id);
    expect(errors(copy.effectGraph!, copy)).toEqual([]);
    expect(errors(copiedReserve.effectGraph!, copiedReserve)).toEqual([]);

    // 打开副本那一刻的回写（user=false 的那次 publish）：各页函数库统一成主图那份——引用仍要落得到。
    const synced = synchronizeCardLibrary(copy, copy.effectGraph!) as CardDefinition;
    expect(errors(synced.effectGraph!, synced)).toEqual([]);
    expect(errors(synced.inlineReserves![0].effectGraph!, synced.inlineReserves![0])).toEqual([]);
    const copiedCall = synced.inlineReserves![0].effectGraph!.graphs.flatMap(graph => graph.nodes).find(node => node.type === 'call')!;
    expect(synced.inlineReserves![0].effectGraph!.graphs.some(graph => graph.id === String(copiedCall.config.graphId))).toBe(true);

    // 反方向：先编辑储备页再回写——主图那份函数库换成储备页的，主图里的调用也要落得到。
    const reserveFirst = synchronizeCardLibrary(copy, copiedReserve.effectGraph!) as CardDefinition;
    expect(errors(reserveFirst.effectGraph!, reserveFirst)).toEqual([]);
    expect(reserveFirst.effectGraph!.graphs.some(graph => graph.id === mainShared.id)).toBe(true);
  });

  it('remaps the dynamic-cost graph binding of a copied card', () => {
    const card = { ...seedCard(), effectGraph: doc([createGraph('event', '使用卡片时', 'onPlay')]) };
    const priced = { ...card, ...dynamicCostPatch(card, true) };
    expect(priced.costGraphId && priced.effectGraph!.graphs.some(graph => graph.id === priced.costGraphId)).toBe(true);
    const [copy] = copyDefinitions([priced]) as CardDefinition[];
    expect(copy.costGraphId).toBeTruthy();
    expect(copy.effectGraph!.graphs.some(graph => graph.id === copy.costGraphId)).toBe(true);
    expect(errors(copy.effectGraph!, copy)).toEqual([]);
  });

  it('remaps the card-condition subgraph reference inside passive graphs', () => {
    // 常驻图只有 GIFT／BANNER 卡支持（effectRoots 的 sustainedCard）——这里用 GIFT 那档。
    const card = { ...seedCard(), cardType: 'gift' as const };
    const condition = createGraph('function', '卡片条件');
    const conditionEntry = condition.nodes[0];
    const conditionReturn = createNode('return', { x: 600, y: 120 });
    const flag = createNode('literal', { x: 400, y: 220 }); flag.config = { valueType: 'boolean' }; flag.values = { value: true };
    condition.inputs.push({ id: graphId('p'), label: '卡片', type: { kind: 'object', object: 'card' } });
    condition.outputs.push({ id: graphId('p'), label: '满足', type: { kind: 'boolean' } });
    condition.nodes.push(conditionReturn, flag);
    condition.edges.push({ id: graphId('e'), source: conditionEntry.id, sourcePort: 'next', target: conditionReturn.id, targetPort: 'in', kind: 'exec' });
    condition.edges.push({ id: graphId('e'), source: flag.id, sourcePort: 'value', target: conditionReturn.id, targetPort: condition.outputs[0].id, kind: 'data' });
    const passive = createGraph('passive', '常驻生效');
    const restrict = createNode('action:restrictCardUse', { x: 300, y: 120 });
    restrict.config = { ...restrict.config, mode: 'canOnly', conditionGraphId: condition.id };
    passive.nodes.push(restrict);
    passive.edges.push(
      { id: graphId('e'), source: passive.nodes[0].id, sourcePort: 'next', target: restrict.id, targetPort: 'in', kind: 'exec' },
      // 「对象」那格接常驻图自带的「自己」（与 card-condition 那条用例同一接法），不然编译期报「缺少输入」。
      { id: graphId('e'), source: passive.nodes[0].id, sourcePort: 'self', target: restrict.id, targetPort: 'target', kind: 'data' },
    );
    card.effectGraph = doc([passive, condition]);
    expect(errors(card.effectGraph, card)).toEqual([]);
    const [copy] = copyDefinitions([card]);
    const copiedRestrict = copy.effectGraph!.graphs.flatMap(graph => graph.nodes).find(node => node.type === 'action:restrictCardUse')!;
    expect(copy.effectGraph!.graphs.some(graph => graph.id === String(copiedRestrict.config.conditionGraphId))).toBe(true);
    expect(errors(copy.effectGraph!, copy)).toEqual([]);
  });

  it('follows shared subgraph works into a batch copy and resolves them in the copy', () => {
    // 批量复制把「共享子图作品」与调用它的卡片一起带走：卡片里的 subgraphId 要指向副本那份作品。
    const fnGraph = createGraph('function', '共享计算');
    const work: SubgraphDefinition = { id: 'sub-work', name: '共享计算', author: '', description: '', revision: 1, scripts: [], kind: 'subgraph', entryGraphId: fnGraph.id,
      effectGraph: doc([fnGraph]) };
    const card = { ...seedCard(), effectGraph: doc([createGraph('event', '使用卡片时', 'onPlay')]) };
    const call = createNode('call'); Object.assign(call.config, subgraphReference(work));
    card.effectGraph.graphs[0].nodes.push(call);
    expect(() => validateSharedSubgraphs([card], { subgraphs: { [work.id]: work } })).not.toThrow();
    const [copiedCard, copiedWork] = copyDefinitions([card, work]) as [CardDefinition, SubgraphDefinition];
    const copiedCall = copiedCard.effectGraph!.graphs.flatMap(graph => graph.nodes).find(node => node.type === 'call')!;
    expect(String(copiedCall.config.subgraphId)).toBe(copiedWork.id);
    expect(() => validateSharedSubgraphs([copiedCard], { subgraphs: { [copiedWork.id]: copiedWork } })).not.toThrow();
    expect(errors(copiedCard.effectGraph!, copiedCard)).toEqual([]);
  });
});
