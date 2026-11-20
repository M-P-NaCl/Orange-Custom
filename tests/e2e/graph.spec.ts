import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createGraph, createNode, t, type EffectGraphDocument } from '../../src/shared/graph/types';
import { nodeDefinitions } from '../../src/shared/graph/registry';
import type { SubgraphTemplate } from '../../src/shared/graph/subgraphTemplates';
import { decodeGraphFile } from '../../src/shared/graph/graphFiles';
import { CONTENT_VERSION, type CardDefinition, type ContentPack, type ReserveDefinition } from '../../src/shared/types';

async function connect(page: Page, from: string, output: string, to: string, input: string) {
  const source = page.locator(`.react-flow__node[data-id="${from}"] .react-flow__handle.source[data-handleid="${output}"]`);
  const target = page.locator(`.react-flow__node[data-id="${to}"] .react-flow__handle.target[data-handleid="${input}"]`);
  const a = (await source.boundingBox())!, b = (await target.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
}

test('renames a saved subgraph template and inserts it with its original graph name', async ({ page, request }) => {
  const graph = createGraph('event', '模板验收事件', 'turnStart');
  const procedure = createGraph('procedure', '运行模板验收');
  const reserve: ReserveDefinition = {
    id: 'subgraph-template-ui', kind: 'reserve', name: '子图模板验收', description: '', author: '', revision: 1,
    unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [graph, procedure], variables: [], records: [] },
  };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  const saved = await request.post('/api/library', {
    headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: reserve.name, definitions: [reserve] },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const readTemplates = async (): Promise<SubgraphTemplate[]> => (await request.get('/api/subgraph-templates')).json();
  const readLibrary = async (): Promise<ContentPack> => (await request.get('/api/library')).json();
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.locator('.graph-navigation').getByRole('button', { name: /运行模板验收/ }).click();
  await page.getByLabel('搜索节点和属性').fill('返回');
  await expect(page.locator('.graph-navigation .node-library').getByRole('button', { name: '返回 / 完成', exact: true })).toHaveAttribute('title', '流程 › 入口与返回');
  await page.getByLabel('搜索节点和属性').fill('');
  await page.getByRole('button', { name: '导出/保存子图', exact: true }).click();
  await page.getByRole('button', { name: '保存进工坊', exact: true }).click();
  await expect.poll(async () => (await readTemplates()).some(item => item.name === '运行模板验收')).toBe(true);
  expect((await readLibrary()).definitions.some(item => item.kind === 'subgraph')).toBe(false);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const side = page.getByRole('complementary', { name: '子图模板' });
  await side.getByRole('button', { name: '重命名', exact: true }).click();
  const name = side.getByRole('textbox', { name: '模板显示名', exact: true });
  await expect(name).toBeFocused();
  await name.fill('取消的改名');
  await name.press('Escape');
  await expect(side.getByText('子图模板验收：运行模板验收', { exact: true })).toBeVisible();
  await side.getByRole('button', { name: '重命名', exact: true }).click();
  await name.fill('  快速运行  ');
  await name.press('Enter');
  await expect(side.getByText('子图模板验收：快速运行', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await expect(side.getByText('子图模板验收：快速运行', { exact: true })).toBeVisible();
  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: /模板验收事件/ }).click();
  await page.getByLabel('搜索节点和属性').fill('快速运行');
  await page.getByRole('button', { name: /子图模板/ }).locator('..').getByRole('button', { name: '子图模板验收：快速运行', exact: true }).click();
  await expect(page.locator('.graph-canvas')).toContainText('运行模板验收');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  const getDocument = async () => (await readLibrary()).definitions.find(item => item.id === reserve.id)?.effectGraph;
  await expect.poll(async () => (await getDocument())?.graphs.length).toBe(3);
  const document = (await getDocument())!;
  const call = document.graphs[0].nodes.find(node => node.type === 'call')!;
  expect(call.config).toEqual({ graphId: document.graphs[2].id });
  expect(document.graphs[2].name).toBe('运行模板验收');
  const template = (await readTemplates()).find(item => item.name === '运行模板验收')!;
  expect(template.displayName).toBe('快速运行');
  const reset = await request.patch('/api/subgraph-templates', { headers, data: { id: template.id, displayName: ' ' } });
  expect(reset.ok()).toBe(true);
  expect((await readTemplates()).find(item => item.id === template.id)?.displayName).toBeUndefined();
  expect((await request.delete('/api/subgraph-templates', { headers, data: { id: template.id } })).ok()).toBe(true);
  expect(await getDocument()).toEqual(document);
});

test('extracts a portable template from a legacy file and previews replacement without merging', async ({ page, request }) => {
  const root = (name: string) => {
    const graph = createGraph('event', '模板事件', 'turnStart');
    const log = createNode('action:log', { x: 360, y: 140 });
    log.label = name;
    log.values.text = name;
    graph.nodes.push(log);
    graph.edges.push({ id: `edge-${log.id}`, source: graph.nodes[0].id, sourcePort: 'next', target: log.id, targetPort: 'in', kind: 'exec' });
    return graph;
  };
  const original = root('原有逻辑');
  const incoming = root('文件逻辑');
  const helper = createGraph('procedure', '可提取子图');
  const reserve: ReserveDefinition = {
    id: 'graph-snapshot-ui', kind: 'reserve', name: '图快照验收', description: '', author: '', revision: 1,
    unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [original], variables: [], records: [] },
  };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  const saved = await request.post('/api/library', { headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: reserve.name, definitions: [reserve] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();

  const snapshotFile = {
    name: 'legacy.ojgraph', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 2, graphs: [incoming, helper], variables: [], records: [] })),
  };
  const fileInput = page.locator('.graph-toolbar input[type=file]');
  const dialog = page.getByRole('dialog', { name: '导入节点图快照' });
  const canvas = page.locator('.graph-canvas');
  await fileInput.setInputFiles(snapshotFile);
  await expect(dialog).toContainText('可提取子图');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(canvas).toContainText('原有逻辑');

  await fileInput.setInputFiles(snapshotFile);
  await dialog.getByRole('checkbox', { name: /模板事件/ }).uncheck();
  await dialog.getByRole('button', { name: '导入所选子图' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(canvas).toContainText('原有逻辑');

  await fileInput.setInputFiles(snapshotFile);
  await dialog.getByRole('button', { name: '替换当前页' }).click();
  await expect(canvas).toContainText('文件逻辑');
  await expect(canvas).not.toContainText('原有逻辑');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(canvas).toContainText('原有逻辑');
  await page.getByRole('button', { name: '重做', exact: true }).click();
  const snapshotDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出/保存子图' }).click();
  await page.getByRole('button', { name: '全选', exact: true }).click();
  await page.getByRole('button', { name: '导出整页快照' }).click();
  const snapshot = decodeGraphFile(await readFile((await (await snapshotDownload).path())!, 'utf8'), '');
  expect(snapshot.kind === 'snapshot' && snapshot.document.graphs[0].nodes.map(node => node.id)).toEqual(incoming.nodes.map(node => node.id));

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const templatePanel = page.getByRole('complementary', { name: '子图模板' });
  await expect(templatePanel.getByText('legacy：可提取子图', { exact: true })).toBeVisible();
  const panelBounds = (await templatePanel.boundingBox())!;
  const workBounds = (await page.locator('.workshop-works').boundingBox())!;
  expect(panelBounds.x).toBeGreaterThanOrEqual(workBounds.x + workBounds.width);
  const templateDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出子图模板' }).click();
  const file = await templateDownload;
  const exported = await readFile((await file.path())!);
  expect(decodeGraphFile(exported.toString('utf8'), '').kind).toBe('subgraph');
  await page.setViewportSize({ width: 390, height: 520 });
  await page.getByLabel('导入子图模板', { exact: true }).setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: exported });
  const mobilePicker = page.getByRole('dialog', { name: '选择要导入的子图' });
  await expect(mobilePicker.getByRole('checkbox', { name: /legacy：可提取子图/ })).toBeVisible();
  const mobileFooter = (await mobilePicker.locator('footer').boundingBox())!;
  expect(mobileFooter.x).toBeGreaterThanOrEqual(0);
  expect(mobileFooter.x + mobileFooter.width).toBeLessThanOrEqual(390);
  expect(mobileFooter.y + mobileFooter.height).toBeLessThanOrEqual(520);
  await mobilePicker.screenshot({ path: '.cache/screenshots/graph-file-import-narrow.png', animations: 'disabled' });
  await mobilePicker.getByRole('button', { name: '导入所选子图' }).click();
  await expect.poll(async () => {
    const templates: SubgraphTemplate[] = await (await request.get('/api/subgraph-templates')).json();
    return templates.filter(template => template.name === '可提取子图').map(template => template.id).length;
  }).toBe(2);
});

