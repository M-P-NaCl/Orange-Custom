import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';


import { playPage } from './app.helpers';
// FB-104（真人 2026-11-25 01:09）：标签胶囊的颜色判据（对比度、色相）走 tests/e2e/art-fixtures.ts 那一份助手。
import { contrastRatio, parseRgb, rgbToHsl } from './art-fixtures';
import { CONTENT_VERSION } from '../../src/shared/types';

test('DEV-183 every work description supports annotations and work links together', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const library = await (await request.get('/api/library')).json();
  const description = '查看[注释](note:所有作品都能使用注释)和[恢复说明](card:seed-rest)。';
  const base = { author: '', revision: 1, description, scripts: [] };
  const kinds = ['card', 'character', 'map'] as const;
  const definitions = [
    ...kinds.map(kind => ({ ...structuredClone(library.definitions.find((d: { id: string }) => d.id === ({ card: 'seed-rest', character: 'seed-wanderer', map: 'seed-orbit' })[kind])), id: `dev183-${kind}`, name: `DEV183-${kind}`, description })),
    ...(['reserve', 'global'] as const).map(kind => ({ ...base, id: `dev183-${kind}`, name: `DEV183-${kind}`, kind, unit: 'chapter', stacking: 'stack' })),
  ];
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: CONTENT_VERSION, name: '全作品注释', definitions } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  for (const work of definitions) {
    const row = page.locator('.work-card').filter({ has: page.getByRole('heading', { name: work.name, exact: true }) });
    await expect(row.locator('.work-card-desc u')).toHaveText(['注释', '恢复说明']);
    await expect(row.locator('.work-card-desc')).toHaveText('查看注释和恢复说明。');
    await row.getByRole('heading', { name: work.name, exact: true }).click({ button: 'right' });
    const dialog = page.locator('.content-details');
    await dialog.getByRole('button', { name: '注释', exact: true }).click();
    await expect(page.getByRole('tooltip')).toHaveText('所有作品都能使用注释');
    await page.keyboard.press('Escape');
    await dialog.locator('.description-text').getByRole('link', { name: '恢复说明', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: '恢复', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '返回上一项', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: work.name, exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '关闭明细', exact: true }).click();
  }
});

test('the workshop copies and deletes selected works together with their references intact', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const reserve = { kind: 'reserve', id: 'manage-reserve', name: '批量管理储备', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '', scripts: [] };
  const literal = { op: 'literal', value: 1 };
  const card = { kind: 'card', id: 'manage-card', name: '批量管理卡片', author: '', revision: 1, description: '[引用](reserve:manage-reserve)',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false,
    scripts: [{ event: 'onPlay', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: literal, layers: literal, reserveId: reserve.id }] }],
  };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '批量测试', definitions: [reserve, card] } });
  expect(saved.ok()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '管理作品' }).click();
  await page.getByPlaceholder('搜索作品').fill('批量管理');
  await page.getByRole('button', { name: '选择当前结果' }).click();
  await page.getByRole('button', { name: '复制所选' }).click();
  await expect(page.getByRole('heading', { name: '批量管理卡片 · 副本', exact: true })).toBeVisible();
  const library = await (await request.get('/api/library')).json();
  const cardCopy = library.definitions.find((definition: { name: string }) => definition.name === '批量管理卡片 · 副本');
  const reserveCopy = library.definitions.find((definition: { name: string }) => definition.name === '批量管理储备 · 副本');
  expect(cardCopy.scripts[0].body[0].reserveId).toBe(reserveCopy.id);
  expect(cardCopy.description).toContain(`(reserve:${reserveCopy.id})`);

  await page.getByRole('heading', { name: reserve.name, exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '删除所选' }).click();
  await expect(page.getByRole('status')).toContainText('manage-reserve');
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '删除所选' }).click();
  await expect(page.getByRole('status')).toContainText('已删除 2 项作品');
  await expect(page.getByRole('heading', { name: card.name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: reserve.name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '批量管理储备 · 副本', exact: true })).toBeVisible();
});

test('card details open reserve references in authored text, generated text and blocks', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const reserve = { kind: 'reserve', author: '', revision: 1, stacking: 'stack', unit: 'chapter', description: '', scripts: [] };
  const external = { ...reserve, id: 'link-external', name: '外部储备测试' };
  const internal = { ...reserve, id: 'link-internal', name: '卡内储备链接测试' };
  const literal = { op: 'literal', value: 1 };
  const card = { kind: 'card', id: 'link-card', name: '储备链接卡', author: '', revision: 1, description: '参阅[外部说明](reserve:link-external)。',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, inlineReserves: [internal],
    scripts: [{ event: 'onPlay', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, duration: literal, layers: literal, reserveId: internal.id }] }],
  };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '链接测试', definitions: [external, card] } });
  expect(saved.ok()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  await page.locator('.deck-row').filter({ hasText: card.name }).click({ button: 'right' });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('link', { name: '外部说明', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: external.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  // FB-068（真人 11-13 02:47）：这段效果文本挪到「关联作品」之后、「查看效果节点」之前，且默认折叠——
  // 先确认它收着（正文不在 DOM 里）、这段的小标题是明细里最后一个小标题（相关作品那两节都在它上面）、
  // 「查看效果节点」那颗按钮在它下面还看得见（折叠时也在），再点开。
  await expect(dialog.locator('.generated-effect')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '查看效果节点' })).toBeVisible();
  expect((await dialog.locator('h3').allInnerTexts()).at(-1)).toBe('节点生成的效果文本');
  await page.screenshot({ path: '.cache/screenshots/第三十一波/light-01-作品明细默认折叠.png', fullPage: true });
  await dialog.getByRole('button', { name: '展开效果文本' }).click();
  await expect(dialog.getByRole('button', { name: '收起效果文本' })).toBeVisible();
  await page.screenshot({ path: '.cache/screenshots/第三十一波/light-02-作品明细展开效果文本.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await dialog.getByRole('button', { name: '收起效果文本' }).click();
  await page.screenshot({ path: '.cache/screenshots/第三十一波/dark-01-作品明细默认折叠.png', fullPage: true });
  await dialog.getByRole('button', { name: '展开效果文本' }).click();
  await page.screenshot({ path: '.cache/screenshots/第三十一波/dark-02-作品明细展开效果文本.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
  await dialog.locator('.generated-effect').getByRole('link', { name: internal.name }).click();
  await expect(dialog.getByRole('heading', { name: internal.name })).toBeVisible();
  // 跳到另一件作品之后回到折叠状态（与「查看效果节点」同一处理）。
  await expect(dialog.locator('.generated-effect')).toHaveCount(0);
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.getByRole('region', { name: '相关储备效果' }).getByRole('link', { name: external.name }).click();
  await expect(dialog.getByRole('heading', { name: external.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.getByRole('button', { name: '查看效果节点' }).click();
  await expect(dialog.getByLabel('只读能力节点图')).toBeVisible();
  await dialog.getByRole('region', { name: '相关储备效果' }).getByRole('link', { name: internal.name }).click();
  await expect(dialog.getByRole('heading', { name: internal.name })).toBeVisible();
});

test('card and character details cross-link hyper cards and referenced cards', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const base = { author: '', revision: 1, scripts: [] };
  const target = { ...base, kind: 'card', id: 'xlink-target', name: '关联目标卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false };
  const hyper = { ...base, kind: 'card', id: 'xlink-hyper', name: '关联Hyper卡', description: '必带[目标卡](card:xlink-target)。', cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: true };
  const owner = { ...base, kind: 'character', id: 'xlink-hero', name: '关联角色', description: '角色说明也要跳明细：[目标卡](card:xlink-target)。', role: 'player', hp: 5, handKeep: 3, atk: 0, def: 0, evd: 0, rec: 5, stars: 0, hyperId: 'xlink-hyper', tags: ['主角'] };

  const giver = { ...base, kind: 'card', id: 'xlink-giver', name: '关联发放卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 3, hyper: false,
    scripts: [{ event: 'onPlay', body: [{ op: 'giveCard', target: { op: 'context', key: 'self' }, cardId: 'xlink-target' }] }] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '互链测试', definitions: [target, hyper, giver, owner] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  // Card effects referencing another card list it under related works.
  await page.locator('.deck-row').filter({ has: page.locator('strong').filter({ hasText: /^关联发放卡$/ }) }).click({ button: 'right' });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: giver.name })).toBeVisible();
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: target.name }).click();
  await expect(dialog.getByRole('heading', { name: target.name })).toBeVisible();
  // Hyper cards link back to their owners, and characters link to their hyper card.
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // DEV-188：「你的角色」那颗下拉换成了触发按钮＋通用作品选择窗口（单选）：点开、点中、窗口自关。
  await page.getByLabel('你的角色').click();
  const roleDialog = page.getByRole('dialog', { name: '你的角色', exact: true });
  await expect(roleDialog).toBeVisible();
  await roleDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: owner.name }) }).click();
  await expect(roleDialog).toHaveCount(0);
  // DEV-216：等待室那张角色卡也排标签（与卡面同一列、卡图正下方；与工坊角色预览同一组件）。
  await expect(page.locator('.lobby-character-row .character-card .card-face-tags em')).toHaveText(['#主角']);
  await page.locator('.character-card-button').click();
  await expect(dialog.getByRole('heading', { name: owner.name })).toBeVisible();
  // The character details keep showing its author notes, now with working links of its own.
  await expect(dialog.locator('.description-text')).toContainText('角色说明也要跳明细');
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: hyper.name }).click();
  await expect(dialog.getByRole('heading', { name: hyper.name })).toBeVisible();
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: owner.name }).click();
  await expect(dialog.getByRole('heading', { name: owner.name })).toBeVisible();
  await dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: hyper.name }).click();
  // Authored card markup in the description renders as a link into the referenced card.
  await dialog.locator('.description-text').getByRole('link', { name: '目标卡' }).click();
  await expect(dialog.getByRole('heading', { name: target.name })).toBeVisible();
});

