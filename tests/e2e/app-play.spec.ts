import { test, expect, localURL } from './fixtures';
import { match } from './presentation.helpers';
import { mkdirSync } from 'node:fs';


import { playPage, fillDeck } from './app.helpers';
// FB-120 图像档要走真图：拿 art-fixtures 那份 64×64 正方形 WebP（服务端 `validImage()` 认这一种）。
import { SQUARE_WEBP } from './art-fixtures';
import { CONTENT_VERSION } from '../../src/shared/types';
import { createGraph, createNode } from '../../src/shared/graph/types';
import { samplePack, toCatalog } from '../../src/shared/sample';

for (const mobile of [false, true]) test(`FB-136 focused map targets accept another touch after dragging (${mobile ? 'mobile' : 'Windows touch'})`, async ({ browser }) => {
  const context = await browser.newContext({ baseURL: localURL(), hasTouch: true, isMobile: mobile, viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    const { view, update, commands } = await match(page, true, false);
    const cdp = await context.newCDPSession(page);
    const panelId = view.players[0].position;
    for (const kind of ['player', 'panel'] as const) {
      view.pending = { id: `drag-${kind}`, actor: 'u0', kind: 'path', label: '拖动不提交', options: [{ value: panelId, label: '目标格' }] };
      update();
      await expect(page.getByRole('button', { name: '全图', exact: true })).toHaveAttribute('aria-pressed', 'false');
      const body = page.locator(`.board-panel[data-panel="${panelId}"] .panel-body`);
      await body.scrollIntoViewIfNeeded();
      await page.locator(`.board-panel[data-panel="${panelId}"]`).focus();
      const box = (await body.boundingBox())!;
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const board = page.locator('.board-svg.game-board');
      const before = await board.getAttribute('viewBox');
      const count = commands.length;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x + 45, y: point.y + 15, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(board).not.toHaveAttribute('viewBox', before!);
      expect(commands).toHaveLength(count);
      const id = kind === 'player' ? view.players[1].id : panelId;
      view.pending = { id: `focus-${kind}`, actor: 'u0', kind: 'effect', label: '再次点目标', options: [{ value: `answer-${kind}`, label: '选定', boardTarget: { kind, id } }] };
      update();
      await expect(page.getByRole('button', { name: '全图', exact: true })).toHaveAttribute('aria-pressed', 'true');
      const target = page.locator(kind === 'player' ? `.board-pawn[data-player="${id}"]` : `.board-panel[data-panel="${id}"]`);
      await target.focus();
      await expect(target).toBeFocused();
      const bounds = (await target.boundingBox())!;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      expect(commands).toHaveLength(count);
      await target.tap();
      await expect.poll(() => commands.at(-1)?.choiceId).toBe(`focus-${kind}`);
      expect(commands.at(-1)?.value).toBe(`answer-${kind}`);
      expect(commands).toHaveLength(count + 1);
    }
  } finally { await context.close(); }
});

// DEV-241：待机窗口里的主动效果——选中之后确认键要真的亮起来、交得出去
// （原先「在手牌里」那道守卫把 `active:` 选项一并挡下，选中后确认一直禁着）。
test('DEV-241 an active effect can be selected and confirmed from the standby window', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  (catalog.actives ??= {})['play-active'] = { id: 'play-active', kind: 'active', name: '测试主动', description: '测试用', author: '', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  catalog.characters['seed-wanderer'].activeIds = ['play-active'];
  const { view, update, commands } = await match(page, true, false, catalog);
  const inst = view.players[0].actives![0];
  expect(inst.definitionId).toBe('play-active');
  view.pending = { id: 'standby-1', actor: 'u0', kind: 'standby', label: '待机选择', options: [{ value: 'move', label: '移动' }, { value: `active:${inst.id}`, label: '测试主动' }] };
  view.revision++; update();
  const card = page.locator('.active-card', { hasText: '测试主动' });
  await expect(card).toBeVisible();
  // DEV-244：主动效果与手牌放在同一行、优先排在前面——那颗主动效果卡就在手牌栏（.hand-cards）里、排在手牌卡之前。
  await expect(page.locator('.hand-cards > .active-card', { hasText: '测试主动' })).toHaveCount(1);
  await expect(page.locator('.hand-cards > *').first()).toHaveClass(/active-card/);
  // DEV-244：主动效果不再作为选项出现在地图右下角那块选择窗口（操作坞）里——操作坞仍列「移动」，但不列主动效果。
  await expect(page.locator('.action-options button', { hasText: '移动' })).toHaveCount(1);
  await expect(page.locator('.action-options button', { hasText: '测试主动' })).toHaveCount(0);
  await card.click();
  const confirm = page.getByRole('button', { name: '使用主动效果', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => commands.at(-1)?.value).toBe(`active:${inst.id}`);
  expect(commands.at(-1)?.choiceId).toBe('standby-1');
});

test('DEV-274 effect choices use the popup with title in normal and fullscreen', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  const { view, update, commands } = await match(page, true, false, catalog);
  view.pending = { id: 'effect-decision', actor: 'u0', kind: 'effect', label: '效果决定', description: '触发这次选择的说明。', options: [{ value: 'choice-a', label: '选项甲' }, { value: 'choice-b', label: '选项乙' }] };
  view.revision++; update();
  const dialog = page.getByRole('dialog', { name: '效果决定', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('触发这次选择的说明。');
  await dialog.getByRole('button', { name: '选项甲', exact: true }).click();
  await dialog.getByRole('button', { name: '确认选择', exact: true }).click();
  await expect.poll(() => commands.at(-1)?.value).toBe('choice-a');
  expect(commands.at(-1)?.choiceId).toBe('effect-decision');
  view.pending = undefined;
  view.revision++; update();
  await page.getByRole('button', { name: '全屏视图', exact: true }).click();
  view.pending = { id: 'effect-decision-fullscreen', actor: 'u0', kind: 'effect', label: '全屏效果决定', description: '全屏也要显示标题。', options: [{ value: 'choice-b', label: '选项乙' }] };
  view.revision++; update();
  const fullDialog = page.getByRole('dialog', { name: '全屏效果决定', exact: true });
  await expect(fullDialog).toBeVisible();
  await expect(fullDialog).toContainText('全屏也要显示标题。');
  await fullDialog.getByRole('button', { name: '选项乙', exact: true }).click();
  await fullDialog.getByRole('button', { name: '确认选择', exact: true }).click();
  await expect.poll(() => commands.at(-1)?.value).toBe('choice-b');
});

test('a follower-held active can be selected from the follower battle choice', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  (catalog.actives ??= {})['follower-ui-active'] = { id: 'follower-ui-active', kind: 'active', name: '随从主动', description: '测试用', author: '', revision: 1, scripts: [], activeType: 'battle', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  catalog.characters['follower-ui-character'] = { ...catalog.characters['seed-wild'], id: 'follower-ui-character', name: '随从角色', role: 'follower', activeIds: ['follower-ui-active'] };
  const { view, update, commands } = await match(page, false, false, catalog);
  const follower = { id: 'follower-ui-instance-owner', characterId: 'follower-ui-character', hp: 8, statuses: [], ko: false, recovery: 2, battleMode: 'forced' as const, scopeDef: true, scopeAtk: true, share: false, swap: false, revive: true };
  view.players[0].follower = follower;
  view.players[0].actives = [{ id: 'follower-ui-active-instance', definitionId: 'follower-ui-active', owner: follower.id, source: { kind: 'character', sourceId: follower.characterId }, uses: 3, cooldownRemaining: 1, usable: true }];
  const defender = view.players[1].id;
  view.battle = { attacker: follower.id, defender, choices: { [follower.id]: null, [defender]: null }, revealed: false, strike: 0 };
  view.pending = { id: 'follower-battle-choice', actor: follower.id, kind: 'battleCard', label: '选择战斗卡', options: [{ value: 'skip', label: '不使用卡片' }, { value: 'active:follower-ui-active-instance', label: '随从主动' }] };
  view.revision++; update();
  const card = page.locator('.hand-cards > .active-card', { hasText: '随从主动' });
  await expect(card).toBeVisible();
  await card.click();
  const confirm = page.getByRole('button', { name: '使用主动效果', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => commands.at(-1)?.value).toBe('active:follower-ui-active-instance');
  expect(commands.at(-1)?.choiceId).toBe('follower-battle-choice');
});

// DEV-247（真人 2026-12-25）：手卡里显示的主动效果——长按（右键同一档）打开它的明细。
// 手牌栏里有两处入口：手牌栏行里那颗 ActiveCard，与完整卡面（展开档）上的主动效果一览行——
// 两处都开自己那份明细；一览行不被整张卡面的长按盖掉（press 走 stopPropagation 档，见 useInspectPress／ActiveFaceBlock）。
test('DEV-247 the active card in the hand opens its details by long press / right click', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  (catalog.actives ??= {})['play-active'] = { id: 'play-active', kind: 'active', name: '测试主动', description: '测试用', author: '', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  catalog.characters['seed-wanderer'].activeIds = ['play-active'];
  const { view, update } = await match(page, true, false, catalog);
  const card = page.locator('.hand-cards > .active-card', { hasText: '测试主动' });
  await expect(card).toBeVisible();
  await card.click({ button: 'right' });
  const dialog = page.locator('.content-details');
  await expect(dialog).toBeVisible();
  // 明细标题是这颗主动效果，正文带着它定义的档位行（种类 · LV · 费用 · 次数上限 · 冷却）与说明。
  await expect(dialog.getByRole('heading', { name: '测试主动', exact: true })).toBeVisible();
  await expect(dialog).toContainText('✦ 0 · 使用次数上限 3');
  await expect(dialog).toContainText('冷却时间 1 回合');
  await expect(dialog).toContainText('测试用');
  await dialog.getByRole('button', { name: '关闭明细', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('DEV-247 the active face items on a hand card open their own details by long press / right click', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  (catalog.actives ??= {})['face-active'] = { id: 'face-active', kind: 'active', name: '卡面主动', description: '卡面走查', author: '', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  catalog.cards['face-gift'] = { ...catalog.cards['seed-pocket'], id: 'face-gift', name: '卡面礼物', cardType: 'gift', activeIds: ['face-active'] };
  const { view, update } = await match(page, true, false, catalog);
  view.players[0].hand.unshift({ uid: 'face-g1', definitionId: 'face-gift', generated: true });
  // 这张卡进待机选项（与 DEV-241 同一档）——不进选项时整张卡 aria-disabled="true"，
  // Playwright 的点击 enabled 判据会顺着 aria-disabled 链把卡里那一行也判成点不动（测试工具的口径，
  // 真手指照按）；进了选项这张卡才「可用」，卡面那一行也才点得到。
  view.pending = { id: 'inspect-1', actor: 'u0', kind: 'standby', label: '待机走查', options: [{ value: 'move', label: '掷骰前进' }, { value: 'face-g1', label: '卡面礼物' }] };
  view.revision++; update();
  // 卡面那一块只在「展开」档出现——先点开再按。
  await page.locator('.hand-actions').getByRole('button', { name: '展开', exact: true }).click();
  const gift = page.locator('.hand-card', { hasText: '卡面礼物' }).first();
  const item = gift.locator('.active-face-item', { hasText: '卡面主动' });
  await expect(item).toBeVisible();
  // 右键一览行：明细是这一行的主动效果、不是整张卡面——行拦住了冒泡（stopPropagation 档）。
  await item.click({ button: 'right' });
  const dialog = page.locator('.content-details');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '卡面主动', exact: true })).toBeVisible();
  await expect(dialog).toContainText('卡面走查');
  await dialog.getByRole('button', { name: '关闭明细', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // 右键卡面的空白处：整张卡面的长按照旧没被一览行拦掉。
  await gift.locator('h3').click({ button: 'right' });
  await expect(dialog.getByRole('heading', { name: '卡面礼物', exact: true })).toBeVisible();
});

test('FB-132 FB-133 FB-135 show map effects, locate banners and open card annotations', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const weather = { kind: 'global', id: 'fb133-weather', name: '全场天气', author: '', revision: 1, stacking: 'stack', unit: 'chapter', description: '无持有者天气说明', scripts: [] };
  const graph = createGraph('event', '插旗', 'onPlay'), grant = createNode('action:grantGlobal');
  grant.values = { definition: { $ref: 'reserveDefinition', id: weather.id }, duration: 3, layers: 2 };
  graph.nodes.push(grant);
  graph.edges.push({ id: 'grant', source: graph.nodes[0].id, sourcePort: 'next', target: grant.id, targetPort: 'in', kind: 'exec' });
  const flag = { kind: 'card', id: 'fb132-flag', name: '注释旗帜', author: '', revision: 1, description: '放置[天气](note:这是被收起的天气规则)，参阅[天气作品](global:fb133-weather)。', cardType: 'banner', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], inlineReserves: [weather], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '1.2.0', definitions: [flag] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const libraryCopy = page.locator('.work-card').filter({ has: page.getByRole('heading', { name: flag.name, exact: true }) }).locator('.work-card-desc');
  await expect(libraryCopy.locator('u')).toHaveText(['天气', '天气作品']);
  await expect(libraryCopy).not.toContainText('(global:');
  await page.getByRole('heading', { name: flag.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  const hand = page.locator('.hand-card', { hasText: flag.name }).first();
  await expect(hand.locator('u')).toHaveText(['天气', '天气作品']);
  await expect(hand).not.toContainText('(global:');
  await expect(hand).not.toContainText('这是被收起');
  await hand.click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const effects = page.locator('.map-active-effects');
  await expect(effects).not.toHaveAttribute('open');
  await expect.poll(async () => effects.evaluate(element => !!element.previousElementSibling?.classList.contains('game-side'))).toBe(true);
  await effects.locator('summary').click();
  await expect(effects).toHaveAttribute('open', '');
  await expect(effects).toContainText(flag.name);
  await expect(effects).toContainText('全场天气 ×2');
  // FB-137（DEV-192）：weather 是全局但没配 fieldFx → 棋盘上没有场地层（「配了才有」那条退让）；
  // 侧栏行照旧只写名称 × 层数，全局行的小徽已经随场地特效替换消失。
  await expect(page.locator('.field-fx-layer')).toHaveCount(0);
  await expect(effects.getByRole('button', { name: /全场天气/ }).locator('.status-effect-chip')).toHaveCount(0);
  mkdirSync('.cache/screenshots/fb132-135', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/fb132-135/map-effects.png' });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.screenshot({ path: '.cache/screenshots/fb132-135/map-effects-dark.png' });
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  await effects.getByRole('button', { name: flag.name, exact: true }).click();
  const details = page.locator('.content-details');
  await details.locator('.description-text').getByRole('link', { name: '天气作品', exact: true }).click();
  await expect(details).toContainText(weather.description);
  await details.getByRole('button', { name: '返回上一项', exact: true }).click();
  await expect(details.locator('.card-annotation')).toHaveText('天气');
  await details.getByRole('button', { name: '天气', exact: true }).click();
  await expect(page.getByRole('tooltip')).toHaveText('这是被收起的天气规则');
  await page.screenshot({ path: '.cache/screenshots/fb132-135/annotation.png' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await details.getByRole('button', { name: '关闭明细', exact: true }).click();
  await effects.getByRole('button', { name: weather.name, exact: false }).click();
  await expect(details).toContainText(weather.description);
  await details.getByRole('button', { name: '关闭明细', exact: true }).click();
  // Locating while in overview must leave overview and focus the actual tile.
  await page.getByRole('button', { name: '全图', exact: true }).click();
  await effects.getByRole('button', { name: `定位 ${flag.name}`, exact: true }).click();
  await expect(page.getByRole('button', { name: '全图', exact: true })).toHaveAttribute('aria-pressed', 'false');
  const panelId = await effects.getByRole('button', { name: `定位 ${flag.name}`, exact: true }).getAttribute('data-panel-id');
  const library = await (await request.get('/api/library')).json();
  const panel = library.definitions.find((d: { id: string }) => d.id === 'seed-orbit').panels.find((p: { id: string }) => p.id === panelId);
  await expect.poll(async () => page.locator('.game-board').evaluate(svg => {
    const [x, y, width, height] = svg.getAttribute('viewBox')!.split(/\s+/).map(Number);
    return [Math.round(x + width / 2), Math.round(y + height / 2)];
  })).toEqual([panel.x, panel.y]);
  await page.setViewportSize({ width: 390, height: 844 });
  await effects.scrollIntoViewIfNeeded();
  await expect(effects).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '.cache/screenshots/fb132-135/phone.png' });
  await effects.locator('summary').click();
  await expect(effects.locator('.map-active-list')).not.toBeVisible();
  expect(await effects.evaluate(element => element.getBoundingClientRect().height)).toBeLessThan(50);
  await page.screenshot({ path: '.cache/screenshots/fb132-135/phone-collapsed.png' });
  await effects.locator('summary').click();
  await expect(effects.getByRole('button', { name: `定位 ${flag.name}`, exact: true })).toBeVisible();
});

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
  // 取景：滑条推到 6 倍（原先是放大四颗按钮，1.55 档连按四档约 5.95）后截这一格附近那一块，
  // 浅色与纯深灰各一张（标记垫底在两种主题下都要读得出形状）。
  // 用 page.screenshot + clip 而不是元素截图：元素截图会把指针留在格子上，那条原生 tooltip 正好盖住
  // 右下角那颗标记（本轮 1:1 那两张就被「棋盘插旗测试」那行字糊住了，等于什么都没核到）。
  mkdirSync('.cache/screenshots/第三十七波', { recursive: true });
  await page.locator('.board-camera .zoom-slider input[type="range"]').fill('6');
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
  // 再把滑条定在 4 倍（DEV-169：原先是连按棋盘自带的「放大」两档），截那一格的 1:1 与整盘两张。
  mkdirSync('.cache/screenshots/第三十二波', { recursive: true });
  // 取景一律显式点方案（不用 `colorScheme: null`）：实测在开过弹窗之后再清覆盖，页面还停在纯深灰那一套，
  // 出来的「浅色」图其实是暗的。主题默认「跟随系统」，显式 light / dark 才是可复现的取景口径（FB-035）。
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  await page.emulateMedia({ colorScheme: 'light' });
  const zoomSlider = page.locator('.board-camera .zoom-slider input[type="range"]');
  await zoomSlider.fill('4');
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
  // DEV-298：对局设置整块默认收起，先点开标题才够得着里面的场地事件。
  await settings.locator('> summary').click();
  await expect(settings).toHaveAttribute('open');
  const eventBlock = settings.locator('.match-settings-events');
  await eventBlock.locator('> summary').click();
  const picks = eventBlock.locator('.field-event-picks');
  // 内置地图那两项本来勾着（与 1433 行那条同一事实），取消慈善、再勾五项地图没有的。
  // 每一次点完都等那一项自己落定再点下一项：这颗勾选框是**服务端回来才生效**的受控框，
  // 连着点会让下一次点击按还没回来的旧清单重算整份设置、把前一次挤掉（联合打包那两轮
  // full 各丢过一～三项，单跑这条 1.5 秒必过）。等落定不是加超时，是让这一串点击变成
  // 真人那样一次一个。
  const pickOf = (name: string) => picks.locator('label').filter({ hasText: name }).locator('input');
  await pickOf('慈善').click();
  await expect(pickOf('慈善'), '取消地图自带的慈善').not.toBeChecked();
  for (const name of ['空袭', '战场', '疾行', '冰冻', '黏液']) {
    await pickOf(name).click();
    await expect(pickOf(name), `勾上 ${name}`).toBeChecked();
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

// FB-120（真人 2026-11-30，DEV-136）：作品「持有期间的展示」——棋子旁那颗常驻小徽，与玩家面板条目左边那枚。
// 两条走查都走工坊的「对局沙盒」：那条通道本来就是同一份 `Game` 渲染（`workshop/GameSandbox.tsx` 用
// `getPlayerView` 喂视图），所以徽标在沙盘与在真局里是同一处代码；颗数与排布的算法在
// `tests/display-effects.test.ts` 里钉，这里只钉「真的挂在画面上、真的随持有状态起落」。
test('keeps a resident badge by the pawn while the seat holds the reserve, and none for the unconfigured one (FB-120)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const three = { op: 'literal', value: 3 };
  const two = { op: 'literal', value: 2 };
  const one = { op: 'literal', value: 1 };
  const ten = { op: 'literal', value: 10 };
  // 一份配了展示（光环＋自定义文本＋「明暗闪烁」动作），一份没配：同一次授予，两边待遇要当场看得出差别。
  // 载体与动作写在同一条上正是第二轮的结构（真人 14:0x 拍板「载体 × 动作两层」），两边各跑各的动画。
  const badged = { kind: 'reserve', id: 'fb120-badged', name: '常驻徽标储备', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '配了展示的储备', scripts: [], display: { style: 'aura', motion: 'blink', source: 'text', text: '🔥蓄力中' } };
  const plain = { kind: 'reserve', id: 'fb120-plain', name: '未配展示的储备', author: '', revision: 1, stacking: 'cross', unit: 'turn', description: '没配这一条', scripts: [] };
  // 第三份配「徽标＋作品图像」：图像档**不再垫那层圆底板**（真人 2026-11-30 13:4x），作品图本身就是那颗图标。
  const imaged = { kind: 'reserve', id: 'fb120-image', name: '作品图徽标储备', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '配了光环＋作品图像的储备（十层 → ×10，就是真人 2026-12-01 那张截图的形状）', scripts: [], image: SQUARE_WEBP, display: { style: 'aura', source: 'image' } };
  // 第二轮的两档「粒子就是图标本身」：环绕（中央不放本体，三颗作品图绕着角色转）与飘落（本体在场，三颗往下散）。
  const orbit = { kind: 'reserve', id: 'fb120-orbit', name: '环绕粒子储备', author: '', revision: 1, stacking: 'cross', unit: 'turn', description: '环绕＋作品图像', scripts: [], image: SQUARE_WEBP, display: { style: 'orbit', source: 'image' } };
  const drift = { kind: 'reserve', id: 'fb120-drift', name: '飘落粒子储备', author: '', revision: 1, stacking: 'cross', unit: 'turn', description: '飘落＋自定义文本＋左右摇摆', scripts: [], display: { style: 'drift', motion: 'sway', source: 'text', text: '🎁' } };
  // 两个旧值都仍要读得出：`float` 归一成「角标＋上下漂浮」，被摘掉的 `sparkle` 归一成普通徽标；数据都不迁移。
  const legacy = { kind: 'reserve', id: 'fb120-legacy', name: '旧版漂浮储备', author: '', revision: 1, stacking: 'cross', unit: 'turn', description: '第一轮的 float 旧值', scripts: [], image: SQUARE_WEBP, display: { style: 'float', source: 'image' } };
  const starry = { kind: 'reserve', id: 'fb120-starry', name: '旧版星点储备', author: '', revision: 1, stacking: 'cross', unit: 'turn', description: '第一轮 sparkle 旧值（14:5x 已摘掉这一档）', scripts: [], image: SQUARE_WEBP, display: { style: 'sparkle', source: 'image' } };
  // 第三轮（真人 2026-11-30 16:2x：「作品内储备没有单独图片，在这个功能内让作品内储备套用主作品的图片」）：
  // 卡内储备那一层在工坊里**根本没有上传入口**，所以这条储备自己不带图，图挂在宿主卡上。
  const inlineReserve = { kind: 'reserve', id: 'fb120-inline', name: '卡内储备套图效果', author: '', revision: 1, stacking: 'cross', unit: 'turn', description: '自己没有图，该套本体那张卡的图', scripts: [], display: { style: 'badge', source: 'image' } };
  // 这条卡内储备挂在**授储卡自己**名下：卡内储备只能由本体那件作品授予（`shared/content.ts` 那条判定），
  // 而且只有这么配才刚好命中要验的事——储备本身没图、图挂在作品上。
  const grant = { kind: 'card', id: 'fb120-grant', name: '常驻徽标授储卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, image: SQUARE_WEBP, inlineReserves: [inlineReserve],
    scripts: [{ event: 'onPlay', body: [
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: two, reserveId: badged.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: one, reserveId: plain.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: ten, reserveId: imaged.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: one, reserveId: orbit.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: one, reserveId: drift.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: one, reserveId: legacy.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: one, reserveId: starry.id },
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: three, layers: one, reserveId: inlineReserve.id },
    ] }] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: '常驻徽标', definitions: [badged, plain, imaged, orbit, drift, legacy, starry, grant] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: grant.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: grant.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // 行动者那一席是沙盘写死的 `sandbox-0`（授储这张卡由它打出，两份储备都挂在它身上）。
  const pawn = page.locator('.board-pawn[data-player="sandbox-0"]');
  const badge = pawn.locator('.pawn-display[data-display-definition="fb120-badged"]');
  await expect(badge, '配了展示的那份储备一授予就在棋子旁常驻').toHaveCount(1);
  await expect(badge).toHaveAttribute('data-display-style', 'aura');
  await expect(badge).toHaveAttribute('data-display-source', 'text');
  await expect(badge).toHaveAttribute('data-display-count', '2');
  // 真人 2026-12-01：「角标（以及光环）模式下显示层数时，层数的数字（×2 含乘号）离得比较远，且有爆框现象」。
  // 两条各钉一个方向：数字整截（含描边的墨迹）必须在框里面，且与内容之间只留一条窄缝、不许空出一大段。
  // 框取 `.pawn-display-bed`；图像档不垫底板，那就取光环那一圈——那正是真人截图里看得见的那道边。
  const geometry = (locator: typeof badge) => locator.evaluate(node => {
    const box = (el: Element | null) => { if (!el) return null; const b = (el as SVGGraphicsElement).getBBox(); return { left: +b.x.toFixed(2), right: +(b.x + b.width).toFixed(2) }; };
    const frame = box(node.querySelector('.pawn-display-bed') ?? node.querySelector('.pawn-display-ring'));
    const content = box(node.querySelector('.pawn-display-glyph') ?? node.querySelector('.pawn-display-image'));
    const count = box(node.querySelector('.pawn-display-count'));
    return { frame, content, count };
  });
  const textGeometry = await geometry(badge);
  expect(textGeometry.count && textGeometry.frame, '×2 那颗要能同时读到数字与边框').toBeTruthy();
  expect(+(textGeometry.count!.right - textGeometry.frame!.right).toFixed(2), '「×N」不许顶出边框（2026-11-30 那版实测溢出 0.55，就是真人说的爆框）').toBeLessThanOrEqual(0);
  const textGap = +(textGeometry.count!.left - textGeometry.content!.right).toFixed(2);
  expect(textGap, '数字与内容之间只留一条窄缝（以前实测 1.3 起步、还额外背着 2.4 的内边距，看着就是「离得远」）').toBeLessThanOrEqual(2.4);
  expect(textGap, '也不能贴死糊在一起').toBeGreaterThan(0.2);
  // 作者那行文本在棋盘上**全画**、不裁字（缩字号由 shared/displayEffects.ts 那把尺算好）。
  await expect(badge.locator('.pawn-display-glyph')).toHaveText('🔥蓄力中');
  // 光环那一圈是「挂在谁身上」的颜色出口：那一圈必须画出来（颜色按席位，写在 inline stroke 上）。
  await expect(badge.locator('.pawn-display-ring')).toHaveCount(1);
  // 反过来钉一句：作者文本那档仍是胶囊底板——这次去掉的只有图像档那层圆，别把托底一并删了。
  await expect(badge.locator('.pawn-display-bed')).toHaveCount(1);
  // 「配了才有」：同一次授予里那份没配的作品，棋盘上什么都不多。
  await expect(page.locator('.pawn-display[data-display-definition="fb120-plain"]')).toHaveCount(0);
  // 图像档：作品图本身就是那颗图标，**不再垫那层圆底板**（真人 2026-11-30 13:4x「目前图标显示会固定加上一个圆，把它去掉」）；
  // 外框仍是原来那个圆的直径（10.4 见方），所以排布、光环与星点那两档的让位一寸没动。
  const imageBadge = pawn.locator('.pawn-display[data-display-definition="fb120-image"]');
  await expect(imageBadge).toHaveCount(1);
  await expect(imageBadge).toHaveAttribute('data-display-source', 'image');
  await expect(imageBadge.locator('.pawn-display-image')).toHaveAttribute('width', '10.4');
  await expect(imageBadge.locator('.pawn-display-bed'), '图像档不该再有那层圆底板').toHaveCount(0);
  await expect(imageBadge.locator('.pawn-display-body'), '本体仍在，只是不垫那层底板').toHaveCount(1);
  await expect(imageBadge).toHaveAttribute('data-display-count', '10');
  const imageGeometry = await geometry(imageBadge);
  expect(+(imageGeometry.count!.right - imageGeometry.frame!.right).toFixed(2), '图像＋×10 也不许顶出光环那一圈（真人那张截图就是这个形状）').toBeLessThanOrEqual(0);
  const imageGap = +(imageGeometry.count!.left - imageGeometry.content!.right).toFixed(2);
  expect(imageGap, '数字离作品图也要近').toBeLessThanOrEqual(2.4);
  expect(imageGap, '也别贴死').toBeGreaterThan(0.2);
  // 真人 2026-11-30 那句「该功能不影响游戏节奏，暂不加开关」的现证：这一台跑在 reduced-motion ＋ 游戏节奏「无」
  // ＋ 注入 `*{animation:none!important}` 的本地验证夹具下，光环那圈呼吸动画仍读得到动画名——
  // 靠的是 game-presentation.css 里那四条「三级权重＋!important」的点名豁免，不是把闸门删掉（口径也在单测里钉）。
  await expect.poll(async () => badge.locator('.pawn-display-ring').evaluate(node => getComputedStyle(node as Element).animationName)).toBe('display-breathe');
  // —— 第二轮（真人 2026-11-30 14:0x：「把图标本身作为粒子特效使用」，载体 × 动作两层）——
  // 环绕：三颗**作品图**沿棋子外沿等分、整圈自转，中央不放那颗小徽（粒子本身就是特效）。
  const orbitBadge = pawn.locator('.pawn-display[data-display-definition="fb120-orbit"]');
  await expect(orbitBadge, '环绕那一档也随持有状态在场').toHaveCount(1);
  await expect(orbitBadge).toHaveAttribute('data-display-style', 'orbit');
  await expect(orbitBadge).toHaveAttribute('data-display-motion', 'none');
  await expect(orbitBadge.locator('.pawn-display-body'), '环绕中央不放本体').toHaveCount(0);
  await expect(orbitBadge.locator('.pawn-display-particle')).toHaveCount(3);
  await expect(orbitBadge.locator('.pawn-display-particle-image'), '粒子用的就是这件作品的图').toHaveCount(3);
  await expect(orbitBadge.locator('.pawn-display-particle-image').first()).toHaveAttribute('width', '4.6');
  const orbitSpots = await orbitBadge.locator('.pawn-display-particle').evaluateAll(nodes => nodes.map(node => node.getAttribute('transform')));
  expect(new Set(orbitSpots).size, '三颗等分、各占一处，不叠成一朵').toBe(3);
  await expect.poll(async () => orbitBadge.locator('.pawn-display-orbit').evaluate(node => getComputedStyle(node as Element).animationName)).toBe('display-orbit-spin');
  // 飘落：**这一档中央也不放本体**（真人 14:5x「而不是再产生一个角标」），三颗文本粒子分布在角色图标上方与两侧、错相位往下掉（位置在外层、动画在内层，才不会都从同一条线上掉）。
  const driftBadge = pawn.locator('.pawn-display[data-display-definition="fb120-drift"]');
  await expect(driftBadge).toHaveAttribute('data-display-style', 'drift');
  await expect(driftBadge.locator('.pawn-display-body'), '飘落那一档不再多产生一颗角标').toHaveCount(0);
  await expect(driftBadge.locator('.pawn-display-particle')).toHaveCount(3);
  await expect(driftBadge.locator('.pawn-display-particle-glyph'), '那行短文本就是粒子本身').toHaveText(['🎁', '🎁', '🎁']);
  const dropSpots = await driftBadge.locator('.pawn-display-drop').evaluateAll(nodes => nodes.map(node => node.getAttribute('transform')));
  expect(new Set(dropSpots).size, '三颗横向撒开').toBe(3);
  const delays = await driftBadge.locator('.pawn-display-particle').evaluateAll(nodes => nodes.map(node => getComputedStyle(node as Element).animationDelay));
  expect(new Set(delays).size, '三颗错相位落下，不是一起掉').toBe(3);
  await expect.poll(async () => driftBadge.locator('.pawn-display-particle').first().evaluate(node => getComputedStyle(node as Element).animationName)).toBe('display-fall');
  // 这一档没有本体，所以作者选的附加动作挂在**整团粒子**那一层：下坠与摇摆各一层、互不顶掉。
  await expect(driftBadge).toHaveAttribute('data-display-motion', 'sway');
  await expect.poll(async () => driftBadge.locator('.pawn-display-falling').evaluate(node => getComputedStyle(node as Element).animationName)).toBe('display-sway');
  // 旧值兼容：第一轮写成 `style:'float'` 的作品照样读得出，归一成「角标＋上下漂浮」，存量数据不迁移。
  const legacyBadge = pawn.locator('.pawn-display[data-display-definition="fb120-legacy"]');
  await expect(legacyBadge).toHaveAttribute('data-display-style', 'badge');
  await expect(legacyBadge).toHaveAttribute('data-display-motion', 'float');
  await expect(legacyBadge.locator('.pawn-display-body')).toHaveCount(1);
  const starryBadge = pawn.locator('.pawn-display[data-display-definition="fb120-starry"]');
  await expect(starryBadge, '旧星点作品仍要在场（只是读成普通徽标）').toHaveCount(1);
  await expect(starryBadge).toHaveAttribute('data-display-style', 'badge');
  await expect(starryBadge.locator('.pawn-display-particle'), '不再往外围点那三颗小点').toHaveCount(0);
  // 载体与动作互不干涉：光环那一档同时跑着那一圈的呼吸与本体的明暗闪烁，两条动画各挂各的元素。
  await expect(badge).toHaveAttribute('data-display-motion', 'blink');
  await expect.poll(async () => badge.locator('.pawn-display-body').evaluate(node => getComputedStyle(node as Element).animationName)).toBe('display-blink');
  // 第三轮（真人 16:2x）：卡内储备的图像档，那张图必须来自**本体那件作品**。判据取反也在这里——
  // 判定的是「图从哪儿来」：卡内储备自己没有图，只有本体那张卡有 → 徽标里那张必须是卡的图。
  const inlineBadge = pawn.locator('.pawn-display[data-display-definition="fb120-inline"]');
  await expect(inlineBadge, '那条卡内储备随同一张牌被授予，徽标要在场').toHaveCount(1);
  await expect(inlineBadge).toHaveAttribute('data-display-source', 'image');
  await expect(inlineBadge.locator('.pawn-display-image')).toHaveAttribute('href', /^data:image\//);
  await expect(inlineBadge.locator('.pawn-display-bed'), '套上宿主那张图就不该退成首字白圆').toHaveCount(0);
  await expect(inlineBadge.locator('.pawn-display-glyph')).toHaveCount(0);
  // 第二处落点：玩家面板里那条储备条目左边的小徽（那条按钮点开明细的行为一字未改，FB-050 那圈照旧）。
  await page.locator('.player-status').first().click();
  const chip = page.locator('.status-effect', { hasText: badged.name }).locator('.status-effect-chip');
  await expect(chip).toHaveCount(1);
  await expect(chip).toHaveText('🔥蓄力中');
  // 侧栏那枚小徽与棋盘那颗同源：卡内储备也用宿主卡那张图（`withDisplayOwnerImage` 两处都过一层）。
  await expect(page.locator('.status-effect', { hasText: inlineReserve.name }).locator('.status-effect-chip img')).toHaveCount(1);
  await expect(page.locator('.status-effect', { hasText: plain.name }).locator('.status-effect-chip')).toHaveCount(0);
  // 小徽是纯装饰：不进读屏（`aria-hidden`），那条按钮自己那份 title 仍然写着「点开明细」。
  await expect(page.locator('.status-effect', { hasText: badged.name })).toHaveAttribute('title', /明细/);
  await expect(page.locator('.status-effect', { hasText: badged.name }).locator('.status-effect-chip')).toHaveAttribute('aria-hidden', 'true');
  // 实拍两档留给真人复验比对（浅色与黑夜各一整盘＋一枚徽标特写）。
  // 第二轮起这一族**永远在动**（环绕转、飘落掉、动作不停），Playwright 那套「等元素停稳再截」的判据永远等不到，
  // 所以这几张一律带 `animations: 'disabled'`：截前把动画钉在第一帧，拍的是同一份画法，不是等一个不存在的静止。
  const still = { animations: 'disabled' } as const;
  const bedFill = () => badge.locator('.pawn-display-bed').evaluate(node => getComputedStyle(node as Element).fill);
  const lightFill = await bedFill();
  await pawn.screenshot({ path: '.cache/screenshots/dev139-count-fit/x10-fit.png', scale: 'device', ...still });
  await page.locator('.game-board').screenshot({ path: '.cache/screenshots/dev136-reserve-badge/light.png', ...still });
  await pawn.screenshot({ path: '.cache/screenshots/dev136-reserve-badge/light-pawn.png', scale: 'device', ...still });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  // 黑夜一套不给这一族补色：本体那颗白底的填充色在两档下必须一字不差（与 `.tile-marker-*` 同一条口径——
  // 白底垫底＋内容带深描边那套画法本来就在深浅两档都读得出，不需要各写一遍）。
  await expect(badge.locator('.pawn-display-bed')).toHaveCSS('fill', lightFill);
  await page.locator('.game-board').screenshot({ path: '.cache/screenshots/dev136-reserve-badge/dark.png', ...still });
  await pawn.screenshot({ path: '.cache/screenshots/dev136-reserve-badge/dark-pawn.png', scale: 'device', ...still });
});

test('shows the GIFT badge while the card is in hand and drops it the moment the card leaves (FB-120)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 徽标档，内容来源选「作品图像」但这件作品没上传图 → 用作品名第一个码点顶上（退让那条）。
  const gift = { kind: 'card', id: 'fb120-gift', name: '🔥徽标礼物', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 3, hyper: false, scripts: [], display: { style: 'badge', source: 'image' } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: '徽标礼物', definitions: [gift] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: gift.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // 沙盘那副牌按开局种子发，内容哈希一变发牌就变——所以这一条不赌运气：用沙盘自己的手牌编辑把这张塞给
  // 行动者那一席（`sandbox-0`），再逐张「移除」。手牌编辑写的是沙盒那份**场景**，正在跑的局读的是 `state`，
  // 中间隔一颗「应用局面」（`GameSandbox.applyScene` → `startScene` 原样克隆场景，不重新发牌），所以起落完全可复现。
  const handRow = page.locator('.sandbox-hand + .sandbox-hand-list li', { hasText: gift.name });
  const applyScene = async () => {
    await page.getByRole('button', { name: '应用局面', exact: true }).click();
  };
  // GIFT 的「持有期间」＝在手牌里（视图那份 gifts 就是从手牌统计的，没多下发任何东西）。
  const pawn = page.locator('.board-pawn[data-player="sandbox-0"]');
  const badge = pawn.locator('.pawn-display[data-display-definition="fb120-gift"]');
  await page.getByLabel('添加手牌').click();
  // DEV-188：「添加手牌」那颗下拉换成了触发按钮＋通用作品选择窗口（单选）：点开、点中那件、窗口自关。
  const handDialog = page.getByRole('dialog', { name: '添加手牌', exact: true });
  await expect(handDialog).toBeVisible();
  await handDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: gift.name }) }).click();
  await expect(handDialog).toHaveCount(0);
  await page.getByRole('button', { name: '加入手牌', exact: true }).click();
  await applyScene();
  expect(await handRow.count(), '这一席手里至少看得见自己刚塞进去的那张').toBeGreaterThanOrEqual(1);
  await expect(badge, 'GIFT 还在手上时棋子旁就该有徽标').toHaveCount(1);
  await expect(badge).toHaveAttribute('data-display-style', 'badge');
  await expect(badge).toHaveAttribute('data-display-source', 'image');
  await expect(badge.locator('.pawn-display-glyph'), '没有作品图就用作品名第一个码点顶上').toHaveText('🔥');
  await expect(badge.locator('.pawn-display-bed'), '这种顶上的字仍留底板（去掉的只有带作品图那种的圆）').toHaveCount(1);
  await expect(badge).toHaveAttribute('data-display-loop', 'still');
  // 载体是普通徽标、又没选附加动作 → 这一颗就是静止的（要动去「附加动作」那一栏挑，见上面环绕／飘落那两段）。
  // 同一定义的多份**并成一颗**：这一席手里哪怕有两张，棋子旁也只挂一颗（多出来的份数写在「×N」上）。
  expect(await badge.count(), '多张也只一颗徽标').toBe(1);
  // 徽标是**按席位**各画各的：先记下这一席之外还有几颗（谁握着这张随发牌走，不赌具体席位）。
  const holders = page.locator('.pawn-display[data-display-definition="fb120-gift"]');
  const otherSeats = () => holders.evaluateAll(nodes => nodes.filter(node => node.closest('.board-pawn')?.getAttribute('data-player') !== 'sandbox-0').length);
  const othersBefore = await otherSeats();
  // 逐张从手里拿掉，拿到一张不剩，再应用局面 → 这一席的徽标当场消失（不是等下一回合）。
  for (let copies = await handRow.count(); copies > 0; copies--) {
    await handRow.first().getByRole('button', { name: '移除', exact: true }).click();
  }
  await expect(handRow, '沙盒那侧的手牌里确实一张都不剩').toHaveCount(0);
  await applyScene();
  await expect(badge, '脱手那一刻这一席的徽标当场没了').toHaveCount(0);
  expect(await otherSeats(), '别的席位若还握着这张，那颗照旧在场').toBe(othersBefore);
});

test('fullscreen view keeps the match interactive and supports the web fallback', async ({ page }) => {
  // Fullscreen API 被拒绝时，同一份全屏版式仍须可用，不把浏览器能力当成游戏功能前提。
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('fullscreen fallback')); };
  });
  await match(page);
  const root = page.locator('.game-page');
  const toggle = page.getByRole('button', { name: '全屏视图', exact: true });
  await toggle.click();
  await expect(root).toHaveClass(/fullscreen-view/);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const wideBox = (await root.boundingBox())!;
  expect(wideBox.x).toBe(0);
  expect(wideBox.width).toBe(1920);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const settingsPanel = page.locator('.fullscreen-settings');
  await expect(settingsPanel).toBeHidden();
  await expect(page.getByRole('switch', { name: '自动掷骰', exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '展开设置', exact: true }).click();
  await expect(page.getByRole('switch', { name: '自动掷骰', exact: true })).toBeVisible();
  await expect(page.locator('.fullscreen-settings .status-pill')).toBeVisible();
  await expect(page.locator('.game-controls > .status-pill')).toHaveCount(0);
  await expect(settingsPanel).toBeVisible();
  expect(await settingsPanel.locator('.motion-toggle').count()).toBeGreaterThanOrEqual(1);
  const settingsBox = (await settingsPanel.boundingBox())!;
  const toolbarBox = (await page.locator('.game-toolbar').boundingBox())!;
  expect(settingsBox.y).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height - 1);
  const cameraBox = (await page.locator('.board-stage > .board-camera').boundingBox())!;
  expect(cameraBox.height).toBeLessThanOrEqual(64);
  await page.screenshot({ path: '.cache/screenshots/fullscreen/desktop-settings.png' });
  await page.getByRole('button', { name: '收起设置', exact: true }).click();
  await expect(settingsPanel).toBeHidden();
  mkdirSync('.cache/screenshots/fullscreen', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/fullscreen/desktop-fallback.png' });
  const chat = page.locator('.chat-panel'), log = page.locator('.match-log');
  await expect(chat).not.toHaveAttribute('open');
  await expect(log).not.toHaveAttribute('open');
  await chat.locator('summary').click();
  await expect(chat).toHaveAttribute('open', '');
  await expect(chat.locator('.chat-log')).toBeVisible();
  await log.locator('summary').click();
  await expect(log).toHaveAttribute('open', '');
  await expect(log.locator('.event-log')).toBeVisible();
  const playerListBox = (await page.locator('.player-list').boundingBox())!;
  const chatBox = (await chat.boundingBox())!, logBox = (await log.boundingBox())!;
  expect(chatBox.y).toBeLessThan(120);
  expect(logBox.y).toBeGreaterThanOrEqual(cameraBox.y + cameraBox.height - 1);
  expect(logBox.height).toBeGreaterThanOrEqual(playerListBox.height - 1);
  expect(logBox.x + logBox.width).toBeGreaterThan((page.viewportSize()!.width - 20));
  await chat.locator('summary').click();
  await expect(chat).not.toHaveAttribute('open');
  await log.locator('summary').click();
  await expect(log).not.toHaveAttribute('open');
  await page.getByRole('button', { name: '展开', exact: true }).click();
  const expandedCard = page.locator('.hand-card').first();
  expect((await expandedCard.boundingBox())!.width).toBeGreaterThanOrEqual(340);
  await expect(expandedCard.locator('p').first()).toBeVisible();
  expect(await page.locator('.hand-section').evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await page.screenshot({ path: '.cache/screenshots/fullscreen/desktop-expanded.png' });
  // 玩家仍是列表，而不是被强行拆成四角；列表里的详情入口照旧可用。
  expect(await page.locator('.player-list').evaluate(element => getComputedStyle(element).display)).toBe('grid');
  const playerScroll = await page.evaluate(() => ({
    info: getComputedStyle(document.querySelector('.player-info')!).overflowY,
    list: getComputedStyle(document.querySelector('.player-list')!).overflowY,
  }));
  expect(playerScroll.info).toBe('visible');
  expect(playerScroll.list).toBe('auto');
  await page.locator('.player-list .player-status').first().click();
  await expect(page.locator('.status-details')).toBeVisible();
  await page.getByRole('button', { name: '退出全屏', exact: true }).click();
  await expect(root).not.toHaveClass(/fullscreen-view/);
});

test('fullscreen compact layout keeps the map dominant and switches one information column', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: localURL(), hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('fullscreen fallback')); };
    });
    const catalog = toCatalog(samplePack());
    catalog.cards['fullscreen-field'] = { ...catalog.cards['seed-pocket'], id: 'fullscreen-field', name: '全屏场地卡', cardType: 'field' };
    catalog.cards['fullscreen-banner'] = { ...catalog.cards['seed-pocket'], id: 'fullscreen-banner', name: '全屏旗帜', cardType: 'banner' };
    catalog.reserves ??= {};
    catalog.reserves['fullscreen-global'] = { kind: 'global', id: 'fullscreen-global', name: '全屏全局效果', author: '', revision: 1, stacking: 'stack', unit: 'chapter', description: '', scripts: [] };
    const { view, update } = await match(page, true, false, catalog);
    const panel = view.players[0].position;
    view.field = { card: { uid: 'fullscreen-field-instance', definitionId: 'fullscreen-field' }, owner: 'u0' };
    view.banners = [{ card: { uid: 'fullscreen-banner-instance', definitionId: 'fullscreen-banner' }, owner: 'u0', panel, hidden: false }];
    view.reserves = [{ id: 'fullscreen-global-instance', definitionId: 'fullscreen-global', owner: '__global', remaining: 'permanent', layers: 2 }];
    for (let seat = view.players.length; seat < 8; seat++) {
      const extra = structuredClone(view.players[0]);
      extra.id = `fullscreen-extra-${seat}`;
      extra.seat = seat;
      extra.name = `扩展玩家${seat + 1}`;
      view.players.push(extra);
    }
    view.revision++; update();
    await page.getByRole('button', { name: '全屏视图', exact: true }).tap();
    const root = page.locator('.game-page');
    await expect(root).toHaveClass(/fullscreen-view/);
    await expect(root).toHaveClass(/compact-view/);
    await expect(root).toHaveClass(/players-over-four/);
    expect(await page.locator('.game-layout').evaluate(element => getComputedStyle(element).display)).toBe('grid');
    expect(await page.locator('.board-area').evaluate(element => getComputedStyle(element).display)).toBe('contents');
    expect(await page.locator('.board-stage').evaluate(element => getComputedStyle(element).display)).toBe('contents');
    expect(await root.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(250, 251, 252)');
    const layoutToggle = page.locator('.compact-toggle');
    await expect(layoutToggle.getByRole('button')).toHaveCount(2);
    await expect(layoutToggle.getByRole('button', { name: '精简', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(layoutToggle.getByRole('button', { name: '标准', exact: true })).toHaveAttribute('aria-pressed', 'false');
    expect(await page.locator('.game-sidebar').evaluate(element => getComputedStyle(element).borderTopWidth)).toBe('1px');
    expect(await page.locator('.player-list').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    const tabs = page.locator('.compact-tabs .compact-tab');
    await expect(tabs).toHaveCount(4);
    await expect(page.locator('.game-sidebar')).toBeVisible();
    await expect(page.locator('.board-stage .hand-section')).toBeHidden();
    await expect(page.locator('.chat-panel')).toBeHidden();
    await expect(page.locator('.match-log')).toBeHidden();
    const fieldEffects = page.locator('.map-active-effects');
    await expect(fieldEffects).toBeVisible();
    await fieldEffects.locator('summary').tap();
    await expect(fieldEffects).toHaveAttribute('open', '');
    await expect(fieldEffects).toContainText('全屏场地卡');
    await expect(fieldEffects).toContainText('全屏旗帜');
    await expect(fieldEffects).toContainText('全屏全局效果');
    await expect(page.locator('.board-stage > .turn-label')).toBeVisible();
    await expect(page.locator('.board-stage > .board-camera')).toBeVisible();
    const geometry = await page.evaluate(() => {
      const rect = (selector: string) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
      };
      return { map: rect('.board-stage > .board-svg'), tabs: rect('.compact-tabs'), actions: rect('.board-action-dock'), panel: rect('.game-sidebar') };
    });
    expect(geometry.tabs.y).toBeGreaterThanOrEqual(geometry.map.bottom - 1);
    expect(geometry.actions.bottom).toBeLessThanOrEqual(geometry.tabs.y + 1);
    expect(geometry.panel.y).toBeGreaterThanOrEqual(geometry.tabs.bottom - 1);
    expect(geometry.panel.bottom).toBeLessThanOrEqual(844 + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    mkdirSync('.cache/screenshots/fullscreen', { recursive: true });
    await page.screenshot({ path: '.cache/screenshots/fullscreen/mobile-compact.png' });
    await tabs.nth(1).tap();
    await expect(page.locator('.board-stage .hand-section')).toBeVisible();
    await expect(page.locator('.game-sidebar')).toBeHidden();
    expect(await page.locator('.hand-cards').evaluate(element => getComputedStyle(element).display)).toBe('grid');
    await expect(page.locator('.hand-section .hand-actions button')).toHaveCount(2);
    await expect(page.locator('.hand-section')).not.toHaveClass(/hand-collapsed/);
    expect(await page.locator('.hand-section').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await page.screenshot({ path: '.cache/screenshots/fullscreen/mobile-compact-hand.png' });
    await tabs.nth(2).tap();
    await expect(page.locator('.match-log')).toBeVisible();
    await expect(page.locator('.match-log')).toHaveAttribute('open', '');
    await tabs.nth(3).tap();
    await expect(page.locator('.chat-panel')).toBeVisible();
    await expect(page.locator('.chat-panel')).toHaveAttribute('open', '');
    await tabs.nth(0).tap();
    await expect(page.locator('.game-sidebar')).toBeVisible();
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(root).toHaveClass(/compact-view/);
    const narrowPanelBox = (await page.locator('.game-sidebar').boundingBox())!;
    expect(narrowPanelBox.y + narrowPanelBox.height).toBeLessThanOrEqual(741);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const viewport of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport);
      await expect(root).toHaveClass(/compact-view/);
      expect(await page.locator('.game-layout').evaluate(element => getComputedStyle(element).display)).toBe('grid');
      const landscape = await page.evaluate(() => {
        const rect = (selector: string) => {
          const box = document.querySelector(selector)!.getBoundingClientRect();
          return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
        };
        return { map: rect('.board-stage > .board-svg'), tabs: rect('.compact-tabs'), actions: rect('.board-action-dock'), panel: rect('.game-sidebar') };
      });
      expect(landscape.tabs.x).toBeGreaterThanOrEqual(landscape.map.right - 1);
      expect(landscape.actions.right).toBeLessThanOrEqual(landscape.map.right + 1);
      expect(landscape.actions.bottom).toBeLessThanOrEqual(viewport.height + 1);
      expect(landscape.panel.x).toBeGreaterThanOrEqual(landscape.map.right - 1);
      expect(landscape.panel.right).toBeLessThanOrEqual(viewport.width + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `.cache/screenshots/fullscreen/mobile-compact-landscape-${viewport.width}.png` });
    }
  } finally { await context.close(); }
});

