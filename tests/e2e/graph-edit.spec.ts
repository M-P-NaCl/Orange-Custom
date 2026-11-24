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


test('large graphs remain navigable and are read-only on phones', async ({ page, request }) => {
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
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.getByText('小屏幕只读查看')).toBeVisible(); await expect(page.getByRole('button', { name: '自动布局', exact: true })).toHaveCount(0);
  await expect(page.locator('.graph-editor')).toHaveClass(/readonly/);
});



test('new cards start with editable native nodes instead of legacy compatibility blocks',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'内容工坊',exact:true}).click();await page.getByRole('button',{name:'新卡片',exact:true}).click();await page.getByRole('button',{name:/效果节点/}).click();
  const editor=page.getByLabel('能力节点编辑器',{exact:true});await expect(editor.locator('.react-flow__node')).toHaveCount(2);
  await expect(editor.locator('.react-flow__node[data-id="seed-rest-heal"]')).toContainText('治疗');
  await expect(editor.locator('.react-flow__node').filter({hasText:'旧版兼容'})).toHaveCount(0);
});

test('uses a deck card through the workshop node and sandbox (FB-081)', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const add = (type: string, x: number, y: number, values = {}, config = {}) => {
    const node = { ...createNode(type, { x, y }), values, config };
    graph.nodes.push(node);
    return node.id;
  };
  const connect = (source: string, sourcePort: string, target: string, targetPort: string, kind: 'exec' | 'data' = 'exec') => {
    graph.edges.push({ id: `edge-${graph.edges.length}`, source, sourcePort, target, targetPort, kind });
  };
  const top = add('kit:deckTop', 300, 360, { count: 1 });
  const first = add('collection', 610, 360, { index: 0 }, { operation: 'at' });
  const use = add('action:useCard', 940, 100);
  const entry = graph.nodes[0].id;
  connect(entry, 'next', use, 'in');
  connect(top, 'value', first, 'list', 'data');
  connect(first, 'value', use, 'card', 'data');
  connect(use, 'success', add('action:log', 1260, 80, { text: 'FB-081 成功分支' }), 'in');
  connect(use, 'failure', add('action:log', 1260, 250, { text: 'FB-081 失败分支' }), 'in');
  connect(use, 'next', add('action:log', 1260, 420, { text: 'FB-081 继续结算' }), 'in');
  const card = { kind: 'card', id: 'fb081-deck-use', name: '卡组出卡测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByLabel('搜索节点和属性').fill('使用卡片');
  await expect(page.locator('.node-library').getByRole('button', { name: '使用卡片', exact: true })).toBeVisible();
  const useNode = page.locator(`.react-flow__node[data-id="${use}"]`);
  await expect(useNode).toContainText('使用成功');
  await expect(useNode).toContainText('使用失败');
  await expect(useNode).toContainText('然后');
  await useNode.locator('header').click();
  const inspector = page.locator('.graph-inspector');
  for (const name of ['要求满足等级', '支付使用费用']) {
    const checkbox = inspector.getByRole('checkbox', { name });
    await expect(checkbox).toBeChecked();
    await checkbox.uncheck();
  }
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('FB-081 成功分支');
  await expect(log).toContainText('FB-081 继续结算');
  await expect(log).not.toContainText('FB-081 失败分支');
  const autoRoll = page.getByRole('switch', { name: '自动掷骰', exact: true });
  await expect(autoRoll).not.toBeChecked();
  await page.getByRole('button', { name: '掷骰前进', exact: true }).click();
  const manualRoll = page.getByRole('button', { name: '点击掷骰', exact: true });
  await expect(manualRoll).toBeVisible();
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await manualRoll.click();
  await expect(page.locator('.cue-result')).toBeVisible();
});