test('every kind of work links to every other kind from its details', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const base = { author: '', revision: 1, scripts: [] };
  const target = { ...base, kind: 'card', id: 'allk-target', name: '全链目标卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false };
  const hyper = { ...base, kind: 'card', id: 'allk-hyper', name: '全链Hyper卡', description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: true };
  const hero = { ...base, kind: 'character', id: 'allk-hero', name: '全链角色', role: 'player', hp: 5, handKeep: 3, atk: 0, def: 0, evd: 0, rec: 5, stars: 0, hyperId: 'allk-hyper',
    description: '参阅[目标卡](card:allk-target)、[野怪](character:seed-wild)、[地图](map:seed-orbit)与[天气](global:allk-global)。' };
  const global = { ...base, kind: 'global', id: 'allk-global', name: '全链天气', description: '全局说明', stacking: 'stack', unit: 'chapter' };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 6, name: '全类型互链', definitions: [target, hyper, hero, global] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await playPage(page);
  await page.getByRole('button', { name: '创建房间', exact: true }).click();
  // DEV-188：「你的角色」同上，走触发按钮＋窗口。
  await page.getByLabel('你的角色').click();
  const roleDialog = page.getByRole('dialog', { name: '你的角色', exact: true });
  await expect(roleDialog).toBeVisible();
  await roleDialog.locator('.work-picker-row-choice').filter({ has: page.locator('strong', { hasText: hero.name }) }).click();
  await expect(roleDialog).toHaveCount(0);
  await expect(page.locator('.character-card-button u')).toHaveText(['目标卡', '野怪', '地图', '天气']);
  await expect(page.locator('.character-card-button')).not.toContainText('(card:');
  await page.locator('.character-card-button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: hero.name })).toBeVisible();
  await expect(dialog.getByRole('region', { name: '关联作品' }).getByRole('link', { name: global.name })).toBeVisible();
  await dialog.locator('.description-text').getByRole('link', { name: '天气' }).click();
  await expect(dialog.getByRole('heading', { name: global.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  // A character's notes reach a card, another character and a map, each with a link back.
  await dialog.locator('.description-text').getByRole('link', { name: '目标卡' }).click();
  await expect(dialog.getByRole('heading', { name: target.name })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.locator('.description-text').getByRole('link', { name: '野怪' }).click();
  await expect(dialog.getByRole('heading', { name: '野怪' })).toBeVisible();
  await dialog.getByRole('button', { name: '返回上一项' }).click();
  await dialog.locator('.description-text').getByRole('link', { name: '地图' }).click();
  await expect(dialog.getByRole('heading', { name: '环形地图' })).toBeVisible();
  // A map lists the works it pins by field alone: its wilds, Boss, mine and spore cards.
  const related = dialog.getByRole('region', { name: '关联作品' });
  await expect(related.getByRole('link', { name: '野怪' })).toBeVisible();
  await expect(related.getByRole('link', { name: 'Boss' })).toBeVisible();
  await related.getByRole('link', { name: 'Boss' }).click();
  await expect(dialog.getByRole('heading', { name: 'Boss' })).toBeVisible();
});

// FB-040 原作者保护：作品密码只在设置里，导出时写成校验值；导入时密码正确才可编辑，
// 不知道密码可以只读导入（能删能用，但不能编辑 / 复制 / 导出），之后拿正确密码再导入即可解锁。
test('an encrypted export can be re-imported editable with the password or read-only without it (FB-040)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByLabel('作品密码').fill('作者口令-42');
  await page.getByRole('button', { name: '保存作品密码', exact: true }).click();
  await expect(page.locator('.settings-passphrase-state')).toContainText('已设置');

  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const titled = `受保护作品-${Date.now()}`;
  await page.getByLabel('作品名称', { exact: true }).fill(titled);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  // 把导出范围限定在这一件作品：搜索 → 勾「加密导出」→ 管理里选择当前结果 → 导出所选。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill(titled);
  await page.getByRole('button', { name: '管理作品', exact: true }).click();
  await page.getByRole('button', { name: /选择当前结果/ }).click();
  // FB-040 返工：点导出后先弹窗问要不要加密，这里选「加密导出」。
  await page.getByRole('button', { name: '导出所选', exact: true }).click();
  const exportPanel = page.getByRole('dialog', { name: '导出方式' });
  await expect(exportPanel).toBeVisible();
  await expect(exportPanel.getByRole('button', { name: '加密导出', exact: true })).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await exportPanel.getByRole('button', { name: '加密导出', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('作品导出（1 项）-加密.ojpack');
  const stream = await download.createReadStream();
  const packed = Buffer.concat(await new Promise<Buffer[]>((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(chunks));
    stream.on('error', reject);
  }));

  const packInput = page.locator('input[accept*=".ojpack"]');
  // 导入这份包：密码错了会被拦下，不落库。
  await page.getByRole('button', { name: '退出管理', exact: true }).click();
  await packInput.setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/zip', buffer: packed });
  const panel = page.getByRole('dialog', { name: '内容包密码' });
  await expect(panel).toBeVisible();
  await panel.getByLabel('内容包密码').fill('不对的密码');
  await panel.getByRole('button', { name: '解锁并导入', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('密码不正确');
  // 不知道密码 → 只读导入：卡片带只读徽标，编辑页有说明、保存与复制都禁用。
  await panel.getByRole('button', { name: '只读导入', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('已只读导入');
  const card = page.locator('.work-card').filter({ hasText: titled });
  await expect(card.locator('.work-lock-badge')).toHaveText('只读');
  await card.click();
  await expect(page.getByText('这是只读导入的作品')).toBeVisible();
  await expect(page.getByRole('button', { name: '保存作品', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '复制', exact: true })).toBeDisabled();
  // 再用正确密码导入同一份 → 解除只读。
  await page.getByRole('button', { name: '返回作品库', exact: true }).first().click();
  await packInput.setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/zip', buffer: packed });
  await panel.getByLabel('内容包密码').fill('作者口令-42');
  await panel.getByRole('button', { name: '解锁并导入', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('密码正确，可编辑');
  await expect(page.locator('.work-card').filter({ hasText: titled }).locator('.work-lock-badge')).toHaveCount(0);
});


test('the home page showcases one local work at random and opens it from there (FB-037)', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');   // 作品库是读进来的，读名字要等它稳定，否则随即会被换掉的随机作品干扰
  const showcase = page.locator('.home-showcase');
  await expect(showcase.getByRole('heading', { name: '随机作品' })).toBeVisible();
  // 卡片 / 角色显示卡面，地图显示整体外观：两种展示形态必须恰好有一种。
  await expect(showcase.locator('.home-showcase-art .card-art, .home-showcase-map .board-svg')).toHaveCount(1);
  const name = await showcase.locator('h3').innerText();
  await expect(showcase.locator('.home-showcase-copy p')).not.toBeEmpty();
  await showcase.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('dialog')).toContainText(name);
  await page.getByRole('button', { name: '关闭明细' }).click();
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  // FB-093（2026-11-23 记的既有偶发红）：这块展示的是**随机**一件作品，选到卡片／角色时工坊直接就有「作品名称」
  // 那一格；选到**地图**时名称在「地图设置」那个弹窗里（与上面那条新建地图的用例同一走法），
  // 所以先按有没有那一格决定要不要开地图设置，别把随机性当 bug。
  if (await page.getByLabel('作品名称').count() === 0) await page.getByRole('button', { name: '地图设置', exact: true }).click();
  await expect(page.getByLabel('作品名称')).toHaveValue(name);
});


test('a work saves its flavor text and shows it in the live preview, showcase and details', async ({ page }) => {
  const name = '风味文本测试卡';
  const flavor = '夜风翻过了山。\n灯仍亮着。';
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  const field = page.getByRole('textbox', { name: '风味文本', exact: true });
  const preview = page.locator('.live-card-preview .flavor-text');
  await field.fill('   ');
  await expect(preview).toHaveCount(0);
  await field.fill(flavor);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('font-style', 'italic');
  await expect(preview).toHaveCSS('font-synthesis-style', 'auto');
  expect(await preview.textContent()).toBe(flavor);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.reload();
  const showcase = page.getByRole('region', { name: '随机作品' });
  await expect(showcase.getByRole('heading', { name })).toBeVisible();
  await expect(showcase.locator('.flavor-text')).toHaveText(flavor);
  await showcase.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('dialog').locator('.description-text + .flavor-text')).toHaveText(flavor);
  await page.getByRole('button', { name: '关闭明细' }).click();
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(field).toHaveValue(flavor);
  await field.fill('');
  await expect(preview).toHaveCount(0);
});


// 作品名「注音」：小字号排在作品名上方（日文中给汉字标读法那种样子），规则上没有任何含义。
// 显示位置只有作品明细的标题上方、工坊实时卡面预览、对局手牌「展开」档、等待室角色卡与首页随机作品
// （口径写在 src/shared/types.ts 的 ContentBase.nameRuby）。这条用例覆盖工坊这一侧的三处。
test('a work carries a name reading shown above its name, not as part of the rules', async ({ page }) => {
  const name = '注音测试卡';
  const ruby = 'ふりがな · テスト';
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  const field = page.getByRole('textbox', { name: '作品名注音', exact: true });
  const preview = page.locator('.live-card-preview .name-ruby');
  // 只填空格＝没有注音（工坊把那一行写成 undefined，所以旧作品的规范哈希不会因此改变）。
  await field.fill('   ');
  await expect(preview).toHaveCount(0);
  await field.fill(ruby);
  await expect(preview).toHaveText(ruby);
  await expect(preview).toHaveCSS('display', 'block');
  // 注音那颗排在名字前面、字号比名字小（另起一行靠 display:block，所以在名字上方）。
  const sizes = await page.locator('.live-card-preview .hand-card h3').evaluate(node => {
    const reading = node.querySelector('.name-ruby');
    return { name: parseFloat(getComputedStyle(node).fontSize), reading: reading ? parseFloat(getComputedStyle(reading).fontSize) : 0, first: node.firstElementChild === reading };
  });
  expect(sizes.first).toBe(true);
  expect(sizes.reading).toBeGreaterThan(0);
  expect(sizes.reading).toBeLessThan(sizes.name);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.reload();
  const showcase = page.getByRole('region', { name: '随机作品' });
  await expect(showcase.locator('.name-ruby')).toHaveText(ruby);
  await showcase.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('dialog').locator('h2 .name-ruby')).toHaveText(ruby);
  await page.getByRole('button', { name: '关闭明细' }).click();
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(field).toHaveValue(ruby);
  await field.fill('');
  await expect(preview).toHaveCount(0);
});


// 卡面上的标签（真人 2026-11-19 01:46：「位置放在卡图下方」）：工坊「作品属性」右侧那张实时卡面预览
// 跟着标签编辑器当场变，首页「随机作品」那张排在卡图正下方；超过四颗收成一颗「+N」（口径在 components/CardTags.tsx）。
test('a card face carries its own tags below the artwork', async ({ page }) => {
  const name = '卡面标签测试卡';
  const tags = ['近战', '范围', '突袭', '守护', '连击', '远击'];
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  const preview = page.locator('.live-card-preview .card-face-tags em');
  // 没打标签时那一列根本不渲染（不是排一颗空的胶囊）。
  await expect(page.locator('.live-card-preview .card-face-tags')).toHaveCount(0);
  for (const tag of tags) {
    await page.getByRole('button', { name: '添加标签', exact: true }).click();
    await page.getByLabel('新标签名称').fill(tag);
    await page.keyboard.press('Enter');
  }
  // 预览里只排前四颗，其余收成「+2」，停在上面看得见没排下的那两颗。
  await expect(preview).toHaveText(['#近战', '#范围', '#突袭', '#守护', '+2']);
  await expect(preview.last()).toHaveAttribute('title', '还有 2 个标签：#连击 #远击');
  // 标签在预览里落在卡图那条的下端，与手牌那一处同一排布。
  const previewBoxes = await page.locator('.live-card-preview .hand-card-media').evaluate(node => {
    const art = node.querySelector('.card-art')!.getBoundingClientRect();
    const strip = node.querySelector('.card-face-tags')!.getBoundingClientRect();
    return { artBottom: art.bottom, stripTop: strip.top, stripWidth: strip.width, artWidth: art.width };
  });
  expect(previewBoxes.stripTop).toBeGreaterThanOrEqual(previewBoxes.artBottom - 1);
  expect(previewBoxes.stripWidth).toBeLessThanOrEqual(previewBoxes.artWidth + 1);
  // 实拍两份（浅色与纯深灰）：窄竖条里标签一颗一行、长了打省略号，第五颗起是「+2」。
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.locator('.live-card-preview').screenshot({ path: '.cache/screenshots/dev74-workshop-preview-light.png' });
  await page.getByRole('button', { name: '黑夜模式' }).click();
  await page.locator('.live-card-preview').screenshot({ path: '.cache/screenshots/dev74-workshop-preview-dark.png' });
  // 侧栏那颗按钮的文字随配色变（切到深色后读「浅色模式」），所以第二下点的是这个名字。
  await page.getByRole('button', { name: '浅色模式' }).click();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');

  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.reload();
  const showcase = page.getByRole('region', { name: '随机作品' });
  const shown = showcase.locator('.home-showcase-art .card-face-tags em');
  await expect(shown).toHaveText(['#近战', '#范围', '#突袭', '#守护', '+2']);
  const showcaseBoxes = await showcase.locator('.home-showcase-art').evaluate(node => {
    const art = node.querySelector('.card-art')!.getBoundingClientRect();
    const strip = node.querySelector('.card-face-tags')!.getBoundingClientRect();
    return { artBottom: art.bottom, stripTop: strip.top };
  });
  expect(showcaseBoxes.stripTop).toBeGreaterThanOrEqual(showcaseBoxes.artBottom - 1);
  // 实拍：首页那张卡图宽（300px 一列），标签在图下方横排换行，第四颗之后仍是「+2」。
  await showcase.screenshot({ path: '.cache/screenshots/dev74-home-showcase.png' });
  // 存进去的还是那六颗标签本身：卡面这一列只是显示，不改数据（回到工坊仍是六颗）。
  await showcase.getByRole('button', { name: '去工坊编辑' }).click();
  await expect(page.locator('.tag-editor-chip em')).toHaveText(tags.map(tag => `#${tag}`));
  // DEV-216（真人 2026-12-17）：角色卡面也排标签——位置与样式同卡片那份（卡图正下方那一竖条），
  // DEV-74 的「只有卡片显示」由这一波推翻。角色那份预览与等待室角色卡是同一组件同一列。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('卡面标签角色对照');
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('近战');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#近战']);
  await expect(page.locator('.live-card-preview .character-card .card-face-tags em')).toHaveText(['#近战']);
  // 与上面卡片预览同一道几何判据：标签落在卡图底边之下、不比卡图宽。
  const charBoxes = await page.locator('.live-card-preview .character-card-media').evaluate(node => {
    const art = node.querySelector('.card-art')!.getBoundingClientRect();
    const strip = node.querySelector('.card-face-tags')!.getBoundingClientRect();
    return { artBottom: art.bottom, stripTop: strip.top, stripWidth: strip.width, artWidth: art.width };
  });
  expect(charBoxes.stripTop).toBeGreaterThanOrEqual(charBoxes.artBottom - 1);
  expect(charBoxes.stripWidth).toBeLessThanOrEqual(charBoxes.artWidth + 1);
});


test('work tags are added and removed one chip at a time (FB-038)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const titled = `标签作品-${Date.now()}`;
  await page.getByLabel('作品名称', { exact: true }).fill(titled);
  // 一个个独立标签：点「＋ 添加标签」出输入框，回车落一个胶囊；叉号删一个。
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('近战');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('范围');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#近战', '#范围']);
  // 重复添加同一个标签不会多出一个胶囊
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill('近战');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#近战', '#范围']);
  await page.getByRole('button', { name: '删除标签 近战' }).click();
  await expect(page.locator('.tag-editor-chip em')).toHaveText(['#范围']);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  // 数据仍是 tags: string[]：回到作品库后卡片上仍是胶囊，搜索也按标签命中。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill('范围');
  await expect(page.locator('.work-card').filter({ hasText: titled }).locator('.tag-chips')).toContainText('#范围');
});


test('work management exports the selected works as one re-importable pack (FB-011)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '管理作品', exact: true }).click();
  await page.getByRole('button', { name: /选择当前结果/ }).click();
  await expect(page.getByText(/已选 \d+ 项/)).toBeVisible();
  await page.getByRole('button', { name: '导出所选', exact: true }).click();
  // FB-040 之后导出前会问一句，这里走「直接导出」这条老路。
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('dialog', { name: '导出方式' }).getByRole('button', { name: '直接导出', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.ojpack$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = await new Promise((resolve, reject) => {
    const data: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => data.push(chunk));
    stream.on('end', () => resolve(data));
    stream.on('error', reject);
  });
  const bytes = Buffer.concat(chunks);
  // .ojpack 是 zip 容器：PK 头 + 非空文件。
  expect(bytes.subarray(0, 2).toString('hex')).toBe('504b');
  expect(bytes.length).toBeGreaterThan(100);
});


test('the work library sorts works by name, author and card fields (FB-044)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  // 作品库那几个类型标签页的可访问名带数量（「卡片 7」），而「新卡片」那颗创建按钮也含「卡片」二字，
  // 所以这里按 `.workshop-filter .tabs` 里的位置来点，避免歧义。
  const tab = (name: string) => page.locator(`.workshop-filter .tabs button`).filter({ hasText: name }).first();
  await tab('卡片').click();
  const cards = () => page.locator('.work-card h3');
  const titles = async () => cards().allInnerTexts();
  const plainTitles = await titles();
  const sortedTitles = [...plainTitles].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  expect(sortedTitles.length).toBeGreaterThan(1);

  const panel = page.getByRole('dialog', { name: '排序与筛选' });
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await expect(panel, '面板打开').toBeVisible();
  // 卡片标签页：三种卡片排序可用；「星星」就是卡片的使用费用。
  // 排序项的名字来自词条（engine.s96 等）：真人 90b3b18 把「最低使用等级」改成「使用等级」，这里跟着改。
  await expect(panel.getByRole('radio', { name: '卡片类型（卡片）' }), '卡片类型可排').toBeEnabled();
  await expect(panel.getByRole('radio', { name: '使用等级（卡片）' }), '等级可排').toBeEnabled();
  await expect(panel.getByRole('radio', { name: '星星（卡片）' }), '星星可排').toBeEnabled();
  await panel.getByRole('radio', { name: '名称' }).check();
  await expect(panel.getByRole('checkbox', { name: '倒序' }), '选了依据后倒序可用').toBeEnabled();
  await expect(cards().first(), '按名称排的第一张').toHaveText(sortedTitles[0]);
  await panel.getByRole('radio', { name: '作者' }).check();
  const authorTitles = await titles();
  expect([...authorTitles].sort((a, b) => a.localeCompare(b, 'zh-CN'))).toEqual(sortedTitles);
  // 星星（使用费用）排序：0 星的排在前，且不会把作品排丢。
  await panel.getByRole('radio', { name: '星星（卡片）' }).check();
  expect((await titles()).length).toBe(plainTitles.length);
  await panel.getByRole('checkbox', { name: '倒序' }).check();
  expect((await titles()).length).toBe(plainTitles.length);
  // 回到「不排序」＝恢复导入顺序，这条是老行为，不能被排序改动影响。
  await panel.getByRole('radio', { name: '不排序（保持现在的顺序）' }).check();
  await expect.poll(async () => (await titles()).join('|')).toBe(plainTitles.join('|'));
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(panel, '完成后面板关闭').toHaveCount(0);
});


// FB-044：作品库新增「排序 · 筛选」。界面落点在搜索框旁边那颗按钮，点开一个「排序与筛选」面板；
// 卡片类型 / 等级 / 星星三组只在「卡片」标签页给出（等级与星星按上下限、含端点），
// 作者与标签两组所有标签页都有（都能输入文字筛候选，标签那组另有「无标签」）。
test('the work library filters works by card ranges, authors and tags (FB-044)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const tab = (name: string) => page.locator(`.workshop-filter .tabs button`).filter({ hasText: name }).first();
  await tab('卡片').click();
  const cards = () => page.locator('.work-card h3');
  const titles = async () => cards().allInnerTexts();
  const plainTitles = await titles();
  const panel = page.getByRole('dialog', { name: '排序与筛选' });
  // 给一张内置卡片打一个只此一份的标签：既验标签筛选，也验「无标签」那一项。
  const tag = `波次测试${Date.now()}`;
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  await page.locator('.work-card').first().click();
  await page.getByRole('button', { name: '添加标签', exact: true }).click();
  await page.getByLabel('新标签名称').fill(tag);
  await page.getByLabel('新标签名称').press('Enter');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill('');

  // 卡片属性筛选：按「陷阱」筛就只剩陷阱卡（同组是「或」；卡片名不是卡片类型，所以这里按落点数量与内容验）。
  const fast = { timeout: 8_000 };
  const trapCount = Number((await page.locator('.workshop-filter .tabs button').filter({ hasText: '卡片' }).first().innerText()).match(/\d+/)?.[0] ?? 0);
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await expect(panel.getByRole('heading', { name: '卡片类型' }), '卡片类型一组').toBeVisible(fast);
  const trapBox = panel.getByRole('checkbox', { name: '陷阱', exact: true });
  await trapBox.check(fast);
  await expect(panel, '勾上一个条件后计数为 1').toContainText('已生效 1 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  const trapTitles = await titles();
  expect(trapTitles.length).toBeGreaterThan(0);
  expect(trapTitles.length).toBeLessThan(trapCount);
  expect(trapTitles).not.toContain('攻击提升');
  await page.getByRole('button', { name: '管理作品', exact: true }).click(fast);
  await expect(page.getByRole('button', { name: /选择当前结果|取消选择当前结果/ }), '批量管理那一排').toBeVisible(fast);
  // 「选择当前结果」跟着新的筛选结果走（批量管理那一排本来就按 filtered 计数）。
  await page.getByRole('button', { name: /选择当前结果/ }).click(fast);
  await expect(page.locator('.work-management'), '已选数量跟着筛选结果').toContainText(`已选 ${trapTitles.length} 项`, fast);
  await page.getByRole('button', { name: '退出管理', exact: true }).click(fast);

  // 标签筛选 + 标签搜索框（先把「陷阱」那条撤掉，让计数好核对）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await trapBox.uncheck(fast);
  await expect(trapBox, '陷阱这条已取消').not.toBeChecked(fast);
  await panel.getByLabel('按标签文字筛标签').fill(tag);
  const tagBox = panel.getByRole('checkbox', { name: `#${tag}` });
  await expect(tagBox, '标签搜索框只留下这一个标签').toBeVisible(fast);
  await tagBox.check(fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  // 标签组内是「或」：只剩这一张打了标签的卡（陷阱那组已经取消）。
  await expect(cards(), '标签筛后只剩打了标签的那张').toHaveCount(1, fast);
  await expect(page.locator('.work-card').filter({ hasText: '攻击提升' }), '就是刚存标签的那张').toHaveCount(1, fast);
  // 与搜索框叠加（组间是「且」）：搜索框一填「不相关」，谁都不剩。
  await page.getByPlaceholder('搜索作品').fill('不存在的作品名');
  await expect(page.locator('.work-card'), '搜索框与标签筛选是「且」').toHaveCount(0, fast);
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  await expect(cards(), '搜索框填回那张卡').toHaveCount(1, fast);
  await page.getByPlaceholder('搜索作品').fill('');

  // 「无标签」那一项：把标签换成无标签，打了标签的那张就被筛掉。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await tagBox.uncheck(fast);
  await panel.getByRole('checkbox', { name: '无标签' }).check(fast);
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.locator('.work-card').filter({ hasText: '攻击提升' })).toHaveCount(0);
  expect((await titles()).length).toBeLessThan(plainTitles.length);

  // 等级改成上下限（含）筛：内置卡片只有 1 / 2 级，取 2–9 就只剩 2 级那几张（攻击提升是 1 级、被筛掉）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await expect(panel.getByRole('heading', { name: '使用等级' }), '等级一组改成了上下限').toBeVisible(fast);
  const levelMin = panel.getByRole('spinbutton', { name: '等级下限' });
  const levelMax = panel.getByRole('spinbutton', { name: '等级上限' });
  await expect(levelMin, '等级下限输入').toBeVisible(fast);
  await expect(panel.getByRole('heading', { name: '星星（卡片使用费用）' }), '星星一组同样是上下限').toBeVisible(fast);
  await expect(panel.getByRole('spinbutton', { name: '星星下限' })).toBeVisible(fast);
  await levelMin.fill('2');
  await levelMax.fill('9');
  await expect(panel, '无标签 + 等级下限 + 等级上限').toContainText('已生效 3 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  const levelTitles = await titles();
  expect(levelTitles.length).toBeGreaterThan(0);
  expect(levelTitles).not.toContain('攻击提升');
  // 填反了（下限 > 上限）：面板写明这条没生效，整条区间也不计数（只剩「无标签」那一条）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await levelMax.fill('1');
  await expect(panel).toContainText('下限比上限大', fast);
  await expect(panel).toContainText('已生效 1 项', fast);
  await levelMax.fill('');
  await levelMin.fill('');
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  // 回到只有「无标签」那一条：刚打标签的那张不在，别的还在（不比件数——前面的用例会往库里增删作品）。
  await expect(page.locator('.work-card').filter({ hasText: '攻击提升' })).toHaveCount(0, fast);
  expect((await titles()).length).toBeGreaterThan(0);

  // 作者筛选：操作与标签一致。作者名不写死（内置作品的作者是「内置」，玩家新造的是「本地创作者」，
  // 取决于此前哪些用例跑过），这里直接从作者列表里取第一个来验。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await panel.getByRole('checkbox', { name: '无标签' }).uncheck(fast);
  await expect(panel.getByRole('heading', { name: '作者' }), '作者一组').toBeVisible(fast);
  await expect(panel, '撤掉无标签后没有生效条件').toContainText('已生效 0 项', fast);
  const candidateCount = await panel.locator('.work-filter-authors .checkbox-label').count();
  const firstAuthor = (await panel.locator('.work-filter-authors .checkbox-label').first().innerText()).trim();
  await panel.getByLabel('按作者文字筛作者').fill(firstAuthor);
  const authorBox = panel.getByRole('checkbox', { name: firstAuthor });
  await expect(authorBox, '作者搜索框只留下这一个作者').toBeVisible(fast);
  await expect(panel.locator('.work-filter-authors .checkbox-label'), '候选只剩这一位').toHaveCount(1, fast);
  await authorBox.check(fast);
  await expect(panel, '作者一条就算一条').toContainText('已生效 1 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  // 作者这一组是不是真在筛？看「撤掉作者一条」前后列表的变化，而不是把作者名或件数写死
  // （内置作品的作者都是「内置」，只勾这一位时列表可能一张不少）。
  const withAuthor = await titles();
  await page.getByRole('button', { name: /排序 · 筛选/ }).click(fast);
  await authorBox.uncheck(fast);
  await expect(panel, '取消作者后没有生效条件').toContainText('已生效 0 项', fast);
  await page.getByRole('button', { name: '完成', exact: true }).click(fast);
  const dropped = (await titles()).filter(title => !withAuthor.includes(title));
  if (candidateCount > 1) {
    // 库里作者不止一位时，只勾一位作者必然筛走别的作者的作品。
    expect(dropped.length, `作者有 ${candidateCount} 位，筛走的作品不该为 0`).toBeGreaterThan(0);
  }
  expect(new Set(withAuthor).size).toBe(withAuthor.length);

  // 其它标签页：三组卡片属性排序禁用并写明原因，作者与标签筛选照常可用。
  // （面板是模态的，标签页在它后面点不到：必须先关面板再切标签页。）
  await tab('储备效果').click();
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await expect(panel.getByRole('radio', { name: '卡片类型（卡片）' })).toBeDisabled();
  await expect(panel.getByRole('radio', { name: '星星（卡片）' })).toBeDisabled();
  await expect(panel).toContainText('这类作品没有卡片属性可筛');
  await expect(panel.getByRole('heading', { name: '作者' })).toBeVisible();
  await panel.getByRole('radio', { name: '名称' }).check();
  await page.getByRole('button', { name: '清除排序与筛选', exact: true }).click();
  await expect(panel.getByRole('button', { name: '清除排序与筛选', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await tab('全部').click();
  await expect(page.getByRole('button', { name: '管理作品', exact: true })).toBeVisible();
  await expect(panel).toHaveCount(0);
});


// FB-042：导入内容包现在可以一次选多份，并先弹「选择要导入的作品」。
// DEV-188：那块勾选面板换成了通用作品选择窗口（work-picker.spec 钉窗口本身，这里钉导入这条落点）。
test('importing several packs lets the player pick works, with references auto-checked and overwrites flagged (FB-042)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const work = (title: string) => page.locator('.work-card').filter({ hasText: title });
  const tab = (name: string) => page.locator('.workshop-filter .tabs button').filter({ hasText: name }).first();
  const packJson = (name: string, definitions: unknown[]) => ({
    name: `${name}.json`, mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'orange-forge', version: 2, name, definitions })),
  });
  const reserve = { id: 'fb042-res', kind: 'reserve', name: '联动储备', description: '被新卡片引用', author: '试玩者', revision: 1, stacking: 'cross', unit: 'turn', scripts: [] };
  const fresh = { id: 'fb042-new', kind: 'card', name: '联动卡片', description: '要一起带上被引用的储备', author: '试玩者', revision: 1, cardType: 'boost', cost: 1, level: 1, maxCopies: 3, hyper: false,
    scripts: [{ event: 'onPlay', id: 's1', body: [{ op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'fb042-res', duration: { op: 'literal', value: 2 }, layers: { op: 'literal', value: 1 } }] }] };
  const stale = { id: 'seed-brave', kind: 'card', name: '攻击提升', description: '同名同 ID 的老内容，导入会覆盖本机那一份', author: '试玩者', revision: 1, cardType: 'boost', cost: 2, level: 1, maxCopies: 3, hyper: false, scripts: [] };
  const tagged = { id: 'fb042-tag', kind: 'reserve', name: '顺手储备', description: '来自第二份内容包', author: '试玩者', revision: 1, stacking: 'stack', unit: 'chapter', tags: ['批量导入'], scripts: [] };

  await page.locator('input[accept*=".ojpack"]').setInputFiles([packJson('联动包', [stale, fresh, reserve]), packJson('顺手包', [tagged])]);
  const panel = page.getByRole('dialog', { name: '选择要导入的作品' });
  await expect(panel).toBeVisible();
  // FB-123（真人 2026-11-30）：「几项来自几个包」那句清单说明收在弹窗标题后的问号里，只在悬停时显示。
  await expect(panel.locator('.section-heading .help-tip')).toHaveAttribute('title', /4 项作品来自 2 个内容包/);
  await expect(panel.locator('.work-picker-row')).toHaveCount(4);
  // 会覆盖现有作品的那一项：标出来、默认不勾。
  const overwrite = panel.locator('.work-picker-row').filter({ hasText: '攻击提升' });
  await expect(overwrite.locator('.work-picker-badge.is-overwrite')).toContainText('会覆盖现有作品');
  await expect(overwrite.getByRole('checkbox')).not.toBeChecked();
  // 被引用而没有替身的那份：随引用作品自动勾选（复选框锁住），并写明是谁引用了它。
  const referenced = panel.locator('.work-picker-row').filter({ hasText: '联动储备' });
  await expect(referenced.getByRole('checkbox')).toBeChecked();
  await expect(referenced.getByRole('checkbox')).toBeDisabled();
  await expect(referenced.locator('.work-picker-forced')).toContainText('随引用作品自动勾选');
  await expect(referenced.locator('.work-picker-forced')).toContainText('联动卡片');
  await expect(panel.getByRole('button', { name: /^导入所选（/ })).toHaveText('导入所选（3 项）');

  // 搜索框与作品种类页签：只影响列出来的那些行（勾选状态不变）。
  // DEV-188：页签扁平化——卡片按六种种类各自成页（这里两件都是增益卡），不再单独列「卡片」。
  const pickTab = (name: string) => panel.locator('.work-picker-tabs button').filter({ hasText: name }).first();
  const importButton = panel.getByRole('button', { name: /^导入所选（/ });
  const row = (title: string) => panel.locator('.work-picker-row').filter({ has: page.locator('strong', { hasText: title }) });
  await panel.getByLabel('按名称、ID、作者、标签或说明搜索').fill('顺手');
  await expect(panel.locator('.work-picker-row')).toHaveCount(1);
  await panel.getByLabel('按名称、ID、作者、标签或说明搜索').fill('');
  await pickTab('增益').click();
  await expect(panel.locator('.work-picker-row')).toHaveCount(2);
  await expect(row('联动卡片').getByRole('checkbox')).toBeChecked();
  await expect(row('攻击提升').getByRole('checkbox')).not.toBeChecked();
  await expect(importButton).toHaveText('导入所选（3 项）');
  await pickTab('储备效果').click();
  await expect(panel.locator('.work-picker-row')).toHaveCount(2);
  await pickTab('全部作品').click();
  // 取消勾选引用方 → 被引用的那项跟着松开（面板说明里写的就是这件事）。
  await row('联动卡片').getByRole('checkbox').uncheck();
  await expect(row('联动储备').getByRole('checkbox')).not.toBeChecked();
  await expect(row('联动储备').getByRole('checkbox')).toBeEnabled();
  await expect(row('联动储备')).not.toContainText('随引用作品自动勾选');
  await expect(importButton).toHaveText('导入所选（1 项）');
  await row('联动卡片').getByRole('checkbox').check();
  await expect(row('联动储备').getByRole('checkbox')).toBeDisabled();
  await expect(panel.locator('.work-picker-summary')).toContainText('1 项因被引用自动勾选');
  await expect(importButton).toHaveText('导入所选（3 项）');
  // 一键勾选：把默认放弃的「会覆盖」那项也带上，摘要里要写明会覆盖几项。
  await panel.getByRole('button', { name: '勾选当前结果', exact: true }).click();
  await expect(importButton).toHaveText('导入所选（4 项）');
  await expect(panel.locator('.work-picker-summary')).toContainText('其中 1 项会覆盖现有作品');
  await row('攻击提升').getByRole('checkbox').uncheck();
  await expect(importButton).toHaveText('导入所选（3 项）');
  // 一键取消：当前结果全放开，被引用的那项也一起松开，这时确认按钮不可点。
  await panel.getByRole('button', { name: '取消勾选当前结果', exact: true }).click();
  await expect(importButton).toHaveText('导入所选（0 项）');
  await expect(importButton).toBeDisabled();
  await panel.getByRole('button', { name: '勾选当前结果', exact: true }).click();
  await row('攻击提升').getByRole('checkbox').uncheck();

  await importButton.click();
  await expect(page.getByRole('status')).toContainText('已导入 3 项作品');
  await expect(page.getByRole('status')).toContainText('另有 1 项未勾选、没有导入');
  await expect(page.getByRole('dialog', { name: '选择要导入的作品' })).toHaveCount(0);

  // 勾上的三项都进来了；被放弃的那份仍是本机原样（没有因为这次导入而 +1）。
  await expect(work('联动卡片')).toHaveCount(1);
  await expect(work('顺手储备')).toHaveCount(1);
  await tab('储备效果').click();
  await expect(work('联动储备')).toHaveCount(1);
  await tab('卡片').click();
  await page.getByPlaceholder('搜索作品').fill('攻击提升');
  // FB-060 之后那一行的类型标签换成与主页「随机作品」同一条词条（「卡片 · 第 N 版」），
  // 修订号不再包在内层 span 里，所以这里直接读整条小标签、抠出数字。
  const revision = await work('攻击提升').locator('.small-label').innerText();
  await tab('全部').click();
  await page.getByPlaceholder('搜索作品').fill('');
  expect(Number(revision.replace(/\D/g, ''))).toBeGreaterThanOrEqual(1);

  // 只有一份内容包、里面只有一项作品时不拦（FB-040 那条单作品导入的老路）。
  await page.locator('input[accept*=".ojpack"]').setInputFiles(packJson('单独一份', [{ ...tagged, id: 'fb042-solo', name: '单独一份', tags: [] }]));
  await expect(page.getByRole('dialog', { name: '选择要导入的作品' })).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('已导入「单独一份」的 1 项内容');
  await expect(work('单独一份')).toHaveCount(1);
});


// FB-060（真人 2026-11-12 18:29）：工坊那一行只显示名字与作者，看不出这件作品是什么样子、写了什么。
// 改成与主页「随机作品」同一批内容（小图 / 类型与修订号 / 名称 / 说明 / 作者），排版仍是一行行。
test('the work library rows show the same content as the home showcase (FB-060)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const row = page.locator('.work-card').filter({ hasText: '获得星星' }).first();
  await expect(row, '内置卡片那一行在').toBeVisible();
  // 小图：卡片 / 角色走卡面（有插画用插画、没有用占位图形），地图走棋盘整体外观（FB-010：棋盘不随主题变色）。
  await expect(row.locator('.work-card-art .card-art'), '行里有小图').toBeVisible();
  // 类型与修订号：与主页那条词条同一份（「卡片 · 第 N 版」）。
  await expect(row.locator('.small-label')).toHaveText(/卡片 · 第 \d+ 版/);
  // 名称与说明：与主页一样，正文里有作品说明（不再只有名字与作者）。
  await expect(row.locator('h3')).toHaveText('获得星星');
  await expect(row.locator('.work-card-desc')).toContainText('获得 5 颗星星');
  // 行尾仍是作者与「编辑」入口。
  await expect(row.locator('.work-card-footer')).toContainText('内置');
  // 作品 ID 只进悬停提示，不进正文（正文塞 ID 会把「按可见文本筛选」那一类用法带歪）。
  await expect(row).toHaveAttribute('title', /作品 ID：seed-pocket/);
  await expect(row.locator('.work-card-info'), '正文里没有 ID').not.toContainText('seed-pocket');
  // 没有说明的作品用主页那句「还没有写作者说明」兜底，不留空行。
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await expect(page.locator('.work-card-desc').filter({ hasText: '还没有写作者说明' }).first(), '没说明的作品也有兜底那句').toBeVisible();
  // 排版按真人要求仍是「一行行」，但那一行内部必须是**图左文右**：
  // 光断言 display:flex 兜不住方向（styles.css 里几个媒体查询都给 .work-card 定过 flex-direction:column，
  // 实测 1440 宽下就成了竖排堆），所以这里既断言计算样式里的方向、也比一次 boundingBox。
  await expect(row, '那一行是横排').toHaveCSS('flex-direction', 'row');
  const artBox = await row.locator('.work-card-art').boundingBox();
  const infoBox = await row.locator('.work-card-info').boundingBox();
  expect(artBox, '小图有位置').not.toBeNull();
  expect(infoBox, '文字块有位置').not.toBeNull();
  expect(artBox!.x, '小图在文字块左边').toBeLessThan(infoBox!.x);
  expect(Math.abs(artBox!.y - infoBox!.y), '小图与文字块大致同一水平带').toBeLessThan(40);
  await page.screenshot({ path: '.cache/screenshots/第二十九波/light-03-作品库一行的内容.png' });
});
// FB-104（真人 2026-11-25 01:09：「让不同的标签显示不同颜色……注意控制颜色范围，不要出现可视性太差的颜色」）。
// 这里不写死「某标签 = 某色」，钉的是那条口径本身：同一个标签在每一处同一颗色、不同标签各一颗色、
// 每一颗都是浅底深字（对比度 ≥ 4.5）。色相算法与散度在 tests/tag-palette.test.ts 钉。
test('a tag keeps the same readable colour in the editor and in the work library (FB-104)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  // 三串固定的标签名（哈希出来的色相彼此拉开 80 度以上），不用时间戳：颜色是标签文字决定的，
  // 用随机名字就变成「赌三串随机字不撞色」了。
  const tags = ['范围伤害', '攻击提升', '礼物'];
  // 从「新卡片」起步：内置那张「攻击提升」本来就带标签，颗数判据会偏。
  const work = `标签颜色测试${Date.now()}`;
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill(work);
  for (const tag of tags) {
    await page.getByRole('button', { name: '添加标签', exact: true }).click();
    await page.getByLabel('新标签名称').fill(tag);
    await page.getByLabel('新标签名称').press('Enter');
  }
  const chips = page.locator('.tag-editor-chip');
  await expect(chips, '三颗标签都挂上了').toHaveCount(tags.length);
  const editorColors = new Map<string, { background: string; color: string }>();
  for (const tag of tags) {
    const chip = chips.filter({ hasText: `#${tag}` });
    const read = await chip.evaluate(node => ({ background: getComputedStyle(node).backgroundColor, color: getComputedStyle(node).color }));
    editorColors.set(tag, read);
    expect(contrastRatio(read.color, read.background), `编辑页「${tag}」这颗对比不足：${read.color} on ${read.background}`).toBeGreaterThanOrEqual(4.5);
  }
  expect(new Set([...editorColors.values()].map(item => item.background)).size, '三颗标签挤成同一颗色').toBe(tags.length);
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByPlaceholder('搜索作品').fill(work);
  for (const tag of tags) {
    const chip = page.locator('.work-card .tag-chips em').filter({ hasText: `#${tag}` });
    await expect(chip, `作品库里应有「${tag}」这颗`).toHaveCount(1);
    const background = await chip.evaluate(node => getComputedStyle(node).backgroundColor);
    expect(background, `作品库里「${tag}」的颜色与编辑页那一份不一致`).toBe(editorColors.get(tag)!.background);
  }
});

// FB-106（真人 2026-11-25 01:13：「作者筛选和标签筛选被挤到两列很窄的列中去，且有大量文本说明占地方。
// 将目前的四个模块改为水平分布（每个占用一行，高度可变，不过标签和作者这种会动态增长的需要保持固定高度+滚动条
// 的样式）且各自都能折叠展开（窗口需要支持滚动），且删除窗口内的文本说明」）。
// 这四条逐条量：一行一块并铺满整行、两块会长高的列表固定高度＋滚动条、每块能折叠展开、面板自己能滚，
// 再加「窗口内没有那几句通用说明」。悬停提示（title）不在窗口里占地方，不作删除对象。
test('the sort and filter panel stacks one collapsible module per row and keeps long lists a fixed height (FB-106)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '排序与筛选' });
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await expect(panel).toBeVisible();
  const rows = panel.locator('.work-filter-rows .work-filter-group');
  // 排序 / 卡片属性 / 只读 / 作者 / 标签：一行一块（改前是三列网格，作者与标签挤在第三列的两条窄列里）。
  await expect(rows, '面板里的模块数').toHaveCount(5);
  const panelBox = (await panel.boundingBox())!;
  let previousBottom = -1;
  for (let index = 0; index < 5; index++) {
    const row = rows.nth(index);
    const box = (await row.boundingBox())!;
    expect(box.width, `第 ${index + 1} 块应横向铺满这一行`).toBeGreaterThan(panelBox.width * 0.85);
    expect(box.y, `第 ${index + 1} 块应排在上一块下面`).toBeGreaterThanOrEqual(previousBottom - 1);
    previousBottom = box.y + box.height;
    await expect(row.locator('> summary'), `第 ${index + 1} 块要有可点的折叠行首`).toHaveCount(1);
  }
  // 窗口内的文本说明删掉了：开头那句与「同组是或、组间是且」那句、排序那组的字段说明、等级与星星那两句。
  await expect(panel).not.toContainText('同时生效，只改这里的显示顺序');
  await expect(panel).not.toContainText('同组条件之间');
  await expect(panel).not.toContainText('按卡片类型、等级、星星排序只在');
  await expect(panel).not.toContainText('卡片上那枚星星就是使用费用');
  // 会随内容增长的两块：固定高度＋滚动条，且两块同高（以前标签一多就把那一列顶高，两列高度互不相干）。
  const heights: number[] = [];
  for (const selector of ['.work-filter-authors .work-filter-choices', '.work-filter-tags .work-filter-choices']) {
    const list = panel.locator(selector);
    const box = (await list.boundingBox())!;
    const style = await list.evaluate(node => ({ overflowY: getComputedStyle(node).overflowY, height: getComputedStyle(node).height }));
    expect(box.height, `${selector} 高度不固定`).toBeGreaterThan(120);
    expect(box.height, `${selector} 高度超出预期`).toBeLessThanOrEqual(170);
    expect(style.overflowY, `${selector} 该有滚动条`).toBe('auto');
    heights.push(box.height);
  }
  expect(heights[0], '作者与标签两块高度不一致').toBe(heights[1]);
  // 在标签搜索框里打字（候选从多条变成 0 条）也不改变那块的高度。
  await panel.getByLabel('按标签文字筛标签').fill('没有这种标签');
  await expect(panel.locator('.work-filter-tags .work-filter-choices')).toContainText('没有匹配的标签');
  expect((await panel.locator('.work-filter-tags .work-filter-choices').boundingBox())!.height, '标签候选变少时那块塌了').toBe(heights[1]);
  await panel.getByLabel('按标签文字筛标签').fill('');
  // 面板自己滚动（模块变多也不至于把「完成」那颗顶出窗口）。
  const scroll = await panel.evaluate(node => ({ overflowY: getComputedStyle(node).overflowY, maxHeight: getComputedStyle(node).maxHeight }));
  expect(scroll.overflowY, '面板不支持滚动').toBe('auto');
  expect(scroll.maxHeight, '面板没有限高').not.toBe('none');
  // 折叠展开：收起作者那一块 → 正文消失、那一行变矮；再点回来又复原，筛选本身照旧能用。
  const authors = panel.locator('.work-filter-group.work-filter-authors');
  const before = (await authors.boundingBox())!.height;
  await authors.locator('> summary').click();
  await expect(authors.locator('.work-filter-body'), '折叠后正文应收起').toBeHidden();
  expect((await authors.boundingBox())!.height, '折叠后那一行没变矮').toBeLessThan(before);
  await authors.locator('> summary').click();
  await expect(panel.getByLabel('按作者文字筛作者'), '展开后又能填了').toBeVisible();
  // 折叠状态不影响其它块：卡片属性那块仍点得动。
  await panel.getByRole('checkbox', { name: '陷阱', exact: true }).check();
  await expect(panel).toContainText('已生效 1 项');
  await page.getByRole('button', { name: '清除排序与筛选', exact: true }).click();
  await expect(panel.getByRole('button', { name: '清除排序与筛选', exact: true })).toBeDisabled();
});

// FB-108（真人 2026-11-25 01:19：「在工坊的筛选条件中新增“只读/非只读”」）。
// 只读这件从 `/api/library` 直接灌（`locked` 是 FB-040 那一条已入库的字段），三档逐条验：
// 只读 → 只剩带只读徽标的；非只读 → 徽标那颗被筛走、其余照旧；不限 → 全部回来。计数「已生效几项」跟着走。
test('the work library can filter works by read-only state (FB-108)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const locked = { kind: 'card', id: 'fb108-locked', name: '只读筛选测试', author: '作者甲', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, locked: true, scripts: [] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: locked.name, definitions: [locked] } });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '排序与筛选' });
  const rows = () => page.locator('.work-card');
  const allTitles = await rows().allInnerTexts();
  const readOnlyRows = () => page.locator('.work-card .work-lock-badge');

  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  // 三档的可选名在面板里都唯一（排序那一组的单选是「不排序／名称／作者／…」）。
  const readOnlyChoice = (label: string) => panel.getByRole('radio', { name: label, exact: true });
  // ① 只读：只剩这件带徽标的作品。
  await readOnlyChoice('只读').check();
  await expect(panel).toContainText('已生效 1 项');
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(rows().filter({ hasText: '只读筛选测试' })).toHaveCount(1);
  await expect(rows(), '只读这一档筛出了别的作品').toHaveCount(1);
  await expect(readOnlyRows()).toHaveCount(1);
  // ② 非只读：徽标那颗被筛走，其余仍在（库里本来就没有别的只读作品时，这一档＝全表减去那一条）。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await readOnlyChoice('非只读（可编辑）').check();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(rows().filter({ hasText: '只读筛选测试' })).toHaveCount(0);
  await expect(readOnlyRows(), '非只读这一档还留着只读作品').toHaveCount(0);
  expect((await rows().allInnerTexts()).length).toBe(allTitles.length - 1);
  // ③ 不限：全部回来，计数也归零。
  await page.getByRole('button', { name: /排序 · 筛选/ }).click();
  await readOnlyChoice('不限（只读与可编辑都要）').check();
  await expect(panel).toContainText('已生效 0 项');
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(rows(), '回到不限').toHaveCount(allTitles.length);
  // 收尾清理：只读筛选测试这件留在库里会让同 worker 后面按「只读」筛的用例多算一颗。
  expect((await request.delete('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { ids: [locked.id] } })).ok()).toBe(true);
});

// FB-117（真人 2026-11-28 02:49：「目前有些地方的按键或其它元素等会随着整个页面移动而滚动，保留固定在页面上/下方
// 可能会更易于使用。例如说，工坊界面里上面的新建、管理、搜索筛选排序等等。具体范围需要进一步明确」）。
// 改前实测（1440 宽、内置十件作品那一屏）：文档高 1613、窗口 917，`.workshop-create-strip`（顶 232、高 39）与
// `.workshop-filter`（顶 299、高 49）两条都是 `position:static`，从 .workshop-page 到 body 一路 overflow:visible、
// 没有滚动容器（取证 .cache/fb115/probe-before.json）——滚到列表底部（scrollY 696）时那 88px 控件全滚出窗口顶，
// 想换个搜索词或切个标签得先滚回顶上。这一波只做 dev 点名的这一屏，钉四件事：
// ① 滚下去之后那一整块（新建四颗＋类型标签／搜索／「管理作品」／排序·筛选，以及打开管理之后那一排批量操作）
//    仍贴在窗口顶上（top 贴 0）且里面每一颗都点得到；
// ② 它必须是不透明的一整块：在它的下边缘取一点，命中的得是这一块里的元素，不能是从底下透上来的作品行；
// ③ 整块高度不能超过窗口的三分之一，否则「吸住」等于把列表挤没了；窗口顶上那条「内容工坊＋导入内容包／导出工坊／
//    卡组预设」标题行仍随页面滚（低频动作，吸住要多占 48px），这条也顺手钉住别被后面的人改成吸顶；
// ④ 手机档（≤680）不吸：那一屏新建四颗会换行、标签那一排实测 133px 高（整块 230px），吸住就没地方看作品了。
// ⑤ 追加修正（真人 2026-11-28 03:31：「需要将工坊中“管理作品”按钮放到“排序/筛选”旁边」）：那颗开关从页头那一排
//    搬进筛选行，钉它与「排序 · 筛选」同一条水平线、紧挨在其左边（不是各排一头）、仍在吸顶这一块里且滚到底点得到，
//    同时钉页头那一排不再放它（只剩导入内容包／导出工坊／卡组预设那三颗）。
test('the workshop keeps its create, search and sort rows pinned while the list scrolls (FB-117)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const bar = page.locator('.workshop-library-bar');
  await expect(bar.locator('.workshop-create-strip'), '新建那一排不在吸顶的这一块里').toBeVisible();
  await expect(bar.locator('.workshop-filter'), '标签／搜索／排序·筛选那一排不在吸顶的这一块里').toBeVisible();
  const tall = await page.evaluate(() => ({ document: document.documentElement.scrollHeight, window: innerHeight }));
  expect(tall.document, `这一屏文档只有 ${tall.document}px，比窗口 ${tall.window}px 还矮，量不出滚动`).toBeGreaterThan(tall.window + 200);
  // 标题行不在这一块里：dev 说的是「上面的新建、管理、搜索筛选排序」那一排控件，标题行仍随页面走（见上面第 ③ 条口径）。
  await expect(bar.locator('.page-heading'), '页头标题行被一起吸住了').toHaveCount(0);

  // ⑤ 「管理作品」这一颗现在落在筛选行里，与「排序 · 筛选」并排紧挨（改前它在页头那一排，离得远、还会随整页滚走）。
  const manage = bar.locator('.workshop-filter').getByRole('button', { name: '管理作品', exact: true });
  const sort = bar.locator('.workshop-filter').getByRole('button', { name: /排序 · 筛选/ });
  await expect(manage, '「管理作品」没落在「排序 · 筛选」那一行里').toHaveCount(1);
  const manageBox = (await manage.boundingBox())!, sortBox = (await sort.boundingBox())!;
  expect(Math.abs((manageBox.y + manageBox.height / 2) - (sortBox.y + sortBox.height / 2)), `「管理作品」与「排序 · 筛选」不在同一条水平线上（${Math.round(manageBox.y)} 对 ${Math.round(sortBox.y)}）`).toBeLessThan(4);
  const gap = sortBox.x - (manageBox.x + manageBox.width);
  expect(gap, `「管理作品」没紧挨在「排序 · 筛选」左边（中间空 ${Math.round(gap)}px）`).toBeGreaterThanOrEqual(0);
  expect(gap, `「管理作品」与「排序 · 筛选」之间空 ${Math.round(gap)}px，不算「旁边」`).toBeLessThan(30);
  await expect(page.locator('.page-heading').getByRole('button', { name: '管理作品', exact: true }), '页头那一排还留着一颗「管理作品」').toHaveCount(0);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toHaveCSS('position', 'sticky');
  const pinned = (await bar.boundingBox())!;
  expect(pinned.y, `滚到列表底部之后那一整块跑到 y=${Math.round(pinned.y)}，没有贴在窗口顶上`).toBeLessThanOrEqual(1);
  expect(pinned.height, `那一整块高 ${Math.round(pinned.height)}px，超过窗口三分之一，列表没地方看了（窗口 ${tall.window}px）`)
    .toBeLessThan(tall.window / 3);
  // ① 里面的控件在滚到底之后仍然点得到（真人要的正是这个）。
  for (const name of ['新卡片', '新角色', '新地图', '新储备效果']) await expect(bar.getByRole('button', { name, exact: true })).toBeInViewport();
  await expect(bar.getByRole('button', { name: /排序 · 筛选/ })).toBeInViewport();
  await expect(bar.getByRole('button', { name: '管理作品', exact: true }), '滚到底之后「管理作品」点不到').toBeInViewport();
  await expect(bar.getByPlaceholder('搜索作品')).toBeInViewport();
  // ② 不透明、且列表不会从缝里透上来。
  const paint = await bar.evaluate(node => ({ background: getComputedStyle(node).backgroundColor, shadow: getComputedStyle(node).boxShadow }));
  expect(paint.background, '吸顶那一块是透明的，列表会从它底下透出来').not.toBe('rgba(0, 0, 0, 0)');
  expect(paint.shadow, '吸顶那一块下沿没有分隔线，吸住时看不出列表被压在下面').not.toBe('none');
  const through = await bar.evaluate(node => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 2);
    return { hit: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 40)}` : '(空)', inside: !!(hit && node.contains(hit)) };
  });
  expect(through.inside, `那一整块的下边缘上命中的是 ${through.hit}，列表从吸顶块底下透上来了`).toBe(true);
  // 打开「管理作品」之后那一排批量操作也落在这一块里（勾选到一半还能就地删除），那颗开关本身也还在原位。
  await manage.click();
  await expect(bar.locator('.work-management')).toBeVisible();
  await expect(bar.locator('.work-management').getByRole('button', { name: /删除/ })).toBeInViewport();
  await expect(bar.locator('.workshop-filter').getByRole('button', { name: '退出管理', exact: true }), '切成管理之后那颗开关跑掉了').toBeInViewport();
  await page.getByRole('button', { name: '退出管理', exact: true }).click();

  // ④ 手机档不吸顶（那一屏那块太高，吸住就没地方看作品）。
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bar).toHaveCSS('position', 'static');
  await expect(bar.getByRole('button', { name: '新卡片', exact: true })).toBeVisible();
});