test('fullscreen compact layout uses a right column in landscape without touch detection', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: localURL(), viewport: { width: 844, height: 390 } });
  try {
    const page = await context.newPage();
    await match(page);
    await page.getByRole('button', { name: '全屏视图', exact: true }).click();
    const root = page.locator('.game-page');
    await expect(root).toHaveClass(/fullscreen-view compact-view/);
    expect(await page.locator('.game-layout').evaluate(element => getComputedStyle(element).display)).toBe('grid');
    const landscape = await page.evaluate(() => {
      const rect = (selector: string) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return { x: box.x, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
      };
      return { map: rect('.board-stage > .board-svg'), tabs: rect('.compact-tabs'), panel: rect('.game-sidebar') };
    });
    expect(landscape.tabs.x).toBeGreaterThanOrEqual(landscape.map.right - 1);
    expect(landscape.panel.x).toBeGreaterThanOrEqual(landscape.map.right - 1);
    expect(landscape.panel.right).toBeLessThanOrEqual(845);
    await page.locator('.compact-tabs .compact-tab').nth(1).click();
    await expect(page.locator('.board-stage .hand-section')).toBeVisible();
    await expect(page.locator('.game-sidebar')).toBeHidden();
    mkdirSync('.cache/screenshots/fullscreen', { recursive: true });
    await page.screenshot({ path: '.cache/screenshots/fullscreen/desktop-compact-landscape-844.png' });
  } finally { await context.close(); }
});