test('exports selected graph kinds in one file and imports only the checked entries', async ({ page, request }) => {
  const event = createGraph('event', '归档事件图', 'turnStart');
  const passive = createGraph('passive', '归档常驻图');
  const helper = createGraph('procedure', '归档辅助图');
  const call = createNode('call');
  call.config.graphId = helper.id;
  event.nodes.push(call);
  event.edges.push({ id: 'archive-helper-call', source: event.nodes[0].id, sourcePort: 'next', target: call.id, targetPort: 'in', kind: 'exec' });
  const reserve: ReserveDefinition = {
    id: 'subgraph-bundle-ui', kind: 'reserve', name: '批量子图验收', description: '', author: '', revision: 1,
    unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [event, passive, helper], variables: [], records: [] },
  };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: reserve.name, definitions: [reserve] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '导出/保存子图' }).click();
  const picker = page.getByRole('dialog', { name: '导出/保存子图' });
  await expect(picker.getByRole('checkbox', { name: /归档事件图/ })).toBeChecked();
  const nameBounds = (await picker.getByText(event.name, { exact: true }).boundingBox())!;
  const checkboxBounds = (await picker.getByRole('checkbox', { name: /归档事件图/ }).boundingBox())!;
  const footerBounds = (await picker.locator('footer').boundingBox())!;
  expect(nameBounds.x).toBeGreaterThan(checkboxBounds.x + checkboxBounds.width);
  expect(footerBounds.y).toBeGreaterThan(nameBounds.y + nameBounds.height);
  await picker.screenshot({ path: '.cache/screenshots/graph-file-export-desktop.png', animations: 'disabled' });
  await picker.getByRole('checkbox', { name: /归档常驻图/ }).check();
  await expect(picker.getByRole('checkbox', { name: /归档辅助图/ })).not.toBeChecked();
  const download = page.waitForEvent('download');
  await picker.getByRole('button', { name: '导出至文件', exact: true }).click();
  const file = await download;
  const buffer = await readFile((await file.path())!);
  const bundle = decodeGraphFile(buffer.toString('utf8'), '');
  expect(bundle.kind).toBe('subgraphs');
  if (bundle.kind !== 'subgraphs') throw new Error('Expected a subgraph bundle');
  expect(bundle.templates.map(template => template.name)).toEqual([event.name, passive.name]);
  expect(bundle.templates.map(template => template.sourceName)).toEqual([reserve.name, reserve.name]);
  expect(bundle.templates[0].document.graphs.map(graph => graph.id)).toEqual([event.id, helper.id]);

  await page.locator('.graph-toolbar input[type=file]').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer });
  const importDialog = page.getByRole('dialog', { name: '选择要导入的子图' });
  await importDialog.getByRole('checkbox', { name: /归档事件图/ }).uncheck();
  await importDialog.getByRole('button', { name: '导入所选子图' }).click();
  await expect.poll(async () => {
    const templates: SubgraphTemplate[] = await (await request.get('/api/subgraph-templates')).json();
    return templates.filter(item => item.name.startsWith('归档')).map(item => item.name);
  }).toEqual([passive.name]);
  const rootTemplates = page.locator('.graph-navigation details').filter({ hasText: '事件与常驻图模板' });
  await rootTemplates.locator('summary').click();
  page.once('dialog', confirm => confirm.accept());
  await rootTemplates.getByRole('button', { name: `${reserve.name}：${passive.name}`, exact: true }).click();
  await expect(page.locator('.graph-toolbar strong')).toHaveText(passive.name);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect.poll(async () => {
    const library: ContentPack = await (await request.get('/api/library')).json();
    return library.definitions.find(item => item.id === reserve.id)?.effectGraph?.graphs
      .filter(graph => graph.kind === 'passive').map(graph => graph.id !== passive.id);
  }).toEqual([true]);
});

test('blocks snapshot replacement that would break a call on an inline reserve page', async ({ page, request }) => {
  const main = createGraph('event', '原卡片效果', 'onPlay');
  const helper = createGraph('procedure', '供卡内储备调用');
  const event = createGraph('event', '回合开始', 'turnStart');
  const call = createNode('call');
  call.config.graphId = helper.id;
  event.nodes.push(call);
  event.edges.push({ id: 'call-from-inline', source: event.nodes[0].id, sourcePort: 'next', target: call.id, targetPort: 'in', kind: 'exec' });
  const doc = (...graphs: EffectGraphDocument['graphs']): EffectGraphDocument => ({ version: 2, graphs, records: [], variables: [] });
  const card: CardDefinition = {
    kind: 'card', cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: false,
    id: 'snapshot-inline-ui', name: '卡内快照验收', description: '', author: '', revision: 1, scripts: [], effectGraph: doc(main, helper),
    inlineReserves: [{ kind: 'reserve', id: 'snapshot-inline-reserve', name: '被影响的储备', description: '', author: '', revision: 1,
      unit: 'turn', stacking: 'stack', scripts: [], effectGraph: doc(event, helper) }],
  };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.locator('.graph-toolbar input[type=file]').setInputFiles({
    name: 'snapshot.ojgraph', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc(createGraph('event', '新卡片效果', 'onPlay')))),
  });
  const dialog = page.getByRole('dialog', { name: '导入节点图快照' });
  await dialog.getByRole('button', { name: '替换当前页' }).click();
  await expect(dialog.getByRole('alert')).toContainText('被影响的储备');
  await page.keyboard.press('Escape');
  await expect(page.locator('.graph-toolbar strong')).toHaveText('原卡片效果');
});

