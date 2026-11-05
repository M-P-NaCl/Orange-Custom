import { test, expect, type Page } from '@playwright/test';
import { createGraph, createNode, type EffectGraphDocument } from '../../src/shared/graph/types';
import { nodeDefinitions } from '../../src/shared/graph/registry';

async function connect(page: Page, from: string, output: string, to: string, input: string) {
  const source = page.locator(`.react-flow__node[data-id="${from}"] .react-flow__handle.source[data-handleid="${output}"]`);
  const target = page.locator(`.react-flow__node[data-id="${to}"] .react-flow__handle.target[data-handleid="${input}"]`);
  const a = (await source.boundingBox())!, b = (await target.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
}

test('connects execution and object ports, undoes changes, saves and reloads the graph', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay'), action = createNode('action:damage', { x: 540, y: 100 }); action.values.amount = 1; graph.nodes.push(action);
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
  await page.getByRole('button', { name: '保存作品', exact: true }).click(); await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '调试节点', exact: true }).click(); await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  const library = await (await request.get('/api/library')).json(); expect(library.definitions.find((d: {id: string}) => d.id === card.id).effectGraph.graphs[0].edges).toHaveLength(2);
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
