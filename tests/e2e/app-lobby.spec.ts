import { roomURL } from './fixtures';
import { test, expect, type Page } from './fixtures';


import { samplePack, toCatalog } from '../../src/shared/sample';
import { playPage, fillDeck } from './app.helpers';

test('LAN is the only connection option and cloud control is unavailable', async ({ page, request }) => {
  await page.addInitScript(() => localStorage.setItem('forge-photon-token:retired:hk:host', 'old-seat'));
  await playPage(page);
  await expect(page.getByRole('button', { name: '创建房间', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Photon 公网联机' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('forge-photon-token:retired:hk:host'))).toBeNull();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByLabel('Photon App ID')).toHaveCount(0);
  expect((await request.get('/api/photon')).status()).toBe(404);
  const { hostKey } = await (await request.get('/api/config')).json();
  expect((await request.post('/api/photon', { headers: { 'X-Forge-Key': hostKey }, data: { action: 'reset' } })).status()).toBe(404);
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
    const suffix = location.origin.replace('http', 'ws') + '/room';
    const key = `forge-host-rooms:${suffix}`;
    const [{ token }] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(`forge-token:${suffix}`, token);
    localStorage.removeItem(key);
  });

  await playPage(page);
  await expect(resume).toBeVisible();
  await expect(page.locator('.saved-room-time')).toBeVisible();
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
  await expect(page.locator('.saved-room-time')).not.toContainText('未知');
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
  await orphan.getByLabel('房主地址').fill(new URL(roomURL()).host);
  await orphan.getByLabel('房间码', { exact: true }).fill(newCode);
  await orphan.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(orphan.getByRole('status')).toContainText('房间不存在');
  await orphan.context().close();
});


// FB-088（真人 2026-11-23 10:41：「增加“卡组预设”功能……进入房间时可以一键设置好本局的卡组。入口在工坊与首页
// 都提供一个」）、FB-089（同日 10:43：「可以决定每一个玩家给卡组投入10张还是20张卡片」）、FB-090（同日 10:47：
// 「将那些卡片在房间的卡组构筑中隐藏」）在浏览器那一侧的走查：攒预设 → 一键套用 → 牌位档位与内容闸门 → 节奏档位。
// 高速节奏的引擎效果（星星与抽卡翻倍、跳 2／4 级、Boss 5 级）钉在 tests/match-tempo.test.ts，这条只管界面接得上。
test('each seat picks deck presets from its own browser, never the host\'s list (FB-088)', async ({ browser }) => {
  // 多人局里「那位非房主席位看到的预设是谁的」——这条把口径钉住：预设是**这台浏览器**的站点数据，
  // 不进协议、不进房间内容，所以两边各看各的；服务端只收到套用后那份卡组。
  // 两份上下文＝两份独立站点数据（与真实两个人各开一台电脑等价），预设直接写进站点数据，
  // 省掉在概览页逐张点十次（写站点数据这条路本身由 tests/deck-presets.test.ts 钉着）。
  const hostContext = await browser.newContext(); const seatContext = await browser.newContext();
  const host = await hostContext.newPage(); const seat = await seatContext.newPage();
  const carryable = Object.values(toCatalog(samplePack()).cards).filter(card => !card.hyper && card.maxCopies > 0);
  const writePreset = async (page: Page, name: string, cards: string[]) => {
    const key = `preset-${name}`;
    // 同一个 context 里可能要写两份（②那份合规、③那份含房里没有的作品），所以按累积写、不是覆盖写。
    const previous = await page.evaluate((storageKey) => window.localStorage.getItem(storageKey), 'forge-deck-presets');
    const list = previous ? JSON.parse(previous) : [];
    list.push({ id: key, name, cards });
    await page.evaluate(([storageKey, value]) => window.localStorage.setItem(storageKey, value), ['forge-deck-presets', JSON.stringify(list)]);
  };
  const seedPreset = async (page: Page, name: string, cards: string[]) => {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), ['forge-deck-presets', JSON.stringify([{ id: `preset-${name}`, name, cards }])]);
  };
  await seedPreset(host, '房主这台电脑的预设', carryable.slice(0, 3).flatMap(card => [card.id, card.id]));   // 6 张
  // 朋友那份先塞一件**这间房里没有**的作品（他本机做的、房主没收到）：ID 取不到名字就退回 ID。
  await seedPreset(seat, '朋友这台电脑的预设', [...carryable.slice(1, 4).flatMap(card => [card.id, card.id, card.id]).slice(0, 7), 'friend-own-card', 'friend-own-card']);   // 9 张，其中 2 张未上传

  await playPage(host); await host.getByLabel('玩家昵称').fill('房主旅人');
  await host.getByRole('button', { name: '创建房间', exact: true }).click();
  const code = (await host.locator('.room-info-strip strong').textContent())!.replace('房间码 ', '').trim();
  await playPage(seat); await seat.getByLabel('玩家昵称').fill('朋友旅人');
  await seat.getByLabel('房主地址').fill(new URL(roomURL()).host); await seat.getByLabel('房间码', { exact: true }).fill(code);
  await seat.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(seat.locator('.deck-heading')).toBeVisible();
  // DEV-194（真人 2026-12-14 22:41）：这块现在默认收起，先点开再挑预设。
  await seat.locator('.deck-preset-pick summary').click();
  await host.locator('.deck-preset-pick summary').click();

  // ① 两边各自的下拉里只有自己那一份，看不见对方的名字；朋友那一份后面跟着「几张作品未上传」（12:23 那条）
  const optionsOf = async (page: Page) => (await page.getByLabel('预设 1').locator('option').allInnerTexts()).filter(text => text !== '（不用）');
  expect(await optionsOf(host), '房主只看得到自己这台浏览器的预设，且他那一份没有未上传的作品').toEqual(['房主这台电脑的预设 · 6 张']);
  expect(await optionsOf(seat), '朋友只看得到自己这台浏览器的预设，那一行自己标出未上传的张数').toEqual(['朋友这台电脑的预设 · 9 张（2 张作品未上传）']);

  // ② 挑中之后底下先写一句是哪几件（不用等套用），套用之后按「作品未上传」分开报
  await seat.getByLabel('预设 1').selectOption({ index: 1 });
  await expect(seat.locator('.deck-preset-warn')).toContainText('2 张作品还没上传到这间房间：friend-own-card');
  // 实拍：那台电脑自己标的「2 张作品未上传」与底下那句提醒（浅色整页，由这条用例现截）。
  await seat.emulateMedia({ colorScheme: 'light' });
  await seat.screenshot({ path: '.cache/screenshots/fb0889/preset-works-not-uploaded.png', fullPage: true });
  await seat.getByRole('button', { name: '套用', exact: true }).click();
  await expect(seat.locator('.deck-heading'), '房里没有的那 2 张跳过，只填进 7 张').toContainText('7 / 10 张');
  const seatToast = await seat.locator('.toast').innerText();
  expect(seatToast).toContain('已套用 1 份预设，共 7 / 10 张');
  expect(seatToast, '未上传那几句要单独说，别混进「少投 N 张」').toContain('作品未上传：「friend-own-card」，这局跳过 2 张');
  expect(seatToast).toContain('离凑满还差 3 张');
  await expect(host.locator('.deck-heading'), '房主那份构筑还是空的').toContainText('0 / 10 张');
  await expect(host.locator('.seat-row').filter({ hasText: '朋友旅人' }), '房主只看得到这一行有没有准备').toBeVisible();
  await expect(host.locator('.seat-row').filter({ hasText: '朋友旅人' })).not.toContainText('预设');
  // 房主那边看不到对方的提醒，也不因为他缺作品就被卡住准备（缺的是参加者自己的事）
  await expect(host.locator('.deck-preset-warn')).toHaveCount(0);
  await hostContext.close(); await seatContext.close();
});