// DEV-285：全屏默认档按设备显示效果分类——手机竖屏／横屏与平板竖屏默认精简，平板横屏与桌面默认标准；
// 只看分辨率与宽高比例，视口变化时按设备档重取默认。
test('fullscreen compact default follows the device display class', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: localURL(), viewport: { width: 768, height: 1024 } });
  try {
    const page = await context.newPage();
    await match(page);
    await page.getByRole('button', { name: '全屏视图', exact: true }).click();
    const root = page.locator('.game-page');
    // 平板竖屏（768×1024）进入全屏即默认精简。
    await expect(root).toHaveClass(/fullscreen-view compact-view/);
    mkdirSync('.cache/screenshots/fullscreen', { recursive: true });
    await page.screenshot({ path: '.cache/screenshots/fullscreen/tablet-portrait-compact.png' });
    const classes: Array<[{ width: number; height: number }, boolean]> = [
      [{ width: 820, height: 1180 }, true], // 平板竖屏（11 寸档）
      [{ width: 390, height: 844 }, true], // 手机竖屏
      [{ width: 844, height: 390 }, true], // 手机横屏
      [{ width: 1024, height: 768 }, false], // 平板横屏
      [{ width: 1280, height: 800 }, false], // 桌面
      [{ width: 900, height: 700 }, false], // 桌面小视口（横屏）
    ];
    for (const [viewport, compact] of classes) {
      await page.setViewportSize(viewport);
      if (compact) await expect(root).toHaveClass(/compact-view/);
      else await expect(root).not.toHaveClass(/compact-view/);
      await expect(root).toHaveClass(/fullscreen-view/);
    }
  } finally { await context.close(); }
});