test('node configuration dropdowns share inspector updates, undo and dynamic ports', async ({ page, request }) => {
  const graph = createGraph('passive', '常驻效果');
  const modifier = createNode('action:passiveModifier', { x: 400, y: 60 }); modifier.config.stat = 'atk';
  const literal = createNode('literal', { x: 400, y: 330 }); literal.config.valueType = 'finite'; literal.values.value = 5;
  const collection = createNode('collection', { x: 760, y: 60 }); collection.config = { operation: 'length', functionId: '' };
  const variable = createNode('variable', { x: 760, y: 370 }); variable.config.variableId = '';
  const faces = createNode('action:restrictDiceFaces', { x: 400, y: 620 });
  graph.nodes.push(modifier, literal, collection, variable, faces);
  graph.edges.push({ id: 'start-modifier', source: graph.nodes[0].id, sourcePort: 'next', target: modifier.id, targetPort: 'in', kind: 'exec' }, { id: 'modifier-unit', source: graph.nodes[0].id, sourcePort: 'self', target: modifier.id, targetPort: 'target', kind: 'data' }, { id: 'modifier-faces', source: modifier.id, sourcePort: 'next', target: faces.id, targetPort: 'in', kind: 'exec' }, { id: 'faces-unit', source: graph.nodes[0].id, sourcePort: 'self', target: faces.id, targetPort: 'target', kind: 'data' });
  const reserve = { id: 'inline-config-test', kind: 'reserve', name: '节点内配置', description: '', author: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: reserve.name, definitions: [reserve] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: reserve.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const modNode = page.locator(`.react-flow__node[data-id="${modifier.id}"]`), literalNode = page.locator(`.react-flow__node[data-id="${literal.id}"]`), queryNode = page.locator(`.react-flow__node[data-id="${collection.id}"]`), variableNode = page.locator(`.react-flow__node[data-id="${variable.id}"]`), inspector = page.locator('.graph-inspector');
  // 常驻修正的属性菜单：攻击、防御、闪避、恢复、移动、手牌上限、可用卡片次数，加骰子数量增加 / 倍率与未选择项（FB-020、FB-021；点数限定已拆为独立节点）。
  await expect(modNode.getByLabel('属性', { exact: true }).locator('option')).toHaveCount(10);
  await modNode.getByLabel('属性', { exact: true }).selectOption('def');
  await modNode.locator('header').click(); await expect(inspector.getByLabel('属性', { exact: true })).toHaveValue('def');
  await inspector.getByLabel('属性', { exact: true }).selectOption('evd'); await expect(modNode.getByLabel('属性', { exact: true })).toHaveValue('evd');
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(modNode.getByLabel('属性', { exact: true })).toHaveValue('def');
  await page.getByRole('button', { name: '重做', exact: true }).click(); await expect(modNode.getByLabel('属性', { exact: true })).toHaveValue('evd');
  await literalNode.getByLabel('常量类型', { exact: true }).selectOption('boolean'); await expect(literalNode.getByLabel('布尔值', { exact: true })).not.toBeChecked();
  await queryNode.getByLabel('查询方式', { exact: true }).selectOption('contains'); await expect(queryNode.locator('.target[data-handleid="value"]')).toHaveCount(1);
  await expect(variableNode.getByLabel('变量', { exact: true })).toHaveValue(''); await expect(variableNode.getByLabel('变量', { exact: true })).toContainText('暂无可选项');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json();
  expect(library.definitions.find((d: { id: string }) => d.id === reserve.id).effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === modifier.id).config.stat).toBe('evd');
  // FB-021：切到骰子属性后，「投掷场合 / 可投点数」勾选框同时出现在节点内与属性面板，并互相联动。
  await inspector.getByLabel('属性', { exact: true }).selectOption('diceCount');
  await expect(modNode.locator('.dice-checks .dice-check-group').first()).toBeVisible();
  await inspector.locator('.dice-checks input[type="checkbox"]').first().check();
  await expect(modNode.locator('.dice-checks input[type="checkbox"]').first()).toBeChecked();
  await inspector.getByLabel('属性', { exact: true }).selectOption('diceMultiply');
  await expect(inspector.locator('.dice-checks .dice-check-group')).toHaveCount(1); // 数量倍率只要场合，点数勾选已移出常驻修正节点（FB-021 复验）。
  // 点数限定独立节点：节点库里可搜到「限制骰子点数」；画布中的实例同时给场合与点数两组勾选框，且节点内与检查器联动。
  await page.getByLabel('搜索节点和属性').fill('限制骰子点数');
  await expect(page.locator('.node-library-item', { hasText: '限制骰子点数' })).toBeVisible();
  // FB-024：常驻专用节点在「常驻生效」图里照常提供（归入新的「常驻效果」大类）。
  await page.getByLabel('搜索节点和属性').fill('常驻属性修正');
  await expect(page.locator('.node-library-item', { hasText: '常驻属性修正' })).toBeVisible();
  await page.getByLabel('搜索节点和属性').fill('');
  const facesNode = page.locator(`.react-flow__node[data-id="${faces.id}"]`);
  await expect(facesNode.locator('.dice-checks .dice-check-group')).toHaveCount(2);
  await facesNode.locator('.dice-checks .dice-check-group').last().locator('input[type="checkbox"]').nth(2).check();
  await facesNode.locator('.dice-checks .dice-check-group').first().locator('input[type="checkbox"]').nth(1).check();
  await facesNode.locator('header').click();
  await expect(inspector.locator('.dice-checks .dice-check-group').last().locator('input[type="checkbox"]').nth(2)).toBeChecked();
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const savedFaces = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === reserve.id).effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === faces.id);
  expect(savedFaces.config.faces).toEqual(['3']);
  expect(savedFaces.config.purposes).toEqual(['移动']);
});

test('reserve selectors use standalone reserves and the current work draft', async ({ page, request }) => {
  const graph = createGraph('event', '储备选择验收', 'onPlay');
  const inlineGraph = createGraph('event', '卡内储备验收', 'turnStart');
  const reserveNode = createNode('action:endReserve', { x: 340, y: 80 });
  const inlineNode = createNode('action:endReserve', { x: 340, y: 80 });
  const doc = (graph: EffectGraphDocument['graphs'][number]): EffectGraphDocument => ({ version: 2, graphs: [graph], records: [], variables: [] });
  const standalone: ReserveDefinition = {
    kind: 'reserve', id: 'scope-standalone', name: '独立储备选择验收',
    description: '', author: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [],
  };
  const own = { ...standalone, id: 'scope-own-reserve', name: '本作品内置储备', effectGraph: doc(inlineGraph) };
  const foreign = { ...standalone, id: 'scope-foreign-reserve', name: '其它作品内置储备' };
  reserveNode.values.definition = { $ref: 'reserveDefinition', id: foreign.id };
  graph.nodes.push(reserveNode);
  inlineGraph.nodes.push(inlineNode);
  const card: CardDefinition = {
    kind: 'card', cardType: 'boost', id: 'scope-owner', name: '储备归属验收', description: '', author: '', revision: 1,
    cost: 0, level: 1, maxCopies: 0, hyper: false, scripts: [], effectGraph: doc(graph), inlineReserves: [own],
  };
  const otherCard = { ...card, id: 'scope-other-owner', name: '其它储备归属验收', effectGraph: undefined, inlineReserves: [foreign] };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', {
    headers: { 'X-Forge-Key': hostKey },
    data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card, otherCard, standalone] },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();

  const mainNode = page.locator(`.react-flow__node[data-id="${reserveNode.id}"]`);
  const onNode = mainNode.getByLabel('储备定义', { exact: true });
  await mainNode.locator('header').click();
  const inInspector = page.locator('.graph-inspector').getByLabel('储备定义', { exact: true });
  for (const picker of [onNode, inInspector]) {
    await expect(picker.locator(`option[value="${standalone.id}"]`)).toBeEnabled();
    await expect(picker.locator(`option[value="${own.id}"]`)).toBeEnabled();
    await expect(picker).toHaveValue(foreign.id);
    await expect(picker.locator(`option[value="${foreign.id}"]`)).toBeDisabled();
  }
  await inInspector.selectOption(standalone.id);
  await expect(onNode).toHaveValue(standalone.id);
  await expect(onNode.locator(`option[value="${foreign.id}"]`)).toHaveCount(0);

  const pages = page.getByLabel('节点页面');
  await pages.selectOption(own.id);
  await page.getByLabel('储备效果名称').fill('草稿内置储备');
  const onInlineNode = page.locator(`.react-flow__node[data-id="${inlineNode.id}"]`).getByLabel('储备定义', { exact: true });
  await expect(onInlineNode.locator(`option[value="${own.id}"]`)).toHaveText('草稿内置储备');
  await expect(onInlineNode.locator(`option[value="${standalone.id}"]`)).toBeEnabled();
  await expect(onInlineNode.locator(`option[value="${foreign.id}"]`)).toHaveCount(0);
  await pages.selectOption('');
  await expect(onNode.locator(`option[value="${own.id}"]`)).toHaveText('草稿内置储备');
});

