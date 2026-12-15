// FB-142（真人 2026-12-15：「增加可以直接创建/编辑子图模板的功能」）：
// 直接创建四种入口的模板（计算／执行／事件根／常驻根，带起手骨架）、模板编辑面用的定义形状
// （templateDefinition：入口图受保护、订阅与摆放判据跟校验同一副「作品形状」），
// 以及直接创建的模板照旧能复制进作品（「被引用是复制的这点保持现状」）。
// 多子图模板（入口＋内部子图）整颗导入的行为照旧验证一遍（真人 2026-12-16 问「导入这种模板会发生什么」）。
import { describe, expect, it } from 'vitest';
import { insertSubgraphTemplate, makeSubgraphTemplate, newSubgraphTemplate, templateDefinition, templateEntry, templateOwner } from '../src/shared/graph/subgraphTemplates';
import { compileEffectGraph } from '../src/shared/graph/compiler';
import { createGraph, createNode, t, type EffectGraph, type EffectGraphDocument } from '../src/shared/graph/types';
import { connectGraphPorts } from '../src/shared/graph/editing';
import { samplePack, toCatalog } from '../src/shared/sample';
import type { Definition } from '../src/shared/types';

const errors = (document: EffectGraphDocument, definition: Definition) =>
  compileEffectGraph(document, definition).diagnostics.filter(issue => issue.severity === 'error').map(issue => issue.message);

