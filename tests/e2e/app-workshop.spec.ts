import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';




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

test('ordinary cards may add standard-event record graphs in the workshop (FB-020)', { tag: '@smoke' }, async ({ page, request }) => {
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

test('home, node editor, simulation, draft recovery and persistent save work offline', { tag: '@smoke' }, async ({ page }) => {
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
