import { test, expect } from './fixtures';
import { createGraph, createNode, type EffectGraphDocument } from '../../src/shared/graph/types';
import { CONTENT_VERSION, type CardDefinition, type ContentPack } from '../../src/shared/types';
import { connect } from './graph.helpers';

test('FB-134 inserts the compact property node from the library and persists its selected field', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('单属性节点测试');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('获取单个属性');
  await page.locator('.node-library').getByRole('button', { name: '获取单个属性', exact: true }).click();
  const compact = page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '单位 · 生命' }) });
  await expect(compact).toHaveCount(1);
  await expect(compact.locator('.react-flow__handle.source')).toHaveCount(1);
  const compactId = (await compact.getAttribute('data-id'))!;
  const entryId = (await page.locator('.react-flow__node').filter({ hasNot: page.locator('header', { hasText: '单位 · 生命' }) }).first().getAttribute('data-id'))!;
  await compact.getByLabel('属性', { exact: true }).selectOption('stars');
  await expect(compact).toHaveCount(0);
  await expect(page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '单位 · 星星' }) })).toHaveCount(1);
  await connect(page, entryId, 'self', compactId, 'object');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
});

// DEV-214（真人 2026-12-16）：「清除场地」从节点库插入——执行节点，没有输入，一颗「执行」输入与一颗「然后」输出。
test('DEV-214 inserts the clear-field node from the library', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('清除场地走查');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('清除场地');
  await page.locator('.node-library').getByRole('button', { name: '清除场地', exact: true }).click();
  const node = page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '清除场地' }) });
  await expect(node).toHaveCount(1);
  await expect(node.locator('.react-flow__handle.target')).toHaveCount(1);
  await expect(node.locator('.react-flow__handle.source')).toHaveCount(1);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
});

