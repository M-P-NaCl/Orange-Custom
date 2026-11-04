import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

async function playPage(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '开始游戏', exact: true }).click(); }
test('home, workshop, Blockly, simulation and persistent save work', async ({ page }) => {
  const title = `自动化测试的星光-${Date.now()}`;
  const errors: string[] = [];page.on('pageerror', e => errors.push(e.message));
  const externalRequests: string[] = [];page.on('request', req=>{ if(!new URL(req.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/))externalRequests.push(req.url()); });
  await page.goto('/'); await expect(page.getByRole('heading', { name: /欢迎来到/ })).toBeVisible();
  mkdirSync('.cache/screenshots', { recursive: true });await page.screenshot({ path: '.cache/screenshots/home.png', fullPage: true });
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(title);
  await page.locator('.editor-tabs').getByRole('button', { name: /效果积木/ }).click();await expect(page.locator('.blocklySvg').first()).toBeVisible();
  await page.getByRole('button', { name: '测试效果', exact: true }).click();await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  await page.screenshot({ path: '.cache/screenshots/workshop.png', fullPage: true });
  await page.getByRole('button', { name: '保存作品', exact: true }).click();await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.reload();await page.getByRole('button', { name: '内容工坊', exact: true }).click();await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
test('two players connect, synchronize custom content, start and reconnect', async ({ browser }) => {
  const hostContext = await browser.newContext(); const guestContext = await browser.newContext();
  const host = await hostContext.newPage();const guest = await guestContext.newPage();
  await playPage(host);await host.getByLabel('旅人昵称').fill('房主旅人');await host.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(host.locator('.room-info-strip')).toBeVisible();
  const code = (await host.locator('.room-info-strip strong').textContent())!.replace('房间码 ', '').trim();
  await playPage(guest);await guest.getByLabel('旅人昵称').fill('朋友旅人');await guest.getByLabel('房主地址').fill('127.0.0.1:24667');await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(guest.locator('.room-info-strip')).toBeVisible();await expect(host.locator('.seat-row').filter({ hasText: '朋友旅人' })).toBeVisible();
  const title = `朋友的自制卡-${Date.now()}`;
  await guest.getByRole('button', { name: '内容工坊', exact: true }).click();await guest.getByRole('button', { name: '新卡片', exact: true }).click();await guest.getByLabel('作品名称', { exact: true }).fill(title);await guest.getByRole('button', { name: '保存作品', exact: true }).click();await expect(guest.getByRole('status')).toContainText('作品已保存');
  await guest.getByRole('button', { name: '开始游戏', exact: true }).click();await guest.getByRole('button', { name: '提交本地工坊', exact: true }).click();await host.getByRole('button', { name: '接纳', exact: true }).click();await expect(host.locator('.deck-row').filter({ hasText: title })).toBeVisible();
  await host.getByRole('button', { name: '我准备好了', exact: true }).click();await guest.getByRole('button', { name: '我准备好了', exact: true }).click();await expect(host.getByRole('button', { name: /出发，开始这一局/ })).toBeEnabled();await host.getByRole('button', { name: /出发，开始这一局/ }).click();
  await expect(host.locator('.game-page')).toBeVisible();await expect(guest.locator('.game-page')).toBeVisible();
  await expect(host.locator('.player-status')).toHaveCount(4);await host.screenshot({ path: '.cache/screenshots/game.png', fullPage: true });
  const move = host.getByRole('button', { name: '掷骰前进', exact: true });if (await move.isVisible()) await move.click();
  await guest.reload();await guest.getByRole('button', { name: '开始游戏', exact: true }).click();
  await guest.getByLabel('房主地址').fill('127.0.0.1:24667');await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();await expect(guest.locator('.game-page')).toBeVisible();await expect(guest.locator('.hand-heading')).toContainText('你的手牌');
  await hostContext.close();await guestContext.close();
});
test('small-screen navigation and map editor are usable', async ({ page }) => {
  await page.setViewportSize({ width: 750, height: 1050 });await page.goto('/');await page.getByRole('button', { name: '内容工坊', exact: true }).click();await page.getByRole('button', { name: '新地图', exact: true }).click();await expect(page.locator('.map-editor')).toBeVisible();
  await page.getByRole('button', { name: '添加格子', exact: true }).click();await expect(page.getByLabel('当前格子')).toHaveValue(/^tile-/);await page.screenshot({ path: '.cache/screenshots/map-editor.png', fullPage: true });
});
