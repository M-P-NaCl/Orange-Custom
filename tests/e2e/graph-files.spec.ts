import { test, expect } from './fixtures';
import { readFile } from 'node:fs/promises';
import { createGraph, createNode, type EffectGraphDocument } from '../../src/shared/graph/types';

import type { SubgraphTemplate } from '../../src/shared/graph/subgraphTemplates';
import { decodeGraphFile } from '../../src/shared/graph/graphFiles';
import { CONTENT_VERSION, type CardDefinition, type ContentPack, type ReserveDefinition } from '../../src/shared/types';



test('separates template names and sources and inserts the renamed graph', async ({ page, request }) => {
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
  await expect.poll(async () => (await readTemplates()).some(item => item.name === '子图模板验收：运行模板验收' && item.sourceName === reserve.name)).toBe(true);
  expect((await readLibrary()).definitions.some(item => item.kind === 'subgraph')).toBe(false);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const side = page.getByRole('complementary', { name: '子图模板' });
  // full 那次 e2e 是 --workers=1：同一 worker 里前面波次（app-workshop 的 FB-142 那条会留下一颗「新计算子图」）
  // 和这条共用一份模板库，侧栏里可能不止一颗模板。按来源把本条那颗模板的行圈出来再做单数断言，
  // 别让多出来的模板把 side.locator('strong') 顶成 strict-mode 违规。
  const row = side.locator('li').filter({ hasText: '子图模板验收' });
  await expect(row.locator('strong')).toHaveText('子图模板验收：运行模板验收');
  await expect(row.locator('.template-source')).toHaveText('来源：子图模板验收');
  const titleSize = await row.locator('strong').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  const sourceSize = await row.locator('.template-source').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  expect(sourceSize).toBeLessThan(titleSize);
  await row.getByRole('button', { name: '重命名', exact: true }).click();
  const name = row.getByRole('textbox', { name: '模板图名', exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('子图模板验收：运行模板验收');
  await name.fill('取消的改名');
  await name.press('Escape');
  await expect(row.getByText('子图模板验收：运行模板验收', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: '重命名', exact: true }).click();
  await name.fill('  快速运行  ');
  await name.press('Enter');
  await expect(row.locator('strong')).toHaveText('快速运行');
  await expect(row.locator('.template-source')).toHaveText('来源：子图模板验收');
  await side.screenshot({ path: '.cache/screenshots/template-name-source-desktop.png', animations: 'disabled' });
  const renamedDownload = page.waitForEvent('download');
  await row.getByRole('button', { name: '导出子图模板', exact: true }).click();
  const renamedFile = await renamedDownload;
  expect(renamedFile.suggestedFilename()).toBe('快速运行.ojgraph');
  const renamedTemplate = decodeGraphFile(await readFile((await renamedFile.path())!, 'utf8'), 'renamed');
  expect(renamedTemplate.kind === 'subgraph' && renamedTemplate.template.sourceName).toBe(reserve.name);
  expect(renamedTemplate.kind === 'subgraph' && renamedTemplate.template.displayName).toBe('快速运行');
  await page.setViewportSize({ width: 390, height: 520 });
  await expect(row.locator('strong')).toHaveText('快速运行');
  await expect(row.locator('.template-source')).toBeVisible();
  await side.screenshot({ path: '.cache/screenshots/template-name-source-narrow.png', animations: 'disabled' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await expect(row.locator('strong')).toHaveText('快速运行');
  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: /模板验收事件/ }).click();
  await page.getByLabel('搜索节点和属性').fill('快速运行');
  await page.getByRole('button', { name: /子图模板/ }).locator('..').getByRole('button', { name: '快速运行', exact: true }).click();
  await expect(page.locator('.graph-canvas')).toContainText('快速运行');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  const getDocument = async () => (await readLibrary()).definitions.find(item => item.id === reserve.id)?.effectGraph;
  await expect.poll(async () => (await getDocument())?.graphs.length).toBe(3);
  const document = (await getDocument())!;
  const call = document.graphs[0].nodes.find(node => node.type === 'call')!;
  expect(call.config).toEqual({ graphId: document.graphs[2].id });
  expect(document.graphs[2].name).toBe('快速运行');
  const template = (await readTemplates()).find(item => item.name === '子图模板验收：运行模板验收')!;
  expect(template.displayName).toBe('快速运行');
  expect(template.sourceName).toBe(reserve.name);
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
  // 与 11 那条同理：full 那次 e2e 是 --workers=1，同 worker 前面的 app-workshop FB-142 会留下一颗
  // 「新计算子图」，侧栏里就不止一条模板——把导出按钮圈进本条 legacy 那一行，别让多出来的行顶成
  // strict-mode 违规。
  const row = templatePanel.locator('li').filter({ hasText: 'legacy：可提取子图' });
  const templateDownload = page.waitForEvent('download');
  await row.getByRole('button', { name: '导出子图模板', exact: true }).click();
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
    return templates.filter(template => template.name === 'legacy：可提取子图').map(template => template.id).length;
  }).toBe(2);
  // 收尾：这条会留下两颗 legacy 模板（上面刚断言到 2 颗）；删掉，别让同 worker 里后面的用例
  // 在共享模板库里越堆越多。
  const legacy: SubgraphTemplate[] = await (await request.get('/api/subgraph-templates')).json();
  for (const template of legacy) {
    if (template.name !== 'legacy：可提取子图') continue;
    expect((await request.delete('/api/subgraph-templates', { headers, data: { id: template.id } })).ok()).toBe(true);
  }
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
  expect(bundle.templates.map(template => template.name)).toEqual([`${reserve.name}：${event.name}`, `${reserve.name}：${passive.name}`]);
  expect(bundle.templates.map(template => template.sourceName)).toEqual([reserve.name, reserve.name]);
  expect(bundle.templates[0].document.graphs.map(graph => graph.id)).toEqual([event.id, helper.id]);

  await page.locator('.graph-toolbar input[type=file]').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer });
  const importDialog = page.getByRole('dialog', { name: '选择要导入的子图' });
  await importDialog.getByRole('checkbox', { name: /归档事件图/ }).uncheck();
  await importDialog.getByRole('button', { name: '导入所选子图' }).click();
  await expect.poll(async () => {
    const templates: SubgraphTemplate[] = await (await request.get('/api/subgraph-templates')).json();
    return templates.filter(item => item.sourceName === reserve.name).map(item => item.name);
  }).toEqual([`${reserve.name}：${passive.name}`]);
  const rootTemplates = page.locator('.graph-navigation details').filter({ hasText: '事件与常驻图模板' });
  await rootTemplates.locator('summary').click();
  page.once('dialog', confirm => confirm.accept());
  await rootTemplates.getByRole('button', { name: `${reserve.name}：${passive.name}`, exact: true }).click();
  await expect(page.locator('.graph-toolbar strong')).toHaveText(`${reserve.name}：${passive.name}`);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect.poll(async () => {
    const library: ContentPack = await (await request.get('/api/library')).json();
    return library.definitions.find(item => item.id === reserve.id)?.effectGraph?.graphs
      .filter(graph => graph.kind === 'passive').map(graph => graph.id !== passive.id);
  }).toEqual([true]);
});


