import { test, expect } from './fixtures';

import { createGraph, createNode } from '../../src/shared/graph/types';

import { CONTENT_VERSION } from '../../src/shared/types';
import { ref } from '../../src/engine/graphObjects';

// DEV-195：流程视图——几何画布之外的第二套编写界面。共用同一份 EffectGraphDocument 与同一套
// 历史／诊断／保存通道：插入、上移下移、下拉选来源都是点按，切回节点视图改动互通。

test('the flow view inserts, moves, undoes and connects on the same document', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const notice = createNode('action:notice'); notice.config.text = '提示';
  const knock = createNode('action:knockOut'); knock.values.target = ref('player', 'u0');
  graph.nodes.push(notice, knock);
  graph.edges.push(
    { id: 'e1', source: graph.nodes[0].id, sourcePort: 'next', target: notice.id, targetPort: 'in', kind: 'exec' },
    { id: 'e2', source: notice.id, sourcePort: 'next', target: knock.id, targetPort: 'in', kind: 'exec' },
  );
  const card = { kind: 'card', id: 'flow-view-card', name: '流程视图测试卡', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await editor.getByRole('button', { name: '流程视图', exact: true }).click();
  const flow = editor.locator('.graph-flow');
  // 主链的行是 .graph-flow 的直接子行；游离区的行嵌在 .flow-loose 里，不算进链顺序判据。
  const titles = flow.locator('> .flow-row .flow-row-title strong');
  // 行按标题定位：入口行的「供往」芯片里也会别处节点的名字，按整行文字筛会筛到它；
  // 这里钉标题那颗 strong 的全等文字，再往上找它所在的行。祖先轴用整词匹配 class——
  // contains(@class,"flow-row") 会把 .flow-row-head 也认成行（行头里没有端口那颗「接入」）。
  const rowOf = (title: string) => flow.locator(`.flow-row-title strong:text-is("${title}")`).locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " flow-row ")][1]');
  await expect(titles).toHaveText(['入口', '弹窗提示', '直接倒地']);
  // 在「弹窗提示」之后插一颗「条件分支」：行尾的 ＋ 打开节点库，选中即重接执行线。
  await rowOf('弹窗提示').getByRole('button', { name: '在此之后插入节点' }).click();
  const popover = page.locator('.flow-popover');
  await popover.getByLabel('搜索节点').fill('条件分支');
  await popover.locator('.node-library-item', { hasText: '条件分支' }).first().click();
  await expect(titles).toHaveText(['入口', '弹窗提示', '条件分支', '直接倒地']);
  // 上移一颗；撤销回到插入后的样子（历史与画布共用一份）。
  await rowOf('条件分支').getByRole('button', { name: '上移' }).click();
  await expect(titles).toHaveText(['入口', '条件分支', '弹窗提示', '直接倒地']);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(titles).toHaveText(['入口', '弹窗提示', '条件分支', '直接倒地']);
  // 数据连线：「直接倒地」的「对象」口没接，点「接入」在候选里挑「效果拥有者」。
  const knockRow = rowOf('直接倒地');
  await knockRow.getByRole('button', { name: '接入' }).click();
  const picker = page.locator('.flow-popover');
  // DEV-199：弹层夹进视口——从底部行打开也整块留在屏内，列表在弹层内部滚。
  const box = (await picker.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(1100);
  expect(box.y).toBeGreaterThanOrEqual(0);
  await expect(picker.locator('.flow-source-group button').first()).toContainText('效果拥有者');
  await picker.locator('.flow-source-group button').first().click();
  await expect(knockRow.locator('.flow-chip.data')).toContainText('效果拥有者');
  // DEV-196：来源芯片可点——点一下选中并高亮那一行（这里跳到入口行）。
  // 行里第一颗芯片是执行口的「接自」芯片（DOM 在前），来源芯片认 .flow-chip.data。
  await knockRow.locator('button.flow-chip.data').first().click();
  await expect(rowOf('入口')).toHaveClass(/traced/);
  // DEV-198：宽屏只保留右侧检查器——点行任意处只选中，内联详情不渲染。
  await rowOf('弹窗提示').locator('.flow-row-title').click();
  await expect(rowOf('弹窗提示')).toHaveClass(/selected/);
  await expect(flow.locator('.flow-details')).toHaveCount(0);
  // DEV-197：末尾追加一颗计算节点——它没有执行 in／next 口，不接线直接进游离区，图检查照旧通过。
  await editor.getByRole('button', { name: '在末尾添加节点' }).click();
  const appendPopover = page.locator('.flow-popover');
  const appendBox = (await appendPopover.boundingBox())!;
  expect(appendBox.y + appendBox.height).toBeLessThanOrEqual(1100);
  await appendPopover.getByLabel('搜索节点').fill('常量');
  await appendPopover.locator('.node-library-item', { hasText: '常量' }).first().click();
  await expect(flow.locator('.flow-loose .flow-row').filter({ hasText: '常量' })).toHaveCount(1);
  await expect(editor.locator('.graph-diagnostics')).toContainText('图检查通过');
  // 切回节点视图：同一份文档，画布上五颗节点都在；再切回流程视图顺序不变。
  await editor.getByRole('button', { name: '节点视图', exact: true }).click();
  await expect(editor.locator('.react-flow__node')).toHaveCount(5);
  await editor.getByRole('button', { name: '流程视图', exact: true }).click();
  await expect(titles).toHaveText(['入口', '弹窗提示', '条件分支', '直接倒地']);
  await expect(knockRow.locator('.flow-chip.data')).toContainText('效果拥有者');
  // DEV-200：删掉前置——后继掉进游离区；游离行上的「接入流程」挑锚点接回链里。
  await rowOf('弹窗提示').getByRole('button', { name: '删除节点' }).click();
  await expect(flow.locator('.flow-loose .flow-row').filter({ hasText: '条件分支' })).toHaveCount(1);
  await rowOf('条件分支').getByRole('button', { name: '接入流程' }).click();
  const attachPopover = page.locator('.flow-popover');
  await attachPopover.locator('.flow-popover-body button', { hasText: '入口 · 然后' }).first().click();
  await expect(flow.locator('.flow-loose .flow-row').filter({ hasText: '条件分支' })).toHaveCount(0);
  await expect(titles).toHaveText(['入口', '条件分支', '直接倒地']);
  // 保存：流程视图里的改动走同一条脏标记与保存通道。
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json();
  const saved = library.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0];
  expect(saved.nodes).toHaveLength(4);
  expect(saved.edges.filter((e: { kind: string }) => e.kind === 'exec')).toHaveLength(2);
  expect(saved.edges.some((e: { kind: string; target: string; targetPort: string }) => e.kind === 'data' && e.target === knock.id && e.targetPort === 'target')).toBe(true);
});

