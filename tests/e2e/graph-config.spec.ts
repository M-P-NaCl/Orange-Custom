import { test, expect } from './fixtures';

import { createGraph, createNode, t, type EffectGraphDocument } from '../../src/shared/graph/types';

import { connect } from './graph.helpers';



import { CONTENT_VERSION, type CardDefinition, type ReserveDefinition } from '../../src/shared/types';


test('graph settings show the fixed type for passive and shared subgraphs', async ({ page, request }) => {
  const graph = createGraph('passive', '常驻生效');
  const reserve = { id: 'graph-kind-settings-test', kind: 'reserve', name: '图类型设置测试', description: '', author: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: reserve.name, definitions: [reserve] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: reserve.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await editor.getByRole('button', { name: '图设置', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('常驻效果');
  const newGraph = editor.getByLabel('新建图');
  for (const [kind, label] of [['procedure', '执行子图'], ['function', '计算子图']] as const) {
    await newGraph.selectOption(kind);
    await expect(editor.getByRole('status')).toHaveText(label);
  }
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
  // 常驻修正的属性菜单：七项属性＋合并后的「骰子数量」与未选择项（2026-12-09：数量增加与倍率合并成一项，运算承担增减与倍率；点数限定已拆为独立节点）。
  await expect(modNode.getByLabel('属性', { exact: true }).locator('option')).toHaveCount(9);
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
  // FB-021：切到骰子属性后，「投掷场合」勾选框同时出现在节点内与属性面板，并互相联动（2026-12-09：数量与倍率合并成「骰子数量」，点数勾选仍不在这一项里）。
  await inspector.getByLabel('属性', { exact: true }).selectOption('diceCount');
  await expect(modNode.locator('.dice-checks .dice-check-group').first()).toBeVisible();
  await inspector.locator('.dice-checks input[type="checkbox"]').first().check();
  await expect(modNode.locator('.dice-checks input[type="checkbox"]').first()).toBeChecked();
  await expect(inspector.locator('.dice-checks .dice-check-group')).toHaveCount(1); // 骰子数量只要场合，点数勾选已移出常驻修正节点（FB-021 复验）。
  // 2026-12-09：这颗节点多一颗「运算」下拉（与「伤害调整」同一套七种），节点内与检查器同步、双向联动。
  await expect(inspector.getByLabel('运算', { exact: true })).toHaveValue('+');
  await inspector.getByLabel('运算', { exact: true }).selectOption('*');
  await expect(modNode.getByLabel('运算', { exact: true })).toHaveValue('*');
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

test('the 玩家选择 node gains 已选择 / 未选择 / 然后 exits when 可选 is checked', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const chooser = createNode('choose', { x: 420, y: 80 }); chooser.config.label = '挑一个'; chooser.config.optional = false; chooser.values.options = ['甲', '乙'];
  graph.nodes.push(chooser);
  graph.edges.push({ id: 'oc-run', source: graph.nodes[0].id, sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'oc-card', name: '可选选择节点', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const chooserNode = page.locator(`.react-flow__node[data-id="${chooser.id}"]`);
  const inspector = page.locator('.graph-inspector');
  await chooserNode.locator('header').click();
  // 真人 2026-12-15：「操作者」输入端口就在节点上（可选——没接＝效果拥有者自己选，旧作品照旧）。
  await expect(chooserNode.locator('.node-port', { hasText: '操作者' })).toHaveCount(1);
  // 没勾「可选」：节点只有「然后」与「结果」两个出口，检查器里那颗勾选框没勾上。
  await expect(chooserNode.locator('.node-port.output', { hasText: '然后' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port.output', { hasText: '已选择' })).toHaveCount(0);
  await expect(chooserNode.locator('.node-port.output', { hasText: '未选择' })).toHaveCount(0);
  const optionalCheck = inspector.getByLabel('可选', { exact: true });
  await expect(optionalCheck).not.toBeChecked();
  // 勾上「可选」：节点多出「已选择 / 未选择」两条出口，属性页就地写明这条口径。
  await optionalCheck.check();
  await expect(chooserNode.locator('.node-port.output', { hasText: '已选择' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port.output', { hasText: '未选择' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port.output', { hasText: '然后' })).toHaveCount(1);
  await expect(inspector.locator('.help-tip[title*="勾上「可选」后"]')).toHaveCount(1);
  // 取消勾选：恢复旧形状（必须选一项、答完走「然后」）。
  await optionalCheck.uncheck();
  await expect(chooserNode.locator('.node-port.output', { hasText: '已选择' })).toHaveCount(0);
  await expect(chooserNode.locator('.node-port.output', { hasText: '未选择' })).toHaveCount(0);
  await expect(inspector.locator('.help-tip[title*="勾上「可选」后"]')).toHaveCount(0);
  // 勾回去保存：optional 进 config，读得回来。
  await optionalCheck.check();
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const saved = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === card.id);
  expect(saved.effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === chooser.id).config.optional).toBe(true);
});

// FB-149：「玩家选择（多选）」——下限 / 上限两颗输入端口、结果（列表）一个输出；没有「可选」勾选框
//（下限 0 就是它的替代品），也没有已选择 / 未选择分支；节点库里搜得到。
test('the 玩家选择（多选） node carries 下限 / 上限 ports, a list 结果 and no 可选 checkbox (FB-149)', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const chooser = createNode('chooseMany', { x: 420, y: 80 }); chooser.config.label = '挑几个'; chooser.values.options = ['甲', '乙', '丙'];
  graph.nodes.push(chooser);
  graph.edges.push({ id: 'cm-run', source: graph.nodes[0].id, sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'cm-node-card', name: '多选节点测试', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const chooserNode = page.locator(`.react-flow__node[data-id="${chooser.id}"]`);
  const inspector = page.locator('.graph-inspector');
  await chooserNode.locator('header').click();
  // 输入：选项 / 下限 / 上限 / 操作者；输出：只有 然后 与 结果（列表）——没有 已选择 / 未选择。
  await expect(chooserNode.locator('.node-port', { hasText: '选项' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port', { hasText: '下限' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port', { hasText: '上限' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port', { hasText: '操作者' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port.output', { hasText: '然后' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port.output', { hasText: '结果' })).toHaveCount(1);
  await expect(chooserNode.locator('.node-port.output', { hasText: '已选择' })).toHaveCount(0);
  await expect(chooserNode.locator('.node-port.output', { hasText: '未选择' })).toHaveCount(0);
  // 这颗节点没有「可选」勾选框。
  await expect(inspector.getByLabel('可选', { exact: true })).toHaveCount(0);
  // 节点库搜得到这两颗多选节点。
  await page.getByLabel('搜索节点和属性').fill('多选');
  await expect(page.locator('.node-library').getByRole('button', { name: '玩家选择（多选）', exact: true })).toHaveCount(1);
  await expect(page.locator('.node-library').getByRole('button', { name: '公开列表（多选）', exact: true })).toHaveCount(1);
});

test('the 展示列表 node has one 然后 exit, names only the 选项 port and saves its config (展示列表)', async ({ page, request }) => {
  // 「展示列表」（真人 2026-12-12）：节点只有「然后」一个出口（没有「结果」，也没有「已选择 / 未选择」）；
  // DEV-212（真人 2026-12-16）：「玩家」端口改可选——没接的两颗输入口里只有「选项」还被图检查点名；
  // 节点库里搜得到；config 存得回来。
  // 第一趟用**草稿**验诊断：带错图的作品过不了保存闸门（`/api/library` 当场拒），诊断本来也是编辑期看的。
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('展示列表草稿');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('展示列表');
  await page.locator('.node-library').getByRole('button', { name: '展示列表', exact: true }).click();
  const draftNode = page.locator('.react-flow__node').filter({ has: page.locator('header', { hasText: '展示列表' }) });
  await expect(draftNode).toHaveCount(1);
  // 出口形状：只有「然后」——没有「结果」，也没有「已选择 / 未选择」。
  await expect(draftNode.locator('.node-port.output', { hasText: '然后' })).toHaveCount(1);
  await expect(draftNode.locator('.node-port.output', { hasText: '结果' })).toHaveCount(0);
  await expect(draftNode.locator('.node-port.output', { hasText: '已选择' })).toHaveCount(0);
  await expect(draftNode.locator('.node-port.output', { hasText: '未选择' })).toHaveCount(0);
  // 默认提示是「请确认」——不是「玩家选择」那颗共用的「请选择」（真人 2026-12-13 点的）。
  await draftNode.locator('header').click();
  await expect(page.locator('.graph-inspector').getByLabel('选择提示', { exact: true })).toHaveValue('请确认');
  // 草稿自带一张示例卡（入口 → 恢复）；把「展示列表」接进执行链——没接到的节点只按「不参与执行」
  // 出提示，必填端口也就点不了名，所以先接上再验诊断。
  const draftId = (await draftNode.getAttribute('data-id'))!;
  const middle = page.locator('.react-flow__node').filter({ hasNot: page.locator('header', { hasText: '展示列表' }) }).filter({ hasNot: page.locator('header', { hasText: '入口' }) });
  const middleId = (await middle.first().getAttribute('data-id'))!;
  await connect(page, middleId, 'next', draftId, 'in');
  // DEV-212（真人 2026-12-16）：「玩家」端口改可选——没接的两颗输入口里只有「选项」还被图检查点名，
  // 「玩家」不再点名（没接＝默认效果拥有者来看并按「确认」）。
  await expect(page.locator('.graph-diagnostics')).toContainText('缺少输入：选项');
  await expect(page.locator('.graph-diagnostics')).not.toContainText('缺少输入：玩家');
  // 第二趟用接好的存档卡验配置往返：检查器里改「选择提示」并保存，config.label 存得回来。
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const list = createNode('displayList', { x: 420, y: 80 }); list.config.label = '看看'; list.values.options = ['甲', '乙'];
  graph.nodes.push(list);
  graph.edges.push(
    { id: 'dl-run', source: graph.nodes[0].id, sourcePort: 'next', target: list.id, targetPort: 'in', kind: 'exec' },
    { id: 'dl-self', source: graph.nodes[0].id, sourcePort: 'self', target: list.id, targetPort: 'target', kind: 'data' },
  );
  const card = { kind: 'card', id: 'dl-card', name: '展示列表节点', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const listNode = page.locator(`.react-flow__node[data-id="${list.id}"]`);
  const inspector = page.locator('.graph-inspector');
  await expect(listNode.locator('.node-port.output', { hasText: '然后' })).toHaveCount(1);
  await expect(listNode.locator('.node-port.output', { hasText: '结果' })).toHaveCount(0);
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await listNode.locator('header').click();
  const labelInput = inspector.getByLabel('选择提示', { exact: true });
  await expect(labelInput).toHaveValue('看看');
  await labelInput.fill('确认这份');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const saved = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === card.id);
  expect(saved.effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === list.id).config.label).toBe('确认这份');
});


// 真人 2026-11-28（两条一起）：「常量」的属性里多了四种作品定义——以前它只能出数值／布尔／文本，
// 所以一件作品定义没法当常量往下传；「创建列表」也加一颗同款的项目类型下拉，另加一项保持现状的「任意值」
// （不选它就只能填数字）。这条走查钉：两处下拉的候选、选了之后端口上显示的类型、作品下拉、
// 换类型时旧值清掉、缺项在编译期点名、属性页里那句口径，以及存进去读得回来。
test('the constant node picks a work definition while 创建列表 declares its item type', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const constant = createNode('literal', { x: 420, y: 60 }); constant.config.valueType = 'cardDefinition'; constant.values.value = { $ref: 'cardDefinition', id: 'typed-const-picked' };
  const give = createNode('action:giveCard', { x: 760, y: 60 }); give.values.target = { $ref: 'player', id: 'u0' };
  const hold = createNode('capture', { x: 420, y: 300 });
  const list = createNode('list', { x: 420, y: 520 }); list.config.count = 2;
  graph.nodes.push(constant, give, hold, list);
  graph.edges.push(
    { id: 'tc-run', source: graph.nodes[0].id, sourcePort: 'next', target: hold.id, targetPort: 'in', kind: 'exec' },
    { id: 'tc-give', source: hold.id, sourcePort: 'next', target: give.id, targetPort: 'in', kind: 'exec' },
    { id: 'tc-const', source: constant.id, sourcePort: 'value', target: give.id, targetPort: 'definition', kind: 'data' },
    { id: 'tc-list', source: list.id, sourcePort: 'value', target: hold.id, targetPort: 'value', kind: 'data' },
  );
  const picked = { kind: 'card', id: 'typed-const-picked', name: '可挑的作品', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [] };
  const owner = { ...picked, id: 'typed-const-owner', name: '常量与列表类型验收', effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: owner.name, definitions: [picked, owner] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: owner.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const constantNode = page.locator(`.react-flow__node[data-id="${constant.id}"]`);
  const listNode = page.locator(`.react-flow__node[data-id="${list.id}"]`);
  const inspector = page.locator('.graph-inspector'), diagnostics = page.locator('.graph-diagnostics');

  // ① 常量：选作品类型以后，节点里是触发按钮，点开是通用作品选择窗口（单选模式）挑作品（DEV-188：替掉旧下拉），存进来的引用读得回来。
  const constantType = constantNode.getByLabel('常量类型', { exact: true });
  await expect(constantType.locator('option')).toHaveText(['请选择', '数值（支持 ∞）', '有限数值', '布尔', '文本', '卡片定义', '角色定义', '地图', '储备定义']);
  const constantPicker = constantNode.getByLabel('结果', { exact: true });
  await expect(constantPicker).toHaveText(picked.name);
  await constantNode.locator('header').click();
  await expect(inspector.getByLabel('结果', { exact: true })).toHaveText(picked.name);
  // ② 换类型＝换那道控件，旧值清掉（文本里留着一条作品引用没有意义）。
  await inspector.getByLabel('常量类型', { exact: true }).selectOption('text');
  await expect(constantNode.getByLabel('结果', { exact: true })).toHaveCount(0);
  await expect(constantNode.getByLabel('输入值', { exact: true })).toHaveValue('');
  await expect(diagnostics).toContainText('端口类型不兼容');
  // ③ 换回作品类型却没挑作品：编辑期当场点名，不用等到跑一局才知道那条通道是空的。
  await inspector.getByLabel('常量类型', { exact: true }).selectOption('cardDefinition');
  await expect(constantNode.getByLabel('结果', { exact: true })).toHaveText('选择作品…');
  await expect(diagnostics).toContainText('还没挑一件作品');
  await constantNode.getByLabel('结果', { exact: true }).click();
  const constantDialog = page.getByRole('dialog', { name: '结果', exact: true });
  await expect(constantDialog).toBeVisible();
  await constantDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: picked.name }) }).click();
  await expect(constantDialog).toHaveCount(0);
  await expect(diagnostics).not.toContainText('还没挑一件作品');

  // ④ 创建列表：候选就是那张常量类型表多一项「任意值」（＝旧版行为），端口上显示的类型跟着变。
  const itemType = listNode.getByLabel('项目类型', { exact: true });
  await expect(itemType.locator('option')).toHaveText(['请选择', '任意值', '数值（支持 ∞）', '有限数值', '布尔', '文本', '卡片定义', '角色定义', '地图', '储备定义']);
  await expect(itemType).toHaveValue('any');
  await expect(listNode.locator('.node-port .port-type')).toHaveText(['任意值', '任意值', '列表<任意值>']);
  await itemType.selectOption('text');
  await expect(listNode.locator('.node-port .port-type')).toHaveText(['文本', '文本', '列表<文本>']);
  await listNode.getByLabel('输入值', { exact: true }).first().fill('甲');
  await expect(listNode.getByLabel('输入值', { exact: true }).first()).toHaveValue('甲');
  await itemType.selectOption('cardDefinition');
  await expect(listNode.locator('.node-port .port-type')).toHaveText(['卡片定义', '卡片定义', '列表<卡片定义>']);
  await expect(listNode.locator('.content-value')).toHaveCount(2);
  // 作品类的项目没有默认值：用到这颗节点时缺哪项就点名哪项；挑作品走触发按钮＋窗口（DEV-188）。
  await expect(diagnostics).toContainText('缺少输入：第 1 项');
  await expect(diagnostics).toContainText('缺少输入：第 2 项');
  await listNode.locator('header').click();
  await expect(inspector.locator('.help-tip[title*="「任意值」＝不限类型"]')).toHaveCount(1);
  await listNode.getByLabel('第 1 项', { exact: true }).click();
  const itemDialog = page.getByRole('dialog', { name: '第 1 项', exact: true });
  await expect(itemDialog).toBeVisible();
  await itemDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: picked.name }) }).click();
  await expect(itemDialog).toHaveCount(0);
  await listNode.getByLabel('第 2 项', { exact: true }).click();
  const item2Dialog = page.getByRole('dialog', { name: '第 2 项', exact: true });
  await expect(item2Dialog).toBeVisible();
  await item2Dialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: owner.name }) }).click();
  await expect(item2Dialog).toHaveCount(0);
  await expect(diagnostics).not.toContainText('缺少输入');

  await page.screenshot({ path: '.cache/screenshots/constant-item-types/light-01-常量选作品与列表项目类型.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/constant-item-types/dark-01-常量选作品与列表项目类型.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });

  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === owner.id).effectGraph.graphs[0].nodes;
  const nodeOf = (id: string) => stored.find((n: { id: string }) => n.id === id);
  expect(nodeOf(constant.id)).toMatchObject({ config: { valueType: 'cardDefinition' }, values: { value: { $ref: 'cardDefinition', id: picked.id } } });
  expect(nodeOf(list.id)).toMatchObject({
    config: { count: 2, itemType: 'cardDefinition' },
    values: { item0: { $ref: 'cardDefinition', id: picked.id }, item1: { $ref: 'cardDefinition', id: owner.id } },
  });
  expect(errors).toEqual([]);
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
  // 真人 2026-11-25：同一件作品的内置储备共用「谁能授予」那一圈，所以这一份兄弟姐妹也要进同一件作品的候选。
  const siblingGraph = createGraph('event', '同作品兄弟储备验收', 'turnStart');
  const siblingNode = createNode('action:endReserve', { x: 340, y: 80 });
  siblingGraph.nodes.push(siblingNode);
  const sibling = { ...standalone, id: 'scope-sibling-reserve', name: '同作品另一份内置储备', effectGraph: doc(siblingGraph) };
  reserveNode.values.definition = { $ref: 'reserveDefinition', id: foreign.id };
  graph.nodes.push(reserveNode);
  inlineGraph.nodes.push(inlineNode);
  const card: CardDefinition = {
    kind: 'card', cardType: 'boost', id: 'scope-owner', name: '储备归属验收', description: '', author: '', revision: 1,
    cost: 0, level: 1, maxCopies: 0, hyper: false, scripts: [], effectGraph: doc(graph), inlineReserves: [own, sibling],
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
  // DEV-188：旧下拉的「不可用选项」机制换成了——触发按钮写明「储备效果不可选」，窗口里钉一行禁用项保住当前值；
  // 候选范围内的作品在窗口里是点得到的行。
  for (const picker of [onNode, inInspector]) {
    await expect(picker).toHaveText(`储备效果不可选：${foreign.id}`);
    await picker.click();
    const dialog = page.getByRole('dialog', { name: '储备定义', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.work-picker-row-missing')).toContainText(`作品已缺失：${foreign.id}`);
    await expect(dialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: standalone.name }) })).toHaveCount(1);
    await expect(dialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: own.name }) })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  // 挑独立储备：单选点中即生效，节点那颗触发按钮跟着写名字。
  await inInspector.click();
  const pickDialog = page.getByRole('dialog', { name: '储备定义', exact: true });
  await expect(pickDialog).toBeVisible();
  await pickDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: standalone.name }) }).click();
  await expect(pickDialog).toHaveCount(0);
  await expect(onNode).toHaveText(standalone.name);

  const pages = page.getByLabel('节点页面');
  await pages.selectOption(own.id);
  await page.getByLabel('储备效果名称').fill('草稿内置储备');
  const onInlineNode = page.locator(`.react-flow__node[data-id="${inlineNode.id}"]`).getByLabel('储备定义', { exact: true });
  // 改名后的内置储备在候选里（名字跟着改），独立储备也在，其它作品的内置储备不在。
  await onInlineNode.click();
  const inlineDialog = page.getByRole('dialog', { name: '储备定义', exact: true });
  await expect(inlineDialog).toBeVisible();
  await expect(inlineDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: '草稿内置储备' }) })).toHaveCount(1);
  await expect(inlineDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: standalone.name }) })).toHaveCount(1);
  await expect(inlineDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: foreign.name }) })).toHaveCount(0);
  // 真人 2026-11-25：在一份内置储备的页面上，同一件作品的另一份内置储备也在候选里（以前只有它自己）。
  await expect(inlineDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: sibling.name }) })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(inlineDialog).toHaveCount(0);
  await pages.selectOption(sibling.id);
  const onSiblingNode = page.locator(`.react-flow__node[data-id="${siblingNode.id}"]`).getByLabel('储备定义', { exact: true });
  await onSiblingNode.click();
  const siblingDialog = page.getByRole('dialog', { name: '储备定义', exact: true });
  await expect(siblingDialog).toBeVisible();
  await expect(siblingDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: '草稿内置储备' }) })).toHaveCount(1);
  await expect(siblingDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: standalone.name }) })).toHaveCount(1);
  await expect(siblingDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: foreign.name }) })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(siblingDialog).toHaveCount(0);
  await pages.selectOption('');
  // 回到主作品页：改名后的内置储备同样在主作品的候选里。
  await onNode.click();
  const backDialog = page.getByRole('dialog', { name: '储备定义', exact: true });
  await expect(backDialog).toBeVisible();
  await expect(backDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: '草稿内置储备' }) })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(backDialog).toHaveCount(0);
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
  // DEV-188：作品定义字段换成了触发按钮＋窗口：逐个点开、点窗口里的行，窗口自关。
  // cardDefinition 专门挑本测试那张卡（名字与 ID 都是现成的常量），保存之后好对照。
  for (const object of ['cardDefinition', 'character', 'reserveDefinition', 'map']) {
    await recordNode.getByLabel(object, { exact: true }).click();
    const dialog = page.getByRole('dialog', { name: object, exact: true });
    await expect(dialog).toBeVisible();
    const row = object === 'cardDefinition'
      ? dialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: card.name }) })
      : dialog.locator('.work-picker-row-choice').first();
    await row.click();
    await expect(dialog).toHaveCount(0);
  }
  const chosenCard = card.id, chosenName = card.name;
  const cardPicker = recordNode.getByLabel('cardDefinition', { exact: true });
  await recordNode.locator('header').click(); await expect(inspector.getByLabel('cardDefinition', { exact: true })).toHaveText(chosenName);
  await inspector.getByLabel('cardDefinition', { exact: true }).click();
  const clearDialog = page.getByRole('dialog', { name: 'cardDefinition', exact: true });
  await expect(clearDialog).toBeVisible();
  await clearDialog.getByRole('button', { name: '清除选择', exact: true }).click();
  await expect(clearDialog).toHaveCount(0);
  await expect(cardPicker).toHaveText('不限 / 空值');
  await cardPicker.click();
  const redoDialog = page.getByRole('dialog', { name: 'cardDefinition', exact: true });
  await expect(redoDialog).toBeVisible();
  await redoDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: chosenName }) }).click();
  await expect(redoDialog).toHaveCount(0);
  await expect(cardPicker).toHaveText(chosenName);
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
  await recordNode.locator('header').click(); await expect(inspector.getByLabel('cardDefinition', { exact: true })).toHaveText(chosenName);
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
  await expect(inspector.getByLabel('节点说明')).toContainText('独立存在的相同种类实例合并统计');
  await expect(inspector.getByLabel('节点说明')).toContainText('计算中毒总层数作为伤害');
  const portDetails = inspector.getByLabel('节点说明').locator('details');
  await portDetails.getByText('端口与默认值', { exact: true }).click();
  await expect(portDetails.getByText('只统计属于此定义的储备实例。')).toBeVisible();
  await expect(portDetails.getByText('匹配的储备实例层数之和。')).toBeVisible();
  await expect(inspector.locator('.inspector-input').getByText('只统计属于此定义的储备实例。')).toHaveCount(0);
  const search = page.getByLabel('搜索节点和属性'); await search.fill('保存值');
  await library.getByRole('button', { name: '保存值', exact: true }).click();
  await expect(inspector.getByLabel('节点说明')).toContainText('保存对象引用只固定引用，不冻结该对象的属性');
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
  const cost = createNode('action:adjustCardCost', { x: 400, y: 480 }); cost.config = { mode: 'add' }; cost.values.amount = -1;
  // 「卡片条件」那颗内联下拉（真人 2026-12-09）把画布上的节点撑高一截，两颗的间距跟着让出来，
  // 免得上一颗的节点框盖住下一颗的标题（点标题那颗就选不中它）。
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
  await expect(inspector.locator('.help-tip[title*="一个条件都没填＝不生效"]'), 'FB-123：这句空条件口径收进问号').toHaveCount(1);
  await mode.selectOption('canOnly');
  await expect(inspector.locator('.help-tip[title*="＝这个席位一张卡都不能用"]')).toHaveCount(1);
  // 填上任意一个条件（这里用费用下限），提示就该收掉；卡片类型下拉给的就是筛选那套取值。
  await inspector.getByLabel('费用下限（-1 为不限）').fill('5');
  await expect(inspector.locator('.help-tip[title*="一个条件都没填"]')).toHaveCount(0);
  await expect(inspector.getByLabel('卡片类型', { exact: true }).locator('option', { hasText: '增益' })).toHaveCount(1);
  await page.locator(`.react-flow__node[data-id="${cost.id}"] header`).click();
  const costMode = inspector.getByLabel('怎么改费用', { exact: true });
  await expect(costMode.locator('option', { hasText: '加值' })).toHaveCount(1);
  await expect(costMode.locator('option', { hasText: '倍率' })).toHaveCount(1);
  await expect(costMode).toHaveValue('add');
  // FB-056 复验返工（真人 11-12 15:29 打回：写「乘 0.33333」结果费用直接变 0）：属性页要写明怎么合并，
  // 小数倍率也写得进去、存得住，不会被编辑层或存储层中途取整成 0（引擎那侧的用例钉住它按原值参与）。
  // FB-123（真人 2026-11-30）：这句口径现在写在属性页那颗问号的 title 里（悬停才显示），下面两条跟着改钉 title。
  await expect(inspector.locator('.help-tip[title*="只在最后向下取整一次"]')).toHaveCount(1);
  await expect(inspector.locator('.help-tip[title*="倍率写小数会按你写的原值参与"]')).toHaveCount(1);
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


