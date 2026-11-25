import { test, expect, type Page } from './fixtures';
import { mkdirSync } from 'node:fs';



import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';


import { match } from './presentation.helpers';
import { DEFAULT_REGION, type Region } from '../../src/shared/regions';
import { chapterEvents } from '../../src/engine/fields';
import { createGame } from '../../src/engine/game';
import { samplePack, toCatalog, defaultDeck } from '../../src/shared/sample';
import { mapBoardLayout } from '../../src/shared/mapLayout';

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
  for(let step=0;step<16&&!await page.locator('.presentation-resource').count();step++)await page.clock.runFor(250);
  await expect(page.locator('.presentation-resource')).toBeVisible();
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
