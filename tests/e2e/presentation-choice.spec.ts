import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';


import { defaultDeck, samplePack, toCatalog } from '../../src/shared/sample';
import { applyCommand, createGame, getPlayerView } from '../../src/engine/game';
import { presentationFields, type PresentationSnapshot } from '../../src/shared/presentationState';


import { match } from './presentation.helpers';

test('FB-136 temporarily collapses combat for map choices and restores combat afterwards', async ({ page }) => {
  const { view, update, commands } = await match(page);
  const defender = view.players[1].id;
  view.battle = { attacker: 'u0', defender, choices: {}, revealed: true, strike: 0 };
  for (const kind of ['player', 'panel'] as const) {
    if (kind === 'panel') await page.setViewportSize({ width: 390, height: 844 });
    const id = kind === 'player' ? defender : view.players[0].position;
    view.pending = { id: `fb136-battle-${kind}`, actor: 'u0', kind: 'effect', label: '战斗中地图选择',
      options: [{ value: `answer-${kind}`, label: '地图目标', boardTarget: { kind, id } }], optional: true };
    update();
    const expand = page.getByRole('button', { name: '展开战斗窗口', exact: true });
    await expect(expand).toBeVisible();
    await expect(page.locator('.battle-window')).toHaveCount(0);
    await expand.click();
    await expect(page.locator('.battle-window')).toBeVisible();
    await page.clock.runFor(350);
    await page.getByRole('button', { name: '收起战斗窗口', exact: true }).click();
    await expect(page.locator('.battle-window')).toHaveCount(0);
    const target = page.locator(kind === 'player' ? `.board-pawn[data-player="${id}"]` : `.board-panel[data-panel="${id}"]`);
    await target.click();
    await expect.poll(() => commands.at(-1)?.value).toBe(`answer-${kind}`);
    expect(commands.at(-1)?.choiceId).toBe(view.pending.id);
    mkdirSync('.cache/screenshots/fb136', { recursive: true });
    await page.screenshot({ path: `.cache/screenshots/fb136/combat-${kind}.png` });
    view.pending = { id: `fb136-defense-${kind}`, actor: 'u0', kind: 'defense', label: '恢复战斗选择', options: [{ value: 'def', label: '防御' }] };
    update();
    await expect(page.locator('.battle-window')).toBeVisible();
    await expect(expand).toHaveCount(0);
    await expect(page.locator('.battle-actions').getByRole('button', { name: '防御', exact: true })).toBeVisible();
  }
});

test('effects alternate real executed segments with card and ordinary choices (FB-128)', async ({ page }) => {
  const catalog = toCatalog(samplePack());
  const card = { ...catalog.cards['seed-pocket'], id: 'fb128-sequence', name: '分段效果', cost: 3, scripts: [{ event: 'onPlay' as const, body: [
    { op: 'notice' as const, text: '第一段提示' },
    { op: 'choose' as const, options: { op: 'literal' as const, value: [{ $ref: 'cardDefinition' as const, id: 'seed-rest' }] }, name: 'card', label: '选择卡片' },
    { op: 'notice' as const, text: '第二段提示' },
    { op: 'choose' as const, options: { op: 'literal' as const, value: ['继续结算'] }, name: 'next', label: '下一步选择' },
    { op: 'notice' as const, text: '第三段提示' },
  ] }] };
  catalog.cards[card.id] = card;
  const { view, update, commands } = await match(page, true, true, catalog);
  let state = createGame(catalog, 'seed-orbit', [{ id: 'u0', name: '演出测试玩家', characterId: 'seed-wanderer', deck: defaultDeck(catalog) }], 42, 'fb128', true);
  state.turnOrder = state.players.map(p => p.id); state.turn = 0; state.tasks = [];
  state.players[0].hand = [{ uid: 'fb128-hand', definitionId: card.id }]; state.players[0].stars = 20;
  state.pending = { id: 'fb128-play', actor: 'u0', kind: 'standby', label: '使用测试卡片', options: [{ value: 'fb128-hand', label: card.name }] };
  const publish = () => { Object.assign(view, getPlayerView(state, 'u0')); update(); };
  const answer = async (index: number) => {
    await expect.poll(() => commands.length).toBe(index + 1);
    state = applyCommand(state, 'u0', commands[index]); publish();
  };
  const untilVisible = async (selector: string) => {
    for (let i = 0; i < 60 && !await page.locator(selector).isVisible(); i++) await page.clock.runFor(250);
    await expect(page.locator(selector)).toBeVisible();
  };
  publish();
  await page.locator('.board-stage .hand-card', { hasText: card.name }).click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await answer(0);
  await expect(page.locator('.presentation-card')).toBeVisible();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await untilVisible('.presentation-notice');
  await expect(page.locator('.presentation-notice')).toContainText('第一段提示');
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await untilVisible('.card-choice');
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await page.locator('.card-choice .hand-card').click();
  await page.locator('.card-choice').getByRole('button', { name: '确认选择' }).click();
  await answer(1);
  await untilVisible('.presentation-notice');
  await expect(page.locator('.presentation-notice')).toContainText('第二段提示');
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await untilVisible('.card-choice');
  const next = page.locator('.card-choice').getByRole('button', { name: '继续结算', exact: true });
  for (let i = 0; i < 60 && !(await next.count() && await next.isEnabled()); i++) await page.clock.runFor(250);
  await expect(next).toBeEnabled();
  await expect(page.locator('.presentation-cue')).toHaveCount(0);
  await next.click();
  await page.locator('.card-choice').getByRole('button', { name: '确认选择' }).click();
  await answer(2);
  await untilVisible('.presentation-notice');
  await expect(page.locator('.presentation-notice')).toContainText('第三段提示');
  await page.screenshot({ path: '.cache/screenshots/fb128-sequence.png' });
  expect(state.players[0].stars).toBe(17);
  expect(state.events.filter(e => e.presentation?.type === 'card')).toHaveLength(1);
  expect(state.events.filter(e => e.presentation?.type === 'notice').map(e => e.text)).toEqual(['第一段提示', '第二段提示', '第三段提示']);
});

