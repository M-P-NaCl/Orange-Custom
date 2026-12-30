import { test, expect, type Page } from './fixtures';
import { mkdirSync } from 'node:fs';



import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';


import { match } from './presentation.helpers';
import type { CardDefinition, EffectFlash } from '../../src/shared/types';
import { flashDurationMs } from '../../src/shared/effectFlashes';
import { DEFAULT_REGION, type Region } from '../../src/shared/regions';
import { chapterEvents } from '../../src/engine/fields';
import { createGame } from '../../src/engine/game';
import { samplePack, toCatalog, defaultDeck } from '../../src/shared/sample';
import { mapBoardLayout } from '../../src/shared/mapLayout';
import { CUSTOM_EFFECT_LIMITS, cutAtRuleBoundary } from '../../src/shared/customEffectRuntime';

/** 范围叠加层实拍之前等入场动画播完。这套走查跑在 Playwright 的假时钟上，`clock.runFor` 只推虚拟时间，
 *  而 CSS 动画走真实渲染时间——不等这一步就会拍到淡入中途（实测过：同一处连拍六张，第三张起才稳定）。
 *  等的是 `animationend` 这个渲染事件，它不吃定时器，所以假时钟下照样触发；演出节奏「无」与
 *  reduced-motion 那两档下动画是 `none`、opacity 本来就是 1，当场返回。 */
async function regionSettled(page: Page) {
  await page.locator('.region-overlay .region-enter').evaluate(el => new Promise<void>(resolve => {
    el.addEventListener('animationend', () => resolve(), { once: true });
    if (getComputedStyle(el).opacity === '1') resolve();
  }));
}

test('a bomber explosion displays its actual circular radius throughout damage',async({page})=>{
  const catalog=toCatalog(samplePack());
  const state=createGame(catalog,'seed-orbit',[{id:'u0',name:'演出测试玩家',characterId:'seed-wanderer',deck:defaultDeck(catalog)}],42,'local',true);
  state.catalog.maps[state.mapId].events=[];state.chapter=3;
  state.players.forEach((p,i)=>{p.position=i===0?'p0':'p24';p.hp=5;});
  state.bombs=[{panel:'p0',chapter:3}];const start=state.events.length;chapterEvents(state);
  const events=state.events.slice(start).filter(e=>e.presentation?.type==='area'||e.presentation?.type==='resource'&&e.presentation.resource==='hp');
  const {emitBatch}=await match(page);
  emitBatch(events.map(e=>e.presentation!),events.map(e=>e.snapshot!));
  await expect(page.locator('.region-overlay .region-wash')).toHaveAttribute('d',/A 100 100/);
  // 叠加层分三层画（面／线／命中格），命中格从圆圈改成与格子同形的圆角框，所以判据改点数与类名，
  // 不再数 `.region-overlay > circle`（那是旧结构里「5 个命中圈 + 锚点」的写法）。
  await expect(page.locator('.region-overlay .region-tile')).toHaveCount(5); // five hit panels
  // 实战那一侧仍然按离锚点的距离错峰浮现（真人 2026-11-25：预览与手动调整不必延迟，实际效果处理时不改），
  // 所以命中格上必须还带着组件算出来的 animation-delay。
  await expect(page.locator('.region-overlay .region-hits > g').first()).toHaveAttribute('style', /animation-delay/);
  await expect(page.locator('.region-overlay .region-origin')).toHaveCount(1); // and the origin
  for(let step=0;step<16&&!await page.locator('.presentation-banner--resource').count();step++)await page.clock.runFor(250);
  await expect(page.locator('.presentation-banner--resource')).toBeVisible();
  await expect(page.locator('.region-overlay')).toHaveCount(1);
  await regionSettled(page);
  // 实拍留档：爆炸圈没有主人（actor 空串）所以走默认蓝，这一张同时钉住「命中格圆角框 + 命中单位座位色环」两层都在。
  await page.screenshot({path:'.cache/screenshots/regions/bomb-blast.png'});
  await page.clock.runFor(4500);
  await expect(page.locator('.region-overlay')).toHaveCount(0);
});