for (const inline of [false, true]) test(`round-trips reserve gain templates on ${inline ? 'inline' : 'standalone'} reserve pages`, async ({ page, request }) => {
  const event = createGraph('event', inline ? '内置获得效果归档' : '独立获得效果归档', 'onReserveGain');
  const reserve: ReserveDefinition = {
    id: inline ? 'gain-template-inline' : 'gain-template-reserve', kind: 'reserve', name: '获得效果储备', description: '', author: '', revision: 1,
    unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [event], variables: [], records: [] },
  };
  const owner: CardDefinition | ReserveDefinition = inline ? {
    id: 'gain-template-card', kind: 'card', name: '获得效果主作品', description: '', author: '', revision: 1,
    cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: false, scripts: [], inlineReserves: [reserve],
  } : reserve;
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: {
    format: 'orange-forge', version: CONTENT_VERSION, name: owner.name, definitions: [owner],
  } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: owner.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  if (inline) await page.getByLabel('节点页面').selectOption(reserve.id);
  await page.getByRole('button', { name: '导出/保存子图', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('dialog', { name: '导出/保存子图' }).getByRole('button', { name: '导出至文件', exact: true }).click();
  const file = await download;
  const buffer = await readFile((await file.path())!);
  await page.locator('.graph-toolbar input[type=file]').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer });
  await page.getByRole('dialog', { name: '选择要导入的子图' }).getByRole('button', { name: '导入所选子图' }).click();
  const roots = page.locator('.graph-navigation details').filter({ hasText: '事件与常驻图模板' });
  await roots.locator('summary').click();
  page.once('dialog', dialog => dialog.accept());
  await roots.getByRole('button', { name: new RegExp(event.name) }).click();
  await expect(page.locator('.graph-toolbar strong')).toHaveText(new RegExp(`：${event.name}$`));
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect.poll(async () => {
    const library: ContentPack = await (await request.get('/api/library')).json();
    const work = library.definitions.find(item => item.id === owner.id)!;
    const target = inline && work.kind === 'card' ? work.inlineReserves![0] : work;
    const restored = target.effectGraph?.graphs.find(graph => graph.hook === 'onReserveGain');
    return !!restored && restored.id !== event.id;
  }).toBe(true);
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
