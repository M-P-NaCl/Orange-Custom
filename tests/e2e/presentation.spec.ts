import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { createGame, getPlayerView } from '../../src/engine/game';
import { contentHash } from '../../src/shared/content';
import { defaultDeck, definitions, samplePack, toCatalog } from '../../src/shared/sample';
import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';
// FB-086（真人 2026-11-20 15:03）：「全图」要钉的判据就是这张棋盘的外接框，几何从这里那一份读。
import { mapBoardLayout } from '../../src/shared/mapLayout';
import type { PresentationData, RoomView } from '../../src/shared/types';

async function match(page: Page, autoRoll = true, freezeTime = true, catalog = toCatalog(samplePack())) {
  const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }]);
  // FB-095 之后下发那份名单按**出手次序**排、视图里的 `turn` 也跟着变成那份名单里的位次。这一套测的是演出与
  // 补播的时序，不该再多抽一层出手次序当变量（下面几处直接写 `view.players[0]`、`view.turn = 1` 就是席位语义），
  // 所以在这份 fixture 里把次序钉成席位顺序＝打乱之前的行为。名单本身在真实对局里怎么排，由
  // tests/engine.test.ts 里 FB-095 那组用例钉（视图顺序、每行还是自己那一席、`players[turn]` 就是当前行动者）。
  state.turnOrder = state.players.map(player => player.id);
  const view = getPlayerView(state, 'u0');
  const entries = await Promise.all(definitions(catalog).map(async definition => ({ hash: await contentHash(definition), definition })));
  const room: RoomView = { id: 'ABCDEF', name: '演出测试房间', hostId: 'u0', seats: [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), connected: true, ready: true }], mapId: view.mapId, catalog, proposals: [], running: true, game: view };
  let wire: WebSocketRoute;
  const acknowledgements: { revision: number; seq: number; watching: boolean }[] = [];
  const commands: { id: string; choiceId: string; value: string }[] = [];
  const update = () => wire.send(JSON.stringify({ type: 'room', room, catalogHashes: entries.map(e => e.hash) }));
  await page.routeWebSocket('**/guest-room', socket => {
    wire = socket;
    socket.onMessage(message => {
      const input = JSON.parse(String(message));
      if (input.type === 'command') commands.push(input.command);
      if (input.type === 'presented') acknowledgements.push(input);
      if (input.type === 'hello') socket.send(JSON.stringify({ type: 'welcome', token: 'test', playerId: 'u0', roomId: room.id, rooms: [] }));
      if (input.type === 'catalog') { socket.send(JSON.stringify({ type: 'content', entries })); update(); }
    });
  });
  if (freezeTime) { await page.clock.install(); // 冻结点取页面自身的虚拟时钟：高负载下 install 后待执行计时器会把虚拟钟先推过 Node 侧真实时间，用 new Date() 会「快进到过去」。
    await page.clock.pauseAt(await page.evaluate(() => new Date())); }
  await page.goto('/guest.html?room=ABCDEF');
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  if (autoRoll) await page.getByRole('switch', { name: '自动掷骰', exact: true }).check();
  const emitBatch = (items: PresentationData[], frames?: PresentationSnapshot[]) => {
    for (const presentation of items) {
      const seq = (view.events.at(-1)?.seq ?? 0) + 1;
      const snapshot = frames?.[items.indexOf(presentation)] ?? structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
      const upcomingMove = items.slice(items.indexOf(presentation) + 1).find(item => item.type === 'move');
      if (upcomingMove?.type === 'move' && presentation.type !== 'move') snapshot.players.find((p: { id: string }) => p.id === upcomingMove.actor)!.position = upcomingMove.path[0];
      view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '演出测试', presentation, snapshot });
    }
    view.revision++; update();
  };
  const emit = (presentation: PresentationData) => emitBatch([presentation]);
  return { view, room, emit, emitBatch, update, commands, acknowledgements, close: () => wire.close() };
}

test('match cues show real values, release choices, and retain the winning board', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const { view, room, emit, emitBatch } = await match(page);
  const move = page.getByRole('button', { name: '掷骰前进', exact: true });
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 9, total: 11, dice: 2 });
  await expect(page.locator('.presentation-roll')).toBeVisible();
  await page.clock.runFor(1050);
  await expect(page.locator('.presentation-roll')).toContainText('2 骰合计');
  await expect(page.locator('.cue-result')).toContainText('最终值 11');
  await expect(page.locator('.cue-die')).toContainText('9');
  await expect(move).toBeDisabled();
  await expect(page.getByText('实时同步', { exact: true })).toBeVisible();
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/presentation-desktop.png', fullPage: true, animations: 'disabled' });
  await page.clock.runFor(2250);
  await expect(move).toBeEnabled();
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.cue-card-face')).toContainText(view.catalog.cards['seed-pocket'].name);
  await expect(page.locator('.cue-eyebrow')).toHaveText('演出测试玩家 使用卡片');
  await page.clock.runFor(2250);
  // 陷阱触发的出卡演出改说「触发陷阱」；战斗出卡的星星消耗并入同一步演出。
  emit({ type: 'card', actor: 'u0', cardId: 'seed-trip' });
  await expect(page.locator('.cue-eyebrow')).toHaveText('演出测试玩家 触发陷阱');
  await page.clock.runFor(2250);
  emitBatch([
    { type: 'resource', actor: 'u0', resource: 'stars', delta: -5 },
    { type: 'card', actor: 'u0', cardId: 'seed-brave' },
  ]);
  await expect(page.locator('.presentation-card .cue-eyebrow')).toHaveText('演出测试玩家 使用卡片');
  await expect(page.locator('.cue-card-cost')).toHaveText('消耗 5 星星');
  await expect(page.locator('.presentation-resource')).toHaveCount(0);
  await page.clock.runFor(2250);
  // 弃牌同样有弹窗，但与抽牌一样是暗牌：只见牌背与张数，不公开弃掉了哪张卡。
  emitBatch([
    { type: 'discard', actor: 'u0', count: 1 },
    { type: 'discard', actor: 'u0', count: 1 },
  ]);
  await expect(page.locator('.presentation-discard')).toBeVisible();
  await expect(page.locator('.presentation-discard')).toContainText('演出测试玩家 · 弃掉 2 张卡片');
  await expect(page.locator('.presentation-discard .cue-discard-back')).toHaveCount(1);
  await expect(page.locator('.presentation-discard')).not.toContainText(view.catalog.cards['seed-pocket'].name);
  await page.clock.runFor(2250);
  await expect(move).toBeEnabled();
  for (const type of ['battle', 'attack', 'defend', 'evade'] as const) {
    emit({ type, actor: 'u0', target: 'cpu-2', raw: 4, total: 5 });
    await expect(page.locator(`.presentation-${type} .cue-participant`)).toHaveCount(2);
    await page.clock.runFor(1050);
    await page.clock.runFor(2250);
    await expect(move).toBeEnabled();
  }
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: -2 });
  await expect(page.locator('.battle-damage')).toContainText('受到 2 点伤害');
  await expect(page.locator('.pawn-float')).toContainText('-2 HP');
  await expect(move).toBeDisabled();
  await page.clock.runFor(1450);
  emit({ type: 'draw', actor: 'cpu-2', count: 2 });
  await expect(page.locator('.cue-card-back')).toBeVisible();
  await expect(page.locator('.presentation-draw img')).toHaveCount(0);
  await page.clock.runFor(2250);
  emit({ type: 'norma', actor: 'u0', level: 4 });
  await expect(page.locator('.presentation-norma')).toContainText('LV.4');
  await page.clock.runFor(2850);
  view.ended = true; view.winner = 'u0'; room.running = false;
  emit({ type: 'victory', actor: 'u0' });
  await expect(page.locator('.presentation-victory')).toBeVisible();
  await expect(page.locator('.game-board')).toBeVisible();
  await page.clock.runFor(2850);
  await page.getByRole('button', { name: '返回房间', exact: true }).click();
  await expect(page.locator('.lobby-page')).toBeVisible();
  expect(errors).toEqual([]);
});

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
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-resource')).toBeVisible();
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-resource')).toHaveCount(0);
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