test('the waiting room hides uncarryable works, gates the twenty-card size and fills the deck from a preset (FB-088, FB-089, FB-090)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 一件「只能靠效果进手」的普通卡片：携带上限写 0。改之前它会排在构筑列表里、那颗 ＋ 还是死的。
  const uncarryable = { kind: 'card', id: 'uncarryable-card', name: '只能靠效果进手', author: '', revision: 1, description: '', cardType: 'boost', cost: 1, level: 1, maxCopies: 0, hyper: false, scripts: [] };
  // DEV-216：这件给构筑行走查用——标签排在卡名那一行、顶右边。
  const taggedCard = { kind: 'card', id: 'deck-tag-card', name: '构筑标签卡', author: '', revision: 1, description: '要出现在构筑候选里。', cardType: 'boost', cost: 1, level: 1, maxCopies: 3, hyper: false, scripts: [], tags: ['前排'] };
  const posted = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: uncarryable.name, definitions: [uncarryable, taggedCard] } });
  expect(posted.ok(), await posted.text()).toBe(true);

  // ① 概览页那份入口：新建一份 10 张的预设，候选里同样看不到上限 0 的那件（FB-090 与构筑同源）。
  await page.goto('/');
  await page.getByRole('button', { name: '卡组预设', exact: true }).click();
  await expect(page.locator('.deck-preset-list'), '概览页的卡组预设入口打开的是同一份管理器').toBeVisible();
  await page.getByRole('button', { name: '新建预设', exact: true }).click();
  const presetRows = page.locator('.deck-preset-cards .deck-row');
  await expect(presetRows.filter({ hasText: uncarryable.name }), '上限 0 的作品不进预设候选').toHaveCount(0);
  // DEV-215：预设编辑行信息行行首有类型字章（title＝类型名）。
  await expect(presetRows.first().locator('.card-type-icon'), '预设编辑行带类型字章').toBeVisible();
  // 逐行轮转点「增加」直到那份预设满 10 张（每张的携带上限不同，与等待室 fillDeck 一个走法）。
  const rowCount = await presetRows.count();
  for (let pass = 0; pass < 4 && !(await page.locator('.deck-preset-editor').getByText('10 / 10 张').isVisible()); pass++) {
    for (let index = 0; index < rowCount; index++) {
      const cardName = await presetRows.nth(index).locator('strong').innerText();
      const add = page.getByRole('button', { name: `增加${cardName}`, exact: true });
      if (await add.isEnabled()) await add.click({ timeout: 3_000 }).catch(() => {});
      if (await page.locator('.deck-preset-editor').getByText('10 / 10 张').isVisible()) break;
    }
  }
  await expect(page.locator('.deck-preset-editor'), '预设挑满 10 张').toContainText('10 / 10 张');
  await page.getByRole('button', { name: '保存预设', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('已保存预设「我的卡组 1」');

  // ② 建房：构筑列表里没有上限 0 的那件（FB-090），并且旁边就是刚存下的预设（FB-088）。
  await playPage(page);
  await page.getByLabel('玩家昵称').fill('房主旅人');
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(page.locator('.deck-heading')).toContainText('0 / 10 张');
  await expect(page.locator('.deck-row').filter({ hasText: uncarryable.name }), '上限 0 的作品不出现在房间构筑里').toHaveCount(0);
  // DEV-215：构筑行信息行行首有类型字章（title＝类型名）。
  await expect(page.locator('.deck-list .deck-row .card-type-icon').first(), '构筑行带类型字章').toBeVisible();
  // DEV-216：构筑行的卡名那一行也排标签——与卡名同一行、右缘与文案列右缘对齐。
  const taggedRow = page.locator('.deck-list .deck-row').filter({ has: page.locator('strong').filter({ hasText: /^构筑标签卡$/ }) });
  await expect(taggedRow.locator('.deck-card-name-row .deck-card-tags em')).toHaveText(['#前排']);
  const rowBoxes = await taggedRow.evaluate(row => {
    const name = row.querySelector('.deck-card-name-row strong')!.getBoundingClientRect();
    const tags = row.querySelector('.deck-card-tags')!.getBoundingClientRect();
    const copy = row.querySelector('.deck-card-copy')!.getBoundingClientRect();
    return { nameTop: name.top, nameBottom: name.bottom, tagTop: tags.top, tagBottom: tags.bottom, tagRight: tags.right, copyRight: copy.right };
  });
  expect(rowBoxes.tagTop, '标签与卡名同一行（顶边不高出卡名）').toBeGreaterThanOrEqual(rowBoxes.nameTop - 2);
  expect(rowBoxes.tagBottom, '标签与卡名同一行（底边不低过卡名）').toBeLessThanOrEqual(rowBoxes.nameBottom + 2);
  expect(Math.abs(rowBoxes.tagRight - rowBoxes.copyRight), '标签顶到文案列右缘').toBeLessThanOrEqual(2);
  await expect(page.locator('.deck-preset-pick')).toBeVisible();
  // DEV-194：默认收起，先点开。
  await page.locator('.deck-preset-pick summary').click();
  await page.getByLabel('预设 1').selectOption({ index: 1 });
  await page.getByRole('button', { name: '套用', exact: true }).click();
  await expect(page.locator('.deck-heading'), '一键套用之后构筑就是这 10 张').toContainText('10 / 10 张');
  await expect(page.locator('.toast'), '套用结果当场写清几份、几张').toContainText('已套用 1 份预设，共 10 / 10 张');
  await expect(page.getByRole('button', { name: '我准备好了', exact: true })).toBeEnabled();

  // ③ FB-089：这一档收不收得下来，取决于**这套内容凑不凑得出 20 张**（补位 CPU 也得按同一档凑卡组，
  //    凑不满的话开局才撞硬校验，太难懂，所以服务端在房主改档位那一刻就按房间目录现算一次）。
  //    判据就在构筑列表数量区的悬停说明里（每张写「最多携带 N 张」），于是这条在「只有内置内容」与
  //    「前面几条用例已经往本机库导过作品」两种跑法下都成立；凑不满那一档的报错文案另钉在
  //    tests/rooms.test.ts（那边按内置内容判，确定）。
  const supply = await page.locator('.deck-list .deck-card-count').evaluateAll(nodes => nodes.reduce(
    (sum, node) => sum + Number(node.getAttribute('title')?.match(/最多携带 (\d+) 张/)?.[1] ?? 0), 0,
  ));
  // DEV-298：对局设置整块默认收起，先点开标题再动「卡组数量」「游戏节奏」。
  await page.locator('.lobby-match-settings > summary').click();
  await expect(page.locator('.lobby-match-settings')).toHaveAttribute('open');
  await page.getByLabel('卡组数量').selectOption('20');
  if (supply < 20) {
    await expect(page.locator('.toast')).toContainText('凑不满 20 张');
    await expect(page.getByLabel('卡组数量'), '被拒之后档位留在 10').toHaveValue('10');
    await expect(page.locator('.deck-heading'), '刚套好的 10 张不会被这道错吞掉').toContainText('10 / 10 张');
  } else {
    // 收得下来：牌位一改，刚套好的 10 张就不够了，那份「只挑一份」的预设变成他举的第一个例子 10 / 20。
    await expect(page.getByLabel('卡组数量')).toHaveValue('20');
    await expect(page.locator('.deck-preset-slots select'), '20 张那一档要挑两份预设').toHaveCount(2);
    await expect(page.locator('.deck-heading')).toContainText('10 / 20 张');
    await expect(page.getByRole('button', { name: '我准备好了', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '套用', exact: true }).click();
    await expect(page.locator('.toast')).toContainText('已套用 1 份预设，共 10 / 20 张');
  }
  await page.getByLabel('卡组数量').selectOption('10');
  await expect(page.getByRole('button', { name: '我准备好了', exact: true })).toBeEnabled();
  // ④ FB-091：同一块面板里的「游戏节奏」挑「高速」，房主这边当场记得住（引擎那侧的效果见单测）。
  await page.getByLabel('游戏节奏').selectOption('fast');
  await expect(page.getByLabel('游戏节奏')).toHaveValue('fast');
  // 极速（真人 2026-12-30）：三档里的第三档也认得、也记得住；验完切回高速，后面那局照旧是高速＋预设构筑。
  await page.getByLabel('游戏节奏').selectOption('turbo');
  await expect(page.getByLabel('游戏节奏')).toHaveValue('turbo');
  await page.getByLabel('游戏节奏').selectOption('fast');
  // 三张实拍（这块界面是本波新加的，只有浅色一张不够）：1440 浅色整页、1440 深色整页、390×844 手机那一档。
  // 本机系统偏好是深色，emulateMedia 不显式写 light 就会跟着系统走（DEV-95 记过这条坑）。
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: '.cache/screenshots/fb0889/lobby-deck-presets-and-settings.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/fb0889/lobby-deck-presets-dark.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '.cache/screenshots/fb0889/lobby-deck-presets-phone.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByRole('button', { name: '我准备好了', exact: true }).click();
  await expect(page.getByRole('button', { name: /开始对局/ })).toBeEnabled();
  await page.getByRole('button', { name: /开始对局/ }).click();
  await expect(page.locator('.game-page'), '高速＋预设构筑这局照样开得起来').toBeVisible();
});


// DEV-205（真人 2026-12-15）：起步卡槽在浏览器那一侧的走查——独立于卡组的单独位置（每副只能投 1 张，
// 与卡组张数无关）、构筑列表里没有它、房主关掉「允许使用起步卡」或开局手卡 0 张时禁用并清掉、
// 开局必进起手手牌（占 1 个起始手卡位，起手张数照旧）。挑选走 DEV-188 的通用作品选择窗口（与「你的角色」
// 同一份）。引擎那侧的弃牌移除与校验钉在 tests/engine.test.ts。
test('the starter slot is independent of the deck, gated by the room setting and dealt into the opening hand (DEV-205)', async ({ page, request }) => {
  await playPage(page);
  await page.getByLabel('玩家昵称').fill('房主旅人');
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(page.locator('.deck-heading')).toContainText('0 / 10 张');
  // ① 起步卡槽是通用作品选择窗口的触发按钮，空着时写「（不投入）」。
  const starterTrigger = page.getByRole('button', { name: /^起步卡/ });
  await expect(starterTrigger).toBeVisible();
  await expect(starterTrigger).toHaveText('（不投入）');
  // ② 构筑列表里看不到起步卡（它不占卡组牌位，单独一个字段挑）。
  await expect(page.locator('.deck-row').filter({ hasText: '起步之力' })).toHaveCount(0);
  // ③ 投一张：选满 10 张普通卡 ＋ 在窗口里挑「起步之力」（单选点一行即选中并关窗），照样准备得了。
  await fillDeck(page);
  await starterTrigger.click();
  const starterDialog = page.getByRole('dialog', { name: '起步卡', exact: true });
  await expect(starterDialog).toBeVisible();
  const starterRow = starterDialog.locator('.work-picker-row-choice').filter({ hasText: '起步之力' });
  await expect(starterRow).toHaveCount(1);
  await starterRow.click();
  await expect(starterDialog).toHaveCount(0);
  await expect(starterTrigger).toHaveText('起步之力');
  await page.getByRole('button', { name: '我准备好了', exact: true }).click();
  await expect(page.getByRole('button', { name: '已准备 · 点击取消', exact: true })).toBeVisible();
  // ④ 房主关掉「允许使用起步卡」：起步槽当场禁用、已投的那张被清掉，席位退回「没准备」。
  //    这颗复选框是受控的（checked 读房间设置），点完之后要等服务端广播回来才落定，
  //    所以用 click ＋ toBeChecked 轮询，不用 uncheck／check 那一下的瞬时状态判定。
  // DEV-298：对局设置整块默认收起，先点开标题才点得动「允许使用起步卡」。
  await page.locator('.lobby-match-settings > summary').click();
  await expect(page.locator('.lobby-match-settings')).toHaveAttribute('open');
  const allowStarter = page.getByLabel('允许使用起步卡');
  await allowStarter.click();
  await expect(allowStarter).not.toBeChecked();
  await expect(starterTrigger).toBeDisabled();
  await expect(starterTrigger).toHaveText('（不投入）');
  await expect(page.getByRole('button', { name: '我准备好了', exact: true })).toBeVisible();
  // ⑤ 开回去再投一次并准备，开局：起手手牌里有它、起手张数照旧 3（占 1 个起始手卡位）。
  await allowStarter.click();
  await expect(allowStarter).toBeChecked();
  await expect(starterTrigger).toBeEnabled();
  await starterTrigger.click();
  await page.getByRole('dialog', { name: '起步卡', exact: true }).locator('.work-picker-row-choice').filter({ hasText: '起步之力' }).click();
  await expect(starterTrigger).toHaveText('起步之力');
  await page.getByRole('button', { name: '我准备好了', exact: true }).click();
  await page.getByRole('button', { name: /开始对局/ }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  await expect(page.locator('.hand-card').filter({ hasText: '起步之力' })).toHaveCount(1);
  await expect(page.locator('.hand-card')).toHaveCount(3);
});


test('the two preset pickers line up with their titles at the twenty-card size (FB-099)', async ({ page, request }) => {
  // 真人 2026-11-23 18:19：「卡组20张时，两套卡组预设的选框与标题没有对齐」。
  // 根因不在这块自己的样式，在全局那条 `label+label{margin-top:18px}`：10 张那一档只有一格，碰不到它；
  // 20 张那一档并排两格，第二格紧挨在第一格后面，整格被压下去 18px，于是标题与选框都比第一格低一截。
  // 同一颗坑 FB-087 在「对局设置」那行踩过一次（那边的修法是格子自己清掉外边距，间距交给 grid 的 gap）。
  const { hostKey } = await (await request.get('/api/config')).json();
  // 先把 20 张那一档的供给凑够：内置那五张普通卡片只有 15 份，服务端会在房主改档位那一刻就拦下来
  // （见 tests/rooms.test.ts 那条），那样根本看不到两个并排选框。补六张每张可带四份。
  const supply = Array.from({ length: 6 }, (_, index) => ({
    kind: 'card' as const, id: `fb099-card-${index}`, name: `FB099供给卡片${index}`, author: '', revision: 1, description: '',
    cardType: 'boost' as const, cost: 1, level: 1, maxCopies: 4, hyper: false, scripts: [],
  }));
  const posted = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: 'FB099 供给', definitions: supply } });
  expect(posted.ok(), await posted.text()).toBe(true);
  // 两份预设直接写进这台浏览器的站点数据（这条路本身由 tests/deck-presets.test.ts 钉着），省掉在概览页逐张点二十次。
  const carryable = Object.values(toCatalog(samplePack()).cards).filter(card => !card.hyper && card.maxCopies > 0);
  const ten = (offset: number) => carryable.slice(offset, offset + 5).flatMap(card => [card.id, card.id]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), ['forge-deck-presets', JSON.stringify([
    { id: 'fb099-preset-1', name: '第一份预设', cards: ten(0) },
    { id: 'fb099-preset-2', name: '第二份预设', cards: ten(1) },
  ])]);

  await playPage(page);
  await page.getByLabel('玩家昵称').fill('房主旅人');
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  // 10 张那一档只挑一份，一格；错位正是从这一档切到 20 张那一刻才出现的。
  await expect(page.locator('.deck-preset-slots select')).toHaveCount(1);
  // DEV-298：对局设置整块默认收起，先点开标题再切「卡组数量」。
  await page.locator('.lobby-match-settings > summary').click();
  await expect(page.locator('.lobby-match-settings')).toHaveAttribute('open');
  await page.getByLabel('卡组数量').selectOption('20');
  await expect(page.getByLabel('卡组数量'), '这套内容凑得满 20 张，档位收得下来').toHaveValue('20');
  // DEV-194：默认收起，先点开再量两格。
  await page.locator('.deck-preset-pick summary').click();
  await expect(page.locator('.deck-preset-slots'), '展开之后两格都在').toBeVisible();
  await expect(page.locator('.deck-preset-slots select'), '20 张那一档要挑两份预设').toHaveCount(2);

  const boxes = await page.locator('.deck-preset-slot').evaluateAll(nodes => nodes.map(node => {
    const title = (node as HTMLElement).querySelector('span')!.getBoundingClientRect();
    const field = (node as HTMLElement).querySelector('select')!.getBoundingClientRect();
    return { titleTop: Math.round(title.top * 100) / 100, fieldTop: Math.round(field.top * 100) / 100, width: Math.round(field.width * 100) / 100 };
  }));
  expect(boxes, '两格都要量得到').toHaveLength(2);
  expect(boxes[1].titleTop - boxes[0].titleTop, '第二格的标题不该比第一格低').toBeLessThan(0.5);
  expect(boxes[1].fieldTop - boxes[0].fieldTop, '第二格的选框不该比第一格低（FB-099 报的就是这一截）').toBeLessThan(0.5);
  // 顺手钉一句等宽：与 FB-087 那块「对局设置」六格同一口径（窄屏自动折成一列，两行时也要齐）。
  expect(Math.abs(boxes[1].width - boxes[0].width), '两格等宽').toBeLessThan(0.5);

  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('.deck-preset-pick').screenshot({ path: '.cache/screenshots/fb099/preset-slots-20-cards.png' });
  // 窄屏那一档两格会折成一列，这时同样不许错位（折行之后它们是上下两格，标题各自齐自己的框）。
  await page.setViewportSize({ width: 700, height: 1100 });
  const stacked = await page.locator('.deck-preset-slot').evaluateAll(nodes => nodes.map(node => {
    const title = (node as HTMLElement).querySelector('span')!.getBoundingClientRect();
    const field = (node as HTMLElement).querySelector('select')!.getBoundingClientRect();
    return { titleTop: Math.round(title.top * 100) / 100, fieldTop: Math.round(field.top * 100) / 100, left: Math.round(field.left * 100) / 100 };
  }));
  expect(stacked[1].left, '折成一列之后两格左边缘齐').toBe(stacked[0].left);
  expect(stacked[1].fieldTop, '折成一列之后各自齐自己的标题').toBeGreaterThan(stacked[0].titleTop);
});


