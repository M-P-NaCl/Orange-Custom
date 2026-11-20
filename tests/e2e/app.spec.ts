import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { PROTOCOL_VERSION, RULE_VERSION } from '../../src/shared/types';

async function playPage(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '开始游戏', exact: true }).click(); }
// FB-028：真人席位进门不再预填一副卡组（要自己构筑满 10 张才能准备），联机用例统一用它点满。
// 逐行轮转点「增加」，已到携带上限的那一行是空点击（force 跳过可用性等待，不会卡在 disabled 按钮上）。
async function fillDeck(page: Page) {
  const ready = page.getByRole('button', { name: '我准备好了' });
  const rows = page.locator('.deck-row');
  const total = await rows.count();
  for (let pass = 0; pass < 2 && !(await ready.isEnabled()); pass++) {
    for (let index = 0; index < total && !(await ready.isEnabled()); index++) {
      const name = await rows.nth(index).locator('strong').innerText();
      const add = page.getByRole('button', { name: `增加${name}`, exact: true });
      for (let copy = 0; copy < 3; copy++) {
        if (await ready.isEnabled()) break;
        await add.click({ force: true, timeout: 3_000 }).catch(() => {});
      }
    }
  }
  await expect(ready).toBeEnabled();
}
test('event graphs expose typed event ports and searchable object properties', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'event-parameters-card', name: '事件参数测试', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [{ event: 'onEffectRoll', body: [{ op: 'log', text: '骰子响应' }] }] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  await expect(editor.locator('.effect-node.entry')).toContainText('修正后骰点');
  await editor.getByRole('button', { name: '图设置', exact: true }).click();
  await editor.getByLabel('触发事件').selectOption('onDamage');
  await expect(editor.locator('.effect-node.entry')).toContainText('受伤单位');
  await expect(editor.locator('.effect-node.entry')).not.toContainText('骰子数量');
  await editor.getByRole('button', { name: '节点', exact: true }).click();
  await editor.getByLabel('搜索节点和属性').fill('获取属性');
  await editor.getByRole('button', { name: '获取属性', exact: true }).click();
  await expect(editor.locator('.effect-node').filter({ hasText: '获取属性' })).toBeVisible();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  expect(library.definitions.find((d: {id: string}) => d.id === card.id).effectGraph.version).toBe(2);
});
test('ordinary cards may add standard-event record graphs in the workshop (FB-020)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'ordinary-event-card', name: '普通事件订阅卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [{ event: 'onPlay', body: [{ op: 'log', text: '使用' }] }] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  // FB-024：事件图不提供常驻专用节点（已归入「常驻效果」大类，只在常驻图里可选）。
  await page.getByLabel('搜索节点和属性').fill('常驻属性修正');
  await expect(page.locator('.node-library-item', { hasText: '常驻属性修正' })).toHaveCount(0);
  await page.getByLabel('搜索节点和属性').fill('');
  // 复验口径：boost 这类普通卡片此前只能挂「使用卡片」，现在「新建图」里能看到标准受伤事件（在手记录）。
  const createGraph = editor.getByLabel('新建图');
  await expect(createGraph.locator('option[value="onDamage"]')).toHaveCount(1);
  await createGraph.selectOption('onDamage');
  await expect(editor.locator('.effect-node.entry').filter({ hasText: '入口' }).first()).toBeVisible();
});
test('card and character uploads fit their entire artwork into a square', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  for (const [kind, width, height] of [['卡片', 480, 240], ['角色', 240, 480]] as const) {
    await page.getByRole('button', { name: `新${kind}`, exact: true }).click();
    await page.getByRole('textbox', { name: '风味文本', exact: true }).fill('山上的灯还亮着。');
    await expect(page.locator('.live-card-preview .flavor-text')).toHaveText('山上的灯还亮着。');
    const png = await page.evaluate(({ width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.fillRect(0, 0, width, height);
      return canvas.toDataURL().split(',')[1];
    }, { width, height });
    await page.locator('input[type=file][accept^="image/"]').setInputFiles({ name: 'art.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.getByRole('status')).toContainText('256 × 256 WebP');
    const artwork = page.locator('.live-card-preview .card-art img');
    await expect(artwork).toHaveCSS('object-fit', 'contain');
    expect(await artwork.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const { width, height } = img.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
      return { square: width > 0 && Math.abs(width - height) < 0.1, size: [img.naturalWidth, img.naturalHeight], alpha: [alpha(128, 0), alpha(0, 128), alpha(128, 255), alpha(255, 128)] };
    })).toEqual({ square: true, size: [256, 256], alpha: width > height ? [0, 255, 0, 255] : [255, 0, 255, 0] });
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '返回作品库' }).click();
  }
});
test('saving highlights the invalid block on its inline reserve page', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const reserve = { kind: 'reserve', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '', scripts: [] };
  const removed = { ...reserve, id: 'highlight-removed', name: '待移除储备' };
  const source = { ...reserve, id: 'highlight-source', name: '定位测试储备', scripts: [{ event: 'turnStart', body: [
    { op: 'if', condition: { op: 'literal', value: true }, then: [{ op: 'endReserve', target: { op: 'context', key: 'self' }, reserveId: removed.id }], else: [] },
  ] }] };
  const card = { kind: 'card', id: 'highlight-card', name: '保存定位测试', author: '', revision: 1, description: '',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], inlineReserves: [source, removed] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const pages = page.getByLabel('节点页面');
  await pages.selectOption(removed.id);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '移除储备效果' }).click();
  await page.getByRole('button', { name: '保存作品' }).click();
  await expect(page.getByRole('status')).toContainText('highlight-removed');
  await expect(pages).toHaveValue(source.id);
  const highlight = page.locator('.effect-node.traced');
  await expect(highlight).toHaveCount(1);
  await expect(highlight).toContainText('结束');
  await expect(highlight).toBeVisible();
});
test('the workshop keeps the draft and reports a mismatched local service before saving', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const name = page.getByLabel('作品名称');
  await name.fill('保留未保存的卡片');
  let saves = 0;
  page.on('request', request => { if (request.url().endsWith('/api/library') && request.method() === 'POST') saves++; });
  await page.route('**/api/config', async route => {
    const config = await (await route.fetch()).json();
    await route.fulfill({ json: { ...config, build: 'older-local-service' } });
  });
  await page.getByRole('button', { name: '保存作品' }).click();
  await expect(page.getByRole('status')).toContainText('网页和本机服务版本不一致');
  await expect(name).toHaveValue('保留未保存的卡片');
  expect(saves).toBe(0);
});
test('a card-scope record still resolves while the card is being played in the sandbox (FB-020)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「使用卡片时」读写卡片记录：出牌会先把卡片移出手牌，修复前这里会报「卡片实例已失效」并禁用这张卡。
  const write = { id: 'fb20-write', type: 'setVariable', position: { x: 420, y: 80 }, config: { variableId: 'fb20-var' }, values: { value: 1 } };
  const marker = { id: 'fb20-marker', type: 'action:setMarker', position: { x: 740, y: 80 }, config: {}, values: { value: '已记录' } };
  const graph = {
    id: 'fb20-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb20-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, write, marker],
    edges: [
      { id: 'fb20-e1', source: 'fb20-entry', sourcePort: 'next', target: write.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb20-e2', source: write.id, sourcePort: 'next', target: marker.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb20-card', name: '出牌记录测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [{ id: 'fb20-var', name: '出牌次数', type: { kind: 'number' }, scope: 'card', default: 0 }], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  // 图检查通过＝卡片记录变量在「使用卡片时」的图里被正确编译（不只是运行期兜底）。
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('使用了');
  await expect(log).not.toContainText('卡片实例已失效');
  await expect(log).not.toContainText('已禁用');
});
test('the sandbox card popup shows each card source zone (FB-025, FB-027)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 两个「玩家选择」串在一张卡上：先挑自己手牌（获取属性 → 手牌），再挑卡组顶（获取卡组顶）。
  // 前者选项是卡片对象引用，后者是牌堆顶的实例引用——都不该要求从手牌栏挑，并且要写明来源区域。
  const properties = { id: 'fb25-props', type: 'properties', position: { x: 380, y: 300 }, config: {}, values: {} };
  const deckTop = { id: 'fb25-decktop', type: 'kit:deckTop', position: { x: 380, y: 460 }, config: {}, values: { count: 3 } };
  const handChoice = { id: 'fb25-chooser', type: 'choose', position: { x: 720, y: 80 }, config: { label: '先挑一张手牌' }, values: {} };
  const deckChoice = { id: 'fb25-chooser2', type: 'choose', position: { x: 1040, y: 80 }, config: { label: '再挑一张卡组的牌' }, values: {} };
  const graph = {
    id: 'fb25-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb25-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} }, properties, deckTop, handChoice, deckChoice],
    edges: [
      { id: 'fb25-e1', source: 'fb25-entry', sourcePort: 'next', target: handChoice.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb25-e2', source: 'fb25-entry', sourcePort: 'self', target: properties.id, targetPort: 'object', kind: 'data' },
      { id: 'fb25-e3', source: properties.id, sourcePort: 'hand', target: handChoice.id, targetPort: 'options', kind: 'data' },
      { id: 'fb25-e4', source: handChoice.id, sourcePort: 'next', target: deckChoice.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb25-e5', source: deckTop.id, sourcePort: 'value', target: deckChoice.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb25-card', name: '手牌挑选测试', author: '', revision: 1, description: '使用时先从手牌里挑一张，再从卡组顶挑一张。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // 第一个弹窗：选项是手牌里的卡片，来源写「手牌」。
  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAccessibleName('先挑一张手牌');
  await expect(picker.locator('.hand-card')).not.toHaveCount(0);
  await expect(picker.locator('.card-choice-source').first()).toHaveText('来源 · 手牌');
  // 真人追加（不入库）：窗口里的说明改成这张卡自己的说明，不再是通用操作提示。
  await expect(picker.locator('.card-choice-hint')).toHaveText(card.description);
  await expect(picker.getByRole('button', { name: '确认选择' })).toBeDisabled();
  await picker.locator('.hand-card').first().click();
  await expect(picker.getByRole('button', { name: '确认选择' })).toBeEnabled();
  await picker.getByRole('button', { name: '确认选择' }).click();
  // 第二个弹窗：选项来自卡组顶，来源写「卡组」（真人举的例子）。
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAccessibleName('再挑一张卡组的牌');
  await expect(picker.locator('.hand-card')).toHaveCount(3);
  await expect(picker.locator('.card-choice-source')).toHaveText(['来源 · 卡组', '来源 · 卡组', '来源 · 卡组']);
  await picker.locator('.hand-card').first().click();
  await picker.getByRole('button', { name: '确认选择' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('使用了');
  await expect(log).not.toContainText('已禁用');
});
test('the deck confirmation shows blank Hyper cards as their own special card (FB-052)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「获取卡组顶 64 张」→「玩家选择」：整个公共牌堆都进弹窗，里面必然有牌堆里那两张空白 Hyper 卡。
  // 它们原来既没有卡面、也只写着一串实例 ID（真人报的是「h36」），现在要走内置「空白 Hyper 卡」那份合成定义。
  const deckTop = { id: 'fb52-decktop', type: 'kit:deckTop', position: { x: 380, y: 300 }, config: {}, values: { count: 64 } };
  const chooser = { id: 'fb52-chooser', type: 'choose', position: { x: 720, y: 300 }, config: { label: '挑一张卡组的牌' }, values: {} };
  const graph = {
    id: 'fb52-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb52-entry', type: 'entry', position: { x: 60, y: 300 }, config: {}, values: {} }, deckTop, chooser],
    edges: [
      { id: 'fb52-e1', source: 'fb52-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb52-e2', source: deckTop.id, sourcePort: 'value', target: chooser.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb52-card', name: '空白挑选测试', author: '', revision: 1, description: '把整个卡组摊开让你挑一张。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();

  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  // 空白 Hyper 那张走卡片弹窗（有卡面），名字带「空白 · 」前缀，跟角色的成品 Hyper 卡分得开。
  const blank = picker.locator('.hand-card.is-blank-hyper');
  await expect(blank.first()).toBeVisible();
  await expect(blank.first().locator('h3')).toHaveText('空白 · 目标恢复');
  await expect(blank.first().locator('.blank-hyper-badge')).toHaveText('空白');
  await expect(blank.first().locator('.small-label')).toContainText('空白 Hyper · 增益');
  // 没有任何一项退化成实例 ID（这就是真人报的那条）。
  await expect(picker.locator('.hand-card h3', { hasText: /^h\d+$/ })).toHaveCount(0);
  // 长按空白卡面照样能开明细，里面写明它会变成什么。
  await blank.first().click({ button: 'right' });
  const details = page.locator('.content-details');
  await expect(details).toContainText('空白 Hyper 卡：抽到或用效果加入手牌时会变成「目标恢复」');
  await details.getByRole('button', { name: '关闭明细' }).click();
  // 选它、提交：弹窗收起来，这一选在引擎那边落得下去（进手换真 Hyper 的结算由单测钉，见 tests/engine.test.ts）。
  await blank.first().click();
  await picker.getByRole('button', { name: '确认选择' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await expect(page.getByLabel('对局日志，最新记录在前')).toContainText('使用了');
  await expect(page.getByLabel('对局日志，最新记录在前')).not.toContainText('已禁用');
});
// DEV-67：新增的「获取弃牌堆顶 X 张」要在对局里真能用。这张卡先弃掉自己一张手牌，再把弃牌堆顶那张
// 摊给玩家挑——弹窗里那一项要有卡面、来源写「弃牌堆」，而不是退化成一串实例 ID（与 FB-027 同一条判定）。
test('the discard pile query lists the newest discarded card with its own zone (DEV-67)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const drop = { id: 'fb67-discard', type: 'action:discard', position: { x: 380, y: 80 }, config: {}, values: { count: 1 } };
  const pileTop = { id: 'fb67-pile', type: 'kit:discardTop', position: { x: 380, y: 460 }, config: {}, values: { count: 1 } };
  const chooser = { id: 'fb67-chooser', type: 'choose', position: { x: 720, y: 80 }, config: { label: '挑一张刚弃掉的牌' }, values: {} };
  const graph = {
    id: 'fb67-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb67-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} }, drop, pileTop, chooser],
    edges: [
      { id: 'fb67-e1', source: 'fb67-entry', sourcePort: 'next', target: drop.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb67-e2', source: 'fb67-entry', sourcePort: 'self', target: drop.id, targetPort: 'target', kind: 'data' },
      { id: 'fb67-e3', source: drop.id, sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb67-e4', source: pileTop.id, sourcePort: 'value', target: chooser.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb67-card', name: '弃牌堆挑选测试', author: '', revision: 1, description: '使用时弃掉一张手牌，再把刚弃掉的那张摊开给你认。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();

  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAccessibleName('挑一张刚弃掉的牌');
  // 弃牌堆顶只有刚弃掉那一张：有卡面、来源写弃牌堆，不是一串实例 ID。
  await expect(picker.locator('.hand-card')).toHaveCount(1);
  await expect(picker.locator('.card-choice-source')).toHaveText(['来源 · 弃牌堆']);
  await expect(picker.locator('.hand-card h3', { hasText: /^h\d+$/ })).toHaveCount(0);
  // 长按这张弃牌堆里的卡照样开明细（走的是同一份卡片定义通道）。
  await picker.locator('.hand-card').first().click({ button: 'right' });
  const details = page.locator('.content-details');
  await expect(details).toBeVisible();
  await details.getByRole('button', { name: '关闭明细' }).click();
  await picker.locator('.hand-card').first().click();
  await picker.getByRole('button', { name: '确认选择' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('使用了');
  await expect(log).not.toContainText('已禁用');
});
test('the sandbox error log entry jumps back to the failing node in the editor (FB-026)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「玩家选择」的选项列表为空 → 使用这张卡时引擎报「没有可选择的目标」，错误落在玩家选择节点上。
  const chooser = { id: 'fb26-chooser', type: 'choose', position: { x: 420, y: 80 }, config: { label: '选一张' }, values: { options: [] } };
  const graph = { id: 'fb26-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay', nodes: [{ id: 'fb26-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, chooser], edges: [{ id: 'fb26-edge', source: 'fb26-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' }], inputs: [], outputs: [] };
  const card = { kind: 'card', id: 'fb26-card', name: '沙盒定位测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // 待机出卡：打出这张卡触发效果错误（牌堆里也可能摸到同名卡，取第一张）。
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('没有可选择的目标');
  await page.getByRole('button', { name: '查看出错节点' }).click();
  // 返回编辑：自动切到效果节点页并选中出错的「玩家选择」节点。
  await expect(page.getByLabel('能力节点编辑器')).toBeVisible();
  const traced = page.locator('.effect-node.traced');
  await expect(traced).toHaveCount(1);
  await expect(traced).toContainText('玩家选择');
  await expect(page.getByRole('status')).toContainText('fb26-chooser');
});
test('the player panel displays held gift cards', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('玩家面板礼物');
  await page.getByLabel('卡片类型').selectOption('gift');
  await page.getByRole('button', { name: '对局沙盒' }).click();
  await page.locator('.player-status').first().click();
  await expect(page.locator('.status-details')).toContainText('GIFT · 玩家面板礼物');
  // FB-050：这一行不再只是文字——点开这张 GIFT 的明细，同时不把玩家面板收起。
  await page.locator('.status-effect', { hasText: 'GIFT · 玩家面板礼物' }).click();
  const details = page.locator('.content-details');
  await expect(details).toBeVisible();
  await expect(details).toContainText('玩家面板礼物');
  await expect(page.locator('.status-details')).toContainText('GIFT · 玩家面板礼物');
});
test('the player panel opens details for the reserves a seat holds (FB-050)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const literal = { op: 'literal', value: 1 };
  const reserve = { kind: 'reserve', id: 'fb50-reserve', name: '面板储备明细', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '这条储备的说明', scripts: [] };
  const grant = { kind: 'card', id: 'fb50-grant', name: '面板授储卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false,
    scripts: [{ event: 'onPlay', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: literal, layers: literal, reserveId: reserve.id }] }] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: '面板储备明细', definitions: [reserve, grant] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: grant.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: grant.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await page.locator('.player-status').first().click();
  // 原来这行只能看个名字，长按整块面板只会打开角色明细。
  const line = page.locator('.status-effect', { hasText: reserve.name });
  await expect(line).toBeVisible();
  await expect(line).toHaveAttribute('title', /点击查看.*明细/);
  await line.click();
  const details = page.locator('.content-details');
  await expect(details).toContainText(reserve.name);
  await expect(details).toContainText('这条储备的说明');
});
test('the doubled panel marks ×2 inside the tile toward its lower-right (FB-051)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const library = await (await request.get('/api/library')).json();
  const board = structuredClone(library.definitions.find((d: { kind: string }) => d.kind === 'map'));
  board.id = 'fb51-map'; board.name = '倍率角标测试'; board.revision = 1;
  const panel = board.panels[0];
  panel.multiplier = 2;
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: board.name, definitions: [board] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: board.name, exact: true }).click();
  const mark = page.locator('.board-double-mark');
  await expect(mark).toHaveCount(1);
  const glyph = await mark.boundingBox();
  const tile = await page.locator(`.board-panel[data-panel="${panel.id}"] .panel-body`).boundingBox();
  expect(glyph && tile).toBeTruthy();
  // 真人 2026-11-12 00:07 说的是「偏外、辨识度很低」：角标必须整个落在格子内部。
  expect(glyph!.x).toBeGreaterThan(tile!.x);
  expect(glyph!.x + glyph!.width).toBeLessThan(tile!.x + tile!.width + 1);
  // 2026-11-14 00:44 FB-080 追加：这颗 ×2 不算进右下角那张标记 grid，但为了不给它撞位置，挪到**左上角**。
  // （所以这两条从「下半部」翻成「上半部 + 左半边」，整个在格子里那两条一字未改。）
  expect(glyph!.x + glyph!.width / 2).toBeLessThan(tile!.x + tile!.width / 2);
  expect(glyph!.y + glyph!.height / 2).toBeLessThan(tile!.y + tile!.height / 2);
  // 真人 2026-11-12 16:41 返工：位置已认可，颜色要写死黑色、与深色模式无关（原先是主题各自给色）。
  expect(await mark.evaluate(el => el.getAttribute('fill'))).toBe('#000');
  expect(await mark.evaluate(el => getComputedStyle(el).fill)).toBe('rgb(0, 0, 0)');
  // 真人 2026-11-14 01:2x 复验加要求：「给"x2"增加一个白色胶囊背景」——黑字底下那颗白色胶囊现在必须有，
  // 而且整个在格子内、把字盖在中间（双倍格的格子面是奖励黄 / 家园橙那一类偏艳的底色，黑字直接压上去对比不够）。
  const bed = page.locator('.board-double-bed');
  await expect(bed).toHaveCount(1);
  const bedBox = await bed.boundingBox();
  expect(bedBox).toBeTruthy();
  expect(bedBox!.x).toBeGreaterThanOrEqual(tile!.x - 1);
  expect(bedBox!.x + bedBox!.width).toBeLessThanOrEqual(tile!.x + tile!.width + 1);
  expect(bedBox!.y).toBeGreaterThanOrEqual(tile!.y - 1);
  expect(bedBox!.y + bedBox!.height).toBeLessThanOrEqual(tile!.y + tile!.height + 1);
  expect(await bed.evaluate(el => getComputedStyle(el).fill)).toBe('rgb(255, 255, 255)');
  expect(glyph!.x).toBeGreaterThan(bedBox!.x);
  expect(glyph!.x + glyph!.width).toBeLessThanOrEqual(bedBox!.x + bedBox!.width + 1);
  expect(glyph!.y).toBeGreaterThanOrEqual(bedBox!.y - 1);
  expect(glyph!.y + glyph!.height).toBeLessThanOrEqual(bedBox!.y + bedBox!.height + 1);
  // 纯深灰下同样钉死：这一路没有任何主题覆盖，算出来的还是黑色（fill 属性与计算样式都钉住）。
  // 巡检图只截那一格：浅色与纯深灰两张字节相同，正好证明这颗角标已经与主题无关（格子本体两边都是浅色面）。
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(mark).toHaveCSS('fill', 'rgb(0, 0, 0)');
  const tileNode = page.locator(`.board-panel[data-panel="${panel.id}"]`);
  const shot = async (path: string) => {
    // 元素截图自己会把目标滚进视野：整套跑时这一格常在折线以下，page.screenshot + clip（页坐标）会报
    // 「Clipped area is either empty or outside the resulting image」（本轮整套栽过一次）。
    await tileNode.screenshot({ path, scale: 'device' });
  };
  await shot('.cache/screenshots/第二十八波/角标-纯深灰-那一格.png');
  await page.emulateMedia({ colorScheme: null });
  await shot('.cache/screenshots/第二十八波/角标-浅色-那一格.png');
});
// FB-069（真人 2026-11-13 10:30）：「banner 卡只会在格子右下角外面显示一个旗帜图标，辨识度比较低且不能确认」。
// 真人选定的两条：画法＝格子外圈描席位色 + 小旗画进格子内部右下角（×2 上方）；确认方式＝只做格子明细那份清单，
// 旗子不做成单独可点的控件、也不加侧栏总览。所以这条用例钉三件事：标记的颜色跟着插旗人走、小旗整个在格子内、
// 长按格子能在明细里看到「是哪张卡、谁插的」并且能跳到那张卡的明细。
test('a planted banner rings its tile in the planter seat colour and lists itself in the tile details (FB-069)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const literal = { op: 'literal', value: 1 };
  const flag = { kind: 'card', id: 'fb69-flag', name: '棋盘插旗测试', author: '', revision: 1, description: '这面旗插在脚下那格', cardType: 'banner', cost: 0, level: 1, maxCopies: 2, hyper: false,
    scripts: [{ event: 'turnStart', body: [{ op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: literal }] }] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: flag.name, definitions: [flag] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: flag.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: flag.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // banner 插在「用它的那个人脚下」，沙盒开局 1 号席位就站在自己家园那格，棋子也停在那里。
  const panelId = await page.locator('.board-pawn').first().getAttribute('data-position');
  expect(panelId, '沙盒里 1 号席位的棋子应有落点').toBeTruthy();
  const tile = page.locator(`.board-panel[data-panel="${panelId}"]`);
  const ring = tile.locator('.board-banner-ring');
  await expect(ring).toHaveCount(1);
  // 画法一：外圈那圈颜色＝插旗那个人的席位色（SEAT_COLORS[0]，1 号席位），这样远看也知道是谁插的。
  expect(await ring.getAttribute('stroke')).toBe('#e98349');
  // 画法二：小旗从格子外面（原先是 x=18、格子只到 x=17，半颗字压在格边外）搬进格子内部。
  // FB-080（真人 2026-11-14 00:44，00:5x 选定「外环保留、旗子本体进 grid」）之后，这一面旗是右下角
  // 那张统一标记 grid 里的第一颗：还是席位色、还是白圆垫底 + 深描边，只是坐标由 shared/tileMarkers.ts 给。
  const flagMark = tile.locator('.board-banner-flag');
  const glyph = await flagMark.boundingBox();
  const body = await tile.locator('.panel-body').boundingBox();
  expect(glyph && body).toBeTruthy();
  expect(await flagMark.getAttribute('fill')).toBe('#e98349');
  expect(glyph!.x).toBeGreaterThan(body!.x + body!.width / 2); // 右半边
  expect(glyph!.x + glyph!.width).toBeLessThanOrEqual(body!.x + body!.width + 1); // 整个不出右边
  expect(glyph!.y + glyph!.height).toBeLessThanOrEqual(body!.y + body!.height + 1); // 整个不出下边
  // 走的是统一那条路：这颗旗包在 .tile-marker 里，底下有那颗白圆垫底（样式参考 banner 就是他这句）。
  await expect(tile.locator('.tile-marker')).toHaveCount(1);
  await expect(tile.locator('.tile-marker .tile-marker-bed')).toHaveCount(1);
  await expect(tile.locator('.tile-marker .board-banner-flag')).toHaveCount(1);
  // 真人 2026-11-14 01:5x 复验加要求「给圆底增加一个较细的黑边」：那颗白圆现在必须有一圈近黑描边，
  // 而且黑边不能像以前那样被整块 opacity 压成灰边（所以白色垫底走 fill-opacity，描边保持实色）。
  const markerBed = tile.locator('.tile-marker-bed');
  expect(await markerBed.evaluate(el => getComputedStyle(el).stroke)).toBe('rgb(20, 20, 16)');
  await expect(markerBed).toHaveCSS('stroke-width', '0.9px');
  await expect(markerBed).toHaveCSS('fill-opacity', '0.88');
  // 「对齐右下角」这条也钉住：那颗标记的中心落在格子的右下象限（不再像以前那样跑到格子外面或左上）。
  const bed = await tile.locator('.tile-marker .tile-marker-bed').boundingBox();
  expect(bed).toBeTruthy();
  expect(bed!.x + bed!.width / 2).toBeGreaterThan(body!.x + body!.width / 2);
  expect(bed!.y + bed!.height / 2).toBeGreaterThan(body!.y + body!.height / 2);
  // ×2（FB-051）现在在左上角，与右下角那张 grid 一边一个角，不可能撞车（FB-080 那条要求的原意）。
  const doubled = tile.locator('.board-double-mark');
  if (await doubled.count()) {
    const mark = await doubled.boundingBox();
    expect(mark!.x + mark!.width / 2).toBeLessThan(body!.x + body!.width / 2);
    expect(glyph!.y).toBeGreaterThan(mark!.y + mark!.height);
  }
  // 取景：放大四档后截这一格附近那一块，浅色与纯深灰各一张（标记垫底在两种主题下都要读得出形状）。
  // 用 page.screenshot + clip 而不是元素截图：元素截图会把指针留在格子上，那条原生 tooltip 正好盖住
  // 右下角那颗标记（本轮 1:1 那两张就被「棋盘插旗测试」那行字糊住了，等于什么都没核到）。
  mkdirSync('.cache/screenshots/第三十七波', { recursive: true });
  for (let step = 0; step < 4; step++) await page.getByRole('button', { name: '放大', exact: true }).click();
  await tile.scrollIntoViewIfNeeded();
  // 等那条演出残留（写来源作品名的那行浮字）先落下去，否则它正好压在右下那颗标记上，等于没核到。
  await page.waitForTimeout(1600);
  const tileBox = await tile.boundingBox();
  await page.mouse.move(2, 2); // 移开指针，别让原生 tooltip 压在格子上
  if (tileBox) {
    const clip = { x: Math.max(0, tileBox.x - 26), y: Math.max(0, tileBox.y - 26), width: tileBox.width + 52, height: tileBox.height + 52 };
    await page.emulateMedia({ colorScheme: 'light' });
    await page.screenshot({ path: '.cache/screenshots/第三十七波/light-01-右下角标记grid那一格.png', clip });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: '.cache/screenshots/第三十七波/dark-01-右下角标记grid那一格.png', clip });
    await page.emulateMedia({ colorScheme: null });
  }
  // 整盘那张用来看多颗标记排起来的样子（这一局全场只有这一面旗，所以是满盘 + 一颗标记的构图）。
  await page.screenshot({ path: '.cache/screenshots/第三十七波/light-02-沙盘整盘.png' });
  await page.emulateMedia({ colorScheme: null });
  // 只在插了旗的格子上画：这一局全场只有这一面旗。
  await expect(page.locator('.board-banner-ring')).toHaveCount(1);
  await expect(page.locator('.board-banner-flag')).toHaveCount(1);
  // 格子上没有文字，所以图例里得有一句：外圈那圈颜色是什么意思、去哪确认。
  await page.locator('.board-legend summary').click();
  await expect(page.locator('.board-legend')).toContainText('外圈那一圈颜色＝这格上有人插了旗帜');
  await expect(page.locator('.board-legend i.legend-banner-ring')).toBeVisible();
  await page.locator('.board-legend summary').click();
  // 取景：34×34 的格子在「全图」下只有一二十像素，看不出这圈颜色读不读得清——先等演出播完（弹窗正压在棋盘中央），
  // 再按棋盘自带的「放大」两档，截那一格的 1:1 与整盘两张。
  mkdirSync('.cache/screenshots/第三十二波', { recursive: true });
  // 取景一律显式点方案（不用 `colorScheme: null`）：实测在开过弹窗之后再清覆盖，页面还停在纯深灰那一套，
  // 出来的「浅色」图其实是暗的。主题默认「跟随系统」，显式 light / dark 才是可复现的取景口径（FB-035）。
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  await page.emulateMedia({ colorScheme: 'light' });
  const zoomIn = page.getByRole('button', { name: '放大', exact: true });
  await zoomIn.click(); await zoomIn.click();
  await tile.screenshot({ path: '.cache/screenshots/第三十二波/light-01-插旗那格放大.png', scale: 'device' });
  await page.locator('.board-stage').screenshot({ path: '.cache/screenshots/第三十二波/light-03-整盘与图例.png' });
  // 纯深灰一套也要读得清：格子本体在两套主题下都是浅色面（theme-dark 没有覆盖 .panel-body 的填充），
  // 所以白垫圆 + 深描边的席位色旗两种主题都够——外圈颜色在深灰下仍是同一个席位色，不因主题换色。
  // 明细弹窗走 `showModal()`，开着它点不到图例，所以两边的棋盘取景都在开弹窗之前拍。
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(ring).toHaveAttribute('stroke', '#e98349');
  await tile.screenshot({ path: '.cache/screenshots/第三十二波/dark-01-插旗那格放大.png', scale: 'device' });
  await page.locator('.board-stage').screenshot({ path: '.cache/screenshots/第三十二波/dark-03-整盘与图例.png' });
  // 确认入口（真人只选这一条）：长按 / 右键格子 → 格子明细里那份清单。
  // 02:14 之后这一节从「插在这格上的旗帜」改成了「这格上的标记」，旗帜是里面第一组（并成一节按类型分组，
  // 是他当面选的口径；行里那三份信息——作品名、种类名、谁插的——一条都不能少）。
  await tile.click({ button: 'right' });
  const details = page.locator('.content-details');
  await expect(details).toBeVisible();
  const heading = details.getByRole('heading', { level: 3, name: '这格上的标记' });
  await expect(heading).toBeVisible();
  const row = details.locator('li').filter({ hasText: flag.name });
  await expect(row).toContainText('旗帜'); // 行首是类型名（与棋盘上那颗标记同名）
  await expect(row).toContainText('卡片'); // 行里的作品种类名走现成的 contentWorkLabel（与明细里「关联作品」那些行同一口径）
  await expect(row).toContainText('由 玩家 1 插上这格');
  await page.emulateMedia({ colorScheme: 'light' });
  // 弹窗整块的取景（不截全页：全页会连 backdrop 一起压暗，看不出弹窗自己的排版）。
  await details.screenshot({ path: '.cache/screenshots/第三十二波/light-02-格子明细列出这格的旗帜.png' });
  await details.screenshot({ path: '.cache/screenshots/第三十八波/light-01-格子明细的标记清单.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await details.screenshot({ path: '.cache/screenshots/第三十二波/dark-02-格子明细列出这格的旗帜.png' });
  await details.screenshot({ path: '.cache/screenshots/第三十八波/dark-01-格子明细的标记清单.png' });
  await page.emulateMedia({ colorScheme: 'light' });
  // 作品名走的是明细互链那条通道（与 FB-020 / FB-054 同一份 `open()`）：点了跳到那张卡的明细。
  await row.locator('a').click();
  await expect(details).toContainText('这面旗插在脚下那格');
  await expect(details.getByRole('button', { name: '返回上一项' })).toBeVisible();
  // 那份清单讲的是最初那格，跳到别的作品之后不该还挂在屏幕上。
  await expect(details.locator('header h2')).toContainText(flag.name);
  await expect(heading).toHaveCount(0);
  // 「返回上一项」回到格子明细，那一节照旧在（明细的返回与跳转不该把清单弄丢）。
  await details.getByRole('button', { name: '返回上一项' }).click();
  await expect(heading).toBeVisible();
  await expect(details.locator('header h2')).toContainText(`${panelId} ·`);
});
test('the workshop survives an unconfigured variable node and shows it in the generated text (FB-055)', async ({ page }) => {
  // 真人 2026-11-12 04:14 那一步：图里有个没选变量的「读取变量」节点，没保存也没测试，直接点卡片信息标签页 →
  // 整页空白；刷新后再点那条自动保存的草稿，还是空白。服务端保存会把这种图拦下（所以作品库存不进），
  // 能走到这一屏的只有本机 IndexedDB 里那份草稿——这里就按草稿这条路复现。
  const definition = {
    kind: 'card', id: 'fb55-card', name: '白屏回归卡片', author: '', revision: 1, description: '',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false,
    // 曾经编译通过、后来被改坏的图：脚本里留着那条 graph，预览就是拿着它去读现在没配好的节点。
    scripts: [{ event: 'onPlay', body: [{ op: 'graph', graphId: 'fb55-graph', id: 'fb55-graph' }] }],
    effectGraph: {
      version: 2, variables: [], records: [],
      graphs: [{
        id: 'fb55-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay', inputs: [], outputs: [],
        nodes: [
          { id: 'fb55-entry', type: 'entry', position: { x: 60, y: 300 }, config: {}, values: {} },
          { id: 'fb55-heal', type: 'action:heal', position: { x: 380, y: 300 }, config: {}, values: { amount: 1 } },
          { id: 'fb55-read', type: 'variable', position: { x: 380, y: 520 }, config: { variableId: '' }, values: {} },
        ],
        edges: [
          { id: 'fb55-e1', source: 'fb55-entry', sourcePort: 'next', target: 'fb55-heal', targetPort: 'in', kind: 'exec' },
          { id: 'fb55-e2', source: 'fb55-entry', sourcePort: 'self', target: 'fb55-heal', targetPort: 'target', kind: 'data' },
          { id: 'fb55-e3', source: 'fb55-read', sourcePort: 'value', target: 'fb55-heal', targetPort: 'amount', kind: 'data' },
        ],
      }],
    },
  };
  await page.goto('/');
  await page.evaluate((draft) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('orange-forge-drafts', 1);
    open.onupgradeneeded = () => { open.result.createObjectStore('drafts', { keyPath: 'id' }); };
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction('drafts', 'readwrite');
      transaction.objectStore('drafts').put({ id: draft.id, definition: draft, updated: Date.now() });
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
    open.onerror = () => reject(open.error);
  }), definition);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '继续草稿 · 白屏回归卡片', exact: true }).click();
  // 「作品属性」正是默认标签页，那一屏要生成效果文本预览——修复前这里整片空白（React 19 把抛错的树全卸了）。
  await expect(page.locator('.property-form')).toBeVisible();
  await expect(page.locator('.error-boundary')).toHaveCount(0);
  await page.locator('.effect-text-preview summary').click();
  await expect(page.locator('.generated-effect')).toContainText('（变量未选择）');
  // 节点图那一侧本来就有兜底：节点上写提示、不进执行结算（这条顺带钉住「不是把校验放宽」）。
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.react-flow__node[data-id="fb55-read"]')).toContainText('请选择变量');
  await expect(page.getByLabel('对局日志，最新记录在前')).toHaveCount(0);
});
test('the workshop copies and deletes selected works together with their references intact', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const reserve = { kind: 'reserve', id: 'manage-reserve', name: '批量管理储备', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '', scripts: [] };
  const literal = { op: 'literal', value: 1 };
  const card = { kind: 'card', id: 'manage-card', name: '批量管理卡片', author: '', revision: 1, description: '[引用](reserve:manage-reserve)',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false,
    scripts: [{ event: 'onPlay', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: literal, layers: literal, reserveId: reserve.id }] }],
  };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '批量测试', definitions: [reserve, card] } });
  expect(saved.ok()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '管理作品' }).click();
  await page.getByPlaceholder('搜索作品').fill('批量管理');
  await page.getByRole('button', { name: '选择当前结果' }).click();
  await page.getByRole('button', { name: '复制所选' }).click();
  await expect(page.getByRole('heading', { name: '批量管理卡片 · 副本', exact: true })).toBeVisible();
  const library = await (await request.get('/api/library')).json();
  const cardCopy = library.definitions.find((definition: { name: string }) => definition.name === '批量管理卡片 · 副本');
  const reserveCopy = library.definitions.find((definition: { name: string }) => definition.name === '批量管理储备 · 副本');
  expect(cardCopy.scripts[0].body[0].reserveId).toBe(reserveCopy.id);
  expect(cardCopy.description).toContain(`(reserve:${reserveCopy.id})`);

  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '删除所选' }).click();
  await expect(page.getByRole('status')).toContainText('manage-reserve');
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '删除所选' }).click();
  await expect(page.getByRole('status')).toContainText('已删除 2 项作品');
  await expect(page.getByRole('heading', { name: card.name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: reserve.name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '批量管理储备 · 副本', exact: true })).toBeVisible();
});
test('the workshop saves standalone and inline reserve node documents', async ({ page, request }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新储备效果', exact: true }).click();
  await page.getByLabel('作品名称').fill('独立储备测试');
  await page.getByLabel('重复获得').selectOption('stack');
  await page.getByLabel('计时单位').selectOption({ label: '每回合消耗' });
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('新建图').selectOption('passive');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('储备测试卡');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('随卡储备测试');
  await page.getByLabel('计时单位').selectOption({ label: '每回合消耗' });
  await page.getByLabel('新建图').selectOption('turnStart');
  await page.getByLabel('节点页面').selectOption({ label: '卡片效果' });
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const card = library.definitions.find((d: {name: string}) => d.name === '储备测试卡');
  expect(library.definitions.find((d: {name: string}) => d.name === '独立储备测试').unit).toBe('eachTurn');
  expect(card.inlineReserves[0].unit).toBe('eachTurn');
  expect(card.inlineReserves[0].effectGraph.graphs.some((g: {hook: string}) => g.hook === 'turnStart')).toBe(true);
  expect(library.definitions.some((d: {name: string}) => d.name === '随卡储备测试')).toBe(false);
});
test('the workshop lets a character carry its own inline reserves (FB-054)', async ({ page, request }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称').fill('角色卡内储备测试');
  await page.getByRole('button', { name: /效果节点/ }).click();
  // FB-054：这块编辑器原本只在卡片下渲染。角色这边控件一份不加，只多一行「谁来授予」的说明。
  await expect(page.getByRole('button', { name: '新建卡内储备效果', exact: true })).toBeVisible();
  await expect(page.getByText(/角色的卡内储备只有这个角色自己能授予/)).toBeVisible();
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('随角色储备测试');
  await page.getByLabel('计时单位').selectOption('chapter');
  await page.getByLabel('新建图').selectOption('turnStart');
  // 「节点页面」第一项按作品种类写「角色效果」，卡片那边仍写「卡片效果」（selectOption 按 label 选不到就报错）。
  await page.getByLabel('节点页面').selectOption({ label: '角色效果' });
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const hero = library.definitions.find((d: {name: string}) => d.name === '角色卡内储备测试');
  expect(hero.kind).toBe('character');
  expect(hero.inlineReserves[0].unit).toBe('chapter');
  expect(hero.inlineReserves[0].effectGraph.graphs.some((g: {hook: string}) => g.hook === 'turnStart')).toBe(true);
  // 卡内储备随角色本体存，作品库不多出一项。
  expect(library.definitions.some((d: {name: string}) => d.name === '随角色储备测试')).toBe(false);
  // 只有卡片与角色有这个容器：地图的效果页仍然不该出现这块控件。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.getByRole('button', { name: '新建卡内储备效果', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
});
// FB-077（真人 2026-11-13 22:14：「去掉角色的『开局星星』的属性，对应功能要由房间设置以及角色效果来实现」）：
// 这一项现在只在野怪与 Boss 上留着，并且按他的说法改名「起始持有星星」；玩家角色那一行整个不出现。
// 旧包里玩家角色带着这条时怎么被丢掉、丢掉后仍然合法，钉在 tests/content.test.ts 与 graph.test.ts。
test('keeps the opening-stars attribute off player characters but on wild and boss (FB-077)', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  const attributes = page.locator('.character-attributes');
  // 新建默认是玩家角色：这一项连名字都不出现，旁边几项照旧在。
  await expect(attributes.getByText('起始持有星星', { exact: true })).toHaveCount(0);
  await expect(attributes.getByText('星星', { exact: true })).toHaveCount(0);
  await expect(attributes.locator('label').first()).toBeVisible();
  await page.getByLabel('角色用途').selectOption({ label: '野怪' });
  await expect(attributes.getByText('起始持有星星', { exact: true })).toBeVisible();
  // 名字旁那句去处说明挂在 label 的 title 上（NumberField 的 hint 就是这个通道），
  // 免得作者找不到真人席位那几颗星在哪设。
  const starField = attributes.locator('label').filter({ hasText: '起始持有星星' });
  await expect(starField).toHaveAttribute('title', /等待室「对局设置」里设/);
  await page.screenshot({ path: '.cache/screenshots/第三十五波/light-02-工坊角色属性-野怪.png', fullPage: true });
  await page.getByLabel('角色用途').selectOption({ label: '玩家角色' });
  await expect(attributes.getByText('起始持有星星', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: '.cache/screenshots/第三十五波/light-03-工坊角色属性-玩家角色.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第三十五波/dark-03-工坊角色属性-玩家角色.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
});
test('card details open reserve references in authored text, generated text and blocks', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const reserve = { kind: 'reserve', author: '', revision: 1, stacking: 'stack', unit: 'chapter', description: '', scripts: [] };
  const external = { ...reserve, id: 'link-external', name: '外部储备测试' };
  const internal = { ...reserve, id: 'link-internal', name: '卡内储备链接测试' };
  const literal = { op: 'literal', value: 1 };
  const card = { kind: 'card', id: 'link-card', name: '储备链接卡', author: '', revision: 1, description: '参阅[外部说明](reserve:link-external)。',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, inlineReserves: [internal],
    scripts: [{ event: 'onPlay', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: literal, layers: literal, reserveId: internal.id }] }],
  };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '链接测试', definitions: [external, card] } });
  expect(saved.ok()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await page.locator('.deck-row').filter({ hasText: card.name }).click({ button: 'right' });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('link', { name: '外部说明', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: external.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  // FB-068（真人 11-13 02:47）：这段效果文本挪到「关联作品」之后、「查看效果节点」之前，且默认折叠——
  // 先确认它收着（正文不在 DOM 里）、这段的小标题是明细里最后一个小标题（相关作品那两节都在它上面）、
  // 「查看效果节点」那颗按钮在它下面还看得见（折叠时也在），再点开。
  await expect(dialog.locator('.generated-effect')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '查看效果节点' })).toBeVisible();
  expect((await dialog.locator('h3').allInnerTexts()).at(-1)).toBe('节点生成的效果文本');
  await page.screenshot({ path: '.cache/screenshots/第三十一波/light-01-作品明细默认折叠.png', fullPage: true });
  await dialog.getByRole('button', { name: '展开效果文本' }).click();
  await expect(dialog.getByRole('button', { name: '收起效果文本' })).toBeVisible();
  await page.screenshot({ path: '.cache/screenshots/第三十一波/light-02-作品明细展开效果文本.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await dialog.getByRole('button', { name: '收起效果文本' }).click();
  await page.screenshot({ path: '.cache/screenshots/第三十一波/dark-01-作品明细默认折叠.png', fullPage: true });
  await dialog.getByRole('button', { name: '展开效果文本' }).click();
  await page.screenshot({ path: '.cache/screenshots/第三十一波/dark-02-作品明细展开效果文本.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  await dialog.locator('.generated-effect').getByRole('link', { name: internal.name }).click();
  await expect(dialog.getByRole('heading', { name: internal.name })).toBeVisible();
  // 跳到另一件作品之后回到折叠状态（与「查看效果节点」同一处理）。
  await expect(dialog.locator('.generated-effect')).toHaveCount(0);
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.getByRole('region', { name: '相关储备效果' }).getByRole('link', { name: external.name }).click();
  await expect(dialog.getByRole('heading', { name: external.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.getByRole('button', { name: '查看效果节点' }).click();
  await expect(dialog.getByLabel('只读能力节点图')).toBeVisible();
  await dialog.getByRole('region', { name: '相关储备效果' }).getByRole('link', { name: internal.name }).click();
  await expect(dialog.getByRole('heading', { name: internal.name })).toBeVisible();
});
test('card and character details cross-link hyper cards and referenced cards', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const base = { author: '', revision: 1, scripts: [] };
  const target = { ...base, kind: 'card', id: 'xlink-target', name: '关联目标卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false };
  const hyper = { ...base, kind: 'card', id: 'xlink-hyper', name: '关联Hyper卡', description: '必带[目标卡](card:xlink-target)。', cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: true };
  const owner = { ...base, kind: 'character', id: 'xlink-hero', name: '关联角色', description: '角色说明也要跳明细：[目标卡](card:xlink-target)。', role: 'player', hp: 5, handKeep: 3, atk: 0, def: 0, evd: 0, rec: 5, stars: 0, hyperId: 'xlink-hyper' };

  const giver = { ...base, kind: 'card', id: 'xlink-giver', name: '关联发放卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 3, hyper: false,
    scripts: [{ event: 'onPlay', body: [{ op: 'giveCard', target: { op: 'context', key: 'self' }, cardId: 'xlink-target' }] }] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '互链测试', definitions: [target, hyper, giver, owner] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  // Card effects referencing another card list it under related works.
  await page.locator('.deck-row').filter({ hasText: /^关联发放卡/ }).click({ button: 'right' });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: giver.name })).toBeVisible();
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: target.name }).click();
  await expect(dialog.getByRole('heading', { name: target.name })).toBeVisible();
  // Hyper cards link back to their owners, and characters link to their hyper card.
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByLabel('你的角色').selectOption(owner.id);
  await page.locator('.character-card-button').click();
  await expect(dialog.getByRole('heading', { name: owner.name })).toBeVisible();
  // The character details keep showing its author notes, now with working links of its own.
  await expect(dialog.locator('.description-text')).toContainText('角色说明也要跳明细');
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: hyper.name }).click();
  await expect(dialog.getByRole('heading', { name: hyper.name })).toBeVisible();
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: owner.name }).click();
  await expect(dialog.getByRole('heading', { name: owner.name })).toBeVisible();
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: hyper.name }).click();
  // Authored card markup in the description renders as a link into the referenced card.
  await dialog.locator('.description-text').getByRole('link', { name: '目标卡' }).click();
  await expect(dialog.getByRole('heading', { name: target.name })).toBeVisible();
});
test('every kind of work links to every other kind from its details', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const base = { author: '', revision: 1, scripts: [] };
  const target = { ...base, kind: 'card', id: 'allk-target', name: '全链目标卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false };
  const hyper = { ...base, kind: 'card', id: 'allk-hyper', name: '全链Hyper卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: true };
  const hero = { ...base, kind: 'character', id: 'allk-hero', name: '全链角色', role: 'player', hp: 5, handKeep: 3, atk: 0, def: 0, evd: 0, rec: 5, stars: 0, hyperId: 'allk-hyper',
    description: '参阅[目标卡](card:allk-target)、[野怪](character:seed-wild)与[地图](map:seed-orbit)。' };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '全类型互链', definitions: [target, hyper, hero] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await page.getByLabel('你的角色').selectOption(hero.id);
  await page.locator('.character-card-button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: hero.name })).toBeVisible();
  // A character's notes reach a card, another character and a map, each with a link back.
  await dialog.locator('.description-text').getByRole('link', { name: '目标卡' }).click();
  await expect(dialog.getByRole('heading', { name: target.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.locator('.description-text').getByRole('link', { name: '野怪' }).click();
  await expect(dialog.getByRole('heading', { name: '野怪' })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.locator('.description-text').getByRole('link', { name: '地图' }).click();
  await expect(dialog.getByRole('heading', { name: '环形地图' })).toBeVisible();
  // A map lists the works it pins by field alone: its wilds, Boss, mine and spore cards.
  const related = dialog.getByRole('region', { name: '关联作品' });
  await expect(related.getByRole('link', { name: '野怪' })).toBeVisible();
  await expect(related.getByRole('link', { name: 'Boss' })).toBeVisible();
  await related.getByRole('link', { name: 'Boss' }).click();
  await expect(dialog.getByRole('heading', { name: 'Boss' })).toBeVisible();
});
test('creating a local room refreshes an older client and retries once', async ({ page, request }) => {
  const { build } = await (await request.get('/api/config')).json();
  let servedStaleBuild = false;
  await page.route('**/assets/*.js', async route => {
    if (servedStaleBuild) return route.continue();
    const response = await route.fetch();
    const source = await response.text();
    if (!source.includes(build)) return route.fulfill({ response });
    servedStaleBuild = true;
    await route.fulfill({ response, headers: { ...response.headers(), 'cache-control': 'no-store' }, body: source.replaceAll(build, 'stale-client-build') });
  });

  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`build=${build}`));
  await expect(page.locator('.room-info-strip')).toBeVisible();
  await page.getByRole('button', { name: '离开房间', exact: true }).click();
});
test('a host can create a fresh room or explicitly resume a saved match', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await playPage(page);
  const create = page.getByRole('button', { name: '创建房间', exact: true });
  const start = page.getByRole('button', { name: '开始对局' });
  const resume = page.getByRole('button', { name: '继续房间', exact: true });
  const roomCode = page.locator('.room-info-strip strong');
  async function startMatch() {
    await fillDeck(page);
    await page.getByRole('button', { name: '我准备好了' }).click();
    await start.click();
    await expect(page.locator('.game-page')).toBeVisible();
    await expect(page.locator('.game-page .hand-cards')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.game-page .game-sidebar .match-log')).toBeInViewport();
  }

  await create.click();
  await expect(roomCode).toBeVisible();
  const oldCode = (await roomCode.innerText()).replace('房间码 ', '');
  await startMatch();
  await page.evaluate(() => {
    const suffix = 'ws://127.0.0.1:24666/room';
    const key = `forge-host-rooms:${suffix}`;
    const [{ token }] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(`forge-token:${suffix}`, token);
    localStorage.removeItem(key);
  });

  await playPage(page);
  await expect(resume).toBeVisible();
  await expect(page.getByLabel('已保存房间')).toHaveValue('');
  await expect(page.locator('.game-page')).toHaveCount(0);
  await create.click();
  await expect(roomCode).toBeVisible();
  const newCode = (await roomCode.innerText()).replace('房间码 ', '');
  expect(newCode).not.toBe(oldCode);
  await startMatch();
  await page.getByTitle('离开连接，CPU 接管席位').click();
  await page.getByLabel('已保存房间').selectOption('');
  await resume.click();
  await expect(page.locator('.game-page')).toBeVisible();
  await page.getByTitle('离开连接，CPU 接管席位').click();
  await expect(page.getByLabel('已保存房间').locator('option')).toHaveCount(2);
  await expect(page.getByLabel('已保存房间').locator('option').first()).toHaveAttribute('value', oldCode);
  await page.getByLabel('已保存房间').selectOption(newCode);
  await resume.click();
  await expect(page.locator('.game-page')).toBeVisible();

  // 清空已保存房间：列表与继续入口消失，服务端的两个房间也一并删除。
  await page.getByTitle('离开连接，CPU 接管席位').click();
  await expect(page.getByLabel('已保存房间').locator('option')).toHaveCount(2);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: /清空已保存房间/ }).click();
  await expect(page.getByRole('status')).toContainText('已保存房间已清空');
  await expect(page.getByLabel('已保存房间')).toHaveCount(0);
  await expect(resume).toHaveCount(0);
  await expect(create).toBeEnabled();
  const orphan = await (await browser.newContext()).newPage();
  await playPage(orphan);
  await orphan.getByLabel('房主地址').fill('127.0.0.1:24667');
  await orphan.getByLabel('房间码', { exact: true }).fill(newCode);
  await orphan.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(orphan.getByRole('status')).toContainText('房间不存在');
  await orphan.context().close();
});
test('home, node editor, simulation, draft recovery and persistent save work offline', async ({ page }) => {
  const title = `自动化节点测试-${Date.now()}`, errors: string[] = [], external: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => { if (!new URL(req.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/)) external.push(req.url()); });
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click(); await page.getByLabel('作品名称', { exact: true }).fill(title);
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  await page.getByRole('button', { name: '调试节点', exact: true }).click(); await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '关闭测试台' }).click();
  await editor.getByRole('button', { name: '自动布局', exact: true }).click();
  await expect(editor.getByRole('button', { name: '自动布局', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '节点指南', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '节点指南' })).toContainText('对象属性目录');
  await page.getByRole('button', { name: '关闭指南' }).click();
  await expect(page.getByText('草稿已自动保存', { exact: true })).toBeVisible();
  await page.reload(); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: `继续草稿 · ${title}`, exact: true }).click();
  await expect(page.getByLabel('作品名称', { exact: true })).toHaveValue(title);
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  mkdirSync('.cache/screenshots', { recursive: true }); await page.screenshot({ path: '.cache/screenshots/node-workshop.png', fullPage: true });
  await page.getByRole('button', { name: '保存作品', exact: true }).click(); await expect(page.getByRole('status')).toContainText('作品已保存');
  expect(errors).toEqual([]); expect(external).toEqual([]);
});
test('a draft can be inspected and played in an adjustable sandbox', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('沙盒恢复测试');
  const preview = page.getByRole('complementary', { name: '对局卡面预览' });
  await expect(preview.locator('.hand-card')).toContainText('沙盒恢复测试');
  await page.getByLabel('使用费用（星星）').fill('7');
  await page.getByLabel('作者说明').fill('预览实时更新');
  await expect(preview.locator('.hand-card')).toContainText('✦ 7');
  await expect(preview.locator('.hand-card')).toContainText('预览实时更新');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.getByLabel('HP', { exact: true }).fill('2');
  await page.getByRole('button', { name: '应用局面', exact: true }).click();

  const matchingCards = page.locator('.hand-card').filter({ hasText: '沙盒恢复测试' });
  const card = matchingCards.first();
  const copies = await matchingCards.count();
  await card.hover();
  await page.mouse.down();
  const details = page.getByRole('dialog');
  await expect(details).toBeVisible();
  await page.mouse.up();
  // FB-068（真人 11-13 02:47）：这段文本默认折叠了，先确认它收着、再点开读（这条顺带钉住「默认不摊开」）。
  await expect(details.locator('.generated-effect')).toHaveCount(0);
  await details.getByRole('button', { name: '展开效果文本' }).click();
  await expect(details).toContainText('治疗（目标单位：效果拥有者；数值：1）');
  await details.getByRole('button', { name: '查看效果节点' }).click();
  await expect(details.locator('.react-flow').first()).toBeVisible();
  await details.getByRole('button', { name: '关闭明细' }).click();
  await expect(card).toBeVisible();
  await expect(page.locator('.player-stats').first()).toContainText('2/5');
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.player-stats').first()).toContainText('2/5');
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(page.locator('.player-stats').first()).toContainText('3/5');
  await expect(matchingCards).toHaveCount(copies - 1);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('恢复了 1 HP');
  const used = log.getByRole('button', { name: '沙盒恢复测试', exact: true });
  await expect(used.locator('..')).toContainText('使用了');
  await used.click();
  // 从日志条目点开的是另一件作品的明细，文本段照样默认折叠（FB-068），先展开再读。
  await details.getByRole('button', { name: '展开效果文本' }).click();
  await expect(details).toContainText('治疗（目标单位：效果拥有者；数值：1）');
  await details.getByRole('button', { name: '关闭明细' }).click();

  const board = page.locator('.game-board');
  const focused = await board.getAttribute('viewBox');
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect(board).not.toHaveAttribute('viewBox', focused!);
  // FB-086（真人 2026-11-20 15:03：「选择“全图”时，镜头默认装下整个地图，且不能进行移动」）：
  // 「全图」不再是一次性取景，而是一颗会把镜头钉住的开关——点下去装下整张地图，此后拖不动、
  // 滚轮缩放也不动（放大/缩小那两颗当场变灰），直到再点一次或点「当前玩家」。
  const overview = page.getByRole('button', { name: '全图', exact: true });
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  const full = await board.getAttribute('viewBox');
  await expect(page.getByRole('button', { name: '放大', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '缩小', exact: true })).toBeDisabled();
  const rect = (await board.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 + 50, rect.y + rect.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect(board).toHaveAttribute('viewBox', full!);
  await page.mouse.wheel(0, -240);
  await expect(board).toHaveAttribute('viewBox', full!);
  await expect(details).toHaveCount(0);
  // 退出这颗开关：缩放那两颗恢复可用，退出之后仍能自己取景（回到当前玩家那一段由
  // tests/e2e/presentation.spec.ts 的 FB-086 那条按镜头落点钉死）。
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: '放大', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect(board).not.toHaveAttribute('viewBox', full!);
  await page.locator('.board-panel').first().click({ button: 'right' });
  await expect(details).toContainText('地图级事件');
  await details.getByRole('button', { name: '关闭明细' }).click();
  await page.locator('.player-status').first().click({ button: 'right' });
  await expect(details).toContainText('HP 5');
});