test('sandbox reapplying a scene clears the active cue and its timers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // 沙盒页有首屏计时器，install 后抓页面钟再 pauseAt 会偶发「快进回过去」（复验第六波复现 4/8）；
  // 该页只靠 runFor 推进，setFixedTime 直接锚定固定起点，不触发计时器、无竞态。
  await page.clock.install();
  await page.clock.setFixedTime(Date.now());
  const first = page.locator('.hand-card').first();
  await first.click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(page.locator('.presentation-cue')).toBeVisible();
  await page.getByRole('button', { name: '应用局面', exact: true }).click();
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '掷骰前进', exact: true })).toBeEnabled();
  await page.clock.runFor(2000);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
});


test('cues hold long enough to read and finish their exit before the next cue', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
  const roll = page.locator('.presentation-roll');
  const move = page.getByRole('button', { name: '掷骰前进', exact: true });
  await expect(roll).toBeVisible();
  await page.clock.runFor(550);
  await expect(page.locator('.cue-result')).toBeVisible();
  await page.clock.runFor(700);
  await expect(roll).toBeVisible();
  await expect(roll).not.toHaveClass(/is-exiting/);
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await page.clock.runFor(400);
  await expect(roll).toHaveClass(/is-exiting/);
  await expect(roll).toHaveCSS('animation-name', 'presentation-leave');
  await expect(move).toBeDisabled();
  await page.clock.runFor(100);
  await expect(roll).toHaveCount(1);
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  await page.clock.runFor(350);
  await expect(roll).toHaveCount(0);
  await expect(page.locator('.presentation-card')).toBeVisible();
  emit({ type: 'norma', actor: 'u0', level: 4 });
  await page.getByRole('button', { name: '动画效果：无' }).click();
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-name', 'none');
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-norma')).toBeVisible();
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await expect(move).toBeEnabled();
});

test('manual dice wait for a click, shake once and reveal the authoritative result', async ({ page }) => {
  const { emit } = await match(page, false);
  await expect(page.getByRole('switch', { name: '自动掷骰' })).not.toBeChecked();
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 6, dice: 1 });
  const clickRoll = page.getByRole('button', { name: '点击掷骰', exact: true });
  await expect(clickRoll).toBeVisible();
  await page.clock.runFor(6000);
  await expect(clickRoll).toBeVisible();
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '掷骰前进', exact: true })).toBeDisabled();
  await clickRoll.click();
  const shaking = page.getByRole('button', { name: '投掷中…', exact: true });
  await expect(shaking).toBeDisabled();
  await expect(shaking.locator('svg')).toHaveCSS('animation-name', 'none');
  await page.clock.runFor(400);
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await page.clock.runFor(650);
  await expect(page.locator('.cue-result')).toContainText('骰点 4');
  await expect(page.locator('.cue-result')).toContainText('最终值 6');
  await page.clock.runFor(2250);
  emit({ type: 'defend', actor: 'u0', target: 'cpu-2', raw: 2, total: 3 });
  await expect(clickRoll).toBeVisible();
  await page.getByRole('switch', { name: '自动掷骰' }).check();
  await expect(shaking).toBeVisible();
  await page.clock.runFor(1050);
  await expect(page.locator('.cue-result')).toContainText('骰点 2');
  await page.clock.runFor(2250);
  emit({ type: 'attack', actor: 'cpu-2', target: 'u0', raw: 5, total: 5 });
  await expect(shaking).toBeVisible();
  await page.clock.runFor(1050);
  await expect(page.locator('.cue-result')).toContainText('骰点 5');
});

test('sandbox combat dice stay manual after control passes to the defender (FB-082)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('卡片类型').selectOption('battle');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.getByRole('switch', { name: '自动掷骰' })).not.toBeChecked();
  const skip = page.getByRole('button', { name: '不使用卡片', exact: true });
  await skip.click();
  await skip.click();
  const roll = page.getByRole('button', { name: '点击掷骰', exact: true });
  await expect(roll).toBeVisible();
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await roll.click();
  await expect(page.locator('.cue-result')).toBeVisible();
});

test('placing a trap shows only the player name in the popup (FB-083)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('隐蔽陷阱测试');
  await page.getByLabel('卡片类型').selectOption('trap');
  await page.getByLabel('使用费用（星星）').fill('0');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: '隐蔽陷阱测试' }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const popup = page.locator('.presentation-trapPlaced');
  await expect(popup).toBeVisible();
  await expect(popup).toHaveText('玩家 1设置了一张陷阱');
  await expect(popup.locator('.cue-card-face')).toHaveCount(0);
});

test('the presentation pace control persists and stays independent of manual dice (FB-079)', async ({ page }) => {
  const { emit } = await match(page, false);
  await expect(page.getByRole('switch', { name: '跳过演出' })).toHaveCount(0);
  // FB-079（真人 2026-11-13 22:17）：原来那颗「减少动画」开关换成「游戏节奏」三档，选过哪档就记住哪档。
  const reduced = page.getByRole('button', { name: '动画效果：无' });
  await reduced.click();
  await expect(reduced).toHaveAttribute('aria-pressed', 'true');
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 3, total: 3, dice: 1 });
  await page.getByRole('button', { name: '点击掷骰' }).click();
  await expect(page.locator('.cue-result')).toContainText('骰点 3');
  await expect(page.locator('.is-rolling')).toHaveCount(0);
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.getByRole('switch', { name: '自动掷骰' }).check();
  await page.reload();
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(reduced).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('switch', { name: '自动掷骰' })).toBeChecked();
  // 换档就是点另一颗：选「快」之后「无」不再按下，弹窗演出回来。
  await page.getByRole('button', { name: '动画效果：快' }).click();
  await expect(reduced).toHaveAttribute('aria-pressed', 'false');
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-name', 'presentation-enter');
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


test('manual combat dice fit the phone board and respect reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { emit } = await match(page, false);
  emit({ type: 'attack', actor: 'u0', target: 'cpu-2', raw: 5, total: 6 });
  const button = page.getByRole('button', { name: '点击掷骰' });
  await expect(button).toBeVisible();
  const popup = (await page.locator('.presentation-cue').boundingBox())!;
  const board = (await page.locator('.board-stage').boundingBox())!;
  expect(popup.y).toBeGreaterThanOrEqual(board.y);
  expect(popup.y + popup.height).toBeLessThanOrEqual(board.y + board.height);
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/dice-manual-phone.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: '动画效果：无' }).click();
  await button.click();
  await expect(page.locator('.cue-result')).toContainText('骰点 5');
  await expect(page.locator('.is-rolling')).toHaveCount(0);
  await page.clock.runFor(50);
  await expect(page.locator('.cue-result')).toBeVisible();
  await page.clock.runFor(1250);
  await expect(page.locator('.fixed-dice')).toHaveCount(0);
});

test('pawns wait for their dice then follow every actual panel before accepting a new choice', async ({ page }) => {
  const { view, emitBatch } = await match(page, false);
  const map = view.catalog.maps[view.mapId];
  const path = [view.players[0].position];
  for (let i = 0; i < 3; i++) path.push(map.panels.find(panel => panel.id === path.at(-1))!.exits[0]);
  view.players[0].position = path.at(-1)!;
  emitBatch([{ type: 'roll', actor: 'u0', purpose: '前进', raw: 3, total: 3, dice: 1 }, { type: 'move', actor: 'u0', path, method: 'walk' }]);
  const pawn = page.locator('.board-pawn[data-player="u0"]');
  await expect(page.getByRole('button', { name: '点击掷骰' })).toBeVisible();
  await expect(pawn).toHaveAttribute('data-position', path[0]);
  await page.clock.runFor(5000);
  await expect(pawn).toHaveAttribute('data-position', path[0]);
  await page.getByRole('button', { name: '点击掷骰' }).click();
  await page.clock.runFor(550);
  await expect(page.locator('.cue-result')).toContainText('骰点 3');
  await page.clock.runFor(1500);
  await expect(page.locator('.movement-trail')).toBeVisible();
  await page.clock.runFor(40);
  await expect(pawn).toHaveAttribute('data-position', path[1]);
  await expect(page.getByRole('button', { name: '掷骰前进', exact: true })).toBeDisabled();
  await page.clock.runFor(420);
  await expect(pawn).toHaveAttribute('data-position', path[2]);
  await page.clock.runFor(420);
  await expect(pawn).toHaveAttribute('data-position', path[3]);
  await page.clock.runFor(600);
  await expect(page.locator('.movement-trail')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '掷骰前进', exact: true })).toBeEnabled();
});

