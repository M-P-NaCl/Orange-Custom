import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { createGame, getPlayerView } from '../../src/engine/game';
import { contentHash } from '../../src/shared/content';
import { defaultDeck, definitions, samplePack, toCatalog } from '../../src/shared/sample';
import type { PresentationData, RoomView } from '../../src/shared/types';

async function match(page: Page, autoRoll = true, freezeTime = true) {
  const catalog = toCatalog(samplePack());
  const state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }]);
  const view = getPlayerView(state, 'u0');
  const entries = await Promise.all(definitions(catalog).map(async definition => ({ hash: await contentHash(definition), definition })));
  const room: RoomView = { id: 'ABCDEF', name: '演出测试房间', hostId: 'u0', seats: [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog), connected: true, ready: true }], mapId: view.mapId, catalog, submissions: [], running: true, game: view };
  let wire: WebSocketRoute;
  const update = () => wire.send(JSON.stringify({ type: 'room', room, catalogHashes: entries.map(e => e.hash) }));
  await page.routeWebSocket('**/guest-room', socket => {
    wire = socket;
    socket.onMessage(message => {
      const input = JSON.parse(String(message));
      if (input.type === 'hello') socket.send(JSON.stringify({ type: 'welcome', token: 'test', playerId: 'u0', roomId: room.id, rooms: [] }));
      if (input.type === 'catalog') { socket.send(JSON.stringify({ type: 'content', entries })); update(); }
    });
  });
  if (freezeTime) { await page.clock.install(); await page.clock.pauseAt(new Date()); }
  await page.goto('/guest.html?room=ABCDEF');
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  if (autoRoll) await page.getByRole('switch', { name: '自动掷骰', exact: true }).check();
  const emitBatch = (items: PresentationData[]) => {
    for (const presentation of items) {
      const seq = (view.events.at(-1)?.seq ?? 0) + 1;
      view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '演出测试', presentation });
    }
    view.revision++; update();
  };
  const emit = (presentation: PresentationData) => emitBatch([presentation]);
  return { view, room, emit, emitBatch, update, close: () => wire.close() };
}

test('match cues show real values, release choices, and retain the winning board', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const { view, room, emit } = await match(page);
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
  await page.clock.runFor(2250);
  for (const type of ['battle', 'attack', 'defend', 'evade'] as const) {
    emit({ type, actor: 'u0', target: 'cpu-2', raw: 4, total: 5 });
    await expect(page.locator(`.presentation-${type} .cue-participant`)).toHaveCount(2);
    await page.clock.runFor(1050);
    await page.clock.runFor(2250);
    await expect(move).toBeEnabled();
  }
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: -2 });
  await expect(page.locator('.cue-resource')).toContainText('-2');
  await expect(page.locator('.pawn-float')).toContainText('-2 HP');
  await expect(move).toBeEnabled();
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
  const { emit, close, view } = await match(page);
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
  for (let i = 0; i < 30; i++) emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 1 });
  await page.getByRole('switch', { name: '减少动画', exact: true }).check();
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-resource')).toBeVisible();
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-resource')).toHaveCount(0);
  await page.getByLabel('减少动画').check();
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 6, dice: 1 });
  await page.clock.runFor(1);
  await expect(page.locator('.cue-die')).toHaveCSS('animation-name', 'none');
  await page.clock.runFor(1250);
  await expect(page.getByRole('button', { name: '掷骰前进', exact: true })).toBeEnabled();
  close();
  await expect(page.getByText('重连中 · CPU 已接管')).toBeVisible();
  emit({ type: 'norma', actor: 'u0', level: 3 });
  await page.clock.runFor(2100);
  await expect(page.getByText('实时同步', { exact: true })).toBeVisible();
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(page.getByLabel('减少动画')).toBeChecked();
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByLabel('减少动画')).toBeEnabled();
  await expect(page.getByLabel('减少动画')).toBeChecked();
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
  await page.clock.install();
  await page.clock.pauseAt(new Date());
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
  await page.clock.runFor(1050);
  await expect(page.locator('.cue-result')).toBeVisible();
  await page.clock.runFor(1000);
  await expect(roll).toBeVisible();
  await expect(roll).not.toHaveClass(/is-exiting/);
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await page.clock.runFor(550);
  await expect(roll).toHaveClass(/is-exiting/);
  await expect(roll).toHaveCSS('animation-name', 'presentation-leave');
  await expect(move).toBeDisabled();
  await page.clock.runFor(200);
  await expect(roll).toHaveCount(1);
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  await page.clock.runFor(550);
  await expect(roll).toHaveCount(0);
  await expect(page.locator('.presentation-card')).toBeVisible();
  emit({ type: 'norma', actor: 'u0', level: 4 });
  await page.getByRole('switch', { name: '减少动画', exact: true }).check();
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