// 「卡片条件」（真人 2026-12-09）：「使用卡片限制 / 使用费用修正」各接一张本作品的计算子图筛卡片。
// 属性页那颗下拉只列**计算子图**（执行子图不进候选），就地提示写清 1 进卡片实例 / 1 出布尔的形状；
// 接上子图后「只能 / 不能」的空条件提示就该收掉（条件图算填了条件）；config 存得进去也读得回来。
test('the card condition dropdown lists function subgraphs, persists the pick and counts as a filled condition (card condition)', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('passive', '常驻生效');
  const restrict = createNode('action:restrictCardUse', { x: 400, y: 60 });
  restrict.config = { mode: 'canOnly', cardType: 'all', hyper: 'all', costMin: -1, costMax: -1, levelMin: -1, levelMax: -1, tags: '', tagMode: 'any', conditionGraphId: '' };
  graph.nodes.push(restrict);
  graph.edges.push(
    { id: 'cc-run', source: graph.nodes[0].id, sourcePort: 'next', target: restrict.id, targetPort: 'in', kind: 'exec' },
    { id: 'cc-self', source: graph.nodes[0].id, sourcePort: 'self', target: restrict.id, targetPort: 'target', kind: 'data' },
  );
  // 一张形状合格的计算子图（1 进卡片实例、1 出布尔）与一张不该进候选的执行子图。
  const condition = createGraph('function', '贵卡才行');
  const returns = createNode('return');
  const flag = createNode('literal');
  flag.config = { valueType: 'boolean' };
  flag.values = { value: true };
  condition.nodes.push(returns, flag);
  condition.inputs = [{ id: 'card', label: '这张卡', type: t.object('card') }];
  condition.outputs = [{ id: 'ok', label: '满足', type: t.boolean }];
  condition.edges.push(
    { id: 'cc-exec', source: condition.nodes[0].id, sourcePort: 'next', target: returns.id, targetPort: 'in', kind: 'exec' },
    { id: 'cc-out', source: flag.id, sourcePort: 'value', target: returns.id, targetPort: 'ok', kind: 'data' },
  );
  const procedure = createGraph('procedure', '执行子图不该进候选');
  const card = { id: 'card-condition-e2e', kind: 'card', name: '卡片条件验收', description: '', author: '', revision: 1, cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph, condition, procedure], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const inspector = page.locator('.graph-inspector');
  await page.locator(`.react-flow__node[data-id="${restrict.id}"] header`).click();
  // 「只能」＋条件一个都没填：空条件那句先出现（与 FB-056 同一条口径）。
  await expect(inspector.locator('.help-tip[title*="＝这个席位一张卡都不能用"]')).toHaveCount(1);
  const conditionSelect = inspector.getByLabel('卡片条件', { exact: true });
  await expect(conditionSelect).toHaveCount(1);
  // 候选只列计算子图：这张在、那张执行子图不在。
  await expect(conditionSelect.locator('option', { hasText: '贵卡才行' })).toHaveCount(1);
  await expect(conditionSelect.locator('option', { hasText: '执行子图不该进候选' })).toHaveCount(0);
  await expect(inspector.locator('.help-tip[title*="恰好要有 1 个输入端口"]')).toHaveCount(1);
  // 空档写「不筛选」（真人 2026-12-09 追加）：默认情况就是这一颗选项，不是共用的「请选择」。
  await expect(conditionSelect.locator('option', { hasText: '不筛选' })).toHaveCount(1);
  await expect(conditionSelect).toHaveValue('');
  // 接上计算子图：空条件提示收掉（条件图算填了条件），取值也存得进去。
  await conditionSelect.selectOption(condition.id);
  await expect(inspector.locator('.help-tip[title*="＝这个席位一张卡都不能用"]')).toHaveCount(0);
  await expect(conditionSelect).toHaveValue(condition.id);
  // 换回「不筛选」也换得回去：空条件提示重新出现（条件图正是唯一填了的那条）。
  await conditionSelect.selectOption('');
  await expect(inspector.locator('.help-tip[title*="＝这个席位一张卡都不能用"]')).toHaveCount(1);
  await conditionSelect.selectOption(condition.id);
  await page.screenshot({ path: '.cache/screenshots/card-condition/graph-condition-dropdown.png', fullPage: true });
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = await (await request.get('/api/library')).json();
  const nodes = stored.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0].nodes;
  expect(nodes.find((n: { id: string }) => n.id === restrict.id).config).toMatchObject({ mode: 'canOnly', conditionGraphId: condition.id });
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

  // 节点上的属性下拉只有那七项（外加「请选择」那颗占位项）：骰子数量 / 点数不在候选里（它们各有自己的合并口径）。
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
  await expect(inspector.locator('.help-tip[title*="固定」不是加法"]')).toHaveCount(1);
  await expect(inspector.locator('.help-tip[title*="以最晚结算到的那一条为准"]')).toHaveCount(1);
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
  const showNumber = page.getByRole('checkbox', { name: '动态费用显示数字', exact: true });
  const navGraph = (name: RegExp) => page.locator('.graph-navigation').getByRole('button', { name });

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: bound.name, exact: true }).click();
  // 局外没有对局状态：卡面写「不定」；这一颗勾选框任何时候都能动（旧版没图时是灰的，已经改掉）。
  await expect(face).toContainText('不定');
  await expect(dynamic).toBeChecked();
  await expect(dynamic).toBeEnabled();
  // FB-148（真人 2026-12-21）：「动态费用显示数字」这颗子设置的勾选框只在动态费用勾上时出现（默认没勾＝写「不定」）。
  await expect(showNumber).toBeVisible();
  await expect(showNumber).not.toBeChecked();
  // 斜体这条显示口径（真人 2026-11-20）：开着动态费用时卡面那一枚星数排斜体，与写死的费用区分开。
  await expect(face.locator('.cost-dynamic')).toHaveCount(1);
  await expect(face.locator('.cost-dynamic')).toHaveCSS('font-style', 'italic');
  await expect(page.locator('.help-tip[title*="第一次勾上会自动生成一张"]')).toHaveCount(1);

  // 那张专属图认得出来：图列表里有它、「图设置」写明它的身份与删除限制、参数端口都备好了（不用补）。
  await page.getByRole('button', { name: /效果节点/ }).click();
  await navGraph(/费用算法/).click();
  await page.getByRole('button', { name: '图设置', exact: true }).click();
  await expect(page.getByText('这张图是这张卡的费用计算子图')).toBeVisible();
  await expect(page.locator('.help-tip[title*="这张图不能删除，也不能换成别的图"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '删除此图', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '补回费用参数', exact: true })).toHaveCount(0);
  for (const label of ['使用者', '这张卡', '卡面费用', '对局']) await expect(page.locator(`input[value="${label}"]`)).toHaveCount(1);

  // 关掉开关：卡面回到卡面那格的数字，那张图从图列表里消失——但只是被藏起来。
  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await dynamic.uncheck();
  await expect(face).toContainText('✦ 3');
  // FB-148：关掉动态费用，那颗子设置的勾选框跟着收起（勾的值留在作品里、不生效——下面再勾上时钉）。
  await expect(showNumber).toHaveCount(0);
  await expect(page.locator('.help-tip[title*="这张作品已经有一张「费用计算」子图"]')).toHaveCount(1);
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(navGraph(/费用算法/)).toHaveCount(0);
  // 再勾上：用的还是**同一张**，图列表里它又出现，作品里也不会多出一张新的。
  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await dynamic.check();
  await expect(face).toContainText('不定');
  // FB-148：勾上「动态费用显示数字」——局外卡面不再写「不定」，改显示这张卡「费用」那格的数字后面加一个问号（仍然斜体）。
  await expect(showNumber).toBeVisible();
  await showNumber.check();
  await expect(face).toContainText('✦ 3？');
  await expect(face.locator('.cost-dynamic')).toHaveCSS('font-style', 'italic');
  // 关掉动态费用：子设置收起、卡面回到那格固定数；再勾上：子设置回来，先前勾的值还在。
  await dynamic.uncheck();
  await expect(showNumber).toHaveCount(0);
  await expect(face).toContainText('✦ 3');
  await dynamic.check();
  await expect(showNumber).toBeChecked();
  await expect(face).toContainText('✦ 3？');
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
  // FB-148：对局手牌照旧显示引擎现算的数字、不加问号（「动态费用显示数字」这一勾只换局外那句「不定」）。
  await expect(hand).not.toContainText('？');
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
  await expect(page.locator('.help-tip[title*="不勾就用这格「费用」的固定数"]')).toHaveCount(1);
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

// DEV-238：勾上动态费用（未保存）后切到卡内储备页再保存，费用计算子图不能被储备页那份旧文档挤掉。
test('DEV-238: a cost subgraph generated before a reserve-page edit survives saving from the reserve page', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const inline: ReserveDefinition = { kind: 'reserve', id: 'dev238-inline', name: 'DEV-238 内层储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } };
  const host: CardDefinition = { kind: 'card', cardType: 'boost', id: 'dev238-card', name: 'DEV-238 动态费用宿主', author: '', description: '', revision: 1, cost: 4, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] }, inlineReserves: [inline] };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  expect((await request.post('/api/library', { headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: host.name, definitions: [host] } })).ok()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: host.name, exact: true }).click();
  // 先在主作品勾上动态费用（未保存）：当场生成一张费用计算子图。
  await page.getByRole('checkbox', { name: '费用来自动态计算', exact: true }).check();
  // 再切到卡内储备页（挂载发布）并保存：费用图要同时留在主作品与储备页里。
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('节点页面').selectOption(inline.id);
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = (await (await request.get('/api/library')).json()).definitions.find((item: { id: string }) => item.id === host.id);
  expect(stored.dynamicCost).toBe(true);
  expect(stored.effectGraph.graphs.find((graph: { id: string }) => graph.id === stored.costGraphId)).toMatchObject({ kind: 'function' });
  expect(stored.inlineReserves[0].effectGraph.graphs.find((graph: { id: string }) => graph.id === stored.costGraphId)).toMatchObject({ kind: 'function' });
  expect(errors).toEqual([]);
  expect((await request.delete('/api/library', { headers, data: { ids: [host.id] } })).ok()).toBe(true);
});