test('warps disappear and reappear rather than sliding across the map, and skipping catches up', async ({ page }) => {
  const { view, emit } = await match(page);
  const map = view.catalog.maps[view.mapId];
  const from = view.players[0].position;
  const destination = map.panels.find(panel => panel.id !== from)!.id;
  view.players[0].position = destination;
  emit({ type: 'move', actor: 'u0', path: [from, destination], method: 'warp' });
  const pawn = page.locator('.board-pawn[data-player="u0"]');
  await expect(pawn).toHaveAttribute('data-position', from);
  await expect(pawn).toHaveAttribute('data-warp-phase', 'out');
  await expect(pawn.locator('.pawn-body')).toHaveCSS('animation-name', 'warp-out');
  await page.clock.runFor(450);
  await expect(pawn).toHaveAttribute('data-position', destination);
  await expect(pawn.locator('.pawn-body')).toHaveCSS('animation-name', 'warp-in');
  await page.clock.runFor(600);
  view.players[0].position = from;
  emit({ type: 'move', actor: 'u0', path: [destination, from], method: 'walk' });
  await expect(pawn).toHaveAttribute('data-position', destination);
  await page.getByRole('button', { name: '动画效果：无' }).click();
  await expect(pawn).toHaveAttribute('data-position', from);
  await page.clock.runFor(100);
  await expect(page.locator('.movement-trail')).toHaveCount(0);
});

test('animations visibly progress in real frames, including manual dice and the defending side', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { emit } = await match(page, false, false);
  const samples = async (selector: string, duration: number) => page.locator(selector).evaluate(async (element, duration) => {
    const frames: { elapsed: number; opacity: number; transform: string; face?: string }[] = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const style = getComputedStyle(element);
      frames.push({ elapsed: performance.now() - start, opacity: Number(style.opacity), transform: style.transform, face: element.closest('.cue-die')?.getAttribute('data-face') ?? undefined });
    } while (performance.now() - start < duration && element.isConnected);
    return frames;
  }, duration);
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toBeVisible();
  const cardFrames = await samples('.cue-card-face', 950);
  expect(Math.min(...cardFrames.map(frame => frame.opacity))).toBeLessThan(.8);
  expect(cardFrames.at(-1)!.opacity).toBeGreaterThan(.95);
  expect(new Set(cardFrames.map(frame => frame.transform)).size).toBeGreaterThan(5);
  const exitFrames = await samples('.presentation-card', 1200);
  expect(Math.max(...exitFrames.map(frame => frame.opacity))).toBeGreaterThan(.5);
  expect(Math.min(...exitFrames.map(frame => frame.opacity))).toBeLessThan(.1);
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 6, dice: 1 });
  await page.getByRole('button', { name: '点击掷骰' }).click();
  const diceFrames = await samples('.is-rolling .cue-die', 300);
  expect(new Set(diceFrames.map(frame => frame.transform)).size).toBe(1);
  expect(new Set(diceFrames.map(frame => frame.face)).size).toBeGreaterThan(1);
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await expect(page.locator('.cue-result')).toContainText('骰点 6');
  await expect(page.locator('.presentation-roll')).toHaveCount(0);
  emit({ type: 'evade', actor: 'cpu-2', target: 'u0', battle: { attacker: 'u0', defender: 'cpu-2' }, raw: 4, total: 4 });
  await expect(page.locator('.cue-result')).toBeVisible();
  await expect(page.locator('.cue-participant[data-side="left"]')).toHaveAttribute('data-unit', 'u0');
  await expect(page.locator('.cue-participant[data-side="right"]')).toHaveAttribute('data-unit', 'cpu-2');
  const evadeFrames = await samples('.cue-participant.is-acting .battle-character', 800);
  expect(new Set(evadeFrames.map(frame => frame.transform)).size).toBeGreaterThan(5);
  await test.info().attach('actual-animation-frames', { body: JSON.stringify({ cardFrames, exitFrames, diceFrames, evadeFrames }), contentType: 'application/json' });
});

test('battle presentation holds the original left and right sides for both strikes', async ({ page }) => {
  const { emit, view } = await match(page);
  view.battle = undefined;
  const pair = { attacker: 'u0', defender: 'cpu-2' };
  let first = true;
  for (const [type, actor, target] of [['battle', 'u0', 'cpu-2'], ['attack', 'u0', 'cpu-2'], ['defend', 'cpu-2', 'u0'], ['attack', 'cpu-2', 'u0'], ['evade', 'u0', 'cpu-2']] as const) {
    emit({ type, actor, target, battle: pair, ...(type !== 'battle' && { raw: 3, total: 3 }) });
    await expect(page.locator(`.presentation-${type}`)).toBeVisible();
    if (first) { await page.locator('.battle-window').evaluate(element => element.setAttribute('data-window-probe', 'same-node')); first = false; }
    await expect(page.locator('.battle-window')).toHaveAttribute('data-window-probe', 'same-node');
    await expect(page.locator('.cue-versus .cue-participant').first()).toHaveAttribute('data-unit', 'u0');
    await expect(page.locator('.cue-versus .cue-participant').last()).toHaveAttribute('data-unit', 'cpu-2');
    if (type !== 'battle') await page.clock.runFor(1050);
    await page.clock.runFor(2250);
    await expect(page.locator('.battle-window')).toBeVisible();
  }
  emit({ type: 'resource', actor: 'cpu-2', resource: 'hp', delta: -2 });
  await expect(page.locator('.battle-window')).toHaveAttribute('data-window-probe', 'same-node');
  await expect(page.locator('.battle-damage')).toContainText('受到 2 点伤害');
  await page.clock.runFor(1450);
  emit({ type: 'battleEnd', actor: 'u0', target: 'cpu-2', battle: pair });
  await expect(page.locator('.presentation-battleEnd')).toContainText('战斗结束');
  await page.clock.runFor(2250);
  await expect(page.locator('.battle-window')).toHaveCount(0);
});

test('hand entry, pawn travel and KO produce intermediate frames rather than only final positions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { view, emit, update } = await match(page, true, false);
  const frames = async (selector: string, duration: number) => page.locator(selector).evaluate(async (element, duration) => {
    const result: { opacity: number; transform: string; face?: string }[] = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const style = getComputedStyle(element);
      result.push({ opacity: Number(style.opacity), transform: style.transform, face: element.closest('.cue-die')?.getAttribute('data-face') ?? undefined });
    } while (performance.now() - start < duration && element.isConnected);
    return result;
  }, duration);
  view.players[0].hand.push({ uid: 'animated-hand-entry', definitionId: 'seed-pocket' });
  view.players[0].handCount++;
  update();
  const hand = page.locator('.hand-card').last();
  await expect(hand).toContainText(view.catalog.cards['seed-pocket'].name);
  const handFrames = await frames('.hand-card:last-child', 700);
  expect(Math.min(...handFrames.map(frame => frame.opacity))).toBeLessThan(.6);
  expect(handFrames.at(-1)!.opacity).toBeGreaterThan(.8);
  const map = view.catalog.maps[view.mapId];
  const path = [view.players[0].position];
  for (let i = 0; i < 3; i++) path.push(map.panels.find(panel => panel.id === path.at(-1))!.exits[0]);
  view.players[0].position = path.at(-1)!;
  emit({ type: 'move', actor: 'u0', path, method: 'walk' });
  const pawn = page.locator('.board-pawn[data-player="u0"]');
  await expect(page.locator('.movement-trail')).toBeVisible();
  const travelFrames = await frames('.board-pawn[data-player="u0"]', 650);
  expect(new Set(travelFrames.map(frame => frame.transform)).size).toBeGreaterThan(10);
  await expect(page.locator('.movement-trail')).toHaveCount(0);
  await expect(pawn).toHaveAttribute('data-position', path.at(-1)!);
  view.players[0].ko = true;
  update();
  const koFrames = await frames('.board-pawn[data-player="u0"]', 700);
  expect(koFrames.some(frame => frame.opacity > .5 && frame.opacity < .9)).toBe(true);
  expect(koFrames.at(-1)!.opacity).toBeCloseTo(.45, 1);
});