test('watch-only public choices wait for earlier cues and close during continuation (FB-128)', async ({ page }) => {
  const { view, update, emit } = await match(page);
  view.pending = { id: 'fb128-peek', actor: 'cpu-2', kind: 'effect', label: '公开选择', publicView: true,
    options: [{ value: 'card', label: '卡片', card: true, cardId: 'seed-rest' }] };
  emit({ type: 'notice', actor: 'u0', text: '公开选择之前' });
  await expect(page.locator('.presentation-notice')).toBeVisible();
  await expect(page.locator('.card-choice.is-peek')).toHaveCount(0);
  await page.clock.runFor(6000);
  await expect(page.locator('.card-choice.is-peek')).toBeVisible();
  view.pending = undefined;
  emit({ type: 'notice', actor: 'u0', text: '公开选择之后' });
  await expect(page.locator('.presentation-notice')).toContainText('公开选择之后');
  await expect(page.locator('.card-choice.is-peek')).toHaveCount(0);
  await page.clock.runFor(6000); update();
  await expect(page.locator('.card-choice.is-peek')).toHaveCount(0);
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


test('board actions submit authoritative values for every non-combat choice', async ({ page }) => {
  const { view, update, commands } = await match(page);
  for (const kind of ['standby', 'recover', 'challenge', 'home', 'norma', 'effect'] as const) {
    view.pending = { id: `ui-${kind}`, actor: 'u0', kind, label: `测试 ${kind}`, options: [{ value: `value-${kind}`, label: `提交 ${kind}` }] };
    update();
    if (kind === 'effect') {
      const dialog = page.getByRole('dialog', { name: `测试 ${kind}`, exact: true });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: `提交 ${kind}`, exact: true }).click();
      await dialog.getByRole('button', { name: '确认选择', exact: true }).click();
    } else {
      await page.locator('.board-stage .board-action-dock').getByRole('button', { name: `提交 ${kind}`, exact: true }).click();
    }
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
    // DEV-293：这两类「只从地图上选」——操作坞不再重复列选项按钮，坞里只剩标题行与指路提示。
    await expect(page.locator('.board-action-dock .action-options button')).toHaveCount(0);
    await expect(page.locator('.action-hint')).toContainText('点棋盘上闪动的格子');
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
  const effectDialog = page.getByRole('dialog', { name: '选择目的地 warpNode', exact: true });
  await expect(effectDialog).toBeVisible();
  await effectDialog.getByRole('button', { name: '选此格', exact: true }).click();
  await effectDialog.getByRole('button', { name: '确认选择', exact: true }).click();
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
  await expect(page.locator('.hand-hint')).toHaveText('选择一张丢弃');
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
  await expect(page.locator('.card-choice')).toBeVisible();
  await expect(page.locator('.card-choice').locator('button', { hasText: '甲' })).toBeVisible();
  await expect(page.getByRole('button', { name: '选择卡片' })).toHaveCount(0);
  view.players[0].hand[0].definitionId = '__hidden'; update();
  await expect(card).toContainText('未知卡片');
  await expect(card).not.toHaveAttribute('title');
  view.players[0].hand = []; view.players[0].handCount = 0; update();
  await expect(page.locator('.empty-hand')).toHaveText('无手牌');
});


// FB-057：公开列表。选择者那一侧与「玩家选择」完全一致（引擎侧同一份 pending，既有用例已覆盖），
// 这里验观众那一侧：拿到的是一份**只能看**的窗口——卡面与来源标签照常、长按照样开明细，
// 点卡面不会选中、没有「确认选择」，而且它不是模态窗口（观众正在走自己回合时不被挡住）。
// 没指定选择者那次由一条公告级演出驱动，弹同样这份窗口、读完自动收，也不挂 pending。
test('the public list opens a watch-only window for seats that are not the chooser (FB-057)', async ({ page }) => {
  // DEV-211（真人 2026-12-16）：弹窗卡面也排标签——这份目录给 seed-pocket 打一颗标签，钉住
  // 只能看那侧（观众）的窗口同样带着它；选择者那侧与「展示列表」走同一份组件，由既有用例承接。
  const catalog = toCatalog(samplePack());
  catalog.cards['seed-pocket'].tags = ['公开'];
  const { view, update, emit } = await match(page, true, true, catalog);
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
  // DEV-211：第二张卡面（seed-pocket）的标签排进卡图正下方，只能看那侧照排不误。
  await expect(peek.locator('.hand-card').nth(1).locator('.card-face-tags em')).toHaveText(['#公开']);
  await expect(peek.locator('.hand-card').first().locator('.card-face-tags')).toHaveCount(0);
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
  // DEV-293：分叉方向只从地图上选——操作坞不再列「p4 · move」这类按钮。
  await expect(page.locator('.board-action-dock .action-options button')).toHaveCount(0);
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