test('room deck shows compact card details and combines text search with type filters (DEV-177)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const longCard = { ...toCatalog(samplePack()).cards['seed-rest'], id: 'dev177-long-card', name: 'DEV177-LongCardName-1234567890', description: '参阅[恢复说明](card:seed-rest)。' };
  const posted = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: 'DEV177 long name', definitions: [longCard] } });
  expect(posted.ok(), await posted.text()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  const rows = page.locator('.deck-row');
  const linked = rows.filter({ has: page.getByText(longCard.name, { exact: true }) }).locator('.deck-card-description');
  await expect(linked.locator('u')).toHaveText('恢复说明');
  await expect(linked).toHaveText('参阅恢复说明。');
  const rest = rows.filter({ has: page.getByText('恢复', { exact: true }) });
  await expect(rest).toBeVisible();
  await expect(rest.locator('.card-art')).toBeVisible();
  await expect(rest.locator('.deck-card-copy small')).toHaveText('增益 · LV.1 · 费用 5');
  await expect(rest.locator('.deck-card-description')).toHaveText('恢复 1 HP。');
  await rest.locator('.step-button').last().click();
  await expect(rest.locator('.deck-card-count')).toHaveText('1/3');
  const search = page.getByRole('searchbox', { name: '搜索卡名或卡文' });
  const types = page.getByRole('group', { name: '卡片类型' });
  await search.fill(' 1 hp ');
  await expect(rest).toBeVisible();
  await types.getByRole('button', { name: '战斗', exact: true }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByText('没有符合条件的卡片')).toBeVisible();
  await search.fill('');
  await expect(rows.first()).toBeVisible();
  await expect(rows.locator('.deck-card-copy>small')).toContainText(['战斗']);
  await types.getByRole('button', { name: '全部', exact: true }).click();
  await search.fill('恢复');
  await expect(rest.locator('.deck-card-count')).toHaveText('1/3');
  await rest.click({ button: 'right' });
  await expect(page.locator('.content-details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.content-details')).toHaveCount(0);
  await search.fill('');
  expect(await page.locator('.deck-list').evaluate(el => el.clientHeight)).toBeLessThanOrEqual(440);
  await page.locator('.lobby-setup').screenshot({ path: '.cache/screenshots/dev177/deck-light.png' });
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await page.locator('.lobby-setup').screenshot({ path: '.cache/screenshots/dev177/deck-dark.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(rest).toBeVisible();
  expect(await page.locator('.lobby-setup').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await rest.evaluate(el => el.getBoundingClientRect().height)).toBeLessThanOrEqual(115);
  await rest.locator('.step-button').last().click();
  await expect(rest.locator('.deck-card-count')).toHaveText('2/3');
  await page.locator('.lobby-setup').screenshot({ path: '.cache/screenshots/dev177/deck-phone.png' });
});

// DEV-251（真人 2026-12-27）：组卡界面的构筑行——带主动效果的作品在卡文之后显示紧凑的
// 主动效果签（带框的效果名）；没附的那几行照旧不多这一列。
test('the deck row shows a work\'s attached actives as framed name chips (DEV-251)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const posted = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: 'DEV251 组卡主动', definitions: [
    { kind: 'active', id: 'lobby-active', name: '组卡主动效果', author: '', revision: 1, description: '', scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' },
    { kind: 'card', id: 'lobby-gift', name: '组卡礼物卡', author: '', revision: 1, description: '一份礼物。', cardType: 'gift', cost: 1, level: 1, maxCopies: 2, hyper: false, scripts: [], activeIds: ['lobby-active'] },
  ] } });
  expect(posted.ok(), await posted.text()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  const rowOf = (name: string) => page.locator('.deck-list .deck-row').filter({ has: page.locator('strong').filter({ hasText: new RegExp(`^${name}$`) }) });
  const row = rowOf('组卡礼物卡');
  await expect(row).toBeVisible();
  await expect(row.locator('.active-name-chips')).toHaveCount(1);
  const chip = row.locator('.active-name-chip');
  await expect(chip).toContainText('组卡主动效果');
  await expect(chip).toHaveCSS('border-top-style', 'solid');
  const [chipTop, descBottom] = await Promise.all([
    chip.evaluate(node => node.getBoundingClientRect().top),
    row.locator('.deck-card-description').evaluate(node => node.getBoundingClientRect().bottom),
  ]);
  expect(chipTop, '效果名排在卡文之后').toBeGreaterThanOrEqual(descBottom - 2);
  // 没附主动效果的那一行照旧不多这一列。
  await expect(rowOf('恢复').locator('.active-name-chips')).toHaveCount(0);
});