test('system reduced motion can be explicitly overridden for all game animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { emit, view } = await match(page, false, false);
  const reduce = page.getByRole('button', { name: '动画效果：无' });
  // FB-079（真人 2026-11-13 22:17）：系统要减少动效、这台设备又没选过 → 落在「无」，顶上那行写明是跟着系统选的。
  await expect(reduce).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('这台设备还没选过，现在跟着系统的减少动效：无')).toBeVisible();
  await expect(reduce).toBeEnabled();
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  // 点「快」＝明确改掉：跟着系统那行提示随之消失，演出照常。
  await page.getByRole('button', { name: '动画效果：快' }).click();
  await expect(page.getByText('这台设备还没选过，现在跟着系统的减少动效：无')).toHaveCount(0);
  await expect(page.locator('.game-page')).toHaveClass(/full-motion/);
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-duration', '0.3s');
  await expect(page.locator('.cue-card-face')).toHaveCSS('animation-name', 'card-reveal');
  const values = await page.locator('.cue-card-face').evaluate(async element => {
    const values: number[] = []; const start = performance.now();
    do { await new Promise(requestAnimationFrame); values.push(Number(getComputedStyle(element).opacity)); } while (performance.now() - start < 800);
    return values;
  });
  expect(Math.min(...values)).toBeLessThan(.8);
  expect(values.at(-1)!).toBeGreaterThan(.95);
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
  await page.getByRole('button', { name: '点击掷骰' }).click();
  await expect(page.locator('.is-rolling svg')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.cue-result')).toContainText('骰点 4');
  await expect(page.locator('.presentation-roll')).toHaveCount(0);
  const map = view.catalog.maps[view.mapId];
  const from = view.players[0].position;
  const destination = map.panels.find(p => p.id === from)!.exits[0];
  view.players[0].position = destination;
  emit({ type: 'move', actor: 'u0', method: 'walk', path: [from, destination] });
  const pawn = page.locator('.board-pawn[data-player="u0"]');
  await expect(page.locator('.movement-trail')).toBeVisible();
  await expect(pawn).toHaveCSS('transition-duration', '0.42s, 0.65s');
  await expect(page.locator('.movement-trail')).toHaveCount(0);
  await page.locator('.board-panel').first().click({ button: 'right', force: true });
  await expect(page.getByRole('dialog')).toHaveCSS('animation-name', 'details-enter');
  await page.getByRole('button', { name: '关闭明细' }).click();
  await expect(page.getByRole('dialog')).toHaveClass(/is-closing/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  // 刷新之后仍然记得刚才点的那一档（「快」），跟着系统那行提示也不再出现；再点「无」立刻换档。
  await expect(reduce).toHaveAttribute('aria-pressed', 'false');
  await reduce.click();
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-name', 'none');
});

test('board actions submit authoritative values for every non-combat choice', async ({ page }) => {
  const { view, update, commands } = await match(page);
  for (const kind of ['standby', 'recover', 'challenge', 'home', 'norma', 'effect'] as const) {
    view.pending = { id: `ui-${kind}`, actor: 'u0', kind, label: `测试 ${kind}`, options: [{ value: `value-${kind}`, label: `提交 ${kind}` }] };
    update();
    await page.locator('.board-stage .board-action-dock').getByRole('button', { name: `提交 ${kind}`, exact: true }).click();
    await expect.poll(() => commands.at(-1)?.value).toBe(`value-${kind}`);
    expect(commands.at(-1)?.choiceId).toBe(`ui-${kind}`);
    expect(commands.at(-1)?.id).toBeTruthy();
  }
  const count = commands.length;
  view.pending!.actor = 'cpu-2'; update();
  await expect(page.locator('.action-options')).toHaveCount(0);
  await expect(page.locator('.action-panel')).toContainText('正在选择');
  expect(commands).toHaveLength(count);
});

test('path and warp targets support keyboard and pointer without confusing arbitrary effect values', async ({ page }) => {
  const { view, update, commands } = await match(page);
  const panel = view.players[0].position;
  for (const kind of ['path', 'warpNode'] as const) {
    view.pending = { id: `ui-${kind}`, actor: 'u0', kind, label: `选择目的地 ${kind}`, options: [{ value: panel, label: '选此格' }] };
    update();
    await expect(page.locator('.action-panel h3')).toHaveText(`选择目的地 ${kind}`);
    const target = page.locator('.board-panel[role="button"]');
    await expect(target).toHaveCount(1);
    await target.focus();
    await page.keyboard.press(kind === 'path' ? 'Enter' : 'Space');
    await expect.poll(() => commands.at(-1)?.choiceId).toBe(`ui-${kind}`);
    expect(commands.at(-1)?.value).toBe(panel);
    await target.click();
    await expect.poll(() => commands.length).toBe(kind === 'path' ? 2 : 4);
  }
  view.pending = { ...view.pending!, id: 'ui-effect', kind: 'effect' }; update();
  await expect(page.locator('.board-panel[role="button"]')).toHaveCount(0);
  await page.locator('.board-action-dock').getByRole('button', { name: '选此格' }).click();
  await expect.poll(() => commands.at(-1)?.choiceId).toBe('ui-effect');
});