test('the left menu collapses to an icon rail and hands the freed width to the page (FB-085)', async ({ page }) => {
  // 真人 2026-11-20 14:58 提的这条要的是「屏幕其余元素的排版别被挤乱」，所以这里钉的不是按钮本身，
  // 而是收起来之后的三件事：内容区把让出来的宽度全接住（不是留一条空档）、导航只剩图标但还能点、
  // 底部那颗深色模式开关在图标条里仍然点得着。当面定的口径是不写本机存储，最后一并钉住。
  await page.goto('/');
  const shell = page.locator('.app-shell');
  const collapse = page.getByRole('button', { name: '收起左侧菜单', exact: true });
  const expand = page.getByRole('button', { name: '展开左侧菜单', exact: true });
  const sidebarWidth = async () => (await page.locator('.sidebar').boundingBox())!.width;
  const contentWidth = async () => (await page.locator('.main-content').boundingBox())!.width;
  const home = page.getByRole('button', { name: '概览', exact: true });
  const wide = await sidebarWidth();
  const pageWide = await contentWidth();
  expect(wide).toBeGreaterThan(200);
  await collapse.click();
  await expect(shell).toHaveClass(/nav-collapsed/);
  // 收起来那一档与窄屏 ≤900px 的自动图标栏是同一套尺寸（styles.css 的 .app-shell.nav-collapsed .sidebar）。
  expect(await sidebarWidth()).toBeLessThanOrEqual(80);
  expect(await contentWidth()).toBeGreaterThan(pageWide);
  // 图标条上仍能导航：文字藏了、图标还在、可访问名没丢（读屏与点选都不受影响）。
  await expect(home.locator('span')).toBeHidden();
  await expect(home.locator('svg')).toBeVisible();
  await expect(page.locator('.sidebar-footer')).toBeVisible();
  await expect(page.locator('.sidebar-footer .theme-toggle svg')).toBeVisible();
  // 骑缝那颗钮没跑到屏幕外（它一半在侧栏内一半在外）。按类名取：可访问名跟着状态翻，别拿名字定位它自己。
  const knob = (await page.locator('.sidebar-collapse').boundingBox())!;
  expect(knob.x).toBeGreaterThan(0);
  // 那颗钮只有一个，名字跟着状态翻（收起 ⇄ 展开），读屏不会同时报两条。
  await expect(page.getByRole('button', { name: '收起左侧菜单', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await expect(page.getByRole('button', { name: '新角色', exact: true })).toBeVisible();
  await home.click();
  await expect(page.locator('h1')).toHaveText('Orange Custom');
  // 再点一次展开，尺寸回到从前那一档。
  await expand.click();
  await expect(shell).not.toHaveClass(/nav-collapsed/);
  expect(await sidebarWidth()).toBe(wide);
  expect(await contentWidth()).toBe(pageWide);
  // 不跨刷新记忆（与「动画效果」「音乐开关」那两条记 localStorage 的口味不同，是他当面选的）。
  await collapse.click();
  await expect(shell).toHaveClass(/nav-collapsed/);
  await page.reload();
  await expect(page.locator('.app-shell')).not.toHaveClass(/nav-collapsed/);
  // 窄屏本来就是图标栏，那颗按钮不该再多占一处（≤900px 那条媒体查询把它藏了）。
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(collapse).toBeHidden();
  await expect(page.locator('.nav-item').first().locator('span')).toBeHidden();
});
test('unsaved character and map drafts open in the shared sandbox', async ({ page }) => {
  await page.goto('/');
  const workshop = page.getByRole('button', { name: '内容工坊', exact: true });
  await workshop.click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称').fill('自制战斗对手');
  await expect(page.getByRole('spinbutton', { name: '手牌上限', exact: true })).toHaveValue('3');
  await page.getByLabel('角色用途').selectOption('wild');
  const attack = page.getByRole('spinbutton', { name: '攻击', exact: true });
  const positiveAttack = page.getByRole('checkbox', { name: '攻击∞' });
  const negativeAttack = page.getByRole('checkbox', { name: '攻击−∞' });
  await positiveAttack.check();
  await expect(attack).toBeDisabled();
  await negativeAttack.check();
  await expect(positiveAttack).not.toBeChecked();
  await negativeAttack.uncheck();
  await expect(attack).toBeEnabled();
  await positiveAttack.check();
  await page.getByRole('checkbox', { name: '闪避−∞' }).check();
  await expect(page.getByRole('complementary', { name: '角色卡面预览' })).toContainText('自制战斗对手');
  await expect(page.getByRole('complementary', { name: '角色卡面预览' })).toContainText('ATK ∞');
  await expect(page.getByRole('complementary', { name: '角色卡面预览' })).toContainText('EVD −∞');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.battle-window')).toContainText('自制战斗对手');
  await page.locator('.battle-window').getByRole('button', { name: '自制战斗对手' }).click();
  await expect(page.getByRole('dialog').locator('.character-card')).toContainText('自制战斗对手');
  await page.getByRole('button', { name: '关闭明细' }).click();
  await page.locator('.sandbox-header').getByRole('button', { name: '返回编辑', exact: true }).click();
  await expect(page.getByLabel('作品名称')).toHaveValue('自制战斗对手');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  await page.getByRole('button', { name: '地图设置', exact: true }).click();
  await page.getByLabel('作品名称').fill('自制沙盒棋盘');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.game-board')).toHaveAttribute('aria-label', '自制沙盒棋盘棋盘');
  await page.getByLabel('席位数').selectOption('8');
  await page.getByRole('button', { name: '应用局面', exact: true }).click();
  await expect(page.locator('.player-status')).toHaveCount(8);
});
test('two players connect, synchronize custom content, start and reconnect', async ({ browser }) => {
  const hostContext = await browser.newContext(); const guestContext = await browser.newContext();
  const host = await hostContext.newPage();const guest = await guestContext.newPage();
  await playPage(host);await host.getByLabel('玩家昵称').fill('房主旅人');await host.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(host.locator('.room-info-strip')).toBeVisible();
  const code = (await host.locator('.room-info-strip strong').textContent())!.replace('房间码 ', '').trim();
  await playPage(guest);await guest.getByLabel('玩家昵称').fill('朋友旅人');await guest.getByLabel('房主地址').fill('127.0.0.1:24667');await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(guest.locator('.room-info-strip')).toBeVisible();await expect(host.locator('.seat-row').filter({ hasText: '朋友旅人' })).toBeVisible();
  const title = `朋友的自制卡-${Date.now()}`;
  await guest.getByRole('button', { name: '内容工坊', exact: true }).click();await guest.getByRole('button', { name: '新卡片', exact: true }).click();await guest.getByLabel('作品名称', { exact: true }).fill(title);await guest.getByRole('button', { name: '保存作品', exact: true }).click();await expect(guest.getByRole('status')).toContainText('作品已保存');
  await guest.getByRole('button', { name: '开始游戏', exact: true }).click();
  // FB-047：参与者不再一键甩整库，而是挑着提交；房主在提案里挑一件「加入本局房间」。
  await expect(guest.getByRole('heading', { name: '提交作品给房间' })).toBeVisible();
  await expect(host.getByRole('heading', { name: '内容提案' })).toBeVisible();
  await expect(host.getByRole('heading', { name: '房间作品' })).toBeVisible();
  await guest.getByRole('button', { name: '选择作品提交…', exact: true }).click();
  const sharePicker = guest.getByRole('dialog', { name: '选择要提交给房间的作品' });
  await expect(sharePicker).toBeVisible();
  await sharePicker.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await sharePicker.getByPlaceholder('搜索名称、作者或 ID').fill(title);
  await sharePicker.getByRole('checkbox', { name: `导入 ${title}` }).check();
  await guest.getByRole('button', { name: /^提交所选（\d+ 项）$/ }).click();
  await expect(guest.getByRole('status')).toContainText('已提交');
  await expect(host.locator('.room-proposal').filter({ hasText: '朋友旅人' })).toBeVisible();
  await host.locator('.room-proposal').filter({ hasText: '朋友旅人' }).getByRole('button', { name: '挑选加入房间…', exact: true }).click();
  const hostPicker = host.getByRole('dialog', { name: '把这份提案的作品加入本局房间' });
  await expect(hostPicker).toBeVisible();
  // 这份提案只有一件作品，勾上它再接纳。
  await hostPicker.getByRole('checkbox', { name: `导入 ${title}` }).check();
  await host.getByRole('button', { name: /^加入本局房间（\d+ 项）$/ }).click();
  await expect(host.getByRole('status')).toContainText('已加入本局房间');
  await expect(host.locator('.deck-row').filter({ hasText: title })).toBeVisible();
  // FB-028：席位进门不再预填卡组，玩家自己构筑满 10 张才能准备；构筑错了有一键「清空卡组」。
  await expect(host.locator('.deck-heading')).toContainText('0 / 10 张');
  await expect(host.getByRole('button', { name: '清空卡组' })).toHaveCount(0);
  await host.getByRole('button', { name: /增加/ }).first().click();
  await expect(host.getByRole('button', { name: '清空卡组' })).toBeVisible();
  await fillDeck(host);await fillDeck(guest);await host.getByRole('button', { name: '我准备好了', exact: true }).click();await guest.getByRole('button', { name: '我准备好了', exact: true }).click();await expect(host.getByRole('button', { name: /开始对局/ })).toBeEnabled();await host.getByRole('button', { name: /开始对局/ }).click();
  await expect(host.locator('.game-page')).toBeVisible();await expect(guest.locator('.game-page')).toBeVisible();
  await expect(host.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  await expect(guest.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  // FB-029：局内文字聊天——房主发一句，另一席位即时看到；自己的发言标出「你」。
  await host.locator('.chat-panel input[aria-label="聊天内容"]').fill('这局我用蓝图赢');
  await host.getByRole('button', { name: '发送', exact: true }).click();
  await expect(guest.locator('.chat-entry p')).toHaveText('这局我用蓝图赢');
  await expect(host.locator('.chat-entry').filter({ hasText: '这局我用蓝图赢' })).toContainText('你');
  await expect(host.locator('.player-status')).toHaveCount(4);await host.screenshot({ path: '.cache/screenshots/game.png', fullPage: true });
  const move = host.getByRole('button', { name: '掷骰前进', exact: true });if (await move.isVisible()) await move.click();
  await guest.reload();await guest.getByRole('button', { name: '开始游戏', exact: true }).click();
  await guest.getByLabel('房主地址').fill('127.0.0.1:24667');await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();await expect(guest.locator('.game-page')).toBeVisible();await expect(guest.locator('.hand-heading')).toContainText('你的手牌');
  await hostContext.close();await guestContext.close();
});
test('the live service accepts presentation reports instead of an invalid-format error (FB-015)', async ({ page }) => {
  // 客户端每前进一步都会回报 presented；FB-015 时这条消息不在 zod 白名单里，
  // 正式服务上一回报就弹「消息格式无效」。探针直连 /room 验证不再出现该错误。
  await page.goto('/');
  // 探针必须带与 dist 服务一致的构建标识（构建标识在打包时注入，不在源码常量里）。
  const build = readFileSync('dist/build-id.txt', 'utf8').trim();
  const errors = await page.evaluate(async ([protocol, rules, probeBuild]: [number, string, string]) => {
    const ws = new WebSocket(`ws://${location.host}/room`);
    const collected: string[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.onmessage = event => {
        const message = JSON.parse(String(event.data)) as { type: string; message?: string };
        if (message.type === 'error') collected.push(message.message ?? '');
        if (message.type === 'welcome') {
          ws.send(JSON.stringify({ type: 'presented', gameId: 'probe-game', revision: 1, seq: 1, watching: true }));
          setTimeout(resolve, 1500);
        }
      };
      ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', protocol, rules, build: probeBuild, name: '格式探针' }));
      setTimeout(() => { ws.close(); reject(new Error('welcome timeout')); }, 8000);
    });
    ws.close();
    return collected;
  }, [PROTOCOL_VERSION, RULE_VERSION, build] as [number, string, string]);
  expect(errors).not.toContain('消息格式无效');
});

test('kicks, spectating, the turn timer and the offline banner behave end to end (FB-005, FB-007, FB-008, FB-009)', async ({ browser }) => {
  const hostContext = await browser.newContext(); const host = await hostContext.newPage();
  await playPage(host); await host.getByLabel('玩家昵称').fill('房主旅人'); await host.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(host.locator('.room-info-strip')).toBeVisible();
  const code = (await host.locator('.room-info-strip strong').textContent())!.replace('房间码 ', '').trim();

  // FB-007：房主移出等待室的玩家，被移出的网页退回加入页并得到明确提示。
  const kickContext = await browser.newContext(); const kicked = await kickContext.newPage();
  await playPage(kicked); await kicked.getByLabel('玩家昵称').fill('被踢旅人'); await kicked.getByLabel('房主地址').fill('127.0.0.1:24667'); await kicked.getByLabel('房间码', { exact: true }).fill(code); await kicked.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(host.locator('.seat-row').filter({ hasText: '被踢旅人' })).toBeVisible();
  await host.getByRole('button', { name: '移出', exact: true }).click();
  await expect(host.locator('.seat-row').filter({ hasText: '被踢旅人' })).toHaveCount(0);
  await expect(kicked.locator('.connect-form')).toBeVisible();
  await expect(kicked.getByRole('status')).toContainText('你已被房主移出房间');
  await kickContext.close();

  // FB-009：房主设置思考限时，房间信息条即时同步。
  // 真人 2026-11-20 20:43「样式统一」之后这块不再有「标题在左」的 .turn-timer-setting 专属皮肤，
  // 思考限时与其他三项同一个格子，按 label 取词就能定位。
  await host.getByLabel('思考限时').selectOption('15');
  await expect(host.locator('.timer-chip')).toContainText('思考限时 15 秒');
  // FB-076（真人 2026-11-13 22:13：「新增一个用于设置的模块或弹窗，将这个设置移进去并新增以下的设置：
  // 开局星星数量、开局手卡数量、场景事件（覆盖地图的对应配置，默认和地图配置一样）」）：
  // 思考限时现在搬在等待室这块「对局设置」里，同一块还有那三项；改一项就发一条消息，服务端夹完广播回来。
  const settingsPanel = host.locator('.lobby-match-settings');
  await expect(settingsPanel.getByRole('heading', { name: '对局设置' })).toBeVisible();
  // 「样式统一」落到可核对的形状：四格等宽、同一行里顶边齐平，标题一律在控件上方，控件左边缘与格子左边缘
  // 齐平；皮肤不在这块另压一套，所以计算样式与旁边那块「地图」的下拉一字不差（全局那份 input / select）。
  const fields = settingsPanel.locator('.match-settings-fields .match-field');
  await expect(fields).toHaveCount(4);
  const fieldShape = await fields.evaluateAll(nodes => nodes.map(node => {
    const cell = node.getBoundingClientRect();
    const caption = node.querySelector('span')!.getBoundingClientRect();
    const control = node.querySelector('input, select')!;
    const box = control.getBoundingClientRect();
    const style = getComputedStyle(control);
    return {
      top: Math.round(cell.top), left: Math.round(cell.left), width: Math.round(cell.width),
      kind: control instanceof HTMLInputElement ? control.type : control.tagName.toLowerCase(),
      captionTop: Math.round(caption.top), controlTop: Math.round(box.top),
      controlLeft: Math.round(box.left), controlWidth: Math.round(box.width),
      font: style.fontSize, padding: style.padding,
    };
  }));
  const mapSkin = await host.locator('.lobby-map select').evaluate(node => {
    const style = getComputedStyle(node); return { font: style.fontSize, padding: style.padding };
  });
  expect(new Set(fieldShape.map(shape => shape.width)).size).toBe(1);
  // 这一栏的宽度排得下两列，四格因而是 2×2（再窄会自动收成一行，所以只钉「不超过两行」）。
  const fieldRows = [...new Set(fieldShape.map(shape => shape.top))];
  expect(fieldRows.length).toBeLessThanOrEqual(2);
  for (const top of fieldRows) {
    const row = fieldShape.filter(shape => shape.top === top);
    expect(new Set(row.map(shape => shape.captionTop)).size).toBe(1);
    expect(new Set(row.map(shape => shape.controlTop)).size).toBe(1);
  }
  // 复选框那一格本来就只有 18px 见方，只跟「标题在上、控件左边缘与格子左边缘齐平」这两条；
  // 皮肤那条只比对撑满整格的下拉与数字框（复选框的 width / height / padding 是它自己那一份）。
  const boxed = fieldShape.filter(shape => shape.kind !== 'checkbox');
  for (const shape of fieldShape) {
    expect(shape.controlLeft).toBe(shape.left);
    expect(shape.controlTop).toBeGreaterThan(shape.captionTop);
  }
  for (const shape of boxed) {
    expect(shape.controlWidth).toBe(shape.width);
    expect(shape.font).toBe(mapSkin.font);
    expect(shape.padding).toBe(mapSkin.padding);
  }
  // 真人 2026-11-20 20:43 第二条「内容量太多的设置（场景事件）改为可折叠（默认折叠）」：
  // 18 格复选网格默认收起，收起时点不到也看不见，那一行自己写明这一局发动几项、照不照地图。
  const eventBlock = settingsPanel.locator('.match-settings-events');
  const eventSummary = eventBlock.locator('> summary');
  await expect(eventSummary).toContainText('场地事件');
  await expect(eventSummary).toContainText('照地图 · 发动 2 项');
  await expect(eventBlock.locator('.field-event-picks')).toBeHidden();
  const startStars = settingsPanel.getByLabel('开局星星数量');
  const startHand = settingsPanel.getByLabel('开局手卡数量');
  await expect(startStars).toHaveValue('0');
  await expect(startHand).toHaveValue('3');
  await startStars.fill('4');
  await expect(startStars).toHaveValue('4');
  await startHand.fill('1');
  await expect(startHand).toHaveValue('1');
  // 数字越界不是拒收，而是夹到边界（0–999 星 / 0–10 张；星星那档的上限是真人 2026-11-14 00:03 从
  // 我自己定的 20 抬到 999 的），界面上看到的也是夹完那份。
  await startStars.fill('1200');
  await expect(startStars).toHaveValue('999');
  await startStars.fill('0');
  await startHand.fill('3');
  // 展开之后这 18 格才进得到达树：场地事件默认照着这张地图带的项画着（内置地图带两条：生命回复、
  // 劫富济贫），没覆盖过之前「与地图一致」那颗按钮点不动。
  await eventSummary.click();
  await expect(eventBlock.locator('.field-event-picks')).toBeVisible();
  const resetToMap = settingsPanel.getByRole('button', { name: '与地图一致' });
  await expect(resetToMap.locator('xpath=ancestor::details')).toHaveCount(1);
  await expect(resetToMap).toBeDisabled();
  await expect(settingsPanel.locator('.field-event-picks input:checked')).toHaveCount(2);
  // 勾掉一条地图带的项 → 覆盖建立起来，那颗按钮这才可点；点下去清掉覆盖、回到照地图。
  // 用 click 而不是 setChecked：这颗勾是受控的，新状态要等服务端夹完广播回来才落到 DOM，
  // setChecked 会在点击后立刻自查状态因而报错（e2e 当场踩到的）。
  await settingsPanel.locator('.field-event-picks input:checked').first().click();
  await expect(settingsPanel.locator('.field-event-picks input:checked')).toHaveCount(1);
  // 折回去那一行要跟着改口（不展开也得看得见这一局到底发动几项、有没有盖过地图）。
  await eventSummary.click();
  await expect(eventSummary).toContainText('已覆盖 · 发动 1 项');
  await expect(eventBlock.locator('.field-event-picks')).toBeHidden();
  await eventSummary.click();
  await expect(resetToMap).toBeEnabled();
  await resetToMap.click();
  await expect(settingsPanel.locator('.field-event-picks input:checked')).toHaveCount(2);
  await expect(resetToMap).toBeDisabled();
  await expect(eventSummary).toContainText('照地图 · 发动 2 项');
  // 非房主那边这组控件看得到但点不动（与选地图那块一个口径）；这条只在后来加入的席位上验，
  // 上面那位被移出的旅人已经不在了。
  const lateContext = await browser.newContext(); const late = await lateContext.newPage();
  await playPage(late); await late.getByLabel('玩家昵称').fill('后来的旅人'); await late.getByLabel('房主地址').fill('127.0.0.1:24667'); await late.getByLabel('房间码', { exact: true }).fill(code); await late.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(late.locator('.lobby-match-settings input[type=number]').first()).toBeDisabled();
  await expect(late.locator('.lobby-match-settings select').first()).toBeDisabled();
  // 这位用完就移出：下面那段开局流程要求每席都准备过，别把他的席位留下。
  await host.locator('.seat-row').filter({ hasText: '后来的旅人' }).getByRole('button', { name: '移出', exact: true }).click();
  await expect(host.locator('.seat-row').filter({ hasText: '后来的旅人' })).toHaveCount(0);
  await lateContext.close();
  // 实拍这块新面板（浅色 + 纯深灰），核对三行控件在 1440 宽下的排布与 18 项复选网格的列数。
  await host.screenshot({ path: '.cache/screenshots/第三十五波/light-01-等待室对局设置.png', fullPage: true });
  await host.emulateMedia({ colorScheme: 'dark' });
  await host.screenshot({ path: '.cache/screenshots/第三十五波/dark-01-等待室对局设置.png', fullPage: true });
  await host.emulateMedia({ colorScheme: null });
  // 2026-11-20 这几张只截面板本身（真人 20:43「样式统一」＋「场景事件默认折叠」）：折叠 / 展开 × 浅 / 深，
  // 核对四项控件是不是同一档皮肤、折叠那一行有没有写明「照地图 · 发动 2 项」。上面那段结束时是展开状态；
  // 浅底那两张得显式写 light——`colorScheme: null` 是「不覆盖」，会跟着这台系统的深浅色偏好走。
  await host.emulateMedia({ colorScheme: 'light' });
  await eventSummary.click();
  await settingsPanel.screenshot({ path: '.cache/screenshots/dev95-01-settings-collapsed-light.png' });
  await eventSummary.click();
  await settingsPanel.screenshot({ path: '.cache/screenshots/dev95-02-settings-expanded-light.png' });
  await host.emulateMedia({ colorScheme: 'dark' });
  await settingsPanel.screenshot({ path: '.cache/screenshots/dev95-03-settings-expanded-dark.png' });
  await eventSummary.click();
  await settingsPanel.screenshot({ path: '.cache/screenshots/dev95-04-settings-collapsed-dark.png' });
  // 手机那一档（390×844）：面板窄下来之后四项收成一行一格，场地事件仍旧折着。
  await host.setViewportSize({ width: 390, height: 844 });
  await settingsPanel.screenshot({ path: '.cache/screenshots/dev95-05-settings-collapsed-phone.png' });
  await eventSummary.click();
  await settingsPanel.screenshot({ path: '.cache/screenshots/dev95-06-settings-expanded-phone.png' });
  await host.setViewportSize({ width: 1440, height: 1100 });
  await host.emulateMedia({ colorScheme: null });

  // FB-008：浏览器不占席位也能进房；开局后自动进入只读观战。访客页走公网端口。
  const viewerContext = await browser.newContext(); const viewer = await viewerContext.newPage();
  await viewer.goto(`http://127.0.0.1:24667/join?room=${code}`);
  await viewer.getByLabel('玩家昵称').fill('云端观众');
  await viewer.getByRole('button', { name: '观战', exact: true }).click();
  await expect(viewer.locator('.spectator-flag')).toBeVisible();
  await expect(host.locator('.spectator-strip')).toContainText('云端观众');
  await fillDeck(host);
  await host.getByRole('button', { name: '我准备好了', exact: true }).click();
  await expect(host.getByRole('button', { name: /开始对局/ })).toBeEnabled();
  await host.getByRole('button', { name: /开始对局/ }).click();
  await expect(viewer.locator('.game-page')).toBeVisible();
  await expect(viewer.locator('.status-pill')).toContainText('观战中');
  await expect(viewer.locator('.hand-heading')).toHaveCount(0);
  await expect(viewer.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  // FB-009：待操作一方看到倒计时。
  await expect(host.locator('.turn-timer')).toContainText('剩');
  // FB-008：他人（CPU）回合里观战端也必须跟着刷新，而不是憋到轮到主视角才跳变。
  const hostMove = host.getByRole('button', { name: '掷骰前进', exact: true });
  await hostMove.click();
  const rollDice = host.getByRole('button', { name: '点击掷骰', exact: true });
  await rollDice.click();
  // Landing can generate another manual roll before the CPU turn starts.
  const nextTurn = viewer.locator('.turn-label strong');
  await expect.poll(async () => {
    if (await rollDice.isVisible()) await rollDice.click();
    return nextTurn.textContent();
  }, { timeout: 20_000 }).not.toBe('房主旅人');
  await expect(viewer.getByLabel('对局日志，最新记录在前')).toContainText('轮到');
  // FB-005：房主掉线后，观战端出现醒目的断线横幅（随后 CPU 代打）。
  await hostContext.close();
  await expect(viewer.locator('.offline-banner')).toContainText('房主旅人');
  await viewerContext.close();
});
test('a phone opens a room invite, builds from room content, plays and rejoins', async ({ browser, page: host, request }) => {
  await playPage(host);
  await host.getByRole('button', { name: '创建房间', exact: true }).click();
  const publicAddress = 'http://127.0.0.1:24667';
  await host.getByLabel('网页访问地址').fill(publicAddress);
  const invite = await host.getByLabel('网页邀请链接').inputValue();
  expect(invite).toMatch(/\/join\?room=[A-F0-9]{6}$/);
  expect((await request.get(`${publicAddress}/api/config`)).status()).toBe(404);
  expect((await request.post(`${publicAddress}/api/library`)).status()).toBe(405);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // HTTP on a LAN address lacks secure-context APIs that loopback normally provides.
  await context.addInitScript(() => {
    for (const key of ['subtle', 'randomUUID']) Object.defineProperty(crypto, key, { value: undefined });
  });
  const phone = await context.newPage();
  await phone.goto(invite);
  await expect(phone.getByLabel('房间码', { exact: true })).toHaveValue(new URL(invite).searchParams.get('room')!);
  await expect(phone.getByLabel('房主地址')).toHaveCount(0);
  await expect(phone.getByRole('button', { name: /内容工坊|创建房间/ })).toHaveCount(0);
  for (const desktopSocket of ['ws://127.0.0.1:24667/room', 'ws://127.0.0.1:24666/room']) {
    expect(await phone.evaluate(url => new Promise<boolean>(resolve => {
      const ws = new WebSocket(url);
      ws.onopen = () => { ws.close(); resolve(true); };
      ws.onerror = () => resolve(false);
    }), desktopSocket)).toBe(false);
  }
  await phone.getByLabel('玩家昵称').fill('手机访客');
  await phone.getByRole('button', { name: '加入房间', exact: true }).tap();
  await expect(host.locator('.seat-row').filter({ hasText: '手机访客' })).toBeVisible();
  // FB-047：手机访客页没有作品库，也没有任何分享入口（提案与房间作品两块都不给）。
  await expect(phone.getByRole('heading', { name: '内容提案' })).toHaveCount(0);
  await expect(phone.getByRole('heading', { name: '房间作品' })).toHaveCount(0);
  const cardTitle = `网页访客构筑测试-${Date.now()}`;
  await host.getByRole('button', { name: '内容工坊', exact: true }).click();
  await host.getByRole('button', { name: '新卡片', exact: true }).click();
  await host.getByLabel('作品名称').fill(cardTitle);
  await host.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(host.getByRole('status')).toContainText('作品已保存');
  await host.getByRole('button', { name: '开始游戏', exact: true }).click();
  // FB-047：房主没有「一键甩整库」的提交，但建房之后新作的作品要能挑几件提交给自己确认后再进本局。
  await expect(host.getByRole('button', { name: '提交本地工坊', exact: true })).toHaveCount(0);
  await host.getByRole('button', { name: '挑选作品提交…', exact: true }).click();
  const hostShare = host.getByRole('dialog', { name: '选择要提交给房间的作品' });
  await hostShare.getByPlaceholder('搜索名称、作者或 ID').fill(cardTitle);
  await hostShare.getByRole('checkbox', { name: `导入 ${cardTitle}` }).check();
  await host.getByRole('button', { name: /^提交所选（\d+ 项）$/ }).click();
  await expect(host.locator('.room-proposal').filter({ hasText: '你提交的' })).toBeVisible();
  // 自己的提案只给「加入本局房间」，不给「加入我的工坊」（再抄一遍会把自己的作品变只读）。
  const ownProposal = host.locator('.room-proposal').filter({ hasText: '你提交的' });
  await expect(ownProposal.getByRole('button', { name: '挑选加入工坊…', exact: true })).toHaveCount(0);
  await ownProposal.getByRole('button', { name: '挑选加入房间…', exact: true }).click();
  const ownAdopt = host.getByRole('dialog', { name: '把这份提案的作品加入本局房间' });
  await ownAdopt.getByPlaceholder('搜索名称、作者或 ID').fill(cardTitle);
  await ownAdopt.getByRole('checkbox', { name: `导入 ${cardTitle}` }).check();
  await host.getByRole('button', { name: /^加入本局房间（\d+ 项）$/ }).click();
  await expect(host.getByRole('status')).toContainText('已加入本局房间');
  await expect(phone.getByLabel(`增加${cardTitle}`)).toBeVisible();
  // FB-028：访客进门是空卡组（没有可减的卡），从房主接纳的新卡开始自己构筑满 10 张。
  await expect(phone.getByLabel('减少恢复', { exact: true })).toBeDisabled();
  await expect(phone.locator('.deck-heading')).toContainText('0 / 10 张');
  await phone.getByLabel(`增加${cardTitle}`).tap();
  await expect(phone.locator('.deck-heading')).toContainText('1 / 10 张');
  await fillDeck(phone);
  await expect(phone.locator('.deck-heading')).toContainText('10 / 10 张');
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  // FB-028：房主这侧同样是空卡组开局，先点满再准备。
  await fillDeck(host);
  await phone.getByRole('button', { name: '我准备好了' }).tap();
  await host.getByRole('button', { name: '我准备好了' }).click();
  await host.getByRole('button', { name: /开始对局/ }).click();
  await expect(phone.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  for (const client of [host, phone]) {
    await client.getByRole('switch', { name: '自动掷骰', exact: true }).check();
    await client.getByRole('button', { name: '动画效果：无' }).click();
  }
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect.poll(() => phone.evaluate(() => window.scrollY)).toBe(0);
  const hand = await phone.locator('.hand-section').boundingBox();
  const sidebar = await phone.locator('.game-sidebar').boundingBox();
  expect(hand!.y).toBeLessThan(sidebar!.y);
  mkdirSync('.cache/screenshots', { recursive: true });
  await phone.screenshot({ path: '.cache/screenshots/web-guest-game.png' });
  const phoneMove = phone.getByRole('button', { name: '掷骰前进', exact: true });
  const nextAction = '.action-options button:enabled, .hand-section:has(.hand-hint) .hand-card[aria-disabled="false"]';
  const hostAction = host.locator(nextAction).first();
  const phoneAction = phone.locator(nextAction).first();
  for (let actions = 0; actions < 24; actions++) {
    await expect.poll(async () => await phoneMove.isVisible() || await phoneAction.isVisible() || await hostAction.isVisible(), { timeout: 15000 }).toBe(true);
    if (await phoneMove.isVisible()) break;
    const action = await phoneAction.isVisible() ? phoneAction : hostAction;
    await action.evaluateAll(buttons => (buttons[0] as HTMLButtonElement | undefined)?.click());
  }
  await phoneMove.tap();
  await expect(phone.getByLabel('对局日志，最新记录在前')).toContainText(/手机访客.*移动/);
  // FB-078（真人 2026-11-13 22:15：「移动日志显示非常碎」）：一整次移动只有一条，写清起点、终点与格数；
  // 走一格那种「×× 移动至 p7」的行不再出现在日志里（棋盘上的一步步演出照旧，只是不进日志）。
  await expect(phone.getByLabel('对局日志，最新记录在前')).toContainText(/手机访客 从 p\d+ 移动到 p\d+（\d+ 格）/);
  await expect(phone.locator('.log-entry p').filter({ hasText: '移动至 p' })).toHaveCount(0);
  await phone.reload();
  await phone.getByRole('button', { name: '加入房间', exact: true }).tap();
  await expect(phone.locator('.game-page')).toBeVisible();
  await expect(phone.locator('.player-status').filter({ hasText: '手机访客' })).toHaveCount(1);
  await context.close();
});
test('map workspace clears, rebuilds and saves routes while preserving spawn seats', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('内容工坊').click();
  await button('新地图').click();
  const canvas = page.locator('.map-workspace-svg');
  const tile = (id: string) => canvas.locator('[data-panel="' + id + '"] .panel-body');
  const edge = (from: string, to: string) => canvas.locator('[data-from="' + from + '"][data-to="' + to + '"]');
  await expect(canvas.locator('[data-panel]')).toHaveCount(8);

  await tile('t1').click();
  await page.getByLabel('当前格子').fill('north-gate');
  await page.getByLabel('当前格子').press('Enter');
  await expect(edge('t8', 'north-gate')).toHaveCount(1);
  await tile('t2').click({ modifiers: ['Shift'] });
  await expect(canvas.locator('.map-tile.selected')).toHaveCount(2);
  const box = (await tile('north-gate').boundingBox())!;
  const original = await canvas.locator('.map-tile.selected').evaluateAll(items => items.map(item => item.getAttribute('transform')));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  const moved = await canvas.locator('.map-tile.selected').evaluateAll(items => items.map(item => item.getAttribute('transform')));
  expect(moved.every((point, index) => point !== original[index])).toBe(true);
  await button('撤销').click();
  expect(await canvas.locator('.map-tile.selected').evaluateAll(items => items.map(item => item.getAttribute('transform')))).toEqual(original);

  await button('清除所有连接线（3）').click();
  await expect(canvas.locator('[data-panel]')).toHaveCount(8);
  await expect(edge('t8', 'north-gate')).toHaveCount(0);
  await expect(edge('t4', 't5')).toHaveCount(1);
  await button('撤销').click();
  await expect(edge('t8', 'north-gate')).toHaveCount(1);
  await button('重做').click();
  await button('检查地图').click();
  await button('t8 没有出口').click();
  await expect(page.getByRole('combobox', { name: '起点', exact: true })).toHaveValue('t8');
  await button('适应整盘').click();
  await button('连续接线').click();
  await tile('north-gate').click();
  await tile('t2').click();
  await tile('t3').click();
  await expect(page.getByRole('combobox', { name: '起点', exact: true })).toHaveValue('t3');
  await expect(edge('t2', 't3')).toHaveCount(1);
  await button('固定起点').click();
  await tile('t5').click();
  await tile('t6').click();
  await expect(edge('t3', 't5')).toHaveCount(1);
  await expect(edge('t3', 't6')).toHaveCount(1);
  await button('撤销').click();
  await button('撤销').click();

  await button('在图上点选出生点').click();
  await expect(page.locator('.map-spawn-row select').first()).toHaveValue('north-gate');
  await page.getByLabel('出生点配置').selectOption('6');
  await expect(page.locator('.map-spawn-seat')).toHaveCount(6);
  await button('检查地图').click();
  await expect(page.getByText('路线与出生点检查通过。')).toBeVisible();
  const view = await canvas.getAttribute('viewBox');
  await button('对局沙盒').click();
  await expect(page.locator('.player-status')).toHaveCount(6);
  await page.locator('.sandbox-header').getByRole('button', { name: '返回编辑', exact: true }).click();
  await expect(canvas).toHaveAttribute('viewBox', view!);

  await button('地图设置').click();
  await page.getByLabel('作品名称').fill('新版路线棋盘');
  await button('保存作品').click();
  await expect(page.locator('.toast')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const saved = library.definitions.find((item: { name: string }) => item.name === '新版路线棋盘');
  expect(saved.panels.find((item: { id: string }) => item.id === 't8').exits).toEqual(['north-gate']);
  expect(saved.spawns['6']).toHaveLength(6);
  await button('返回作品库').click();
  await page.locator('.work-card').filter({ has: page.getByRole('heading', { name: '环形地图', exact: true }) }).click();
  await expect(canvas.locator('[data-panel]')).toHaveCount(48);
  await expect(edge('p47', 'p0')).toHaveCount(1);
  await expect(button('撤销')).toBeDisabled();
});

// FB-072（真人 2026-11-13 21:28 提「优化地图显示」：格子之间要分得开，带移动的格子别再和非移动版本同色同图标；
// 21:4x 当面选定四条）：18 类整套重配 ＋ 每格一圈同系深色衬环 / 只有那三对同名重复的在主图标右侧挂箭头 /
// 图例补全 18 类并读同一份色表。**23:5x 他复验时加了两条，这条用例跟着改口径**：①「再移动」改青色；
// ② 带移动的版本采用对应非移动版本的颜色（三对同色，区分只剩那两道箭头）。
// 配色彼此拉开多少由 `tests/panel-visuals.test.ts` 那 13 项钉死（ΔE 判据 + 那三对必须同色），
// 这条用例只钉界面上真的按那份表画出来了：奖励与奖励移动在画布上同色、箭头只挂在该挂的格子上
// 且整个在格子内、工坊画布与对局沙盒的图例都有 18 行且色块就是那一类格子的填充色。
test('map tiles share their move-variant twins by colour, only those three carry an arrow, and the legend lists all 18 kinds (FB-072)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('内容工坊').click();
  await button('新地图').click();
  const canvas = page.locator('.map-workspace-svg');
  // 8 格小起手的类型（shared/sample.ts 的 starterMap）：t1 奖励、t2 抽卡、t3 遭遇、t4 空白、t5 损失、t6 治疗、t7 奖励移动、t8 空白。
  await expect(canvas.locator('[data-panel]')).toHaveCount(8);
  const body = (id: string) => canvas.locator(`[data-panel="${id}"] .panel-body`);
  const fillOf = async (id: string) => (await body(id).getAttribute('fill'))!;
  const bonus = await fillOf('t1'), moveBonus = await fillOf('t7');
  expect(bonus).toMatch(/^#[0-9a-f]{6}$/);
  // ① 真人 2026-11-13 23:5x 复验时加的要求：带移动的版本**采用对应非移动版本的颜色**
  // （原来我给那三对各配了近似色，他的读法相反——同一条血缘就该同色，区分交给箭头）。
  expect(moveBonus, '奖励移动应与奖励同色').toBe(bonus);
  // ② 箭头只挂在那三对身上；主图标仍然是 ✦（血缘留着，同色之后全靠这两道箭头）。
  await expect(canvas.locator('[data-panel="t7"] .panel-move-arrow')).toHaveCount(1);
  for (const plain of ['t1', 't2', 't3', 't4', 't5', 't6', 't8']) {
    await expect(canvas.locator(`[data-panel="${plain}"] .panel-move-arrow`)).toHaveCount(0);
  }
  expect(await canvas.locator('[data-panel="t7"] .map-tile-symbol').textContent()).toBe('✦');
  // ③ 那两道箭头整个落在格子内，不压到 FB-071 那行格子 ID（ID 已从 y=15 挪到 y=13，避让这一圈的衬环）。
  const arrow = await canvas.locator('[data-panel="t7"] .panel-move-arrow').boundingBox();
  const tileBox = await body('t7').boundingBox();
  expect(arrow && tileBox).toBeTruthy();
  expect(arrow!.x).toBeGreaterThan(tileBox!.x);
  expect(arrow!.x + arrow!.width).toBeLessThanOrEqual(tileBox!.x + tileBox!.width + 0.5);
  expect(arrow!.y).toBeGreaterThanOrEqual(tileBox!.y);
  expect(arrow!.y + arrow!.height).toBeLessThanOrEqual(tileBox!.y + tileBox!.height + 0.5);
  const idText = await canvas.locator('[data-panel="t7"] .map-tile-id').boundingBox();
  // 箭头排在格子 ID 上方，两边不叠在一起（ID 已从 y=15 挪到 y=13 让位给衬环）。
  const collide = idText!.y < arrow!.y + arrow!.height && arrow!.y < idText!.y + idText!.height
    && idText!.x < arrow!.x + arrow!.width && arrow!.x < idText!.x + idText!.width;
  expect(collide, '箭头压到了格子 ID').toBe(false);
  // ④ 一张图上出现的类型彼此不同色（t4 与 t8 同为「空白」，t1 奖励与 t7 奖励移动现在同色，
  // 所以 8 格里是 6 种填充色——这一条跟着 23:5x 那条要求一起改，不是色表退步）。
  const fills = await Promise.all(['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'].map(fillOf));
  expect(new Set(fills).size).toBe(6);
  // ⑤ 每格都多了一圈同系深色衬环：颜色既不是填充色也不是原来的白边。
  const ring = await canvas.locator('[data-panel="t1"] .panel-tint-ring').getAttribute('stroke');
  expect(ring, '格子里那圈同系深色衬环没画出来').toBeTruthy();
  expect(ring).not.toBe(bonus);
  expect(ring).not.toBe('#ffffff');

  // 取景①（还在工坊画布上）：那一格的 1:1 与整块画布，浅色 / 纯深灰各一张。主题一律显式点方案
  // （FB-035 那条口径：默认「跟随系统」，清掉覆盖不一定回到浅色）。先「适应整盘」再放大两档，
  // 这样那一格够大，能看出箭头与衬环读不读得清。
  mkdirSync('.cache/screenshots/第三十四波', { recursive: true });
  const tileNode = canvas.locator('[data-panel="t7"]');
  const workspaceShot = (name: string) => page.locator('.map-workspace').screenshot({ path: `.cache/screenshots/第三十四波/${name}.png` });
  await button('适应整盘').click();
  await button('放大').click(); await button('放大').click();
  await page.emulateMedia({ colorScheme: 'light' });
  await workspaceShot('light-03-地图工作区整块');
  await tileNode.screenshot({ path: '.cache/screenshots/第三十四波/light-01-奖励移动那一格.png', scale: 'device' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await workspaceShot('dark-03-地图工作区整块');
  await tileNode.screenshot({ path: '.cache/screenshots/第三十四波/dark-01-奖励移动那一格.png', scale: 'device' });

  // ⑥ 图例补全 18 类，且色块读的就是上面那份色表（改前是 Play.tsx 里硬码的六种）。
  await page.emulateMedia({ colorScheme: 'light' });
  await button('对局沙盒').click();
  // 8 格小起手默认按 4 席开沙盒（FB-071 那条口径：起手里 4–8 席出生点都填好，沙盒取默认档）。
  await expect(page.locator('.player-status')).toHaveCount(4);
  await page.locator('.board-legend summary').click();
  const legend = page.locator('.board-legend');
  await expect(legend.locator('.board-legend-tile')).toHaveCount(18);
  await expect(legend).toContainText('✦» 奖励移动');
  await expect(legend).toContainText('◎» 传送移动');
  await expect(legend).toContainText('−» 损失移动');
  await expect(legend).toContainText('图标带 » ＝这格还会让你再移动一段');
  await expect(legend).toContainText('家园格在对局里填的是那位玩家的席位色');
  // 图例那一行的色块＝这类格子在棋盘上的填充色（奖励移动与奖励同色，#f5d34e = rgb(245,211,78)），
  // 外框＝那一圈衬环色。
  const swatch = legend.locator('.board-legend-tile').filter({ hasText: '奖励移动' }).locator('i');
  await expect(swatch).toHaveCSS('background-color', 'rgb(245, 211, 78)');
  expect(await swatch.evaluate(element => getComputedStyle(element).borderTopColor)).not.toBe(await swatch.evaluate(element => getComputedStyle(element).backgroundColor));
  // FB-069 那句旗帜说明还在（图例扩到 18 行也不能把它挤掉）。
  await expect(legend).toContainText('外圈那一圈颜色＝这格上有人插了旗帜');

  // 取景②：沙盒整盘两张（图例开着），浅色与纯深灰。沙盒里 t7 已是 1 号席位的家园格，格子面填的是
  // 那位玩家的席位色（FB-072 备案 C：认席位比认「家园」这个类型有用），衬环按席位色现推、箭头照挂。
  const stage = page.locator('.board-stage');
  await page.emulateMedia({ colorScheme: 'light' });
  await stage.screenshot({ path: '.cache/screenshots/第三十四波/light-02-沙盒整盘与图例.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await stage.screenshot({ path: '.cache/screenshots/第三十四波/dark-02-沙盒整盘与图例.png' });
  await page.emulateMedia({ colorScheme: 'light' });
});

test('map layout controls constrain editing and persist the title position into the sandbox', async ({ page, request }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('内容工坊').click();
  await button('新地图').click();
  await button('地图设置').click();
  const canvas = page.locator('.map-workspace-svg');
  const frame = canvas.locator('.map-placement-bounds');
  const preview = canvas.locator('.board-center');
  const clickPoint = async (x: number, y: number, click = true) => {
    const point = await canvas.evaluate((element: SVGSVGElement, position) => {
      const pixel = new DOMPoint(position.x, position.y).matrixTransform(element.getScreenCTM()!);
      return { x: pixel.x, y: pixel.y };
    }, { x, y });
    if (click) await page.mouse.click(point.x, point.y);
    return point;
  };
  await button('适应整盘').click();
  await expect(preview).toHaveAttribute('transform', 'translate(450,380)');
  // FB-075（真人 2026-11-13 22:10：「在地图中显示地图名和卡组数的面板处增加地图的场景事件的显示」）：
  // 中央圆盘下面写明这张地图带了哪些场地事件，作者在「地图设置」里挪标题位置时顺手就看得见。
  // 8 格小起手带的是「再生」与「慈善」（shared/sample.ts 的 starterMap）。界面里这项一直叫场地事件。
  await expect(preview).toContainText('场地事件');
  await expect(preview).toContainText('再生');
  await expect(preview).toContainText('慈善');
  await page.getByLabel('左边界 X').fill('400');
  await button('应用边界').click();
  await expect(page.locator('.map-edit-notice')).toContainText('在边界外');
  await expect(frame).toHaveAttribute('x', '0');
  for (const [label, value] of [['左边界 X', '300'], ['上边界 Y', '220'], ['右边界 X', '600'], ['下边界 Y', '540']]) {
    await page.getByLabel(label).fill(value);
  }
  await button('应用边界').click();
  await expect(frame).toHaveAttribute('x', '300');
  await button('适应整盘').click();
  await page.getByLabel('网格吸附').uncheck();
  await button('在图上放置标题').click();
  await clickPoint(680, 380);
  await expect(preview).toHaveAttribute('transform', 'translate(680,380)');
  await button('恢复自动居中').click();
  await expect(preview).toHaveAttribute('transform', 'translate(450,380)');
  await button('撤销').click();
  await expect(preview).toHaveAttribute('transform', 'translate(680,380)');
  await button('添加格子').click();
  await clickPoint(640, 380);
  await expect(canvas.locator('[data-panel]')).toHaveCount(8);
  await clickPoint(500, 380);
  await expect(canvas.locator('[data-panel]')).toHaveCount(9);
  await button('撤销').click();
  await button('选择 / 拖动').click();
  const from = await clickPoint(450, 230, false);
  const to = await clickPoint(450, 185, false);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(canvas.locator('[data-panel="t1"]')).toHaveAttribute('transform', 'translate(450 220)');
  await button('地图设置').click();
  await page.getByLabel('作品名称').fill('自定义棋盘布局');
  await button('保存作品').click();
  await expect(page.locator('.toast')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const saved = library.definitions.find((item: { name: string }) => item.name === '自定义棋盘布局');
  expect(saved.titlePosition).toEqual({ x: 680, y: 380 });
  expect(saved.placementBounds).toEqual({ left: 300, top: 220, right: 600, bottom: 540 });
  await button('对局沙盒').click();
  const title = page.locator('.game-board .board-center');
  await expect(title).toHaveAttribute('transform', 'translate(680,380)');
  await expect(title.locator('.map-center-sub')).toContainText(/牌堆.*\d+/);
});

test('small-screen navigation and map editor are usable', async ({ page }) => {
  await page.setViewportSize({ width: 750, height: 1050 });
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  const canvas = page.locator('.map-workspace-svg');
  await page.getByRole('button', { name: '添加格子', exact: true }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(canvas.locator('[data-panel]')).toHaveCount(9);
  await page.getByRole('button', { name: '选择 / 拖动', exact: true }).click();
  await expect(page.getByLabel('当前格子')).toHaveValue(/^tile-/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(750);
});

test('the night mode switch restyles the shell and survives reloads (FB-010)', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const lightShell = await page.locator('.workshop-page').evaluate(node => getComputedStyle(node).color);
  await page.getByRole('button', { name: '黑夜模式', exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.workshop-page')).not.toHaveCSS('color', lightShell);
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: '浅色模式', exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
});
// FB-040 原作者保护：作品密码只在设置里，导出时写成校验值；导入时密码正确才可编辑，
// 不知道密码可以只读导入（能删能用，但不能编辑 / 复制 / 导出），之后拿正确密码再导入即可解锁。
test('an encrypted export can be re-imported editable with the password or read-only without it (FB-040)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByLabel('作品密码').fill('作者口令-42');
  await page.getByRole('button', { name: '保存作品密码', exact: true }).click();
  await expect(page.locator('.settings-passphrase-state')).toContainText('已设置');

  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const titled = `受保护作品-${Date.now()}`;
  await page.getByLabel('作品名称', { exact: true }).fill(titled);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  // 把导出范围限定在这一件作品：搜索 → 勾「加密导出」→ 管理里选择当前结果 → 导出所选。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill(titled);
  await page.getByRole('button', { name: '管理作品', exact: true }).click();
  await page.getByRole('button', { name: /选择当前结果/ }).click();
  // FB-040 返工：点导出后先弹窗问要不要加密，这里选「加密导出」。
  await page.getByRole('button', { name: '导出所选', exact: true }).click();
  const exportPanel = page.getByRole('dialog', { name: '导出方式' });
  await expect(exportPanel).toBeVisible();
  await expect(exportPanel.getByRole('button', { name: '加密导出', exact: true })).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await exportPanel.getByRole('button', { name: '加密导出', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('作品导出（1 项）-加密.ojpack');
  const stream = await download.createReadStream();
  const packed = Buffer.concat(await new Promise<Buffer[]>((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(chunks));
    stream.on('error', reject);
  }));

  const packInput = page.locator('input[accept*=".ojpack"]');
  // 导入这份包：密码错了会被拦下，不落库。
  await page.getByRole('button', { name: '退出管理', exact: true }).click();
  await packInput.setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/zip', buffer: packed });
  const panel = page.getByRole('dialog', { name: '内容包密码' });
  await expect(panel).toBeVisible();
  await panel.getByLabel('内容包密码').fill('不对的密码');
  await panel.getByRole('button', { name: '解锁并导入', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('密码不正确');
  // 不知道密码 → 只读导入：卡片带只读徽标，编辑页有说明、保存与复制都禁用。
  await panel.getByRole('button', { name: '只读导入', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('已只读导入');
  const card = page.locator('.work-card').filter({ hasText: titled });
  await expect(card.locator('.work-lock-badge')).toHaveText('只读');
  await card.click();
  await expect(page.getByText('这是只读导入的作品')).toBeVisible();
  await expect(page.getByRole('button', { name: '保存作品', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '复制', exact: true })).toBeDisabled();
  // 再用正确密码导入同一份 → 解除只读。
  await page.getByRole('button', { name: '返回作品库', exact: true }).first().click();
  await packInput.setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/zip', buffer: packed });
  await panel.getByLabel('内容包密码').fill('作者口令-42');
  await panel.getByRole('button', { name: '解锁并导入', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('密码正确，可编辑');
  await expect(page.locator('.work-card').filter({ hasText: titled }).locator('.work-lock-badge')).toHaveCount(0);
});

test('a connected node input can be dragged to reroute or delete its wire (FB-039)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const canvas = page.locator('.graph-canvas');
  const center = async (target: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
    const rect = await target.boundingBox();
    if (!rect) throw new Error('端点没有位置');
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  };
  // FB-039 返工：那颗圆环按真人意见不再画出来，输入端口那一整片（判定半径 14）都是操作区。
  // 这里按「离哪个端口最近」找出该拖哪一颗透明端点，并从端口偏右下的位置起手，
  // 验证不一定要正中端口也能拖起来。
  const anchorNear = async (handle: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
    const port = await center(handle);
    const anchors = canvas.locator('.react-flow__edgeupdater-target');
    // 端点是连线渲染完之后才挂上去的，先等到位再量距离；不等就会出现「一个都没找到」的偶发失败。
    await expect(anchors).toHaveCount(2, { timeout: 15_000 });
    let best: { x: number; y: number } | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0, count = await anchors.count(); i < count; i++) {
      const point = await center(anchors.nth(i));
      const distance = Math.hypot(point.x - port.x, point.y - port.y);
      if (distance < bestDistance) { bestDistance = distance; best = point; }
    }
    if (!best || bestDistance > 60) throw new Error(`离输入端口 ${Math.round(bestDistance)}px 内没有可拖的连线端点`);
    return best;
  };
  const heal = canvas.locator('.react-flow__node').filter({ hasText: '治疗' }).first();
  const execIn = heal.locator('.react-flow__handle[data-handleid="in"]');
  // 新建卡片的默认图是「入口 → 治疗」：两条连线都在，执行入口是可拖的已连接状态。
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
  await expect(execIn).toHaveClass(/port-linked/);
  // 1) 拖到画布空白处松手 → 这条执行连线被删掉
  const pane = await canvas.boundingBox();
  const start = await anchorNear(execIn);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(pane!.x + 30, pane!.y + 30, { steps: 14 });
  await page.mouse.up();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(1);
  await expect(execIn).not.toHaveClass(/port-linked/);
  // 2) 撤销把删掉的连线找回来
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
  await expect(execIn).toHaveClass(/port-linked/);
  // 3) 同一次拖动里改接：把「治疗」的执行入口挪到「造成伤害」的执行入口
  await page.getByLabel('搜索节点和属性').fill('造成伤害');
  await page.locator('.node-library').getByRole('button', { name: '造成伤害', exact: true }).first().click();
  const damage = canvas.locator('.react-flow__node').filter({ hasText: '造成伤害' }).first();
  await expect(damage).toBeVisible();
  // 新节点落在画布正中，可能压住旧节点，先自动布局把图整理开再拖端点。
  await page.getByRole('button', { name: /自动布局|布局中/ }).click();
  await expect(page.getByRole('button', { name: '自动布局' })).toHaveText('自动布局');
  const from = await anchorNear(execIn);
  const to = await center(damage.locator('.react-flow__handle[data-handleid="in"]'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(damage.locator('.react-flow__handle[data-handleid="in"]')).toHaveClass(/port-linked/);
  await expect(execIn).not.toHaveClass(/port-linked/);
  // 改接不是丢线：总数仍是两条（执行线换了落点，数据线没动）
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
});

test('the home page showcases one local work at random and opens it from there (FB-037)', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');   // 作品库是读进来的，读名字要等它稳定，否则随即会被换掉的随机作品干扰
  const showcase = page.locator('.home-showcase');
  await expect(showcase.getByRole('heading', { name: '随机作品' })).toBeVisible();
  // 卡片 / 角色显示卡面，地图显示整体外观：两种展示形态必须恰好有一种。
  await expect(showcase.locator('.home-showcase-art .card-art, .home-showcase-map .board-svg')).toHaveCount(1);
  const name = await showcase.locator('h3').innerText();
  await expect(showcase.locator('.home-showcase-copy p')).not.toBeEmpty();
  await showcase.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('dialog')).toContainText(name);
  await page.getByRole('button', { name: '关闭明细' }).click();
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(page.getByLabel('作品名称')).toHaveValue(name);
});

test('a work saves its flavor text and shows it in the live preview, showcase and details', async ({ page }) => {
  const name = '风味文本测试卡';
  const flavor = '夜风翻过了山。\n灯仍亮着。';
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  const field = page.getByRole('textbox', { name: '风味文本', exact: true });
  const preview = page.locator('.live-card-preview .flavor-text');
  await field.fill('   ');
  await expect(preview).toHaveCount(0);
  await field.fill(flavor);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('font-style', 'italic');
  await expect(preview).toHaveCSS('font-synthesis-style', 'auto');
  expect(await preview.textContent()).toBe(flavor);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.reload();
  const showcase = page.getByRole('region', { name: '随机作品' });
  await expect(showcase.getByRole('heading', { name })).toBeVisible();
  await expect(showcase.locator('.flavor-text')).toHaveText(flavor);
  await showcase.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('dialog').locator('.description-text + .flavor-text')).toHaveText(flavor);
  await page.getByRole('button', { name: '关闭明细' }).click();
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(field).toHaveValue(flavor);
  await field.fill('');
  await expect(preview).toHaveCount(0);
});

// 作品名「注音」：小字号排在作品名上方（日文中给汉字标读法那种样子），规则上没有任何含义。
// 显示位置只有作品明细的标题上方、工坊实时卡面预览、对局手牌「展开」档、等待室角色卡与首页随机作品
// （口径写在 src/shared/types.ts 的 ContentBase.nameRuby）。这条用例覆盖工坊这一侧的三处。
test('a work carries a name reading shown above its name, not as part of the rules', async ({ page }) => {
  const name = '注音测试卡';
  const ruby = 'ふりがな · テスト';
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  const field = page.getByRole('textbox', { name: '作品名注音', exact: true });
  const preview = page.locator('.live-card-preview .name-ruby');
  // 只填空格＝没有注音（工坊把那一行写成 undefined，所以旧作品的规范哈希不会因此改变）。
  await field.fill('   ');
  await expect(preview).toHaveCount(0);
  await field.fill(ruby);
  await expect(preview).toHaveText(ruby);
  await expect(preview).toHaveCSS('display', 'block');
  // 注音那颗排在名字前面、字号比名字小（另起一行靠 display:block，所以在名字上方）。
  const sizes = await page.locator('.live-card-preview .hand-card h3').evaluate(node => {
    const reading = node.querySelector('.name-ruby');
    return { name: parseFloat(getComputedStyle(node).fontSize), reading: reading ? parseFloat(getComputedStyle(reading).fontSize) : 0, first: node.firstElementChild === reading };
  });
  expect(sizes.first).toBe(true);
  expect(sizes.reading).toBeGreaterThan(0);
  expect(sizes.reading).toBeLessThan(sizes.name);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.reload();
  const showcase = page.getByRole('region', { name: '随机作品' });
  await expect(showcase.locator('.name-ruby')).toHaveText(ruby);
  await showcase.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('dialog').locator('h2 .name-ruby')).toHaveText(ruby);
  await page.getByRole('button', { name: '关闭明细' }).click();
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(field).toHaveValue(ruby);
  await field.fill('');
  await expect(preview).toHaveCount(0);
});

// 卡面上的标签（真人 2026-11-19 01:46：「位置放在卡图下方」）：工坊「作品属性」右侧那张实时卡面预览
// 跟着标签编辑器当场变，首页「随机作品」那张排在卡图正下方；超过四颗收成一颗「+N」（口径在 components/CardTags.tsx）。
test('a card face carries its own tags below the artwork', async ({ page }) => {
  const name = '卡面标签测试卡';
  const tags = ['近战', '范围', '突袭', '守护', '连击', '远击'];
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  const preview = page.locator('.live-card-preview .card-face-tags em');
  // 没打标签时那一列根本不渲染（不是排一颗空的胶囊）。
  await expect(page.locator('.live-card-preview .card-face-tags')).toHaveCount(0);
  for (const tag of tags) {
    await page.getByRole('button', { name: '添加标签', exact: true }).click();
    await page.getByLabel('新标签名称').fill(tag);
    await page.keyboard.press('Enter');
  }
  // 预览里只排前四颗，其余收成「+2」，停在上面看得见没排下的那两颗。
  await expect(preview).toHaveText(['#近战', '#范围', '#突袭', '#守护', '+2']);
  await expect(preview.last()).toHaveAttribute('title', '还有 2 个标签：#连击 #远击');
  // 标签在预览里落在卡图那条的下端，与手牌那一处同一排布。
  const previewBoxes = await page.locator('.live-card-preview .hand-card-media').evaluate(node => {
    const art = node.querySelector('.card-art')!.getBoundingClientRect();
    const strip = node.querySelector('.card-face-tags')!.getBoundingClientRect();
    return { artBottom: art.bottom, stripTop: strip.top, stripWidth: strip.width, artWidth: art.width };
  });
  expect(previewBoxes.stripTop).toBeGreaterThanOrEqual(previewBoxes.artBottom - 1);
  expect(previewBoxes.stripWidth).toBeLessThanOrEqual(previewBoxes.artWidth + 1);
  // 实拍两份（浅色与纯深灰）：窄竖条里标签一颗一行、长了打省略号，第五颗起是「+2」。
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.locator('.live-card-preview').screenshot({ path: '.cache/screenshots/dev74-workshop-preview-light.png' });
  await page.getByRole('button', { name: '黑夜模式' }).click();
  await page.locator('.live-card-preview').screenshot({ path: '.cache/screenshots/dev74-workshop-preview-dark.png' });
  // 侧栏那颗按钮的文字随配色变（切到深色后读「浅色模式」），所以第二下点的是这个名字。
  await page.getByRole('button', { name: '浅色模式' }).click();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.reload();
  const showcase = page.getByRole('region', { name: '随机作品' });
  const shown = showcase.locator('.home-showcase-art .card-face-tags em');
  await expect(shown).toHaveText(['#近战', '#范围', '#突袭', '#守护', '+2']);
  const showcaseBoxes = await showcase.locator('.home-showcase-art').evaluate(node => {
    const art = node.querySelector('.card-art')!.getBoundingClientRect();
    const strip = node.querySelector('.card-face-tags')!.getBoundingClientRect();
    return { artBottom: art.bottom, stripTop: strip.top };
  });
  expect(showcaseBoxes.stripTop).toBeGreaterThanOrEqual(showcaseBoxes.artBottom - 1);
  // 实拍：首页那张卡图宽（300px 一列），标签在图下方横排换行，第四颗之后仍是「+2」。
  await showcase.screenshot({ path: '.cache/screenshots/dev74-home-showcase.png' });
  // 存进去的还是那六颗标签本身：卡面这一列只是显示，不改数据（回到工坊仍是六颗）。
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(page.locator('.tag-editor-chip em')).toHaveText(tags.map(tag => `#${tag}`));
  // 真人选的是「只有卡片显示」：角色同样有这个字段，但角色卡面不排这一列。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('卡面标签角色对照');
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('近战');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#近战']);
  await expect(page.locator('.live-card-preview .character-card .card-face-tags')).toHaveCount(0);
});

test('work tags are added and removed one chip at a time (FB-038)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const titled = `标签作品-${Date.now()}`;
  await page.getByLabel('作品名称', { exact: true }).fill(titled);
  // 一个个独立标签：点「＋ 添加标签」出输入框，回车落一个胶囊；叉号删一个。
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('近战');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('范围');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#近战', '#范围']);
  // 重复添加同一个标签不会多出一个胶囊
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('近战');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#近战', '#范围']);
  await page.getByRole('button', { name: '删除标签 近战' }).click();
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#范围']);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  // 数据仍是 tags: string[]：回到作品库后卡片上仍是胶囊，搜索也按标签命中。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill('范围');
  await expect(page.locator('.work-card').filter({ hasText: titled }).locator('.tag-chips')).toContainText('#范围');
});

test('the settings page offers three colour-scheme choices and remembers the pick (FB-035)', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');   // 没选过就是跟随系统，测试环境是浅色
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByRole('radiogroup', { name: '配色模式' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '跟随系统' })).toBeChecked();
  await page.getByRole('radio', { name: '深色' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.settings-effective').first()).toContainText('深色');   // 外观那一组的状态行（作品密码组另有一行）
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');   // 手动档写进站点数据，刷新与重开都保持
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('radio', { name: '跟随系统' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');   // 交回系统 = 立刻跟着系统的浅色
  await page.getByRole('button', { name: '黑夜模式', exact: true }).click();   // 侧栏一键切换＝写死手动档
  await expect(html).toHaveAttribute('data-theme', 'dark');
});

test('work management exports the selected works as one re-importable pack (FB-011)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '管理作品', exact: true }).click();
  await page.getByRole('button', { name: /选择当前结果/ }).click();
  await expect(page.getByText(/已选 \d+ 项/)).toBeVisible();
  await page.getByRole('button', { name: '导出所选', exact: true }).click();
  // FB-040 之后导出前会问一句，这里走「直接导出」这条老路。
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('dialog', { name: '导出方式' }).getByRole('button', { name: '直接导出', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.ojpack$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = await new Promise((resolve, reject) => {
    const data: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => data.push(chunk));
    stream.on('end', () => resolve(data));
    stream.on('error', reject);
  });
  const bytes = Buffer.concat(chunks);
  // .ojpack 是 zip 容器：PK 头 + 非空文件。
  expect(bytes.subarray(0, 2).toString('hex')).toBe('504b');
  expect(bytes.length).toBeGreaterThan(100);
});

test('the work library sorts works by name, author and card fields (FB-044)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  // 作品库那几个类型标签页的可访问名带数量（「卡片 7」），而「新卡片」那颗创建按钮也含「卡片」二字，
  // 所以这里按 `.workshop-filter .tabs` 里的位置来点，避免歧义。
  const tab = (name: string) => page.locator(`.workshop-filter .tabs button`).filter({ hasText: name }).first();
  await tab('卡片').click();
  const cards = () => page.locator('.work-card h3');
  const titles = async () => cards().allInnerTexts();
  const plainTitles = await titles();
  const sortedTitles = [...plainTitles].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  expect(sortedTitles.length).toBeGreaterThan(1);

  const panel = page.getByRole('dialog', { name: '排序与筛选' });
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await expect(panel, '面板打开').toBeVisible();
  // 卡片标签页：三种卡片排序可用；「星星」就是卡片的使用费用。
  // 排序项的名字来自词条（engine.s96 等）：真人 90b3b18 把「最低使用等级」改成「使用等级」，这里跟着改。
  await expect(panel.getByRole('radio', { name: '卡片类型（卡片）' }), '卡片类型可排').toBeEnabled();
  await expect(panel.getByRole('radio', { name: '使用等级（卡片）' }), '等级可排').toBeEnabled();
  await expect(panel.getByRole('radio', { name: '星星（卡片）' }), '星星可排').toBeEnabled();
  await panel.getByRole('radio', { name: '名称' }).check();
  await expect(panel.getByRole('checkbox', { name: '倒序' }), '选了依据后倒序可用').toBeEnabled();
  await expect(cards().first(), '按名称排的第一张').toHaveText(sortedTitles[0]);
  await panel.getByRole('radio', { name: '作者' }).check();
  const authorTitles = await titles();
  expect([...authorTitles].sort((a, b) => a.localeCompare(b, 'zh-CN'))).toEqual(sortedTitles);
  // 星星（使用费用）排序：0 星的排在前，且不会把作品排丢。
  await panel.getByRole('radio', { name: '星星（卡片）' }).check();
  expect((await titles()).length).toBe(plainTitles.length);
  await panel.getByRole('checkbox', { name: '倒序' }).check();
  expect((await titles()).length).toBe(plainTitles.length);
  // 回到「不排序」＝恢复导入顺序，这条是老行为，不能被排序改动影响。
  await panel.getByRole('radio', { name: '不排序（保持现在的顺序）' }).check();
  await expect.poll(async () => (await titles()).join('|')).toBe(plainTitles.join('|'));
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(panel, '完成后面板关闭').toHaveCount(0);
});

// FB-044：作品库新增「排序 · 筛选」。界面落点在搜索框旁边那颗按钮，点开一个「排序与筛选」面板；
// 卡片类型 / 等级 / 星星三组只在「卡片」标签页给出（等级与星星按上下限、含端点），
// 作者与标签两组所有标签页都有（都能输入文字筛候选，标签那组另有「无标签」）。
test('the work library filters works by card ranges, authors and tags (FB-044)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const tab = (name: string) => page.locator(`.workshop-filter .tabs button`).filter({ hasText: name }).first();
  await tab('卡片').click();
  const cards = () => page.locator('.work-card h3');
  const titles = async () => cards().allInnerTexts();
  const plainTitles = await titles();
  const panel = page.getByRole('dialog', { name: '排序与筛选' });
  // 给一张内置卡片打一个只此一份的标签：既验标签筛选，也验「无标签」那一项。
  const tag = `波次测试${Date.now()}`;
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  await page.locator('.work-card').first().click();
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill(tag);
  await page.getByLabel('新标签名称').press('Enter');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill('');

  // 卡片属性筛选：按「陷阱」筛就只剩陷阱卡（同组是「或」；卡片名不是卡片类型，所以这里按落点数量与内容验）。
  const fast = { timeout: 8_000 };
  const trapCount = Number((await page.locator('.workshop-filter .tabs button').filter({ hasText: '卡片' }).first().innerText()).match(/\d+/)?.[0] ?? 0);
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await expect(panel.getByRole('heading', { name: '卡片类型' }), '卡片类型一组').toBeVisible(fast);
  const trapBox = panel.getByRole('checkbox', { name: '陷阱', exact: true });
  await trapBox.check(fast);
  await expect(panel, '勾上一个条件后计数为 1').toContainText('已生效 1 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  const trapTitles = await titles();
  expect(trapTitles.length).toBeGreaterThan(0);
  expect(trapTitles.length).toBeLessThan(trapCount);
  expect(trapTitles).not.toContain('攻击提升');
  await page.getByRole('button', { name: '管理作品', exact: true }).click(fast);
  await expect(page.getByRole('button', { name: /选择当前结果|取消选择当前结果/ }), '批量管理那一排').toBeVisible(fast);
  // 「选择当前结果」跟着新的筛选结果走（批量管理那一排本来就按 filtered 计数）。
  await page.getByRole('button', { name: /选择当前结果/ }).click(fast);
  await expect(page.locator('.work-management'), '已选数量跟着筛选结果').toContainText(`已选 ${trapTitles.length} 项`, fast);
  await page.getByRole('button', { name: '退出管理', exact: true }).click(fast);

  // 标签筛选 + 标签搜索框（先把「陷阱」那条撤掉，让计数好核对）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await trapBox.uncheck(fast);
  await expect(trapBox, '陷阱这条已取消').not.toBeChecked(fast);
  await panel.getByLabel('按标签文字筛标签').fill(tag);
  const tagBox = panel.getByRole('checkbox', { name: `#${tag}` });
  await expect(tagBox, '标签搜索框只留下这一个标签').toBeVisible(fast);
  await tagBox.check(fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  // 标签组内是「或」：只剩这一张打了标签的卡（陷阱那组已经取消）。
  await expect(cards(), '标签筛后只剩打了标签的那张').toHaveCount(1, fast);
  await expect(page.locator('.work-card').filter({ hasText: '攻击提升' }), '就是刚存标签的那张').toHaveCount(1, fast);
  // 与搜索框叠加（组间是「且」）：搜索框一填「不相关」，谁都不剩。
  await page.getByPlaceholder('搜索作品').fill('不存在的作品名');
  await expect(page.locator('.work-card'), '搜索框与标签筛选是「且」').toHaveCount(0, fast);
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  await expect(cards(), '搜索框填回那张卡').toHaveCount(1, fast);
  await page.getByPlaceholder('搜索作品').fill('');

  // 「无标签」那一项：把标签换成无标签，打了标签的那张就被筛掉。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await tagBox.uncheck(fast);
  await panel.getByRole('checkbox', { name: '无标签' }).check(fast);
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.locator('.work-card').filter({ hasText: '攻击提升' })).toHaveCount(0);
  expect((await titles()).length).toBeLessThan(plainTitles.length);

  // 等级改成上下限（含）筛：内置卡片只有 1 / 2 级，取 2–9 就只剩 2 级那几张（攻击提升是 1 级、被筛掉）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await expect(panel.getByRole('heading', { name: '使用等级' }), '等级一组改成了上下限').toBeVisible(fast);
  const levelMin = panel.getByRole('spinbutton', { name: '等级下限' });
  const levelMax = panel.getByRole('spinbutton', { name: '等级上限' });
  await expect(levelMin, '等级下限输入').toBeVisible(fast);
  await expect(panel.getByRole('heading', { name: '星星（卡片使用费用）' }), '星星一组同样是上下限').toBeVisible(fast);
  await expect(panel.getByRole('spinbutton', { name: '星星下限' })).toBeVisible(fast);
  await levelMin.fill('2');
  await levelMax.fill('9');
  await expect(panel, '无标签 + 等级下限 + 等级上限').toContainText('已生效 3 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  const levelTitles = await titles();
  expect(levelTitles.length).toBeGreaterThan(0);
  expect(levelTitles).not.toContain('攻击提升');
  // 填反了（下限 > 上限）：面板写明这条没生效，整条区间也不计数（只剩「无标签」那一条）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await levelMax.fill('1');
  await expect(panel).toContainText('下限比上限大', fast);
  await expect(panel).toContainText('已生效 1 项', fast);
  await levelMax.fill('');
  await levelMin.fill('');
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  // 回到只有「无标签」那一条：刚打标签的那张不在，别的还在（不比件数——前面的用例会往库里增删作品）。
  await expect(page.locator('.work-card').filter({ hasText: '攻击提升' })).toHaveCount(0, fast);
  expect((await titles()).length).toBeGreaterThan(0);

  // 作者筛选：操作与标签一致。作者名不写死（内置作品的作者是「内置」，玩家新造的是「本地创作者」，
  // 取决于此前哪些用例跑过），这里直接从作者列表里取第一个来验。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await panel.getByRole('checkbox', { name: '无标签' }).uncheck(fast);
  await expect(panel.getByRole('heading', { name: '作者' }), '作者一组').toBeVisible(fast);
  await expect(panel, '撤掉无标签后没有生效条件').toContainText('已生效 0 项', fast);
  const candidateCount = await panel.locator('.work-filter-authors .checkbox-label').count();
  const firstAuthor = (await panel.locator('.work-filter-authors .checkbox-label').first().innerText()).trim();
  await panel.getByLabel('按作者文字筛作者').fill(firstAuthor);
  const authorBox = panel.getByRole('checkbox', { name: firstAuthor });
  await expect(authorBox, '作者搜索框只留下这一个作者').toBeVisible(fast);
  await expect(panel.locator('.work-filter-authors .checkbox-label'), '候选只剩这一位').toHaveCount(1, fast);
  await authorBox.check(fast);
  await expect(panel, '作者一条就算一条').toContainText('已生效 1 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  // 作者这一组是不是真在筛？看「撤掉作者一条」前后列表的变化，而不是把作者名或件数写死
  // （内置作品的作者都是「内置」，只勾这一位时列表可能一张不少）。
  const withAuthor = await titles();
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await authorBox.uncheck(fast);
  await expect(panel, '取消作者后没有生效条件').toContainText('已生效 0 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  const dropped = (await titles()).filter(title => !withAuthor.includes(title));
  if (candidateCount > 1) {
    // 库里作者不止一位时，只勾一位作者必然筛走别的作者的作品。
    expect(dropped.length, `作者有 ${candidateCount} 位，筛走的作品不该为 0`).toBeGreaterThan(0);
  }
  expect(new Set(withAuthor).size).toBe(withAuthor.length);

  // 其它标签页：三组卡片属性排序禁用并写明原因，作者与标签筛选照常可用。
  // （面板是模态的，标签页在它后面点不到：必须先关面板再切标签页。）
  await tab('储备效果').click();
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await expect(panel.getByRole('radio', { name: '卡片类型（卡片）' })).toBeDisabled();
  await expect(panel.getByRole('radio', { name: '星星（卡片）' })).toBeDisabled();
  await expect(panel).toContainText('这个标签页没有卡片属性可筛');
  await expect(panel.getByRole('heading', { name: '作者' })).toBeVisible();
  await panel.getByRole('radio', { name: '名称' }).check();
  await page.getByRole('button', { name: '清除排序与筛选', exact: true }).click();
  await expect(panel.getByRole('button', { name: '清除排序与筛选', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await tab('全部').click();
  await expect(page.getByRole('button', { name: '管理作品', exact: true })).toBeVisible();
  await expect(panel).toHaveCount(0);
});

// FB-042：导入内容包现在可以一次选多份，并先弹「选择要导入的作品」。
test('importing several packs lets the player pick works, with references auto-checked and overwrites flagged (FB-042)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const work = (title: string) => page.locator('.work-card').filter({ hasText: title });
  const tab = (name: string) => page.locator('.workshop-filter .tabs button').filter({ hasText: name }).first();
  const packJson = (name: string, definitions: unknown[]) => ({
    name: `${name}.json`, mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'orange-forge', version: 2, name, definitions })),
  });
  const reserve = { id: 'fb042-res', kind: 'reserve', name: '联动储备', description: '被新卡片引用', author: '试玩者', revision: 1, stacking: 'cross', unit: 'turn', scripts: [] };
  const fresh = { id: 'fb042-new', kind: 'card', name: '联动卡片', description: '要一起带上被引用的储备', author: '试玩者', revision: 1, cardType: 'boost', cost: 1, level: 1, maxCopies: 3, hyper: false,
    scripts: [{ event: 'onPlay', id: 's1', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'fb042-res', duration: { op: 'literal', value: 2 }, layers: { op: 'literal', value: 1 } }] }] };
  const stale = { id: 'seed-brave', kind: 'card', name: '攻击提升', description: '同名同 ID 的老内容，导入会覆盖本机那一份', author: '试玩者', revision: 1, cardType: 'boost', cost: 2, level: 1, maxCopies: 3, hyper: false, scripts: [] };
  const tagged = { id: 'fb042-tag', kind: 'reserve', name: '顺手储备', description: '来自第二份内容包', author: '试玩者', revision: 1, stacking: 'stack', unit: 'chapter', tags: ['批量导入'], scripts: [] };

  await page.locator('input[accept*=".ojpack"]').setInputFiles([packJson('联动包', [stale, fresh, reserve]), packJson('顺手包', [tagged])]);
  const panel = page.getByRole('dialog', { name: '选择要导入的作品' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('4 项作品来自 2 个内容包');
  await expect(panel.locator('.import-pick-row')).toHaveCount(4);
  // 会覆盖现有作品的那一项：标出来、默认不勾。
  const overwrite = panel.locator('.import-pick-row').filter({ hasText: '攻击提升' });
  await expect(overwrite.locator('.import-pick-badge.is-overwrite')).toContainText('会覆盖现有作品');
  await expect(overwrite.getByRole('checkbox')).not.toBeChecked();
  // 被引用而没有替身的那份：随引用作品自动勾选（复选框锁住），并写明是谁引用了它。
  const referenced = panel.locator('.import-pick-row').filter({ hasText: '联动储备' });
  await expect(referenced.getByRole('checkbox')).toBeChecked();
  await expect(referenced.getByRole('checkbox')).toBeDisabled();
  await expect(referenced.locator('.import-pick-note')).toContainText('随引用作品自动勾选');
  await expect(referenced.locator('.import-pick-note')).toContainText('联动卡片');
  await expect(panel.getByRole('button', { name: /^导入所选（/ })).toHaveText('导入所选（3 项）');

  // 搜索框与作品类型标签页：只影响列出来的那些行（勾选状态不变）。
  const pickTab = (name: string) => panel.locator('.import-pick-tabs button').filter({ hasText: name }).first();
  const importButton = panel.getByRole('button', { name: /^导入所选（/ });
  const row = (title: string) => panel.locator('.import-pick-row').filter({ has: page.locator('strong', { hasText: title }) });
  await panel.getByLabel('按名称、作者或 ID 搜索').fill('顺手');
  await expect(panel.locator('.import-pick-row')).toHaveCount(1);
  await panel.getByLabel('按名称、作者或 ID 搜索').fill('');
  await pickTab('卡片').click();
  await expect(panel.locator('.import-pick-row')).toHaveCount(2);
  await expect(row('联动卡片').getByRole('checkbox')).toBeChecked();
  await expect(row('攻击提升').getByRole('checkbox')).not.toBeChecked();
  await expect(importButton).toHaveText('导入所选（3 项）');
  await pickTab('储备效果').click();
  await expect(panel.locator('.import-pick-row')).toHaveCount(2);
  await pickTab('全部').click();
  // 取消勾选引用方 → 被引用的那项跟着松开（面板说明里写的就是这件事）。
  await row('联动卡片').getByRole('checkbox').uncheck();
  await expect(row('联动储备').getByRole('checkbox')).not.toBeChecked();
  await expect(row('联动储备').getByRole('checkbox')).toBeEnabled();
  await expect(row('联动储备')).not.toContainText('随引用作品自动勾选');
  await expect(importButton).toHaveText('导入所选（1 项）');
  await row('联动卡片').getByRole('checkbox').check();
  await expect(row('联动储备').getByRole('checkbox')).toBeDisabled();
  await expect(panel.locator('.import-pick-summary')).toContainText('1 项因被引用自动勾选');
  await expect(importButton).toHaveText('导入所选（3 项）');
  // 一键勾选：把默认放弃的「会覆盖」那项也带上，摘要里要写明会覆盖几项。
  await panel.getByRole('button', { name: '勾选当前结果', exact: true }).click();
  await expect(importButton).toHaveText('导入所选（4 项）');
  await expect(panel.locator('.import-pick-summary')).toContainText('其中 1 项会覆盖现有作品');
  await row('攻击提升').getByRole('checkbox').uncheck();
  await expect(importButton).toHaveText('导入所选（3 项）');
  // 一键取消：当前结果全放开，被引用的那项也一起松开，这时确认按钮不可点。
  await panel.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await expect(importButton).toHaveText('导入所选（0 项）');
  await expect(importButton).toBeDisabled();
  await panel.getByRole('button', { name: '勾选当前结果', exact: true }).click();
  await row('攻击提升').getByRole('checkbox').uncheck();

  await importButton.click();
  await expect(page.getByRole('status')).toContainText('已导入 3 项作品');
  await expect(page.getByRole('status')).toContainText('另有 1 项未勾选、没有导入');
  await expect(page.getByRole('dialog', { name: '选择要导入的作品' })).toHaveCount(0);

  // 勾上的三项都进来了；被放弃的那份仍是本机原样（没有因为这次导入而 +1）。
  await expect(work('联动卡片')).toHaveCount(1);
  await expect(work('顺手储备')).toHaveCount(1);
  await tab('储备效果').click();
  await expect(work('联动储备')).toHaveCount(1);
  await tab('卡片').click();
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  // FB-060 之后那一行的类型标签换成与主页「随机作品」同一条词条（「卡片 · 第 N 版」），
  // 修订号不再包在内层 span 里，所以这里直接读整条小标签、抠出数字。
  const revision = await work('攻击提升').locator('.small-label').innerText();
  await tab('全部').click();
  await page.getByPlaceholder('搜索作品').fill('');
  expect(Number(revision.replace(/\D/g, ''))).toBeGreaterThanOrEqual(1);

  // 只有一份内容包、里面只有一项作品时不拦（FB-040 那条单作品导入的老路）。
  await page.locator('input[accept*=".ojpack"]').setInputFiles(packJson('单独一份', [{ ...tagged, id: 'fb042-solo', name: '单独一份', tags: [] }]));
  await expect(page.getByRole('dialog', { name: '选择要导入的作品' })).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('已导入「单独一份」的 1 项内容');
  await expect(work('单独一份')).toHaveCount(1);
});

// FB-060（真人 2026-11-12 18:29）：工坊那一行只显示名字与作者，看不出这件作品是什么样子、写了什么。
// 改成与主页「随机作品」同一批内容（小图 / 类型与修订号 / 名称 / 说明 / 作者），排版仍是一行行。
test('the work library rows show the same content as the home showcase (FB-060)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const row = page.locator('.work-card').filter({ hasText: '获得星星' }).first();
  await expect(row, '内置卡片那一行在').toBeVisible();
  // 小图：卡片 / 角色走卡面（有插画用插画、没有用占位图形），地图走棋盘整体外观（FB-010：棋盘不随主题变色）。
  await expect(row.locator('.work-card-art .card-art'), '行里有小图').toBeVisible();
  // 类型与修订号：与主页那条词条同一份（「卡片 · 第 N 版」）。
  await expect(row.locator('.small-label')).toHaveText(/卡片 · 第 \d+ 版/);
  // 名称与说明：与主页一样，正文里有作品说明（不再只有名字与作者）。
  await expect(row.locator('h3')).toHaveText('获得星星');
  await expect(row.locator('.work-card-desc')).toContainText('获得 5 颗星星');
  // 行尾仍是作者与「编辑」入口。
  await expect(row.locator('.work-card-footer')).toContainText('内置');
  // 作品 ID 只进悬停提示，不进正文（正文塞 ID 会把「按可见文本筛选」那一类用法带歪）。
  await expect(row).toHaveAttribute('title', /作品 ID：seed-pocket/);
  await expect(row.locator('.work-card-info'), '正文里没有 ID').not.toContainText('seed-pocket');
  // 没有说明的作品用主页那句「还没有写作者说明」兜底，不留空行。
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await expect(page.locator('.work-card-desc').filter({ hasText: '还没有写作者说明' }).first(), '没说明的作品也有兜底那句').toBeVisible();
  // 排版按真人要求仍是「一行行」，但那一行内部必须是**图左文右**：
  // 光断言 display:flex 兜不住方向（styles.css 里几个媒体查询都给 .work-card 定过 flex-direction:column，
  // 实测 1440 宽下就成了竖排堆），所以这里既断言计算样式里的方向、也比一次 boundingBox。
  await expect(row, '那一行是横排').toHaveCSS('flex-direction', 'row');
  const artBox = await row.locator('.work-card-art').boundingBox();
  const infoBox = await row.locator('.work-card-info').boundingBox();
  expect(artBox, '小图有位置').not.toBeNull();
  expect(infoBox, '文字块有位置').not.toBeNull();
  expect(artBox!.x, '小图在文字块左边').toBeLessThan(infoBox!.x);
  expect(Math.abs(artBox!.y - infoBox!.y), '小图与文字块大致同一水平带').toBeLessThan(40);
  await page.screenshot({ path: '.cache/screenshots/第二十九波/light-03-作品库一行的内容.png' });
});