test('inline content selectors and infinity controls persist, and deletion does not strand the inspector', async ({ page, request }) => {
  test.setTimeout(70_000); // FB-001：视野复位与删除兜底的最坏路径需要比默认 45 秒更宽的预算。
  const graph = createGraph('event', '内联输入', 'onPlay');
  const record = createNode('record', { x: 380, y: 50 }); record.config.recordId = 'refs';
  const damage = createNode('action:damage', { x: 740, y: 50 }); damage.values.amount = 7;
  const random = createNode('random', { x: 740, y: 350 }); random.values.min = 1; random.values.max = 6;
  graph.nodes.push(record, damage, random);
  const card = { id: 'inline-inputs-test', kind: 'card', name: '内联作品与无穷', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, hyper: false, maxCopies: 1, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [{ id: 'refs', name: '作品引用', fields: ['cardDefinition', 'character', 'reserveDefinition', 'map'].map(object => ({ id: object, label: object, type: { kind: 'optional', item: { kind: 'object', object } }, default: null })) }] } };
  const reserve = { id: 'inline-picker-reserve', kind: 'reserve', name: '下拉储备', description: '', author: '', revision: 1, stacking: 'stack', unit: 'turn', scripts: [] };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card, reserve] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const recordNode = page.locator(`.react-flow__node[data-id="${record.id}"]`), damageNode = page.locator(`.react-flow__node[data-id="${damage.id}"]`), randomNode = page.locator(`.react-flow__node[data-id="${random.id}"]`), inspector = page.locator('.graph-inspector');
  for (const object of ['cardDefinition', 'character', 'reserveDefinition', 'map']) await recordNode.getByLabel(object, { exact: true }).selectOption({ index: 1 });
  const chosenCard = await recordNode.getByLabel('cardDefinition', { exact: true }).inputValue();
  await recordNode.locator('header').click(); await expect(inspector.getByLabel('cardDefinition', { exact: true })).toHaveValue(chosenCard);
  await inspector.getByLabel('cardDefinition', { exact: true }).selectOption(''); await expect(recordNode.getByLabel('cardDefinition', { exact: true })).toHaveValue('');
  await recordNode.getByLabel('cardDefinition', { exact: true }).selectOption(chosenCard);
  await damageNode.getByLabel('正无穷', { exact: true }).check(); await expect(damageNode.getByLabel('输入值', { exact: true })).toBeDisabled();
  await damageNode.getByLabel('负无穷', { exact: true }).check(); await expect(damageNode.getByLabel('正无穷', { exact: true })).not.toBeChecked();
  await damageNode.getByLabel('负无穷', { exact: true }).uncheck(); await expect(damageNode.getByLabel('输入值', { exact: true })).toHaveValue('7');
  await damageNode.getByLabel('输入值', { exact: true }).fill('-12');
  await damageNode.locator('header').click(); await expect(inspector.getByLabel('输入值', { exact: true })).toHaveValue('-12');
  await inspector.getByLabel('负无穷', { exact: true }).check(); await expect(damageNode.getByLabel('负无穷', { exact: true })).toBeChecked();
  await expect(randomNode.getByLabel('正无穷', { exact: true })).toHaveCount(0);
  // FB-001：两个真实诱因让删除时好时坏——
  // 1)「作品已保存」的 toast 悬浮在画布下方中央，会截住底部节点的点击；
  // 2) 保存后的自动布局动画可能让节点漂出视野，普通点击的可操作性检查会长时间挂起。
  // 用例先关闭提示，再每轮点「适应画布」复位视野；等到 selected 类后才发送删除键，
  // 键盘失效时用检查器「删除选中节点」按钮兜底，每一步限时，最多三轮。
  await page.getByRole('button', { name: '关闭消息' }).click({ timeout: 3_000 }).catch(() => undefined);
  const fitView = page.getByRole('button', { name: '适应画布' });
  const removeNode = async (node: typeof randomNode, key: 'Backspace' | 'Delete') => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (await node.count() === 0) return;
      await fitView.click({ timeout: 3_000 }).catch(() => undefined);
      // 探针实测的失败形态：React Flow 偶发漏掉节点尺寸测量，节点被留在 visibility:hidden——
      // 看不见、点击全部落到画布背景，选中态永远建立不起来。这里把节点盒撑动 1px 再收回，
      // 唤醒它的 ResizeObserver 让 React Flow 重新测量（等价于用户拖动窗口大小的恢复路径）。
      if (!await node.isVisible().catch(() => false)) {
        await page.evaluate((nodeId: string) => {
          const element = document.querySelector(`.react-flow__node[data-id="${nodeId}"]`) as HTMLElement | null;
          if (!element) return;
          const height = Math.max(1, element.getBoundingClientRect().height);
          element.style.height = `${height + 1}px`;
          requestAnimationFrame(() => { element.style.height = ''; });
        }, (await node.getAttribute('data-id')) ?? '');
        await expect(node).toBeVisible({ timeout: 3_000 }).catch(() => undefined);
      }
      try {
        await node.locator('header').click({ timeout: 5_000 });
        await expect(node).toHaveClass(/selected/, { timeout: 3_000 });
      } catch {
        await node.locator('header').click({ force: true, timeout: 3_000 }).catch(() => undefined);
      }
      await page.keyboard.press(key);
      if (await node.waitFor({ state: 'detached', timeout: 3_000 }).then(() => true).catch(() => false)) return;
      const removeButton = page.getByRole('button', { name: '删除选中节点' });
      if (await removeButton.isEnabled({ timeout: 1_500 }).catch(() => false))
        await removeButton.click({ timeout: 1_500 }).catch(() => undefined);
      if (await node.waitFor({ state: 'detached', timeout: 2_000 }).then(() => true).catch(() => false)) return;
    }
    const probe = await page.evaluate((nodeId: string) => {
      const viewport = document.querySelector('.react-flow__viewport');
      const nodes = [...document.querySelectorAll('.react-flow__node')] as HTMLElement[];
      const chain = (element: Element | null) => {
        const out: string[] = [];
        let current = element;
        while (current && out.length < 4) {
          const el = current as HTMLElement;
          out.push(`${el.tagName}.${String(el.className && typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 3).join('.')}`);
          current = current.parentElement;
        }
        return out;
      };
      const target = nodes.find(element => element.dataset.id === nodeId);
      const rect = target?.getBoundingClientRect();
      const cover = rect ? chain(document.elementFromPoint(rect.x + rect.width / 2, rect.y + 14)) : null;
      const canvas = document.querySelector('.graph-canvas')?.getBoundingClientRect();
      const canvasCover = canvas ? chain(document.elementFromPoint(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)) : null;
      const layer = document.querySelector('.react-flow__nodes');
      const layerStyle = layer ? {
        opacity: getComputedStyle(layer).opacity,
        visibility: getComputedStyle(layer).visibility,
        pointerEvents: getComputedStyle(layer).pointerEvents,
      } : null;
      return {
        viewportTransform: viewport ? getComputedStyle(viewport).transform : 'none',
        layerStyle,
        targetHidden: target ? { opacity: getComputedStyle(target).opacity, visibility: getComputedStyle(target).visibility, inline: target.getAttribute('style')?.slice(0, 120) ?? null } : null,
        nodes: nodes.map(element => { const box = element.getBoundingClientRect(); return { id: element.dataset.id, selected: element.classList.contains('selected'), x: Math.round(box.x), y: Math.round(box.y), opacity: getComputedStyle(element).opacity }; }),
        targetCover: cover,
        canvasCover,
        focus: document.activeElement?.tagName ?? null,
        toast: document.querySelector('.toast')?.textContent?.slice(0, 30) ?? null,
      };
    }, (await node.getAttribute('data-id')) ?? '');
    throw new Error(`键盘 ${key} 与检查器按钮都未能删除节点 ${JSON.stringify(probe)}`);
  };
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json(), saved = library.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0];
  expect(saved.nodes.find((n: { id: string }) => n.id === damage.id).values.amount).toEqual({ infinity: -1 });
  expect(saved.nodes.find((n: { id: string }) => n.id === record.id).values.cardDefinition).toEqual({ $ref: 'cardDefinition', id: chosenCard });
  await removeNode(randomNode, 'Backspace');
  await damageNode.locator('header').click(); await expect(inspector.getByLabel('节点说明')).toContainText('伤害');
  await recordNode.locator('header').click(); await expect(inspector.getByLabel('节点说明')).toContainText('构造');
  await removeNode(recordNode, 'Delete');
  await damageNode.locator('header').click(); await expect(inspector.getByLabel('负无穷', { exact: true })).toBeChecked();
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(recordNode).toHaveCount(1);
  await recordNode.locator('header').click(); await expect(inspector.getByLabel('cardDefinition', { exact: true })).toHaveValue(chosenCard);
  await page.screenshot({ path: '.cache/screenshots/inline-inputs.png', fullPage: true });
});

