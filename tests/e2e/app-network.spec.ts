import { match } from './presentation.helpers';
import { DEFAULT_REGION, type Region } from '../../src/shared/regions';
import { roomURL } from './fixtures';
import { test, expect } from './fixtures';
import { readFileSync } from 'node:fs';
import { PROTOCOL_VERSION, RULE_VERSION } from '../../src/shared/types';

import { playPage, fillDeck } from './app.helpers';

test('public relay controls and client entry', async ({ page }) => {
  let phase = 'closed';
  const code = 'ABCDEF0123456789';
  await page.route('**/api/config', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), relayUrl: 'https://relay.example.test' } });
  });
  await page.route('**/api/relay/status?*', route => route.fulfill({ json: { configured: true, phase, ...(phase === 'online' ? { code } : {}) } }));
  await page.route('**/api/relay/start', route => { phase = 'online'; return route.fulfill({ json: { configured: true, phase, code } }); });
  await page.route('**/api/relay/stop', route => { phase = 'closed'; return route.fulfill({ json: { configured: true, phase } }); });
  await playPage(page);
  await page.getByRole('button', { name: '公网联机', exact: true }).click();
  await page.getByLabel('公网房间码').fill('abcdef0123456789');
  await expect(page.getByLabel('公网房间码')).toHaveValue(code);
  await expect(page.getByRole('button', { name: '加入房间', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '局域网联机', exact: true }).click();
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await page.getByRole('button', { name: '开启公网联机', exact: true }).click();
  await expect(page.getByLabel('公网房间码')).toHaveValue(code);
  await page.getByRole('button', { name: '关闭公网联机', exact: true }).click();
  await expect(page.getByRole('button', { name: '开启公网联机', exact: true })).toBeVisible();
});

