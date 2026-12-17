import { test, expect, type Page } from './fixtures';

// 等待室里的按作品分享（FB-047）：房主建房后，参与者挑几件作品提交，房主逐件挑选加入本局房间或自己的工坊。
// 这条要三个浏览器页、两次建卡、四次弹面板，和 app.spec.ts 里其它联机用例挤在同一个 worker 时会互相挤掉浏览器，所以单独放一个文件。
async function playPage(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '开始游戏', exact: true }).click(); }

// FB-047：等待室里的按作品分享。参与者挑着提交、房主两种落点（加入本局 / 加入工坊）、
// 房主从房间作品挑进工坊时对「会覆盖现有作品」的默认不勾与警告，都在这里一条走完。
test('the lobby shares chosen works, and the host can put them into the room or the library read-only (FB-047)', async ({ browser }, testInfo) => {
  // 三个浏览器页 + 两次建卡 + 四次弹面板：默认 45 秒不够（同一条里自己放大时限，不动 test.slow 以免影响后续用例）。
  testInfo.setTimeout(150_000);
  const stamp = Date.now();
  const sharedTitle = `参与者分享的新卡-${stamp}`;
  const host = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await host.goto('/');
  // 房间端口从本机配置里读（顺带省掉一个额外的浏览器页）。
  const config = await host.evaluate(async () => await (await fetch('/api/config')).json() as { roomPort: number });
  await host.getByRole('button', { name: '内容工坊', exact: true }).click();
  await host.getByRole('button', { name: '新卡片', exact: true }).click();
  await host.getByLabel('作品名称', { exact: true }).fill(`分享前就有的卡-${stamp}`);
  await host.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(host.getByRole('status')).toContainText('作品已保存');
  await playPage(host);
  await host.getByLabel('玩家昵称').fill('分享房主');
  await host.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(host.getByRole('heading', { name: '内容提案' })).toBeVisible();
  const code = (await host.locator('.room-info-strip strong').textContent() ?? '').replace('房间码 ', '').trim();

  async function joinSeat(name: string) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await playPage(page);
    await page.getByLabel('玩家昵称').fill(name);
    await page.getByLabel('房主地址').fill(`127.0.0.1:${config.roomPort}`);
    await page.getByLabel('房间码', { exact: true }).fill(code);
    await page.getByRole('button', { name: '加入房间', exact: true }).click();
    await expect(page.locator('.room-info-strip')).toBeVisible();
    return page;
  }
  const seatA = await joinSeat('分享者甲');
  // 参与者在自己的浏览器里做一张卡（这台机器上大家共用房主的服务端库，所以它同时进了房主库）。
  await seatA.getByRole('button', { name: '内容工坊', exact: true }).click();
  await seatA.getByRole('button', { name: '新卡片', exact: true }).click();
  await seatA.getByLabel('作品名称', { exact: true }).fill(sharedTitle);
  await seatA.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(seatA.getByRole('status')).toContainText('作品已保存');
  await seatA.getByRole('button', { name: '开始游戏', exact: true }).click();
  await expect(seatA.getByRole('heading', { name: '提交作品给房间' })).toBeVisible();
  // 参与者一侧没有「房间作品」这块（那是房主的权利），也没有旧的「保存房间作品」。
  await expect(seatA.getByRole('heading', { name: '房间作品' })).toHaveCount(0);
  await expect(seatA.getByRole('button', { name: '保存房间作品', exact: true })).toHaveCount(0);

  // ① 参与者只挑这张卡提交：先取消（按钮在「勾了东西」时一定可点），再搜到那一行单独勾上。
  await seatA.getByRole('button', { name: '选择作品提交…', exact: true }).click();
  const submitPicker = seatA.getByRole('dialog', { name: '选择要提交给房间的作品' });
  await submitPicker.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await submitPicker.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(sharedTitle);
  await submitPicker.getByRole('checkbox', { name: `选择 ${sharedTitle}` }).check();
  await seatA.getByRole('button', { name: /^提交所选（\d+ 项）$/ }).click();
  await expect(seatA.getByRole('status')).toContainText('已提交');
  await expect(host.locator('.room-proposal').filter({ hasText: '分享者甲' })).toBeVisible();
  // 提案阶段房间内容没变：构筑列表里还看不到这张卡。
  await expect(host.locator('.deck-row').filter({ hasText: sharedTitle })).toHaveCount(0);

  // ② 房主把它「加入我的工坊」：只写本机作品库并标成只读，不进本局。
  const proposalCard = host.locator('.room-proposal').filter({ hasText: '分享者甲' });
  await proposalCard.getByRole('button', { name: '挑选加入工坊…', exact: true }).click();
  const workshopPicker = host.getByRole('dialog', { name: '把这份提案的作品加入我的工坊' });
  await expect(workshopPicker).toBeVisible();
  // FB-123：那句「加入工坊一律只读」现在写在弹窗标题后那颗问号的 title 里（正文只剩每行的状态徽标）。
  await expect(workshopPicker.locator('.section-heading .help-tip')).toHaveAttribute('title', /加入工坊的作品一律只读/);
  await workshopPicker.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(sharedTitle);
  await workshopPicker.getByRole('checkbox', { name: `选择 ${sharedTitle}` }).check();
  await host.getByRole('button', { name: /^加入我的工坊（\d+ 项）$/ }).click();
  await expect(host.getByRole('status')).toContainText('均为只读');
  await expect(host.locator('.deck-row').filter({ hasText: sharedTitle })).toHaveCount(0);

  // ③ 房主从「房间作品」挑一件进工坊：与本机同 ID 的那件默认不勾并写明会变只读。
  await host.getByRole('button', { name: '开始游戏', exact: true }).click();
  await host.getByRole('button', { name: '选择作品加入工坊…', exact: true }).click();
  const roomPicker = host.getByRole('dialog', { name: '把房间作品加入我的工坊' });
  await expect(roomPicker).toBeVisible();
  await roomPicker.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(`分享前就有的卡-${stamp}`);
  const roomRow = roomPicker.locator('.work-picker-row').filter({ has: host.locator('strong', { hasText: `分享前就有的卡-${stamp}` }) });
  await expect(roomRow.locator('.work-picker-badge.is-overwrite'), '会覆盖现有作品（当前 rN）').toBeVisible();
  await expect(roomRow.getByRole('checkbox'), '会覆盖的默认不勾').not.toBeChecked();
  await roomRow.getByRole('checkbox').check();
  await expect(roomPicker).toContainText('会覆盖现有作品');
  await host.getByRole('button', { name: /^加入我的工坊（\d+ 项）$/ }).click();
  await expect(host.getByRole('status')).toContainText('覆盖了原本可编辑的作品');
  await host.getByRole('button', { name: '开始游戏', exact: true }).click();
  await expect(host.getByRole('heading', { name: '内容提案' })).toBeVisible();

  // ④ 参与者再提交一次，房主这次「加入本局房间」：房里收到后各席位都能构筑用它。
  await seatA.getByRole('button', { name: '开始游戏', exact: true }).click();
  await seatA.getByRole('button', { name: '选择作品提交…', exact: true }).click();
  const again = seatA.getByRole('dialog', { name: '选择要提交给房间的作品' });
  // FB-047 返工（真人 2026-11-11 23:55）：这张卡此刻还不在房里，所以它仍是默认勾选的那类；
  // 而房里已经有那份（建房时房主的整库进了房间）的「分享前就有的卡」必须默认不勾并写明原因。
  await expect(again.locator('.work-picker-row').filter({ hasText: `分享前就有的卡-${stamp}` }).getByRole('checkbox'), '房里已有那份默认不勾').not.toBeChecked();
  await expect(again.locator('.work-picker-row').filter({ hasText: `分享前就有的卡-${stamp}` }).locator('.work-picker-badge.is-same')).toHaveText('已在房间内 · 内容相同');
  await expect(again.getByRole('checkbox', { name: `选择 ${sharedTitle}` }), '房里没有的那张照常默认勾选').toBeChecked();
  await again.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await again.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(sharedTitle);
  await again.getByRole('checkbox', { name: `选择 ${sharedTitle}` }).check();
  await seatA.getByRole('button', { name: /^提交所选（\d+ 项）$/ }).click();
  await host.locator('.room-proposal').filter({ hasText: '分享者甲' }).getByRole('button', { name: '挑选加入房间…', exact: true }).click();
  const roomAdopt = host.getByRole('dialog', { name: '把这份提案的作品加入本局房间' });
  // 这张卡此时已经在房里（② 只是写进工坊，没进房），所以默认不勾的那条不适用；先取消再勾，数量确定。
  await roomAdopt.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await roomAdopt.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(sharedTitle);
  await roomAdopt.getByRole('checkbox', { name: `选择 ${sharedTitle}` }).check();
  await host.getByRole('button', { name: /^加入本局房间（\d+ 项）$/ }).click();
  await expect(host.getByRole('status')).toContainText('已加入本局房间');
  await expect(host.locator('.deck-row').filter({ hasText: sharedTitle })).toBeVisible();

  // ⑤ FB-047 返工：同一张卡现在房里已经有一份一字不差的，再走一遍提交与接纳，
  // 接纳面板里它必须默认不勾、写明「已在房间内 · 内容相同」，勾上之后摘要才复述这一项。
  await seatA.getByRole('button', { name: '开始游戏', exact: true }).click();
  await seatA.getByRole('button', { name: '选择作品提交…', exact: true }).click();
  const third = seatA.getByRole('dialog', { name: '选择要提交给房间的作品' });
  // FB-047 返工：这张卡 ④ 之后已经在房里了，所以提交面板里它一开始就不勾——原来那种「先全取消再单独勾」
  // 这一步这时反而会点不动（可见项一个都没勾，「取消勾选当前结果」是禁用的），正好当成本条的断言。
  await third.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(sharedTitle);
  await expect(third.getByRole('checkbox', { name: `选择 ${sharedTitle}` }), '房里已有那份不必再提交').not.toBeChecked();
  await expect(third.locator('.work-picker-row').filter({ hasText: sharedTitle }).locator('.work-picker-badge.is-same')).toHaveText('已在房间内 · 内容相同');
  await third.getByRole('checkbox', { name: `选择 ${sharedTitle}` }).check();
  await seatA.getByRole('button', { name: /^提交所选（1 项）$/ }).click();
  await host.locator('.room-proposal').filter({ hasText: '分享者甲' }).last().getByRole('button', { name: '挑选加入房间…', exact: true }).click();
  const dupAdopt = host.getByRole('dialog', { name: '把这份提案的作品加入本局房间' });
  await dupAdopt.waitFor();
  const dupRow = dupAdopt.locator('.work-picker-row').filter({ hasText: sharedTitle });
  await expect(dupRow.locator('.work-picker-badge.is-same'), '一字不差那份的徽标').toHaveText('已在房间内 · 内容相同');
  await expect(dupRow.getByRole('checkbox'), '一字不差那份默认不勾').not.toBeChecked();
  await dupRow.getByRole('checkbox').check();
  await expect(dupAdopt.getByRole('status')).toContainText('1 项已在房间内 · 内容相同');
  // 徽标的悬停说明要能讲清为什么默认没勾（真人复验时靠这句判断是不是他要的行为）。
  await expect(dupRow.locator('.work-picker-badge.is-same')).toHaveAttribute('title', /勾上不会改变房间/);
  await host.getByRole('button', { name: /^加入本局房间（\d+ 项）$/ }).click();
  // FB-047：房里那份一字不差，勾上的唯一一项不会重新落库；服务端按「房内已是同一份内容」跳过，
  // 只回「没有可加入的内容」，不再报「已加入本局房间」。等这条新提示出现也避免把上一段残留的旧 toast 当成结果。
  await expect(host.getByRole('status')).toContainText('没有可加入的内容');
  // 换第三个席位前先把甲的浏览器关掉：这条用例一共只保持两个页面，减轻后续用例启动浏览器的压力。
  await seatA.close();
  const seatB = await joinSeat('分享者乙');
  await expect(seatB.locator('.deck-row').filter({ hasText: sharedTitle }), '房里收下的作品同步给了别的席位').toBeVisible();
  await seatB.close();
  // ⑤ 重载后再看房主的工坊：两次「加入我的工坊」的作品都带只读徽标（本机的库状态只在重新载入时刷新）。
  await host.reload();
  await host.getByRole('button', { name: '内容工坊', exact: true }).click();
  await host.getByPlaceholder('搜索作品').fill('分享');
  for (const name of [sharedTitle, `分享前就有的卡-${stamp}`]) {
    await expect(host.locator('.work-card').filter({ hasText: name }).locator('.work-lock-badge'), `${name} 应为只读`).toBeVisible();
  }
  await host.close();
  // Browser lifetime belongs to the worker fixture; only close pages owned by this test.
});