test('folders organize existing and convenience nodes, search opens matches and the inspector explains both', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const library = page.locator('.graph-navigation .node-library'), inspector = page.locator('.graph-inspector');
  await expect(library.locator('.node-library-item')).toHaveCount(0);
  await library.getByRole('button', { name: /▸ 储备/ }).click();
  await library.getByRole('button', { name: /▸ 查询与统计/ }).click();
  await library.getByRole('button', { name: '获取储备总层数', exact: true }).click();
  await expect(inspector.getByLabel('节点说明')).toContainText('交叉型实例合并统计');
  await expect(inspector.getByLabel('节点说明')).toContainText('计算中毒总层数作为伤害');
  const portDetails = inspector.getByLabel('节点说明').locator('details');
  await portDetails.getByText('端口与默认值', { exact: true }).click();
  await expect(portDetails.getByText('只统计属于此定义的储备实例。')).toBeVisible();
  await expect(portDetails.getByText('匹配的储备实例层数之和。')).toBeVisible();
  await expect(inspector.locator('.inspector-input').getByText('只统计属于此定义的储备实例。')).toHaveCount(0);
  const search = page.getByLabel('搜索节点和属性'); await search.fill('保存值');
  await library.getByRole('button', { name: '保存值', exact: true }).click();
  await expect(inspector.getByLabel('节点说明')).toContainText('读取并复制输入');
  await search.fill('数值多路分支'); await library.getByRole('button', { name: '数值多路分支', exact: true }).click();
  await inspector.getByRole('button', { name: '＋ 分支', exact: true }).click();
  await expect(inspector.getByLabel('区间 3 名称', { exact: true })).toBeVisible();
  await inspector.getByLabel('区间 3 名称', { exact: true }).fill('大奖');
  await expect(page.locator('.effect-node').filter({ has: page.locator('header', { hasText: '数值多路分支' }) })).toContainText('大奖');
  if (!(await portDetails.evaluate(details => (details as HTMLDetailsElement).open))) await portDetails.getByText('端口与默认值', { exact: true }).click();
  await expect(portDetails.getByText('「大奖」是首个匹配区间时执行。')).toBeVisible();
  await search.fill(''); await expect(library.getByRole('button', { name: '获取储备总层数', exact: true })).toBeVisible();
  await expect(library.getByRole('button', { name: '保存值', exact: true })).toHaveCount(0);
  // DEV-67：两颗牌堆查询节点成对出现——旧的「查看卡组顶 X 张」改名「获取卡组顶 X 张」，新增「获取弃牌堆顶 X 张」。
  await search.fill('获取弃牌堆顶');
  await expect(library.getByRole('button', { name: '获取弃牌堆顶 X 张', exact: true })).toBeVisible();
  await search.fill('获取卡组顶');
  await expect(library.getByRole('button', { name: '获取卡组顶 X 张', exact: true })).toBeVisible();
  await expect(library.getByRole('button', { name: '查看卡组顶 X 张', exact: true })).toHaveCount(0);
  for (const [name, folder] of [
    ['获取卡组顶 X 张', '卡片 › 卡组与弃牌堆查询'],
    ['获取弃牌堆顶 X 张', '卡片 › 卡组与弃牌堆查询'],
    ['造成伤害', '游戏操作 › 生命与属性'],
    ['结束战斗', '游戏操作 › 战斗'],
    ['结束回合', '游戏操作 › 回合'],
    ['列表查询', '列表 › 通用查询'],
    ['弹窗提示', '演出与提示'],
    ['记录消息', '调试 › 执行记录'],
    ['转接点', '画布整理'],
    ['注释 / 分组', '画布整理'],
  ]) {
    await search.fill(name);
    await expect(library.getByRole('button', { name, exact: true })).toHaveAttribute('title', folder);
  }
  await search.fill('查看牌组顶');
  await expect(library.getByRole('button', { name: '获取卡组顶 X 张', exact: true })).toBeVisible();
  await search.fill('查询与整理');
  await expect(library.getByRole('button', { name: '获取弃牌堆顶 X 张', exact: true })).toBeVisible();
  await page.screenshot({ path: '.cache/screenshots/node-folders-help.png', fullPage: true });
  expect(errors).toEqual([]);
});