test('a displayed effect range frames the whole board and hands the camera back when it clears', async ({ page }) => {
  // 真人 2026-11-25 追加：「希望在展示区域期间，将镜头切换至全图」。这里钉三件事：
  // 展示前是跟随档（视野比整盘小）、展示期间镜头钉在整盘且那颗「全图」是按下态（同一条开关，
  // 不是第二套镜头）、撤掉之后自动回到跟随。玩家在这期间自己按掉的话由 Board 的 autoDismissed 记住，
  // 那一路由下面第二条断言顺带覆盖（按一次「全图」就交回跟随）。
  const { emit } = await match(page);
  const map = toCatalog(samplePack()).maps['seed-orbit'];
  const layout = mapBoardLayout(map);
  const whole = [layout.left, layout.top, layout.right - layout.left, layout.bottom - layout.top];
  const box = async () => ((await page.locator('.game-board').getAttribute('viewBox'))!).split(/\s+/).map(Number);
  const sameAs = (view: number[]) => view.every((value, index) => Math.abs(value - whole[index]) < 1);
  const before = await box();
  expect(before[2]).toBeLessThan(whole[2]);
  emit({ type: 'area', actor: 'u0', region: { ...DEFAULT_REGION, references: 0, movable: true, x: 450, y: 380, angle: 0, size: 180, aperture: 120, width: 48 } });
  await expect(page.locator('.region-overlay')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '全图', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => sameAs(await box())).toBe(true);
  // 撤掉范围：镜头交回跟随，视野重新比整盘小一圈（FB-086 那条退出全图的既有口径）。
  await page.clock.runFor(4500);
  await expect(page.locator('.region-overlay')).toHaveCount(0);
  await expect.poll(async () => (await box())[2] < whole[2]).toBe(true);
  await expect(page.getByRole('button', { name: '全图', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('confirmed geometric region stays on the board during its actual presentation and clears afterwards',async({page})=>{
  const {view,emit}=await match(page);
  const region:Region={...DEFAULT_REGION,references:0,movable:true,x:450,y:380,angle:0,size:180,aperture:120,width:48};
  emit({type:'area',actor:'u0',region});
  await expect(page.locator('.region-overlay')).toHaveCount(1);
  await expect(page.locator('.region-overlay .region-wash')).toHaveAttribute('transform','translate(450 380) rotate(0)');
  // 实际效果处理时那一侧照旧入场、照旧按距离错峰（真人 2026-11-25 点名不改），所以这层不能挂 region-still。
  await expect(page.locator('.region-overlay')).not.toHaveClass(/region-still/);
  // 实拍留档：这条有发动者 u0（座位 0），整层走他的座位色，120° 夹角另补一条朝向轴。
  await regionSettled(page);
  await page.screenshot({path:'.cache/screenshots/regions/region-sector.png'});
  await page.clock.runFor(4500);
  await expect(page.locator('.region-overlay')).toHaveCount(0);
  expect(view.areaDisplay).toBeUndefined();
});


test('match cues show real values, release choices, and retain the winning board', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const catalog = toCatalog(samplePack());
  catalog.cards['fb143-field'] = { id: 'fb143-field', kind: 'card', name: '场地演出测试', description: '', author: '', revision: 1, scripts: [], cardType: 'field', cost: 0, level: 1, maxCopies: 0, hyper: false } as CardDefinition;
  const { view, room, emit, emitBatch } = await match(page, true, true, catalog);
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
  // FB-143：场地卡的出卡演出眉行写「展开场地」。
  emit({ type: 'card', actor: 'u0', cardId: 'fb143-field' });
  await expect(page.locator('.cue-eyebrow')).toHaveText('演出测试玩家 展开场地');
  await expect(page.locator('.cue-card-face')).toContainText('场地演出测试');
  await page.clock.runFor(2250);
  emitBatch([
    { type: 'resource', actor: 'u0', resource: 'stars', delta: -5 },
    { type: 'card', actor: 'u0', cardId: 'seed-brave' },
  ]);
  await expect(page.locator('.presentation-card .cue-eyebrow')).toHaveText('演出测试玩家 使用卡片');
  await expect(page.locator('.cue-card-cost')).toHaveText('消耗 5 星星');
  await expect(page.locator('.presentation-banner--resource')).toHaveCount(0);
  await page.clock.runFor(2250);
  // 弃牌同样有弹窗，但与抽牌一样是暗牌：只见牌背与张数，不公开丢弃了哪张卡。
  emitBatch([
    { type: 'discard', actor: 'u0', count: 1 },
    { type: 'discard', actor: 'u0', count: 1 },
  ]);
  await expect(page.locator('.presentation-banner--discard')).toBeVisible();
  await expect(page.locator('.presentation-banner--discard')).toContainText('演出测试玩家 · 丢弃 2 张卡片');
  await expect(page.locator('.presentation-banner--discard .presentation-banner-icon')).toHaveCount(1);
  await expect(page.locator('.presentation-banner--discard')).not.toContainText(view.catalog.cards['seed-pocket'].name);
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
  await expect(page.locator('.pawn-float')).toContainText('-2 ♥');
  await expect(move).toBeDisabled();
  await page.clock.runFor(1450);
  // DEV-289：「0 点伤害」（如被伤害调整压到 0）——伤害弹窗与浮字照发、按伤害（loss）一侧，
  // 读作「受到 0 点伤害」／「0 ♥」，不是「没有受到伤害」、也不归治疗。
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: 0 });
  await expect(page.locator('.battle-damage')).toContainText('受到 0 点伤害');
  await expect(page.locator('.pawn-float')).toContainText('0 ♥');
  await page.clock.runFor(1450);
  emit({ type: 'draw', actor: 'cpu-2', count: 2 });
  await expect(page.locator('.presentation-banner--draw')).toBeVisible();
  await expect(page.locator('.presentation-banner--draw img')).toHaveCount(0);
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

test('a banner in battle keeps the battle window mounted, but a custom effect collapses it (DEV-239)', async ({ page }) => {
  const { emit, view } = await match(page);
  view.battle = undefined;
  const pair = { attacker: 'u0', defender: 'cpu-2' };
  emit({ type: 'battle', actor: 'u0', target: 'cpu-2', battle: pair });
  await expect(page.locator('.battle-window')).toBeVisible();
  await page.clock.runFor(1600); // 战斗 cue 放完，窗口靠 battleWindow 状态留着
  await page.locator('.battle-window').evaluate(element => element.setAttribute('data-window-probe', 'same-node'));
  // 横幅：星星走右上角横幅，战斗窗口不许收起（同一 DOM 节点），中央内容也不许重复横幅。
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 1 });
  await expect(page.locator('.presentation-banner--resource')).toBeVisible();
  await expect(page.locator('.battle-window')).toHaveAttribute('data-window-probe', 'same-node');
  await expect(page.locator('.battle-window .cue-stage')).not.toContainText('+1');
  // 横幅层级高于战斗窗口：同档 7 时 DOM 后面的战斗窗口会压住横幅，故横幅栈取 8。
  const bannerZ = await page.locator('.presentation-banner-stack').evaluate(el => Number(getComputedStyle(el).zIndex));
  const windowZ = await page.locator('.game-presentation').evaluate(el => Number(getComputedStyle(el).zIndex));
  expect(bannerZ, '横幅栈 z-index 应高于 .game-presentation（战斗窗口所在层）').toBeGreaterThan(windowZ);
  await page.clock.runFor(800); // 横幅队列占位 700ms 放完，窗口仍在
  await expect(page.locator('.battle-window')).toBeVisible();
  // 自定义特效例外：播放时整窗收起，播完恢复。
  emit({ type: 'customEffect', actor: 'u0', durationMs: 900, steps: [{ delayMs: 0, durationMs: 900, scope: 'board', markup: '<g class="spark"><circle r="3"/></g>', css: '.spark circle { fill: var(--fx-color); }', color: '#d9a13a' }] });
  await expect(page.locator('.board-fx-custom')).toHaveCount(1);
  await expect(page.locator('.battle-window')).toHaveCount(0);
  await page.clock.runFor(1200);
  await expect(page.locator('.battle-window')).toBeVisible();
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
  await expect(page.locator('.presentation-banner--resource')).toBeVisible();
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
  await expect(page.locator('.presentation-banner--resource')).toHaveCount(0);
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
  await expect(page.locator('.presentation-banner--resource .presentation-banner-source')).toHaveText('场地事件「宝藏」');
  await page.clock.runFor(1100);
  emit({ type: 'draw', actor: 'u0', count: 2, source: '卡片「搜索」' });
  await expect(page.locator('.presentation-banner--draw')).toBeVisible();
  await expect(page.locator('.presentation-banner--draw .presentation-banner-source')).toHaveText('卡片「搜索」');
  await page.clock.runFor(1100);
  // 弃牌弹窗同样标注来源（FB-004 复验补漏）。
  emit({ type: 'discard', actor: 'u0', count: 2, source: '卡片「灵感枯竭」' });
  await expect(page.locator('.presentation-banner--discard')).toBeVisible();
  await expect(page.locator('.presentation-banner--discard .presentation-banner-source')).toHaveText('卡片「灵感枯竭」');
  await page.clock.runFor(3200);
  // 不带来源的旧演出保持原样，不显示来源行。
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: 1 });
  await expect(page.locator('.presentation-banner--resource').last()).toBeVisible();
  await expect(page.locator('.presentation-banner--resource').last().locator('.presentation-banner-source')).toHaveCount(0);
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
  await expect(page.locator('.presentation-banner--resource')).toBeVisible();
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
    await expect(page.locator('.presentation-banner--resource'), `切回来要补播第 ${delta} 星那一步`).toBeVisible();
    await page.clock.runFor(1100);
  }
  // 补播过的那几步不会又变成日志里的重复条目，也不该把实时落下半拍：再来一条照常弹。
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 8 });
  await expect(page.locator('.presentation-banner--resource').last()).toBeVisible();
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


// FB-144（真人 2026-12-20）：移交卡片与生成卡片各弹一条——移交带双方名字、生成只报张数（真人拍板都不带卡名）。
test('the transfer and generate card popups render the agreed wording (FB-144)', async ({ page }) => {
  const { emit, view } = await match(page);
  // 生成卡片：正文只有张数。
  emit({ type: 'cardGenerated', actor: 'u0', count: 1, source: '卡片「测试作品」' });
  await page.clock.runFor(320);
  const gen = page.locator('.presentation-banner--cardGenerated');
  await expect(gen).toBeVisible();
  await expect(gen.locator('.presentation-banner-title')).toHaveText('生成了 1 张卡片');
  await expect(gen.locator('.presentation-banner-source')).toHaveText('卡片「测试作品」');
  await page.clock.runFor(3400);
  await expect(gen).toHaveCount(0);
  // 移交卡片：正文带双方名字；from 解析到 Boss NPC 的角色名（与界面 name() 同一套解析）。
  const boss = view.npcs.find(npc => npc.boss)!;
  emit({ type: 'cardTransfer', actor: 'u0', from: boss.id, source: '卡片「测试作品」' });
  await page.clock.runFor(320);
  const transfer = page.locator('.presentation-banner--cardTransfer');
  await expect(transfer).toBeVisible();
  await expect(transfer.locator('.presentation-banner-title')).toHaveText(`演出测试玩家 获得了 ${view.catalog.characters[boss.characterId].name} 的卡片`);
  await expect(transfer.locator('.presentation-banner-source')).toHaveText('卡片「测试作品」');
  await page.clock.runFor(3400);
  await expect(transfer).toHaveCount(0);
});

// DEV-244：主动效果使用弹窗（横幅格式）——使用主动效果时右上角横幅栈报一条。
test('the active-use banner renders in banner format (DEV-244)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'activeUse', actor: 'u0', name: '星辉护佑' });
  await page.clock.runFor(320);
  const banner = page.locator('.presentation-banner--activeUse');
  await expect(banner).toBeVisible();
  await expect(banner.locator('.presentation-banner-title')).toContainText('使用了主动效果「星辉护佑」');
  await page.clock.runFor(3400);
  await expect(banner).toHaveCount(0);
});

// DEV-249（真人 2026-12-25）：随从获得／交换／失去各弹一条——弹窗不再押在来源标签上
// （主动效果这类来源解析不到时整条不弹的旧口径撤掉）；来源解析得到时署名照旧显示。
test('the follower cue renders gain with its source label (DEV-249)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'follower', actor: 'f-test', action: 'gain', name: '随从小队', source: '主动效果「测试主动」' });
  await page.clock.runFor(320);
  const cue = page.locator('.presentation-follower');
  await expect(cue).toBeVisible();
  await expect(cue.locator('.cue-eyebrow')).toHaveText('随从');
  await expect(cue.locator('.cue-notice')).toHaveText('「随从小队」加入了');
  await expect(cue.locator('.cue-resource-source')).toHaveText('主动效果「测试主动」');
  await page.clock.runFor(3400);
  await expect(cue).toHaveCount(0);
});