test('hand modes retain inspection and confirmation, reopen on a new choice and support discard', async ({ page }) => {
  const flavor = '风把旧车票吹进了口袋。';
  const catalog = toCatalog(samplePack());
  catalog.cards['seed-pocket'].flavorText = flavor;
  const { view, update, commands } = await match(page, true, true, catalog);
  view.players[0].hand = [{ uid: 'ui-card', definitionId: 'seed-pocket' }];
  view.players[0].handCount = 1;
  view.pending = { id: 'ui-card-choice', actor: 'u0', kind: 'standby', label: '选择卡片', options: [{ value: 'ui-card', label: '卡片' }] };
  update();
  const card = page.locator('.board-stage .hand-card');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.flavor-text')).toHaveCount(0);
  const confirm = page.getByRole('button', { name: '使用卡片', exact: true });
  await expect(confirm).toBeDisabled();
  await card.click();
  await expect(confirm).toBeEnabled();
  expect(commands).toHaveLength(0);
  await card.click();
  await expect(confirm).toBeDisabled();
  await card.click({ button: 'right' });
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(commands).toHaveLength(0);
  await page.keyboard.press('Escape'); await page.clock.runFor(400);
  await page.getByRole('button', { name: '展开', exact: true }).click();
  await expect(card.locator('p').first()).toBeVisible();
  await expect(card.locator('.flavor-text')).toBeVisible();
  await expect(card.locator('.flavor-text')).toHaveText(flavor);
  await card.click(); await confirm.click();
  await expect.poll(() => commands.at(-1)?.value).toBe('ui-card');
  await page.getByRole('button', { name: '收起', exact: true }).click();
  await expect(page.locator('.hand-cards')).toBeHidden();
  view.pending = { ...view.pending!, id: 'ui-discard', kind: 'discard', label: '手牌超限' }; update();
  await expect(page.locator('.hand-compact .hand-card')).toBeVisible();
  await expect(card.locator('.flavor-text')).toHaveCount(0);
  await expect(page.locator('.hand-hint')).toHaveText('选择一张弃掉');
  await expect(confirm).toHaveCount(0);
  await card.click();
  await expect.poll(() => commands.at(-1)?.choiceId).toBe('ui-discard');
  // FB-025（真人复验第三轮）：「玩家选择」的选项全是卡片时改用卡片专用弹窗——待选卡片不在手牌栏里
  // 也有卡面可点（这里第二张是牌堆顶那张卡的定义），长按卡面照常看明细，按「确认选择」提交。
  view.pending = { id: 'ui-effect-cards', actor: 'u0', kind: 'effect', label: '挑一张牌', description: '从你的手牌或卡组顶挑一张卡，恢复 1 点生命。', options: [
    { value: 'ui-card', label: '在手卡片', card: true, cardId: 'seed-pocket', cardZone: 'ownHand' },
    { value: 'ui-deck', label: '牌堆顶卡片', card: true, cardId: 'seed-rest', cardZone: 'deck' },
  ] }; update();
  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker.locator('.hand-card')).toHaveCount(2);
  // FB-027：每个卡面下面写着它来自哪个区域（引擎下发区域代码，文案集中在 CARD_ZONE_LABELS）。
  await expect(picker.locator('.card-choice-source')).toHaveText(['来源 · 手牌', '来源 · 卡组']);
  // 真人追加（不入库）：窗口里的说明是触发这次选择的作品描述，不再是通用操作提示。
  await expect(picker.locator('.card-choice-hint')).toHaveText('从你的手牌或卡组顶挑一张卡，恢复 1 点生命。');
  const confirmPick = picker.getByRole('button', { name: '确认选择' });
  await expect(confirmPick).toBeDisabled();
  await picker.locator('.hand-card').nth(1).click({ button: 'right' });
  await expect(page.locator('.content-details')).toBeVisible();
  await page.locator('.content-details').getByRole('button', { name: '关闭明细' }).click();
  await page.clock.runFor(400);
  await expect(page.locator('.content-details')).toHaveCount(0);
  await picker.locator('.hand-card').nth(1).click();
  await expect(picker.locator('.hand-card[aria-pressed="true"]')).toHaveCount(1);
  await confirmPick.click();
  await expect.poll(() => commands.at(-1)?.choiceId).toBe('ui-effect-cards');
  await expect.poll(() => commands.at(-1)?.value).toBe('ui-deck');
  // 「稍后再选」收起弹窗后，操作坞留下「选择卡片」入口，可以再打开。
  view.pending = { id: 'ui-effect-later', actor: 'u0', kind: 'effect', label: '挑一种卡', options: [{ value: 'ui-one', label: '甲', card: true, cardId: 'seed-rest' }] }; update();
  await expect(picker).toBeVisible();
  // 作者没写描述时就不显示这段说明，窗口里只剩卡面与来源。
  await expect(page.locator('.card-choice-hint')).toHaveCount(0);
  await page.getByRole('button', { name: '稍后再选' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await page.getByRole('button', { name: '选择卡片' }).click();
  await expect(page.locator('.card-choice')).toBeVisible();
  // 选项不是卡片时维持原通用按钮弹窗。
  view.pending = { id: 'ui-effect-text', actor: 'u0', kind: 'effect', label: '选一个', options: [{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }] }; update();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await expect(page.locator('.action-options button', { hasText: '甲' })).toBeVisible();
  await expect(page.getByRole('button', { name: '选择卡片' })).toHaveCount(0);
  view.players[0].hand[0].definitionId = '__hidden'; update();
  await expect(card).toContainText('未知卡片');
  await expect(card).not.toHaveAttribute('title');
  view.players[0].hand = []; view.players[0].handCount = 0; update();
  await expect(page.locator('.empty-hand')).toHaveText('无手牌');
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
// 与注音、风味文本同一档：手牌「展开」档那张完整卡面有，「紧凑」档那份缩略卡面没有，
// 卡片选择弹窗里那份也没有；超过四颗的收成一颗「+N」（口径写在 components/CardTags.tsx）。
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
  // 手牌仍停在「展开」档，但弹窗里那份是缩略卡面，标签不跟着过去。
  view.pending = { id: 'ui-tag-picker', actor: 'u0', kind: 'effect', label: '挑一张牌', options: [{ value: 'ui-tag-card', label: '卡片', card: true, cardId: 'seed-pocket', cardZone: 'ownHand' }] }; update();
  const picker = page.locator('.card-choice');
  await expect(picker.locator('.hand-card')).toHaveCount(1);
  await expect(picker.locator('.card-face-tags')).toHaveCount(0);
});

// FB-056：手牌卡面上的费用数字与「这张被谁限制」都是引擎随视图下发的（cardCosts / cardBlocked），
// 界面只负责显示。真人复验时最先看见的正是这两处（费用被改过、某张卡点不动），所以在真浏览器里钉一遍。
test('the hand shows the adjusted cost and names what blocks a card (FB-056)', async ({ page }) => {
  const { view, update } = await match(page);
  view.players[0].hand = [
    { uid: 'card-priced', definitionId: 'seed-rest' },
    { uid: 'card-blocked', definitionId: 'seed-brave' },
    { uid: 'card-plain', definitionId: 'seed-trip' },
  ];
  view.players[0].handCount = 3;
  // 引擎那份口径：「恢复」原价 5 星、被改成 4 星；「攻击提升」被「限制作」压住，压根没进候选。
  view.players[0].cardCosts = { 'seed-rest': { cost: 4, from: '限制作' } };
  view.players[0].cardBlocked = { 'seed-brave': '限制作' };
  view.pending = { id: 'ui-fb056', actor: 'u0', kind: 'standby', label: '选择卡片', options: [{ value: 'card-priced', label: '恢复' }] };
  update();
  const cards = page.locator('.board-stage .hand-card');
  const priced = cards.filter({ hasText: '恢复' });
  // 卡面上那颗星星数字就是实际要付的数，原价只在悬停里留一份。
  await expect(priced.locator('.small-label b')).toHaveText('✦ 4');
  await expect(priced).toHaveAttribute('title', '现在使用要 4 星（原本 5 星，被「限制作」改动）');
  const blocked = cards.filter({ hasText: '攻击提升' });
  await expect(blocked).toHaveClass(/restricted/);
  await expect(blocked).toHaveAttribute('title', '被「限制作」限制，这张卡现在不能用');
  // 没被改过也没被限制的卡片一切照旧，不会误染色。
  const plain = cards.filter({ hasText: '伤害陷阱' });
  await expect(plain).not.toHaveClass(/restricted/);
  // 没被改价的卡片悬停里不该冒出费用那半句。
  await expect(plain).not.toHaveAttribute('title', /星/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第二十五波/dark-02-手牌显示修正后费用与被限制的卡片.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  await page.screenshot({ path: '.cache/screenshots/第二十五波/light-02-手牌显示修正后费用与被限制的卡片.png', fullPage: true });
});

// FB-057：公开列表。选择者那一侧与「玩家选择」完全一致（引擎侧同一份 pending，既有用例已覆盖），
// 这里验观众那一侧：拿到的是一份**只能看**的窗口——卡面与来源标签照常、长按照样开明细，
// 点卡面不会选中、没有「确认选择」，而且它不是模态窗口（观众正在走自己回合时不被挡住）。
// 没指定选择者那次由一条公告级演出驱动，弹同样这份窗口、读完自动收，也不挂 pending。
test('the public list opens a watch-only window for seats that are not the chooser (FB-057)', async ({ page }) => {
  const { view, update, emit } = await match(page);
  view.players[0].hand = [{ uid: 'pub-own', definitionId: 'seed-rest' }];
  view.players[0].handCount = 1;
  // 被指定选的人取视图里另一位席位（补位 CPU 的 ID 不是 u1 这种），本机这位（u0）只是「其他玩家」。
  const chooser = view.players.find(p => p.id !== 'u0')?.id ?? 'u1';
  view.pending = {
    id: 'ui-public-1', actor: chooser, kind: 'effect', label: '挑一种卡', publicView: true,
    description: '给大家看一眼再让一个人挑。',
    options: [
      { value: 'pub-a', label: '恢复', card: true, cardId: 'seed-rest', cardZone: 'deck' },
      { value: 'pub-b', label: '获得星星', card: true, cardId: 'seed-pocket', cardZone: 'ownHand' },
    ],
  };
  update();
  const peek = page.locator('.card-choice.is-peek');
  await expect(peek).toBeVisible();
  await expect(peek.locator('.hand-card')).toHaveCount(2);
  await expect(peek.locator('.card-choice-source')).toHaveText(['来源 · 卡组', '来源 · 手牌']);
  await expect(peek.locator('.card-choice-hint')).toHaveText('给大家看一眼再让一个人挑。');
  await expect(peek.locator('.card-choice-peek-hint')).toContainText('这份列表所有玩家都能看到，目前只有');
  // 只能看：没有「确认选择」，点卡面也不会选中。
  await expect(peek.getByRole('button', { name: '确认选择' })).toHaveCount(0);
  await peek.locator('.hand-card').first().click();
  await expect(peek.locator('.hand-card.selected')).toHaveCount(0);
  // 长按 / 右键仍能开这张卡的明细。
  await peek.locator('.hand-card').first().click({ button: 'right' });
  await expect(page.locator('.content-details')).toBeVisible();
  await page.locator('.content-details').getByRole('button', { name: '关闭明细' }).click();
  // 非模态：它不挡观众自己的操作——`:modal` 为假，窗口覆盖区域之外仍能命中棋盘那一片。
  expect(await page.evaluate(() => document.querySelector('.card-choice.is-peek')?.matches(':modal'))).toBe(false);
  expect(await page.evaluate(() => {
    const hit = document.elementFromPoint(360, 210);
    return !!hit && !hit.closest('.card-choice');
  })).toBe(true);
  await page.screenshot({ path: '.cache/screenshots/第二十六波/light-01-公开列表只能看的窗口.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第二十六波/dark-01-公开列表只能看的窗口.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  // 按「知道了」可以提前收掉（选择者提交后 pending 消失，也一样会收）。
  await peek.getByRole('button', { name: '知道了' }).click();
  await expect(page.locator('.card-choice.is-peek')).toHaveCount(0);

  // 没指定选择者那次：公告级演出弹同一份窗口，读完自动收，全程没有 pending。
  view.pending = undefined; update();
  emit({ type: 'publicList', actor: 'u0', title: '给大家看看', description: '只是看一眼', items: [{ value: 'x', label: '恢复', cardId: 'seed-rest', cardZone: 'definition' }] });
  await page.clock.runFor(320);
  const shown = page.locator('.card-choice.is-peek');
  await expect(shown).toBeVisible();
  // 真人 2026-11-12 16:34 改过的措辞（工作树里那两条词条）按实况钉住，不跟他改口。
  await expect(shown.locator('.card-choice-peek-hint')).toContainText('对所有玩家公开，不需要玩家选择');
  await expect(shown.locator('.hand-card')).toHaveCount(1);
  await expect(page.locator('.card-choice:not(.is-peek)')).toHaveCount(0);   // 不会再叠一个模态的选择窗
  await page.screenshot({ path: '.cache/screenshots/第二十六波/light-02-公开列表没人需要选.png', fullPage: true });
  // FB-057 返工：1 项的列表基准从 1.8 秒提到 4 秒（另加进出场各一段）——3 秒时读数仍该在场。
  await page.clock.runFor(3000);
  await expect(page.locator('.card-choice.is-peek')).toBeVisible();
  // 4000 + 1×1200 = 5.2 秒停留 + 300 进场 + 250 退场：5900 毫秒后收起。
  await page.clock.runFor(2900);
  await expect(page.locator('.card-choice.is-peek')).toHaveCount(0);
});

test('battle choices live in the battle window and never appear on a queued older battle', async ({ page }) => {
  const { view, update, emit, commands } = await match(page);
  view.battle = { attacker: 'u0', defender: 'cpu-2', choices: {}, revealed: false, strike: 0 };
  view.players[0].hand = [{ uid: 'battle-card', definitionId: 'seed-pocket' }];
  view.pending = { id: 'ui-battle', actor: 'u0', kind: 'battleCard', label: '秘密选择战斗卡', options: [{ value: 'skip', label: '不使用卡片' }, { value: 'battle-card', label: '卡片' }] };
  update();
  const battle = page.locator('.battle-window');
  await expect(battle.getByRole('button', { name: '不使用卡片' })).toBeVisible();
  await expect(page.locator('.board-action-dock')).toHaveCount(0);
  await page.locator('.hand-card').click();
  await battle.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect.poll(() => commands.at(-1)?.value).toBe('battle-card');
  await expect(page.getByRole('button', { name: '使用卡片', exact: true })).toHaveCount(1);
  view.battle.attackRoll = 7;
  view.pending = { id: 'ui-defense', actor: 'u0', kind: 'defense', label: '防御或闪避', options: [{ value: 'def', label: '防御' }, { value: 'evd', label: '闪避' }] }; update();
  await expect(battle.locator('.battle-attack-value')).toHaveText('攻击值 7');
  await battle.getByRole('button', { name: '闪避', exact: true }).click();
  await expect.poll(() => commands.at(-1)?.value).toBe('evd');
  emit({ type: 'battle', actor: 'cpu-1', target: 'cpu-3' });
  await expect(page.locator('.battle-actions')).toHaveCount(0);
  await expect(page.locator('.hand-card')).toHaveAttribute('aria-disabled', 'true');
  emit({ type: 'battleEnd', actor: 'cpu-1', target: 'cpu-3' });
  await page.clock.runFor(2250); await page.clock.runFor(2250);
  await expect(battle.getByRole('button', { name: '防御', exact: true })).toBeVisible();
  await expect(battle.locator('[data-side="left"]')).toHaveAttribute('data-unit', 'u0');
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
    await page.locator('.board-camera').getByRole('button', { name: '放大', exact: true }).click();
    await expect(map).not.toHaveAttribute('viewBox', before!);
  });
}

test('future CPU packets cannot advance status, turn or logs ahead of the current visual step', async ({ page }) => {
  const { view, emit, acknowledgements } = await match(page, false);
  const log = page.getByLabel('对局日志，最新记录在前');
  const stats = page.locator('.player-status').first().locator('.player-stats');
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
  await expect(page.getByRole('button', { name: '点击掷骰' })).toBeVisible();
  view.players[0].hp = 1;
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: -4 });
  view.turn = 1;
  emit({ type: 'turn', actor: 'cpu-2' });
  await expect(stats).toContainText('5/5');
  await expect(page.locator('.turn-label')).toContainText('演出测试玩家');
  await expect(log.getByText('演出测试', { exact: true })).toHaveCount(0);
  expect(acknowledgements.some(ack => ack.revision === view.revision)).toBe(false);
  await page.getByRole('button', { name: '点击掷骰' }).click();
  await page.clock.runFor(550);
  await expect(page.locator('.cue-result')).toContainText('骰点 4');
  await page.clock.runFor(1500);
  await expect(page.locator('.presentation-resource')).toBeVisible();
  await expect(stats).toContainText('1/5');
  await expect(page.locator('.turn-label')).toContainText('演出测试玩家');
  await expect(log.getByText('演出测试', { exact: true })).toHaveCount(2);
  await page.clock.runFor(1450);
  await expect(page.locator('.presentation-turn')).toBeVisible();
  await expect(page.locator('.turn-label')).toContainText('CPU 2');
  await expect(log.getByText('演出测试', { exact: true })).toHaveCount(3);
  await page.clock.runFor(1450);
  await expect(page.locator('.game-page')).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => acknowledgements.at(-1)?.revision).toBe(view.revision);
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

test('duel cards reveal action, dice and damage together and show KO independently', async ({ page }) => {
  const { view, emitBatch, emit } = await match(page, false);
  const pair = { attacker: 'cpu-2', defender: 'u0' };
  view.battle = { ...pair, choices: {}, revealed: true, strike: 0 };
  // 战斗窗口显示当前属性而不是卡面数值：两侧都改成与卡面不同的战斗属性。
  for (const seat of view.players) seat.combat = { maxHp: 5, atk: 4, def: 2, evd: 1, rec: 5 };
  const before = structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
  view.players[0].hp = 1;
  const after = structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
  emitBatch([{ type: 'defend', actor: 'u0', target: 'cpu-2', raw: 2, total: 2, battle: pair }, { type: 'resource', actor: 'u0', resource: 'hp', delta: -4 }], [before, after]);
  const window = page.locator('.battle-window');
  await expect(window.locator('.battle-character')).toHaveCount(2);
  await expect(window.locator('[data-side="left"]')).toHaveAttribute('data-unit', 'cpu-2');
  await expect(window.locator('[data-side="right"] .battle-live-hp')).toContainText('HP 5');
  await expect(window.locator('[data-side="right"] .battle-character')).toContainText('基础角色');
  await expect(window.locator('[data-side="right"] .battle-character-stats')).toContainText('ATK 4');
  await expect(window.locator('[data-side="right"] .battle-character-stats')).toContainText('EVD 1');
  await expect(window.locator('.cue-eyebrow')).toHaveText('掷骰');
  await page.getByRole('button', { name: '点击掷骰' }).click();
  await page.clock.runFor(250);
  await expect(window.locator('.cue-result')).toHaveCount(0);
  await expect(window.locator('.battle-damage')).toHaveCount(0);
  await page.clock.runFor(250);
  await expect(window.locator('.cue-eyebrow')).toContainText('防御');
  await expect(window.locator('.cue-result')).toContainText('骰点 2');
  await expect(window.locator('.battle-damage')).toContainText('受到 4 点伤害');
  await expect(window.locator('[data-side="right"] .battle-live-hp')).toContainText('HP 1');
  await expect(page.locator('.presentation-resource')).toHaveCount(0);
  await page.screenshot({ path: '.cache/screenshots/battle-cards-damage.png', fullPage: true, animations: 'disabled' });
  await page.clock.runFor(1400);
  view.players[0].hp = 0; view.players[0].ko = true;
  emit({ type: 'ko', actor: 'u0' });
  await expect(page.locator('.ko-overlay .presentation-ko')).toContainText('倒地');
  await expect(window).toBeVisible();
  await expect(window.locator('.presentation-ko')).toHaveCount(0);
  // FB-012：倒地演出放完、「战斗结束」还没出现的空窗里，战斗窗口和提示条都不许闪现「等待」。
  await page.clock.runFor(1800);
  await expect(window).toBeVisible();
  await expect(window.locator('.battle-waiting')).toHaveCount(0);
  await expect(page.locator('.turn-hint')).toHaveText('战斗结算中…');
});

test('resource and draw popups name the field event or card effect behind them (FB-004)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 4, source: '场地事件「宝藏」' });
  await expect(page.locator('.presentation-resource .cue-resource-source')).toHaveText('场地事件「宝藏」');
  await page.clock.runFor(1100);
  emit({ type: 'draw', actor: 'u0', count: 2, source: '卡片「搜索」' });
  await expect(page.locator('.presentation-draw')).toBeVisible();
  await expect(page.locator('.presentation-draw .cue-resource-source')).toHaveText('卡片「搜索」');
  await page.clock.runFor(1100);
  // 弃牌弹窗同样标注来源（FB-004 复验补漏）。
  emit({ type: 'discard', actor: 'u0', count: 2, source: '卡片「灵感枯竭」' });
  await expect(page.locator('.presentation-discard')).toBeVisible();
  await expect(page.locator('.presentation-discard .cue-resource-source')).toHaveText('卡片「灵感枯竭」');
  await page.clock.runFor(1100);
  // 不带来源的旧演出保持原样，不显示来源行。
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: 1 });
  await expect(page.locator('.presentation-resource')).toBeVisible();
  await expect(page.locator('.cue-resource-source')).toHaveCount(0);
});

