import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';


import { samplePack, toCatalog } from '../../src/shared/sample';

import { mapBoardLayout } from '../../src/shared/mapLayout';

import { match } from './presentation.helpers';
import { artAreas, artAreaProblems, SQUARE_WEBP } from './art-fixtures';


test('mobile cues stay on board, skip a CPU burst and honor reduced motion across reconnects', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { emit, emitBatch, close, view } = await match(page);
  view.players[0].name = '这是一位名称特别长的桌游玩家测试自动换行';
  mkdirSync('.cache/screenshots', { recursive: true });
  emit({ type: 'battle', actor: 'u0', target: 'cpu-2' });
  await expect(page.locator('.presentation-battle')).toBeVisible();
  const box = (await page.locator('.presentation-cue').boundingBox())!;
  const board = (await page.locator('.board-stage').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(board.x);
  expect(box.x + box.width).toBeLessThanOrEqual(board.x + board.width);
  expect(box.y + box.height).toBeLessThanOrEqual(board.y + board.height);
  await page.screenshot({ path: '.cache/screenshots/presentation-phone.png', fullPage: true, animations: 'disabled' });
  emitBatch(Array.from({ length: 30 }, () => ({ type: 'resource' as const, actor: 'u0', resource: 'stars' as const, delta: 1 })));
  await page.getByRole('button', { name: '动画效果：无' }).click();
  await page.clock.runFor(2000);
  await expect(page.locator('.presentation-banner--resource').last()).toBeVisible();
  await page.clock.runFor(3200);
  await expect(page.locator('.presentation-banner--resource')).toHaveCount(0);
  await page.getByRole('button', { name: '动画效果：无' }).click();
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 6, dice: 1 });
  await page.clock.runFor(1);
  await expect(page.locator('.cue-die')).toHaveCSS('animation-name', 'none');
  await page.clock.runFor(1250);
  await expect(page.getByRole('button', { name: '掷骰前进', exact: true })).toBeEnabled();
  close();
  await expect(page.locator('.status-pill').filter({ hasText: '重连中 · CPU 已接管' })).toBeVisible();
  emit({ type: 'norma', actor: 'u0', level: 3 });
  await page.clock.runFor(2100);
  await expect(page.getByText('实时同步', { exact: true })).toBeVisible();
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.getByRole('button', { name: '动画效果：无' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByRole('button', { name: '动画效果：无' })).toBeEnabled();
  await expect(page.getByRole('button', { name: '动画效果：无' })).toHaveAttribute('aria-pressed', 'true');
  view.ended = true; view.winner = 'u0';
  emit({ type: 'victory', actor: 'u0' });
  await expect(page.locator('.presentation-victory')).toBeVisible();
  await page.clock.runFor(1250);
  const result = (await page.locator('.victory-result').boundingBox())!;
  const stage = (await page.locator('.board-stage').boundingBox())!;
  expect(result.y).toBeGreaterThanOrEqual(stage.y);
  expect(result.y + result.height).toBeLessThanOrEqual(stage.y + stage.height);
  await expect(page.getByRole('button', { name: '返回房间', exact: true })).toBeVisible();
});

// FB-145（真人 2026-12-20）：卡面卡文与明细窗口统一——手牌卡面说明那个 <p> 与 .description-text 同一档
// white-space:pre-wrap（作者主动添加的换行由此生效）。角色卡面 .character-card-info p 与它是同一条规则。
test('card face descriptions use the details-window wrapping (FB-145)', async ({ page }) => {
  await match(page);
  await expect(page.locator('.hand-card p').first()).toHaveCSS('white-space', 'pre-wrap');
});


