import { regionCard } from '../fixtures/regions';
import { CONTENT_VERSION } from '../../src/shared/types';
import { createGraph, createNode, t } from '../../src/shared/graph/types';
import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';

test('FB-136 chooses players and panels on the board and keeps mixed choices generic', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const graph = createGraph('event', '地图选择', 'onPlay');
  const players = createNode('choose'), panels = createNode('choose'), optional = createNode('choose'), mixed = createNode('choose');
  players.config = { label: '点选玩家' };
  players.values.options = [{ $ref: 'player', id: 'sandbox-0' }, { $ref: 'player', id: 'sandbox-1' }];
  panels.config = { label: '点选格子' };
  panels.values.options = [{ $ref: 'panel', id: 'p0' }, { $ref: 'panel', id: 'p12' }];
  optional.config = { label: '可跳过地图选择', optional: true };
  optional.values.options = panels.values.options;
  mixed.config = { label: '混合选择' };
  mixed.values.options = ['普通选项', '另一个选项'];
  const nodes = [graph.nodes[0], players, panels, optional, mixed];
  graph.nodes.push(players, panels, optional, mixed);
  for (let i = 1; i < nodes.length; i++) graph.edges.push({ id: `fb136-${i}`, source: nodes[i - 1].id, sourcePort: 'next', target: nodes[i].id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'fb136-card', name: '地图点选测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.getByRole('combobox', { name: '编辑玩家', exact: true }).selectOption('sandbox-1');
  await page.getByRole('combobox', { name: '所在格子', exact: true }).selectOption('p0');
  await page.getByRole('button', { name: '应用局面', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const dock = page.locator('.board-action-dock');
  await expect(dock).toContainText('点选玩家');
  await expect(page.locator('.board-pawn[role="button"]')).toHaveCount(2);
  await expect(page.locator('.board-pawn[data-player="sandbox-1"]')).toHaveAttribute('data-position', 'p0');
  await expect(dock.locator('.action-options button')).toHaveCount(0);
  await expect(page.locator('.board-pawn[data-player="sandbox-2"]')).not.toHaveAttribute('role', 'button');
  mkdirSync('.cache/screenshots/fb136', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/fb136/players.png' });
  await page.locator('.board-pawn[data-player="sandbox-1"]').click();
  await expect(dock).toContainText('点选格子');
  await expect(page.locator('.board-panel.choice')).toHaveCount(2);
  await expect(page.locator('.board-pawn[role="button"]')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.locator('.board-svg.game-board').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '.cache/screenshots/fb136/panels-phone-dark.png' });
  await page.locator('.board-panel[data-panel="p12"]').focus();
  await page.keyboard.press('Enter');
  await expect(dock).toContainText('可跳过地图选择');
  await dock.getByRole('button', { name: '不选择', exact: true }).click();
  await expect(dock).toContainText('混合选择');
  await expect(page.locator('.board-panel.choice')).toHaveCount(0);
  const mixedDialog = page.getByRole('dialog', { name: '混合选择', exact: true });
  await expect(mixedDialog).toBeVisible();
  await mixedDialog.getByRole('button', { name: '另一个选项', exact: true }).click();
  await mixedDialog.getByRole('button', { name: '确认选择', exact: true }).click();
  await expect(dock).not.toContainText('混合选择');
  await expect(page.getByLabel('对局日志，最新记录在前')).not.toContainText('已禁用');
});

// FB-147（真人 2026-12-21）：显示卡面时，对应的卡片实例是被生成的，就以虚线框显示（只改最外层边框）。
// 沙盒把手牌里那张草稿卡按「生成」实例放进手牌；其余手牌从牌堆抽出来——照旧实线。
// 真人拍板只盖手牌卡面：卡片选择弹窗与定义级预览（工坊实时预览等）不加虚线框。
test('generated card instances show a dashed border on the hand face (FB-147)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'fb147-card', name: '虚线框测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.hand-card.is-generated', { hasText: card.name }).first()).toHaveCSS('border-style', 'dashed');
  await expect(page.locator('.hand-card:not(.is-generated)').first()).toHaveCSS('border-style', 'solid');
});

test('extra turns stay visible and tint the active match in the sandbox', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const gain = { id: 'extra-gain', type: 'action:extraTurn', position: { x: 350, y: 80 }, config: {}, values: { target: { $ref: 'player', id: 'sandbox-0' }, count: 2 } };
  const end = { id: 'extra-end', type: 'action:endTurn', position: { x: 650, y: 80 }, config: {}, values: {} };
  const graph = {
    id: 'extra-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'extra-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, gain, end],
    edges: [
      { id: 'extra-e1', source: 'extra-entry', sourcePort: 'next', target: gain.id, targetPort: 'in', kind: 'exec' },
      { id: 'extra-e2', source: gain.id, sourcePort: 'next', target: end.id, targetPort: 'in', kind: 'exec' },
    ], inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'extra-turn-ui-card', name: '额外回合界面测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  const match = page.locator('.game-page');
  await expect(match.locator('.extra-turn-banner')).toHaveCount(0);
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(match).toHaveClass(/extra-turn-active/);
  await expect(match.locator('.extra-turn-banner')).toContainText('额外回合进行中');
  await expect(match.locator('.extra-turn-banner')).toContainText('待进行 ×1');
  await expect(match.locator('.player-extra-turn')).toContainText('待进行 ×1');
  expect(await match.locator('.board-area').evaluate(element => getComputedStyle(element).borderColor)).toBe('rgb(142, 107, 187)');
});





test('a card-scope record still resolves while the card is being played in the sandbox (FB-020)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「使用卡片时」读写卡片记录：出牌会先把卡片移出手牌，修复前这里会报「卡片实例已失效」并禁用这张卡。
  const write = { id: 'fb20-write', type: 'setVariable', position: { x: 420, y: 80 }, config: { variableId: 'fb20-var' }, values: { value: 1 } };
  const marker = { id: 'fb20-marker', type: 'action:setMarker', position: { x: 740, y: 80 }, config: {}, values: { value: '已记录' } };
  const graph = {
    id: 'fb20-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb20-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, write, marker],
    edges: [
      { id: 'fb20-e1', source: 'fb20-entry', sourcePort: 'next', target: write.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb20-e2', source: write.id, sourcePort: 'next', target: marker.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb20-card', name: '出牌记录测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [{ id: 'fb20-var', name: '出牌次数', type: { kind: 'number' }, scope: 'card', default: 0 }], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  // 图检查通过＝卡片记录变量在「使用卡片时」的图里被正确编译（不只是运行期兜底）。
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('使用了');
  await expect(log).not.toContainText('卡片实例已失效');
  await expect(log).not.toContainText('已禁用');
});

test('the sandbox card popup shows each card source zone (FB-025, FB-027)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 两个「玩家选择」串在一张卡上：先挑自己手牌（获取属性 → 手牌），再挑卡组顶（获取卡组顶）。
  // 前者选项是卡片对象引用，后者是牌堆顶的实例引用——都不该要求从手牌栏挑，并且要写明来源区域。
  const properties = { id: 'fb25-props', type: 'properties', position: { x: 380, y: 300 }, config: {}, values: {} };
  const deckTop = { id: 'fb25-decktop', type: 'kit:deckTop', position: { x: 380, y: 460 }, config: {}, values: { count: 3 } };
  const handChoice = { id: 'fb25-chooser', type: 'choose', position: { x: 720, y: 80 }, config: { label: '先挑一张手牌' }, values: {} };
  const deckChoice = { id: 'fb25-chooser2', type: 'choose', position: { x: 1040, y: 80 }, config: { label: '再挑一张卡组的牌' }, values: {} };
  const graph = {
    id: 'fb25-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb25-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} }, properties, deckTop, handChoice, deckChoice],
    edges: [
      { id: 'fb25-e1', source: 'fb25-entry', sourcePort: 'next', target: handChoice.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb25-e2', source: 'fb25-entry', sourcePort: 'self', target: properties.id, targetPort: 'object', kind: 'data' },
      { id: 'fb25-e3', source: properties.id, sourcePort: 'hand', target: handChoice.id, targetPort: 'options', kind: 'data' },
      { id: 'fb25-e4', source: handChoice.id, sourcePort: 'next', target: deckChoice.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb25-e5', source: deckTop.id, sourcePort: 'value', target: deckChoice.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb25-card', name: '手牌挑选测试', author: '', revision: 1, description: '使用时先从手牌里挑一张，再从卡组顶挑一张。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // 第一个弹窗：选项是手牌里的卡片，来源写「手牌」。
  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAccessibleName('先挑一张手牌');
  await expect(picker.locator('.hand-card')).not.toHaveCount(0);
  await expect(picker.locator('.card-choice-source').first()).toHaveText('来源 · 手牌');
  // 真人追加（不入库）：窗口里的说明改成这张卡自己的说明，不再是通用操作提示。
  await expect(picker.locator('.card-choice-hint')).toHaveText(card.description);
  await expect(picker.getByRole('button', { name: '确认选择' })).toBeDisabled();
  await picker.locator('.hand-card').first().click();
  await expect(picker.getByRole('button', { name: '确认选择' })).toBeEnabled();
  await picker.getByRole('button', { name: '确认选择' }).click();
  // 第二个弹窗：选项来自卡组顶，来源写「卡组」（真人举的例子）。
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAccessibleName('再挑一张卡组的牌');
  await expect(picker.locator('.hand-card')).toHaveCount(3);
  await expect(picker.locator('.card-choice-source')).toHaveText(['来源 · 卡组', '来源 · 卡组', '来源 · 卡组']);
  await picker.locator('.hand-card').first().click();
  await picker.getByRole('button', { name: '确认选择' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('使用了');
  await expect(log).not.toContainText('已禁用');
});

test('the deck confirmation shows blank Hyper cards as their own special card (FB-052)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「获取卡组顶 64 张」→「玩家选择」：整个公共牌堆都进弹窗，里面必然有牌堆里那两张空白 Hyper 卡。
  // 它们原来既没有卡面、也只写着一串实例 ID（真人报的是「h36」），现在要走内置「空白 Hyper 卡」那份合成定义。
  const deckTop = { id: 'fb52-decktop', type: 'kit:deckTop', position: { x: 380, y: 300 }, config: {}, values: { count: 64 } };
  const chooser = { id: 'fb52-chooser', type: 'choose', position: { x: 720, y: 300 }, config: { label: '挑一张卡组的牌' }, values: {} };
  const graph = {
    id: 'fb52-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb52-entry', type: 'entry', position: { x: 60, y: 300 }, config: {}, values: {} }, deckTop, chooser],
    edges: [
      { id: 'fb52-e1', source: 'fb52-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb52-e2', source: deckTop.id, sourcePort: 'value', target: chooser.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb52-card', name: '空白挑选测试', author: '', revision: 1, description: '把整个卡组摊开让你挑一张。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();

  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  // 空白 Hyper 那张走卡片弹窗（有卡面），名字带「空白 Hyper · 」前缀（措辞随 29acc43 的文本修改），跟角色的成品 Hyper 卡分得开。
  const blank = picker.locator('.hand-card.is-blank-hyper');
  await expect(blank.first()).toBeVisible();
  await expect(blank.first().locator('h3')).toHaveText('空白 Hyper · 目标恢复');
  await expect(blank.first().locator('.blank-hyper-badge')).toHaveText('空白 Hyper');
  await expect(blank.first().locator('.small-label')).toContainText('空白 Hyper · 增益');
  // 没有任何一项退化成实例 ID（这就是真人报的那条）。
  await expect(picker.locator('.hand-card h3', { hasText: /^h\d+$/ })).toHaveCount(0);
  // 长按空白卡面照样能开明细，里面写明它会变成什么。
  await blank.first().click({ button: 'right' });
  const details = page.locator('.content-details');
  await expect(details).toContainText('空白 Hyper 卡：抽到或用效果加入手牌时会变成「目标恢复」');
  await details.getByRole('button', { name: '关闭明细' }).click();
  // 选它、提交：弹窗收起来，这一选在引擎那边落得下去（进手换真 Hyper 的结算由单测钉，见 tests/engine.test.ts）。
  await blank.first().click();
  await picker.getByRole('button', { name: '确认选择' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  await expect(page.getByLabel('对局日志，最新记录在前')).toContainText('使用了');
  await expect(page.getByLabel('对局日志，最新记录在前')).not.toContainText('已禁用');
});

// DEV-67：新增的「获取弃牌堆顶 X 张」要在对局里真能用。这张卡先丢弃自己一张手牌，再把弃牌堆顶那张
// 摊给玩家挑——弹窗里那一项要有卡面、来源写「弃牌堆」，而不是退化成一串实例 ID（与 FB-027 同一条判定）。
test('the discard pile query lists the newest discarded card with its own zone (DEV-67)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const drop = { id: 'fb67-discard', type: 'action:discard', position: { x: 380, y: 80 }, config: {}, values: { count: 1 } };
  const pileTop = { id: 'fb67-pile', type: 'kit:discardTop', position: { x: 380, y: 460 }, config: {}, values: { count: 1 } };
  const chooser = { id: 'fb67-chooser', type: 'choose', position: { x: 720, y: 80 }, config: { label: '挑一张刚丢弃的牌' }, values: {} };
  const graph = {
    id: 'fb67-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'fb67-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} }, drop, pileTop, chooser],
    edges: [
      { id: 'fb67-e1', source: 'fb67-entry', sourcePort: 'next', target: drop.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb67-e2', source: 'fb67-entry', sourcePort: 'self', target: drop.id, targetPort: 'target', kind: 'data' },
      { id: 'fb67-e3', source: drop.id, sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb67-e4', source: pileTop.id, sourcePort: 'value', target: chooser.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'fb67-card', name: '弃牌堆挑选测试', author: '', revision: 1, description: '使用时丢弃一张手牌，再把刚丢弃的那张摊开给你认。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();

  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAccessibleName('挑一张刚丢弃的牌');
  // 弃牌堆顶只有刚丢弃那一张：有卡面、来源写弃牌堆，不是一串实例 ID。
  await expect(picker.locator('.hand-card')).toHaveCount(1);
  await expect(picker.locator('.card-choice-source')).toHaveText(['来源 · 弃牌堆']);
  await expect(picker.locator('.hand-card h3', { hasText: /^h\d+$/ })).toHaveCount(0);
  // 长按这张弃牌堆里的卡照样开明细（走的是同一份卡片定义通道）。
  await picker.locator('.hand-card').first().click({ button: 'right' });
  const details = page.locator('.content-details');
  await expect(details).toBeVisible();
  await details.getByRole('button', { name: '关闭明细' }).click();
  await picker.locator('.hand-card').first().click();
  await picker.getByRole('button', { name: '确认选择' }).click();
  await expect(page.locator('.card-choice')).toHaveCount(0);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('使用了');
  await expect(log).not.toContainText('已禁用');
});

test('the sandbox can arrange the deck and discard pile so deck-top effects are testable (FB-096)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 作者要测的就是「从卡组顶挑一张」这类节点。以前沙盒只能摆玩家那几项，牌堆顺序只能靠真实抽放撞；
  // 这条把 FB-096 新加的两堆编辑器走一遍，并且验到最后：摆到卡组顶的那一张，真的就是弹窗里排第一的那一张。
  const entry = { id: 'fb96-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} };
  const deckTop = { id: 'fb96-decktop', type: 'kit:deckTop', position: { x: 380, y: 220 }, config: {}, values: { count: 3 } };
  const chooser = { id: 'fb96-chooser', type: 'choose', position: { x: 720, y: 80 }, config: { label: '挑一张卡组的牌' }, values: {} };
  const graph = {
    id: 'fb96-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [entry, deckTop, chooser],
    edges: [
      { id: 'fb96-e1', source: 'fb96-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'fb96-e2', source: deckTop.id, sourcePort: 'value', target: chooser.id, targetPort: 'options', kind: 'data' },
    ],
    inputs: [], outputs: [],
  };
  const card = {
    kind: 'card', id: 'fb96-pile-card', name: '卡组顶编排测试', author: '', revision: 1,
    description: '使用时从卡组顶挑一张。', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] },
  };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();

  // Match the heading, not the cards: the deck can contain a card named “弃牌堆挑选测试”.
  // Matching all descendant text could select the deck again when opening the discard pile.
  const deckColumn = page.locator('.sandbox-pile').filter({ has: page.locator('summary', { hasText: /^卡组/ }) });
  const discardColumn = page.locator('.sandbox-pile').filter({ has: page.locator('summary', { hasText: /^弃牌堆/ }) });
  const handList = page.locator('.sandbox-hand-list').first();
  const picker = page.getByLabel('添加手牌');
  // FB-096 追加（dev 2026-11-23 18:27：「功能正常，但太占页面位置，将两者均改为可折叠展开的样式」）：
  // 两堆默认收起——标题那一行还写着「共 N 张」，堆里那几行得展开才看得见；
  // FB-123（真人 2026-11-30）：那两句「谁是堆顶」的小字收进了折叠行后面那颗问号，收起着也悬停得到，
  // 所以展开／收起这两态改用堆里的清单本身当证据。
  await expect(deckColumn.locator('summary'), '收起时标题那一行仍要数得清有多少张').toContainText('共');
  await expect(discardColumn.locator('summary')).toContainText('共');
  await expect(deckColumn.locator('summary .help-tip[title*="排在最上面的就是卡组顶"]'), 'FB-123：那两句「谁是堆顶」搬到了折叠行后的问号里，收起着也在场').toHaveCount(1);
  await expect(discardColumn.locator('summary .help-tip[title*="排在最上面的就是弃牌堆顶"]')).toHaveCount(1);
  await deckColumn.locator('summary').click();
  await expect(deckColumn).toHaveAttribute('open', '');
  await discardColumn.locator('summary').click();
  await expect(discardColumn).toHaveAttribute('open', '');
  // 实拍两张（都由这条用例现截）：收起那一档要看得到「这一栏现在多省地方」，展开那一档要看得到堆里的行。
  await deckColumn.locator('summary').click();
  await expect(deckColumn).not.toHaveAttribute('open', '');
  await discardColumn.locator('summary').click();
  await expect(discardColumn).not.toHaveAttribute('open', '');
  await page.locator('.sandbox-setup').screenshot({ path: '.cache/screenshots/fb096/piles-collapsed.png' });
  await deckColumn.locator('summary').click();
  await expect(deckColumn).toHaveAttribute('open', '');
  await discardColumn.locator('summary').click();
  await expect(discardColumn).toHaveAttribute('open', '');
  await page.locator('.sandbox-setup').screenshot({ path: '.cache/screenshots/fb096/piles-expanded.png' });
  // 挑一张不是本作的那张卡当道具，名字从窗口行里读出来，后面每一步都拿它对答案
  // （DEV-188：那颗下拉换成了触发按钮＋通用作品选择窗口，单选点中即生效）。
  await picker.click();
  const propDialog = page.getByRole('dialog', { name: '添加手牌', exact: true });
  await expect(propDialog).toBeVisible();
  const propRow = propDialog.locator('.work-picker-row-choice').filter({ hasNot: page.locator('strong', { hasText: card.name }) }).first();
  // 名字先读出来再点——窗口一点就关，行跟着就不在文档里了。
  const prop = (await propRow.locator('strong').innerText()).trim();
  await propRow.click();
  await expect(propDialog).toHaveCount(0);
  expect(prop.length, '道具卡的名字要读得出来').toBeTruthy();
  expect(prop).not.toBe(card.name);

  // ① 放进卡组顶：那一列第一行就是它，计数也跟着涨。
  const deckCount = deckColumn.locator('summary small');
  const before = await deckColumn.locator('li').count();
  await page.getByRole('button', { name: '放进卡组顶' }).click();
  await expect(deckColumn.locator('li').first()).toContainText(prop);
  await expect(deckColumn.locator('li')).toHaveCount(before + 1);
  await expect(deckCount).toHaveText(`共 ${before + 1} 张`);
  // ② 放进弃牌堆顶：弃牌堆那一列最上面那张就是最后丢弃的那张（引擎的 discardTop 从尾部取）。
  await page.getByRole('button', { name: '放进弃牌堆顶' }).click();
  await expect(discardColumn.locator('li').first()).toContainText(prop);
  // ③ 弃牌堆里移除：这一列回到空。
  await discardColumn.locator('li').first().getByRole('button', { name: '移除' }).click();
  await expect(discardColumn.locator('li')).toHaveCount(0);
  await expect(discardColumn.getByText('这一堆现在是空的。')).toBeVisible();
  // ④ 卡组顶移给「编辑玩家」那一席的手牌（那一栏默认就是第一位）：手牌出现它，卡组少一张且顶换成了下一张。
  await deckColumn.locator('li').first().getByRole('button', { name: '移到手牌' }).click();
  await expect(handList).toContainText(prop);
  await expect(deckColumn.locator('li')).toHaveCount(before);
  await expect(deckColumn.locator('li').first()).not.toContainText(prop);
  // ⑤ 再摆一次顶，然后「应用局面」进对局：使用时那个「挑一张卡组的牌」弹窗排第一的就是它。
  //    这一趟先把卡组那一列收回去——放进去的那一张在收起着的堆里等于没反馈，所以放进去要自己展开。
  await deckColumn.locator('summary').click();
  await expect(deckColumn.locator('li').first()).toBeHidden();
  await page.getByRole('button', { name: '放进卡组顶' }).click();
  await expect(deckColumn.locator('li').first(), '放进去的那一堆要自己展开').toBeVisible();
  await expect(deckColumn.locator('li').first()).toContainText(prop);
  await page.getByRole('button', { name: '应用局面' }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const picker2 = page.locator('.card-choice');
  await expect(picker2).toBeVisible();
  await expect(picker2.locator('.hand-card').first()).toContainText(prop);
  await expect(picker2.locator('.card-choice-source').first()).toHaveText('来源 · 卡组');
});


test('the sandbox error log entry jumps back to the failing node in the editor (FB-026)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「玩家选择」的选项列表为空 → 使用这张卡时引擎报「没有可选择的目标」，错误落在玩家选择节点上。
  const chooser = { id: 'fb26-chooser', type: 'choose', position: { x: 420, y: 80 }, config: { label: '选一张' }, values: { options: [] } };
  const graph = { id: 'fb26-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay', nodes: [{ id: 'fb26-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, chooser], edges: [{ id: 'fb26-edge', source: 'fb26-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' }], inputs: [], outputs: [] };
  const card = { kind: 'card', id: 'fb26-card', name: '沙盒定位测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // 待机出卡：打出这张卡触发效果错误（牌堆里也可能摸到同名卡，取第一张）。
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('没有可选择的目标');
  await page.getByRole('button', { name: '查看出错节点' }).click();
  // 返回编辑：自动切到效果节点页并选中出错的「玩家选择」节点。
  await expect(page.getByLabel('能力节点编辑器')).toBeVisible();
  const traced = page.locator('.effect-node.traced');
  await expect(traced).toHaveCount(1);
  await expect(traced).toContainText('玩家选择');
  await expect(page.getByRole('status')).toContainText('fb26-chooser');
});

test('the optional 玩家选择 can be completed without picking anything (可选)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「可选」的玩家选择：操作坞在两个文本选项之外多一枚「不选择」。
  // 跳过 → 走「未选择」出口、再接回「然后」；「已选择」不跑；日志里留一条「没有选择任何选项」。
  const chooser = { id: 'opt-chooser', type: 'choose', position: { x: 420, y: 80 }, config: { label: '挑一个', optional: true }, values: { options: ['甲', '乙'] } };
  const picked = { id: 'opt-picked', type: 'action:log', position: { x: 760, y: 20 }, config: {}, values: { text: '走了已选择' } };
  const skipped = { id: 'opt-skipped', type: 'action:log', position: { x: 760, y: 140 }, config: {}, values: { text: '走了未选择' } };
  const after = { id: 'opt-after', type: 'action:log', position: { x: 1080, y: 80 }, config: {}, values: { text: '然后走到' } };
  const graph = {
    id: 'opt-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'opt-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, chooser, picked, skipped, after],
    edges: [
      { id: 'opt-e1', source: 'opt-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'opt-e2', source: chooser.id, sourcePort: 'chosen', target: picked.id, targetPort: 'in', kind: 'exec' },
      { id: 'opt-e3', source: chooser.id, sourcePort: 'skipped', target: skipped.id, targetPort: 'in', kind: 'exec' },
      { id: 'opt-e4', source: chooser.id, sourcePort: 'next', target: after.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'opt-card', name: '可选选择测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // 弹窗列出两个选项，外加一枚「不选择」。
  const optionalDialog = page.getByRole('dialog', { name: '挑一个', exact: true });
  await expect(optionalDialog.getByRole('button', { name: '甲', exact: true })).toBeVisible();
  await expect(optionalDialog.getByRole('button', { name: '乙', exact: true })).toBeVisible();
  await expect(optionalDialog.getByRole('button', { name: '不选择', exact: true })).toBeVisible();
  await optionalDialog.getByRole('button', { name: '不选择', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('走了未选择');
  await expect(log).toContainText('然后走到');
  await expect(log).not.toContainText('走了已选择');
  await expect(log).toContainText('没有选择任何选项');
});

// FB-149：「玩家选择（多选）」在对局里走多选弹窗（不是操作坞小窗口）——点选切换、个数提示实时走、
// 下限 0 时给「不选择」；按 [下限, 上限] 放行「确认选择」，确认后走「然后」。
test('the 玩家选择（多选）opens the multi-select popup and confirms a list (FB-149)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const chooser = { id: 'cm-chooser', type: 'chooseMany', position: { x: 420, y: 80 }, config: { label: '挑几个' }, values: { options: ['甲', '乙', '丙'], min: 0 } };
  const after = { id: 'cm-after', type: 'action:log', position: { x: 760, y: 80 }, config: {}, values: { text: '多选完成' } };
  const graph = {
    id: 'cm-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'cm-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, chooser, after],
    edges: [
      { id: 'cm-e1', source: 'cm-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'cm-e2', source: chooser.id, sourcePort: 'next', target: after.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'cm-card', name: '多选沙盒测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // 多选弹窗（模态）打开：标题、个数提示、三个选项、下限 0 时的「不选择」。
  const dialog = page.locator('.card-choice');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('h2')).toHaveText('挑几个');
  await expect(dialog.getByText('已选 0 项，需选 0–3 项')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '甲', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '乙', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '丙', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '不选择', exact: true })).toBeVisible();
  // 点选切换：甲 → 1 项；乙 → 2 项；再点甲 → 1 项。
  await dialog.getByRole('button', { name: '甲', exact: true }).click();
  await expect(dialog.getByText('已选 1 项，需选 0–3 项')).toBeVisible();
  await dialog.getByRole('button', { name: '乙', exact: true }).click();
  await expect(dialog.getByText('已选 2 项，需选 0–3 项')).toBeVisible();
  await dialog.getByRole('button', { name: '甲', exact: true }).click();
  await expect(dialog.getByText('已选 1 项，需选 0–3 项')).toBeVisible();
  // 确认：走「然后」（多选完成日志）。
  await dialog.getByRole('button', { name: '确认选择', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('多选完成');
});

test('the optional 玩家选择 also skips from the card popup (可选)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 选项全是卡片（获取属性 → 手牌）→ 卡片专用弹窗；弹窗里「确认选择」之外多一枚「不选择」，
  // 点它照样完成这次选择（走「未选择」出口）。
  const properties = { id: 'opt2-props', type: 'properties', position: { x: 380, y: 300 }, config: {}, values: {} };
  const chooser = { id: 'opt2-chooser', type: 'choose', position: { x: 720, y: 80 }, config: { label: '挑一张手牌', optional: true }, values: {} };
  const picked = { id: 'opt2-picked', type: 'action:log', position: { x: 1040, y: 20 }, config: {}, values: { text: '走了已选择' } };
  const skipped = { id: 'opt2-skipped', type: 'action:log', position: { x: 1040, y: 140 }, config: {}, values: { text: '走了未选择' } };
  const graph = {
    id: 'opt2-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'opt2-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} }, properties, chooser, picked, skipped],
    edges: [
      { id: 'opt2-e1', source: 'opt2-entry', sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'opt2-e2', source: 'opt2-entry', sourcePort: 'self', target: properties.id, targetPort: 'object', kind: 'data' },
      { id: 'opt2-e3', source: properties.id, sourcePort: 'hand', target: chooser.id, targetPort: 'options', kind: 'data' },
      { id: 'opt2-e4', source: chooser.id, sourcePort: 'chosen', target: picked.id, targetPort: 'in', kind: 'exec' },
      { id: 'opt2-e5', source: chooser.id, sourcePort: 'skipped', target: skipped.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'opt2-card', name: '可选弹窗测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: '不选择', exact: true })).toBeEnabled();
  await picker.getByRole('button', { name: '不选择', exact: true }).click();
  await expect(picker).toHaveCount(0);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('走了未选择');
  await expect(log).not.toContainText('走了已选择');
});

test('the 展示列表 waits in the action dock and finishes on 确认, defaulting to the effect holder when 玩家 is not connected (展示列表)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 「展示列表」：操作坞只列选项内容（点不动），另给一枚「确认」——按下才走「然后」。
  // DEV-212（真人 2026-12-16）：「玩家」端口不接（可选）——默认由效果拥有者（沙盒里就是本机这位）
  // 来看并按「确认」；图检查也不该再按「缺少输入：玩家」点名。
  const list = { id: 'dl-node', type: 'displayList', position: { x: 420, y: 80 }, config: { label: '看看' }, values: { options: ['甲', '乙'] } };
  const after = { id: 'dl-after', type: 'action:log', position: { x: 760, y: 80 }, config: {}, values: { text: '确认后走到' } };
  const graph = {
    id: 'dl-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'dl-entry', type: 'entry', position: { x: 80, y: 80 }, config: {}, values: {} }, list, after],
    edges: [
      { id: 'dl-e1', source: 'dl-entry', sourcePort: 'next', target: list.id, targetPort: 'in', kind: 'exec' },
      { id: 'dl-e3', source: list.id, sourcePort: 'next', target: after.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'dl-card', name: '展示列表测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  // 弹窗列出两个选项的内容（点不动），外加一枚「确认」。
  const listDialog = page.getByRole('dialog', { name: '看看', exact: true });
  await expect(listDialog.locator('.card-choice-item button', { hasText: /^甲$/ })).toBeDisabled();
  await expect(listDialog.locator('.card-choice-item button', { hasText: /^乙$/ })).toBeDisabled();
  await expect(listDialog.getByRole('button', { name: '确认', exact: true })).toBeEnabled();
  await listDialog.getByRole('button', { name: '确认', exact: true }).click();
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('确认后走到');
  await expect(log).toContainText('确认了展示列表');
});

test('the 展示列表 also confirms from the card popup (展示列表)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 选项全是卡片（获取属性 → 手牌）→ 卡片弹窗照旧弹出，但只读：卡面点不动、没有「确认选择」，只留一枚「确认」。
  const properties = { id: 'dl2-props', type: 'properties', position: { x: 380, y: 300 }, config: {}, values: {} };
  const list = { id: 'dl2-node', type: 'displayList', position: { x: 720, y: 80 }, config: { label: '看看这叠牌' }, values: {} };
  const after = { id: 'dl2-after', type: 'action:log', position: { x: 1040, y: 80 }, config: {}, values: { text: '确认后走到' } };
  const graph = {
    id: 'dl2-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay',
    nodes: [{ id: 'dl2-entry', type: 'entry', position: { x: 60, y: 80 }, config: {}, values: {} }, properties, list, after],
    edges: [
      { id: 'dl2-e1', source: 'dl2-entry', sourcePort: 'next', target: list.id, targetPort: 'in', kind: 'exec' },
      { id: 'dl2-e2', source: 'dl2-entry', sourcePort: 'self', target: properties.id, targetPort: 'object', kind: 'data' },
      { id: 'dl2-e3', source: properties.id, sourcePort: 'hand', target: list.id, targetPort: 'options', kind: 'data' },
      { id: 'dl2-e4', source: 'dl2-entry', sourcePort: 'self', target: list.id, targetPort: 'target', kind: 'data' },
      { id: 'dl2-e5', source: list.id, sourcePort: 'next', target: after.id, targetPort: 'in', kind: 'exec' },
    ],
    inputs: [], outputs: [],
  };
  const card = { kind: 'card', id: 'dl2-card', name: '展示列表弹窗测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const picker = page.locator('.card-choice');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: '确认选择', exact: true })).toHaveCount(0);
  await expect(picker.getByRole('button', { name: '确认', exact: true })).toBeEnabled();
  await picker.getByRole('button', { name: '确认', exact: true }).click();
  await expect(picker).toHaveCount(0);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('确认后走到');
  await expect(log).toContainText('确认了展示列表');
});

test('a draft can be inspected and played in an adjustable sandbox', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('沙盒恢复测试');
  const preview = page.getByRole('complementary', { name: '对局卡面预览' });
  await expect(preview.locator('.hand-card')).toContainText('沙盒恢复测试');
  await page.getByLabel('使用费用（星星）').fill('7');
  await page.getByLabel('作者说明').fill('预览实时更新');
  await expect(preview.locator('.hand-card')).toContainText('✦ 7');
  await expect(preview.locator('.hand-card')).toContainText('预览实时更新');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.getByLabel('HP', { exact: true }).fill('2');
  await page.getByRole('button', { name: '应用局面', exact: true }).click();

  const matchingCards = page.locator('.hand-card').filter({ hasText: '沙盒恢复测试' });
  const card = matchingCards.first();
  const copies = await matchingCards.count();
  await card.hover();
  await page.mouse.down();
  const details = page.getByRole('dialog');
  await expect(details).toBeVisible();
  await page.mouse.up();
  // FB-068（真人 11-13 02:47）：这段文本默认折叠了，先确认它收着、再点开读（这条顺带钉住「默认不摊开」）。
  await expect(details.locator('.generated-effect')).toHaveCount(0);
  await details.getByRole('button', { name: '展开效果文本' }).click();
  await expect(details).toContainText('治疗（目标单位：效果拥有者；数值：1）');
  await details.getByRole('button', { name: '查看效果节点' }).click();
  await expect(details.locator('.react-flow').first()).toBeVisible();
  await details.getByRole('button', { name: '关闭明细' }).click();
  await expect(card).toBeVisible();
  await expect(page.locator('.player-stats').first()).toContainText('2/5');
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.player-stats').first()).toContainText('2/5');
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(page.locator('.player-stats').first()).toContainText('3/5');
  await expect(matchingCards).toHaveCount(copies - 1);
  const log = page.getByLabel('对局日志，最新记录在前');
  await expect(log).toContainText('恢复了 1 HP');
  const used = log.getByRole('button', { name: '沙盒恢复测试', exact: true });
  await expect(used.locator('..')).toContainText('使用了');
  await used.click();
  // 从日志条目点开的是另一件作品的明细，文本段照样默认折叠（FB-068），先展开再读。
  await details.getByRole('button', { name: '展开效果文本' }).click();
  await expect(details).toContainText('治疗（目标单位：效果拥有者；数值：1）');
  await details.getByRole('button', { name: '关闭明细' }).click();

  const board = page.locator('.game-board');
  const focused = await board.getAttribute('viewBox');
  // DEV-169（真人 2026-12-09）：缩放从「放大／缩小」两颗按钮换成滑条——把倍率推到 2 倍，视野跟着变。
  const zoomSlider = page.locator('.board-camera .zoom-slider input[type="range"]');
  await zoomSlider.fill('2');
  await expect(board).not.toHaveAttribute('viewBox', focused!);
  // FB-086（真人 2026-11-20 15:03：「选择“全图”时，镜头默认装下整个地图，且不能进行移动」）：
  // 「全图」不再是一次性取景，而是一颗会把镜头钉住的开关——点下去装下整张地图，此后拖不动、
  // 滚轮缩放也不动（滑条当场变灰，DEV-169 起那两根缩放按钮换成了它），直到再点一次或点「当前玩家」。
  const overview = page.getByRole('button', { name: '全图', exact: true });
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  const full = await board.getAttribute('viewBox');
  await expect(zoomSlider).toBeDisabled();
  await expect(zoomSlider).toHaveValue('1');
  const rect = (await board.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 + 50, rect.y + rect.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect(board).toHaveAttribute('viewBox', full!);
  await page.mouse.wheel(0, -240);
  await expect(board).toHaveAttribute('viewBox', full!);
  await expect(details).toHaveCount(0);
  // 退出这颗开关：滑条恢复可用，并且**保留进全图之前调好的 2 倍**（真人 2026-12-09：「切回玩家
  // 镜头后要保留之前的放大倍率」）——不是 1 倍整盘；退出之后仍能自己取景（回到当前玩家那一段由
  // tests/e2e/presentation.spec.ts 的 FB-086 那条按镜头落点钉死）。
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  await expect(zoomSlider).toBeEnabled();
  await expect(zoomSlider).toHaveValue('2');
  await expect(board).not.toHaveAttribute('viewBox', full!);
  await page.locator('.board-panel').first().click({ button: 'right' });
  await expect(details).toContainText('地图级事件');
  await details.getByRole('button', { name: '关闭明细' }).click();
  await page.locator('.player-status').first().click({ button: 'right' });
  await expect(details).toContainText('HP 5');
});

test('unsaved character and map drafts open in the shared sandbox', async ({ page }) => {
  await page.goto('/');
  const workshop = page.getByRole('button', { name: '内容工坊', exact: true });
  await workshop.click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称').fill('自制战斗对手');
  await expect(page.getByRole('spinbutton', { name: '手牌上限', exact: true })).toHaveValue('3');
  // DEV-287（真人 2026-12-30）：手卡上限与用卡次数在编辑器里也可以填 0（0＝回合结束全部弃牌／待机不出卡），字段下限不再是 1。
  await expect(page.getByRole('spinbutton', { name: '手牌上限', exact: true })).toHaveAttribute('min', '0');
  await expect(page.getByRole('spinbutton', { name: '可用卡片次数', exact: true })).toHaveAttribute('min', '0');
  await page.getByLabel('角色用途').selectOption('wild');
  const attack = page.getByRole('spinbutton', { name: '攻击', exact: true });
  const positiveAttack = page.getByRole('checkbox', { name: '攻击∞' });
  const negativeAttack = page.getByRole('checkbox', { name: '攻击−∞' });
  await positiveAttack.check();
  await expect(attack).toBeDisabled();
  await negativeAttack.check();
  await expect(positiveAttack).not.toBeChecked();
  await negativeAttack.uncheck();
  await expect(attack).toBeEnabled();
  await positiveAttack.check();
  await page.getByRole('checkbox', { name: '闪避−∞' }).check();
  await expect(page.getByRole('complementary', { name: '角色卡面预览' })).toContainText('自制战斗对手');
  await expect(page.getByRole('complementary', { name: '角色卡面预览' })).toContainText('ATK ∞');
  await expect(page.getByRole('complementary', { name: '角色卡面预览' })).toContainText('EVD −∞');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.battle-window')).toContainText('自制战斗对手');
  await page.locator('.battle-window').getByRole('button', { name: '自制战斗对手' }).click();
  await expect(page.getByRole('dialog').locator('.character-card')).toContainText('自制战斗对手');
  await page.getByRole('button', { name: '关闭明细' }).click();
  await page.locator('.sandbox-header').getByRole('button', { name: '返回编辑', exact: true }).click();
  await expect(page.getByLabel('作品名称')).toHaveValue('自制战斗对手');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  await page.getByRole('button', { name: '地图设置', exact: true }).click();
  await page.getByLabel('作品名称').fill('自制沙盒棋盘');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.game-board')).toHaveAttribute('aria-label', '自制沙盒棋盘棋盘');
  await page.getByLabel('席位数').selectOption('8');
  await page.getByRole('button', { name: '应用局面', exact: true }).click();
  await expect(page.locator('.player-status')).toHaveCount(8);
});
// FB-107（真人 2026-11-25 01:17：「目前貌似只有在对局中（包括沙盒），页面整体的背景会比其他界面略微发黄。
// 改为统一的颜色」；同日 10:47 返工：「只有最后的背景变白了，整体绝大多数部分还是很黄」）。
// 第一版只把外壳那一层收成一条（`.app-shell` 两边都已经是 rgb(250,251,252)），可这一屏眼睛看到的根本不是外壳：
// 64×36 网格逐像素采样实测对局页——`details.panel` 的 #fffdf8 占 44%、侧栏 #f1f1e9 占 15%、
// 棋盘外圈 `.board-stage` 的 #f7f7ef 占 10%、表单控件的 #fffefb（--paper）占 6%，再加回合标签与行动栏，
// 约八成仍是暖档。所以这条走查量两层：
// ① 几处主要表面（外壳 / 侧栏 / 面板 / 表单控件）在**对局页与其他页必须是同一个值**；
// ② 整屏按像素采样（跳过卡面、棋盘、演出这类「实物内容」，它们本来就该带颜色，见 FB-010／FB-109），
//    算出「近白又偏暖」的表面占比——对局页必须低到与其他界面同一档（改前实测约 80%）。
// 顺带钉住深色主题：这次只动浅色那一条，深色里对局页的表面照旧是纯色深灰，不能被浅色调子带白。
test('the match page surfaces read the same colours as everywhere else (FB-107)', async ({ page }) => {
  const isWarmNearWhite = (color: string) => {
    const parts = color.match(/rgba?\((\d+), (\d+), (\d+)/);
    if (!parts) return false;
    const [, r, g, b] = parts.map(Number);
    return r >= 235 && g >= 235 && b >= 220 && r >= b + 3;
  };
  const chrome = () => page.evaluate(() => {
    const bg = (selector: string) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).backgroundColor : '(这一屏没有这一处)';
    };
    return {
      shell: bg('.app-shell'),
      sidebar: bg('.sidebar'),
      panel: bg('.panel'),
      select: bg('select'),
      stage: bg('.board-stage'),
      turnLabel: bg('.turn-label'),
    };
  });
  // 采样器：每格从最上层元素往上找到第一层不透明底色；落在实物内容上的样本丢掉，不进分母。
  const sample = () => page.evaluate(() => {
    const content = ':is(.card-art,.hand-card,.preview-card,.cue-card-face,.work-card-art,.board-svg,.token,.battle-character,.card-face,.map-import-preview,.token-art)';
    const warmOf = (color: string) => {
      const parts = color.match(/rgba?\((\d+), (\d+), (\d+)/);
      if (!parts) return false;
      const r = Number(parts[1]), g = Number(parts[2]), b = Number(parts[3]);
      return r >= 235 && g >= 235 && b >= 220 && r >= b + 3;
    };
    const W = window.innerWidth, H = window.innerHeight, rows = 36, cols = 64;
    const tally = new Map<string, number>();
    let warm = 0, surfaces = 0;
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const start = document.elementFromPoint(Math.round(((col + 0.5) / cols) * W), Math.round(((row + 0.5) / rows) * H));
      let color = '';
      for (let node: Element | null = start; node; node = node.parentElement) {
        if (node.matches(content)) { color = ''; break; }
        const bg = getComputedStyle(node).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { color = bg; break; }
      }
      if (!color) continue;
      surfaces += 1;
      tally.set(color, (tally.get(color) ?? 0) + 1);
      if (warmOf(color)) warm += 1;
    }
    const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    return { warmShare: surfaces ? warm / surfaces : 1, dominant: ranked[0]?.[0] ?? '' };
  });

  await page.goto('/');
  const homeChrome = await chrome();
  const homeSample = await sample();
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await expect(page.locator('.work-card').first()).toBeVisible();
  const workChrome = await chrome();
  const workSample = await sample();
  expect(workChrome.shell, '工坊页外壳与概览页不一致').toBe(homeChrome.shell);
  expect(workChrome.panel, '工坊页面板与概览页不一致').toBe(homeChrome.panel);

  // 进对局（工坊沙盒）。
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  await page.getByRole('heading', { name: '攻击提升', exact: true }).first().click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.game-page'), '没进对局沙盒').toBeVisible();
  await page.waitForTimeout(400);
  const matchChrome = await chrome();
  const matchSample = await sample();
  expect(matchChrome.shell, '对局页外壳与其他界面不一致').toBe(homeChrome.shell);
  expect(matchChrome.sidebar, `对局页侧栏 ${matchChrome.sidebar} 与其他界面 ${homeChrome.sidebar} 不一致`).toBe(homeChrome.sidebar);
  expect(matchChrome.panel, `对局页面板 ${matchChrome.panel} 与其他界面 ${homeChrome.panel} 不一致（改前这一处是 #fffdf8，占整屏四成多）`).toBe(homeChrome.panel);
  // 表单控件这一处只在有的页面上存在（概览页没有下拉），所以钉「与本页面板同一档白」——
  // 面板那条已经与其他界面比过，等于这一处也落在同一档。
  expect(matchChrome.select, `对局页表单控件底色 ${matchChrome.select} 与本页面板 ${matchChrome.panel} 不是同一档`).toBe(matchChrome.panel);
  expect(isWarmNearWhite(matchChrome.stage), `棋盘外圈底色 ${matchChrome.stage} 仍是偏暖的近白`).toBe(false);
  expect(isWarmNearWhite(matchChrome.turnLabel), `回合标签底色 ${matchChrome.turnLabel} 仍是偏暖的近白`).toBe(false);
  expect(isWarmNearWhite(matchSample.dominant), `对局页出现最多的那一格 ${matchSample.dominant} 是暖白`).toBe(false);
  expect(matchSample.warmShare, `对局页偏暖的近白表面占 ${Math.round(matchSample.warmShare * 100)}%（其他界面 ${Math.round(workSample.warmShare * 100)}%，改前约 80%）`)
    .toBeLessThanOrEqual(Math.max(workSample.warmShare, 0.05));

  // 真人 2026-11-25 11:29：「对局中的手卡部分的背景还是黄棕色，改为较淡的浅灰色」。
  // 这一排在首屏折叠线以下，上面那次采样根本没扫到它——先按元素判，再滚到底按像素重采一次。
  const hand = await page.evaluate(() => {
    const bg = (selector: string) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).backgroundColor : '(这一屏没有这一处)';
    };
    return { strip: bg('.board-stage .hand-section'), legend: bg('.board-stage .board-legend'), frame: bg('.board-area'), card: bg('.hand-card') };
  });
  expect(isWarmNearWhite(hand.strip), `手牌那一排的底色 ${hand.strip} 仍是偏暖的黄棕（真人点名的就是这一处）`).toBe(false);
  expect(isWarmNearWhite(hand.legend), `地图图例那一排的底色 ${hand.legend} 仍是偏暖的近白`).toBe(false);
  expect(isWarmNearWhite(hand.frame), `棋盘画框底色 ${hand.frame} 仍是偏暖的近白`).toBe(false);
  expect(hand.strip, '手牌那一排不该与面板同成一片白，要能看出是单独一档淡灰').not.toBe(matchChrome.panel);
  // 手牌卡片自己那一层**不参与**统一（FB-109 刚验收的六种种类色），只在下面那次整屏采样里被丢掉。
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(250);
  const bottomSample = await sample();
  expect(bottomSample.warmShare, `滚到底之后（含手牌那一排）对局页偏暖近白占 ${Math.round(bottomSample.warmShare * 100)}%，其他界面 ${Math.round(workSample.warmShare * 100)}%`)
    .toBeLessThanOrEqual(Math.max(workSample.warmShare, 0.05));
  await page.evaluate(() => window.scrollTo(0, 0));
  // 深色主题：对局页的表面不能被这次的浅色调子带白，仍与其他界面同样是深灰。
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(200);
  const darkMatch = await chrome();
  await page.goto('/');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(200);
  const darkHome = await chrome();
  expect(darkMatch.shell, '深色主题下对局页外壳与其他页不一致').toBe(darkHome.shell);
  expect(darkMatch.panel, `深色主题下对局页面板 ${darkMatch.panel} 与其他页 ${darkHome.panel} 不一致`).toBe(darkHome.panel);
  expect(darkMatch.sidebar, '深色主题下对局页侧栏与其他页不一致').toBe(darkHome.sidebar);
  const darkPanel = darkMatch.panel.match(/rgba?\((\d+)/);
  expect(Number(darkPanel?.[1] ?? 255), `深色主题下对局页面板亮度 ${darkMatch.panel} 被浅色带白了`).toBeLessThan(120);
});

// FB-115（真人 2026-11-28 02:44：「现在调整动画速度的三个按钮虽然功能正常，但始终都是白色，看不出现在开的是什么设置」）。
// 根因不在那三颗按钮：FB-107 那组对局页冷调覆盖 `html:not([data-theme="dark"]) .app-shell:has(.game-page) .button.secondary`
// 权重 (0,5,1)，把 styles.css 里「游戏节奏」三档与那颗「全图」（各 (0,4,0)）、game-stage.css 里手牌那三档（(0,2,0)）
// 三条选中态一起压成白——改前本机 1440 读 computed：按下那颗「快」是 rgb(255,255,255) 配边框 rgb(226,229,233)，
// 与没按下的两颗一字不差，只剩字重 650 对 550（取证 .cache/fb115/probe-before.json）。
// 判据按他那句「看不出现在开着什么」来钉，三组一起（同一个根因、同一个改法）：
// ① 按下那颗的底色与描边都必须与没按下的不同，且不再是 FB-107 那档纯白；
// ② 没按下的仍是对局页那档白（冷调口径不能被这次带歪，那是 FB-107／FB-119 验过的）；
// ③ 按下那颗自己的文字对它那颗底色对比度 ≥4.5（FB-104 那条下限，不能只换个显眼色）；
// ④ 换一档之后那颗变色必须跟着 aria-pressed 走（不是固定某一颗天生是绿的）。
// 深色主题再走一遍：新加那条带 html:not([data-theme="dark"])，深色里仍靠 theme-dark 那三条分辨。
test('the pace, hand and camera toggles show which option is switched on (FB-115)', async ({ page }) => {
  const white = 'rgb(255, 255, 255)';
  const readGroup = (scope: string) => page.evaluate((selector: string) => [...document.querySelectorAll(selector)].map(node => {
    const style = getComputedStyle(node);
    return {
      name: (node.getAttribute('aria-label') ?? node.textContent ?? '').trim(),
      pressed: node.getAttribute('aria-pressed'),
      background: style.backgroundColor,
      colour: style.color,
      border: style.borderColor,
    };
  }), scope);
  const contrast = (colour: string, background: string) => {
    const channel = (value: number) => { const s = value / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const parse = (text: string) => (text.match(/rgba?\((\d+), (\d+), (\d+)/) ?? []).slice(1, 4).map(Number);
    const [r1, g1, b1] = parse(colour), [r2, g2, b2] = parse(background);
    const light = (r: number, g: number, b: number) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const l1 = light(r1, g1, b1), l2 = light(r2, g2, b2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  // 一组里恰好一颗按下；按下那颗与没按下的（或与对局页那档白底）比得出差别，且自己读得清。
  const judge = async (label: string, scope: string, unpressed: string) => {
    const buttons = (await readGroup(scope)).filter(button => button.pressed !== null);
    const picked = buttons.filter(button => button.pressed === 'true'), others = buttons.filter(button => button.pressed !== 'true');
    expect(picked.length, `${label}：应当恰好有一颗是按下态`).toBe(1);
    const on = picked[0], reference = others[0]?.background ?? unpressed;
    expect(on.background, `${label}：按下那颗「${on.name}」底色 ${on.background} 与没按下的一样，看不出现在开着什么`).not.toBe(reference);
    expect(on.border, `${label}：按下那颗「${on.name}」的描边与没按下的一样`).not.toBe(others[0]?.border ?? 'rgb(226, 229, 233)');
    expect(contrast(on.colour, on.background), `${label}：按下那颗「${on.name}」的文字 ${on.colour} 对自己底色 ${on.background} 对比度不足`).toBeGreaterThanOrEqual(4.5);
    for (const button of others) expect(button.background, `${label}：没按下的「${button.name}」被一起染色了`).toBe(unpressed);
    return on;
  };
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  await page.getByRole('heading', { name: '攻击提升', exact: true }).first().click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.game-page'), '没进对局沙盒').toBeVisible();
  await page.waitForTimeout(400);

  const paceBefore = await judge('动画速度三档', '.pace-toggle button[aria-pressed]', white);
  await judge('手牌那三档', '.hand-actions button[aria-pressed]', white);
  // 棋盘那颗「全图」按下去之前没有按下态可比，先按亮它再判一次。
  await page.getByRole('button', { name: '全图', exact: true }).click();
  await expect(page.getByRole('button', { name: '全图', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await judge('棋盘镜头那颗「全图」', '.board-camera button[aria-pressed]', white);

  // ④ 换一档：变色的那颗要跟着 aria-pressed 走。
  const nextPace = ['动画效果：快', '动画效果：慢', '动画效果：无'].find(name => name !== paceBefore.name)!;
  await page.getByRole('button', { name: nextPace, exact: true }).click();
  const paceAfter = await judge('动画速度三档（换档后）', '.pace-toggle button[aria-pressed]', white);
  expect(paceAfter.name, `切到「${nextPace}」之后，变色的那颗仍是「${paceAfter.name}」`).toBe(nextPace);

  // 深色主题：那条覆盖只写浅色，深色里仍靠 theme-dark.css 那三条分辨。
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(250);
  const dark = (await readGroup('.pace-toggle button[aria-pressed]'));
  const darkOn = dark.find(button => button.pressed === 'true')!, darkOff = dark.find(button => button.pressed !== 'true')!;
  expect(darkOn.background, '深色主题下按下那颗与没按下的是同一个色').not.toBe(darkOff.background);
  expect(contrast(darkOn.colour, darkOn.background), `深色主题下按下那颗的文字对比度不足（${darkOn.colour} / ${darkOn.background}）`).toBeGreaterThanOrEqual(4.5);
});

test('region configuration, private card preview, mobile adjustment and actual resolution', async ({ page, request }) => {
    const card = regionCard('sector', 0), { hostKey } = await (await request.get('/api/config')).json();
    const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '区域评估', definitions: [card] } });
    expect(saved.ok(), await saved.text()).toBe(true);
    await page.goto('/');
    await page.getByRole('button', { name: '内容工坊', exact: true }).click();
    await page.getByRole('heading', { name: card.name, exact: true }).click();
    await page.getByRole('button', { name: /效果节点/ }).click();
    await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
    await page.locator('.react-flow__node').filter({ hasText: '选定区域' }).first().click();
    await page.getByRole('button', { name: '设置区域形状', exact: true }).click();
    const config = page.getByRole('dialog', { name: '设置区域形状' });
    await config.getByLabel('区域形状', { exact: true }).selectOption('square');
    // 真人 2026-11-26：「目前区域形状窗口下方的保存和关闭只是能点的文本，应该改成正式的按钮」。这两颗以前是裸
    // `<button>`（弹窗里只有 `.region-modal button{margin}` 一条规则，全站那条 button 复位把它压成文本样子），
    // 现在走全站那档按钮类、并搬进「预览区域／选定区域」同一张 sticky 底部条 `.region-footer`。
    // 判据一次 evaluate 读完（两颗按钮各问一遍计算样式、再把面板滚上滚下，在这页大 DOM 上都是白送的时间）：
    // 有描边、底色不透明、够高、就在这块面板的可见范围内、各一颗、关闭在前保存在后、按钮类别分档正确。
    const footerLook = await config.locator('.region-config-panel').evaluate(el => {
        const panel = el.getBoundingClientRect();
        return Array.from(el.querySelectorAll('.region-footer button')).map(button => {
            const style = getComputedStyle(button), rect = button.getBoundingClientRect();
            return {
                name: button.textContent?.trim() ?? '', className: button.className,
                border: parseFloat(style.borderTopWidth), background: style.backgroundColor, height: rect.height,
                inside: rect.bottom <= panel.bottom + 1 && rect.top >= panel.top - 1 && rect.width > 0,
            };
        });
    });
    expect(footerLook.map(entry => entry.name)).toEqual(['关闭', '保存区域设置']);
    for (const entry of footerLook) {
      expect(entry.border, `${entry.name} 没有描边，还是文本样子`).toBeGreaterThanOrEqual(1);
      expect(entry.background, `${entry.name} 底色透明`).not.toBe('rgba(0, 0, 0, 0)');
      expect(entry.height, `${entry.name} 矮得不像按钮`).toBeGreaterThanOrEqual(34);
      expect(entry.inside, `${entry.name} 不在面板可见范围里`).toBe(true);
    }
    expect(footerLook[0]!.className, '关闭少了 secondary').toContain('button secondary');
    expect(footerLook[1]!.className, '保存少了 primary').toContain('button primary');
    await page.screenshot({path:'.cache/screenshots/regions/configuration-buttons.png'});
    await page.screenshot({path:'.cache/screenshots/regions/configuration.png'});
    await config.getByRole('button', { name: '保存区域设置' }).click();
    await expect(config).toHaveCount(0);
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();
    await config.getByLabel('区域形状',{exact:true}).selectOption('sector');await config.getByLabel('参照对象数量',{exact:true}).selectOption('2');await expect(config.getByLabel('允许现场旋转',{exact:true})).toBeDisabled();await config.getByRole('button',{name:'保存区域设置'}).click();
    await expect(page.getByLabel('终点／方向参照：对象类型',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();await config.getByLabel('区域形状',{exact:true}).selectOption('square');await config.getByLabel('参照对象数量',{exact:true}).selectOption('1');
    await config.getByRole('button',{name:'保存区域设置'}).click();
    const reference=page.getByLabel('参照原点：对象类型',{exact:true});await expect(reference).toHaveValue('unit');await expect(page.locator('.help-tip[title*="请连接单位对象"]')).toHaveCount(1);
    await reference.selectOption('panel');await page.getByLabel('参照原点',{exact:true}).fill('p0');await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
    // 真人 2026-11-26 新加的「排除基准玩家」：默认不勾＝不排除；勾上要能存进作品、重开还在。
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();
    await expect(config.getByLabel('排除基准玩家',{exact:true})).not.toBeChecked();
    await config.getByLabel('排除基准玩家',{exact:true}).check();
    await config.getByRole('button',{name:'保存区域设置'}).click();
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();
    await expect(config.getByLabel('排除基准玩家',{exact:true})).toBeChecked();
    await config.getByRole('button',{name:'关闭'}).click();
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();await config.getByLabel('参照对象数量',{exact:true}).selectOption('0');await expect(config.getByLabel('排除基准玩家',{exact:true})).toBeDisabled();await config.getByLabel('允许现场移动',{exact:true}).check();await config.getByRole('button',{name:'保存区域设置'}).click();
    // 0 参照没有基准可排：保存时这一条被收成 false（与那颗禁用勾同一个说法），所以存进作品的配置里它是关着的。
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();
    await expect(config.getByLabel('排除基准玩家',{exact:true})).not.toBeChecked();
    await config.getByRole('button',{name:'关闭'}).click();
    await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
    // 真人 2026-11-26：自定义形状从「逐点填坐标」改成画布上直接增／删／拖顶点。这一段走的就是那条新路径：
    // 拖顶点（吸附到 24 的网格）→ 点边上的圆点插入 → 撤销／重做 → 选中后按 Delete 删掉
    // → 双击空白处追加 → 拖原点十字改偏移 → 保存重开还在（浅色与纯深灰各拍一张）。
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();
    await config.getByLabel('区域形状',{exact:true}).selectOption('polygon');
    const canvas = config.locator('[data-shape-editor]');
    await expect(canvas).toBeVisible();
    const shapeView = await canvas.getAttribute('viewBox');
    expect(await canvas.evaluate(node => !node.dispatchEvent(new WheelEvent('wheel', { deltaY: 38.5, bubbles: true, cancelable: true })))).toBe(false);
    await expect(canvas).toHaveAttribute('viewBox', shapeView!);
    await expect(canvas.locator('[data-vertex]')).toHaveCount(4);
    const corner = canvas.locator('[data-vertex="0"]'), cornerBox = await corner.boundingBox();
    expect(cornerBox, '顶点手柄不在屏幕上').not.toBeNull();
    await page.mouse.move(cornerBox!.x+cornerBox!.width/2,cornerBox!.y+cornerBox!.height/2);
    await page.mouse.down();
    await page.mouse.move(cornerBox!.x+cornerBox!.width/2+40,cornerBox!.y+cornerBox!.height/2+40,{steps:4});
    await page.mouse.up();
    await expect(canvas.locator('[data-vertex]')).toHaveCount(4);
    await expect(config.locator('p.region-shape-readout')).toContainText('选中第 1 个');
    const draggedBox = await corner.boundingBox();
    expect(Math.abs(draggedBox!.x-cornerBox!.x)).toBeGreaterThan(6);
    // 默认吸附是开着的：落点必须正好在 24 的网格上（折叠的逐点输入区与画布双向同步，读的就是这一份）。
    await config.getByText('逐点输入坐标（与画布同步）',{exact:true}).click();
    const snapped = Number(await config.getByLabel('1 x',{exact:true}).inputValue());
    expect(Math.abs(snapped % 24)).toBe(0);
    await canvas.locator('[data-midpoint="0"]').click();
    await expect(canvas.locator('[data-vertex]')).toHaveCount(5);
    await config.getByRole('button',{name:'撤销',exact:true}).click();
    await expect(canvas.locator('[data-vertex]')).toHaveCount(4);
    await config.getByRole('button',{name:'重做',exact:true}).click();
    await expect(canvas.locator('[data-vertex]')).toHaveCount(5);
    // 点选那颗顶点（按点本身，不按整组的中心：组的中心会落到旁边的序号文字上）→ 读数写明选中了第几个，
    // 再用方向键微调一步（吸附开着＝一步 24）、按 Delete 删掉。
    await canvas.locator('[data-vertex="4"] .region-shape-node').click();
    await expect(config.locator('p.region-shape-readout')).toContainText('选中第 5 个');
    const nudged = Number(await config.getByLabel('5 x',{exact:true}).inputValue());
    await page.keyboard.press('ArrowRight');
    await expect(config.getByLabel('5 x',{exact:true})).toHaveValue(String(nudged + 24));
    await page.keyboard.press('Delete');
    await expect(canvas.locator('[data-vertex]')).toHaveCount(4);
    // 画布聚焦时按 Delete／方向键只归编辑器：节点图那侧的删除挂在 window 级快捷键上，
    // 早先一版没止住冒泡，一次 Delete 把整颗「选定区域」节点一起删了。
    await expect(page.locator('.react-flow__node').filter({ hasText: '选定区域' })).toHaveCount(1);
    // 双击空白处追加一个顶点（落点按当前吸附档位）。
    const canvasBox = await canvas.boundingBox(); expect(canvasBox).not.toBeNull();
    await page.mouse.dblclick(canvasBox!.x+canvasBox!.width*0.5, canvasBox!.y+canvasBox!.height*0.86);
    await expect(canvas.locator('[data-vertex]')).toHaveCount(5);
    // 拖原点十字＝改形状相对锚点的偏移：十字往左 24 单位，整份顶点坐标就往右 24 单位（形状在屏幕上不跳）。
    const beforeOrigin = Number(await config.getByLabel('1 x',{exact:true}).inputValue());
    const originBox = await canvas.locator('[data-origin]').boundingBox(); expect(originBox).not.toBeNull();
    await page.mouse.move(originBox!.x+originBox!.width/2,originBox!.y+originBox!.height/2);
    await page.mouse.down();
    await page.mouse.move(originBox!.x+originBox!.width/2-40,originBox!.y+originBox!.height/2,{steps:4});
    await page.mouse.up();
    await expect(config.getByLabel('1 x',{exact:true})).toHaveValue(String(beforeOrigin+24));
    await expect(canvas.locator('[data-vertex]')).toHaveCount(5);
    await page.screenshot({path:'.cache/screenshots/regions/shape-editor.png'});
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
    await page.screenshot({path:'.cache/screenshots/regions/shape-editor-dark.png'});
    await page.evaluate(()=>{delete document.documentElement.dataset.theme;});
    const savedX = await config.getByLabel('1 x',{exact:true}).inputValue();
    await config.getByRole('button',{name:'保存区域设置'}).click();
    await expect(config).toHaveCount(0);
    await page.getByRole('button',{name:'设置区域形状',exact:true}).click();
    await expect(canvas.locator('[data-vertex]')).toHaveCount(5);
    await config.getByText('逐点输入坐标（与画布同步）',{exact:true}).click();
    await expect(config.getByLabel('1 x',{exact:true})).toHaveValue(savedX);
    await config.getByRole('button',{name:'关闭'}).click();
    await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
    await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
    await page.locator('.hand-card').filter({ hasText: card.name }).first().click();
    await page.getByRole('button', { name: '预览区域', exact: true }).click();
    const preview = page.getByRole('dialog', { name: '预览区域', exact: true });
    await expect(preview.locator('.region-dialog-header .help-tip'), 'FB-123：这句试摆说明收在弹窗标题后的问号里').toHaveAttribute('title', /仅本人可见/);
    const previewClose=preview.getByRole('button',{name:'关闭',exact:true});
    await expect(previewClose).toHaveClass(/region-dialog-close/);await expect(previewClose).toHaveCount(1);await expect(preview.locator('.region-footer button')).toHaveCount(0);
    const closeStyle=await previewClose.evaluate(el=>{const s=getComputedStyle(el);return {border:parseFloat(s.borderTopWidth),background:s.backgroundColor,height:el.getBoundingClientRect().height};});expect(closeStyle.border).toBeGreaterThanOrEqual(1);expect(closeStyle.background).not.toBe('rgba(0, 0, 0, 0)');expect(closeStyle.height).toBeGreaterThanOrEqual(44);
    await preview.getByLabel('原点 X', { exact: true }).last().fill('500');
    await expect(preview.locator('.region-overlay path').first()).toHaveAttribute('transform', /translate\(500 /);
    // 真人 2026-11-25：预览窗口与手动调整期间不要让被选中的特效延迟出现——叠层必须挂 region-still
    // （CSS 里那两条一次性入场在这层被关掉），否则拖手柄时新命中的格子会排在指针后面。
    await expect(preview.locator('.region-overlay')).toHaveClass(/region-still/);
    const viewBoxBeforeDrag=await preview.locator('.board-svg').getAttribute('viewBox');
    const shapeBox=await preview.locator('.region-overlay path').first().boundingBox();expect(shapeBox).not.toBeNull();
    await page.mouse.move(shapeBox!.x+shapeBox!.width/2,shapeBox!.y+shapeBox!.height/2);await page.mouse.down();await page.mouse.move(shapeBox!.x+shapeBox!.width/2+30,shapeBox!.y+shapeBox!.height/2+10,{steps:4});await page.mouse.up();await expect(preview.getByLabel('原点 X',{exact:true}).last()).not.toHaveValue('500');await expect(preview.locator('.board-svg')).toHaveAttribute('viewBox',viewBoxBeforeDrag!);expect(Math.abs(Number(await preview.getByLabel('原点 Y',{exact:true}).last().inputValue())-380)).toBeLessThan(40);
    await page.screenshot({path:'.cache/screenshots/regions/preview.png'});
    await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
    await page.screenshot({path:'.cache/screenshots/regions/preview-dark.png'});
    await page.evaluate(()=>{delete document.documentElement.dataset.theme;});
    await page.setViewportSize({width:430,height:900});
    await preview.getByText('初始参数（仅试摆）',{exact:true}).click();
    const previewPanel=preview.locator('.region-selection-panel');await previewPanel.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await expect(previewClose).toBeInViewport({ratio:1});
    const closeBox=await previewClose.boundingBox(),panelBox=await previewPanel.boundingBox();expect(closeBox!.x).toBeGreaterThan(panelBox!.x+panelBox!.width/2);expect(closeBox!.y+closeBox!.height).toBeLessThan(panelBox!.y+90);
    await page.screenshot({path:'.cache/screenshots/regions/preview-close-mobile.png'});
    await previewClose.click();
    await expect(page.getByLabel('对局日志，最新记录在前')).not.toContainText('已确认区域');
    await page.setViewportSize({ width: 430, height: 900 });
    await page.getByRole('button', { name: '使用卡片', exact: true }).click();
    const selection = page.getByRole('dialog', { name: '选定区域', exact: true });
    await expect(selection).toBeVisible();
    await selection.getByLabel('原点 X', { exact: true }).fill('550');
    await expect(selection.locator('.region-overlay path').first()).toHaveAttribute('transform', /translate\(550 /);
    await selection.getByRole('button', { name: '重置', exact: true }).click();
    await expect(selection.getByLabel('原点 X', { exact: true })).toHaveValue('450');
    await expect(selection.getByRole('button',{name:'确认区域',exact:true})).toBeInViewport({ratio:1});
    await page.screenshot({path:'.cache/screenshots/regions/selection-mobile.png'});
    await selection.getByRole('button', { name: '确认区域', exact: true }).click();
    await expect(selection).toHaveCount(0);
    await expect(page.getByLabel('对局日志，最新记录在前')).toContainText('已确认区域');
    await expect(page.getByLabel('对局日志，最新记录在前')).not.toContainText('已禁用');
});


// 「卡片条件」（真人 2026-12-09）：对局沙盒走查——「使用卡片限制」接一张计算子图（这张卡的定义费用 ≥ 5 才满足），
// 满足的那张照常能打；不满足的那张卡面压暗（restricted），悬停写明是谁压的。
test('the card condition subgraph gates a hand card in the sandbox (card condition)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // 条件子图：「这张卡的定义费用 ≥ 5」——卡片实例 → 定义 → 费用 → 比较 → 如果分支两个返回。
  const condition = createGraph('function', '贵卡才行');
  const definition = createNode('property');
  definition.config = { object: 'card', property: 'definition' };
  const cost = createNode('property');
  cost.config = { object: 'cardDefinition', property: 'cost' };
  const compare = createNode('binary');
  compare.config = { operator: '>=' };
  compare.values = { right: 5 };
  const branch = createNode('if');
  const yes = createNode('return'); yes.values = { ok: true };
  const no = createNode('return'); no.values = { ok: false };
  condition.nodes.push(definition, cost, compare, branch, yes, no);
  condition.inputs = [{ id: 'card', label: '这张卡', type: t.object('card') }];
  condition.outputs = [{ id: 'ok', label: '满足', type: t.boolean }];
  condition.edges.push(
    { id: 'csc-card', source: condition.nodes[0].id, sourcePort: 'card', target: definition.id, targetPort: 'object', kind: 'data' },
    { id: 'csc-def', source: definition.id, sourcePort: 'value', target: cost.id, targetPort: 'object', kind: 'data' },
    { id: 'csc-cost', source: cost.id, sourcePort: 'value', target: compare.id, targetPort: 'left', kind: 'data' },
    { id: 'csc-test', source: compare.id, sourcePort: 'value', target: branch.id, targetPort: 'condition', kind: 'data' },
    { id: 'csc-exec', source: condition.nodes[0].id, sourcePort: 'next', target: branch.id, targetPort: 'in', kind: 'exec' },
    { id: 'csc-then', source: branch.id, sourcePort: 'then', target: yes.id, targetPort: 'in', kind: 'exec' },
    { id: 'csc-else', source: branch.id, sourcePort: 'else', target: no.id, targetPort: 'in', kind: 'exec' },
  );
  // 常驻图：「只能」＋接上这张条件子图（节点形式，与工坊里摆出来的同一份）。
  const passive = createGraph('passive', '常驻生效');
  const restrict = createNode('action:restrictCardUse', { x: 400, y: 60 });
  restrict.config = { mode: 'canOnly', cardType: 'all', hyper: 'all', costMin: -1, costMax: -1, levelMin: -1, levelMax: -1, tags: '', tagMode: 'any', conditionGraphId: condition.id };
  passive.nodes.push(restrict);
  passive.edges.push(
    { id: 'csc-run', source: passive.nodes[0].id, sourcePort: 'next', target: restrict.id, targetPort: 'in', kind: 'exec' },
    { id: 'csc-self', source: passive.nodes[0].id, sourcePort: 'self', target: restrict.id, targetPort: 'target', kind: 'data' },
  );
  const gift = { kind: 'card', id: 'cc-gift', name: '条件作', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
    effectGraph: { version: 2, graphs: [passive, condition], variables: [], records: [] } };
  const dear = { kind: 'card', id: 'cc-dear', name: '贵的卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 5, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } };
  const cheap = { kind: 'card', id: 'cc-cheap', name: '便宜的卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 2, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '卡片条件验收', definitions: [gift, dear, cheap] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: gift.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.graph-diagnostics')).toContainText('图检查通过');
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  const setup = page.locator('.sandbox-setup');
  // 把两张要验的卡加进 u0 的手牌，起始阶段切到「待机出卡」再应用。
  // DEV-188：「添加手牌」那颗下拉换成了触发按钮＋窗口：点开、点中那件、窗口自关。
  const addPicker = setup.locator('.sandbox-hand .work-picker-trigger');
  for (const item of [dear, cheap]) {
    await addPicker.click();
    const addDialog = page.getByRole('dialog', { name: '添加手牌', exact: true });
    await expect(addDialog).toBeVisible();
    await addDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: item.name }) }).click();
    await expect(addDialog).toHaveCount(0);
    await setup.getByRole('button', { name: '加入手牌', exact: true }).click();
  }
  await setup.locator('.sandbox-fields label', { hasText: '起始阶段' }).locator('select').selectOption('standby');
  await setup.getByRole('button', { name: '应用局面', exact: true }).click();
  const match = page.locator('.game-page');
  const dearCard = match.locator('.hand-card', { hasText: dear.name }).first();
  const cheapCard = match.locator('.hand-card', { hasText: cheap.name }).first();
  // 费用 5 ≥ 5 → 满足「只能」→ 照常能打；费用 2 → 不满足 → 压暗、悬停写明来源。
  await expect(dearCard).toHaveClass(/usable/);
  await expect(cheapCard).toHaveClass(/restricted/);
  await expect(cheapCard).toHaveAttribute('title', '被「条件作」限制，这张卡现在不能用');
  // 满足的那张真打出去：选中 → 使用卡片，日志写「使用了」。
  await dearCard.click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(page.getByLabel('对局日志，最新记录在前')).toContainText('使用了');
});

// DEV-245：礼物卡的主动效果——沙盒把礼物卡直接搁进手牌（不走抽牌）也能测到它附加的主动效果。
test('the attached actives of a gift card are available in the sandbox (DEV-245)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const active = { kind: 'active', id: 'sb-active', name: '沙盒主动', author: '', revision: 1, description: '', scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  const gift = { kind: 'card', id: 'sb-gift', name: '沙盒礼物', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], activeIds: ['sb-active'] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '沙盒主动效果验收', definitions: [active, gift] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: gift.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await expect(page.locator('.game-page')).toBeVisible();
  // 礼物卡在手牌栏里，它附加的主动效果也排在手牌栏里——沙盒直接搁进手牌就能测，不必先「获得」。
  // （沙盒的起步卡组本身含这张礼物卡，所以手上可能不止一张、主动效果也可能不止一颗；钉「有且可用」就够。）
  const activeCard = page.locator('.hand-cards > .active-card', { hasText: '沙盒主动' });
  await expect(activeCard.first()).toBeVisible();
  await expect(activeCard.first()).toHaveClass(/usable/);
  // 移动期间（掷骰前进）引擎会连续刷新；幂等重同步之后主动效果照常在手牌栏里，不会忽多忽少。
  await page.getByRole('button', { name: '掷骰前进' }).click();
  await expect(activeCard.first()).toBeVisible();
});

// DEV-173（真人 2026-12-09）：地图「背景图片」——作品只存链接，对局时按链接加载。
// 这条钉对局那一侧：沙盒棋盘画出与编辑器预览**同一层**（components/MapBackground.tsx）的背景，
// 几何同一条（shared/mapBackground.ts）——「对局内的显示与编辑期间相同」就落在这两处共用上。
test('the match board draws the map background image from its link (DEV-173)', async ({ page }) => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://bg.example/sandbox-bg.png', route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  await page.getByRole('button', { name: '地图设置', exact: true }).click();
  const urlInput = page.getByLabel('图片链接');
  await urlInput.fill('https://bg.example/sandbox-bg.png');
  await urlInput.press('Enter');
  // 编辑器里先看到背景（缺省＝单张、100%；这张探针图原始尺寸 1×1）。
  const editorLayer = page.locator('.map-workspace-svg image.map-background');
  await expect(editorLayer).toHaveAttribute('href', 'https://bg.example/sandbox-bg.png');
  await expect(editorLayer).toHaveAttribute('width', '1');
  // DEV-174：颜色蒙版也先在编辑器里勾上——对局里同一层照旧生效（勾上才出蒙版矩形）。
  await page.getByLabel('颜色蒙版').check();
  await expect(page.locator('.map-workspace-svg rect.map-background-tint')).toHaveCount(1);
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // 对局棋盘上同一张图、同一尺寸、同一层蒙版——两处是同一组件同一几何。
  const boardLayer = page.locator('.game-board image.map-background');
  await expect(boardLayer).toHaveAttribute('href', 'https://bg.example/sandbox-bg.png');
  await expect(boardLayer).toHaveAttribute('width', '1');
  await expect(page.locator('.game-board rect.map-background-tint')).toHaveCount(1);
  // DEV-176：对局棋盘上连线同样带晕圈（起手图 8 条路线＝8 圈）——与编辑器画布同一套样式。
  await expect(page.locator('.game-board .board-route-halo')).toHaveCount(8);
});

// FB-137（真人 2026-12-14「给全局效果增加场地特效」，DEV-192）：场地特效——整张地图的常驻氛围层。
// 这两条钉沙盒里的数据面：① 异种上限三类（只留最新获得的三类、按固定层序绘制）；② 同种合并成一帧、
// 按总层数变浓（封顶三档）；③ 全局作品的「持有期间的展示」被「场地特效」替换（侧栏小徽消失）。
// 画法与豁免闸门（节奏「无」也照画照转）由 verify:presentation 那边的实机面与人工复验兜。
test('FB-137 field effects cover the whole map and keep only the three newest kinds', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const kinds = ['rain', 'snow', 'fog', 'stars'] as const;
  const globals = kinds.map(kind => ({
    kind: 'global', id: `fb137-${kind}`, name: `场地 ${kind}`, author: '', revision: 1, description: '场地特效走查',
    stacking: 'cross', unit: 'turn', scripts: [],
    fieldFx: { kind, tone: kind === 'stars' ? 'seat' : kind === 'fog' ? 'white' : 'blue', source: 'image' },
    // rain 额外带一条存量「持有期间的展示」——替换之后它既不可编辑也不绘制（侧栏没有小徽）。
    ...(kind === 'rain' ? { display: { style: 'badge', source: 'image' } } : {}),
  }));
  const graph = createGraph('event', '给予场地', 'onPlay');
  const grants = kinds.map(kind => {
    const node = createNode('action:grantGlobal');
    node.values = { definition: { $ref: 'reserveDefinition', id: `fb137-${kind}` }, duration: 3, layers: 1 };
    return node;
  });
  const chain = [graph.nodes[0], ...grants];
  graph.nodes.push(...grants);
  for (let i = 1; i < chain.length; i++) graph.edges.push({ id: `fb137-e${i}`, source: chain[i - 1].id, sourcePort: 'next', target: chain[i].id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'fb137-card', name: '场地特效测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: 'FB-137', definitions: [...globals, card] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  // 工坊：全局作品那一节已经是「场地特效」，旧的「持有期间的展示」被替换掉。
  await page.getByRole('heading', { name: '场地 rain', exact: true }).click();
  await expect(page.locator('.field-fx-editor')).toHaveCount(1);
  await expect(page.locator('.field-fx-editor').locator('select').first()).toHaveValue('rain');
  // 旧的「持有期间的展示」那一节没了（场地节复用它的排版类名，所以拿 :not 把那份排他开）。
  await expect(page.locator('.display-effect-editor:not(.field-fx-editor)')).toHaveCount(0);
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  // 沙盒：打一次，按序给四类（rain 最早 → 该被上限挤掉）。
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const layer = page.locator('.field-fx-layer');
  await expect(layer).toHaveCount(1);
  // 异种上限三类：最新三类（stars／fog／snow）留在场上，最早的 rain 当场不画。
  await expect(layer.locator('.field-fx')).toHaveCount(3);
  // 三帧按固定层序绘制（雾在最底、星夜在最上），与获得顺序无关。
  await expect(layer.locator('.field-fx').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-field-fx-kind')))).resolves.toEqual(['fog', 'snow', 'stars']);
  await expect(layer.locator('[data-field-fx-kind="snow"]')).toHaveAttribute('data-field-fx-tone', 'blue');
  await expect(layer.locator('[data-field-fx-kind="rain"]')).toHaveCount(0);
  // 席位色解析为当前回合玩家（沙盒受检玩家是第 1 席）：stars 那帧的出口色就是它的席位色。
  const seatColor = await layer.locator('[data-field-fx-kind="stars"]').evaluate(node => getComputedStyle(node as Element).getPropertyValue('--field-fx-color').trim());
  expect(seatColor).toBe('#e98349');
  // 单份实例不增不减：雪那一帧就是基数那一档的粒子数（20 颗，见 shared/fieldFx.ts）。
  await expect(layer.locator('[data-field-fx-kind="snow"] .field-fx-particle')).toHaveCount(20);
  // 侧栏：全局行照旧列名称／层数／剩余时间，但小徽随替换消失（带存量 display 的 rain 也不再有）。
  const effects = page.locator('.map-active-effects');
  await expect(effects).not.toHaveAttribute('open');
  await effects.locator('summary').click();
  await expect(effects).toContainText('场地 stars');
  await expect(effects.locator('.map-active-list .status-effect-chip')).toHaveCount(0);
  mkdirSync('.cache/screenshots/fb137', { recursive: true });
  await page.locator('.board-area').screenshot({ path: '.cache/screenshots/fb137/board.png' });
});

test('FB-137 merges same-kind instances into one denser layer', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const storm = { kind: 'global', id: 'fb137-storm', name: '场地 暴雨', author: '', revision: 1, description: '同种合并走查', stacking: 'stack', unit: 'turn', scripts: [], fieldFx: { kind: 'rain', tone: 'blue', source: 'image' } };
  // 追记拍板（真人 2026-12-14「横幅文字的显示层级调低」）：顺带给一帧横幅，钉它的层级（格子下方、地图背景图片上方）。
  const banner = { kind: 'global', id: 'fb137-banner', name: '场地 横幅', author: '', revision: 1, description: '横幅层级走查', stacking: 'cross', unit: 'turn', scripts: [], fieldFx: { kind: 'iconBanner', tone: 'gold', source: 'text', text: '风暴将至' } };
  const graph = createGraph('event', '给予暴雨', 'onPlay');
  const grant = createNode('action:grantGlobal');
  grant.values = { definition: { $ref: 'reserveDefinition', id: storm.id }, duration: 3, layers: 3 };
  const bannerGrant = createNode('action:grantGlobal');
  bannerGrant.values = { definition: { $ref: 'reserveDefinition', id: banner.id }, duration: 3, layers: 1 };
  graph.nodes.push(grant, bannerGrant);
  graph.edges.push({ id: 'fb137-stack-e1', source: graph.nodes[0].id, sourcePort: 'next', target: grant.id, targetPort: 'in', kind: 'exec' });
  graph.edges.push({ id: 'fb137-stack-e2', source: grant.id, sourcePort: 'next', target: bannerGrant.id, targetPort: 'in', kind: 'exec' });
  const card = { kind: 'card', id: 'fb137-stack-card', name: '暴雨合并测试', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: 'FB-137 合并', definitions: [storm, banner, card] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  await page.locator('.hand-card', { hasText: card.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const rain = page.locator('[data-field-fx-kind="rain"]');
  // 同种合并成一帧：总层数写进 data-field-fx-count，侧栏那份也是同一份实例（×3）。
  await expect(rain).toHaveAttribute('data-field-fx-count', '3');
  // 密度三档封顶：3 层落在封顶那一档，雨粒子 26×2＝52（封顶 52，见 shared/fieldFx.ts）。
  await expect(rain.locator('.field-fx-particle')).toHaveCount(52);
  // 追记拍板（真人 2026-12-14）：横幅那一帧单独一组，DOM 顺序在点阵（背景图之上）之后、格子组之前——格子下方、背景上方。
  const order = await page.locator('.board-svg > *').evaluateAll(nodes => nodes.map(node => node.getAttribute('class') ?? node.getAttribute('fill') ?? ''));
  const dotsIndex = order.findIndex(name => name === 'url(#board-dots)');
  const bannerIndex = order.findIndex(name => name.includes('field-fx-banner-layer'));
  const panelIndex = order.findIndex(name => name.includes('board-panel'));
  expect(dotsIndex).toBeGreaterThanOrEqual(0);
  expect(bannerIndex).toBeGreaterThan(dotsIndex);
  expect(bannerIndex).toBeLessThan(panelIndex);
  await expect(page.locator('.field-fx-banner-layer [data-field-fx-kind="iconBanner"]')).toHaveCount(1);
  const effects = page.locator('.map-active-effects');
  await effects.locator('summary').click();
  await expect(effects).toContainText('场地 暴雨 ×3');
});

// FB-143（真人 2026-12-16）：场地卡展开、替换旧场地、全局效果列表置顶、场地特效合并/席位色与场地背景层级。
test('FB-143 field cards unfold, replace old fields, list at top and render fieldFx/background', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://bg.example/field-bg-a.png', route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('https://bg.example/field-bg-b.png', route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('https://bg.example/map-bg.png', route => route.fulfill({ contentType: 'image/png', body: PNG }));
  // 地图背景也配一条，用来钉场地背景层级高于地图背景、低于棋盘内容。
  const library = await (await request.get('/api/library')).json();
  const map = structuredClone(library.definitions.find((d: { kind: string }) => d.kind === 'map'));
  map.background = { url: 'https://bg.example/map-bg.png', scale: 1, tile: false, offsetX: 0, offsetY: 0 };
  const mapSave = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: map.name, definitions: [map] } });
  expect(mapSave.ok(), await mapSave.text()).toBe(true);
  const globalRain = { kind: 'global', id: 'fb143-global-rain', name: '全局暴雨', author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], fieldFx: { kind: 'rain', tone: 'blue', source: 'image' } };
  const graph = createGraph('event', '展开场地并给全局', 'onPlay');
  const grant = createNode('action:grantGlobal');
  grant.values = { definition: { $ref: 'reserveDefinition', id: globalRain.id }, duration: 3, layers: 2 };
  graph.nodes.push(grant);
  graph.edges.push({ id: 'fb143-grant', source: graph.nodes[0].id, sourcePort: 'next', target: grant.id, targetPort: 'in', kind: 'exec' });
  const fieldA = { kind: 'card', id: 'fb143-field-a', name: '场地甲', author: '', revision: 1, description: '', cardType: 'field', cost: 0, level: 1, maxCopies: 0, hyper: false, scripts: [], fieldFx: { kind: 'rain', tone: 'seat', source: 'image' }, background: { url: 'https://bg.example/field-bg-a.png', tint: { color: '#dc8555', opacity: 0.6 } }, effectGraph: { version: 2, graphs: [graph], variables: [], records: [] } };
  const fieldB = { kind: 'card', id: 'fb143-field-b', name: '场地乙', author: '', revision: 1, description: '', cardType: 'field', cost: 0, level: 1, maxCopies: 0, hyper: false, scripts: [], fieldFx: { kind: 'snow', tone: 'seat', source: 'image' }, background: { url: 'https://bg.example/field-bg-b.png' } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: 'FB-143', definitions: [globalRain, fieldA, fieldB] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: fieldA.name, exact: true }).click();
  await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  // 场地乙不进默认牌堆（maxCopies 0），显式给每一席都塞一张，保证掷骰后的下一席手里有它。
  const setup = page.locator('.sandbox-setup');
  // 保存会经 mergePack 把重存的作品挪到 definitions 末尾（先过滤再追加），所以刚才配了背景的那张地图不再排第一；
  // 沙盒默认开的是库里的第一张地图（可能是另一张没背景的）。这里显式选回带背景的那张，别让层级断言依赖库顺序。
  await setup.locator('.sandbox-fields .work-picker-trigger').first().click();
  const mapDialog = page.getByRole('dialog', { name: '地图', exact: true });
  await expect(mapDialog).toBeVisible();
  await mapDialog.locator(`.work-picker-row-choice[title*="${map.id}"]`).click();
  await expect(mapDialog).toHaveCount(0);
  const addPicker = setup.locator('.sandbox-hand .work-picker-trigger');
  await addPicker.click();
  const addDialog = page.getByRole('dialog', { name: '添加手牌', exact: true });
  await expect(addDialog).toBeVisible();
  await addDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: fieldB.name }) }).click();
  await expect(addDialog).toHaveCount(0);
  const editor = page.getByLabel('编辑玩家');
  for (const id of ['sandbox-0', 'sandbox-1', 'sandbox-2', 'sandbox-3']) {
    await editor.selectOption(id);
    await setup.getByRole('button', { name: '加入手牌', exact: true }).click();
  }
  await setup.getByRole('button', { name: '应用局面', exact: true }).click();

  // 使用场地甲：展开场地并执行 onPlay（授予全局暴雨 ×2）；场地特效与全局暴雨同种合并成 3 层，最新定义/配色取场地甲，席位色取展开者席位。
  await page.locator('.hand-card', { hasText: fieldA.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const rain = page.locator('[data-field-fx-kind="rain"]');
  await expect(rain).toHaveAttribute('data-field-fx-count', '3');
  await expect(rain).toHaveAttribute('data-field-fx-tone', 'seat');
  await expect(rain).toHaveAttribute('data-field-fx-seat', '0');
  const seatColor = await rain.evaluate(node => getComputedStyle(node as Element).getPropertyValue('--field-fx-color').trim());
  expect(seatColor).toBe('#e98349');
  // 场地背景：按显示区域 cover 铺满；层级在点阵之前（高于地图背景、低于棋盘内容）。
  const bgA = page.locator('.game-board .field-background-layer image.field-background');
  await expect(bgA).toHaveAttribute('href', 'https://bg.example/field-bg-a.png');
  await expect(bgA).toHaveAttribute('data-field-background', 'cover');
  const fieldTint = page.locator('.game-board .field-background-layer rect.field-background-tint');
  await expect(fieldTint).toHaveCount(1);
  await expect(fieldTint).toHaveAttribute('fill', '#dc8555');
  await expect(fieldTint).toHaveAttribute('opacity', '0.6');
  // 地图背景层也要等图片 ready 才落进 SVG（MapBackgroundLayer 在 ready 之前整层不画）。先钉住它已渲染，
  // 再读层级顺序，免得 full 那次 --workers=1 满载时这一层还没提交、map-background-layer 找不到。
  const mapBg = page.locator('.game-board .map-background-layer image.map-background');
  await expect(mapBg).toHaveAttribute('href', 'https://bg.example/map-bg.png');
  const order = await page.locator('.board-svg > *').evaluateAll(nodes => nodes.map(node => node.getAttribute('class') ?? node.getAttribute('fill') ?? ''));
  const mapBgIndex = order.findIndex(name => name.includes('map-background-layer'));
  const fieldBgIndex = order.findIndex(name => name.includes('field-background-layer'));
  const dotsIndex = order.findIndex(name => name === 'url(#board-dots)');
  expect(mapBgIndex).toBeGreaterThanOrEqual(0);
  expect(fieldBgIndex).toBeGreaterThan(mapBgIndex);
  expect(fieldBgIndex).toBeLessThan(dotsIndex);
  // 全局效果列表：场地置顶、标题数量含场地；场地行点名称看明细，没有单格定位按钮。
  const effects = page.locator('.map-active-effects');
  await effects.locator('summary').click();
  await expect(effects.locator('summary small')).toHaveText('2');
  const listItems = effects.locator('.map-active-list > *');
  await expect(listItems).toHaveCount(2);
  const fieldRow = listItems.first();
  await expect(fieldRow).toHaveAttribute('data-field-active', /./);
  await expect(fieldRow.getByRole('button', { name: fieldA.name, exact: true })).toBeVisible();
  await expect(fieldRow.locator('.map-effect-locate')).toHaveCount(0);
  await expect(listItems.nth(1)).toContainText('全局暴雨');
  await fieldRow.getByRole('button', { name: fieldA.name, exact: true }).click();
  const details = page.locator('.content-details');
  await expect(details).toContainText(fieldA.name);
  await details.getByRole('button', { name: '关闭明细', exact: true }).click();

  // 载入当前局面（保留已展开的场地甲与全局暴雨），把起始阶段/行动玩家改回玩家 1 的待机出卡，再用场地乙：
  // 替换旧场地（场地甲失效），场地特效不再合并场地甲那一份；背景换成场地乙的链接。
  await setup.getByRole('button', { name: '载入当前局面', exact: true }).click();
  await page.getByLabel('起始阶段').selectOption('standby');
  await page.getByLabel('行动玩家').selectOption('sandbox-0');
  await setup.getByRole('button', { name: '应用局面', exact: true }).click();
  const fieldBCard = page.locator('.hand-card', { hasText: fieldB.name }).first();
  await expect(fieldBCard).toBeEnabled();
  await fieldBCard.click();
  await expect(page.getByRole('button', { name: '使用卡片', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  await expect(page.locator('[data-field-fx-kind="rain"]')).toHaveAttribute('data-field-fx-count', '2');
  await expect(page.locator('[data-field-fx-kind="rain"]')).toHaveAttribute('data-field-fx-tone', 'blue');
  await expect(page.locator('[data-field-fx-kind="rain"]')).toHaveAttribute('data-field-fx-seat', '');
  await expect(page.locator('[data-field-fx-kind="snow"]')).toHaveAttribute('data-field-fx-seat', '0');
  const snowColor = await page.locator('[data-field-fx-kind="snow"]').evaluate(node => getComputedStyle(node as Element).getPropertyValue('--field-fx-color').trim());
  expect(snowColor).toBe('#e98349');
  await expect(page.locator('.game-board .field-background-layer image.field-background')).toHaveAttribute('href', 'https://bg.example/field-bg-b.png');
  await expect(page.locator('.game-board .field-background-layer rect.field-background-tint')).toHaveCount(0);
  await expect(effects.locator('summary small')).toHaveText('2');
  await effects.locator('summary').click();
  await expect(effects.locator('.map-active-list')).toBeVisible();
  await expect(effects.locator('.map-active-list > *').first()).toHaveAttribute('data-field-active', /./);
  await expect(effects.locator('.map-active-list > *').first().getByRole('button', { name: fieldB.name, exact: true })).toBeVisible();

  // 收尾清理：full 那次 e2e 是 --workers=1，整批共用一份库。把这张地图的背景还原成它本来的「无背景」、
  // 并把这几件 FB-143 作品删掉，免得这张外部背景图与这几张场地卡漏给后面按「无外部请求」断言的离线冒烟。
  const restoreMap = structuredClone(map); delete restoreMap.background;
  expect((await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: restoreMap.name, definitions: [restoreMap] } })).ok()).toBe(true);
  expect((await request.delete('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ids: [globalRain.id, fieldA.id, fieldB.id] } })).ok()).toBe(true);
});

test('hand-selected banner graphs can set a marker from a standard event in the sandbox', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const bannerGraph = createGraph('event', '手牌受伤记录', 'onDamage'); bannerGraph.triggerLocation = 'hand';
  const marker = createNode('action:setMarker'); marker.values.value = '手牌标记'; bannerGraph.nodes.push(marker);
  bannerGraph.edges.push({ id: 'trigger-location-marker', source: bannerGraph.nodes[0].id, sourcePort: 'next', target: marker.id, targetPort: 'in', kind: 'exec' });
  const banner = { kind: 'card', id: 'trigger-location-sandbox-banner', name: '手牌标记旗帜', author: '', revision: 1, description: '', cardType: 'banner', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [bannerGraph], variables: [], records: [] } };
  const damageGraph = createGraph('event', '造成伤害', 'onPlay');
  const damage = createNode('action:damage'); damage.values.amount = 1; damageGraph.nodes.push(damage);
  damageGraph.edges.push(
    { id: 'trigger-location-damage-exec', source: damageGraph.nodes[0].id, sourcePort: 'next', target: damage.id, targetPort: 'in', kind: 'exec' },
    { id: 'trigger-location-damage-target', source: damageGraph.nodes[0].id, sourcePort: 'self', target: damage.id, targetPort: 'target', kind: 'data' },
  );
  const booster = { kind: 'card', id: 'trigger-location-sandbox-booster', name: '触发伤害卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [damageGraph], variables: [], records: [] } };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '手牌触发位置', definitions: [banner, booster] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: booster.name, exact: true }).click(); await page.getByRole('button', { name: '对局沙盒', exact: true }).click();
  const setup = page.locator('.sandbox-setup');
  await setup.locator('.sandbox-hand .work-picker-trigger').click();
  const dialog = page.getByRole('dialog', { name: '添加手牌', exact: true });
  await dialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: banner.name }) }).click();
  await expect(dialog).toHaveCount(0);
  await setup.getByRole('button', { name: '加入手牌', exact: true }).click();
  await setup.getByRole('button', { name: '应用局面', exact: true }).click();
  await page.locator('.hand-card', { hasText: booster.name }).first().click();
  await page.getByRole('button', { name: '使用卡片', exact: true }).click();
  const bannerCard = page.locator('.hand-card', { hasText: banner.name }).first();
  await expect(bannerCard.locator('.hand-card-marker')).toHaveText('手牌标记');
  expect((await request.delete('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ids: [banner.id, booster.id] } })).ok()).toBe(true);
});