// FB-139（真人 2026-12-14 20:51：「目前构筑卡组只能从列表中选取，卡片多了会很混乱，推荐添加一个新显示区域
// 用于显示目前已经携带的卡片，且在里面可以调整携带数量」）：「已携带一览」的走查——空态提示、
// 加入后逐行列出（顺序＝加入的先后）、两边数量同步、在一览里 −/＋ 调数量、右键开明细、窄屏不溢出。
test('the waiting room shows a carried-cards summary and adjusts counts from it (FB-139)', async ({ page }) => {
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await expect(page.locator('.deck-heading')).toContainText('0 / 10 张');
  // ① 空态：这块常驻在「携带卡组」标题下方，一行灰字提示。
  const picked = page.locator('.deck-picked');
  await expect(picked).toBeVisible();
  await expect(picked.locator('.deck-picked-heading>span')).toHaveText('已携带一览');
  await expect(picked.locator('.deck-picked-empty')).toHaveText('还没有携带卡片');
  await expect(picked.locator('.deck-picked-row')).toHaveCount(0);
  // ② 从候选列表加两张：一览里逐行列出，顺序＝加入的先后（先「恢复」后「获得星星」）。
  const rowOf = (name: string) => page.locator('.deck-list .deck-row').filter({ has: page.locator('strong').filter({ hasText: new RegExp(`^${name}$`) }) });
  const rows = picked.locator('.deck-picked-row');
  await rowOf('恢复').locator('.step-button').last().click();
  // 构筑是服务端受控的：一次 configure 回来才改席位 deck。连点两张时第二次会按还没回来的旧 deck
  // 重算整份，把第一次挤掉（full 单 worker 满载时实测只剩 1 行）。改成点一张就等那张落定再点下一张，
  // 把连点变成真人那样一次一个，不是加超时或缩覆盖。
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.deck-heading')).toContainText('1 / 10 张');
  await rowOf('获得星星').locator('.step-button').last().click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('strong')).toHaveText('恢复');
  await expect(rows.nth(1).locator('strong')).toHaveText('获得星星');
  await expect(rows.nth(0).locator('.deck-picked-count')).toHaveText('1/3');
  // ③ 两边同步：候选行那边的计数也当场变 1/3（同一份 deck，两条判据没有第二套）。
  await expect(rowOf('恢复').locator('.deck-card-count')).toHaveText('1/3');
  // ④ 在一览里调：− 把「恢复」减到 0，那一行从一览里消失；＋ 加回来时排在后面（deck 是追加序）。
  await rows.nth(0).locator('.step-button').first().click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator('strong')).toHaveText('获得星星');
  await expect(rowOf('恢复').locator('.deck-card-count')).toHaveText('0/3');
  await rowOf('恢复').locator('.step-button').last().click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('strong')).toHaveText('获得星星');
  await expect(rows.nth(1).locator('strong')).toHaveText('恢复');
  // ⑤ 一览里的 ＋ 也加得动，两边一起变。
  await rows.nth(1).locator('.step-button').last().click();
  await expect(rows.nth(1).locator('.deck-picked-count')).toHaveText('2/3');
  await expect(rowOf('恢复').locator('.deck-card-count')).toHaveText('2/3');
  // ⑥ 点行开明细照旧（长按／右键／Shift+F10 那条通道）。
  await rows.nth(0).click({ button: 'right' });
  await expect(page.locator('.content-details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.content-details')).toHaveCount(0);
  // ⑦ 手机那一档不撑开面板（长卡名那条既有口径，FB-103 原生验收也钉过 .lobby-grid 的 min-width）。
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.locator('.lobby-setup').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('.lobby-setup').screenshot({ path: '.cache/screenshots/fb139/deck-picked-phone.png' });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.locator('.lobby-setup').screenshot({ path: '.cache/screenshots/fb139/deck-picked.png' });
});


