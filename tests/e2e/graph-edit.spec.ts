import { useDeckCard } from './deck-use.fixture';
import { test, expect } from './fixtures';

import { createGraph, createNode, type EffectGraphDocument } from '../../src/shared/graph/types';
import { nodeDefinitions } from '../../src/shared/graph/registry';



import { connect } from './graph.helpers';


test('connects execution and object ports, undoes changes, saves and reloads the graph', async ({ page, request }) => {  const graph = createGraph('event', '使用此卡时', 'onPlay'), action = createNode('action:damage', { x: 540, y: 100 }); action.values.amount = 1; graph.nodes.push(action);
  const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
  const card = { id: 'graph-wiring', kind: 'card', name: '连线验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: document };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  // FB-127: ordinary wheel/trackpad scrolling is not graph zoom.
  const graphViewport = page.locator('.react-flow__viewport');
  // 挂载时 fitView 会异步写一次视口，画布尺寸可能还没落定：先等变换稳定再取基线，
  // 否则滚轮缩放断言会跟初始 fit 竞态（基线拿到的是 fit 之前的中间态）。
  let settledStyle = '';
  await expect.poll(async () => {
    const now = (await graphViewport.getAttribute('style')) ?? '';
    const stable = now !== '' && now === settledStyle;
    settledStyle = now;
    return stable;
  }, { timeout: 10000 }).toBe(true);
  const beforeWheel = await graphViewport.getAttribute('style');
  expect(await page.locator('.react-flow__pane').evaluate(node => !node.dispatchEvent(new WheelEvent('wheel', { deltaY: 38.5, bubbles: true, cancelable: true })))).toBe(false);
  await expect(graphViewport).toHaveAttribute('style', beforeWheel!);
  await connect(page, graph.nodes[0].id, 'next', action.id, 'in');
  await expect(page.locator('.graph-diagnostics')).toContainText('缺少输入');
  await connect(page, graph.nodes[0].id, 'self', action.id, 'target');
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await page.getByRole('button', { name: '重做', exact: true }).click(); await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  const actionElement = page.locator(`.react-flow__node[data-id="${action.id}"]`);
  const header = (await actionElement.locator('header').boundingBox())!;
  const beforeDrag = await actionElement.boundingBox();
  const viewport = await page.locator('.react-flow__viewport').getAttribute('style');
  await page.evaluate(() => {
    const root = window.document.querySelector('.react-flow__viewport')!;
    (window as unknown as { removedGraphNodes: number }).removedGraphNodes = 0;
    new MutationObserver(records => { for (const record of records) for (const removed of record.removedNodes) if (removed instanceof Element && (removed.matches('.react-flow__node') || removed.querySelector('.react-flow__node'))) (window as unknown as { removedGraphNodes: number }).removedGraphNodes++; }).observe(root, { childList: true, subtree: true });
  });
  await page.mouse.move(header.x + header.width / 2, header.y + header.height / 2); await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(header.x + header.width / 2 - i * 3, header.y + header.height / 2 + i * 3);
    await expect(actionElement).toBeVisible();
    expect(await page.locator('.react-flow__viewport').getAttribute('style')).toBe(viewport);
  }
  const lastDragX = (await actionElement.boundingBox())!.x;
  await page.mouse.up();
  expect(await page.evaluate(() => (window as unknown as { removedGraphNodes: number }).removedGraphNodes)).toBe(0);
  expect(beforeDrag!.x - lastDragX).toBeGreaterThan(30);
  expect((await actionElement.boundingBox())!.x).toBeCloseTo(lastDragX, 1);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  expect((await actionElement.boundingBox())!.x).toBeCloseTo(beforeDrag!.x, 0);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await page.getByRole('button', { name: '保存作品', exact: true }).click(); await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '调试节点', exact: true }).click(); await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  const library = await (await request.get('/api/library')).json(); expect(library.definitions.find((d: {id: string}) => d.id === card.id).effectGraph.graphs[0].edges).toHaveLength(2);
});


