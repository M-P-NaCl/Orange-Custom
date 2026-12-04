import { test, expect } from './fixtures';
import { PHOTON_DEFAULT_APP_ID } from '../../src/shared/photon';

test('shows the joined transfer state before room data and retries an interrupted initial join (FB-125, FB-126)', async ({ page }) => {
  const state = { config: { enabled: true, appId: PHOTON_DEFAULT_APP_ID, region: 'hk' }, phase: 'room', rooms: [], saved: [], region: 'hk', visible: false, progress: { direction: 'receive', bytes: 8192, total: 102400 } };
  await page.route('**/api/photon', route => route.fulfill({ json: state }));
  let joins = 0;
  await page.routeWebSocket('**/photon-room?*', ws => {
    ws.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'hello') {
        ws.send(JSON.stringify({ type: 'photon', phase: 'room' }));
        ws.send(JSON.stringify({ type: 'welcome', token: 'transfer-seat', playerId: 'transfer-player', rooms: [] }));
      }
      if (message.type === 'join') {
        joins++;
        if (joins === 1) ws.close();
        if (joins === 2) {
          ws.send(JSON.stringify({ type: 'photon', phase: 'reconnecting' }));
          ws.send(JSON.stringify({ type: 'photon', phase: 'room' }));
        }
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '开始游戏', exact: true }).click();
  await page.getByRole('tab', { name: 'Photon 公网联机', exact: true }).click();
  await page.getByLabel('房间分享码', { exact: true }).fill('OC1:hk:ABCDEF123456');
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.getByText('已加入 Photon 房间，正在等待房主传输房间与作品数据…', { exact: true })).toBeVisible();
  const progress = page.getByRole('progressbar', { name: '房间数据传输进度' });
  await expect(progress).toHaveAttribute('value', '8192');
  await expect(page.locator('.photon-transfer')).toContainText('下载：8 / 100 KiB');
  state.progress.bytes = 49152;
  await expect(progress).toHaveAttribute('value', '49152');
  await expect.poll(() => joins).toBe(3);
  await page.screenshot({ path: '.cache/screenshots/photon-initial-transfer.png', fullPage: true });
});

test('Photon settings persist locally and the disabled service leaves LAN available', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const original = await (await request.get('/api/photon')).json();
  try {
    const denied = await request.post('/api/photon', { data: { action: 'reset' } });
    expect(denied.status()).toBe(403);
    await page.goto('/');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const panel = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: 'Photon 公网联机', exact: true }) });
    await expect(panel.getByLabel('Photon App ID', { exact: true })).toHaveAttribute('type', 'password');
    await panel.getByLabel('Photon App ID', { exact: true }).fill('11111111-1111-4111-8111-111111111111');
    await panel.getByLabel('启用 Photon', { exact: true }).uncheck();
    await panel.getByRole('combobox', { name: '联机区域', exact: true }).selectOption('eu');
    await panel.getByRole('button', { name: '保存联机设置', exact: true }).click();
    await expect.poll(async () => (await (await request.get('/api/photon')).json()).config).toEqual({ enabled: false, appId: '11111111-1111-4111-8111-111111111111', region: 'eu' });
    await panel.getByRole('button', { name: '恢复默认 App ID', exact: true }).click();
    await expect.poll(async () => (await (await request.get('/api/photon')).json()).config).toEqual({ enabled: false, appId: PHOTON_DEFAULT_APP_ID, region: 'eu' });
    await expect(panel.getByLabel('Photon App ID', { exact: true })).toHaveValue(PHOTON_DEFAULT_APP_ID);
    await page.screenshot({ path: '.cache/screenshots/photon-settings.png', fullPage: true });
    await page.reload();
    await page.getByRole('button', { name: '开始游戏', exact: true }).click();
    await page.getByRole('tab', { name: 'Photon 公网联机', exact: true }).click();
    await expect(page.getByRole('button', { name: '创建 Photon 房间', exact: true })).toBeDisabled();
    await page.screenshot({ path: '.cache/screenshots/photon-connect.png', fullPage: true });
    await page.getByRole('tab', { name: '局域网联机', exact: true }).click();
    await expect(page.getByRole('button', { name: '创建房间', exact: true })).toBeEnabled();
  } finally {
    await request.post('/api/photon', { headers: { 'X-Forge-Key': hostKey }, data: { action: 'config', config: original.config }, timeout: 2000 }).catch(() => {});
  }
});

test('Photon rejects malformed invite codes before opening a cloud connection', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const original = await (await request.get('/api/photon')).json();
  try {
    await request.post('/api/photon', { headers: { 'X-Forge-Key': hostKey }, data: { action: 'config', config: { enabled: true, appId: '11111111-1111-4111-8111-111111111111', region: 'hk' } } });
    await page.goto('/');
    await page.getByRole('button', { name: '开始游戏', exact: true }).click();
    await page.getByRole('tab', { name: 'Photon 公网联机', exact: true }).click();
    await page.getByLabel('房间分享码', { exact: true }).fill('wrong');
    await page.getByRole('button', { name: '加入房间', exact: true }).click();
    await expect(page.locator('.toast')).toContainText('分享码格式无效');
    expect((await (await request.get('/api/photon')).json()).phase).toBe('idle');
    await expect(page.getByLabel('公开房间（列入当前区域大厅）', { exact: true })).not.toBeChecked();
  } finally {
    await request.post('/api/photon', { headers: { 'X-Forge-Key': hostKey }, data: { action: 'config', config: original.config }, timeout: 2000 }).catch(() => {});
  }
});