// DEV-238 兜底：未保存时切换／新建储备先弹窗提示先保存，OK／取消都留在当前页，保存后才能切换或新建。
test('DEV-238: dirty edits block reserve switching and creating until saved', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const inline: ReserveDefinition = { kind: 'reserve', id: 'dev239-inline', name: 'DEV-239 内层储备', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } };
  const host: CardDefinition = { kind: 'card', cardType: 'boost', id: 'dev239-card', name: 'DEV-239 兜底宿主', author: '', description: '', revision: 1, cost: 4, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] }, inlineReserves: [inline] };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  expect((await request.post('/api/library', { headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: host.name, definitions: [host] } })).ok()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: host.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const pageSelect = page.getByLabel('节点页面');
  // 勾动态费用（未保存）后切储备：弹窗提示先保存，OK 也留在主作品页。
  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await page.getByRole('checkbox', { name: '费用来自动态计算', exact: true }).check();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(pageSelect).toBeVisible();
  const switchDialog = page.waitForEvent('dialog');
  const selecting = pageSelect.evaluate((el, id) => { const select = el as HTMLSelectElement; select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); }, inline.id);
  const dialog = await switchDialog;
  expect(dialog.message()).toContain('请先保存当前状态后再切换储备');
  await dialog.accept();
  await selecting;
  await expect(pageSelect).toHaveValue('');
  // 保存后切储备照常。
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await pageSelect.selectOption(inline.id);
  await expect(pageSelect).toHaveValue(inline.id);
  // 改内层名（未保存）后新建储备：弹窗提示先保存，OK 也只留一份内层。
  await page.getByLabel('储备效果名称').fill('DEV-239 改名');
  const newDialog = page.waitForEvent('dialog');
  const creating = page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  const newPrompt = await newDialog;
  expect(newPrompt.message()).toContain('请先保存当前状态后再新建储备');
  await newPrompt.accept();
  await creating;
  await expect(pageSelect.locator('option')).toHaveCount(2);
  expect(errors).toEqual([]);
  expect((await request.delete('/api/library', { headers, data: { ids: [host.id] } })).ok()).toBe(true);
});