// DEV-240：横幅事件在棋子头上浮字，挂在横幅上（cue 推进后仍在）。
test('banner events float above the pawn after the cue advances (DEV-240)', async ({ page }) => {
  const { emit } = await match(page);
  const pawnFloat = page.locator('[data-player="u0"] .pawn-float');
  emit({ type: 'draw', actor: 'u0', count: 2 });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveText('+2 🂡');
  await page.clock.runFor(900);
  await expect(pawnFloat).toHaveText('+2 🂡');
  await page.clock.runFor(2400);
  emit({ type: 'discard', actor: 'u0', count: 2 });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveText('-2 🂡');
  await page.clock.runFor(3400);
  emit({ type: 'resource', actor: 'u0', resource: 'stars', delta: 2 });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveText('+2 ✦');
  await page.clock.runFor(3400);
  emit({ type: 'resource', actor: 'u0', resource: 'hp', delta: -2 });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveText('-2 ♥');
  await page.clock.runFor(3400);
  emit({ type: 'reserve', actor: 'u0', reserveId: 'r', name: '加速', action: 'gain' });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveText('+⚑ 加速');
  await page.clock.runFor(3400);
  emit({ type: 'cardTransfer', actor: 'u0', from: 'u1' });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveText('+1 🂡');
  await page.clock.runFor(3400);
  emit({ type: 'fieldEvent', actor: '', event: 'sprint', name: '疾行', text: '疾行' });
  await page.clock.runFor(320);
  await expect(pawnFloat).toHaveCount(0);
});