test('one reduced-motion switch persists and remains independent of manual dice', async ({ page }) => {
  const { emit } = await match(page, false);
  await expect(page.getByRole('switch', { name: '跳过演出' })).toHaveCount(0);
  const reduced = page.getByRole('switch', { name: '减少动画', exact: true });
  await reduced.check();
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 3, total: 3, dice: 1 });
  await page.getByRole('button', { name: '点击掷骰' }).click();
  await expect(page.locator('.cue-result')).toContainText('骰点 3');
  await expect(page.locator('.is-rolling')).toHaveCount(0);
  await page.clock.runFor(1250);
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.getByRole('switch', { name: '自动掷骰' }).check();
  await page.reload();
  await page.getByRole('button', { name: '加入房间', exact: true }).click();
  await expect(reduced).toBeChecked();
  await expect(page.getByRole('switch', { name: '自动掷骰' })).toBeChecked();
  await reduced.uncheck();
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
  await page.getByLabel('减少动画').check();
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
  await page.clock.runFor(1050);
  await expect(page.locator('.cue-result')).toContainText('骰点 3');
  await page.clock.runFor(2250);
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
  await page.getByRole('switch', { name: '减少动画' }).check();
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
  const cardFrames = await samples('.cue-card-face', 800);
  expect(Math.min(...cardFrames.map(frame => frame.opacity))).toBeLessThan(.8);
  expect(cardFrames.at(-1)!.opacity).toBeGreaterThan(.95);
  expect(new Set(cardFrames.map(frame => frame.transform)).size).toBeGreaterThan(5);
  await expect(page.locator('.presentation-card')).toHaveAttribute('data-phase', 'exit');
  const exitFrames = await samples('.presentation-card', 550);
  expect(Math.max(...exitFrames.map(frame => frame.opacity))).toBeGreaterThan(.5);
  expect(Math.min(...exitFrames.map(frame => frame.opacity))).toBeLessThan(.1);
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  emit({ type: 'roll', actor: 'u0', purpose: '前进', raw: 6, total: 6, dice: 1 });
  await page.getByRole('button', { name: '点击掷骰' }).click();
  const diceFrames = await samples('.is-rolling .cue-die', 550);
  expect(new Set(diceFrames.map(frame => frame.transform)).size).toBe(1);
  expect(new Set(diceFrames.map(frame => frame.face)).size).toBeGreaterThan(2);
  await expect(page.locator('.cue-result')).toHaveCount(0);
  await expect(page.locator('.cue-result')).toContainText('骰点 6');
  await expect(page.locator('.presentation-roll')).toHaveCount(0);
  emit({ type: 'evade', actor: 'cpu-2', target: 'u0', battle: { attacker: 'u0', defender: 'cpu-2' }, raw: 4, total: 4 });
  await expect(page.locator('.cue-result')).toBeVisible();
  await expect(page.locator('.cue-participant[data-side="left"]')).toHaveAttribute('data-unit', 'u0');
  await expect(page.locator('.cue-participant[data-side="right"]')).toHaveAttribute('data-unit', 'cpu-2');
  const evadeFrames = await samples('.cue-participant.is-acting .cue-portrait', 800);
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
  await expect(page.locator('.cue-resource')).toContainText('-2');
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
  const reduce = page.getByLabel('减少动画', { exact: true });
  await expect(reduce).toBeChecked();
  await expect(reduce).toBeEnabled();
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.presentation-card')).toHaveCount(0);
  await reduce.uncheck();
  await expect(page.locator('.game-page')).toHaveClass(/full-motion/);
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-duration', '0.6s');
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
  await expect(reduce).not.toBeChecked();
  await reduce.check();
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toHaveCSS('animation-name', 'none');
});