test('two players connect, synchronize custom content, start and reconnect', { tag: '@smoke' }, async ({ browser }) => {
  const hostContext = await browser.newContext(); const guestContext = await browser.newContext();
  const host = await hostContext.newPage();const guest = await guestContext.newPage();
  await playPage(host);await host.getByLabel('玩家昵称').fill('房主旅人');await host.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(host.locator('.room-info-strip')).toBeVisible();
  const code = (await host.locator('.room-info-strip strong').textContent())!.replace('房间码 ', '').trim();
  await playPage(guest);await guest.getByLabel('玩家昵称').fill('朋友旅人');await guest.getByLabel('房主地址').fill(new URL(roomURL()).host);await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();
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
  await sharePicker.getByPlaceholder('搜索名称、ID、作者、标签或说明').fill(title);
  await sharePicker.getByRole('checkbox', { name: `选择 ${title}` }).check();
  await guest.getByRole('button', { name: /^提交所选（\d+ 项）$/ }).click();
  await expect(guest.getByRole('status')).toContainText('已提交');
  await expect(host.locator('.room-proposal').filter({ hasText: '朋友旅人' })).toBeVisible();
  await host.locator('.room-proposal').filter({ hasText: '朋友旅人' }).getByRole('button', { name: '挑选加入房间…', exact: true }).click();
  const hostPicker = host.getByRole('dialog', { name: '把这份提案的作品加入本局房间' });
  await expect(hostPicker).toBeVisible();
  // 这份提案只有一件作品，勾上它再接纳。
  await hostPicker.getByRole('checkbox', { name: `选择 ${title}` }).check();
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
  await guest.getByLabel('房主地址').fill(new URL(roomURL()).host);await guest.getByLabel('房间码', { exact: true }).fill(code);await guest.getByRole('button', { name: '加入房间', exact: true }).click();await expect(guest.locator('.game-page')).toBeVisible();await expect(guest.locator('.hand-heading')).toContainText('你的手牌');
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
  // FB-094 收尾期间把这条的预算单独抬到 90 秒（全局默认 45 秒）：FB-095 打乱走位之后，房主那一手可能要等
  // 最多三位补位 CPU 各走完一整手带演出的回合才轮到，实测这条整条 12～42 秒，45 秒的默认值已经不是余量而是天花板。
  // 判据本身没放宽：该等的还是等（每处等待的上限写在各自那一段的注释里）。
  test.setTimeout(90_000);
  const hostContext = await browser.newContext(); const host = await hostContext.newPage();
  await playPage(host); await host.getByLabel('玩家昵称').fill('房主旅人'); await host.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(host.locator('.room-info-strip')).toBeVisible();
  const code = (await host.locator('.room-info-strip strong').textContent())!.replace('房间码 ', '').trim();

  // FB-007：房主移出等待室的玩家，被移出的网页退回加入页并得到明确提示。
  const kickContext = await browser.newContext(); const kicked = await kickContext.newPage();
  await playPage(kicked); await kicked.getByLabel('玩家昵称').fill('被踢旅人'); await kicked.getByLabel('房主地址').fill(new URL(roomURL()).host); await kicked.getByLabel('房间码', { exact: true }).fill(code); await kicked.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(host.locator('.seat-row').filter({ hasText: '被踢旅人' })).toBeVisible();
  await host.getByRole('button', { name: '移出', exact: true }).click();
  await expect(host.locator('.seat-row').filter({ hasText: '被踢旅人' })).toHaveCount(0);
  await expect(kicked.locator('.connect-form')).toBeVisible();
  await expect(kicked.getByRole('status')).toContainText('你已被房主移出房间');
  await kickContext.close();

  // FB-009：房主设置思考限时，房间信息条即时同步。
  // 真人 2026-11-20 20:43「样式统一」之后这块不再有「标题在左」的 .turn-timer-setting 专属皮肤，
  // 思考限时与其他三项同一个格子，按 label 取词就能定位。
  // DEV-298：对局设置整块默认收起，先点开标题才动得到里面那几格。
  await host.locator('.lobby-match-settings > summary').click();
  await expect(host.locator('.lobby-match-settings')).toHaveAttribute('open');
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
  // FB-089（真人 2026-11-23 10:43）与 FB-091（同日 10:51）在这一栏里又添了两格（卡组数量、游戏节奏），
  // DEV-205（真人 2026-12-15）又添一格「允许使用起步卡」，一律走 FB-087 定下的那一档格子，所以判据套在七格上。
  await expect(fields).toHaveCount(7);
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
  // DEV-188：「地图」那一格的旧下拉换成了触发按钮＋窗口，这块的参照改取面板里原本就有的那颗 select——
  // 思考限时那一格自 FB-087 起就是全局皮肤的那一份；FB-089／FB-091 添进来的两格必须与它一字不差，
  // 数字输入框也同在这一套全局皮肤里（改前就是拿地图下拉当参照比的同一件事）。
  const referenceSelect = await host.getByLabel('思考限时').evaluate(node => {
    const style = getComputedStyle(node as HTMLElement); return { font: style.fontSize, padding: style.padding };
  });
  expect(new Set(fieldShape.map(shape => shape.width)).size).toBe(1);
  // 这一栏的宽度排得下两列；DEV-205 添到七格之后排四行、末行一格（再窄会自动收成一行，所以只钉「不超过四行」）。
  const fieldRows = [...new Set(fieldShape.map(shape => shape.top))];
  expect(fieldRows.length).toBeLessThanOrEqual(4);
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
    expect(shape.font).toBe(referenceSelect.font);
    expect(shape.padding).toBe(referenceSelect.padding);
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
  // DEV-298：这颗按钮落在两层 details 里——场地事件折叠（FB-076）＋「对局设置」整块折叠（真人 2027-01-01）。
  await expect(resetToMap.locator('xpath=ancestor::details')).toHaveCount(2);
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
  await playPage(late); await late.getByLabel('玩家昵称').fill('后来的旅人'); await late.getByLabel('房主地址').fill(new URL(roomURL()).host); await late.getByLabel('房间码', { exact: true }).fill(code); await late.getByRole('button', { name: '加入房间', exact: true }).click();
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

  // FB-008：浏览器不占席位也能进房；开局后自动进入只读观战。访客页走局域网联机端口。
  const viewerContext = await browser.newContext(); const viewer = await viewerContext.newPage();
  await viewer.goto(`${roomURL()}/join?room=${code}`);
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
  // FB-009：待操作一方看到倒计时。FB-095（开局抽出手次序）之后**第一手不一定轮到房主**，而这份倒计时只在
  // 轮到自己那一手时才渲染——以前这句必绿是因为房主总是第一手，现在得等补位的那几手 CPU 自己走完。
  // 40 秒是按「最多三位 CPU 各走一手」留的宽裕上限：本波改完之后单跑这条 3 次全绿，整条每次 20～25 秒。
  await expect(host.locator('.turn-timer')).toContainText('剩', { timeout: 40_000 });
  // FB-008：他人（CPU）回合里观战端也必须跟着刷新，而不是憋到轮到主视角才跳变。
  const hostMove = host.getByRole('button', { name: '掷骰前进', exact: true });
  await expect(viewer.locator('.turn-label strong')).toHaveText('房主旅人');
  // Observe each rendered label before advancing: a fast CPU turn can finish between RPCs.
  await viewer.evaluate(() => {
    const initial = document.querySelector('.turn-label strong')?.textContent;
    delete document.documentElement.dataset.verifiedTurnChanged;
    const observer = new MutationObserver(() => {
      const current = document.querySelector('.turn-label strong')?.textContent;
      if (current && current !== initial) {
        document.documentElement.dataset.verifiedTurnChanged = 'true';
        observer.disconnect();
      }
    });
    observer.observe(document.querySelector('.game-page')!, { subtree: true, childList: true, characterData: true });
  });
  await hostMove.click();
  const rollDice = host.getByRole('button', { name: '点击掷骰', exact: true });
  // Functional verification uses automatic dice and no presentation dwell.
  // Manual dice and visual release timing belong to the presentation project.
  // Landing can generate another manual roll before the CPU turn starts.
  // FB-094 收尾①（真人 2026-11-23 15:5x 选的方案）：这条 poll 原本只补点「点击掷骰」，于是房主一旦撞上
  // 「选择一张战斗卡，或跳过」那一步（实拍现场就是这样：日志写着「房主旅人 向 野怪 发起战斗」），回合就一直
  // 交不出去——服务端要**等满那一档思考限时**（这条为 FB-009 设的是最短一档 15 秒）才替真人席位代打，
  // 而浏览器没追平演出时那段倒计时根本不开始走（上限 12 秒，`server/rooms.ts:641~645`），最坏 27 秒 > 20 秒预算。
  // 现在把三种「只是把当下这一手推下去、不改变走向」的按钮一起顺手点掉：「点击掷骰」（手动掷骰）、
  // 「不使用卡片」（战斗里不出卡，攻击与伤害照旧）、「继续前进」（应战那一步选不打）。
  // 判据没动：还是等「轮到下一位」，只是不再靠服务端超时代打去解自己的死锁。
  const pushOnes = [rollDice,
    host.getByRole('button', { name: '掷骰前进', exact: true }).first(),
    host.getByRole('button', { name: '不使用卡片', exact: true }).first(),
    host.getByRole('button', { name: '继续前进', exact: true }).first()];
  // 还有一种收尾要挑的是**卡片**而不是按钮：回合结束整理时手牌超上限（实拍里那句是「手牌 4/3，选择一张丢弃」）。
  // 只在标题带「丢弃」的那份弹窗里点第一张，别的地方不乱点（别的弹窗里点卡会走进「使用卡片」那一步）。
  const discardCard = host.locator('.card-choice').filter({ hasText: '丢弃' }).locator('.hand-card').first();
  // 点之前必须先看它**可用不可用**：实拍那次「掷骰前进」灰着（要等这一次损失掷骰掷完），而 Playwright 的
  // click 会一直等它变成可点——一次采样就能把 20 秒预算吃掉一大半，反而比原先更容易红（本波加宽按钮清单的
  // 第一版就是这么红的，8 连跑红了三次）。所以这里先 visibility 再 enabled，单次点击最多等 2 秒。
  const tap = async (target: typeof rollDice) => {
    if (!(await target.isVisible().catch(() => false))) return;
    if (!(await target.isEnabled().catch(() => false))) return;
    await target.click({ timeout: 2_000 }).catch(() => {});
  };
  // Retain brief, actually rendered CPU turns while driving pending human decisions.
  const handedOver = () => viewer.evaluate(() => document.documentElement.dataset.verifiedTurnChanged === 'true');
  await expect.poll(async () => {
    if (await handedOver()) return true;
    for (const button of pushOnes) {
      await tap(button);
      if (await handedOver()) return true;
    }
    await tap(discardCard);
    return handedOver();
  }, { timeout: 40_000 }).toBe(true);
  await expect(viewer.getByLabel('对局日志，最新记录在前')).toContainText('轮到');
  // FB-005：房主掉线后，观战端出现醒目的断线横幅（随后 CPU 代打）。
  await hostContext.close();
  await expect(viewer.locator('.offline-banner')).toContainText('房主旅人');
  await viewerContext.close();
});

