import { test, expect, localURL } from './fixtures';

import { createGraph, createNode } from '../../src/shared/graph/types';

// DEV-188：通用「浏览并选择作品」窗口本身的走查。三种功能模式各钉一条：
// ① 单选（效果节点里替掉旧下拉的那颗触发按钮，选中即生效、保存后读得回来）；
// ② 特殊操作（「查找作品 ID」窗口：复制作品 ID 与卡文链接，没有勾选也没有确认）；
// ③ 多选（导入清单那条路：页签扁平化——卡片六种种类与其它作品类型同级、不单独列「卡片」；
//    排序筛选与工坊同一套；搜索叠加生效；390px 手机不横向溢出）。
// 各落点的集成（房间提交、AI 引用、等待室、沙盒）由各自分组的既有用例承接，这里不重复。

test('the work picker in single mode picks a work from an effect node and persists it', async ({ page, request }) => {
  const graph = createGraph('event', '窗口单选验收', 'onPlay');
  const literal = createNode('literal', { x: 300, y: 100 });
  literal.config.valueType = 'cardDefinition';
  graph.nodes.push(literal);
  const owner = { id: 'wp-single-owner', kind: 'card', name: '窗口单选验收', description: '', author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], records: [], variables: [] } };
  const target = { id: 'wp-single-target', kind: 'card', name: '窗口单选目标卡', description: '在窗口里被挑中的那一件', author: '', revision: 1, cardType: 'battle', cost: 1, level: 1, maxCopies: 3, hyper: false, scripts: [], tags: ['窗口标签'] };
  // DEV-251：带附加主动效果的礼物卡——单选行里要在卡文之后带出带框的效果名。
  const active = { id: 'wp-single-active', kind: 'active', name: '窗口主动效果', description: '', author: '', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  const gift = { id: 'wp-single-gift', kind: 'card', name: '窗口礼物卡', description: '一份带主动效果的礼物。', author: '', revision: 1, cardType: 'gift', cost: 1, level: 1, maxCopies: 2, hyper: false, scripts: [], activeIds: ['wp-single-active'] };
  const { hostKey } = await (await request.get('/api/config')).json();
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: owner.name, definitions: [owner, target, active, gift] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: owner.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const node = page.locator(`.react-flow__node[data-id="${literal.id}"]`);
  // 常量钉的是作品时，节点里是触发按钮（旧版是「选择作品…」下拉）。
  const trigger = node.getByLabel('结果', { exact: true });
  await expect(trigger).toHaveText('选择作品…');
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '结果', exact: true });
  await expect(dialog).toBeVisible();
  // 紧凑行：缩略图＋名称＋信息行；点一行即选中并关窗。
  const row = dialog.locator('.work-picker-row-choice').filter({ hasText: target.name });
  await expect(row.locator('.work-picker-row-art')).toBeVisible();
  await expect(row).toContainText('战斗 · LV.1');
  // DEV-215：卡片行的信息行行首有类型字章（title＝类型名）；非卡片行没有（下面储备那条钉）。
  await expect(row.locator('.card-type-icon[title="战斗"]')).toHaveCount(1);
  // DEV-216：标签排在卡名那一行、顶右边（右缘与标题行右缘对齐）。
  await expect(row.locator('.work-picker-row-title .work-picker-row-tags em')).toHaveText(['#窗口标签']);
  const tagBoxes = await row.locator('.work-picker-row-title').evaluate(node => {
    const title = node.getBoundingClientRect();
    const tags = node.querySelector('.work-picker-row-tags')!.getBoundingClientRect();
    return { titleTop: title.top, titleBottom: title.bottom, tagTop: tags.top, tagBottom: tags.bottom, tagRight: tags.right, titleRight: title.right };
  });
  expect(tagBoxes.tagTop, '标签与卡名同一行（顶边不高出卡名）').toBeGreaterThanOrEqual(tagBoxes.titleTop - 2);
  expect(tagBoxes.tagBottom, '标签与卡名同一行（底边不低过卡名）').toBeLessThanOrEqual(tagBoxes.titleBottom + 2);
  expect(Math.abs(tagBoxes.tagRight - tagBoxes.titleRight), '标签顶到标题行右缘').toBeLessThanOrEqual(2);
  // DEV-251：礼物卡那一行在卡文之后显示附加的主动效果——带框的小效果名（图标＋名）。
  const giftRow = dialog.locator('.work-picker-row-choice').filter({ hasText: gift.name });
  const chip = giftRow.locator('.active-name-chip');
  await expect(chip).toContainText('窗口主动效果');
  await expect(chip).toHaveCSS('border-top-style', 'solid');
  const [chipTop, descBottom] = await Promise.all([
    chip.evaluate(node => node.getBoundingClientRect().top),
    giftRow.locator('.work-picker-row-desc').evaluate(node => node.getBoundingClientRect().bottom),
  ]);
  expect(chipTop, '效果名排在卡文之后').toBeGreaterThanOrEqual(descBottom - 2);
  await row.click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toHaveText(target.name);
  // 保存后读得回来：值还是那颗 {$ref, id}。
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/library') && r.request().method() === 'POST' && r.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  const library = await (await request.get('/api/library')).json();
  const stored = library.definitions.find((d: { id: string }) => d.id === owner.id).effectGraph.graphs[0].nodes.find((n: { id: string }) => n.id === literal.id);
  expect(stored.values.value).toEqual({ $ref: 'cardDefinition', id: target.id });
});