test('fullscreen desktop view scales panels before overlapping when viewport shrinks', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: localURL(), viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await match(page);
    await page.getByRole('button', { name: '全屏视图', exact: true }).click();
    mkdirSync('.cache/screenshots/fullscreen', { recursive: true });
    for (const viewport of [{ width: 900, height: 700 }, { width: 700, height: 650 }]) {
      await page.setViewportSize(viewport);
      const boxes = await page.evaluate(() => {
        const rect = (selector: string) => {
          const box = document.querySelector(selector)!.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
        };
        return {
          playerInfo: rect('.player-info'), chat: rect('.chat-panel'), log: rect('.match-log'),
          turn: rect('.board-stage > .turn-label'), camera: rect('.board-stage > .board-camera'),
          action: rect('.board-action-dock .action-panel'), hand: rect('.board-stage .hand-section'),
        };
      });
      expect(boxes.playerInfo.right).toBeLessThanOrEqual(boxes.chat.left + 1);
      expect(boxes.chat.right).toBeLessThanOrEqual(boxes.log.left + 1);
      expect(boxes.turn.right).toBeLessThanOrEqual(boxes.camera.left + 1);
      expect(boxes.playerInfo.bottom).toBeLessThanOrEqual(boxes.hand.top + 1);
      expect(boxes.log.bottom).toBeLessThanOrEqual(boxes.hand.top + 1);
      expect(boxes.action.bottom).toBeLessThanOrEqual(boxes.hand.top + 1);
      const zoomRange = page.locator('.board-stage > .board-camera .zoom-slider input[type="range"]');
      const zoomReadout = page.locator('.board-stage > .board-camera .map-zoom-readout');
      await expect(zoomReadout).toBeVisible();
      expect(await zoomRange.isVisible()).toBe(viewport.width >= 800);
      await page.screenshot({ path: `.cache/screenshots/fullscreen/desktop-compact-${viewport.width}x${viewport.height}.png` });
    }
  } finally { await context.close(); }
});