describe('directly created subgraph templates (FB-142)', () => {
  it('creates validated starter templates for all four entry kinds', () => {
    // 计算／执行子图：入口→返回已接好，只带这一颗入口图。
    for (const kind of ['function', 'procedure'] as const) {
      const template = newSubgraphTemplate(kind);
      expect(templateEntry(template).kind).toBe(kind);
      expect(template.document.graphs).toHaveLength(1);
      expect(template.document.graphs[0].nodes.some(node => node.type === 'return')).toBe(true);
      expect(errors(template.document, templateDefinition(template))).toEqual([]);
    }
    // 事件根：入口节点＋触发时机；作品形状跟校验同一份（onReserveGain 按储备效果、其余按 GIFT 卡）。
    const onPlay = newSubgraphTemplate('event', 'onPlay');
    expect(templateEntry(onPlay).hook).toBe('onPlay');
    expect(templateOwner(onPlay).kind).toBe('card');
    expect(errors(onPlay.document, templateDefinition(onPlay))).toEqual([]);
    const onReserveGain = newSubgraphTemplate('event', 'onReserveGain');
    expect(templateOwner(onReserveGain).kind).toBe('reserve');
    expect(errors(onReserveGain.document, templateDefinition(onReserveGain))).toEqual([]);
    // 常驻根：GIFT 卡形状（常驻图支持）。
    const passive = newSubgraphTemplate('passive');
    expect(templateEntry(passive).kind).toBe('passive');
    expect(errors(passive.document, templateDefinition(passive))).toEqual([]);
  });

  it('protects the entry graph and gives the editing surface the owner shape', () => {
    const call = newSubgraphTemplate('function');
    const definition = templateDefinition(call);
    expect(definition.kind).toBe('subgraph');
    expect((definition as { entryGraphId?: string }).entryGraphId).toBe(call.entryGraphId);
    expect(definition.effectGraph).toBe(call.document);
    const root = newSubgraphTemplate('event', 'onPlay');
    const rootDefinition = templateDefinition(root);
    expect(rootDefinition.kind).toBe('card');
    expect((rootDefinition as { entryGraphId?: string }).entryGraphId).toBe(root.entryGraphId);
    expect(rootDefinition.effectGraph).toBe(root.document);
  });

  it('inserts a directly created template into a work as a copy, like exported ones', () => {
    const template = newSubgraphTemplate('function', undefined, '直接创建的模板');
    const work = createGraph('event', '使用此卡时', 'onPlay');
    const document: EffectGraphDocument = { version: 2, graphs: [work], variables: [], records: [] };
    const entry = insertSubgraphTemplate(document, template);
    expect(document.graphs).toHaveLength(2);
    expect(entry.name).toBe('直接创建的模板');
    const card = { ...structuredClone(toCatalog(samplePack()).cards['seed-pocket']), effectGraph: document };
    expect(errors(document, card)).toEqual([]);
  });

  it('inserts a multi-subgraph template whole, with fresh IDs and page-local internals', () => {
    // 入口 Main → 内部 Helper A → 内部 Helper B（传递依赖），每层穿线一个参数。
    const signature = (name: string): EffectGraph => {
      const graph = createGraph('function', name);
      graph.inputs.push({ id: 'n', label: '入参', type: t.number, default: 1 });
      graph.outputs.push({ id: 'out', label: '结果', type: t.number });
      return graph;
    };
    const main = signature('Main'), innerA = signature('Helper A'), innerB = signature('Helper B');
    const doc: EffectGraphDocument = { version: 2, graphs: [main, innerA, innerB], variables: [], records: [] };
    const chain = (graph: EffectGraph, callee: EffectGraph | null) => {
      const returns = createNode('return');
      graph.nodes.push(returns);
      connectGraphPorts(doc, graph, graph.nodes[0].id, 'next', returns.id, 'in');
      connectGraphPorts(doc, graph, graph.nodes[0].id, 'n', returns.id, 'out');
      if (callee) {
        const call = createNode('call');
        call.config.graphId = callee.id;
        graph.nodes.push(call);
        connectGraphPorts(doc, graph, graph.nodes[0].id, 'n', call.id, 'n');
        connectGraphPorts(doc, graph, call.id, 'out', returns.id, 'out');
      }
    };
    chain(main, innerA); chain(innerA, innerB); chain(innerB, null);
    const template = makeSubgraphTemplate(doc, main.id, 'Main', { id: 'owner-work', sourceName: '源作品' }, new Set());
    expect(template.document.graphs).toHaveLength(3);
    // 整颗进页：入口＋两颗内部一起落，入口改名为模板显示名，页编译干净。
    const page: EffectGraphDocument = { version: 2, graphs: [], variables: [], records: [] };
    const inserted = insertSubgraphTemplate(page, template);
    expect(page.graphs).toHaveLength(3);
    expect(inserted.name).toBe('源作品：Main');
    expect(errors(page, templateOwner(template))).toEqual([]);
    // 同页事件图调用插入的入口：内部链照旧解析（副本的签名端口换了新 ID，引用用副本上的那颗）。
    const event = createGraph('event', '使用此卡时', 'onPlay');
    const log = createNode('action:log'), num = createNode('binary'), callEntry = createNode('call'), concat = createNode('binary');
    num.values.left = 2; num.values.right = 3; concat.config.operator = 'concat'; concat.values.right = '';
    callEntry.config.graphId = inserted.id;
    event.nodes.push(log, num, callEntry, concat);
    page.graphs.push(event);
    connectGraphPorts(page, event, event.nodes[0].id, 'next', log.id, 'in');
    connectGraphPorts(page, event, num.id, 'value', callEntry.id, inserted.inputs[0].id);
    connectGraphPorts(page, event, callEntry.id, inserted.outputs[0].id, concat.id, 'left');
    connectGraphPorts(page, event, concat.id, 'value', log.id, 'text');
    const card = { ...structuredClone(toCatalog(samplePack()).cards['seed-pocket']), kind: 'card' as const, cardType: 'gift' as const, effectGraph: page };
    expect(errors(page, card)).toEqual([]);
    // 重复插入互不串线：两份副本 ID 不同，内部调用各指各的。
    const twice: EffectGraphDocument = { version: 2, graphs: [], variables: [], records: [] };
    const first = insertSubgraphTemplate(twice, template), second = insertSubgraphTemplate(twice, template);
    expect(twice.graphs).toHaveLength(6);
    expect(first.id).not.toBe(second.id);
    expect(first.nodes.find(node => node.type === 'call')!.config.graphId)
      .not.toBe(second.nodes.find(node => node.type === 'call')!.config.graphId);
  });
});