test('the popup of the next action still appears after switching tabs away and back (FB-002)', async ({ page }) => {
  const { emit } = await match(page);
  const setHidden = (value: boolean) => page.evaluate(next => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => next });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  // 切走期间到达的事件直接落到最终状态，不补播弹窗。
  await setHidden(true);
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 3 });
  await page.clock.runFor(900);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  // 切回前台：补播切走期间发生的那一步弹窗（FB-008 观战端此前表现为「信息一直不刷新」）。
  await setHidden(false);
  await expect(page.locator('.presentation-resource')).toBeVisible();
  await page.clock.runFor(1100);
  // 补播结束后立刻恢复实时：下一次行动的弹窗照常出现（FB-002 旧 bug 会把这一个吞掉）。
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
  await expect(page.locator('.presentation-roll')).toBeVisible();
  await page.clock.runFor(1100);
  // FB-041：把「切走时正好挤进同一次提交」这个竞态多敲几次。`setHidden` 那次 evaluate 返回时 React 的
  // 提交不一定已经落地，下一条事件常常就跟它并进同一次渲染——旧写法把标记取在 incoming 的最新一步上，
  // 于是这条会被当成「已经看过」，切回来没得补播（单跑九次红七次就是这么来的）。标记取画面停在的那一步就稳了。
  for (const delta of [4, 5, 6, 7]) {
    await setHidden(true);
    emit({ type: 'resource', actor: 'u0', resource: 'stars', delta });
    await page.clock.runFor(900);
    await expect(page.locator('.presentation-cue'), `切走期间不该挂着弹窗（第 ${delta} 星）`).toHaveCount(0);
    await setHidden(false);
    await expect(page.locator('.presentation-resource'), `切回来要补播第 ${delta} 星那一步`).toBeVisible();
    await page.clock.runFor(1100);
  }
  // 补播过的那几步不会又变成日志里的重复条目，也不该把实时落下半拍：再来一条照常弹。
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 8 });
  await expect(page.locator('.presentation-resource')).toBeVisible();
});