// FB-053：场地事件发动时不再只留一行日志——发动的项目一项弹一次窗（正文与来源行都由引擎给）。
test('an activated field event pops its own announcement window (FB-053)', async ({ page }) => {
  const { emit } = await match(page);
  emit({ type: 'fieldEvent', actor: '', event: 'sprint', name: '疾行', text: '疾行', source: '场地事件「疾行」' });
  await page.clock.runFor(320);
  const cue = page.locator('.presentation-banner--fieldEvent');
  await expect(cue).toBeVisible();
  await expect(cue.locator('.presentation-banner-title')).toHaveText('疾行');
  await expect(cue.locator('.presentation-banner-source')).toHaveText('场地事件「疾行」');
  await page.screenshot({ path: '.cache/screenshots/第二十八波/light-02-场地事件弹窗只写事件名.png', fullPage: true });
  // 公告级横条自己会收起，也不会把玩家的待选择压住（后者由 blocksChoice 的口径钉在单测里）。
  await page.clock.runFor(3600);
  await expect(cue).toHaveCount(0);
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

/** 特写：按那颗特效自己的包围盒裁一块（四周各让 34 css 像素）——整盘 1050 宽里那颗只有几十像素，不裁看不出观感。
 *  拍之前用 Web Animations API 把这一族的动画定到 45% 那一帧：本地这套假时钟既推不动 CSS 动画、
 *  连 rAF 也不会走（实测两种等法都超时），而 `currentTime` 直接作用在渲染上，与页面时钟无关。 */
async function holdFlashFrame(page: Page) {
  // 定在 45% 那一帧并 pause()：截图那一次往返要一两百毫秒，不冻住就会拍到已经淡出去的那一帧。
  await page.evaluate(() => {
    for (const element of Array.from(document.querySelectorAll('.board-fx, .board-fx *'))) {
      for (const animation of element.getAnimations()) {
        const duration = Number(animation.effect?.getComputedTiming().duration ?? 0);
        if (!Number.isFinite(duration) || duration <= 0) continue;
        animation.currentTime = Math.round(duration * 0.45);
        animation.pause();
      }
    }
  });
}

/** 特写：按那颗特效自己的包围盒裁一块（四周各让 80 css 像素），先定帧再截。 */
async function flashCloseUp(page: Page, path: string) {
  await holdFlashFrame(page);
  const box = await page.locator('.board-fx').boundingBox();
  const pad = 80;
  await page.screenshot({ path, clip: { x: box!.x - pad, y: box!.y - pad, width: box!.width + pad * 2, height: box!.height + pad * 2 } });
}
test('a node-triggered flash plays once on the board layer with no popup, no wait and no catch-up (FB-121)', async ({ page }) => {
  // FB-121（真人 2026-11-30 的「展示特效」节点，DEV-141）：这条钉的是**下发到画出来**那一段——
  // 引擎落一条 logHidden 事件、棋盘按播放头画一次、到点自己消失，全程不碰中心弹窗那条队列。
  const { view, update } = await match(page);
  const push = (fx: EffectFlash) => {
    const seq = (view.events.at(-1)?.seq ?? 0) + 1;
    view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '展示特效测试', logHidden: true, fx });
    view.revision++; update();
  };
  const flash = page.locator('.board-fx');
  const seat = view.players[0].id;
  push({ kind: 'burst', power: 'normal', tone: 'seat', anchor: 'unit', unit: seat, actor: seat });
  await expect(flash).toHaveCount(1);
  await expect(flash).toHaveAttribute('data-fx-kind', 'burst');
  await expect(flash).toHaveAttribute('data-fx-power', 'normal');
  await expect(flash).toHaveAttribute('data-fx-anchor', 'unit');
  // 颜色只有一个出口：席位色（第一席那枚 #e98349），由 Board 现取写在 --fx-color 上，CSS 里没有第二份。
  const color = await flash.evaluate(element => (element as SVGGraphicsElement).style.getPropertyValue('--fx-color'));
  expect(color.trim().toLowerCase()).toBe('#e98349');
  // 纯装饰：读屏不念、也不吃点击（`aria-hidden` 现在挂在那层自己的 svg 上）。
  await expect(page.locator('.board-fx-overlay .board-fx-layer')).toHaveCount(1);
  await expect(page.locator('.board-fx-overlay')).toHaveAttribute('aria-hidden', 'true');
  // 层级（真人 2026-12-01 00:29 追加）：这一层要在棋盘区所有界面块之上、只在中央弹窗之下。
  // 它与棋盘共用同一个 viewBox，靠「同一个矩形框」对位，所以两层的外框必须一比一对齐。
  const stack = await page.evaluate(() => {
    const level = (selector: string) => { const element = document.querySelector(selector); return element ? Number(getComputedStyle(element).zIndex) : Number.NaN; };
    const top = document.querySelector('.board-fx-overlay')!.getBoundingClientRect();
    const under = document.querySelector('.board-svg')!.getBoundingClientRect();
    return { fx: level('.board-fx-overlay'), camera: level('.board-camera'), dock: level('.board-action-dock'), hand: level('.hand-section'), cue: level('.game-presentation'),
      // 上面那几个 z-index 只有在同一个堆叠上下文里才比得出先后，所以把上下文本身也钉住。
      // 棋盘把出界内容裁掉（`.board-svg.game-board` 的 overflow:hidden），特效层必须一起裁，
      // 否则射线会溢到上面那排镜头工具条那一带（真人 2026-12-01 00:50「不要盖过工具条」的另一条路径）。
      clipped: getComputedStyle(document.querySelector('.board-fx-overlay')!).overflow,
      isolated: getComputedStyle(document.querySelector('.board-stage')!).isolation,
      drift: Math.max(Math.abs(top.x - under.x), Math.abs(top.y - under.y), Math.abs(top.width - under.width), Math.abs(top.height - under.height)) };
  });
  expect(stack.drift, '特效层与棋盘不同格不同尺寸就是坐标全歪').toBeLessThan(1);
  expect(stack.fx).toBe(5);
  // 特效压过行动面板与手牌（真人 00:29），但**不压镜头工具条**（同日 00:50 补的那句）。
  for (const key of ['dock', 'hand'] as const) {
    expect(Number.isNaN(stack[key]), `${key} 这块界面本该在这页上（它是特效要压过的那一层）`).toBe(false);
    expect(stack[key], `${key} 应当被特效压过`).toBeLessThan(stack.fx);
  }
  expect(Number.isNaN(stack.camera), '镜头工具条本该在这页上').toBe(false);
  expect(stack.camera, '镜头工具条不该被特效盖过（真人 00:50：「不要盖过工具条」）').toBeGreaterThan(stack.fx);
  expect(stack.cue, '中央弹窗仍在特效之上（真人要的是「仅在弹窗之下」）').toBeGreaterThan(stack.fx);
  expect(stack.cue, '中央弹窗也仍在工具条之上').toBeGreaterThan(stack.camera);
  expect(stack.isolated, '.board-stage 不是一个堆叠上下文，上面那些 z-index 白比').toBe('isolate');
  // 这条是哨兵：svg 根的 computed overflow 浏览器本来就是 hidden，所以它挡的是「被人显式改成 visible」
  // （`styles.css` 里 `.board-svg{overflow:visible}` 就是那种写法），真正有牙的是单测里钉 CSS 原文那一条。
  expect(stack.clipped, '特效层被显式改成不裁出界内容，射线就会溢出到工具条那一带').toBe('hidden');
  // 而且这一层与那排镜头按钮在这套布局里**根本不相交**（按钮在棋盘上方那一行），叠加上面那条 z-index，
  // 「不要盖过工具条」是几何＋堆叠两道一起成立的。
  const barBox = await page.locator('.board-camera').boundingBox();
  const fxBox = await page.locator('.board-fx-overlay').boundingBox();
  expect(barBox, '镜头工具条不在页上，这条几何判据就没意义').not.toBeNull();
  expect(fxBox, '特效层不在页上，这条几何判据就没意义').not.toBeNull();
  expect(barBox!.y + barBox!.height, '工具条那一行本该在棋盘区之外，相交了就说明布局变了').toBeLessThanOrEqual(fxBox!.y);
  // 中心弹窗一个都没弹——不进那条队列，所以既不抢位置，也不会把玩家的待选择按住。
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  // 实拍留档（浅色一整盘＋那一颗的特写）：这颗特效只走棋盘层，画面里没有弹窗、也没有遮罩。
  await page.screenshot({ path: '.cache/screenshots/fb121-flash/board-light.png' });
  await flashCloseUp(page, '.cache/screenshots/fb121-flash/burst-light.png');
  // 到点自己消失（标准档时长由 shared/effectFlashes.ts 给）。
  await page.clock.runFor(flashDurationMs('normal') + 160);
  await expect(flash).toHaveCount(0);

  // 三档落点都落在该落的地方：挂在单位＝棋子那一档（y 比格子中心高 26），落在格子＝格子中心。
  const map = toCatalog(samplePack()).maps['seed-orbit'];
  const panel = map.panels.find(item => item.id === 'p3')!;
  push({ kind: 'ring', power: 'small', tone: 'gold', anchor: 'panel', panel: 'p3', actor: seat });
  await expect(flash).toHaveAttribute('data-fx-anchor', 'panel');
  // 外层那一组是 translate(落点) scale(强度)——强度档就在串尾，所以按前缀比，不整串等值。
  await expect(flash).toHaveAttribute('transform', new RegExp(`^translate\\(${panel.x},${panel.y}\\) scale\\(`));
  const gold = await flash.evaluate(element => (element as SVGGraphicsElement).style.getPropertyValue('--fx-color'));
  expect(gold.trim().toLowerCase()).toBe('#d9a13a');
  await page.clock.runFor(flashDurationMs('small') + 160);
  await expect(flash).toHaveCount(0);
  // 画面中央：不落在任何格子或棋子上（落点是当前视野正中，与弹窗同一个位置，但仍不产生等待）。
  push({ kind: 'rise', power: 'large', tone: 'white', anchor: 'center', actor: seat });
  await expect(flash).toHaveAttribute('data-fx-anchor', 'center');
  const centered = await flash.getAttribute('transform');
  expect(centered, '画面中央那一档也得是棋盘层的 translate+scale 写法').toMatch(/^translate\(-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?\) scale\(/);
  expect(centered, '这一档不该落在刚才那颗格子上').not.toContain(`translate(${panel.x},${panel.y})`);
  // 光点上浮那五颗都在，且各自带着错开的相位（写进自定义属性，验证夹具那句 shorthand 抹不平）。
  await expect(page.locator('.board-fx-point')).toHaveCount(5);
  const delays = await page.locator('.board-fx-points > g').evaluateAll(list => list.map(item => (item as SVGGraphicsElement).style.getPropertyValue('--fx-point-delay')));
  expect(new Set(delays).size).toBe(5);
  await page.clock.runFor(flashDurationMs('large') + 160);
  await expect(flash).toHaveCount(0);

  // DEV-152（真人 2026-12-05「增加更多颜色与特效种类」）：追加的六种各自画得出自己的形状——
  // 逐颗下发，钉 data-fx-kind 与那一件专属的 DOM（双环反转有内圈、格子亮起有圆角矩形、
  // 落星雨是四颗错相位的星芒、星芒爆闪／漩涡／光柱各是一条 path），颜色走同一个 --fx-color 出口。
  for (const kind of ['doubleRing', 'tileGlow', 'starRain', 'starBurst', 'vortex', 'beam'] as const) {
    push({ kind, power: 'normal', tone: 'green', anchor: 'center', actor: seat });
    await expect(flash).toHaveCount(1);
    await expect(flash).toHaveAttribute('data-fx-kind', kind);
    const green = await flash.evaluate(element => (element as SVGGraphicsElement).style.getPropertyValue('--fx-color'));
    expect(green.trim().toLowerCase()).toBe('#5fae6e');
    if (kind === 'doubleRing') {
      await expect(page.locator('.board-fx-ring-in')).toHaveCount(1);
      await expect(page.locator('.board-fx-ring-in circle')).toHaveCount(1);
    }
    if (kind === 'tileGlow') await expect(page.locator('rect.board-fx-tile')).toHaveCount(1);
    if (kind === 'starRain') {
      await expect(page.locator('.board-fx-rain-star')).toHaveCount(4);
      const rainDelays = await page.locator('.board-fx-stars > g').evaluateAll(list => list.map(item => (item as SVGGraphicsElement).style.getPropertyValue('--fx-point-delay')));
      expect(new Set(rainDelays).size).toBe(4);
    }
    if (kind === 'starBurst') await expect(page.locator('path.board-fx-starburst')).toHaveCount(1);
    if (kind === 'vortex') await expect(page.locator('path.board-fx-vortex')).toHaveCount(1);
    if (kind === 'beam') await expect(page.locator('path.board-fx-beam')).toHaveCount(1);
    await page.clock.runFor(flashDurationMs('normal') + 160);
    await expect(flash).toHaveCount(0);
  }
  // DEV-153（真人 2026-12-05，结构 A2）：全屏八件各自画得出自己的形状——逐颗下发，钉 data-fx-kind
  // 与那一件专属的 DOM，颜色走同一个 --fx-color 出口。镜头那四件不画在这一层（`.board-fx` 颗数不变），
  // 钉的是镜头本身（viewBox），见下面那段。
  for (const kind of ['screenFlash', 'shockwave', 'sweep', 'starStorm', 'edgeGlow', 'vignette', 'impactLines'] as const) {
    push({ kind, power: 'normal', tone: 'green', anchor: 'center', actor: seat });
    await expect(flash).toHaveCount(1);
    await expect(flash).toHaveAttribute('data-fx-kind', kind);
    const green = await flash.evaluate(element => (element as SVGGraphicsElement).style.getPropertyValue('--fx-color'));
    expect(green.trim().toLowerCase()).toBe('#5fae6e');
    if (kind === 'screenFlash') await expect(page.locator('rect.board-fx-screen')).toHaveCount(1);
    if (kind === 'shockwave') await expect(page.locator('circle.board-fx-shockwave')).toHaveCount(1);
    if (kind === 'sweep') await expect(page.locator('rect.board-fx-sweep')).toHaveCount(1);
    if (kind === 'starStorm') {
      // 十四颗、相位互不相同（黄金比错开铺满盘宽）。
      await expect(page.locator('.board-fx-storm-star')).toHaveCount(14);
      const stormDelays = await page.locator('.board-fx-storms > g').evaluateAll(list => list.map(item => (item as SVGGraphicsElement).style.getPropertyValue('--fx-point-delay')));
      expect(new Set(stormDelays).size).toBe(14);
    }
    if (kind === 'edgeGlow') await expect(page.locator('rect.board-fx-edge')).toHaveCount(1);
    if (kind === 'vignette') await expect(page.locator('rect.board-fx-vignette-rect')).toHaveCount(1);
    if (kind === 'impactLines') await expect(page.locator('line.board-fx-impact-line')).toHaveCount(12);
    await page.clock.runFor(flashDurationMs('normal') + 160);
    await expect(flash).toHaveCount(0);
  }
  // 大字横幅：把那行字原样画出来（读文本端口那一档的全屏版）。
  push({ kind: 'banner', power: 'normal', tone: 'green', anchor: 'center', actor: seat, text: '✨Boss 出现' });
  await expect(flash).toHaveAttribute('data-fx-kind', 'banner');
  await expect(page.locator('.board-fx-banner-word')).toHaveText('✨Boss 出现');
  await page.clock.runFor(flashDurationMs('normal') + 160);
  await expect(flash).toHaveCount(0);

  // DEV-153 第二轮（真人 2026-12-05 16:1x：「全屏特效应当罩住『棋盘显示区域』而非『整个棋盘』」）：
  // 几何钉死——全屏色闪换回屏幕后应与 svg 视口恰好同框（宽屏下含棋盘边界之外那圈留白），
  // 既不留缝（还钉在棋盘矩形上的话，留白区那一侧会露出来）也不溢出去。
  push({ kind: 'screenFlash', power: 'normal', tone: 'green', anchor: 'center', actor: seat });
  await expect(page.locator('rect.board-fx-screen')).toHaveCount(1);
  const coverage = await page.evaluate(() => {
    const svg = document.querySelector('.board-svg')!;
    const rect = document.querySelector('rect.board-fx-screen')!;
    const a = svg.getBoundingClientRect(), b = rect.getBoundingClientRect();
    return {
      gap: Math.max(a.left - b.left, a.right - b.right, a.top - b.top, a.bottom - b.bottom),
      spill: Math.max(b.left - a.left, b.right - a.right, b.top - a.top, b.bottom - a.bottom),
    };
  });
  expect(coverage.gap, '全屏色闪该罩住整块显示区域（svg 视口，含留白）——留了缝就是还钉在棋盘矩形上').toBeLessThanOrEqual(1);
  expect(coverage.spill, '它也不该溢到视口外面去').toBeLessThanOrEqual(1);
  await page.clock.runFor(flashDurationMs('normal') + 160);
  await expect(flash).toHaveCount(0);

  // DEV-153 镜头四件：画面上没有元素（`.board-fx` 颗数始终是 0），动的是镜头本身——
  // 推近特写：播放中 viewBox 变、到期归位；震屏：播放中整盘抖；拉远全图：播放中视野装下整盘。
  // 归位判据拿的是**同一串 viewBox 原样回来**（glide 开工即捕获原点，到期按原点归位）。
  const viewBoxOf = () => page.locator('.board-svg').getAttribute('viewBox');
  const still = await viewBoxOf();
  push({ kind: 'punchIn', power: 'normal', tone: 'seat', anchor: 'unit', unit: seat, actor: seat });
  await page.clock.runFor(240); // 滑入那一段的中途（滑入占总时长的 45%）
  expect(await viewBoxOf(), '推近特写：播放中镜头该动').not.toBe(still);
  await page.clock.runFor(flashDurationMs('normal') + 320);
  expect(await viewBoxOf(), '推近特写到期：镜头归位').toBe(still);
  push({ kind: 'shake', power: 'large', tone: 'seat', anchor: 'center', actor: seat });
  await page.clock.runFor(200);
  expect(await viewBoxOf(), '震屏：播放中整盘该抖').not.toBe(still);
  await page.clock.runFor(flashDurationMs('large') + 320);
  expect(await viewBoxOf(), '震屏到期：偏移清零').toBe(still);
  push({ kind: 'zoomOut', power: 'normal', tone: 'seat', anchor: 'center', actor: seat });
  await page.clock.runFor(300);
  expect(await viewBoxOf(), '拉远全图：播放中视野该装下整盘').not.toBe(still);
  await page.clock.runFor(flashDurationMs('normal') + 320);
  expect(await viewBoxOf(), '拉远全图到期：镜头归位').toBe(still);
  // 替换式口径：震屏刚起来又一颗拉远全图进来——镜头通道只留最新那颗，前一颗被顶掉，到期照样归位。
  push({ kind: 'shake', power: 'normal', tone: 'seat', anchor: 'center', actor: seat });
  push({ kind: 'zoomOut', power: 'small', tone: 'seat', anchor: 'center', actor: seat });
  await page.clock.runFor(flashDurationMs('small') + 400);
  expect(await viewBoxOf(), '替换后到期：镜头仍归位').toBe(still);
  // 两张整页实拍（真人 2026-12-01 00:29 那条「层级不够高」）：一张落在画面正中，一张**落在「你的选择」
  // 那块面板底下那一格**——面板是 z4、原本把特效整个盖住，现在特效画在它之上。那一格是现算出来的：
  // 把面板中心那个屏幕点用 `getScreenCTM().inverse()` 换回棋盘用户坐标，再从这张地图里找最近的一格。
  push({ kind: 'burst', power: 'large', tone: 'gold', anchor: 'center', actor: seat });
  await expect(page.locator('.board-fx[data-fx-anchor="center"]')).toHaveCount(1);
  await holdFlashFrame(page);
  await page.screenshot({ path: '.cache/screenshots/fb121-flash/center-over-ui.png' });
  await page.clock.runFor(flashDurationMs('large') + 160);
  await expect(page.locator('.board-fx')).toHaveCount(0);
  // 量的是那块会盖住棋盘的卡片本身（`.board-action-dock` 是整行通栏、里面靠右对齐，拿它的中心
  // 会落到棋盘正中，取出来的就不是被压住那一格——第一版实拍就是这么错的）。
  const dockBox = await page.locator('.board-action-dock .action-panel').boundingBox();
  const underPoint = await page.evaluate(({ x, y }) => {
    const svg = document.querySelector('.board-svg') as SVGSVGElement;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const back = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return { x: back.x, y: back.y };
  }, { x: dockBox!.x + dockBox!.width / 2, y: dockBox!.y + dockBox!.height / 2 });
  expect(dockBox, "「你的选择」那块面板不在页上，这张实拍就没意义").not.toBeNull();
  // 工具条那一带来一张实拍：把「镜头工具条中心」那个屏幕点换回棋盘坐标、找最近的一格，
  // 特效落在那格上应当**被工具条压住**（与上面那块面板正好相反）。
  const cameraBox = await page.locator('.board-camera').boundingBox();
  // 这一张实拍落点取的是「镜头工具条中心那一格」：按钮在棋盘上方那一行，特效在棋盘区里，
  // 两者本就不相交（下面那条几何判据钉的就是这件事），所以这张图给人看的是「工具条一带闪一下也不会糊到按钮上」。
  const cameraPoint = await page.evaluate(({ x, y }) => {
    const svg = document.querySelector('.board-svg') as SVGSVGElement;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const back = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return { x: back.x, y: back.y };
  }, { x: cameraBox!.x + cameraBox!.width / 2, y: cameraBox!.y + cameraBox!.height / 2 });
  const underCameraPanel = map.panels.reduce((best, item) =>
    Math.hypot(item.x - cameraPoint!.x, item.y - cameraPoint!.y) < Math.hypot(best.x - cameraPoint!.x, best.y - cameraPoint!.y) ? item : best);
  push({ kind: 'ring', power: 'large', tone: 'gold', anchor: 'panel', panel: underCameraPanel.id, actor: seat });
  await expect(page.locator('.board-fx[data-fx-anchor="panel"]')).toHaveCount(1);
  await holdFlashFrame(page);
  await page.screenshot({ path: '.cache/screenshots/fb121-flash/under-camera-bar.png' });
  await page.clock.runFor(flashDurationMs('large') + 160);
  await expect(page.locator('.board-fx')).toHaveCount(0);
  const hiddenPanel = map.panels.reduce((best, item) =>
    Math.hypot(item.x - underPoint!.x, item.y - underPoint!.y) < Math.hypot(best.x - underPoint!.x, best.y - underPoint!.y) ? item : best);
  push({ kind: 'burst', power: 'large', tone: 'gold', anchor: 'panel', panel: hiddenPanel.id, actor: seat });
  await expect(page.locator('.board-fx[data-fx-anchor="panel"]')).toHaveCount(1);
  await holdFlashFrame(page);
  await page.screenshot({ path: '.cache/screenshots/fb121-flash/over-action-panel.png' });
  await page.clock.runFor(flashDurationMs('large') + 160);
  await expect(page.locator('.board-fx')).toHaveCount(0);
  // 文字档把那行字原样画出来（emoji 也在）。
  push({ kind: 'text', power: 'normal', tone: 'seat', anchor: 'center', actor: seat, text: '🔥蓄力中' });
  await expect(page.locator('.board-fx-word text')).toHaveText('🔥蓄力中');
  await page.clock.runFor(flashDurationMs('normal') + 160);

  // 同屏并发上限六颗：一次涌进来八条，多出来的直接丢（不排队积压到下一次行动）。
  for (let index = 0; index < 8; index++) push({ kind: 'ring', power: 'small', tone: 'seat', anchor: 'center', actor: seat });
  await expect(flash).toHaveCount(6);
  await page.clock.runFor(flashDurationMs('small') + 240);
  await expect(flash).toHaveCount(0);

  // 节奏（界面上那行「动画效果」）拨到「无」就整条不播：一次性特效没有「停了还读得清」的要求。
  await page.getByRole('button', { name: '动画效果：无', exact: true }).click();
  push({ kind: 'burst', power: 'large', tone: 'gold', anchor: 'center', actor: seat });
  // 先推一格虚拟时钟，让那一条事件真的走到播放头（不推就直接查 0 颗会在特效还没上屏那一刻白过——
  // pace-off 那次反证实测：改造过的构建里棋盘上明明多了一颗，这一条却仍然是绿的）。
  await page.clock.runFor(60);
  await expect(flash).toHaveCount(0);
});


test('the same board-layer flash reads on the dark theme too (FB-121)', async ({ page }) => {
  // 这一族的颜色只有一个出口（席位色／暖金／冷白），深浅两档都得读得出，而且不给 theme-dark 补色——
  // 判据在 tests/presentation.test.ts 那条 CSS 钉里，这里只留一张黑夜实拍给人看对比。
  // 系统偏好要在进页之前就改（app-library.spec.ts 那条实测：进页之后再改要重载页面才行）。
  await page.emulateMedia({ colorScheme: 'dark' });
  const { view, update } = await match(page);
  const push = (fx: EffectFlash) => {
    const seq = (view.events.at(-1)?.seq ?? 0) + 1;
    view.events.push({ seq, chapter: view.chapter, kind: 'info', text: '展示特效测试', logHidden: true, fx });
    view.revision++; update();
  };
  const seat = view.players[0].id;
  push({ kind: 'ring', power: 'large', tone: 'white', anchor: 'unit', unit: seat, actor: seat });
  await expect(page.locator('.board-fx[data-fx-kind="ring"]')).toHaveCount(1);
  await page.screenshot({ path: '.cache/screenshots/fb121-flash/board-dark.png' });
  await flashCloseUp(page, '.cache/screenshots/fb121-flash/ring-dark.png');
  await page.clock.runFor(flashDurationMs('large') + 200);
  await expect(page.locator('.board-fx')).toHaveCount(0);
  await page.emulateMedia({ colorScheme: null });
});

// DEV-228 重设计（真人 2026-12-22「一条特效含数个段、按偏移排先后」）：「自定义特效」的 cue 与
// 展示特效那族相反——**进**演出队列、压住待选择、播完（脚本返回的时长）才放行；绘制段（棋盘／全屏）
// 画在棋盘之上那层叠层里（CSS 经作用域改名、markup 经白名单清洗、每段挂 --fx-step-delay／
// --fx-step-duration 排期），镜头段只驱动镜头、一颗元素不画。
test('a custom effect plays once on the board layer, waits its returned duration, then clears (DEV-228)', async ({ page }) => {
  const { emit, view } = await match(page);
  const seat = view.players[0].id;
  // 棋盘段：颜色出口（--fx-color）与显示区域变量照旧挂在根节点上，段上另挂 --fx-step-delay／
  // --fx-step-duration 排期；作者 CSS 的选择器与 @keyframes 都经 scopeCss 收进根类作用域；
  // markup 经清洗后原样画出来。
  emit({ type: 'customEffect', actor: seat, durationMs: 900, steps: [{ delayMs: 0, durationMs: 900, scope: 'board', markup: '<g class="spark"><circle r="3"/></g>', css: '.spark circle { fill: var(--fx-color); animation: fx-spin 1s linear both; } @keyframes fx-spin { from { opacity: 1; } to { opacity: 0; } }', color: '#d9a13a' }] });
  const layer = page.locator('.board-fx-custom');
  await expect(layer).toHaveCount(1);
  await expect(layer).toHaveAttribute('data-fx-custom', 'board');
  await expect(layer).toHaveAttribute('style', /--fx-color/);
  await expect(layer).toHaveAttribute('style', /--fx-step-delay/);
  // 作用域改名：选择器加根类前缀、@keyframes 名加前缀、animation 里的引用跟着改。
  await expect(layer.locator('style')).toContainText('@keyframes');
  await expect(layer.locator('.spark circle')).toHaveCount(1);
  // 播完（durationMs＋退场那一档）：这一层自己撤，队列放行。
  await page.clock.runFor(900 + 250 + 300);
  await expect(layer).toHaveCount(0);
  // 复数段同屏：棋盘段＋全屏段各画一层——棋盘段 translate 到落点、全屏段罩住显示区域不出 transform。
  emit({ type: 'customEffect', actor: seat, durationMs: 700, steps: [
    { delayMs: 0, durationMs: 700, scope: 'board', markup: '<g class="tile"/>', css: '.tile { fill: var(--fx-color); }', color: '#d9a13a', x: 100, y: 100 },
    { delayMs: 200, durationMs: 500, scope: 'fullscreen', markup: '<rect class="wash" x="0" y="0" width="100%" height="100%"/>', css: '.wash { fill: var(--fx-color); }', color: '#5aa7d9' },
  ] });
  await expect(page.locator('.board-fx-custom')).toHaveCount(2);
  await expect(page.locator('.board-fx-custom[data-fx-custom="board"]')).toHaveAttribute('transform', /translate/);
  await expect(page.locator('.board-fx-custom[data-fx-custom="fullscreen"]')).not.toHaveAttribute('transform', /./);
  // 全屏段的显示范围（真人 2026-12-22「全屏特效的显示范围不太对——偏离实际显示区域、没有达到实际边界就被截断」）：
  // 段内容罩在一层「视口＝显示区域」的嵌套 svg 里——`100%` 百分比按那层视口解析，换回屏幕后与棋盘 svg 视口
  // 恰好同框（宽屏下连棋盘边界外的留白一起罩住），既不留缝也不溢出去。旧口径百分比按整张棋盘的 viewBox 解析
  // （缩在中央、四边留缝＝没达到实际边界）、又钉在用户 (0,0)（与显示区域左上错开＝偏离显示区域）。
  const washCoverage = await page.evaluate(() => {
    const svg = document.querySelector('.board-svg')!;
    const rect = document.querySelector('.board-fx-custom[data-fx-custom="fullscreen"] rect.wash')!;
    const a = svg.getBoundingClientRect(), b = rect.getBoundingClientRect();
    return {
      wrapped: !!document.querySelector('.board-fx-custom[data-fx-custom="fullscreen"] > svg.fx-custom'),
      gap: Math.max(a.left - b.left, a.right - b.right, a.top - b.top, a.bottom - b.bottom),
      spill: Math.max(b.left - a.left, b.right - a.right, b.top - a.top, b.bottom - a.bottom),
    };
  });
  expect(washCoverage.wrapped, '全屏段的内容该罩在一层视口＝显示区域的嵌套 svg 里').toBe(true);
  expect(washCoverage.gap, '全屏段的 100% 该罩住整块显示区域——留缝就是百分比还在按棋盘 viewBox 解析').toBeLessThanOrEqual(1);
  expect(washCoverage.spill, '它也不该溢到显示区域外面去').toBeLessThanOrEqual(1);
  // --fx-view-* ＝显示区域在**本段局部坐标**里的矩形：全屏段局部原点＝设计空间左上（x／y 是 0）；
  // 棋盘段局部原点＝落点（这颗落 x:100,y:100），显示区域＝viewRect 相对落点的偏移——两档同一把尺。
  const varOf = (scope: string, name: string) => page.locator(`.board-fx-custom[data-fx-custom="${scope}"]`).evaluate((el, n) => (el as SVGGraphicsElement).style.getPropertyValue(n), name);
  // DEV-235（真人「全屏特效内容随显示区域比例拉伸」）：嵌套 svg 设计空间高恒 1000、宽随比例＋meet——
  // 绝对单位两轴同一缩放（圆恒是圆），`100%` 仍按视口填满；`--fx-view-*` 随之是设计空间（h 1000、cy 500）。
  const nestedSvg = await page.locator('.board-fx-custom[data-fx-custom="fullscreen"] > svg.fx-custom').evaluate(el => ({ viewBox: el.getAttribute('viewBox'), par: el.getAttribute('preserveAspectRatio') }));
  const vb = nestedSvg.viewBox!.split(/\s+/).map(Number);
  expect(vb[0], '全屏段设计空间该从 (0,0) 起').toBe(0);
  expect(vb[1], '全屏段设计空间该从 (0,0) 起').toBe(0);
  expect(vb[3], '全屏段设计空间高该恒为 1000').toBe(1000);
  expect(vb[2], '全屏段设计空间宽该随显示区域比例（1000×宽／高，>1000 即宽屏）').toBeGreaterThan(1000);
  expect(nestedSvg.par, '全屏段该等比（meet），不随显示区域比例拉伸').toBe('xMidYMid meet');
  expect(await varOf('fullscreen', '--fx-view-h'), '全屏段 --fx-view-h 该恒为设计空间 1000').toBe('1000');
  expect(await varOf('fullscreen', '--fx-view-cy'), '全屏段中心 cy 该是设计空间 500').toBe('500');
  expect(Number(await varOf('fullscreen', '--fx-view-w')), '全屏段 --fx-view-w 该随比例（与 viewBox 宽同源）').toBeCloseTo(vb[2], 1);
  expect(Number(await varOf('fullscreen', '--fx-view-cx')), '全屏段中心 cx 该是 w／2').toBeCloseTo(vb[2] / 2, 1);
  expect(await varOf('fullscreen', '--fx-view-x'), '全屏段的 --fx-view-x 是局部坐标 0（显示区域左上）').toBe('0');
  expect(await varOf('fullscreen', '--fx-view-y'), '全屏段的 --fx-view-y 是局部坐标 0').toBe('0');
  const viewX = await page.evaluate(() => {
    const svg = document.querySelector('.board-svg') as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    return new DOMPoint(box.left, box.top).matrixTransform(svg.getScreenCTM()!.inverse()).x;
  });
  expect(Number(await varOf('board', '--fx-view-x')), '棋盘段的 --fx-view-x ＝显示区域相对落点的偏移（viewRect.x − 100）').toBeCloseTo(viewX - 100, 1);
  // delayMs 排先后（真人 2026-12-22「所有特效都会一起出现、AI 使用的 delayMs 似乎没有生效」）：Board 给每段
  // 注入 reveal＋段内起跑，不再靠作者 CSS 自觉读 --fx-step-delay。计算样式里两段各按自己的偏移排
  // （棋盘 0s、全屏 0.2s），且到点前全屏段整段藏着（opacity 0）、棋盘段当场显形（opacity 1）。
  const customDelayOf = (scope: string) => page.locator(`.board-fx-custom[data-fx-custom="${scope}"]`).evaluate(el => getComputedStyle(el).animationDelay);
  const customOpacityOf = (scope: string) => page.locator(`.board-fx-custom[data-fx-custom="${scope}"]`).evaluate(el => getComputedStyle(el).opacity);
  expect(await customDelayOf('board'), '棋盘段按 delayMs 0 排').toBe('0s');
  expect(await customDelayOf('fullscreen'), '全屏段按 delayMs 200 排').toBe('0.2s');
  expect(await customOpacityOf('fullscreen'), 'delayMs 200 的全屏段到点前该藏着').toBe('0');
  expect(await customOpacityOf('board'), 'delayMs 0 的棋盘段当场显形').toBe('1');
  await page.clock.runFor(700 + 250 + 300);
  await expect(page.locator('.board-fx-custom')).toHaveCount(0);
  // DEV-235 圆恒是圆：全屏段里 `cx=500 cy=500 r=100` 的圆换回屏幕后宽高比 ≈1（拉伸时宽屏会变椭圆），
  // 且作者内嵌 `<svg preserveAspectRatio="none">` 被清洗改成 `xMidYMid slice`（存量作品零改写）。
  emit({ type: 'customEffect', actor: seat, durationMs: 500, steps: [{ delayMs: 0, durationMs: 500, scope: 'fullscreen', markup: '<svg class="inner" width="100%" height="100%" viewBox="0 0 1000 600" preserveAspectRatio="none"><circle class="orb" cx="500" cy="500" r="100"/></svg>', css: '', color: '#d9a13a' }] });
  const orb = await page.locator('.board-fx-custom[data-fx-custom="fullscreen"] .orb').evaluate(el => { const b = el.getBoundingClientRect(); return { w: b.width, h: b.height, par: el.closest('svg')?.getAttribute('preserveAspectRatio') }; });
  expect(orb.par, '内嵌 svg 的 `none` 该被清洗改成 slice').toBe('xMidYMid slice');
  expect(Math.abs(orb.w - orb.h) / Math.max(orb.w, orb.h), '全屏段的圆该恒是圆（宽高差 ≤2%），不随显示区域比例拉伸').toBeLessThanOrEqual(0.02);
  await page.clock.runFor(500 + 250 + 300);
  await expect(page.locator('.board-fx-custom')).toHaveCount(0);
  // 镜头段：只认脚本返回的镜头指令、CSS／SVG 一律不画——这一层一颗元素都不出现；
  // 但镜头本身该动（震屏：播放中整盘抖、到期偏移清零归位）。「全图」开着时这一档不播（镜头钉在整盘上，
  // 与「展示特效」镜头四件同一条 gate）。
  const viewBoxOf = () => page.locator('.board-svg').getAttribute('viewBox');
  const still = await viewBoxOf();
  emit({ type: 'customEffect', actor: seat, durationMs: 600, steps: [{ delayMs: 0, durationMs: 600, markup: '', css: '', color: '#5aa7d9', camera: { shake: { amplitude: 8, cycles: 4 } } }] });
  await expect(layer).toHaveCount(0);
  await page.clock.runFor(200);
  expect(await viewBoxOf(), '镜头段震屏：播放中整盘该抖').not.toBe(still);
  await page.clock.runFor(600 + 250 + 300);
  expect(await viewBoxOf(), '镜头段震屏到期：偏移清零归位').toBe(still);
  // exitOverview（真人 2026-12-22「该节点能控制镜头退出全图模式吗」）：全图开着时这颗特效要求退出全图——
  // 镜头解锁回玩家、那颗全图按钮弹起（与「当前玩家」按钮同一对动作），镜头段随即照播。
  const overviewButton = page.getByRole('button', { name: '全图', exact: true });
  await overviewButton.click();
  await expect(overviewButton).toHaveAttribute('aria-pressed', 'true');
  emit({ type: 'customEffect', actor: seat, durationMs: 700, steps: [{ delayMs: 0, durationMs: 700, markup: '', css: '', color: '#5aa7d9', exitOverview: true, camera: { glide: { zoom: 1.6, holdShare: 0.3 } } }] });
  await expect(overviewButton, 'exitOverview 段：全图该退掉、镜头解锁回玩家').toHaveAttribute('aria-pressed', 'false');
  await page.clock.runFor(700 + 250 + 300);
  // 颜色兜底（真人 2026-12-22「第一版特效颜色纯黑」）：markup 与 css 都空着、形状不写 fill——Board 给 `.fx-custom`
  // 容器默认 `fill: var(--fx-color)` 靠继承兜住，这颗形状该吃到这段的颜色（#d9a13a），不是 SVG 默认的黑。
  emit({ type: 'customEffect', actor: seat, durationMs: 500, steps: [{ delayMs: 0, durationMs: 500, scope: 'board', markup: '<circle r="4"/>', css: '', color: '#d9a13a' }] });
  const bare = page.locator('.board-fx-custom circle');
  await expect(bare).toHaveCount(1);
  expect(await bare.evaluate(el => getComputedStyle(el).fill), '没写 fill 的形状该兜底成这段颜色、不是纯黑').toBe('rgb(217, 161, 58)');
  await page.clock.runFor(500 + 250 + 300);
  // 时间线「推近到某格再震屏」（真人 2026-12-22「震屏时还会回到回合玩家」）：glide 滑到目标就停在那（timeline hold）、
  // 震屏软取消前一颗——镜头停在推近的目标上震、不被拉回开工原点；cue 走完才硬归位回开工原点。
  const centerOf = async () => { const [x, y, w, h] = (await viewBoxOf())!.split(/\s+/).map(Number); return { x: x + w / 2, y: y + h / 2 }; };
  const home = await centerOf();
  emit({ type: 'customEffect', actor: seat, durationMs: 1200, steps: [
    { delayMs: 0, durationMs: 500, markup: '', css: '', color: '#5aa7d9', camera: { glide: { x: 100, y: 100, zoom: 2, holdShare: 0.4 } } },
    { delayMs: 600, durationMs: 400, markup: '', css: '', color: '#5aa7d9', camera: { shake: { amplitude: 8, cycles: 4 } } },
  ] });
  await page.clock.runFor(300); // glide 已滑入到位（inMs＝0.45×500＝225ms）
  const atGlide = await centerOf();
  expect(Math.hypot(atGlide.x - 100, atGlide.y - 100), 'glide 该滑到目标格').toBeLessThan(6);
  await page.clock.runFor(400); // 进入震屏段（delayMs 600）
  const atShake = await centerOf();
  expect(Math.hypot(atShake.x - atGlide.x, atShake.y - atGlide.y), '震屏该停在推近的目标上、不被拉回开工原点').toBeLessThan(30);
  await page.clock.runFor(400 + 250 + 300); // cue 走完（停留 1200＋退场）
  const afterHome = await centerOf();
  expect(Math.hypot(afterHome.x - home.x, afterHome.y - home.y), 'cue 走完硬归位回开工原点').toBeLessThan(6);
  // 动画能力（真人 2026-12-22「每个特效体都要能控制动画：颜色/透明度/位置/大小/角度、非简单直线」）：
  // 作者 CSS 的 @keyframes 经 scopeCss 收进根类作用域后真的挂在特效体上、随时间推进；形状默认
  // transform-box: fill-box＋transform-origin: center——大小／角度／位移绕形状自己走，不是绕棋盘。
  emit({ type: 'customEffect', actor: seat, durationMs: 1000, steps: [{ delayMs: 0, durationMs: 1000, scope: 'board', markup: '<g class="mover"><rect class="box" x="-10" y="-10" width="20" height="20"/></g>', css: '.mover { animation: fx-move 0.8s linear both; } @keyframes fx-move { from { transform: translate(0px,0); opacity: 1; } to { transform: translate(60px,0); opacity: 0.4; } }', color: '#5aa7d9' }] });
  const mover = page.locator('.board-fx-custom .mover');
  await expect(mover).toHaveCount(1);
  // 动画挂上了——scopeCss 漏掉根类的点时选择器成了类型选择器、整条 animation 不匹配，getAnimations 会是空的。
  expect(await mover.evaluate(el => el.getAnimations().length), '作者动画该挂到特效体上').toBe(1);
  // 变换盒钉在形状自己的盒中心（SVG 默认拿整个 viewBox 当参照系、原点 0 0——缩放旋转会绕棋盘转而不是绕形状）。
  expect(await mover.evaluate(el => getComputedStyle(el).transformBox), '变换盒该钉到形状自己的盒').toBe('fill-box');
  // 动画随时间推进：位置（transform 的横移）与透明度都动。CSS 动画走真实渲染时间、不吃假时钟，
  // 所以先让真实时间跑一段、等动画起步再读，别在它还没动的时候就断言。
  await page.clock.runFor(400);
  await page.waitForTimeout(250);
  const mid = await mover.evaluate(el => { const m = getComputedStyle(el).transform.match(/matrix\(([^)]+)\)/); return { x: m ? Number(m[1].split(',')[4]) : 0, opacity: Number(getComputedStyle(el).opacity) }; });
  expect(mid.x, '位置该动').toBeGreaterThan(0);
  expect(mid.opacity, '透明度该动').toBeLessThan(1);
  await page.clock.runFor(1000 + 250 + 300); // mover 那一段走完退场，特效队列才空出来
  // 非简单直线（曲线位移）：offset-path 让形状沿一条弯路径走、offset-distance 0→100% 推进。
  emit({ type: 'customEffect', actor: seat, durationMs: 800, steps: [{ delayMs: 0, durationMs: 800, scope: 'board', markup: '<g class="curver"><rect x="-4" y="-4" width="8" height="8"/></g>', css: '.curver { offset-path: path("M 0 0 Q 40 -40 80 0"); animation: fx-curve 0.8s linear both; } @keyframes fx-curve { from { offset-distance: 0%; } to { offset-distance: 100%; } }', color: '#d9a13a' }] });
  const curver = page.locator('.board-fx-custom .curver');
  await expect(curver).toHaveCount(1);
  expect(await curver.evaluate(el => el.getAnimations().length), '曲线位移的动画该挂上').toBe(1);
  expect(await curver.evaluate(el => getComputedStyle(el).offsetPath), 'offset-path 该生效').toContain('path(');
  await page.clock.runFor(800 + 250 + 300);
});