test('a single property node refreshes all ports and clears old outputs on type changes', async ({ page, request }) => {
  const graph = createGraph('event', '属性验收', 'onPlay');
  const properties = createNode('properties', { x: 390, y: 80 }), consumer = createNode('capture', { x: 740, y: 80 });
  graph.nodes.push(properties, consumer);
  graph.edges.push({ id: 'exec-properties-test', source: graph.nodes[0].id, sourcePort: 'next', target: consumer.id, targetPort: 'in', kind: 'exec' });
  const card = { id: 'property-ports', kind: 'card', name: '自动属性端口', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const propertyNode = page.locator(`.react-flow__node[data-id="${properties.id}"]`);
  await expect(propertyNode.locator('.source')).toHaveCount(0);
  await page.getByLabel('搜索节点和属性').fill('取出可选值');
  await expect(page.getByRole('button', { name: '取出可选值（为空时报错）', exact: true })).toBeVisible();
  await connect(page, graph.nodes[0].id, 'eventActor', properties.id, 'object');
  const adapter = page.locator('.effect-node').filter({ hasText: '取出可选值（为空时报错）' });
  await expect(adapter).toHaveCount(1);
  await adapter.locator('header').click();
  await expect(page.locator('.graph-inspector')).toContainText('不会自动跳过或提供默认值');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(adapter).toHaveCount(0); await expect(propertyNode.locator('.source')).toHaveCount(0);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(adapter).toHaveCount(1);
  await expect(propertyNode).toContainText('获取属性 · 单位'); await expect(propertyNode.locator('.source[data-handleid="hp"]')).toHaveCount(1);
  await connect(page, properties.id, 'hp', consumer.id, 'value'); await expect(page.locator('.react-flow__edge')).toHaveCount(4);
  await connect(page, graph.nodes[0].id, 'game', properties.id, 'object');
  await expect(propertyNode).toContainText('获取属性 · 对局'); await expect(propertyNode.locator('.source[data-handleid="hp"]')).toHaveCount(0);
  await expect(propertyNode.locator('.source[data-handleid="players"]')).toHaveCount(1); await expect(page.locator('.react-flow__edge')).toHaveCount(3);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(propertyNode).toContainText('获取属性 · 单位'); await expect(page.locator('.react-flow__edge')).toHaveCount(4);
  await page.getByRole('button', { name: '保存作品', exact: true }).click(); await expect(page.getByRole('status')).toContainText('作品已保存');
});


test('connecting a number output to a finite input drops in the infinity-replacement converter', async ({ page, request }) => {
  const graph = createGraph('event', '无穷转换', 'onPlay');
  const source = createNode('variable', { x: 380, y: 320 }); source.config.variableId = 'atk';
  const draw = createNode('action:draw', { x: 760, y: 80 }); draw.config = { mode: 'draw' }; draw.values = { target: { $ref: 'player', id: 'u0' } };
  graph.nodes.push(source, draw);
  graph.edges.push({ id: 'exec-finite-adapter', source: graph.nodes[0].id, sourcePort: 'next', target: draw.id, targetPort: 'in', kind: 'exec' });
  const document = { version: 2, graphs: [graph], variables: [{ id: 'atk', name: '攻击数值', type: { kind: 'number' }, scope: 'local', default: 0 }], records: [] };
  const card = { id: 'finite-adapter', kind: 'card', name: '数值转有限数连线', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: document };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  await connect(page, source.id, 'value', draw.id, 'count');
  const adapter = page.locator('.effect-node').filter({ hasText: '数值转换为有限数' });
  await expect(adapter).toHaveCount(1);
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await expect(adapter.locator('input[aria-label="输入值"]').nth(0)).toHaveValue('1000000');
  await expect(adapter.locator('input[aria-label="输入值"]').nth(1)).toHaveValue('-1000000');
  await adapter.locator('header').click();
  await expect(page.locator('.graph-inspector')).toContainText('分别替换为指定的替代数值');
  await page.getByRole('button', { name: '保存作品', exact: true }).click(); await expect(page.getByRole('status')).toContainText('作品已保存');
});


test('variable nodes retain their ports before configuration and after deletion', async ({ page, request }) => {
  const graph = createGraph('event', '变量测试', 'onPlay');
  const card = { id: 'variable-node-ui', kind: 'card', name: '变量节点显示', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('变量');
  await page.getByRole('button', { name: '读取变量', exact: true }).click();
  const read = page.locator('.effect-node').filter({ has: page.locator('header', { hasText: '读取变量' }) });
  await expect(read).toContainText('请选择变量'); await expect(read.locator('.source[data-handleid="value"]')).toHaveCount(1);
  await expect(page.locator('.graph-inspector')).toContainText('尚无变量');
  await expect(page.locator('.graph-inspector').getByLabel('变量', { exact: true })).toHaveJSProperty('tagName', 'SELECT');
  await page.getByRole('button', { name: '写入变量', exact: true }).click();
  const write = page.locator('.effect-node').filter({ has: page.locator('header', { hasText: /写入变量|写入 ·/ }) });
  await expect(write.locator('.target')).toHaveCount(2); await expect(write.locator('.source')).toHaveCount(1);
  await page.getByRole('button', { name: '自动布局', exact: true }).click(); await expect(page.getByRole('button', { name: '自动布局', exact: true })).toBeEnabled();
  await page.locator('.graph-nav-tabs').getByRole('button', { name: '变量', exact: true }).click();
  await page.getByRole('button', { name: '＋ 新建变量', exact: true }).click();
  await page.locator('.graph-inspector').getByLabel('变量', { exact: true }).selectOption({ label: '新变量' });
  await expect(write).toContainText('写入 · 新变量'); await expect(write).not.toContainText('请选择变量');
  await page.getByLabel('变量名称').fill('计数'); await expect(write).toContainText('写入 · 计数');
  await page.locator('.schema-field').getByRole('button', { name: '删除', exact: true }).click();
  await expect(write).toContainText('所选变量已不存在'); await expect(write.locator('.target')).toHaveCount(2);
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(write).toContainText('写入 · 计数');
});


test('large graphs remain navigable and editable on phones', async ({ page, request }) => {
  const graph = createGraph('event', '大型图', 'onPlay');
  const node = (type: string, index: number) => { const n = createNode(type, { x: (index % 12) * 330, y: Math.floor(index / 12) * 200 }); n.config = { ...nodeDefinitions.find(d => d.type === type)?.config }; graph.nodes.push(n); return n; };
  const literal = node('literal', 1); literal.values.value = 1;
  let count = 0;
  const edge = (source: string, sourcePort: string, target: string, targetPort: string, kind: 'data' | 'exec' = 'data') => graph.edges.push({ id: `large-${count++}`, source, sourcePort, target, targetPort, kind });
  const values = Array.from({ length: 98 }, (_, i) => { const n = node('binary', i + 2); edge(literal.id, 'value', n.id, 'left'); edge(literal.id, 'value', n.id, 'right'); return n; });
  let previous = graph.nodes[0];
  for (let i = 0; i < 100; i++) { const n = node(i < 96 ? 'capture' : 'action:damage', i + 100); edge(previous.id, 'next', n.id, 'in', 'exec'); edge(values[i % 98].id, 'value', n.id, i < 96 ? 'value' : 'amount'); if (i >= 96) edge(graph.nodes[0].id, 'self', n.id, 'target'); previous = n; }
  const card = { id: 'graph-large', kind: 'card', name: '大型节点验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } }); expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click();
  const started = Date.now(); await page.getByRole('button', { name: /效果节点/ }).click(); await expect(page.locator('.graph-diagnostics')).toContainText('200 个节点 · 400 条连接'); expect(Date.now() - started).toBeLessThan(5000);
  await page.getByRole('button', { name: '适应画布', exact: true }).click(); await page.locator('.react-flow__controls-zoomin').click();
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.getByText('触摸编辑')).toBeVisible(); await expect(page.getByRole('button', { name: '自动布局', exact: true })).toBeVisible();
  await expect(page.locator('.graph-editor')).not.toHaveClass(/readonly/);
});



test('new cards start with editable native nodes instead of legacy compatibility blocks',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'内容工坊',exact:true}).click();await page.getByRole('button',{name:'新卡片',exact:true}).click();await page.getByRole('button',{name:/效果节点/}).click();
  const editor=page.getByLabel('能力节点编辑器',{exact:true});await expect(editor.locator('.react-flow__node')).toHaveCount(2);
  await expect(editor.locator('.react-flow__node[data-id="seed-rest-heal"]')).toContainText('治疗');
  await expect(editor.locator('.react-flow__node').filter({hasText:'旧版兼容'})).toHaveCount(0);
});