test('branch sections collapse, empty branches fill, comments and loose nodes stay editable', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const branch = createNode('if');
  const then = createNode('action:notice');
  const comment = createNode('comment'); comment.config.text = '备注内容';
  const literal = createNode('literal'); literal.config.valueType = 'text'; literal.values.value = '备注来源';
  graph.nodes.push(branch, then, comment, literal);
  graph.edges.push(
    { id: 'e0', source: graph.nodes[0].id, sourcePort: 'next', target: branch.id, targetPort: 'in', kind: 'exec' },
    { id: 'e1', source: branch.id, sourcePort: 'then', target: then.id, targetPort: 'in', kind: 'exec' },
    // DEV-202：这颗常量喂进「弹窗提示」的文本口——它就展开在那一行下面的「数据来源」里。
    { id: 'e2', source: literal.id, sourcePort: 'value', target: then.id, targetPort: 'text', kind: 'data' },
  );
  const card = { kind: 'card', id: 'flow-branch-card', name: '流程分支测试卡', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await editor.getByRole('button', { name: '流程视图', exact: true }).click();
  const flow = editor.locator('.graph-flow');
  // 条件分支的两个执行出口各开一个小节：成立里挂着「弹窗提示」，不成立是空的（给一颗「接一段…」）。
  // DEV-202：「数据来源」小节挂在喂它的行下面——分支小节用 `:not(.sources)` 跟它区分开。
  const branchSections = flow.locator('.flow-section:not(.sources)');
  await expect(branchSections).toHaveCount(2);
  await expect(branchSections.first()).toContainText('成立');
  await expect(branchSections.first().locator('.flow-row-title strong')).toHaveText(['弹窗提示']);
  const elseSection = branchSections.nth(1);
  await expect(elseSection).toContainText('不成立');
  await elseSection.locator('.flow-fill').click();
  const popover = page.locator('.flow-popover');
  await popover.getByLabel('搜索节点').fill('记录消息');
  await popover.locator('.node-library-item', { hasText: '记录消息' }).first().click();
  await expect(elseSection.locator('.flow-row-title strong')).toHaveText(['记录消息']);
  // 小节可折叠：收起后里面的行不在 DOM 里，再点开还在。`>` 直接子代——「成立」里还嵌着「数据来源」那颗头。
  await branchSections.first().locator('> .flow-section-head').click();
  await expect(branchSections.first().locator('> .flow-section-body .flow-row')).toHaveCount(0);
  await branchSections.first().locator('> .flow-section-head').click();
  await expect(branchSections.first().locator('> .flow-section-body .flow-row-title strong')).toHaveText(['弹窗提示']);
  // 注释与游离节点：注释是便签行（可读写）。DEV-202：喂进流程行的纯计算节点就地展开在那行的
  // 「数据来源」小节里（默认收起），游离区只剩注释。
  await expect(flow.locator('.flow-comment textarea')).toHaveValue('备注内容');
  await expect(flow.locator('.flow-loose')).toContainText('未接入执行线的节点');
  await expect(flow.locator('.flow-loose .flow-row')).toHaveCount(0);
  const sourcesSection = flow.locator('.flow-section.sources').first();
  await expect(sourcesSection).toContainText('数据来源');
  await expect(sourcesSection.locator('.flow-row')).toHaveCount(0);
  await sourcesSection.locator('.flow-section-head').click();
  await expect(sourcesSection.locator('.flow-row-title strong')).toHaveText(['常量']);
  // 嵌套在父节点行里的分支／数据来源节点也要各自选中，点击不能冒泡到外层行。
  const branchRow = flow.locator(`[data-node="${branch.id}"]`);
  const branchThenRow = flow.locator(`[data-node="${then.id}"]`);
  await branchThenRow.locator('.flow-row-title').first().click();
  await expect(branchThenRow).toHaveClass(/selected/);
  await expect(branchRow).not.toHaveClass(/selected/);
  const sourceRow = flow.locator(`[data-node="${literal.id}"]`);
  await sourceRow.locator('.flow-row-title').first().click();
  await expect(sourceRow).toHaveClass(/selected/);
  await expect(branchThenRow).not.toHaveClass(/selected/);
  // DEV-196：没接线的输出口写「未接」——入口那几颗对象输出都在这一档。
  await expect(flow.locator('.flow-chip.idle').first()).toBeVisible();
  // DEV-201：行内下拉点开即用——点完焦点在 select 上、改值落回文档。
  const literalSelect = sourcesSection.locator('.flow-row').first().locator('select').first();
  await literalSelect.click();
  await expect(literalSelect).toBeFocused();
  await literalSelect.selectOption('text');
  await expect(literalSelect).toHaveValue('text');
  await flow.locator('.flow-comment textarea').fill('新备注');
  // 390px 宽不横向溢出（触摸档的核心判据）。
  await page.setViewportSize({ width: 390, height: 844 });
  // DEV-198：竖屏只保留内联详情——点行标题选中并展开详情；右侧检查器收起。
  await flow.locator('.flow-row-title').first().click();
  await expect(flow.locator('.flow-row').first()).toHaveClass(/selected/);
  await expect(flow.locator('.flow-details').first()).toBeVisible();
  await expect(editor.locator('.graph-inspector')).toBeHidden();
  const overflow = await flow.evaluate(element => element.scrollWidth - element.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json();
  const saved = library.definitions.find((d: { id: string }) => d.id === card.id).effectGraph.graphs[0];
  expect(saved.nodes.find((n: { id: string }) => n.id === comment.id).config.text).toBe('新备注');
  expect(saved.edges.some((e: { sourcePort: string; target: string }) => e.sourcePort === 'else')).toBe(true);
});

test('the locked work renders the flow view read-only', async ({ page, request }) => {
  const graph = createGraph('event', '使用此卡时', 'onPlay');
  const draw = createNode('action:draw'); draw.values.target = ref('player', 'u0');
  graph.nodes.push(draw);
  graph.edges.push({ id: 'e0', source: graph.nodes[0].id, sourcePort: 'next', target: draw.id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'flow-locked-card', name: '流程只读测试卡', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, locked: true, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  // 只读作品那一行的标题里还带着「只读」徽标（同一个 h3），名字按正则匹配、不钉全等。
  await page.getByRole('heading', { name: /流程只读测试卡/ }).click(); await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('只读能力节点图');
  await editor.getByRole('button', { name: '流程视图', exact: true }).click();
  const flow = editor.locator('.graph-flow');
  await expect(flow.locator('.flow-row-title strong')).toHaveText(['入口', '抽牌 / 取牌']);
  // 只读：行操作（插入／移动／删除）与末尾添加都不给，节点配置下拉是禁的。
  await expect(flow.locator('.flow-row-actions')).toHaveCount(0);
  await expect(editor.getByRole('button', { name: '在末尾添加节点' })).toHaveCount(0);
  await expect(flow.locator('.node-config-selects select').first()).toBeDisabled();
  // 收尾清理：这条会留下一件 locked 作品；同 worker 里后面的 app-library FB-108 按「只读」筛时
  // 会把别的 locked 作品一起算进去。删掉，别让共享数据目录越堆越多。
  expect((await request.delete('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ids: [card.id] } })).ok()).toBe(true);
});