// DEV-228（真人 2026-12-22「AI 生成特效时经常会出现动效缺失」）：AI 密集生成的段 css 常超 cssMax——
// clampSteps 切在最后一个完整规则边界（cutAtRuleBoundary），绝不留半条规则：Board 的段级兜底
// （reveal／段内 animation-delay／transform-box／fill）接在作者 css 后面同进一个 <style>，半条规则会把它整个吞掉
//（实测旧口径：10 颗烟花一起显形、动画早于段窗口跑完、截断点之后的形状全静置）。截断后：存活规则内的形状
// 照常动；截断点之后的形状没有作者动画、但兜底照旧生效（段排期、变换盒、这段颜色）。
test('a step css over the cap truncates at a rule boundary and keeps the schedule and colour fallback (DEV-228)', async ({ page }) => {
  const { emit, view } = await match(page);
  const seat = view.players[0].id;
  // 规则要堆到新上限（cssMax 400000）之上才测得到截断：6000 条 ≈48 万字符。
  const rules = Array.from({ length: 6000 }, (_, i) => `.a${i}{animation:a${i} 1s linear both}@keyframes a${i}{from{opacity:0}to{opacity:1}}`).join('');
  expect(rules.length).toBeGreaterThan(CUSTOM_EFFECT_LIMITS.cssMax);
  const css = cutAtRuleBoundary(rules, CUSTOM_EFFECT_LIMITS.cssMax);
  emit({ type: 'customEffect', actor: seat, durationMs: 900, steps: [{ delayMs: 200, durationMs: 700, scope: 'board', color: '#d9a13a', markup: '<g class="a3"><circle r="2"/></g><g class="late"><circle r="3"/></g>', css }] });
  const layer = page.locator('.board-fx-custom');
  await expect(layer).toHaveCount(1);
  // 存活规则内的形状：作者动画照挂。
  expect(await layer.locator('.a3').evaluate(el => el.getAnimations().length), '存活规则内的动画该挂上').toBe(1);
  // 截断点之后的形状：没有作者动画，但段级兜底照旧生效（排期／变换盒／颜色）。
  const late = layer.locator('.late');
  expect(await late.evaluate(el => el.getAnimations().length), '截断点之后的形状不该有作者动画').toBe(0);
  expect(await late.evaluate(el => getComputedStyle(el).animationDelay), '兜底段排期该活过截断').toBe('0.2s');
  expect(await late.evaluate(el => getComputedStyle(el).transformBox), '兜底变换盒该活过截断').toBe('fill-box');
  expect(await late.evaluate(el => getComputedStyle(el).fill), '兜底颜色该活过截断').toBe('rgb(217, 161, 58)');
  // 根 reveal（delayMs 200）也在：整段到点才显形。
  expect(await layer.evaluate(el => getComputedStyle(el).animationDelay), '段 reveal 该按 delayMs 排').toBe('0.2s');
  await page.clock.runFor(900 + 250 + 300);
  await expect(layer).toHaveCount(0);
});