// DEV-133（真人 2026-11-30：「给储备效果的响应事件中增加『获得此效果时』的事件。……同一个储备效果增加层数也算
// 『获得』，会触发此事件，但需要用一个事件参数进行区分」）：界面这一层钉四条——
// ① 独立储备作品的「新建图…」里它就是第一条（这条对储备作品最要紧），而「使用此卡时」「获得此卡时」都不出现；
// ② 选上它之后，入口节点上多出「授予这份效果的人」与「是否为层数叠加」两颗参数端口，后者也能在「获取属性 → 事件」里搜到；
// ③ 卡片本体那一页没有这一条（硬写会被内容校验拦下，那一层走单测），切到它名下的卡内储备又回来了；
// ④ 保存作品再读回，这一条入口与图名都存进了作品文档。
test('the 获得此效果时 entry shows up for reserve works with the stacking-flag ports (DEV-133)', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const starter = () => { const graph = createGraph('event', '回合开始后', 'turnStart'); return { version: 2 as const, graphs: [graph], records: [], variables: [] }; };
  const standalone: ReserveDefinition = {
    kind: 'reserve', id: 'gain-entry-reserve', name: '获得此效果时验收', description: '', author: '', revision: 1,
    unit: 'turn', stacking: 'stack', scripts: [], effectGraph: starter(),
  };
  const inline: ReserveDefinition = { ...standalone, id: 'gain-entry-inline', name: '获得此效果时验收内层', effectGraph: undefined };
  const host: CardDefinition = {
    kind: 'card', cardType: 'boost', id: 'gain-entry-card', name: '获得此效果时验收卡', description: '', author: '', revision: 1,
    cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: starter(), inlineReserves: [inline],
  };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  const saved = await request.post('/api/library', { headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: standalone.name, definitions: [standalone, host] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();

  // ① 独立储备效果：这一条排在「新建图…」的第一位，卡片专属那两条不进这个下拉。
  await page.getByRole('heading', { name: standalone.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  const newGraphPicker = editor.getByLabel('新建图');
  await expect(newGraphPicker.locator('option').nth(1)).toHaveText('获得此效果时');
  await expect(newGraphPicker.locator('option[value="onReserveGain"]')).toHaveCount(1);
  for (const absent of ['onPlay', 'onAcquire']) await expect(newGraphPicker.locator(`option[value="${absent}"]`)).toHaveCount(0);
  // ② 选上它：入口上两颗参数端口看得见，措辞就是词条里那两条（「是否为层数叠加」＝区分新获得与叠层刷新）。
  await newGraphPicker.selectOption('onReserveGain');
  const entry = editor.locator('.effect-node.entry');
  await expect(entry).toContainText('授予这份效果的人');
  await expect(entry).toContainText('是否为层数叠加');
  // 那颗端口是数值档（能直接接「条件分支」比较 0／1），不是文本也不是对象引用。
  await expect(entry.locator('.node-port', { hasText: '是否为层数叠加' }).locator('.port-type')).toHaveText('数值');
  const diagnostics = page.locator('.graph-diagnostics');
  await expect(diagnostics).not.toContainText('此作品不支持该事件入口');
  await page.screenshot({ path: '.cache/screenshots/dev133-reserve-gain/light-01-储备效果获得此效果时入口.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/dev133-reserve-gain/dark-01-储备效果获得此效果时入口.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  // ④ 保存作品再读回：入口与跟着事件名走的图名都进了作品文档。
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const storedGraphs = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === standalone.id).effectGraph.graphs;
  const gainedGraph = storedGraphs.find((g: { hook?: string }) => g.hook === 'onReserveGain');
  expect(gainedGraph?.name).toBe('获得此效果时');

  // ③ 卡片那一侧：本体没有这一条（「获得此卡时」照旧在），切到它名下的卡内储备就又出现了。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('heading', { name: host.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const cardPicker = editor.getByLabel('新建图');
  await expect(cardPicker.locator('option[value="onReserveGain"]')).toHaveCount(0);
  await expect(cardPicker.locator('option[value="onAcquire"]')).toHaveCount(1);
  await page.getByLabel('节点页面').selectOption(inline.id);
  await expect(editor.getByLabel('新建图').locator('option[value="onReserveGain"]')).toHaveCount(1);

  expect(errors).toEqual([]);
  expect((await request.delete('/api/library', { headers, data: { ids: [standalone.id, host.id] } })).ok()).toBe(true);
});

// DEV-290（真人 2026-12-30：「增加『玩家星星变化时』的事件与对应图」）：界面这一层钉三条——
// ① 卡片的「新建图…」下拉里有「玩家星星变化时」（与词条表同一顺序，排在最末）；
// ② 选上它之后，入口节点上多出「星星变化的单位」「星星变化量」「变化后星星」三颗参数端口，
//    后两颗是数值档（变化量带符号，能直接接「条件分支」比较）；
// ③ 保存作品再读回，这条入口存进了作品文档。
test('the 玩家星星变化时 entry shows up with the signed delta ports (DEV-290)', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const starter = () => { const graph = createGraph('event', '回合开始后', 'turnStart'); return { version: 2 as const, graphs: [graph], records: [], variables: [] }; };
  const work: CardDefinition = {
    kind: 'card', id: 'stars-entry-card', name: '星星变化验收', description: '', author: '', revision: 1,
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: starter(),
  };
  const { hostKey } = await (await request.get('/api/config')).json();
  const headers = { 'X-Forge-Key': hostKey };
  const saved = await request.post('/api/library', { headers, data: { format: 'orange-forge', version: CONTENT_VERSION, name: work.name, definitions: [work] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: work.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  const picker = editor.getByLabel('新建图');
  await expect(picker.locator('option[value="onStarsChange"]')).toHaveCount(1);
  await expect(picker.locator('option[value="onStarsChange"]')).toHaveText('玩家星星变化时');
  await picker.selectOption('onStarsChange');
  const entry = editor.locator('.effect-node.entry');
  await expect(entry).toContainText('星星变化的单位');
  await expect(entry).toContainText('星星变化量');
  await expect(entry).toContainText('变化后星星');
  // 变化量与变化后星星都是数值档（变化量带符号：增加为正、减少为负）。
  await expect(entry.locator('.node-port', { hasText: '星星变化量' }).locator('.port-type')).toHaveText('数值');
  await expect(entry.locator('.node-port', { hasText: '变化后星星' }).locator('.port-type')).toHaveText('数值');
  await expect(page.locator('.graph-diagnostics')).not.toContainText('此作品不支持该事件入口');
  await page.screenshot({ path: '.cache/screenshots/dev290-stars-entry/light-01-玩家星星变化时入口.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/dev290-stars-entry/dark-01-玩家星星变化时入口.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const stored = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === work.id);
  expect(stored.effectGraph.graphs.some((g: { hook?: string }) => g.hook === 'onStarsChange')).toBe(true);
  expect(errors).toEqual([]);
  expect((await request.delete('/api/library', { headers, data: { ids: [work.id] } })).ok()).toBe(true);
});

// DEV-295（真人 2026-12-31）：「目标检测/升级」——一颗「目标玩家」输入与一个「然后」出口；
// 属性页上「无视目标」勾选框（默认关），勾上后就地冒出那句口径；节点库里搜得到；config 存得回来。
test('the 目标检测/升级 node carries the 目标玩家 port and the 无视目标 checkbox (DEV-295)', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const check = createNode('action:normaCheck', { x: 420, y: 80 });
  check.values.target = { $ref: 'player', id: 'u0' };
  graph.nodes.push(check);
  graph.edges.push({ id: 'dev295-run', source: graph.nodes[0].id, sourcePort: 'next', target: check.id, targetPort: 'in', kind: 'exec' });
  const card: CardDefinition = { kind: 'card', id: 'dev295-node-card', name: '目标检测验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const node = page.locator(`.react-flow__node[data-id="${check.id}"]`);
  const inspector = page.locator('.graph-inspector');
  await node.locator('header').click();
  // 输入只有「目标玩家」、输出只有「然后」——没有分支出口。
  await expect(node.locator('.node-port', { hasText: '目标玩家' })).toHaveCount(1);
  await expect(node.locator('.node-port.output', { hasText: '然后' })).toHaveCount(1);
  await expect(node.locator('.node-port.output', { hasText: '已选择' })).toHaveCount(0);
  // 「无视目标」默认没勾上；勾上后属性页就地写明这条口径，取消勾选提示收掉。
  const ignoreCheck = inspector.getByLabel('无视目标', { exact: true });
  await expect(ignoreCheck).not.toBeChecked();
  await ignoreCheck.check();
  await expect(inspector.locator('.help-tip[title*="勾上「无视目标」后"]')).toHaveCount(1);
  await ignoreCheck.uncheck();
  await expect(inspector.locator('.help-tip[title*="勾上「无视目标」后"]')).toHaveCount(0);
  // 节点库搜得到这颗节点。
  await page.getByLabel('搜索节点和属性').fill('目标检测');
  await expect(page.locator('.node-library').getByRole('button', { name: '目标检测/升级', exact: true })).toHaveCount(1);
  // 勾上保存再读回：config.ignoreGoal 进了作品文档。
  await ignoreCheck.check();
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const saved = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === card.id);
  expect(saved.effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === check.id).config.ignoreGoal).toBe(true);
  expect((await request.delete('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ids: [card.id] } })).ok()).toBe(true);
});

test('the FB-121 flash node offers scope-narrowed dropdowns and swaps its ports with them', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const flash = createNode('action:showEffect', { x: 420, y: 120 });
  flash.config = { effect: 'burst', power: 'normal', tone: 'seat', anchor: 'unit' };
  graph.nodes.push(flash);
  graph.edges.push({ id: 'fb121-run', source: graph.nodes[0].id, sourcePort: 'next', target: flash.id, targetPort: 'in', kind: 'exec' });
  const card = { id: 'fb121-card', kind: 'card', name: '展示特效验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  // 归目录：与「弹窗提示」「播放音乐」同一个「演出与提示」目录（纯展示那一族）。
  await page.getByLabel('搜索节点和属性').fill('展示特效');
  await expect(page.locator('.graph-navigation .node-library').getByRole('button', { name: '展示特效', exact: true })).toHaveAttribute('title', '演出与提示');
  await page.getByLabel('搜索节点和属性').fill('');

  const node = page.locator(`.react-flow__node[data-id="${flash.id}"]`), inspector = page.locator('.graph-inspector');
  // 下拉的候选就是那几张清单（各多一项「请选择」占位）：种类十件（DEV-152 起；DEV-153 起按「特效范围」
  // 收窄，这颗节点上另有范围下拉一颗，见下面那段）、强度三档、配色七种、落点三档。
  await expect(node.getByLabel('特效种类', { exact: true }).locator('option')).toHaveCount(11);
  await expect(node.getByLabel('强度', { exact: true }).locator('option')).toHaveCount(4);
  await expect(node.getByLabel('配色', { exact: true }).locator('option')).toHaveCount(8);
  await expect(node.getByLabel('落点', { exact: true }).locator('option')).toHaveCount(4);
  for (const label of ['闪光爆芯', '扩散环', '光点上浮', '文字飘升', '双环反转', '格子亮起', '落星雨', '星芒爆闪', '漩涡', '光柱']) await expect(node.getByLabel('特效种类', { exact: true }).locator('option', { hasText: label })).toHaveCount(1);
  for (const label of ['席位色', '暖金', '冷白', '焰红', '冰蓝', '翠绿', '幻紫']) await expect(node.getByLabel('配色', { exact: true }).locator('option', { hasText: label })).toHaveCount(1);
  // 端口跟着档位走：默认「挂在单位身上」只给「目标单位」这一条数据端口。
  await expect(node.locator('.target[data-handleid="target"]')).toHaveCount(1);
  await expect(node.locator('.target[data-handleid="panel"]')).toHaveCount(0);
  await expect(node.locator('.target[data-handleid="text"]')).toHaveCount(0);
  // 落点换成「落在格子上」→ 换成格子端口，单位端口撤掉（留着一个用不上的输入口只会让作者多绕一条线）。
  await node.getByLabel('落点', { exact: true }).selectOption('panel');
  await expect(node.locator('.target[data-handleid="panel"]')).toHaveCount(1);
  await expect(node.locator('.target[data-handleid="target"]')).toHaveCount(0);
  // 落点换成「画面中央」→ 两条锚点端口都没有。
  await node.getByLabel('落点', { exact: true }).selectOption('center');
  await expect(node.locator('.target[data-handleid="panel"], .target[data-handleid="target"]')).toHaveCount(0);
  // 种类换成「文字飘升」→ 多出一条文本端口（其余三种用不上那行字）。
  await node.getByLabel('特效种类', { exact: true }).selectOption('text');
  await expect(node.locator('.target[data-handleid="text"]')).toHaveCount(1);
  await expect(node.locator('.target[data-handleid="panel"]')).toHaveCount(0);
  // DEV-153（结构 A2）：「特效范围」那颗下拉——种类随范围收窄；范围行本身是虚拟的
  // （由种类派生、不落 config），换范围＝把种类换成该范围的第一件。
  await expect(node.getByLabel('特效范围', { exact: true }).locator('option')).toHaveCount(4);
  for (const label of ['棋盘特效', '全屏特效', '镜头特效']) await expect(node.getByLabel('特效范围', { exact: true }).locator('option', { hasText: label })).toHaveCount(1);
  // 此刻种类是「文字飘升」（棋盘范围）：种类下拉十件＋占位＝11 项。
  await expect(node.getByLabel('特效种类', { exact: true })).toHaveValue('text');
  // 范围换「全屏」→ 种类变成该范围第一件（全屏色闪），下拉九件（八件＋占位），落点那一行撤掉。
  await node.getByLabel('特效范围', { exact: true }).selectOption('fullscreen');
  await expect(node.getByLabel('特效种类', { exact: true })).toHaveValue('screenFlash');
  await expect(node.getByLabel('特效种类', { exact: true }).locator('option')).toHaveCount(9);
  for (const label of ['全屏色闪', '整盘冲击波', '斜向扫光', '全屏星雨', '边缘流光', '暗角聚焦', '放射冲击线', '大字横幅']) await expect(node.getByLabel('特效种类', { exact: true }).locator('option', { hasText: label })).toHaveCount(1);
  await expect(node.getByLabel('落点', { exact: true })).toHaveCount(0);
  // 全屏种类没有落点端口；换成大字横幅才多出一条文本端口。
  await expect(node.locator('.target[data-handleid="target"]')).toHaveCount(0);
  await expect(node.locator('.target[data-handleid="text"]')).toHaveCount(0);
  await node.getByLabel('特效种类', { exact: true }).selectOption('banner');
  await expect(node.locator('.target[data-handleid="text"]')).toHaveCount(1);
  // 范围换「镜头」→ 种类变成「震屏」，下拉五件（四件＋占位）；震屏既没有落点也没有端口。
  await node.getByLabel('特效范围', { exact: true }).selectOption('camera');
  await expect(node.getByLabel('特效种类', { exact: true })).toHaveValue('shake');
  await expect(node.getByLabel('特效种类', { exact: true }).locator('option')).toHaveCount(5);
  for (const label of ['震屏', '推近特写', '拉远全图', '平移聚焦']) await expect(node.getByLabel('特效种类', { exact: true }).locator('option', { hasText: label })).toHaveCount(1);
  await expect(node.getByLabel('落点', { exact: true })).toHaveCount(0);
  // 推近特写要落点（朝谁推）：落点那一行回来，选「挂在单位身上」给目标单位端口。
  await node.getByLabel('特效种类', { exact: true }).selectOption('punchIn');
  await expect(node.getByLabel('落点', { exact: true })).toHaveCount(1);
  await expect(node.locator('.target[data-handleid="target"]')).toHaveCount(0);
  await node.getByLabel('落点', { exact: true }).selectOption('unit');
  await expect(node.locator('.target[data-handleid="target"]')).toHaveCount(1);
  // 换回棋盘范围＋文字飘升＋画面中央：下面保存断言的那一组（范围换回去时种类落该范围第一件，再点成文字）。
  await node.getByLabel('特效范围', { exact: true }).selectOption('board');
  await node.getByLabel('特效种类', { exact: true }).selectOption('text');
  await node.getByLabel('落点', { exact: true }).selectOption('center');
  // 属性页那一份与节点里联动（同一份 config，不是两套控件）。
  await node.locator('header').click();
  await expect(inspector.getByLabel('落点', { exact: true })).toHaveValue('center');
  await expect(inspector.getByLabel('特效范围', { exact: true })).toHaveValue('board');
  await inspector.getByLabel('强度', { exact: true }).selectOption('large');
  await expect(node.getByLabel('强度', { exact: true })).toHaveValue('large');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json();
  const stored = library.definitions.find((item: { id: string }) => item.id === card.id).effectGraph.graphs[0].nodes.find((item: { id: string }) => item.id === flash.id);
  expect(stored.config).toMatchObject({ effect: 'text', power: 'large', tone: 'seat', anchor: 'center' });
  // 范围是虚拟字段：config 里不该出现「scope」那一键（换范围时 setConfig 把它折成了种类）。
  expect(stored.config).not.toHaveProperty('scope');
  expect(errors).toEqual([]);
});

// FB-131（真人 2026-12-05）：常驻「伤害调整」——方向与运算两颗下拉、范围的两个勾选框、
// 下限和上限也是运算选项，节点内与属性面板同时提供并双向联动；节点按名字进节点库（新的「常驻效果/伤害」一类），
// 配好之后存得进去、读得回来，数值端口的常量照旧随作品走。
test('the damage adjustment node configures direction, seven operators and scopes', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const graph = createGraph('passive', '常驻生效');
  const damage = createNode('action:adjustDamage', { x: 400, y: 60 });
  damage.config = { direction: 'dealt', operator: '+', scopes: [] };
  damage.values.amount = 2;
  graph.nodes.push(damage);
  graph.edges.push({ id: 'damage-exec', source: graph.nodes[0].id, sourcePort: 'next', target: damage.id, targetPort: 'in', kind: 'exec' }, { id: 'damage-unit', source: graph.nodes[0].id, sourcePort: 'self', target: damage.id, targetPort: 'target', kind: 'data' });
  const reserve = { id: 'inline-damage-test', kind: 'reserve', name: '伤害调整走查', description: '', author: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: reserve.name, definitions: [reserve] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: reserve.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const node = page.locator(`.react-flow__node[data-id="${damage.id}"]`), inspector = page.locator('.graph-inspector');
  // 节点库里按名字搜得到（归入「常驻效果/伤害」一类）；画布上的节点顶着它的名字。
  await page.getByLabel('搜索节点和属性').fill('伤害调整');
  await expect(page.locator('.node-library-item', { hasText: '伤害调整' })).toBeVisible();
  await page.getByLabel('搜索节点和属性').fill('');
  await expect(node).toContainText('伤害调整');
  // 节点内两颗下拉：方向两项、运算七项（含下限与上限），各加占位。
  await expect(node.getByLabel('调整方向', { exact: true }).locator('option')).toHaveCount(3);
  await expect(node.getByLabel('运算', { exact: true }).locator('option')).toHaveCount(8);
  await node.getByLabel('调整方向', { exact: true }).selectOption('received');
  await node.locator('header').click();
  // 属性面板与节点内双向联动（与 FB-021 那两组勾选框同一条走查形状）。
  await expect(inspector.getByLabel('调整方向', { exact: true })).toHaveValue('received');
  await inspector.getByLabel('调整方向', { exact: true }).selectOption('dealt');
  await expect(node.getByLabel('调整方向', { exact: true })).toHaveValue('dealt');
  await inspector.getByLabel('运算', { exact: true }).selectOption('min');
  await expect(node.getByLabel('运算', { exact: true })).toHaveValue('min');
  // 范围勾选：节点内与属性面板各两颗，双向联动；先勾「攻击伤害」、再勾「效果伤害」、最后撤掉前者。
  await expect(inspector.locator('.scope-checks input[type="checkbox"]')).toHaveCount(2);
  await inspector.locator('.scope-checks input[type="checkbox"]').first().check();
  await expect(node.locator('.scope-checks input[type="checkbox"]').first()).toBeChecked();
  await node.locator('.scope-checks input[type="checkbox"]').nth(1).check();
  await expect(inspector.locator('.scope-checks input[type="checkbox"]').nth(1)).toBeChecked();
  await node.locator('.scope-checks input[type="checkbox"]').first().uncheck();
  await expect(inspector.locator('.scope-checks input[type="checkbox"]').first()).not.toBeChecked();
  await expect(inspector.getByLabel('伤害下限（-1 为不限）')).toHaveCount(0);
  await expect(inspector.getByLabel('伤害上限（-1 为不限）')).toHaveCount(0);
  await node.getByLabel('运算', { exact: true }).selectOption('max');
  await expect(inspector.getByLabel('运算', { exact: true })).toHaveValue('max');
  await expect(node.locator('header')).toBeVisible();
  // 存进去读得回来：界限由运算和数值端口表达，不再写新属性。
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json();
  const stored = library.definitions.find((d: { id: string }) => d.id === reserve.id).effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === damage.id);
  expect(stored.config).toMatchObject({ direction: 'dealt', operator: 'max', scopes: ['effect'] });
  expect(stored.config).not.toHaveProperty('min');
  expect(stored.config).not.toHaveProperty('max');
  expect(stored.values.amount).toBe(2);
  expect(errors).toEqual([]);
});

// FB-140（真人 2026-12-15：「子图过多时，节点部分的显示空间会被过度压缩。需要限制子图部分的最大显示范围，并添加必要的滚动功能」）：
// 图列表自己限高＋内部滚动（「新建图」与页签、节点库留在原处）；「收起图列表」把图列表连同「新建图」整段收起。
test('the graph navigation list scrolls on its own and collapses as a whole (FB-140)', async ({ page, request }) => {
  const graph = createGraph('passive', '常驻生效');
  const reserve = { id: 'fb140-nav-test', kind: 'reserve', name: '图列表限高走查', description: '', author: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: reserve.name, definitions: [reserve] } }); expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click(); await page.getByRole('heading', { name: reserve.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  const nav = editor.locator('.graph-navigation'), list = nav.locator('.graph-nav-list'), section = nav.locator('.graph-nav-section');
  // 一颗图也有这颗开关（展开档）；列表自带滚动。
  await expect(nav.getByRole('button', { name: '收起图列表', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(list).toHaveCSS('overflow-y', 'auto');
  // 再建十三颗计算子图——列表超出限高时内部滚动，「新建图」下拉与页签、节点库都留在原处可见。
  const newGraph = editor.getByLabel('新建图');
  for (let index = 0; index < 13; index++) await newGraph.selectOption('function');
  await expect(list.locator('button')).toHaveCount(14);
  await expect.poll(async () => list.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(newGraph).toBeVisible();
  await expect(nav.getByRole('button', { name: '节点', exact: true })).toBeVisible();
  await expect(nav.getByLabel('搜索节点和属性')).toBeVisible();
  // 整段收起：图列表与「新建图」一起隐藏，页签与节点库上移照旧可见；开关翻成「展开图列表」。
  await nav.getByRole('button', { name: '收起图列表', exact: true }).click();
  await expect(section).toBeHidden();
  await expect(nav.getByRole('button', { name: '展开图列表', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('button', { name: '节点', exact: true })).toBeVisible();
  await expect(nav.getByLabel('搜索节点和属性')).toBeVisible();
  // 展开回去：十四颗一颗不少。
  await nav.getByRole('button', { name: '展开图列表', exact: true }).click();
  await expect(section).toBeVisible();
  await expect(list.locator('button')).toHaveCount(14);
});

// DEV-228 重设计（真人 2026-12-22「完全脱离原有特效节点的结构、高度自定义参数、代码决定用法」
// ＋「界面内预览很有可能不再起到作用，将预览按钮删除」）：「自定义特效」节点在节点库里搜得到；
// 检查器里「参数数量」数字框与三块代码框（CSS／SVG 标记／JS 脚本）都在、预览按钮没了；AI 编写生成
// 需求文档（整份交给 AI），AI 回复的 JSON 上传回来校验后直接填入节点的全部字段。
test('the 自定义特效 node exposes the param count, three code fields and the AI authoring document', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const effect = createNode('action:customEffect', { x: 420, y: 80 });
  effect.config = { paramCount: 2, css: '', markup: '', script: '' };
  // 每颗参数必需（无缺省值）：给两颗常量值，编译期「缺少输入」才不点名。
  effect.values.param0 = '落点单位';
  effect.values.param1 = '颜色';
  graph.nodes.push(effect);
  graph.edges.push({ id: 'ce-run', source: graph.nodes[0].id, sourcePort: 'next', target: effect.id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'ce-card', name: '自定义特效探针', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const inspector = page.locator('.graph-inspector');
  // 节点库里搜得到这颗节点。
  await page.getByLabel('搜索节点和属性').fill('自定义特效');
  await expect(page.locator('.node-library-item', { hasText: '自定义特效' })).toBeVisible();
  // 选中节点：检查器里「参数数量」数字框与三块代码框都在（节点内与检查器同一份 config）；预览按钮没了。
  await page.locator(`.react-flow__node[data-id="${effect.id}"]`).locator('header').click();
  await expect(inspector.getByLabel('参数数量', { exact: true })).toHaveValue('2');
  await expect(inspector.locator('.custom-code')).toHaveCount(3); // 节点上的三块代码框
  await expect(inspector.getByRole('button', { name: '预览', exact: true })).toHaveCount(0);
  // AI 编写：填需求→生成需求文档（整份交给 AI）；文档带需求、契约关键词（参数／时间线／席位色／对局）与 JSON 字段说明。
  const ai = inspector.locator('.custom-effect-ai');
  await ai.getByLabel('需求（想要什么样的特效）').fill('落点炸开一圈金色光环，八道短线向外放射');
  await ai.getByRole('button', { name: '生成需求文档', exact: true }).click();
  const doc = ai.locator('textarea[readonly]');
  await expect(doc).toContainText('落点炸开一圈金色光环');
  await expect(doc).toContainText('ctx');
  await expect(doc).toContainText('durationMs');
  await expect(doc).toContainText('seatColor');
  await expect(doc).toContainText('只返回一个 JSON 对象');
  // 结果直接填入所有对应项目：上传 AI 回复的 JSON，节点的全部字段（参数数量／三段代码）校验后直接落进 config。
  await ai.locator('input[type="file"]').setInputFiles({ name: 'effect.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ paramCount: 1, css: '/* css */', markup: '<g class="x"/>', script: 'return { durationMs: 500 };' })) });
  await expect(inspector.getByLabel('参数数量', { exact: true })).toHaveValue('1');
  await expect(inspector.locator('.custom-code').nth(0)).toHaveValue('/* css */');
  await expect(inspector.locator('.custom-code').nth(1)).toHaveValue('<g class="x"/>');
  await expect(inspector.locator('.custom-code').nth(2)).toHaveValue('return { durationMs: 500 };');
});

// DEV-236：参数（端口）减少时已接的连线自动断开——关掉「可选」丢掉已选择／未选择两条线、
// 参数数量 2→1 丢掉 param1 那条线，保存不再点名「连接使用了不存在的端口」。
test('shrinking ports auto-disconnects wires and saves cleanly (DEV-236)', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const chooser = createNode('choose', { x: 420, y: 80 }); chooser.config.optional = true; chooser.values.options = ['甲', '乙'];
  const picked = createNode('action:log', { x: 760, y: 80 }); picked.values.text = '已选择';
  const skipped = createNode('action:log', { x: 760, y: 240 }); skipped.values.text = '未选择';
  const after = createNode('action:log', { x: 760, y: 400 }); after.values.text = '然后';
  const fx = createNode('action:customEffect', { x: 420, y: 520 }); fx.config = { paramCount: 2, css: '', markup: '', script: '' };
  const source = createNode('context', { x: 420, y: 720 });
  graph.nodes.push(chooser, picked, skipped, after, fx, source);
  graph.edges.push(
    { id: 'dev236-entry', source: graph.nodes[0].id, sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
    { id: 'dev236-chosen', source: chooser.id, sourcePort: 'chosen', target: picked.id, targetPort: 'in', kind: 'exec' },
    { id: 'dev236-skipped', source: chooser.id, sourcePort: 'skipped', target: skipped.id, targetPort: 'in', kind: 'exec' },
    { id: 'dev236-next', source: chooser.id, sourcePort: 'next', target: after.id, targetPort: 'in', kind: 'exec' },
    { id: 'dev236-after', source: after.id, sourcePort: 'next', target: fx.id, targetPort: 'in', kind: 'exec' },
    { id: 'dev236-param0', source: source.id, sourcePort: 'value', target: fx.id, targetPort: 'param0', kind: 'data' },
    { id: 'dev236-param1', source: source.id, sourcePort: 'value', target: fx.id, targetPort: 'param1', kind: 'data' },
  );
  const card = { kind: 'card', id: 'dev236-card', name: '自动断线探针', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const inspector = page.locator('.graph-inspector');
  await page.locator(`.react-flow__node[data-id="${chooser.id}"]`).locator('header').click();
  await inspector.getByLabel('可选', { exact: true }).uncheck();
  await expect(page.locator('.react-flow__node[data-id="' + chooser.id + '"] .node-port.output', { hasText: '已选择' })).toHaveCount(0);
  await page.locator(`.react-flow__node[data-id="${fx.id}"]`).locator('header').click();
  await inspector.getByLabel('参数数量', { exact: true }).fill('1');
  await expect(page.locator('.react-flow__node[data-id="' + fx.id + '"] .node-port', { hasText: '参数 2' })).toHaveCount(0);
  await expect(page.locator('.graph-diagnostics')).not.toContainText('不存在的端口');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const saved = (await (await request.get('/api/library')).json()).definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0];
  expect(saved.edges.map((e: { id: string }) => e.id)).not.toEqual(expect.arrayContaining(['dev236-chosen', 'dev236-skipped', 'dev236-param1']));
  expect(saved.edges.map((e: { id: string }) => e.id)).toEqual(expect.arrayContaining(['dev236-param0', 'dev236-next']));
});

test('trigger location is available only for banner and field event graphs', async ({ page, request }) => {
  const graph = createGraph('event', '受伤记录', 'onDamage');
  const makeCard = (id: string, name: string, cardType: string) => ({ kind: 'card', id, name, author: '', revision: 1, description: '', cardType, cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [structuredClone(graph)], variables: [], records: [] } });
  const banner = makeCard('trigger-location-banner', '位置旗帜', 'banner');
  const field = makeCard('trigger-location-field', '位置场地', 'field');
  const boost = makeCard('trigger-location-boost', '位置普通卡', 'boost');
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '触发位置', definitions: [banner, field, boost] } });
  expect(save.ok(), await save.text()).toBe(true);
  const open = async (work: { name: string }) => {
    await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
    await page.getByRole('heading', { name: work.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
    const editor = page.getByLabel('能力节点编辑器');
    await editor.getByRole('button', { name: '图设置', exact: true }).click();
    return editor;
  };
  for (const work of [banner, field]) {
    const editor = await open(work);
    const location = editor.getByRole('combobox', { name: '触发位置' });
    await expect(location).toBeVisible();
    await expect(location.locator('option')).toHaveText(['场上', '手卡']);
    if (work === banner) {
      await location.selectOption('hand');
      await editor.getByLabel('新建图').selectOption('onDamage');
      await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
      const library = await (await request.get('/api/library')).json();
      const graphs = library.definitions.find((d: { id: string }) => d.id === banner.id).effectGraph.graphs;
      expect(graphs).toHaveLength(2);
      expect(graphs.map((g: { triggerLocation?: string }) => g.triggerLocation ?? 'field').sort()).toEqual(['field', 'hand']);
    }
  }
  const editor = await open(boost);
  await expect(editor.getByRole('combobox', { name: '触发位置' })).toHaveCount(0);
  await expect(editor.getByLabel('新建图').locator('option[value="onDamage"]')).toHaveCount(0);
});
