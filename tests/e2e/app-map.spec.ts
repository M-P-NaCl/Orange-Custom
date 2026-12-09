import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';




test('map workspace clears, rebuilds and saves routes while preserving spawn seats', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('内容工坊').click();
  await button('新地图').click();
  const canvas = page.locator('.map-workspace-svg');
  // FB-127: two-finger scrolling must reach the page; explicit pinch/Ctrl still zooms.
  const viewBox = await canvas.getAttribute('viewBox');
  const cancelled = await canvas.evaluate(node => !node.dispatchEvent(new WheelEvent('wheel', { deltaX: 4, deltaY: 37.5, bubbles: true, cancelable: true })));
  expect(cancelled).toBe(false);
  await expect(canvas).toHaveAttribute('viewBox', viewBox!);
  await canvas.dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
  await expect(canvas).not.toHaveAttribute('viewBox', viewBox!);
  await page.getByRole('button', { name: '适应整盘', exact: true }).click();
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
  // FB-097（玩家 2026-11-23：「制作地图过程中无法保存并弹出 definitions.0.spawns.5.0: Invalid…」）：
  // 少一席本来就该拦（那一档人数开不了局），坏的是话——原来抛的是 zod 的字段路径。这一一段钉三件事：
  // 出生点那一栏当场写明差第几席、「检查地图」那一页同一句、保存那句里不再出现字段路径。
  // 出生点那一栏只在「在图上点选出生点」那一页里，上面刚切去「检查地图」，这里先切回来。
  await button('在图上点选出生点').click();
  const seatFour = page.getByLabel('第 4 席');
  const seatFourValue = await seatFour.inputValue();
  await seatFour.selectOption('');
  await expect(page.locator('.map-edit-notice.warn'), '出生点那一栏要当场说清差哪一席').toContainText('6 人局的出生点还差 1 席没点（第 4 席）');
  await expect(page.locator('.map-edit-notice.warn')).not.toContainText('另外');
  // FB-097 追加（dev 2026-11-23 18:24：「弹出的提示过于冗长。推荐错误提示里仅弹错误信息，另外弹一条提示显示修复操作」）：
  // 错误与修法分成两条——赭色那条只说差哪一席，另起一条压淡的提示写去哪儿补。
  await expect(page.locator('.map-edit-notice.warn'), '错误那一句里不该再夹着修法').not.toContainText('在图上点选出生点');
  await expect(page.locator('.map-edit-notice.hint'), '修法另起一条').toContainText('在图上点选出生点');
  await button('检查地图').click();
  await expect(page.getByRole('button', { name: '6 人局的出生点还差 1 席没点（第 4 席）' })).toBeVisible();
  await expect(page.locator('.map-issue-fix'), '那一页也在每条问题下面另给一行怎么修').toContainText('在图上点选出生点');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  const blocked = await page.locator('.toast').innerText();
  expect(blocked).toContain('6 人局的出生点还差 1 席没点（第 4 席）');
  expect(blocked, '真人那张截图里的字段路径不该再出现在界面上').not.toContain('definitions.');
  // 保存拦下那一条：第一行只有错误，修法在第二行（同一个提示条里两行，不再挤成一句长话）。
  const toastLines = await page.locator('.toast-copy > span').allInnerTexts();
  expect(toastLines, '提示条两行：错在哪＋怎么修').toHaveLength(2);
  expect(toastLines[0]).not.toContain('在图上点选出生点');
  expect(toastLines[1], '另起那一行写怎么补').toContain('在图上点选出生点');
  // 实拍一条（由这条用例现截）：保存被拦下那一刻的提示条，两行都在画面里。
  await page.locator('.toast').screenshot({ path: '.cache/screenshots/fb097/save-error-and-fix-toast.png' });
  // 补回那一席就存得下去——这条同时防「把合法数据也判死」。上面又切去了「检查地图」，先回出生点那一栏。
  await button('在图上点选出生点').click();
  await seatFour.selectOption(seatFourValue);
  // 补齐之后那句警告就该收掉（防的是把合法数据也判死）。这里不再点保存：下面本来就还有一次改名保存，
  // 同一份作品连写三次会让那次改名落不进库（这条流程保存两次才稳）。
  await expect(page.locator('.map-edit-notice.warn'), '补齐之后那句警告就该收掉').toHaveCount(0);
  // FB-097 追加（dev 2026-11-23 23:34：「虽然分开了，但是相同的操作提示显示了复数次。需要合并相同的提示」）：
  // 玩家那种坏法（删掉一张正当出生点的格子）会把**同一席在每一档里**都清成空串，于是错误按人数档各一句、
  // 修法却是同一句话。这里连着把 6／7／8 三档的第 4 席清空，钉两处合并：「检查地图」那一页同一句修法只出现
  // 一行（三句错误照旧各列一条），保存那条提示的第二行也只念一遍。
  const profilePicker = page.getByLabel('出生点配置');
  const seatValues = new Map<string, string>();
  for (const count of ['6', '7', '8']) {
    await profilePicker.selectOption(count);
    const seat = page.getByLabel('第 4 席');
    seatValues.set(count, await seat.inputValue());
    await seat.selectOption('');
  }
  await button('检查地图').click();
  for (const count of ['6', '7', '8']) {
    await expect(page.getByRole('button', { name: `${count} 人局的出生点还差 1 席没点（第 4 席）` }), `${count} 人那一档那句错误要还列着`).toBeVisible();
  }
  await expect(page.locator('.map-issue-fix'), '同一句修法在这一页只写一行，不跟着档位重复').toHaveCount(1);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  const merged = await page.locator('.toast-copy > span').allInnerTexts();
  expect(merged, '提示条仍是「错在哪」＋「怎么修」两行').toHaveLength(2);
  for (const count of ['6', '7', '8']) expect(merged[0], `${count} 人那一档的错误仍在第一行`).toContain(`${count} 人局的出生点还差 1 席没点（第 4 席）`);
  expect(merged[1].split('在图上点选出生点').length - 1, '第二行不把同一句修法念三遍').toBe(1);
  await page.locator('.toast').screenshot({ path: '.cache/screenshots/fb097/merged-fix-toast.png' });
  // 补回去：后面那次改名保存与沙盒六席都要按配齐走。
  await button('在图上点选出生点').click();
  for (const count of ['6', '7', '8']) {
    await profilePicker.selectOption(count);
    await page.getByLabel('第 4 席').selectOption(seatValues.get(count)!);
  }
  await expect(page.locator('.map-edit-notice.warn'), '补回来之后那句警告当场收掉').toHaveCount(0);
  // 档位切回 6 人：那颗「对局沙盒」起的是**当前那一档**人数的局，下面那几步按六席断言。
  await profilePicker.selectOption('6');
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
  // FB-123（真人 2026-11-30）：图例那两句说明收在「地图图例」折叠行后面那颗问号的 title 里（悬停才显示），
    // 所以这两条钉的是 title；正文只剩 18 类格子加旗帜那一句。
    const legendTip = legend.locator('summary .help-tip');
    await expect(legendTip).toHaveAttribute('title', /图标带 » ＝这格还会让你再移动一段/);
  await expect(legendTip).toHaveAttribute('title', /家园格在对局里填的是那位玩家的席位色/);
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


// DEV-173（真人 2026-12-09）：地图「背景图片」——作品文件只存链接与摆放参数（图片不进文件），
// 运行时按链接加载。这条走查钉编辑器那一侧：链接落盘才画、缩放／平铺／位置当场预览、
// 非网络连接拦下来、撤销与清除都到位。对局那一侧（同一层同一几何）见 app-sandbox 那条。
test('the map background previews scale, tile and position live (DEV-173)', async ({ page }) => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://bg.example/bg-test.png', route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  const canvas = page.locator('.map-workspace-svg');
  const inspector = page.locator('.map-workspace-inspector');
  await page.getByRole('button', { name: '地图设置', exact: true }).click();
  const urlInput = page.getByLabel('图片链接');
  const scaleInput = page.getByLabel('缩放（%）');
  await expect(inspector.getByText('没有背景。')).toBeVisible();
  await expect(canvas.locator('[data-background]')).toHaveCount(0);

  // 不是网络连接的链接不落盘，提示当场说清口径。
  await urlInput.fill('bg.png');
  await urlInput.press('Enter');
  await expect(page.locator('.map-edit-notice')).toContainText('背景图片的链接无效');
  await expect(canvas.locator('[data-background]')).toHaveCount(0);

  // 有效链接：Enter 落盘后画布立刻画出背景（单张摆放；这张探针图原始尺寸 1×1）。
  await urlInput.fill('https://bg.example/bg-test.png');
  await urlInput.press('Enter');
  const single = canvas.locator('image.map-background');
  await expect(single).toHaveAttribute('href', 'https://bg.example/bg-test.png');
  await expect(single).toHaveAttribute('width', '1');
  await expect(inspector.getByText('图片原始尺寸 1 × 1。')).toBeVisible();
  // DEV-176：背景图之上连线压得住——每条路线一圈白色晕圈（起手图 8 条路线＝8 圈），线身与箭头另走深色／黑描边。
  await expect(canvas.locator('.board-route-halo')).toHaveCount(8);
  await expect(canvas.locator('.map-route-line')).toHaveCount(8);

  // 缩放 200% → 图片按原始尺寸的等比放大成 2×2。
  await scaleInput.fill('200');
  await expect(single).toHaveAttribute('width', '2');
  // 位置 X → 图片左上角落在「棋盘矩形左上角＋偏移」上（起手图的矩形从 0,0 起）。
  await page.getByLabel('位置 X').fill('40');
  await expect(single).toHaveAttribute('x', '40');

  // 平铺 → 换成铺满棋盘矩形的 pattern，单张那层退场。
  await page.getByLabel('平铺').check();
  const tile = canvas.locator('rect.map-background');
  await expect(tile).toHaveAttribute('data-background', 'tile');
  await expect(tile).toHaveAttribute('fill', /url\(#.*-background\)/);
  await expect(single).toHaveCount(0);

  // 撤销退回平铺之前那一步摆放（仍是 200%、位置 X=40 的单张）。
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(tile).toHaveCount(0);
  await expect(single).toHaveAttribute('width', '2');
  await expect(single).toHaveAttribute('x', '40');

  // DEV-174（真人同日第二轮：「纯文本控制位置大小太难操作」）：画布直接操作——拖虚线框＝移动。
  // 网格吸附默认开着，偏移吸附到 24 格距（与「在图上放置标题」同一把尺）。
  // 先把背景挪进取景框内（探针实测过：贴在 (40,0) 时虚线框落在「适应整盘」的取景之外、
  // 甚至压在左侧栏下面，指针根本够不着）——拖拽这一档要在看得见的地方做。
  await page.getByLabel('位置 X').fill('260');
  await page.getByLabel('位置 Y').fill('160');
  await expect(single).toHaveAttribute('x', '260');
  await expect(single).toHaveAttribute('y', '160');
  const frame = canvas.locator('[data-bg-frame]');
  await expect(frame).toHaveCount(1);
  const frameBox = (await frame.boundingBox())!;
  await page.mouse.move(frameBox.x + frameBox.width / 2, frameBox.y + frameBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(frameBox.x + frameBox.width / 2 + 96, frameBox.y + frameBox.height / 2 + 48, { steps: 8 });
  await page.mouse.up();
  // 抬手那一次才落盘（React 重渲是异步的），带重试地等它离开原位再核吸附。
  await expect(single).not.toHaveAttribute('x', '260');
  const movedX = await single.getAttribute('x');
  expect(Number(movedX) % 24, '偏移吸附到格距').toBe(0);

  // 拖 SE 角手柄＝等比缩放（锚在 NW 角）——图片变大。
  const handle = canvas.locator('[data-bg-handle="se"]');
  const handleBox = (await handle.boundingBox())!;
  const widthBefore = Number(await single.getAttribute('width'));
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 80, handleBox.y + handleBox.height / 2 + 80, { steps: 8 });
  await page.mouse.up();
  expect(Number(await single.getAttribute('width')), '拖角把图片放大了').toBeGreaterThan(widthBefore);

  // 两项简单调整：整体透明度是整层滑条；颜色蒙版勾上才出颜色与强度两项。
  // DEV-175：滑条两端顶到头——与对局那颗镜头滑条同一套自绘手法（appearance:none，滑块中心走满轨道）。
  expect(await page.getByLabel('整体透明度（%）').evaluate(node => getComputedStyle(node).appearance)).toBe('none');
  await page.getByLabel('整体透明度（%）').fill('50');
  await expect(canvas.locator('g.map-background-layer')).toHaveAttribute('opacity', '0.5');
  await page.getByLabel('颜色蒙版').check();
  const tint = canvas.locator('rect.map-background-tint');
  await expect(tint).toHaveCount(1);
  await expect(tint).toHaveAttribute('fill', '#dc8555');
  await page.getByLabel('蒙版强度（%）').fill('30');
  await expect(tint).toHaveAttribute('opacity', '0.3');
  await page.getByLabel('颜色蒙版').uncheck();
  await expect(tint).toHaveCount(0);

  // 清除背景：整条配置撤掉，画布与状态行都回到「没有背景」。
  await page.getByRole('button', { name: '清除背景', exact: true }).click();
  await expect(canvas.locator('[data-background]')).toHaveCount(0);
  await expect(inspector.getByText('没有背景。')).toBeVisible();
  await expect(urlInput).toHaveValue('');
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


test('the board center lists six events in two lines and collapses the rest behind a full list (FB-100)', async ({ page, request }) => {
  // 真人 2026-11-23 18:33：「目前场景事件超过4个时地图上只会显示4个。如果空间上不允许显示更多的话，
  // 添加『+2』一类的数字进行收起，并提供更多方式确认目前的所有场景事件。」
  // 取证之后根因不在「装不下」：圆盘里的清单本来就排得下两行八项（一行四个，再多收成「等 N 项」），
  // 坏在工坊「地图设置」那块预览——MapCanvas 在标题下方**固定 43**的位置另画了一行「牌堆 XX 张」，
  // 而清单第二行在 35：两项一过四，第二行就与那一行叠在一起，看着就像只画得出四个。
  // 现在这一行交回 BoardTitle 一起排（有清单时它自己挪到清单之下），并给收起来的清单挂一份全量名单在原生 title 上。
  const { hostKey } = await (await request.get('/api/config')).json();
  const allEvents = ['regeneration', 'charity', 'randomWarp', 'miracle', 'airRaid', 'battlefield', 'sprint', 'freeze', 'goo', 'amplify'];
  const library = await (await request.get('/api/library')).json();
  const source = library.definitions.find((item: { kind: string }) => item.kind === 'map');
  expect(source, '库里要有一张内置地图可抄').toBeTruthy();
  const postMap = async (count: number) => {
    const definition = { ...structuredClone(source), id: `fb100-map-${count}`, name: `FB100 探针图 ${count}`, events: allEvents.slice(0, count) };
    const posted = await request.post('/api/library', {
      headers: { 'X-Forge-Key': hostKey },
      data: { format: 'orange-forge', version: 1, name: definition.name, definitions: [definition] },
    });
    expect(posted.ok(), await posted.text()).toBe(true);
    await page.goto('/');
    await page.getByRole('button', { name: '内容工坊', exact: true }).click();
    await page.getByRole('heading', { name: definition.name, exact: true }).click();
    await page.getByRole('button', { name: '地图设置', exact: true }).click();
    return page.locator('.board-center');
  };
  const centerSix = await postMap(6);
  await expect(centerSix).toBeVisible();
  const six = await centerSix.evaluate((node: SVGGElement) => {
    const lines = [...node.querySelectorAll('.map-center-events')].map(el => {
      const box = el.getBoundingClientRect();
      return { text: el.textContent ?? '', top: box.top, bottom: box.bottom };
    });
    const deckLine = node.querySelector('.map-center-sub');
    const deck = deckLine?.getBoundingClientRect();
    return { lines, deck: deck ? { top: deck.top, bottom: deck.bottom, text: deckLine?.textContent ?? '' } : null };
  });
  expect(six.lines, '六项要排成两行').toHaveLength(2);
  expect(six.lines[1].text, '第五、第六项写在第二行，不是被吞掉').toBe('空袭 · 战场');
  expect(six.deck?.text, '牌堆那一行仍在').toContain('牌堆');
  const overlap = Math.min(six.lines[1].bottom, six.deck!.bottom) - Math.max(six.lines[1].top, six.deck!.top);
  expect(overlap, '清单第二行与「牌堆 XX 张」那一行不许再叠在一起（改之前这两行差 8px、字高约 11px）').toBeLessThan(1);
  await page.locator('.map-workspace-svg').screenshot({ path: '.cache/screenshots/fb100/board-center-6-events.png' });

  // 十项：前两行八项写出来，剩下的收成「等 2 项」，并把**全量**名单挂在原生 title 里（鼠标停在清单上就能看全）。
  const centerTen = await postMap(10);
  const ten = await centerTen.evaluate((node: SVGGElement) => ({
    lines: [...node.querySelectorAll('.map-center-events')].map(el => el.textContent ?? ''),
    titles: [...node.querySelectorAll('title')].map(el => el.textContent ?? ''),
  }));
  expect(ten.lines.join(''), '多于两行要收成「等 N 项」').toContain('等 2 项');
  expect(ten.titles.join(''), '收起来的那两项停在鼠标上就看得到').toContain('黏液');
  expect(ten.titles.join(''), 'title 里是十项全量').toContain('强化');
  await page.locator('.map-workspace-svg').screenshot({ path: '.cache/screenshots/fb100/board-center-10-events.png' });
});
