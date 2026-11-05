import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

async function playPage(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '开始游戏', exact: true }).click(); }
test('event blocks show parameter descriptions and update them when the event changes', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = {
    kind: 'card', id: 'event-parameters-card', name: '事件参数测试', author: '', revision: 1, description: '',
    cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false,
    scripts: [{ event: 'onEffectRoll', body: [
      { op: 'set', name: '来源', value: { op: 'context', key: 'self' } },
      { op: 'log', text: '骰子响应' },
    ] }],
  };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey },
    data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果积木/ }).click();

  const editor = page.getByLabel('效果积木编辑器');
  const blocks = editor.locator('.blocklyBlockCanvas .blocklyDraggable');
  const dice = editor.getByText('有单位掷骰后', { exact: true });
  const event = blocks.filter({ has: page.getByText('有单位掷骰后', { exact: true }) });
  const total = event.getByText('修正后骰点：应用修正后的总点数', { exact: true });
  const count = event.getByText('骰子数量：本次投掷的骰子枚数', { exact: true });
  await expect(total).toBeVisible();
  await expect(total).toHaveCSS('font-size', '10px');
  await expect(count).toBeVisible();
  expect((await total.boundingBox())!.y).toBeLessThan((await count.boundingBox())!.y);
  await dice.click();
  await page.locator('.blocklyMenu').getByText('有单位受到伤害后', { exact: true }).click();
  await expect(editor.getByText('事件数值：实际扣除的生命', { exact: true })).toBeVisible();
  await expect(editor.getByText('事件作用对象：承受这次伤害的单位', { exact: true })).toBeVisible();
  await expect(editor.getByText(/触发事件的单位：|触发格子 ID：/)).toHaveCount(0);
  await expect(editor.getByText('修正后骰点：应用修正后的总点数', { exact: true })).toHaveCount(0);
  await expect(editor.getByText('显示消息', { exact: true })).toBeVisible();
  await editor.getByText('效果拥有者', { exact: true }).click();
  const menu = page.locator('.blocklyMenu');
  await expect(menu.getByText('伤害来源', { exact: true })).toBeVisible();
  await expect(menu.getByText('受伤单位', { exact: true })).toBeVisible();
  await expect(menu.getByText('效果拥有者的战斗对手', { exact: true })).toBeVisible();
  await expect(menu.getByText(/^(目标|触发事件的单位|修正后骰点)$/)).toHaveCount(0);
  await menu.getByText('受伤单位', { exact: true }).click();
  await expect(editor.getByText('事件作用对象', { exact: true })).toBeVisible();

  await editor.getByText('有单位受到伤害后', { exact: true }).click();
  await menu.getByText('有玩家开始回合时', { exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('此入口不能读取');
  await editor.getByText('有玩家开始回合时', { exact: true }).click();
  await menu.getByText('有单位受到伤害后', { exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: '作品属性', exact: true }).click();
  await page.getByLabel('卡片类型').selectOption('boost');
  await page.getByRole('button', { name: /效果积木/ }).click();
  await page.getByRole('treeitem', { name: '游戏操作', exact: true }).click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('此卡只允许');
  expect(await warning.evaluate(element => {
    const { left, right, top, height } = element.getBoundingClientRect();
    const y = top + height / 2;
    return [left + 2, right - 2].every(x => element.contains(document.elementFromPoint(x, y)));
  })).toBe(true);
});
test('card and character uploads fit their entire artwork into a square', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  for (const [kind, width, height] of [['卡片', 480, 240], ['角色', 240, 480]] as const) {
    await page.getByRole('button', { name: `新${kind}`, exact: true }).click();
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
  await page.getByRole('button', { name: /效果积木/ }).click();
  const pages = page.getByLabel('积木页面');
  await pages.selectOption(removed.id);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '移除储备效果' }).click();
  await page.getByRole('button', { name: '保存作品' }).click();
  await expect(page.getByRole('status')).toContainText('引用了不存在的储备效果');
  await expect(pages).toHaveValue(source.id);
  const highlight = page.locator('.blockly-save-error');
  await expect(highlight).toHaveCount(1);
  await expect(highlight).toContainText('结束');
  await expect(highlight.locator('> .blocklyPath')).toHaveCSS('stroke', 'rgb(211, 56, 50)');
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
test('the player panel displays held gift cards', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('玩家面板礼物');
  await page.getByLabel('卡片类型').selectOption('gift');
  await page.getByRole('button', { name: '对局沙盒' }).click();
  await page.locator('.player-status').first().click();
  await expect(page.locator('.status-details')).toContainText('GIFT · 玩家面板礼物');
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
  await expect(page.getByRole('status')).toContainText('引用了不存在的储备效果');
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '删除所选' }).click();
  await expect(page.getByRole('status')).toContainText('已删除 2 项作品');
  await expect(page.getByRole('heading', { name: card.name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: reserve.name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '批量管理储备 · 副本', exact: true })).toBeVisible();
});
test('the workshop can save a standalone reserve and keep an inline reserve inside its card', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新储备效果', exact: true }).click();
  await page.getByLabel('作品名称').fill('独立储备测试');
  await page.getByLabel('重复获得').selectOption('stack');
  await expect(page.getByLabel('常驻攻击')).toHaveCount(0);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('储备测试卡');
  await page.getByRole('button', { name: /效果积木/ }).click();
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('随卡储备测试');
  await page.getByLabel('计时单位').selectOption('battle');
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('第二个卡内效果');
  await page.getByLabel('积木页面').selectOption({ label: '卡片效果' });
  await expect(page.getByLabel('储备效果名称')).toHaveCount(0);
  const reserveBlocks = page.getByRole('treeitem', { name: '储备效果', exact: true });
  const currentLayers = page.locator('.blocklyFlyout:visible').getByText('当前储备效果实例的层数', { exact: true });
  await reserveBlocks.click();
  await expect(page.locator('.blocklyFlyout:visible')).toContainText('总层数');
  await expect(currentLayers).toHaveCount(0);
  await page.getByLabel('积木页面').selectOption({ label: '随卡储备测试' });
  await reserveBlocks.click();
  await expect(currentLayers).toBeVisible();
  await expect(page.getByLabel('计时单位')).toHaveValue('battle');
  await page.getByText('查找作品 ID', { exact: true }).click();
  await page.getByLabel('搜索作品 ID').fill('seed-rest');
  const references = page.getByRole('list', { name: '可引用作品' });
  await expect(references.getByRole('listitem')).toHaveCount(1);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await references.getByRole('button', { name: '复制 ID', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('seed-rest');
  await page.getByLabel('搜索作品 ID').fill('随卡储备测试');
  await expect(references.getByRole('listitem')).toContainText('卡内储备效果');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await expect(page.getByRole('heading', { name: '独立储备测试', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '随卡储备测试', exact: true })).toHaveCount(0);
  const { hostKey } = await (await request.get('/api/config')).json();
  const library = await (await request.get('/api/library')).json();
  const savedReserve = library.definitions.find((definition: { name: string }) => definition.name === '独立储备测试');
  const seeded = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ...library, definitions: [
    { ...savedReserve, passive: { atk: 2 }, passiveTarget: { kind: 'seat', seat: 2 } },
  ] } });
  expect(seeded.ok()).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: '独立储备测试', exact: true }).click();
  await expect(page.getByLabel('常驻效果对象')).toHaveCount(0);
  await page.getByRole('button', { name: /效果积木/ }).click();
  const workspace = page.getByLabel('Blockly工作区', { exact: true });
  await expect(workspace).toContainText('常驻生效');
  const playerList = workspace.getByText('所有玩家列表', { exact: true });
  await expect(playerList).toBeVisible();
  await workspace.getByText('指定单位', { exact: true }).click();
  await page.locator('.blocklyMenu').getByText('所有玩家', { exact: true }).click();
  await expect(playerList).toBeHidden();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: '独立储备测试', exact: true }).click();
  await page.getByRole('button', { name: /效果积木/ }).click();
  await expect(playerList).toBeHidden();
  await workspace.getByText('所有玩家', { exact: true }).click();
  await page.locator('.blocklyMenu').getByText('指定单位', { exact: true }).click();
  await expect(playerList).toBeVisible();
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
  await dialog.locator('.generated-effect').getByRole('link', { name: internal.name }).click();
  await expect(dialog.getByRole('heading', { name: internal.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.getByRole('region', { name: '相关储备效果' }).getByRole('link', { name: external.name }).click();
  await expect(dialog.getByRole('heading', { name: external.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.getByRole('button', { name: '查看效果积木' }).click();
  await dialog.getByRole('link', { name: `查看储备效果 ${internal.name}` }).click();
  await expect(dialog.getByRole('heading', { name: internal.name })).toBeVisible();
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
test('a host can create a fresh room or explicitly resume a saved match', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await playPage(page);
  const create = page.getByRole('button', { name: '创建房间', exact: true });
  const start = page.getByRole('button', { name: '开始对局' });
  const resume = page.getByRole('button', { name: '继续房间', exact: true });
  const roomCode = page.locator('.room-info-strip strong');
  async function startMatch() {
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
});
test('home, workshop, Blockly, simulation and persistent save work', async ({ page }) => {
  const title = `自动化测试的星光-${Date.now()}`;
  const errors: string[] = [];page.on('pageerror', e => errors.push(e.message));
  const externalRequests: string[] = [];page.on('request', req=>{ if(!new URL(req.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/))externalRequests.push(req.url()); });
  await page.goto('/'); await expect(page.getByRole('heading', { name: 'Orange Custom', exact: true })).toBeVisible();
  mkdirSync('.cache/screenshots', { recursive: true });await page.screenshot({ path: '.cache/screenshots/home.png', fullPage: true });
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(title);
  await page.getByRole('checkbox', { name: /角色 Hyper 卡/ }).check();
  await page.getByLabel('卡片类型').selectOption({ label: 'Hyper · 增益' });
  await expect(page.getByRole('complementary', { name: '对局卡面预览' })).toContainText('Hyper · 增益');
  await page.locator('.editor-tabs').getByRole('button', { name: /效果积木/ }).click();await expect(page.locator('.blocklySvg').first()).toBeVisible();
  await expect(page.getByLabel('Blockly工作区', { exact: true })).toContainText('使用此卡时');
  const hints = page.locator('.blocklyWorkspace .blockly-type-hint');
  await expect(hints.filter({ hasText: '单位 ID' }).first()).toBeVisible();
  await expect(hints.getByText('有限数值', { exact: true }).first()).toBeVisible();
  const operations = page.getByRole('treeitem', { name: '游戏操作', exact: true });
  await operations.click({ timeout: 5000 });
  const flyout = page.locator('.blocklyFlyout:visible');
  const flyoutHint = flyout.locator('.blockly-type-hint').first();
  await expect(flyoutHint).toBeVisible();
  await expect(flyout.getByText('选项', { exact: true }).first()).toBeVisible();
  await expect(flyoutHint).toHaveCSS('font-size', '9px');
  const normalFont = await flyout.locator('text.blocklyText:not(.blockly-type-hint)').first().evaluate(text => getComputedStyle(text).fontSize);
  expect(parseFloat(normalFont)).toBeGreaterThan(9);
  const amountHint = flyout.locator('text.blockly-parameter-type-hint').filter({ hasText: /^数值$/ }).first();
  const hpField = flyout.locator('text.blocklyText:not(.blockly-type-hint)').filter({ hasText: /^HP$/ }).first();
  const statHint = flyout.locator('text.blockly-parameter-type-hint').filter({ hasText: /^选项$/ });
  await expect(amountHint).toBeVisible();
  const hp = (await hpField.boundingBox())!;
  const options = await statHint.evaluateAll(nodes => nodes.map(node => {
    const { left, top, height } = node.getBoundingClientRect();
    return { left, centerY: top + height / 2 };
  }));
  expect(options.some(hint => hint.left >= hp.x + hp.width && hint.centerY >= hp.y && hint.centerY < hp.y + hp.height / 2)).toBe(true);
  const workspaceShape = page.locator('.blocklyWorkspace .blocklyBlockCanvas g[data-id="rest-heal"] > .blocklyPath');
  const flyoutShape = flyout.locator('g[data-id] > .blocklyPath').first();
  const width = async (shape: typeof workspaceShape) => (await shape.boundingBox({ timeout: 5000 }))!.width;
  const workspaceWidth = await width(workspaceShape);
  const flyoutWidth = await width(flyoutShape);
  await page.getByText('视图', { exact: true }).click();
  const showTypes = page.getByRole('checkbox', { name: '显示类型' });
  await showTypes.uncheck();
  await expect(hints.first()).toBeHidden();
  await operations.click({ timeout: 5000 });
  await expect(flyoutShape).toBeVisible();
  await expect(flyoutHint).toBeHidden();
  await expect.poll(() => width(workspaceShape)).toBeLessThan(workspaceWidth);
  await expect.poll(() => width(flyoutShape)).toBeLessThan(flyoutWidth);
  const hiddenWorkspaceWidth = await width(workspaceShape);
  const hiddenFlyoutWidth = await width(flyoutShape);
  await showTypes.check();
  await expect(hints.first()).toBeVisible();
  await operations.click({ timeout: 5000 });
  await expect.poll(() => width(workspaceShape)).toBeGreaterThan(hiddenWorkspaceWidth);
  await expect.poll(() => width(flyoutShape)).toBeGreaterThan(hiddenFlyoutWidth);
  await page.getByRole('button', { name: '积木指南', exact: true }).click();
  const guide = page.getByRole('dialog', { name: '积木指南' });
  await expect(guide.getByRole('heading', { name: '无穷', exact: true })).toBeVisible();
  await expect(guide).toContainText('结果为正无穷会报错');
  await guide.getByRole('button', { name: '关闭指南' }).click();
  await page.getByRole('button', { name: '调试积木', exact: true }).click();await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  await page.screenshot({ path: '.cache/screenshots/workshop.png', fullPage: true });
  await page.getByRole('button', { name: '保存作品', exact: true }).click();await expect(page.getByRole('status')).toContainText('作品已保存');
  await showTypes.uncheck();
  await page.reload();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: title, exact: true }).click();
  await page.getByRole('button', { name: /效果积木/ }).click();
  await expect(hints.first()).toBeHidden();
  await page.getByText('视图', { exact: true }).click();
  await expect(showTypes).not.toBeChecked();
  await showTypes.check();
  await expect(hints.first()).toBeVisible();
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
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
  await expect(details).toContainText('恢复 1 HP');
  await details.getByRole('button', { name: '查看效果积木' }).click();
  await expect(details.locator('.blocklySvg').first()).toBeVisible();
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
  await expect(details).toContainText('恢复 1 HP');
  await details.getByRole('button', { name: '关闭明细' }).click();

  const board = page.locator('.game-board');
  const focused = await board.getAttribute('viewBox');
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect(board).not.toHaveAttribute('viewBox', focused!);
  await page.getByRole('button', { name: '全图', exact: true }).click();
  const full = await board.getAttribute('viewBox');
  const rect = (await board.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 + 50, rect.y + rect.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect(board).not.toHaveAttribute('viewBox', full!);
  await expect(details).toHaveCount(0);
  await page.getByRole('button', { name: '全图', exact: true }).click();
  await page.locator('.board-panel').first().click({ button: 'right' });
  await expect(details).toContainText('地图级事件');
  await details.getByRole('button', { name: '关闭明细' }).click();
  await page.locator('.player-status').first().click({ button: 'right' });
  await expect(details).toContainText('HP 5');
});
test('unsaved character and map drafts open in the shared sandbox', async ({ page }) => {
  await page.goto('/');
  const workshop = page.getByRole('button', { name: '内容工坊', exact: true });
  await workshop.click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称').fill('自制战斗对手');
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
  await guest.getByRole('button', { name: '开始游戏', exact: true }).click();await guest.getByRole('button', { name: '提交本地工坊', exact: true }).click();await host.getByRole('button', { name: '接纳', exact: true }).click();await expect(host.locator('.deck-row').filter({ hasText: title })).toBeVisible();
  await host.getByRole('button', { name: '我准备好了', exact: true }).click();await guest.getByRole('button', { name: '我准备好了', exact: true }).click();await expect(host.getByRole('button', { name: /开始对局/ })).toBeEnabled();await host.getByRole('button', { name: /开始对局/ }).click();
  await expect(host.locator('.game-page')).toBeVisible();await expect(guest.locator('.game-page')).toBeVisible();
  await expect(host.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  await expect(guest.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  await expect(host.locator('.player-status')).toHaveCount(4);await host.screenshot({ path: '.cache/screenshots/game.png', fullPage: true });
  const move = host.getByRole('button', { name: '掷骰前进', exact: true });if (await move.isVisible()) await move.click();
  await guest.reload();await guest.getByRole('button', { name: '开始游戏', exact: true }).click();
  await guest.getByLabel('房主地址').fill('127.0.0.1:24667');await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();await expect(guest.locator('.game-page')).toBeVisible();await expect(guest.locator('.hand-heading')).toContainText('你的手牌');
  await hostContext.close();await guestContext.close();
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
  await expect(phone.getByRole('heading', { name: '共享作品' })).toHaveCount(0);
  const cardTitle = `网页访客构筑测试-${Date.now()}`;
  await host.getByRole('button', { name: '内容工坊', exact: true }).click();
  await host.getByRole('button', { name: '新卡片', exact: true }).click();
  await host.getByLabel('作品名称').fill(cardTitle);
  await host.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(host.getByRole('status')).toContainText('作品已保存');
  await host.getByRole('button', { name: '开始游戏', exact: true }).click();
  await host.getByRole('button', { name: '提交本地工坊', exact: true }).click();
  await host.getByRole('button', { name: '接纳', exact: true }).click();
  await expect(phone.getByLabel(`增加${cardTitle}`)).toBeVisible();
  await phone.getByLabel('减少恢复', { exact: true }).tap();
  await expect(phone.locator('.deck-heading')).toContainText('9 / 10 张');
  await phone.getByLabel(`增加${cardTitle}`).tap();
  await expect(phone.locator('.deck-heading')).toContainText('10 / 10 张');
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await phone.getByRole('button', { name: '我准备好了' }).tap();
  await host.getByRole('button', { name: '我准备好了' }).click();
  await host.getByRole('button', { name: /开始对局/ }).click();
  await expect(phone.getByLabel('对局日志，最新记录在前')).toContainText('对局开始');
  for (const client of [host, phone]) {
    await client.getByRole('switch', { name: '自动掷骰', exact: true }).check();
    await client.getByRole('switch', { name: '减少动画', exact: true }).check();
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
  await phone.reload();
  await phone.getByRole('button', { name: '加入房间', exact: true }).tap();
  await expect(phone.locator('.game-page')).toBeVisible();
  await expect(phone.locator('.player-status').filter({ hasText: '手机访客' })).toHaveCount(1);
  await context.close();
});
test('small-screen navigation and map editor are usable', async ({ page }) => {
  await page.setViewportSize({ width: 750, height: 1050 });await page.goto('/');await page.getByRole('button', { name: '内容工坊', exact: true }).click();await page.getByRole('button', { name: '新地图', exact: true }).click();await expect(page.locator('.map-editor')).toBeVisible();
  await page.getByRole('button', { name: '添加格子', exact: true }).click();await expect(page.getByLabel('当前格子')).toHaveValue(/^tile-/);await page.screenshot({ path: '.cache/screenshots/map-editor.png', fullPage: true });
});
