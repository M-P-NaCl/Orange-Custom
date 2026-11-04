import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

async function playPage(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '开始游戏', exact: true }).click(); }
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
  await playPage(page);
  const create = page.getByRole('button', { name: '创建房间', exact: true });
  const start = page.getByRole('button', { name: '开始对局' });
  const resume = page.getByRole('button', { name: '继续房间', exact: true });
  const roomCode = page.locator('.room-info-strip strong');
  async function startMatch() {
    await page.getByRole('button', { name: '我准备好了' }).click();
    await start.click();
    await expect(page.locator('.game-page')).toBeVisible();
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
  await page.locator('.editor-tabs').getByRole('button', { name: /效果积木/ }).click();await expect(page.locator('.blocklySvg').first()).toBeVisible();
  await page.getByRole('button', { name: '调试积木', exact: true }).click();await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  await page.screenshot({ path: '.cache/screenshots/workshop.png', fullPage: true });
  await page.getByRole('button', { name: '保存作品', exact: true }).click();await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.reload();await page.getByRole('button', { name: '内容工坊', exact: true }).click();await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
test('a draft can be inspected and played in an adjustable sandbox', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('沙盒恢复测试');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.getByLabel('HP', { exact: true }).fill('2');
  await page.getByRole('button', { name: '应用局面', exact: true }).click();

  const card = page.locator('.hand-card').filter({ hasText: '沙盒恢复测试' });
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
  await expect(card).toHaveCount(0);
  await expect(page.getByLabel('对局日志，最新记录在前')).toContainText('沙盒恢复测试已结算');

  await page.locator('.board-panel').first().click({ button: 'right' });
  await expect(details).toContainText('地图级事件');
  await details.getByRole('button', { name: '关闭明细' }).click();
  await page.locator('.player-status').first().click({ button: 'right' });
  await expect(details).toContainText('HP 5');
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
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect.poll(() => phone.evaluate(() => window.scrollY)).toBe(0);
  const hand = await phone.locator('.hand-section').boundingBox();
  const sidebar = await phone.locator('.game-sidebar').boundingBox();
  expect(hand!.y).toBeLessThan(sidebar!.y);
  mkdirSync('.cache/screenshots', { recursive: true });
  await phone.screenshot({ path: '.cache/screenshots/web-guest-game.png' });
  const phoneMove = phone.getByRole('button', { name: '掷骰前进', exact: true });
  const hostAction = host.locator('.action-options button').first();
  for (let actions = 0; actions < 12; actions++) {
    await expect.poll(async () => await phoneMove.isVisible() || await hostAction.isVisible()).toBe(true);
    if (await phoneMove.isVisible()) break;
    await hostAction.click({ timeout: 2500 });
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