test('map details animate in and retain panel and backdrop through close and Escape', async ({ page }) => {
  await match(page);
  await page.locator('.board-panel').first().click({ button: 'right', force: true });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('animation-name', 'details-enter');
  const openingOpacity = await dialog.evaluate(element => {
    const animation = element.getAnimations()[0];
    animation.pause(); animation.currentTime = 200;
    return Number(getComputedStyle(element).opacity);
  });
  expect(openingOpacity).toBeGreaterThan(0);
  expect(openingOpacity).toBeLessThan(1);
  await expect.poll(() => dialog.evaluate(element => getComputedStyle(element, '::backdrop').animationName)).toBe('details-backdrop-enter');
  await page.getByRole('button', { name: '关闭明细' }).click();
  await expect(dialog).toHaveClass(/is-closing/);
  await expect(dialog).toHaveCSS('animation-name', 'details-leave');
  await page.clock.runFor(200);
  await expect(dialog).toHaveCount(1);
  await page.clock.runFor(200);
  await expect(dialog).toHaveCount(0);
  await page.locator('.board-panel').first().click({ button: 'right', force: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveClass(/is-closing/);
  await page.clock.runFor(400);
  await expect(dialog).toHaveCount(0);
});


// 作品名「注音」：只有完整卡面显示——手牌「展开」档那张有，「紧凑」档那张缩略卡面没有，
// 卡片选择弹窗里的卡面也没有；作品明细的标题上方是另一处显示位置（口径在 src/shared/types.ts）。
test('the name reading rides the full card face and the details title only', async ({ page }) => {
  const ruby = '朗读ふりがな';
  const catalog = toCatalog(samplePack());
  catalog.cards['seed-pocket'].nameRuby = ruby;
  const { view, update } = await match(page, true, true, catalog);
  view.players[0].hand = [{ uid: 'ui-ruby-card', definitionId: 'seed-pocket' }];
  view.players[0].handCount = 1;
  view.pending = { id: 'ui-ruby-standby', actor: 'u0', kind: 'standby', label: '选择卡片', options: [{ value: 'ui-ruby-card', label: '卡片' }] };
  update();
  const card = page.locator('.board-stage .hand-card');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.name-ruby')).toHaveCount(0);
  await page.getByRole('button', { name: '展开', exact: true }).click();
  await expect(card.locator('h3 > .name-ruby')).toHaveText(ruby);
  await card.click({ button: 'right' });
  const details = page.locator('.content-details');
  await expect(details.locator('h2 .name-ruby')).toHaveText(ruby);
  await details.getByRole('button', { name: '关闭明细' }).click();
  await page.clock.runFor(400);
  await expect(details).toHaveCount(0);
  // 手牌仍停在「展开」档，但那份弹窗里的卡面是缩略的那份，注音不跟着过去。
  view.pending = { id: 'ui-ruby-picker', actor: 'u0', kind: 'effect', label: '挑一张牌', options: [{ value: 'ui-ruby-card', label: '卡片', card: true, cardId: 'seed-pocket', cardZone: 'ownHand' }] }; update();
  const picker = page.locator('.card-choice');
  await expect(picker.locator('.hand-card')).toHaveCount(1);
  await expect(picker.locator('.name-ruby')).toHaveCount(0);
});


// FB-019 的标签从此多一处显示位置：贴在卡面卡图的正下方（真人 2026-11-19 01:46）。
// 手牌「展开」档那张完整卡面有，「紧凑」档那份缩略卡面没有；超过四颗的收成一颗「+N」
// （口径写在 components/CardTags.tsx）。DEV-211（真人 2026-12-16）：卡片选择弹窗里的卡面
// 也与手牌「展开」档同一份完整卡面，标签跟着排上；注音与风味文本仍不进弹窗（上一条用例钉住）。
test('the full card face lists its tags in the strip under the artwork', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  catalog.cards['seed-pocket'].tags = ['近战', '范围', '突袭', '守护', '连击', '远击'];
  const { view, update } = await match(page, true, true, catalog);
  view.players[0].hand = [{ uid: 'ui-tag-card', definitionId: 'seed-pocket' }];
  view.players[0].handCount = 1;
  view.pending = { id: 'ui-tag-standby', actor: 'u0', kind: 'standby', label: '选择卡片', options: [{ value: 'ui-tag-card', label: '卡片' }] };
  update();
  const card = page.locator('.board-stage .hand-card');
  await expect(card).toHaveCount(1);
  // DEV-215：卡面右下角的类型水印与信息行行首的类型字章（缩略档也在；键取基础类型）。
  await expect(card.locator('.hand-card-wm')).toHaveCount(1);
  await expect(card.locator('.card-type-icon')).toHaveCount(1);
  // 缩略那份（默认「紧凑」档）不排标签，卡图那条也仍只是插图。
  await expect(card.locator('.card-face-tags')).toHaveCount(0);
  await page.getByRole('button', { name: '展开', exact: true }).click();
  const chips = card.locator('.card-face-tags em');
  await expect(chips).toHaveText(['#近战', '#范围', '#突袭', '#守护', '+2']);
  await expect(chips.last()).toHaveAttribute('title', '还有 2 个标签：#连击 #远击');
  // 位置：标签落在卡图那一竖条的下端——在同一列里、排在插图之下，宽度不会把那条撑开。
  const media = card.locator('.hand-card-media');
  const art = await media.locator('.card-art').boundingBox();
  const strip = await media.locator('.card-face-tags').boundingBox();
  const info = await card.locator('h3').boundingBox();
  expect(art && strip && info).toBeTruthy();
  expect(strip!.y).toBeGreaterThan(art!.y + art!.height - 1);
  expect(strip!.x).toBeGreaterThanOrEqual(art!.x - 1);
  expect(strip!.width).toBeLessThanOrEqual(art!.width + 1);
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.locator('.board-stage .hand-section').screenshot({ path: '.cache/screenshots/dev74-hand-expanded.png' });
  // DEV-211：卡片选择弹窗里那份卡面也排标签——同样落在卡图正下方那条竖条里、同样只排前四颗收成「+N」。
  view.pending = { id: 'ui-tag-picker', actor: 'u0', kind: 'effect', label: '挑一张牌', options: [{ value: 'ui-tag-card', label: '卡片', card: true, cardId: 'seed-pocket', cardZone: 'ownHand' }] }; update();
  const picker = page.locator('.card-choice');
  await expect(picker.locator('.hand-card')).toHaveCount(1);
  const pickerChips = picker.locator('.card-face-tags em');
  await expect(pickerChips).toHaveText(['#近战', '#范围', '#突袭', '#守护', '+2']);
  await expect(pickerChips.last()).toHaveAttribute('title', '还有 2 个标签：#连击 #远击');
  const pickerMedia = picker.locator('.hand-card-media');
  const pickerArt = await pickerMedia.locator('.card-art').boundingBox();
  const pickerStrip = await pickerMedia.locator('.card-face-tags').boundingBox();
  expect(pickerArt && pickerStrip).toBeTruthy();
  expect(pickerStrip!.y).toBeGreaterThan(pickerArt!.y + pickerArt!.height - 1);
  expect(pickerStrip!.x).toBeGreaterThanOrEqual(pickerArt!.x - 1);
  expect(pickerStrip!.width).toBeLessThanOrEqual(pickerArt!.width + 1);
});


for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`board HUD stays inside the map without overlapping at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { view, update } = await match(page);
    view.players[0].hand = Array.from({ length: 8 }, (_, i) => ({ uid: `card-${i}`, definitionId: 'seed-pocket' }));
    view.players[0].handCount = 8;
    view.pending = { id: 'ui-long-options', actor: 'u0', kind: 'effect', label: '这是一个需要完整显示的自定义选择说明',
      options: Array.from({ length: 12 }, (_, i) => ({ value: `option-${i}`, label: `选项 ${i} · 很长的选项描述需要自动换行，不能挤出地图界面` })) };
    update();
    await expect(page.locator('.hand-card')).toHaveCount(8);
    // DEV-274：效果决定（含按钮选项）一律走 CardChoice 弹窗——挂载即 showModal，遮罩挡住身后的点击，
    // 手牌「展开」要等弹窗关掉（X）才点得到；关掉后操作坞保留「打开选择」的重开入口（openCardPicker）。
    const choiceDialog = page.locator('.card-choice');
    await expect(choiceDialog).toBeVisible();
    await expect(choiceDialog.locator('.card-choice-item')).toHaveCount(12);
    const checkLayout = async () => {
      const bounds = await page.locator('.board-stage').evaluate(stage => {
        const rect = (element: Element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }; };
        return { stage: rect(stage), items: [...stage.querySelectorAll('.action-panel, .hand-section, .board-camera, .presentation-cue')].map(rect),
          hand: rect(stage.querySelector('.hand-section')!), action: rect(stage.querySelector('.action-panel')!),
          scrollWidth: document.documentElement.scrollWidth };
      });
      expect(bounds.scrollWidth).toBe(viewport.width);
      for (const item of bounds.items) {
        expect(item.x).toBeGreaterThanOrEqual(bounds.stage.x);
        expect(item.right).toBeLessThanOrEqual(bounds.stage.right + 1);
        expect(item.y).toBeGreaterThanOrEqual(bounds.stage.y);
        expect(item.bottom).toBeLessThanOrEqual(bounds.stage.bottom + 1);
      }
      expect(bounds.action.bottom).toBeLessThanOrEqual(bounds.hand.y);
    };
    await checkLayout();
    await choiceDialog.locator('.icon-button').click();
    await expect(choiceDialog).toHaveCount(0);
    await page.getByRole('button', { name: '展开', exact: true }).click();
    await checkLayout();
    view.battle = { attacker: 'u0', defender: 'cpu-2', choices: {}, revealed: false, strike: 0, attackRoll: 6 };
    view.pending = { id: 'ui-defense-layout', actor: 'u0', kind: 'defense', label: '选择防御或闪避', options: [{ value: 'def', label: '防御 · 至少受 1 伤害' }, { value: 'evd', label: '闪避 · 必须大于攻击值' }] };
    update();
    await expect(page.locator('.battle-actions')).toBeVisible();
    await checkLayout();
    mkdirSync('.cache/screenshots', { recursive: true });
    await page.screenshot({ path: `.cache/screenshots/board-hud-${viewport.width}.png`, fullPage: true, animations: 'disabled' });
    const map = page.locator('.game-board');
    const before = await map.getAttribute('viewBox');
    // DEV-169（真人 2026-12-09）：缩放按钮换成滑条——滑条推到 3 倍，视野跟着变。
    await page.locator('.board-camera .zoom-slider input[type="range"]').fill('3');
    await expect(map).not.toHaveAttribute('viewBox', before!);
  });
}


// FB-103（真人 2026-11-24 10:45：「实际游戏内显示作品图片的比例并不统一，会根据不同场合发生变化。
// 应当一并规定为 1:1 的显示区域」）——对局与演出这一侧的每一个落点连着量：手牌两档（44／72 那两条竖条）、
// 卡片选择弹窗那份缩略卡面、出卡演出那块卡面、战斗窗口那两块角色图、棋盘上那枚棋子头，
// 最后一遍在 390 宽那一档重量（≤680px 那几条媒体查询单独给过写死的高度，最容易退回竖条）。
// 改之前实测：出卡那块 144x140、战斗席位那块 100% 宽配写死的 130 高（窄屏同一块 70 高）——
// 都是把正方形原图切一刀或压扁；手牌与弹窗那几处反而早就是 1:1，所以「随场合变化」是看得见的。
test('every artwork area inside a match and its cues is a 1:1 square, desktop and phone (FB-103)', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  catalog.cards['seed-pocket'].image = SQUARE_WEBP;
  catalog.characters['seed-wanderer'].image = SQUARE_WEBP;
  // 各屏的问题攒到一起断一次，一次看完这张清单。
  const problems: string[] = [];
  const check = async (where: string, atLeast = 1) => { problems.push(...artAreaProblems(await artAreas(page), where, atLeast)); };
  const { view, emit, update } = await match(page, false, true, catalog);
  view.players[0].hand = [{ uid: 'ui-art-card', definitionId: 'seed-pocket' }];
  view.players[0].handCount = 1;
  view.pending = { id: 'ui-art-standby', actor: 'u0', kind: 'standby', label: '选择卡片', options: [{ value: 'ui-art-card', label: '卡片' }] };
  update();
  await expect(page.locator('.board-stage .hand-card')).toHaveCount(1);
  // ① 手牌「紧凑」档那条 44px 宽的竖条，同屏还有棋盘上那枚棋子头（只有带插画的角色才画得出这一处）。
  const compact = await artAreas(page);
  expect(compact.some(item => item.area === 'image.pawn-portrait'), '棋盘那枚棋子头要量得到').toBe(true);
  problems.push(...artAreaProblems(compact, '对局·手牌紧凑档与棋盘', 2));
  // ② 手牌「展开」档换成 72px 宽的竖条——同一条判据。
  await page.getByRole('button', { name: '展开', exact: true }).click();
  await check('对局·手牌展开档', 2);
  // ③ 卡片选择弹窗里那份缩略卡面。
  view.pending = { id: 'ui-art-picker', actor: 'u0', kind: 'effect', label: '挑一张牌', options: [{ value: 'ui-art-card', label: '卡片', card: true, cardId: 'seed-pocket', cardZone: 'ownHand' }] };
  update();
  await expect(page.locator('.card-choice .hand-card')).toHaveCount(1);
  await check('对局·卡片选择弹窗', 2);
  view.pending = undefined;
  update();
  // ④ 出卡演出那块卡面。
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.cue-card-face')).toBeVisible();
  await check('演出·出卡卡面', 2);
  await page.clock.runFor(2_250);
  // ⑤ 战斗窗口那两块角色图（改之前桌面 198x130、≤680px 那一档 190x70）。
  const pair = { attacker: 'u0', defender: 'cpu-2' };
  view.battle = { ...pair, choices: {}, revealed: true, strike: 0 };
  emit({ type: 'defend', actor: 'u0', target: 'cpu-2', raw: 2, total: 2, battle: pair });
  await expect(page.locator('.battle-window .battle-character')).toHaveCount(2);
  await check('演出·战斗席位', 4);
  // ⑦ 手机那一档重量一遍（≤680px 那几条媒体查询单独给过写死的高度，最容易退回竖条）。
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await expect(page.locator('.battle-window .battle-character')).toHaveCount(2);
  await check('演出·战斗席位（390 宽）', 4);
  mkdirSync('.cache/screenshots/fb103', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/fb103/battle-window-phone-square.png' });
  expect(problems, '作品图片的显示区域要一律 1:1，实测不合格的清单：\n' + problems.join('\n')).toEqual([]);
});


test('battle phases share a dice slot and point from the current attacker to the target (FB-084)', async ({ page }) => {
  const { emitBatch } = await match(page);
  const pair = { attacker: 'u0', defender: 'cpu-2' };
  const strikes = [
    { type: 'attack', actor: 'u0', target: 'cpu-2', arrow: 'right' },
    { type: 'evade', actor: 'cpu-2', target: 'u0', arrow: 'right' },
    { type: 'attack', actor: 'cpu-2', target: 'u0', arrow: 'left' },
    { type: 'evade', actor: 'u0', target: 'cpu-2', arrow: 'left' },
  ] as const;
  emitBatch([
    { type: 'battle', actor: 'u0', target: 'cpu-2', battle: pair },
    ...strikes.map(({ type, actor, target }, index) => ({ type, actor, target, raw: index + 1, total: index + 1, battle: pair })),
    { type: 'battleEnd', actor: 'u0', target: 'cpu-2', battle: pair },
  ]);
  await expect(page.locator('.presentation-battle')).toBeVisible();
  await page.locator('.battle-window').evaluate(element => {
    element.setAttribute('data-original-window', 'yes');
    const check = () => {
      if (element.querySelectorAll('.fixed-dice').length > 1 || element.querySelectorAll('.cue-result').length > 1) element.setAttribute('data-stacked-dice', 'yes');
    };
    new MutationObserver(check).observe(element, { childList: true, subtree: true });
  });
  await page.clock.runFor(1400);
  for (const [index, { arrow }] of strikes.entries()) {
    await expect(page.getByRole('button', { name: '投掷中…', exact: true })).toBeVisible();
    await expect(page.locator('.battle-window')).toHaveAttribute('data-original-window', 'yes');
    await expect(page.locator('.battle-window [data-side="left"]')).toHaveAttribute('data-unit', 'u0');
    await expect(page.locator('.battle-window [data-side="right"]')).toHaveAttribute('data-unit', 'cpu-2');
    await expect(page.locator('.fixed-dice')).toHaveCount(1);
    await page.clock.runFor(250);
    await expect(page.locator('.cue-result')).toHaveCount(0);
    await page.clock.runFor(250);
    await expect(page.locator('.cue-result')).toHaveCount(1);
    await expect(page.locator('.cue-result')).toContainText(`骰点 ${index + 1}`);
    await expect(page.locator(`.battle-window .cue-impact.lucide-arrow-${arrow}`)).toBeVisible();
    await expect(page.locator('.cue-slash')).toHaveCount(0);
    await expect(page.locator('[data-stacked-dice]')).toHaveCount(0);
    await page.clock.runFor(1350);
  }
  await expect(page.locator('.presentation-battleEnd')).toBeVisible();
  await page.clock.runFor(1600);
  await expect(page.locator('.battle-window')).toHaveCount(0);
});


test('the camera keeps following the current seat across every step of its move (FB-006)', async ({ page }) => {
  const { view, emit } = await match(page);
  const board = page.locator('.game-board');
  const orbit = toCatalog(samplePack()).maps['seed-orbit'];
  const panelOf = (id: string) => orbit.panels.find(panel => panel.id === id)!;
  const center = async () => {
    const box = (await board.getAttribute('viewBox'))!.split(/\s+/).map(Number);
    return { x: box[0] + box[2] / 2, y: box[1] + box[3] / 2 };
  };
  const homeId = view.players[0].position;
  const home = panelOf(homeId);
  const start = await center();
  expect(Math.abs(start.x - home.x)).toBeLessThan(6);
  // 快照里直接把落脚点写成终点（演出期间的分步位置由前端补间），避免演出结束后棋子回落原位。
  view.players[0].position = 'p3';
  emit({ type: 'move', actor: 'u0', path: [homeId, 'p1', 'p2', 'p3'], method: 'walk' });
  await page.clock.runFor(120); // 第一跳的落点定时已生效
  await page.clock.runFor(300); // 镜头跟随动画再推进一段（动画按虚拟时间步进）
  const first = await center();
  expect(Math.hypot(first.x - start.x, first.y - start.y)).toBeGreaterThan(2);
  await page.clock.runFor(1700); // 走完三步落点与最后一段跟随动画
  const done = await center();
  const p3 = panelOf('p3');
  expect(Math.abs(done.x - p3.x)).toBeLessThan(6);
  expect(Math.abs(done.y - p3.y)).toBeLessThan(6);
});


// FB-086（真人 2026-11-20 15:03 提「对局中地图开启“全图”选项时，镜头不再跟随玩家」，
// 补一句「选择“全图”时，镜头默认装下整个地图，且不能进行移动」）。上一钉是「镜头跟着棋子走」（FB-006），
// 这一钉是它的反面：「全图」开着的时候视野就是这张棋盘的外接框，棋子走完一整段镜头都不动，
// 关掉之后立刻回到棋子身上、并且恢复跟随（换局自动回到跟随那条在 app.spec.ts 的沙盘流程里一起看）。
// FB-092：开局已启动的跟随定时器不能在全图 reset 后继续写入。保持严格整盘断言，
// 推进首帧时钟但不发新快照，防止 followKey 变化替产品清理旧定时器、掩盖问题。
test('the whole-map switch frames the entire board and stops the camera from following (FB-086)', async ({ page }) => {
  const { view, emit, update } = await match(page);
  const board = page.locator('.game-board');
  const map = toCatalog(samplePack()).maps['seed-orbit'];
  const panelOf = (id: string) => map.panels.find(panel => panel.id === id)!;
  const layout = mapBoardLayout(map);
  const box = async () => (await board.getAttribute('viewBox'))!.split(/\s+/).map(Number);
  const centerOf = async () => {
    const [x, y, w, h] = await box();
    return { x: x + w / 2, y: y + h / 2 };
  };
  // 镜头落点用 web-first 的轮询判：React 的 effect 在绘制之后才跑，点完按钮当场读 viewBox 会读到旧的。
  const centeredOn = async (point: { x: number; y: number }) => {
    const c = await centerOf();
    return Math.abs(c.x - point.x) < 6 && Math.abs(c.y - point.y) < 6;
  };
  // 「装得下整张地图」＝视野宽高就是棋盘外接框（zoom 回到 1，一格都不裁）。
  const whole = [layout.left, layout.top, layout.right - layout.left, layout.bottom - layout.top];
  const fitsWholeBoard = async () => {
    const view_box = await box();
    view_box.forEach((value, index) => expect(value, `viewBox 第 ${index} 项`).toBeCloseTo(whole[index], 1));
  };
  const overview = page.getByRole('button', { name: '全图', exact: true });
  const zoomSlider = page.locator('.board-camera .zoom-slider input[type="range"]');
  // FB-127: ordinary wheel scrolling passes through the board; Ctrl/pinch zoom remains.
  const beforeWheel = await board.getAttribute('viewBox');
  expect(await board.evaluate(node => !node.dispatchEvent(new WheelEvent('wheel', { deltaY: 38.5, bubbles: true, cancelable: true })))).toBe(false);
  await expect(board).toHaveAttribute('viewBox', beforeWheel!);
  await board.dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
  await expect(board).not.toHaveAttribute('viewBox', beforeWheel!);
  // DEV-169（真人 2026-12-09：对局缩放从放大／缩小两颗按钮改为滑条）：滑条把倍率定在 3 倍，
  // 视野跟着变——这个倍率就是退出全图时要保留的那一份。
  await zoomSlider.fill('3');
  await expect(board).not.toHaveAttribute('viewBox', beforeWheel!);
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  await fitsWholeBoard();
  await page.clock.runFor(25);
  await fitsWholeBoard();
  // 锁住的样子也得看得见：这颗是选中态，滑条变灰且钉在 1 倍整盘取景、拖不动（不是坏了）。
  await expect(zoomSlider).toBeDisabled();
  await expect(zoomSlider).toHaveValue('1');
  // 棋子照样走完整段（上面那条 FB-006 用的同一次移动），镜头一寸不让。
  const homeId = view.players[0].position;
  view.players[0].position = 'p3';
  emit({ type: 'move', actor: 'u0', path: [homeId, 'p1', 'p2', 'p3'], method: 'walk' });
  // 先确认这段演出真的在播（走过格子的那条轨迹画出来了），不然「镜头没动」等于什么都没核。
  for (let step = 0; step < 10 && !(await page.locator('.movement-trail').count()); step++) await page.clock.runFor(300);
  await expect(page.locator('.movement-trail')).toHaveCount(1);
  const midway = await centerOf();
  for (let step = 0; step < 10; step++) await page.clock.runFor(300);
  const ended = await centerOf();
  expect(Math.hypot(midway.x - ended.x, midway.y - ended.y)).toBeLessThan(1);
  await fitsWholeBoard();
  // 退出这颗开关：镜头回到棋子身上（视野比整盘小一圈），并且下一次移动重新开始跟随。
  // DEV-169：放大倍率也回到进全图之前的 3 倍——滑条读数与视野都按原倍率回来，不是 1 倍整盘。
  const p3 = panelOf('p3');
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => centeredOn(p3)).toBe(true);
  await expect(zoomSlider).toHaveValue('3');
  expect((await box())[2]).toBeLessThan(whole[2]);
  // 退出之后 FB-006 那条跟随照旧（这条改动没把它弄坏）：再走一段，镜头跟着挪到落脚的那一格。
  view.players[0].position = 'p1';
  emit({ type: 'move', actor: 'u0', path: ['p3', 'p2', 'p1'], method: 'walk' });
  const p1 = panelOf('p1');
  // 虚拟钟一小段一小段推：一次推太长会跑在 WebSocket 消息落地之前，那段演出根本没开始。
  for (let step = 0; step < 12 && !(await centeredOn(p1)); step++) await page.clock.runFor(500);
  await expect.poll(() => centeredOn(p1)).toBe(true);
  // DEV-169 第二轮（真人 2026-12-09：「保留手动缩放的结果」）：补一席拨 turn，镜头锁回新玩家，
  // 倍率仍是玩家自己调的 3 倍——不被 1.55 跟随档抬走，滑条读数与视野都保住。
  view.players.push({ ...structuredClone(view.players[0]), id: 'u1', name: '第二席', seat: 1 });
  view.turn = 1;
  update();
  await expect(zoomSlider).toHaveValue('3');
  expect((await box())[2]).toBeLessThan(whole[2]);
});

test('the whole-map switch cancels an in-flight camera animation and unlocks at the current player (FB-092)', async ({ page }) => {
  const { view, emit } = await match(page);
  const board = page.locator('.game-board');
  const map = toCatalog(samplePack()).maps['seed-orbit'];
  const layout = mapBoardLayout(map);
  const whole = [layout.left, layout.top, layout.right - layout.left, layout.bottom - layout.top];
  const box = async () => (await board.getAttribute('viewBox'))!.split(/\s+/).map(Number);
  await page.clock.runFor(500); // 完成开局跟随，只考察后续移动中的切换。
  const start = await box();
  const home = view.players[0].position;
  view.players[0].position = 'p3';
  emit({ type: 'move', actor: 'u0', path: [home, 'p1', 'p2', 'p3'], method: 'walk' });
  for (let step = 0; step < 20 && !(await page.locator('.movement-trail').count()); step++) await page.clock.runFor(25);
  await expect(page.locator('.movement-trail')).toHaveCount(1);
  // 先看到镜头实际发生变化，再切全图；以 25ms 步进停在尚未完成的缓动中。
  for (let step = 0; step < 20 && (await box()).every((value, index) => value === start[index]); step++) await page.clock.runFor(25);
  expect(await box()).not.toEqual(start);
  const overview = page.getByRole('button', { name: '全图', exact: true });
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  for (const elapsed of [0, 25, 100, 500, 3000]) {
    await page.clock.runFor(elapsed);
    (await box()).forEach((value, index) => expect(value, `锁定后 ${elapsed}ms，第 ${index} 项`).toBeCloseTo(whole[index], 1));
  }
  const end = map.panels.find(panel => panel.id === 'p3')!;
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  const centered = async () => {
    const [x, y, w, h] = await box();
    return Math.hypot(x + w / 2 - end.x, y + h / 2 - end.y) < 6;
  };
  await expect.poll(centered).toBe(true);
  await page.clock.runFor(500);
  expect(await centered()).toBe(true);
  expect((await box())[2]).toBeLessThan(whole[2]);
});