test('fullscreen view uses the webpage immersive layout without requesting native fullscreen', async ({ page }) => {
  await match(page);
  await page.evaluate(() => {
    const probe = window as unknown as { nativeFullscreenRequests: number };
    probe.nativeFullscreenRequests = 0;
    Element.prototype.requestFullscreen = function () {
      probe.nativeFullscreenRequests++;
      return Promise.resolve();
    };
  });
  await page.getByRole('button', { name: '全屏视图', exact: true }).click();
  const root = page.locator('.game-page');
  await expect(root).toHaveClass(/fullscreen-view/);
  expect(await page.evaluate(() => (window as unknown as { nativeFullscreenRequests: number }).nativeFullscreenRequests)).toBe(0);
  expect(await root.evaluate(element => getComputedStyle(element).position)).toBe('fixed');
  await page.getByRole('button', { name: '退出全屏', exact: true }).click();
  await expect(root).not.toHaveClass(/fullscreen-view/);
});

test('fullscreen hand overflow keeps active, hand cards and action buttons reachable', async ({ page }) => {
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('fullscreen fallback')); };
  });
  const catalog = toCatalog(samplePack());
  catalog.actives ??= {};
  catalog.actives['overflow-active'] = { id: 'overflow-active', kind: 'active', name: '溢出主动', description: '溢出走查', author: '', revision: 1, scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  catalog.characters['seed-wanderer'].activeIds = ['overflow-active'];
  const { view, update } = await match(page, true, false, catalog);
  view.players[0].hand = Array.from({ length: 4 }, (_, index) => ({ uid: `overflow-hand-${index}`, definitionId: 'seed-pocket' }));
  view.players[0].handCount = 4;
  view.pending = { id: 'overflow-choice', actor: 'u0', kind: 'standby', label: '待机选择', options: [{ value: 'move', label: '移动', primary: true }, { value: 'overflow-hand-0', label: '获得星星' }] };
  view.revision++; update();
  await page.getByRole('button', { name: '全屏视图', exact: true }).click();
  const actionPanel = page.locator('.board-action-dock .action-panel');
  const compactActionBox = (await actionPanel.boundingBox())!;
  const readButtonStyles = () => page.evaluate(() => Array.from(document.querySelectorAll<HTMLButtonElement>('.action-options button')).map(button => ({
    text: button.textContent,
    disabled: button.disabled,
    opacity: getComputedStyle(button).opacity,
    background: getComputedStyle(button).backgroundColor,
    color: getComputedStyle(button).color,
  })));
  const compactButtons = await readButtonStyles();
  expect(compactButtons.find(button => button.text === '使用卡片')?.opacity).toBe('0.45');
  expect(new Set(compactButtons.map(button => button.background)).size).toBe(1);
  expect(new Set(compactButtons.map(button => button.color)).size).toBe(1);
  expect(compactButtons.every(button => button.background === 'rgb(255, 255, 255)')).toBe(true);
  expect(compactButtons.every(button => button.color === 'rgb(33, 37, 43)')).toBe(true);

  const strip = page.locator('.board-stage .hand-cards');
  await expect(strip.locator(':scope > *')).toHaveCount(5);
  const metrics = await strip.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const first = element.children[0].getBoundingClientRect();
    return { clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, boundsLeft: bounds.left, firstLeft: first.left };
  });
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  expect(metrics.firstLeft).toBeGreaterThanOrEqual(metrics.boundsLeft - 1);
  await strip.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  const endMetrics = await strip.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const last = element.lastElementChild!.getBoundingClientRect();
    return { scrollLeft: element.scrollLeft, boundsRight: bounds.right, lastRight: last.right };
  });
  expect(endMetrics.scrollLeft).toBeGreaterThan(0);
  expect(endMetrics.lastRight).toBeLessThanOrEqual(endMetrics.boundsRight + 1);

  const readExpanded = () => page.evaluate(() => {
    const action = document.querySelector('.board-action-dock .action-panel')!;
    const hand = document.querySelector('.hand-section')!;
    const actionBounds = action.getBoundingClientRect();
    const handBounds = hand.getBoundingClientRect();
    return {
      actionBottom: actionBounds.bottom,
      handTop: handBounds.top,
      handBackground: getComputedStyle(hand).backgroundColor,
      actionBackground: getComputedStyle(action).backgroundColor,
    };
  });
  await page.getByRole('button', { name: '展开', exact: true }).click();
  const expandedActionBox = (await actionPanel.boundingBox())!;
  expect(expandedActionBox).toEqual(compactActionBox);
  await page.locator('.board-stage .hand-card').first().click();
  const expandedButtons = await readButtonStyles();
  expect(new Set(expandedButtons.map(button => button.background)).size).toBe(1);
  expect(new Set(expandedButtons.map(button => button.color)).size).toBe(1);
  expect(expandedButtons.find(button => button.text === '使用卡片')?.opacity).toBe('1');
  await expect(page.getByRole('button', { name: '使用卡片', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '移动', exact: true })).toBeVisible();
  const desktopExpanded = await readExpanded();
  expect(desktopExpanded.actionBottom).toBeLessThanOrEqual(desktopExpanded.handTop);
  expect(desktopExpanded.handBackground).not.toBe('rgba(0, 0, 0, 0)');
  expect(desktopExpanded.actionBackground).toBe('rgba(0, 0, 0, 0)');
  const expectedDesktopBottom = await page.evaluate(() => innerHeight - (21 * innerHeight / 100 + 87));
  expect(desktopExpanded.actionBottom).toBeCloseTo(expectedDesktopBottom, 1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.compact-tabs .compact-tab').nth(1).click();
  await expect(page.locator('.board-stage .hand-section')).toBeVisible();
  const mobileExpanded = await readExpanded();
  expect(mobileExpanded.actionBottom).toBeLessThanOrEqual(mobileExpanded.handTop);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const darkButtons = await readButtonStyles();
  expect(new Set(darkButtons.map(button => button.background)).size).toBe(1);
  expect(new Set(darkButtons.map(button => button.color)).size).toBe(1);
  expect(darkButtons.every(button => button.background === 'rgb(40, 40, 40)')).toBe(true);
  expect(darkButtons.every(button => button.color === 'rgb(218, 218, 218)')).toBe(true);
});