// DEV-194（真人 2026-12-14 22:41：「给『卡组预设』功能增加折叠展开功能」）：等待室那块「卡组预设」
// 默认收起、点标题行展开；挑预设与套用在展开之后；点「套用」不会顺手把这块收回去（summary 里 preventDefault）。
test('the lobby deck-preset block folds and unfolds (DEV-194)', async ({ page }) => {
  const carryable = Object.values(toCatalog(samplePack()).cards).filter(card => !card.hyper && card.maxCopies > 0);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), ['forge-deck-presets', JSON.stringify([{ id: 'dev194-preset', name: 'DEV194 预设', cards: carryable.slice(0, 3).flatMap(card => [card.id, card.id]) }])]);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  const block = page.locator('.deck-preset-pick');
  await expect(block).toBeVisible();
  // ① 默认收起：内容还在 DOM 里但整块不可见（收起的 details 这一档）。
  await expect(block, '进房间默认收起').not.toHaveAttribute('open');
  await expect(page.getByLabel('预设 1'), '收起时预设看不见').toBeHidden();
  await expect(block.locator('.deck-preset-slots')).toBeHidden();
  // ② 点标题行展开：标题与问号那一行还在，槽位出来。
  await block.locator('summary').click();
  await expect(block).toHaveAttribute('open');
  await expect(page.getByLabel('预设 1')).toBeVisible();
  await expect(block.locator('.deck-preset-slots')).toBeVisible();
  await expect(block.locator('.deck-preset-heading>span')).toContainText('卡组预设');
  // ③ 挑一份并套用：构筑填到 6/10，且这块不会顺手收回去。
  await page.getByLabel('预设 1').selectOption({ index: 1 });
  await block.getByRole('button', { name: '套用', exact: true }).click();
  await expect(page.locator('.deck-heading')).toContainText('6 / 10 张');
  await expect(block, '套用不会顺手把它收回去').toHaveAttribute('open');
  // ④ 再点一次收起：槽位与预设都看不见了，标题行照旧在。
  await block.locator('summary').click();
  await expect(block).not.toHaveAttribute('open');
  await expect(page.getByLabel('预设 1')).toBeHidden();
  await expect(block.locator('.deck-preset-slots')).toBeHidden();
  await expect(block.locator('.deck-preset-heading>span')).toContainText('卡组预设');
  // 实拍：收起与展开各一张（浅色）。
  await page.emulateMedia({ colorScheme: 'light' });
  await block.screenshot({ path: '.cache/screenshots/dev194/folded.png' });
  await block.locator('summary').click();
  await block.screenshot({ path: '.cache/screenshots/dev194/unfolded.png' });
});