test('the dice popup makes the modified total the headline (FB-014)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 2, total: 9, dice: 1 });
  await page.clock.runFor(1050);
  await expect(page.locator('.cue-result-final')).toHaveText('最终值 9');
  await expect(page.locator('.cue-result-raw')).toHaveText('骰点 2');
  const sizes = await page.locator('.cue-result').first().evaluate(node => {
    const size = (selector: string) => parseFloat(getComputedStyle(node.querySelector(selector)!).fontSize);
    return { final: size('.cue-result-final'), raw: size('.cue-result-raw') };
  });
  expect(sizes.final).toBeGreaterThan(sizes.raw);
});

test('an author-written notice pops in the standard cue shell without touching anything else (FB-032)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'notice', actor: 'u0', text: '这块棋盘会说话', source: '地图「种子轨道」' });
  await page.clock.runFor(320);
  await expect(page.locator('.presentation-notice .cue-notice')).toHaveText('这块棋盘会说话');
  // 来源标签沿用 FB-004 / FB-033 那一份文案，不另写一套。
  await expect(page.locator('.presentation-notice .cue-resource-source')).toHaveText('地图「种子轨道」');
  await page.clock.runFor(3600);   // 按文字长度给的阅读时间走完后自动收起
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
});

// FB-053：场地事件发动时不再只留一行日志——发动的项目一项弹一次窗（正文与来源行都由引擎给）。
test('an activated field event pops its own announcement window (FB-053)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'fieldEvent', actor: '', event: 'sprint', name: '疾行', text: '疾行', source: '场地事件「疾行」' });
  await page.clock.runFor(320);
  const cue = page.locator('.presentation-fieldEvent');
  await expect(cue).toBeVisible();
  await expect(cue.locator('.cue-eyebrow')).toHaveText('场地事件');
  // 真人 2026-11-12 15:41 返工第二条：正文只有事件名（眉行仍是「场地事件」）。
  await expect(cue.locator('.cue-field-event')).toHaveText('疾行');
  await expect(cue.locator('.cue-resource-source')).toHaveText('场地事件「疾行」');
  await page.screenshot({ path: '.cache/screenshots/第二十八波/light-02-场地事件弹窗只写事件名.png', fullPage: true });
  // 公告级弹窗自己会收起，也不会把玩家的待选择压住（后者由 blocksChoice 的口径钉在单测里）。
  await page.clock.runFor(3600);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
});

