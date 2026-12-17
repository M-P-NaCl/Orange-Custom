import { test, expect, type Page } from './fixtures';







import { match } from './presentation.helpers';

// 真实帧采样：先按原时长采中间帧，再等元素上的有限动画真正结束（最多再等 1500ms）。
// 高负载下浏览器动画时间线可能落后墙钟，固定墙钟时长会在动画还没走完时截断最后一帧；
// 等动画结束是可观察状态，不靠放宽阈值或加全局超时掩盖。
async function sampleFrames(page: Page, selector: string, duration: number) {
  return page.locator(selector).evaluate(async (element, duration) => {
    const frames: { elapsed: number; opacity: number; transform: string; face?: string }[] = [];
    const start = performance.now();
    const record = () => {
      const style = getComputedStyle(element);
      frames.push({ elapsed: performance.now() - start, opacity: Number(style.opacity), transform: style.transform, face: element.closest('.cue-die')?.getAttribute('data-face') ?? undefined });
    };
    do {
      await new Promise(requestAnimationFrame);
      record();
    } while (performance.now() - start < duration && element.isConnected);
    const finite = () => element.getAnimations().filter(animation => animation.playState === 'running'
      && Number.isFinite(animation.effect?.getTiming().duration) && animation.effect?.getTiming().duration !== Infinity);
    const deadline = performance.now() + 1500;
    while (finite().length && performance.now() < deadline && element.isConnected) {
      await new Promise(requestAnimationFrame);
      if (!element.isConnected) break;
      record();
    }
    return frames;
  }, duration);
}


test('animations visibly progress in real frames, including manual dice and the defending side', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { emit } = await match(page, false, false);
  const samples = (selector: string, duration: number) => sampleFrames(page, selector, duration);
  emit({ type: 'card', actor: 'u0', cardId: 'seed-pocket' });
  await expect(page.locator('.presentation-card')).toBeVisible();
  // 卡面入场与弹窗退场都从 cue 出现那一刻开始采，避免等卡面动画结束后再采退场时 cue 已经走到退场段。
  const [cardFrames, exitFrames] = await Promise.all([
    samples('.cue-card-face', 950),
    samples('.presentation-card', 1200),
  ]);
  expect(Math.min(...cardFrames.map(frame => frame.opacity))).toBeLessThan(.8);
  // 高负载下 cue 的退场计时按墙钟走，动画时间线可能还没走完就被撤下；取撤下前采到的最高不透明度，
  // 仍要求动画真的走到 >.95（阈值不放宽），只是不把「撤下后的最后一帧」当成动画终态。
  expect(Math.max(...cardFrames.map(frame => frame.opacity))).toBeGreaterThan(.95);
  expect(new Set(cardFrames.map(frame => frame.transform)).size).toBeGreaterThan(5);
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


test('hand entry, pawn travel and KO produce intermediate frames rather than only final positions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { view, emit, update } = await match(page, true, false);
  const frames = (selector: string, duration: number) => sampleFrames(page, selector, duration);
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