// DEV-297（真人 2027-01-01）：等待室左右两栏改为共同滚动——左栏（组卡那块 `.lobby-setup`）从前
// `position:sticky; top:20px` 吸顶，右栏比左栏高时左栏钉在顶部、右栏单独滚一段；现在两栏都随页面
// 一起滚走，较短一栏下方的留空照旧不管（`.lobby-grid` 的 `align-items:start` 不动）。访客那边那条
// 为抵消吸顶而写的 `position:static` 覆盖也随之删掉（基础档已是 static）。
test('the waiting room scrolls both lobby columns together instead of pinning the deck column (DEV-297)', async ({ page }) => {
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  // 左栏回到正常文档流：不再 sticky 吸顶，连同那条 top 偏移一起撤掉。
  await expect(page.locator('.lobby-setup')).toHaveCSS('position', 'static');
  await expect(page.locator('.lobby-setup')).toHaveCSS('top', 'auto');
});

// DEV-298（真人 2027-01-01）：等待室右栏「地图」挪到「对局设置」上方，后者整块改为可收起展开
// （原生 details、默认展开）——标题行就是折叠开关，收起后七格控件看不见，再点展开回来。
test('the lobby stacks 地图 above a collapsible 对局设置 (DEV-298)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  const map = page.locator('.lobby-map');
  const settings = page.locator('.lobby-match-settings');
  await expect(map).toBeVisible();
  await expect(settings).toBeVisible();
  const [mapTop, settingsTop] = await Promise.all([
    map.evaluate(node => node.getBoundingClientRect().top),
    settings.evaluate(node => node.getBoundingClientRect().top),
  ]);
  expect(mapTop, '地图排在「对局设置」上方').toBeLessThan(settingsTop);
  // 对局设置整块可收起展开：默认收起、七格控件藏着；点标题展开后控件都在，再点收起藏回去。
  await expect(settings).not.toHaveAttribute('open');
  const fields = settings.locator('.match-settings-fields .match-field');
  await expect(fields).toHaveCount(7);
  await expect(fields.first()).toBeHidden();
  await settings.locator('> summary').click();
  await expect(settings).toHaveAttribute('open');
  await expect(fields.first()).toBeVisible();
  await settings.locator('> summary').click();
  await expect(settings).not.toHaveAttribute('open');
  await expect(fields.first()).toBeHidden();
});
