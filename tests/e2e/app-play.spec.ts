import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';


import { playPage, fillDeck } from './app.helpers';

test('the player panel displays held gift cards', { tag: '@smoke' }, async ({ page }) => {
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
  // Functional verification has no presentation dwell; wait for readiness, not animation time.
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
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

test('the board lists the field events the room actually enabled, not the map ones (FB-100)', async ({ page }) => {
  // dev 2026-11-23 23:33 第二轮原话：「并不是只能显示4个事件，而是显示的事件并非房间设置启用的事件，
  // 而是地图原本的事件（之前选用的地图正好是4个事件而已）。需要显示的是实际房间设置采用的事件。」
  // 上一轮治的是工坊预览那两行重叠，这一条治的是**读的那一份**：房主覆盖过的那份清单只写进引擎自己那份
  // 克隆目录（engine/game.ts 开局那一刻），联机时浏览器上的 game.catalog 是按内容哈希从房间作品重建的
  // （src/client/useRoom.ts），那份克隆不下发 —— 于是圆盘与右栏读回来的还是地图自带的两项。
  // 所以这条必须走真实联机路径（建房→开局），单机沙盒撞不到（那边 catalog 就是引擎那份）。
  // 选法刻意留两处「只有照房间才看得见」与一处「只有照地图才看得见」：
  // 地图自带 再生＋慈善，房主取消慈善、另勾五项 → 圆盘与右栏都要写这六项，且不出现慈善。
  await page.setViewportSize({ width: 1440, height: 900 });
  await playPage(page);
  await page.getByLabel('玩家昵称').fill('圆盘旅人');
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(page.locator('.room-info-strip')).toBeVisible();
  const settings = page.locator('.lobby-match-settings');
  const eventBlock = settings.locator('.match-settings-events');
  await eventBlock.locator('> summary').click();
  const picks = eventBlock.locator('.field-event-picks');
  // 内置地图那两项本来勾着（与 1433 行那条同一事实），取消慈善、再勾五项地图没有的。
  await picks.locator('label').filter({ hasText: '慈善' }).click();
  for (const name of ['空袭', '战场', '疾行', '冰冻', '黏液']) {
    await picks.locator('label').filter({ hasText: name }).click();
  }
  await expect(picks.locator('input:checked')).toHaveCount(6);
  await eventBlock.locator('> summary').click();
  await expect(eventBlock.locator('> summary')).toContainText('已覆盖 · 发动 6 项');
  await fillDeck(page);
  await page.getByRole('button', { name: '我准备好了' }).click();
  await page.getByRole('button', { name: '开始对局' }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  // 右栏那块「场地事件」清单：要的是这一局实际采用的六项，一项不多一项不少。
  const sidebar = page.locator('.field-events');
  await expect(sidebar.locator('span')).toHaveText(['再生', '空袭', '战场', '疾行', '冰冻', '黏液']);
  await expect(sidebar, '取消掉的地图自带项不该还挂在清单里').not.toContainText('慈善');
  // 中央圆盘那份清单：六项要排成两行（一行四个），第五、第六项在第二行——
  // 改之前这里画的是地图自带那两项，第二行根本不存在。
  const boardLines = await page.locator('.board-center .map-center-events').evaluateAll(nodes => nodes.map(node => ({
    text: node.textContent ?? '',
    active: [...node.querySelectorAll('tspan')].filter(span => span.classList.contains('map-center-event-active')).map(span => span.textContent ?? ''),
  })));
  expect(boardLines, '圆盘里那两行是房间的六项，不是地图的两项').toHaveLength(2);
  expect(boardLines[1].text, '第五、第六项写在第二行').toContain('冰冻');
  expect(boardLines[1].text, '第六项也在圆盘里').toContain('黏液');
  expect(boardLines.map(line => line.text).join(' '), '前四项排在第一行').toContain('疾行');
  await page.locator('.game-board').screenshot({ path: '.cache/screenshots/fb100/room-events-board.png' });
  // 生效标记仍交回引擎那份 activeFieldEvents 画：再生的周期是第五章一次（engine/fields.ts 的 FIELD_PERIOD），
  // 所以第一章这一局没有任何项在跑，清单里一项都不该亮。本波没动那条判据。
  await expect(sidebar.locator('span.is-active'), '第一章没有到点的场地事件').toHaveCount(0);
});