test('preset insertion keeps configuration through undo, redo, menus and saving; context limits explain disabled entries', async ({ page, request }) => {
  const event = createGraph('event', '完整事件', 'onPlay');
  const record = createGraph('event', '记录事件', 'turnStart');
  const calculation = createGraph('function', '只读计算');
  const procedure = createGraph('procedure', '含随机的流程');
  const random = createNode('random'); random.values = { min: 1, max: 6 };
  procedure.nodes.push(random);
  procedure.edges.push({ id: 'random-run', source: procedure.nodes[0].id, sourcePort: 'next', target: random.id, targetPort: 'in', kind: 'exec' });
  const safe = createGraph('procedure', '只记日志');
  const log = createNode('action:log'); log.values = { text: '记录' };
  safe.nodes.push(log);
  safe.edges.push({ id: 'log-run', source: safe.nodes[0].id, sourcePort: 'next', target: log.id, targetPort: 'in', kind: 'exec' });
  const document: EffectGraphDocument = { version: 2, graphs: [event, record, calculation, procedure, safe], variables: [], records: [] };
  const card: CardDefinition = { id: 'catalog-insertion', kind: 'card', name: '节点目录验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: document };
  const passive = createGraph('passive', '常驻入口');
  const sustained: CardDefinition = { ...card, id: 'catalog-passive', name: '常驻目录验收', cardType: 'gift', effectGraph: { ...document, graphs: [passive, procedure, calculation] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card, sustained] } });
  expect(response.ok(), await response.text()).toBe(true);
  for (const [id, name, graph] of [['catalog-random-template', '随机流程模板', procedure], ['catalog-log-template', '日志流程模板', safe]] as const) {
    const saved = await request.post('/api/subgraph-templates', { headers: { 'X-Forge-Key': hostKey }, data: { id, name, entryGraphId: graph.id, document: { ...document, graphs: [graph] } } });
    expect(saved.ok(), await saved.text()).toBe(true);
  }
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const nav = page.locator('.graph-navigation'), library = nav.locator('.node-library');
  const search = page.getByLabel('搜索节点和属性');
  const choose = async (query: string, name: string) => { await search.fill(query); return library.getByRole('button', { name, exact: true }); };
  await nav.getByRole('button', { name: /完整事件/ }).click();
  await (await choose('连接文本', '文本拼接')).click();
  const concat = page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '文本拼接' }) });
  await expect(concat).toHaveCount(1);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(concat).toHaveCount(0);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(concat.getByLabel('运算', { exact: true })).toHaveValue('concat');
  const layout = page.getByRole('button', { name: '自动布局', exact: true });
  await layout.click();
  await expect(layout).toBeEnabled();
  await page.getByRole('button', { name: '适应画布', exact: true }).click();

  // A data drag offers only presets compatible with the output type.
  const source = concat.locator('.react-flow__handle.source').first();
  const canvas = (await page.locator('.graph-canvas').boundingBox())!;
  await expect.poll(async () => {
    const box = (await source.boundingBox())!;
    return box.x > canvas.x && box.x + box.width < canvas.x + canvas.width;
  }).toBe(true);
  // Layout queues fit-view after measuring nodes. A single in-bounds frame can
  // precede that animation. Require a settled viewport before starting the gesture.
  await source.evaluate(async element => {
    await new Promise<void>((done, reject) => {
      let previous = '', stableSince = performance.now();
      const deadline = stableSince + 5000;
      const frame = () => {
        const rect = element.getBoundingClientRect();
        const key = [rect.x, rect.y, rect.width, rect.height].map(n => Math.round(n * 10)).join(',');
        const now = performance.now();
        if (key !== previous) { previous = key; stableSince = now; }
        if (now - stableSince >= 300) { done(); return; }
        if (now > deadline) { reject(new Error('Graph port did not settle after fit-view')); return; }
        requestAnimationFrame(frame);
      };
      frame();
    });
  });
  // A fixed bottom-center coordinate can be covered by the pannable minimap.
  // Pick a point that really belongs to the pane, excluding nodes and overlays.
  const drop = await page.locator('.react-flow__pane').evaluate(element => {
    const rect = element.getBoundingClientRect();
    // Keep away from edges, where React Flow automatically pans during a drag.
    for (let y = rect.top + 80; y < Math.min(rect.bottom, innerHeight) - 80; y += 32)
      for (let x = rect.left + 80; x < Math.min(rect.right, innerWidth) - 80; x += 32)
        if (window.document.elementFromPoint(x, y) === element) return { x: x - rect.left, y: y - rect.top };
    throw new Error('No uncovered canvas point for the data-wire drop');
  });
  await source.dragTo(page.locator('.react-flow__pane'), { targetPosition: drop });
  const menu = page.locator('.graph-add-menu');
  await expect(menu).toBeVisible();
  await menu.locator('input').fill('列表长度');
  await expect(menu.getByRole('button', { name: '列表长度', exact: true })).toHaveCount(0);
  await menu.locator('input').fill('连接文本');
  await menu.getByRole('button', { name: '文本拼接', exact: true }).click();
  await expect(concat).toHaveCount(2);
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(concat).toHaveCount(1);

  // A plain right-click uses the same recipes without the drag type filter.
  await page.locator('.react-flow__pane').click({ button: 'right', position: { x: 40, y: 40 } });
  await menu.locator('input').fill('列表数量');
  await menu.getByRole('button', { name: '列表长度', exact: true }).click();
  const collection = page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '列表查询' }) });
  await expect(collection).toHaveCount(1);
  // Supply a list before saving the otherwise unconfigured recipe.
  await collection.locator('header').click();
  const inspector = page.locator('.graph-inspector');
  const list = inspector.locator('.inspector-input').filter({ has: page.locator('strong', { hasText: /^列表$/ }) });
  for (const value of ['1', '2', '3']) {
    await list.getByRole('button', { name: '＋ 项', exact: true }).click();
    await list.locator('input:not([type="checkbox"])').last().fill(value);
  }

  await nav.getByRole('button', { name: /只读计算/ }).click();
  const damage = await choose('造成伤害', '造成伤害');
  await expect(damage).toBeDisabled(); await expect(damage).toContainText('只读图不能执行此操作');
  const context = await choose('上下文对象', '上下文对象');
  await expect(context).toBeDisabled(); await expect(context).toContainText('输入参数');
  await expect(await choose('含随机的流程', '含随机的流程')).toBeDisabled();
  await expect(await choose('随机流程模板', '随机流程模板')).toBeDisabled();
  await expect(await choose('写入变量', '写入变量')).toBeEnabled();
  await expect(await choose('连接文本', '文本拼接')).toBeEnabled();
  await search.fill('');
  const folders = await library.locator(':scope > .node-folder > .node-folder-toggle > span').allTextContents();
  expect(folders.map(name => name.slice(2).trim())).toEqual(['流程', '数值与逻辑', '变量与结构', '列表', '对象', '子图', '我的子图', '子图模板', '随机与选择', '游戏操作', '卡片', '全局效果', '随从', '储备', '主动效果', '演出与提示', '调试', '画布整理']);
  await page.getByRole('button', { name: '节点指南', exact: true }).click();
  const guide = page.getByRole('dialog', { name: '节点指南', exact: true });
  await expect(guide.getByText('当前图：只读计算', { exact: true })).toBeVisible();
  await expect(guide.locator('[data-key="entry"]')).toContainText('自动入口');
  await expect(guide.locator('[data-key="property"]')).toContainText('获取单个属性');
  await expect(guide.locator('[data-key="property"]')).not.toContainText('兼容节点');
  await expect(guide.locator('[data-key="return"]')).toContainText('仅计算子图与流程子图');
  const guideSearch = guide.getByLabel('搜索节点指南');
  await guideSearch.fill('连接文本');
  await expect(guide.locator('[data-key="preset:concat"]')).toContainText('配置快捷入口 · 创建 binary');
  await expect(guide.locator('[data-key="preset:concat"]')).toContainText('concat');
  await guideSearch.fill('查看牌组顶');
  await expect(guide.locator('[data-key="kit:deckTop"]')).toContainText('获取卡组顶 X 张');
  await guideSearch.fill('造成伤害');
  await expect(guide.locator('[data-key="action:damage"]')).toContainText('只读图不能执行此操作');
  await guideSearch.fill('随机流程模板');
  await expect(guide.locator('[data-key="catalog-random-template"]')).toContainText('复制模板并调用：随机流程模板');
  await guide.getByRole('button', { name: '关闭指南', exact: true }).click();
  await nav.getByRole('button', { name: /记录事件/ }).click();
  await expect(await choose('造成伤害', '造成伤害')).toBeDisabled();
  await expect(await choose('随机选取一项', '随机选取一项')).toBeDisabled();
  await expect(await choose('含随机的流程', '含随机的流程')).toBeDisabled();
  await expect(await choose('只记日志', '只记日志')).toBeEnabled();
  await expect(await choose('随机流程模板', '随机流程模板')).toBeDisabled();
  await expect(await choose('日志流程模板', '日志流程模板')).toBeEnabled();
  await expect(await choose('记录消息', '记录消息')).toBeEnabled();
  await expect(await choose('弹窗提示', '弹窗提示')).toBeEnabled();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect.poll(async () => {
    const pack: ContentPack = await (await request.get('/api/library')).json();
    const saved = pack.definitions.find(item => item.id === card.id)?.effectGraph?.graphs.find(graph => graph.id === event.id);
    return saved?.nodes.filter(node => node.type !== 'entry').map(node => ({ type: node.type, config: node.config, values: node.values }));
  }).toEqual([
    { type: 'binary', config: { operator: 'concat' }, values: {} },
    { type: 'collection', config: { operation: 'length', functionId: '' }, values: { list: [1, 2, 3] } },
  ]);
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await nav.getByRole('button', { name: /完整事件/ }).click();
  await expect(concat).toHaveCount(1); await expect(collection).toHaveCount(1);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: sustained.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await nav.getByRole('button', { name: /常驻入口/ }).click();
  await expect(await choose('随机选取一项', '随机选取一项')).toBeDisabled();
  await expect(await choose('玩家选择', '玩家选择')).toBeDisabled();
  await expect(await choose('含随机的流程', '含随机的流程')).toBeDisabled();
  await expect(await choose('日志流程模板', '日志流程模板')).toBeDisabled();
  await expect(await choose('常驻属性修正', '常驻属性修正')).toBeEnabled();
  await nav.getByRole('button', { name: /含随机的流程/ }).click();
  await expect(await choose('上下文对象', '上下文对象')).toBeDisabled();
  await expect(await choose('随机整数', '随机整数')).toBeEnabled();
  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await page.getByRole('button', { name: '节点指南', exact: true }).click();
  await expect(guide.getByText(/^当前图：/)).toHaveCount(0);
  await expect(guide.locator('[data-key="entry"]')).toContainText('自动入口');
  await guide.getByRole('button', { name: '关闭指南', exact: true }).click();
  expect(errors).toEqual([]);
});

test('DEV-209 inserts the list-insert node from the library with its three data ports', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('插入列表走查');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('插入列表');
  await page.locator('.node-library').getByRole('button', { name: '插入列表', exact: true }).click();
  const node = page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '插入列表' }) });
  await expect(node).toHaveCount(1);
  // 纯数据节点：列表 / 新元素 / 索引三颗输入（「索引」可选，不接＝加入尾部），一颗「结果」输出。
  await expect(node.locator('.react-flow__handle.target')).toHaveCount(3);
  await expect(node.locator('.react-flow__handle.source')).toHaveCount(1);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
});