test('the match log carries the same source label as the popups (FB-033)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 2, source: '卡片「测试作品」' });
  await page.clock.runFor(2400);
  const entry = page.locator('.log-entry').filter({ hasText: '卡片「测试作品」' });
  await expect(entry.locator('.log-source')).toHaveText('卡片「测试作品」');
  // 没有来源的系统事件不硬贴一行：掷骰那条日志下面就没有来源标签。
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
  await page.clock.runFor(2400);
  await expect(page.locator('.log-entry').filter({ hasText: '演出测试' }).first().locator('.log-source')).toHaveCount(0);
});

test('a CPU-driven seat rolls its dice popup by itself even with manual dice on (FB-009)', async ({ page }) => {
  // 房主设了思考限时、CPU 已接管本回合：该席位的骰子不该再停在「点击掷骰」上，
  // 否则被接管玩家的确认被卡住，服务端代打也被连带阻塞。
  const { view, update, emit } = await match(page, false);
  view.players[0].cpu = true;
  update();
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 4, total: 4, dice: 1 });
  await expect(page.getByRole('button', { name: '点击掷骰' })).toHaveCount(0);
  await page.clock.runFor(700);
  await expect(page.locator('.cue-result')).toContainText('骰点 4');
});

test('a fork keeps only the route the player picked, and the candidate tiles take clicks (FB-030, FB-031)', async ({ page }) => {
  const { view, update, commands } = await match(page);
  const home = view.players[0].position;
  const snapshot = () => structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
  const push = (path: string[]) => {
    const seq = (view.events.at(-1)?.seq ?? 0) + 1;
    view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '演出测试', presentation: { type: 'move', actor: 'u0', path, method: 'walk' }, snapshot: snapshot() });
  };
  view.players[0].position = 'p3';
  push([home, 'p1', 'p2', 'p3']);
  view.movement = 2;
  view.pending = { id: 'fork-1', actor: 'u0', kind: 'path', label: '还有 2 步，选择前进路线', options: [{ value: 'p4', label: 'p4 · move' }, { value: 'p47', label: 'p47 · move' }] };
  view.revision++; update();
  await page.clock.runFor(1800);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  // FB-031：要选移动方向时，候选格子本身就是控件（呼吸描边 + 「可走」字样 + 放大命中区），
  // 操作坞同时写明可以点棋盘——棋盘会自动放大跟随棋子，只靠格子那层描边变化不够显眼。
  await expect(page.locator('.board-panel.choice')).toHaveCount(2);
  await expect(page.locator('.board-choice-ring')).toHaveCount(2);
  await expect(page.locator('.board-choice-tag')).toHaveText(['可走', '可走']);
  await expect(page.locator('.action-hint')).toContainText('点棋盘上闪动的格子');
  await page.locator('.board-panel[data-panel="p4"]').dispatchEvent('click');
  await expect.poll(() => commands.at(-1)).toMatchObject({ choiceId: 'fork-1', value: 'p4' });
  // FB-030：答完这条选择、继续往下走的时候，没被选中的那条路线不能还挂在棋盘上。
  view.pending = undefined;
  view.players[0].position = 'p4';
  push(['p3', 'p4']);
  view.movement = 1; view.revision++; update();
  await page.clock.runFor(140);   // 移动演出进行中：回放视图此刻仍带着刚答完的那条 pending
  await expect(page.locator('.board-pawn[data-motion="walk"]')).toHaveCount(1);
  await expect(page.locator('.movement-trail-fork')).toHaveCount(0);
  await expect(page.locator('.movement-trail-future')).toHaveCount(0);
});

test('the walked route stays visible through an interrupting choice and forks show every option (FB-016)', async ({ page }) => {
  const { view, update } = await match(page);
  const home = view.players[0].position;
  const seq = (view.events.at(-1)?.seq ?? 0) + 1;
  view.players[0].position = 'p3';
  const snapshot = structuredClone(Object.fromEntries(presentationFields.map(key => [key, view[key]]))) as PresentationSnapshot;
  view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '演出测试', presentation: { type: 'move', actor: 'u0', path: [home, 'p1', 'p2', 'p3'], method: 'walk' }, snapshot });
  // 移动走完、被「是否停留」这类中断性选择挡住：走过的轨迹应淡一档留在棋盘上，而不是消失；
  // FB-016 返工——剩余步数内所有可能的继续路线也要以（更淡的）虚线并集显示出来。
  view.movement = 2;
  view.pending = { id: 'home-1', actor: 'u0', kind: 'home', label: '已到达家园，是否停留？', options: [{ value: 'stay', label: '停留结束回合' }, { value: 'go', label: '继续前进' }] };
  view.revision++;
  update();
  await page.clock.runFor(1800); // 走完移动演出，进入选择等待
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await expect(page.locator('.movement-trail-held')).toHaveCount(1);
  await expect.poll(async () => await page.locator('.movement-trail-future').count()).toBeGreaterThan(0);
  // 分叉：路径选择挂起时，从落脚点画出每条可选路线，剩余步数的可能路线继续可见。
  view.pending = { id: 'fork-1', actor: 'u0', kind: 'path', label: `还有 2 步，选择前进路线`, options: [{ value: 'p4', label: 'p4 · move' }, { value: 'p47', label: 'p47 · move' }] };
  update();
  await expect(page.locator('.movement-trail-fork')).toHaveCount(2);
  await expect.poll(async () => await page.locator('.movement-trail-future').count()).toBeGreaterThan(0);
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
// FB-092（2026-11-23，DEV-105 那波跑五套回归时记下的待确认一条）：这条在本机反复红——红在下面第二次
// fitsWholeBoard（移动演出开始那一次重算把视野挪了 37.5），--repeat-each 4 次里红 3 次；把当时的改动整批
// git stash、按基线重建 dist 之后同一条**四次全红**，所以不是某一波改坏的，是这条断言本身不等布局稳定
// （第一次比对能用是因为那一刻还没开始播演出）。两种改法任其一即可销账：把第二次比对改成 expect.poll，
// 或在「全图」锁住期间忽略容器尺寸变化引发的视野重算（现在锁的是跟随、平移、滚轮四段，resize 那一段没锁）。
test('the whole-map switch frames the entire board and stops the camera from following (FB-086)', async ({ page }) => {
  const { view, emit } = await match(page);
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
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  await fitsWholeBoard();
  // 锁住的样子也得看得见：这颗是选中态，放大/缩小那两颗点不动（不是坏了）。
  await expect(page.getByRole('button', { name: '放大', exact: true })).toBeDisabled();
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
  const p3 = panelOf('p3');
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => centeredOn(p3)).toBe(true);
  expect((await box())[2]).toBeLessThan(whole[2]);
  // 退出之后 FB-006 那条跟随照旧（这条改动没把它弄坏）：再走一段，镜头跟着挪到落脚的那一格。
  await page.getByRole('button', { name: '放大', exact: true }).click();
  view.players[0].position = 'p1';
  emit({ type: 'move', actor: 'u0', path: ['p3', 'p2', 'p1'], method: 'walk' });
  const p1 = panelOf('p1');
  // 虚拟钟一小段一小段推：一次推太长会跑在 WebSocket 消息落地之前，那段演出根本没开始。
  for (let step = 0; step < 12 && !(await centeredOn(p1)); step++) await page.clock.runFor(500);
  await expect.poll(() => centeredOn(p1)).toBe(true);
});