test('only the actor can adjust; confirmed region appears to observers and clears after the effect', async ({ page, browser }) => {
    const actor = await match(page, true, false);
    const guest = await browser.newPage();
    const observer = await match(guest, true, false);
    observer.view.you = 'spectator';
    const region: Region = { ...DEFAULT_REGION, references: 0, movable: true, x: 450, y: 380, angle: 0, size: 180, aperture: 120, width: 48 };
    actor.view.pending = { id: 'area-evaluation', actor: 'u0', kind: 'area', label: '选定区域', area: region, options: [{ value: '[450,380,0]', label: '确认区域' }] };
    observer.view.pending = { ...actor.view.pending, area: undefined, options: [] };
    actor.update();
    observer.update();
    await expect(page.getByRole('dialog', { name: '选定区域', exact: true })).toBeVisible();
    await expect(guest.getByRole('dialog', { name: '选定区域', exact: true })).toHaveCount(0);
    await expect(guest.locator('.region-overlay')).toHaveCount(0);
    // 现场调好的位置不能被一次不相干的房间推送抹掉：这里用另一席位来了一句聊天当那次推送
    // （`update()` 走的是服务端 broadcast 同一条路，客户端每收一次就重新解析出一份新对象）。
    const regionDialog = page.getByRole('dialog', { name: '选定区域', exact: true });
    const originX = regionDialog.getByLabel('原点 X');
    await originX.fill('520');
    actor.room.chat = [{ id: 'chatter', from: 'u1', name: '对面旅人', text: '我先想想', at: Date.now() }];
    actor.update();
    await expect(page.locator('.chat-entry p')).toHaveText('我先想想');
    await expect(originX).toHaveValue('520');
    await regionDialog.getByRole('button', { name: '确认区域', exact: true }).click();
    await expect.poll(() => actor.commands.at(-1)?.value).toBe('[520,380,0]');
    delete actor.view.pending;
    delete observer.view.pending;
    actor.view.areaDisplay = region;
    observer.view.areaDisplay = region;
    actor.update();
    observer.update();
    await expect(guest.locator('.region-overlay')).toHaveCount(1);
    await expect(page.locator('.region-overlay')).toHaveCount(1);
    delete actor.view.areaDisplay;
    delete observer.view.areaDisplay;
    actor.update();
    observer.update();
    await expect(guest.locator('.region-overlay')).toHaveCount(0);
    await expect(page.locator('.region-overlay')).toHaveCount(0);
    await guest.close();
});