test('the work picker in copy mode copies the work id and the card-text link', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: localURL() });
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('查找引用验收');
  // DEV-216：复制窗口的行也在卡名那一行排标签（与单选／多选同一份覆盖）。
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('复制标签');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '查找作品 ID', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '查找作品 ID', exact: true });
  await expect(dialog).toBeVisible();
  // 特殊操作模式：没有勾选、没有页签、没有确认钮；关闭有标题旁那颗 X 与底部那颗两个入口（同名，取底部那颗验）。
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.locator('.work-picker-tabs')).toHaveCount(0);
  const closeButton = dialog.getByRole('button', { name: '关闭', exact: true });
  await expect(closeButton).toHaveCount(2);
  await expect(closeButton.last()).toBeVisible();
  const row = dialog.locator('.work-picker-row').filter({ hasText: '查找引用验收' });
  await expect(row).toHaveCount(1);
  const id = (await row.locator('code').textContent()) ?? '';
  expect(id.length, '行里要看得出作品 ID').toBeGreaterThan(0);
  await expect(row.locator('.work-picker-row-title .work-picker-row-tags em')).toHaveText(['#复制标签']);
  await row.getByRole('button', { name: '复制 ID', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('已复制作品 ID');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
  await row.getByRole('button', { name: '复制卡文链接', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('已复制卡文链接');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`[查找引用验收](card:${id})`);
});

test('the work picker in multi mode flattens card tabs to the other kinds, keeps workshop filtering, and fits a phone', async ({ page }) => {
  // 一件卡片引用一件储备：导入窗口里储备要随引用自动勾上（闭包口径与旧导入清单一致）。
  const pack = {
    format: 'orange-forge', version: 2, name: '窗口多验收',
    definitions: [
      { id: 'wp-multi-res', kind: 'reserve', name: '窗口多选储备', description: '被新卡片引用', author: '试玩者', revision: 1, stacking: 'cross', unit: 'turn', scripts: [] },
      { id: 'wp-multi-card', kind: 'card', name: '窗口多选卡', description: '要一起带上被引用的储备', author: '试玩者', revision: 1, cardType: 'boost', cost: 1, level: 1, maxCopies: 3, tags: ['多选标签'], hyper: false,
        scripts: [{ event: 'onPlay', id: 's1', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'wp-multi-res', duration: { op: 'literal', value: 2 }, layers: { op: 'literal', value: 1 } }] }] },
      // DEV-251：礼物卡带着同包的主动效果——导入窗口的解析池要在候选行里补位（目录里还没有它们）。
      { id: 'wp-multi-active', kind: 'active', name: '窗口多选主动', description: '', author: '试玩者', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 'infinite', cooldownAmount: 'infinite', cooldownUnit: 'round' },
      { id: 'wp-multi-gift', kind: 'card', name: '窗口多选礼物', description: '一份带主动效果的礼物。', author: '试玩者', revision: 1, cardType: 'gift', cost: 1, level: 1, maxCopies: 2, hyper: false, scripts: [], activeIds: ['wp-multi-active'] },
    ],
  };
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.locator('input[accept*=".ojpack"]').setInputFiles({ name: '窗口多验收.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  const dialog = page.getByRole('dialog', { name: '选择要导入的作品', exact: true });
  await expect(dialog).toBeVisible();
  // 页签扁平化：卡片按六种种类各自成页（页签写「增益」这类短名，与构筑卡组那一排同口径），
  // 与其它作品类型同级；没有单独的「卡片」页签。
  const tabs = dialog.locator('.work-picker-tabs button');
  await expect(tabs.filter({ hasText: /^增益\d*$/ })).toHaveCount(1);
  await expect(tabs.filter({ hasText: /^储备效果\d*$/ })).toHaveCount(1);
  await expect(tabs.filter({ hasText: /^卡片\d*$/ })).toHaveCount(0);
  // 闭包：被引用的储备自动勾上、复选框锁住、写明是谁引用了它。
  const reserveRow = dialog.locator('.work-picker-row').filter({ hasText: '窗口多选储备' });
  await expect(reserveRow.getByRole('checkbox')).toBeChecked();
  await expect(reserveRow.getByRole('checkbox')).toBeDisabled();
  await expect(reserveRow.locator('.work-picker-forced')).toContainText('随引用作品自动勾选');
  // DEV-215：储备（非卡片）行没有类型字章。
  await expect(reserveRow.locator('.card-type-icon')).toHaveCount(0);
  // DEV-216：没打标签的行不多这一列（CardTags 没标签时什么都不渲染）。
  await expect(reserveRow.locator('.work-picker-row-tags')).toHaveCount(0);
  // 页签切换只影响列出来的行：增益页只剩那张卡，储备效果页只剩那件储备。
  await tabs.filter({ hasText: /^增益\d*$/ }).click();
  await expect(dialog.locator('.work-picker-row')).toHaveCount(1);
  await expect(dialog.locator('.work-picker-row')).toContainText('窗口多选卡');
  // DEV-215：卡片行（增益）行首有类型字章。
  await expect(dialog.locator('.work-picker-row .card-type-icon[title="增益"]')).toHaveCount(1);
  // DEV-216：卡片行的标签排在卡名那一行（顶右边；几何断言与单选那条同一道）。
  await expect(dialog.locator('.work-picker-row').filter({ hasText: '窗口多选卡' }).locator('.work-picker-row-title .work-picker-row-tags em')).toHaveText(['#多选标签']);
  await tabs.filter({ hasText: /^储备效果\d*$/ }).click();
  await expect(dialog.locator('.work-picker-row')).toContainText('窗口多选储备');
  await tabs.filter({ hasText: /^全部作品\d*$/ }).click();
  await expect(dialog.locator('.work-picker-row')).toHaveCount(4);
  // DEV-251：礼物行在卡文之后带出带框的效果名（被引的主动效果与礼物卡同包、目录里还没有它）。
  await expect(dialog.locator('.work-picker-row').filter({ hasText: '窗口多选礼物' }).locator('.active-name-chip')).toContainText('窗口多选主动');
  // 搜索叠加在页签之上。
  await dialog.getByLabel('按名称、ID、作者、标签或说明搜索').fill('多选储备');
  await expect(dialog.locator('.work-picker-row')).toHaveCount(1);
  await dialog.getByLabel('按名称、ID、作者、标签或说明搜索').fill('');
  // 排序筛选：与工坊同一套控件（同一份面板），叠在上面那一层。
  await dialog.getByRole('button', { name: /排序 · 筛选/ }).click();
  const filterPanel = page.getByRole('dialog', { name: '排序与筛选', exact: true });
  await expect(filterPanel).toBeVisible();
  await expect(filterPanel).toContainText('作者');
  await expect(filterPanel).toContainText('标签');
  await filterPanel.getByRole('button', { name: '完成', exact: true }).click();
  await expect(filterPanel).toHaveCount(0);
  // 一键取消／勾选当前结果照旧管用。
  await dialog.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await expect(dialog.getByRole('button', { name: /^导入所选（/ })).toBeDisabled();
  await dialog.getByRole('button', { name: '勾选当前结果', exact: true }).click();
  await expect(dialog.getByRole('button', { name: /^导入所选（/ })).toHaveText('导入所选（4 项）');
  // 390px 手机：窗口与页签都收得进视口，整页不横向溢出
  // （作品库自己那排种类页签在窄屏也得收得住——那是本条走查顺手钉住的既有缺口，`.workshop-filter .tabs` 补了横向滚动）。
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog.getByRole('button', { name: /^导入所选（/ }).click();
  await expect(page.getByRole('status')).toContainText('已导入 4 项作品');
});