test('uses a deck card through the workshop node and sandbox (FB-081)', async ({ page, request }) => {
  await useDeckCard(page, request);
  await expect(page.getByRole('switch', { name: '自动掷骰', exact: true })).toBeChecked();
});

// FB-116（真人 2026-11-28 02:46：「现在节点图右下角有一块儿神秘区域，一个背景上面有一个白框，拖动其可以移动画布。
// 根据经验判断其可能本该是缩略图，但是上面的白块儿与实际的显示范围并不对应，并且也没有显示出任何元素来，
// 只是单纯的一个纯色块儿」）。他猜对了：那是 React Flow 的 MiniMap，坏在叠在一起的两处——
// ① 一颗方块都不画：缩略图只认**用户节点**上的尺寸（@xyflow/system 的 getNodeDimensions 读的是
//    userNode.measured / userNode.width），而 GraphEditor 这里的节点每次渲染都从作品文档重建、从没把画布
//    测出来的尺寸写回去。改前实测画布上有 2 颗节点、`.react-flow__minimap-node` 数量＝0
//    （取证 .cache/fb115/probe-before.json）。只读那一屏更甚：改前连 onNodesChange 都没挂。
//    钉「缩略图里的方块数＝画布上的节点数」，并且在桌面档与手机编辑档各量一次。
// ② 那颗白框与实际显示范围对不上：改前 CSS 把盒子收成 130x85，可 MiniMap 只按**组件上的宽高**画那张 svg
//    （不给就按默认 200x150），于是 svg 整张比盒子大出一截、又没裁掉，而视口那颗框是按 200x150 算的——
//    落在 130x85 的盒子里怎么都不对（改前实测换算回来是 123x140，比盒子还高 55px）。
//    钉那张 svg 的 width/height 与盒子实测尺寸一字不差，且视口框换算回盒子像素后整块落在盒子里。
// ③ 它得真的像一张缩略图：方块不能是白的、也不能与那块底色同色，不同种类的节点给的色要不同（入口与执行两种）。
// ④ 拖它仍能平移画布（那是 FB-116 里当时唯一还能用的部分，别被这次改动弄坏）。
test('the node graph minimap draws every node and keeps the viewport box in step (FB-116)', async ({ page, request }) => {
  const graph = createGraph('event', '缩略图验收', 'onPlay');
  const action = createNode('action:damage', { x: 640, y: 120 }); action.values.amount = 1;
  const literal = createNode('literal', { x: 640, y: 400 }); literal.config.valueType = 'finite'; literal.values.value = 2;
  graph.nodes.push(action, literal);
  graph.edges.push(
    { id: 'mm-exec', source: graph.nodes[0].id, sourcePort: 'next', target: action.id, targetPort: 'in', kind: 'exec' },
    { id: 'mm-self', source: graph.nodes[0].id, sourcePort: 'self', target: action.id, targetPort: 'target', kind: 'data' },
    { id: 'mm-data', source: literal.id, sourcePort: 'value', target: action.id, targetPort: 'amount', kind: 'data' },
  );
  const card = { id: 'graph-minimap', kind: 'card', name: '缩略图验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  const map = page.locator('.react-flow__minimap');
  await expect(map, '节点图右下角没有那块缩略图').toBeVisible();
  const probe = () => page.evaluate(() => {
    const minimap = document.querySelector('.react-flow__minimap')!;
    const svg = minimap.querySelector('svg')!;
    const mask = minimap.querySelector('.react-flow__minimap-mask')!;
    const blocks = [...minimap.querySelectorAll('.react-flow__minimap-node')] as SVGRectElement[];
    const box = minimap.getBoundingClientRect();
    const viewBox = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number);
    const scale = { x: viewBox[2] / Number(svg.getAttribute('width')), y: viewBox[3] / Number(svg.getAttribute('height')) };
    // 掩罩那颗「洞」就是当前视口：path 里第二个矩形（第一个是整块掩罩）。
    const rects = [...mask.getAttribute('d')!.matchAll(/M([-\d.]+),([-\d.]+)h([-\d.]+)v([-\d.]+)/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), width: Number(m[3]), height: Number(m[4]) }));
    const view = rects[1];
    return {
      canvasNodes: document.querySelectorAll('.react-flow__node').length,
      blocks: blocks.length,
      blockSizes: blocks.map(node => ({ width: Math.round(Number(node.getAttribute('width'))), height: Math.round(Number(node.getAttribute('height'))) })),
      blockFills: [...new Set(blocks.map(node => getComputedStyle(node).fill))],
      background: getComputedStyle(minimap).backgroundColor,
      maskFill: getComputedStyle(mask).fill,
      box: { width: Math.round(box.width), height: Math.round(box.height) },
      svg: { width: Number(svg.getAttribute('width')), height: Number(svg.getAttribute('height')) },
      viewport: view ? {
        x: Math.round((view.x - viewBox[0]) / scale.x), y: Math.round((view.y - viewBox[1]) / scale.y),
        width: Math.round(view.width / scale.x), height: Math.round(view.height / scale.y),
      } : null,
    };
  });
  const desktop = await probe();
  // ① 画布上有几颗节点，缩略图里就得有几颗方块，且每颗都有实际大小。
  expect(desktop.canvasNodes, '这条前提没成立：画布上应有三颗节点').toBe(3);
  expect(desktop.blocks, `画布上三颗节点，缩略图里只有 ${desktop.blocks} 颗方块（改前是 0：节点尺寸从没写回）`).toBe(3);
  for (const size of desktop.blockSizes) {
    expect(size.width, '缩略图里有方块没有宽度').toBeGreaterThan(0);
    expect(size.height, '缩略图里有方块没有高度').toBeGreaterThan(0);
  }
  // ② svg 与盒子同一张，视口那颗框整块落在盒子里。
  expect(desktop.svg.width, `缩略图那张 svg 宽 ${desktop.svg.width} 与盒子 ${desktop.box.width} 不一致（多出来那一截就是「神秘区域」）`).toBe(desktop.box.width);
  expect(desktop.svg.height, `缩略图那张 svg 高 ${desktop.svg.height} 与盒子 ${desktop.box.height} 不一致（改前 150 对 85）`).toBe(desktop.box.height);
  expect(desktop.viewport, '缩略图里读不到视口那颗框').not.toBeNull();
  const view = desktop.viewport!;
  expect(view.width, '视口框宽度为零').toBeGreaterThan(0);
  expect(view.height, '视口框高度为零').toBeGreaterThan(0);
  expect(view.x >= -1 && view.y >= -1, `视口框跑到盒子左上角之外 ${JSON.stringify(view)}（盒子 ${JSON.stringify(desktop.box)}）`).toBe(true);
  expect(view.x + view.width <= desktop.box.width + 1 && view.y + view.height <= desktop.box.height + 1, `视口框 ${JSON.stringify(view)} 超出盒子 ${JSON.stringify(desktop.box)}，也就是与实际显示范围不对应`).toBe(true);
  // ③ 方块看得见：不是白、不与那块底色同色，且入口与执行两种节点颜色不同。
  expect(desktop.blockFills.length, `缩略图里所有方块同一颗色（${desktop.blockFills.join(', ')}），读不出节点种类`).toBeGreaterThanOrEqual(2);
  for (const fill of desktop.blockFills) {
    expect(fill, '缩略图里的方块是白的').not.toBe('rgb(255, 255, 255)');
    expect(fill, `缩略图里的方块与那块底色同色（${desktop.background}），等于没画`).not.toBe(desktop.background);
  }
  // 掩罩不能还是默认那层盖在白底上的近白（改前 rgba(240,240,240,.6)）：那一层把方块与盒子糊成一片。
  const maskChannels = (desktop.maskFill.match(/[\d.]+/g) ?? []).map(Number);
  expect(maskChannels[0] < 200, `缩略图掩罩仍是近白一层 ${desktop.maskFill}`).toBe(true);
  // ④ 拖着它能平移画布。
  const before = await page.locator('.react-flow__viewport').getAttribute('style');
  await map.scrollIntoViewIfNeeded();
  const spot = (await map.boundingBox())!;
  await page.mouse.move(spot.x + spot.width * 0.5, spot.y + spot.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(spot.x + spot.width * 0.2, spot.y + spot.height * 0.8, { steps: 8 });
  await page.mouse.up();
  await expect(() => expect(page.locator('.react-flow__viewport')).not.toHaveAttribute('style', before!)).toPass({ timeout: 5_000 });
  const afterPan = await probe();
  expect(afterPan.blocks, '画布平移之后缩略图里的方块数与节点数不再是同一个数').toBe(afterPan.canvasNodes);
  expect(afterPan.svg.width, '画布平移后 svg 与盒子又不同宽了').toBe(afterPan.box.width);
  expect(afterPan.svg.height, '画布平移后 svg 与盒子又不同高了').toBe(afterPan.box.height);

  // 手机档也支持编辑；继续独立核对窄屏缩略图的测量与视口。
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('触摸编辑')).toBeVisible();
  await expect(page.locator('.graph-editor')).not.toHaveClass(/readonly/);
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  const mobileProbe = await probe();
  expect(mobileProbe.blocks, `手机窄屏缩略图里只有 ${mobileProbe.blocks} 颗方块（改前那边从不记录测量尺寸）`).toBe(3);
  expect(mobileProbe.svg.width, `手机窄屏 svg 宽 ${mobileProbe.svg.width} 与盒子 ${mobileProbe.box.width} 不一致`).toBe(mobileProbe.box.width);
  expect(mobileProbe.svg.height, `手机窄屏 svg 高 ${mobileProbe.svg.height} 与盒子 ${mobileProbe.box.height} 不一致`).toBe(mobileProbe.box.height);
});