// FB-056：两个「使用卡片」常驻节点。真人 2026-11-12 05:1x 拍的两条空条件口径（「不能」不填＝没这条限制、
// 「只能」不填＝一张都不能用）必须写在属性页上，作者不用跑到对局里才发现自己填错；顺带钉住两个节点归在
// 「常驻效果」大类（FB-024 的口径）、config 存得进去也读得回来（服务端 zod 与编译通路都认这两个新 op）。
test('the card-use passive nodes load in the passive graph, explain empty conditions and survive a save (FB-056)', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('passive', '常驻生效');
  const restrict = createNode('action:restrictCardUse', { x: 400, y: 60 });
  // 与编辑器新建节点时同一份默认 config（条件一个都没填），这样空条件提示正好落在默认态上。
  restrict.config = { mode: 'cannot', cardType: 'all', hyper: 'all', costMin: -1, costMax: -1, levelMin: -1, levelMax: -1, tags: '', tagMode: 'any' };
  const cost = createNode('action:adjustCardCost', { x: 400, y: 320 }); cost.config = { mode: 'add' }; cost.values.amount = -1;
  graph.nodes.push(restrict, cost);
  graph.edges.push(
    { id: 'fb56-run', source: graph.nodes[0].id, sourcePort: 'next', target: restrict.id, targetPort: 'in', kind: 'exec' },
    { id: 'fb56-self', source: graph.nodes[0].id, sourcePort: 'self', target: restrict.id, targetPort: 'target', kind: 'data' },
    { id: 'fb56-next', source: restrict.id, sourcePort: 'next', target: cost.id, targetPort: 'in', kind: 'exec' },
    { id: 'fb56-self2', source: graph.nodes[0].id, sourcePort: 'self', target: cost.id, targetPort: 'target', kind: 'data' },
  );
  const card = { id: 'fb056-card', kind: 'card', name: '出卡限制验收', description: '', author: '', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const library = page.locator('.graph-navigation .node-library'), inspector = page.locator('.graph-inspector');
  await expect(library.getByRole('button', { name: /▸ 常驻效果/ })).toHaveCount(1);
  await page.getByLabel('搜索节点和属性').fill('使用卡片');
  await expect(page.locator('.node-library-item', { hasText: '使用卡片限制' })).toBeVisible();
  await expect(page.locator('.node-library-item', { hasText: '使用费用修正' })).toBeVisible();
  await page.getByLabel('搜索节点和属性').fill('');

  await page.locator(`.react-flow__node[data-id="${restrict.id}"] header`).click();
  const mode = inspector.getByLabel('怎么限制', { exact: true });
  await expect(mode.locator('option', { hasText: '不能' })).toHaveCount(1);
  await expect(mode.locator('option', { hasText: '只能' })).toHaveCount(1);
  await expect(inspector.getByText('一个条件都没填＝不生效', { exact: false })).toBeVisible();
  await mode.selectOption('canOnly');
  await expect(inspector.getByText('＝这个席位一张卡都不能用', { exact: false })).toBeVisible();
  // 填上任意一个条件（这里用费用下限），提示就该收掉；卡片类型下拉给的就是筛选那套取值。
  await inspector.getByLabel('费用下限（-1 为不限）').fill('5');
  await expect(inspector.getByText('一个条件都没填')).toHaveCount(0);
  await expect(inspector.getByLabel('卡片类型', { exact: true }).locator('option', { hasText: '增益' })).toHaveCount(1);
  await page.locator(`.react-flow__node[data-id="${cost.id}"] header`).click();
  const costMode = inspector.getByLabel('怎么改费用', { exact: true });
  await expect(costMode.locator('option', { hasText: '加值' })).toHaveCount(1);
  await expect(costMode.locator('option', { hasText: '倍率' })).toHaveCount(1);
  await expect(costMode).toHaveValue('add');
  // FB-056 复验返工（真人 11-12 15:29 打回：写「乘 0.33333」结果费用直接变 0）：属性页要写明怎么合并，
  // 小数倍率也写得进去、存得住，不会被编辑层或存储层中途取整成 0（引擎那侧的用例钉住它按原值参与）。
  await expect(inspector.getByText('只在最后向下取整一次', { exact: false })).toBeVisible();
  await expect(inspector.getByText('倍率写小数会按你写的原值参与', { exact: false })).toBeVisible();
  await costMode.selectOption('multiply');
  await inspector.locator('.inspector-input', { hasText: '修正' }).locator('input').fill('0.33333');
  await page.screenshot({ path: '.cache/screenshots/第二十五波/light-01-使用卡片常驻节点与空条件提示.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第二十五波/dark-01-使用卡片常驻节点与空条件提示.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });

  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = await (await request.get('/api/library')).json();
  const nodes = stored.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0].nodes;
  expect(nodes.find((n: { id: string }) => n.id === restrict.id).config).toMatchObject({ mode: 'canOnly', costMin: 5, cardType: 'all' });
  expect(nodes.find((n: { id: string }) => n.id === cost.id)).toMatchObject({ config: { mode: 'multiply' }, values: { amount: 0.33333 } });
  expect(errors).toEqual([]);
  expect((await request.delete('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ids: [card.id] } })).ok()).toBe(true);
});

// FB-058（真人 2026-11-12 18:16 提的新需求）：常驻生效节点「属性固定」。
// 界面落点：只在「常驻生效」图提供、归入「常驻效果/属性」；属性下拉给那七项（骰子三项不在里面）；
// 「固定不是加法、排在属性修正之后、多条以最晚结算为准」这句写在属性页里；config 与数值存得进去也读得回来。
test('the FB-058 stat-fix node loads in the passive graph, explains the pin and survives a save', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('passive', '常驻生效');
  const pin = createNode('action:fixStat', { x: 400, y: 60 });
  pin.config = { stat: 'atk' };
  graph.nodes.push(pin);
  graph.edges.push(
    { id: 'fb58-run', source: graph.nodes[0].id, sourcePort: 'next', target: pin.id, targetPort: 'in', kind: 'exec' },
    { id: 'fb58-self', source: graph.nodes[0].id, sourcePort: 'self', target: pin.id, targetPort: 'target', kind: 'data' },
  );
  const card = { id: 'fb058-card', kind: 'card', name: '属性固定验收', description: '', author: '', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const inspector = page.locator('.graph-inspector');
  // 节点库：搜得到「属性固定」（与「常驻属性修正」「限制骰子点数」一样只在常驻图这一侧列出，FB-024 口径）。
  await page.getByLabel('搜索节点和属性').fill('属性固定');
  await expect(page.locator('.node-library-item', { hasText: '属性固定' })).toBeVisible();
  await expect(page.locator('.graph-navigation .node-library').getByRole('button', { name: '属性固定', exact: true })).toHaveAttribute('title', '常驻效果 › 属性');
  await page.getByLabel('搜索节点和属性').fill('常驻属性修正');
  await expect(page.locator('.graph-navigation .node-library').getByRole('button', { name: '常驻属性修正', exact: true })).toHaveAttribute('title', '常驻效果 › 属性');
  await page.getByLabel('搜索节点和属性').fill('');

  // 节点上的属性下拉只有那七项（外加「请选择」那颗占位项）：骰子数量 / 倍率 / 点数不在候选里（它们另有 FB-021 的合并口径）。
  const node = page.locator(`.react-flow__node[data-id="${pin.id}"]`);
  const nodeStat = node.getByLabel('要固定的属性', { exact: true });
  await expect(nodeStat.locator('option')).toHaveCount(8);
  for (const label of ['攻击', '防御', '闪避', '恢复', '移动', '手牌上限']) {
    await expect(nodeStat.locator('option', { hasText: label })).toHaveCount(1);
  }
  // 那颗骰子属性（diceMultiply）在下拉里根本不存在——直接按 value 选也会失败，这里只数数量与逐项核对。
  await node.click();
  // 属性页：字段名写全 + 那句「固定不是加法」就地写明（FB-036 那一类就地提示）。
  await node.locator('header').click();
  const inspectorStat = inspector.getByLabel('要固定的属性', { exact: true });
  await expect(inspectorStat).toBeVisible();
  await expect(inspector.getByText('固定」不是加法', { exact: false })).toBeVisible();
  await expect(inspector.getByText('以最晚结算到的那一条为准', { exact: false })).toBeVisible();
  await inspectorStat.selectOption('handKeep');
  await expect(nodeStat).toHaveValue('handKeep');
  await inspector.locator('.inspector-input', { hasText: '修正' }).locator('input').fill('2');

  await page.screenshot({ path: '.cache/screenshots/第二十九波/light-01-属性固定节点与口径提示.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第二十九波/dark-01-属性固定节点与口径提示.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });

  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = await (await request.get('/api/library')).json();
  const storedNode = stored.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === pin.id);
  expect(storedNode).toMatchObject({ config: { stat: 'handKeep' }, values: { amount: 2 } });
  expect(errors).toEqual([]);
});

// FB-066 / FB-067 / FB-061（真人 2026-11-12 22:49 – 11-13 01:23 连提的三条工坊侧改动）：
// ① 新节点「限时属性调整」：属性下拉就是「属性固定」那七项，另有「计时单位」四档，幅度与持续时间走端口；
// ② 「计算 / 比较」的算法下拉里多一项「拼接」（就在现有那张表里，不是另开一档模式）：选了它节点标签变成「文本拼接」、输出一段文本；
// ③ 「调整属性」的属性下拉从此没有「手牌上限」（它已经是角色属性，走常驻效果那条通道）。
test('the FB-066 timed adjustment, the FB-067 concat operator and the FB-061 trimmed stat list load and survive a save', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const tune = createNode('action:adjustStatTimed', { x: 420, y: 60 }); tune.config = { stat: 'atk', unit: 'turn' }; tune.values.amount = 2; tune.values.duration = 2;
  const join = createNode('binary', { x: 420, y: 300 }); join.config = { operator: 'concat' }; join.values.left = '等级 '; join.values.right = 1;
  const notice = createNode('action:notice', { x: 420, y: 460 });
  const raise = createNode('action:change', { x: 420, y: 620 }); raise.config = { stat: 'maxHp' }; raise.values.amount = 1;
  graph.nodes.push(tune, join, notice, raise);
  graph.edges.push(
    { id: 'fb66-run', source: graph.nodes[0].id, sourcePort: 'next', target: tune.id, targetPort: 'in', kind: 'exec' },
    { id: 'fb66-self', source: graph.nodes[0].id, sourcePort: 'self', target: tune.id, targetPort: 'target', kind: 'data' },
    { id: 'fb66-notice', source: tune.id, sourcePort: 'next', target: notice.id, targetPort: 'in', kind: 'exec' },
    { id: 'fb66-text', source: join.id, sourcePort: 'value', target: notice.id, targetPort: 'text', kind: 'data' },
    { id: 'fb66-raise', source: notice.id, sourcePort: 'next', target: raise.id, targetPort: 'in', kind: 'exec' },
    { id: 'fb66-raise-self', source: graph.nodes[0].id, sourcePort: 'self', target: raise.id, targetPort: 'target', kind: 'data' },
  );
  const card = { id: 'fb066-card', kind: 'card', name: '限时调整与文本档', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const inspector = page.locator('.graph-inspector');

  // ① 节点库搜得到「限时属性调整」（与「调整属性」同一个大类，因为它是执行节点、不进常驻图）。
  await page.getByLabel('搜索节点和属性').fill('限时属性调整');
  await expect(page.locator('.node-library-item', { hasText: '限时属性调整' })).toBeVisible();
  await page.getByLabel('搜索节点和属性').fill('');

  const tuneNode = page.locator(`.react-flow__node[data-id="${tune.id}"]`);
  const joinNode = page.locator(`.react-flow__node[data-id="${join.id}"]`);
  const raiseNode = page.locator(`.react-flow__node[data-id="${raise.id}"]`);
  // 属性下拉＝那七项（外加「请选择」占位项），与「属性固定」同一份清单；骰子三项不在里面。
  const tuneStat = tuneNode.getByLabel('要限时调整的属性', { exact: true });
  await expect(tuneStat.locator('option')).toHaveCount(8);
  for (const label of ['攻击', '防御', '闪避', '恢复', '移动', '手牌上限', '可用卡片次数']) {
    await expect(tuneStat.locator('option', { hasText: label })).toHaveCount(1);
  }
  await expect(tuneStat.locator('option', { hasText: '骰子' })).toHaveCount(0);
  // 计时单位沿用储备效果那四档（DURATION_LABELS 那一份措辞：自身回合 / 轮次 / 战斗 / 每回合消耗）。
  const tuneUnit = tuneNode.getByLabel('计时单位', { exact: true });
  for (const label of ['自身回合', '轮次', '战斗', '每回合消耗']) {
    await expect(tuneUnit.locator('option', { hasText: label })).toHaveCount(1);
  }
  // 字段名写全（共用那两个字在这里看不出是「要限时调整的那一项」）。
  await tuneNode.click(); await tuneNode.locator('header').click();
  await expect(inspector.getByLabel('要限时调整的属性', { exact: true })).toBeVisible();
  await inspector.getByLabel('要限时调整的属性', { exact: true }).selectOption('handKeep');
  await expect(tuneStat).toHaveValue('handKeep');
  await inspector.getByLabel('计时单位', { exact: true }).selectOption('chapter');
  await expect(tuneUnit).toHaveValue('chapter');

  // ② 「计算 / 比较」：拼接就在现有那张算法下拉里（真人 11-13 02:0x 改的口径：不另开「数值 / 文本」那种并行模式），
  // 选了它节点标签就换成「文本拼接」、输出一段文本，下游那颗「弹窗提示」的文字端口正好接得住。
  //（节点正文里标签与紧跟着的字段名会被无障碍树并成一段文字，所以这里按「包含」而不是「整段等于」比对。）
  await expect(joinNode.getByText('文本拼接', { exact: false })).toHaveCount(1);
  const joinOperator = joinNode.getByLabel('运算', { exact: true });
  await expect(joinOperator).toHaveValue('concat');
  // 整列候选逐项核对：老算法一个没动、仍按符号写，「拼接」多排在最后（外加「请选择」占位项）。
  await expect(joinOperator.locator('option')).toHaveText(['请选择', '+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'contains', '拼接']);
  // 切回加法：标签回到「计算 +」，输出成了数值 → 接文本端口当场报「端口类型不兼容」（两种输出的类型确实不同）。
  await joinNode.click(); await joinNode.locator('header').click();
  await inspector.getByLabel('运算', { exact: true }).selectOption('+');
  await expect(joinNode.getByText('计算 +', { exact: false })).toHaveCount(1);
  await expect(joinNode.getByText('文本拼接', { exact: false })).toHaveCount(0);
  await expect(page.locator('.graph-diagnostics')).toContainText('端口类型不兼容');
  // 再切回「拼接」，这份作品才存得进去（存的就是节点 config）。
  await inspector.getByLabel('运算', { exact: true }).selectOption('concat');

  // ③ 「调整属性」的属性下拉从此只有四项，手牌上限不在里面（真人 11-12 22:49）。
  const raiseStat = raiseNode.getByLabel('属性', { exact: true });
  await expect(raiseStat.locator('option', { hasText: '手牌上限' })).toHaveCount(0);
  // 整份候选逐项核对（按 hasText 数「生命」会同时命中「生命上限」，所以这里比对整列文本）。
  await expect(raiseStat.locator('option')).toHaveText(['请选择', '生命', '生命上限', '星星', '胜利数']);

  await page.screenshot({ path: '.cache/screenshots/第三十波/light-01-限时属性调整与文本拼接.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第三十波/dark-01-限时属性调整与文本拼接.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });

  // 三处配置都要存进作品并读得回来（存的就是节点 config，别被界面层吃掉或改写）。
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = await (await request.get('/api/library')).json();
  const nodes = stored.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0].nodes;
  expect(nodes.find((n: { id: string }) => n.id === tune.id)).toMatchObject({ config: { stat: 'handKeep', unit: 'chapter' }, values: { amount: 2, duration: 2 } });
  expect(nodes.find((n: { id: string }) => n.id === join.id)).toMatchObject({ config: { operator: 'concat' }, values: { left: '等级 ', right: 1 } });
  expect(nodes.find((n: { id: string }) => n.id === raise.id)).toMatchObject({ config: { stat: 'maxHp' } });
  expect(errors).toEqual([]);
});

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

// 动态费用（真人 2026-11-19 提的这条，复验时改了两处口：「改为始终可以勾选动态费用。在采用动态费用时自动添加一个
// 已经设置好参数和输出的子图」「不再能够主动选择计算子图作为费用，而是将这个功能与这个初始准备好参数的子图绑定，
// 费用子图不能删除，只要生成过这个子图，即使关掉动态费用也只会隐藏而不会删除」）。
// 这条用例钉界面这一侧：勾选框任何时候都能动、开关与那张专属图绑死、关掉只隐藏不删除、没生成过时当场生成一张；
// 结算那一侧（现算扣星、极端状态按 0、修正与限制叠加、编译期点名形状）钉在 tests/dynamic-cost.test.ts。
test('the dynamic-cost switch binds one prepared subgraph, hides it when off and generates one when missing', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  // 作品 A：一张参数与输出都备好的费用子图（返回 2，与卡面那格 3 不同），开关已经开着。
  const priced = createGraph('function', '费用算法');
  const returns = createNode('return');
  priced.nodes.push(returns);
  priced.edges.push({ id: 'cost-exec', source: priced.nodes[0].id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' });
  priced.inputs = [
    { id: 'user', label: '使用者', type: t.object('unit') },
    { id: 'card', label: '这张卡', type: t.optional(t.object('card')) },
    { id: 'base', label: '卡面费用', type: t.finite },
    { id: 'game', label: '对局', type: t.object('game') },
  ];
  priced.outputs = [{ id: 'cost', label: '费用', type: t.finite, default: 2 }];
  const bound = { kind: 'card', id: 'dynamic-cost-bound', name: '动态费用绑定', author: '', revision: 1, description: '', cardType: 'boost', cost: 3, level: 1, maxCopies: 1, hyper: false, scripts: [],
    dynamicCost: true, costGraphId: priced.id, effectGraph: { version: 2, graphs: [priced], variables: [], records: [] } };
  // 作品 B：一张图都没有，勾上那一刻才当场生成。
  const fresh = { kind: 'card', id: 'dynamic-cost-fresh', name: '动态费用新建', author: '', revision: 1, description: '', cardType: 'boost', cost: 4, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [], variables: [], records: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  for (const work of [bound, fresh]) {
    const saved = await request.post('/api/library', { headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: work.name, definitions: [work] } });
    expect(saved.ok(), await saved.text()).toBe(true);
  }
  const stored = async (id: string) => (await (await request.get('/api/library')).json()).definitions.find((item: { id: string }) => item.id === id);
  const costGraphs = async (id: string) => (await stored(id)).effectGraph.graphs.filter((item: { kind: string }) => item.kind === 'function');
  const face = page.locator('.live-card-preview .small-label');
  const dynamic = page.getByRole('checkbox', { name: '费用来自动态计算', exact: true });
  const navGraph = (name: RegExp) => page.locator('.graph-navigation').getByRole('button', { name });

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: bound.name, exact: true }).click();
  // 局外没有对局状态：卡面写「不定」；这一颗勾选框任何时候都能动（旧版没图时是灰的，已经改掉）。
  await expect(face).toContainText('不定');
  await expect(dynamic).toBeChecked();
  await expect(dynamic).toBeEnabled();
  // 斜体这条显示口径（真人 2026-11-20）：开着动态费用时卡面那一枚星数排斜体，与写死的费用区分开。
  await expect(face.locator('.cost-dynamic')).toHaveCount(1);
  await expect(face.locator('.cost-dynamic')).toHaveCSS('font-style', 'italic');
  await expect(page.getByText('第一次勾上会自动生成一张', { exact: false })).toBeVisible();

  // 那张专属图认得出来：图列表里有它、「图设置」写明它的身份与删除限制、参数端口都备好了（不用补）。
  await page.getByRole('button', { name: /效果节点/ }).click();
  await navGraph(/费用算法/).click();
  await page.getByRole('button', { name: '图设置', exact: true }).click();
  await expect(page.getByText('这张图是这张卡的费用计算子图')).toBeVisible();
  await expect(page.getByText('这张图不能删除，也不能换成别的图', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '删除此图', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '补回费用参数', exact: true })).toHaveCount(0);
  for (const label of ['使用者', '这张卡', '卡面费用', '对局']) await expect(page.locator(`input[value="${label}"]`)).toHaveCount(1);

  // 关掉开关：卡面回到卡面那格的数字，那张图从图列表里消失——但只是被藏起来。
  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await dynamic.uncheck();
  await expect(face).toContainText('✦ 3');
  await expect(page.getByText('这张作品已经有一张「费用计算」子图', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(navGraph(/费用算法/)).toHaveCount(0);
  // 再勾上：用的还是**同一张**，图列表里它又出现，作品里也不会多出一张新的。
  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await dynamic.check();
  await expect(face).toContainText('不定');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(navGraph(/费用算法/)).toHaveCount(1);
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  expect(await stored(bound.id)).toMatchObject({ dynamicCost: true, costGraphId: priced.id });
  expect(await costGraphs(bound.id)).toHaveLength(1);

  // 对局沙盒：这一张的手牌卡面写引擎现算的 2 星——不是卡面那格 3，也不是局外那句「不定」。
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  const hand = page.locator('.hand-card', { hasText: bound.name }).first();
  await expect(hand).toContainText('✦ 2');
  await expect(hand).not.toContainText('不定');
  // 对局里那张手牌卡面也一样：引擎现算的数字排斜体（真人 2026-11-20）。
  await expect(hand.locator('.cost-dynamic')).toHaveCSS('font-style', 'italic');
  await page.screenshot({ path: '.cache/screenshots/dev79-cost-sandbox-hand.png', fullPage: true });

  // 作品 B：什么图都没有也照样能勾——当场生成一张三个入参与数值输出都备好的「费用计算」。
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: fresh.name, exact: true }).click();
  await expect(dynamic).not.toBeChecked();
  await expect(dynamic).toBeEnabled();
  await expect(face).toContainText('✦ 4');
  // 没开动态费用时不该有斜体标记（这条区分只跟着开关走）。
  await expect(face.locator('.cost-dynamic')).toHaveCount(0);
  await expect(page.getByText('不勾就用这格「费用」的固定数', { exact: false })).toBeVisible();
  await dynamic.check();
  await expect(face).toContainText('不定');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const created = await costGraphs(fresh.id);
  expect(created).toHaveLength(1);
  expect(created[0].name).toBe('费用计算');
  expect(created[0].inputs.map((port: { id: string }) => port.id)).toEqual(['user', 'card', 'base', 'game']);
  expect(created[0].outputs.map((port: { id: string; type: { kind: string } }) => [port.id, port.type.kind])).toEqual([['cost', 'finite']]);
  expect(await stored(fresh.id)).toMatchObject({ dynamicCost: true, costGraphId: created[0].id });

  expect(errors).toEqual([]);
  expect((await request.delete('/api/library', { headers, data: { ids: [bound.id, fresh.id] } })).ok()).toBe(true);
});
