import { test, expect } from './fixtures';
import { mkdirSync } from 'node:fs';
import { createGraph } from '../../src/shared/graph/types';
// FB-109（真人 2026-11-25 01:21）：这一份里的颜色量法（读数 → 色相／对比度）与 FB-103 那两条共用同一个助手文件。
import { artAreas, artAreaProblems, contrastRatio, hueGap, hueInBand, parseRgb, rgbToHsl, SQUARE_WEBP } from './art-fixtures';




test('active form uses input + infinity checkbox without overrunning the title', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新建主动效果', exact: true }).click();
  await expect(page.locator('.character-attribute input[type="number"]').first()).toBeVisible();
  const box = await page.locator('.character-attribute input[type="number"]').first().boundingBox();
  expect(box!.width).toBeLessThan(200);
  // DEV-252（真人 2026-12-27）：新建主动效果的冷却单位默认「轮次」（原先默认「回合」）；
  // 现有作品各自存着显式的值，只有新建这一档换默认。
  // （那颗下拉的标签包着 select，getByLabel 会把选项文字也算进标签文本里——按可及名称认它。）
  await expect(page.getByRole('combobox', { name: '冷却单位', exact: true })).toHaveValue('round');
  await page.screenshot({ path: '.cache/active-form.png', fullPage: true });
});

// DEV-242：给作品附加了作品库里的独立主动效果后保存——被引的那件不在「当前这一件」的包里，
// 也不该报「引用的主动效果不存在」（这条跨作品引用收在 validateReferences 按目录判，而非单包）。
test('DEV-242 a work attached to a library active saves without a missing-reference error', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const post = (definitions: unknown[]) => request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '附加走查', definitions } });
  const active = { kind: 'active', id: 'attach-active', name: '附加用主动效果', author: '', revision: 1, description: '', scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  const gift = { kind: 'card', id: 'attach-gift', name: '附加走查礼物', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], activeIds: ['attach-active'] };
  const activeRes = await post([active]);
  expect(activeRes.ok(), await activeRes.text()).toBe(true);
  const giftRes = await post([gift]);
  expect(giftRes.ok(), await giftRes.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: '附加走查礼物', exact: true }).click();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
});

test('attached active effects can be cleared after deselecting all', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const active = { kind: 'active', id: 'clear-attach-active', name: '清除附连用主动效果', author: '', revision: 1, description: '', scripts: [], activeType: 'normal', level: 1, cost: 0, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  const gift = { kind: 'card', id: 'clear-attach-gift', name: '清除附连用礼物', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], activeIds: [active.id] };
  const saved = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '清除附连用走查', definitions: [active, gift] } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: gift.name, exact: true }).click();
  const trigger = page.locator('.work-picker-trigger').filter({ hasText: active.name });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '附加主动效果（最多 3 个）', exact: true });
  await expect(dialog).toBeVisible();
  const checkbox = dialog.getByRole('checkbox', { name: `选择 ${active.name}`, exact: true });
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  const apply = dialog.getByRole('button', { name: '完成（0 项）', exact: true });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '附加主动效果（最多 3 个） 选择独立主动效果作品', exact: true })).toHaveText('选择独立主动效果作品');
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()),
    page.getByRole('button', { name: '保存作品', exact: true }).click(),
  ]);
  const library = await (await request.get('/api/library')).json();
  const stored = library.definitions.find((definition: { id: string }) => definition.id === gift.id);
  expect(stored.activeIds ?? []).toEqual([]);
});

// DEV-243（B1）：卡面（手牌卡 / 角色卡）说明之后单开的一块——作品附加的独立主动效果一览。
// 这里量工坊实时预览那份角色卡面（等待室「你的角色」与明细里嵌的是同一份组件）。
test('DEV-243 B1: the card face shows a work\'s attached actives as a separate block', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const post = (definitions: unknown[]) => request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '卡面走查', definitions } });
  const active = { kind: 'active', id: 'face-active', name: '卡面主动效果', author: '', revision: 1, description: '', scripts: [], activeType: 'normal', level: 2, cost: 1, maxUses: 3, cooldownAmount: 1, cooldownUnit: 'turn' };
  const character = { kind: 'character', id: 'face-character', name: '卡面走查角色', author: '', revision: 1, description: '一段介绍。', scripts: [], role: 'player', hp: 5, handKeep: 3, cardUses: 1, atk: 0, def: 0, evd: 0, rec: 5, hyperId: 'seed-hyper', activeIds: ['face-active'] };
  const res = await post([active, character]);
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: '卡面走查角色', exact: true }).click();
  const block = page.locator('.live-card-preview .active-face-block');
  await expect(block).toBeVisible();
  await expect(block).toContainText('卡面主动效果');
  await expect(block).toContainText('通常');
  await expect(block).toContainText('✦1 · LV.2');
  await expect(block).toContainText('3次');
  await expect(block).toContainText('回合');
  // 那一块确实是「浅底细框」而不是裸文本：边框与底色都在（宽度不随主题变）。
  await expect(block).toHaveCSS('border-top-width', '1px');
  await expect(block).toHaveCSS('border-top-style', 'solid');
});

// DEV-243（A3）：明细弹窗里单开一节「主动效果」，紧跟卡文（介绍）之后、排在「关联作品」之前；
// 行式同关联作品（跳转链接 + 小字标签）+ 行内状态摘要。
test('DEV-243 A3: the work details list attached actives right after the description', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const post = (definitions: unknown[]) => request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '明细走查', definitions } });
  const active = { kind: 'active', id: 'detail-active', name: '明细主动效果', author: '', revision: 1, description: '', scripts: [], activeType: 'battle', level: 1, cost: 0, maxUses: 'infinite', cooldownAmount: 2, cooldownUnit: 'round' };
  const character = { kind: 'character', id: 'detail-character', name: '明细走查角色', author: '', revision: 1, description: '一段介绍。', scripts: [], role: 'player', hp: 5, handKeep: 3, cardUses: 1, atk: 0, def: 0, evd: 0, rec: 5, hyperId: 'seed-hyper', activeIds: ['detail-active'] };
  const res = await post([active, character]);
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  // 右键＝长按同一档（useInspectPress），点开这件作品的明细。
  await page.locator('.work-card', { hasText: '明细走查角色' }).click({ button: 'right' });
  const dialog = page.locator('.content-details');
  await expect(dialog).toBeVisible();
  const section = dialog.locator('section').filter({ has: page.getByRole('heading', { name: '主动效果', exact: true }) });
  await expect(section).toContainText('明细主动效果');
  await expect(section).toContainText('战斗');
  await expect(section).toContainText('∞次');
  await expect(section).toContainText('轮次');
  // 位置：「主动效果」一节紧跟卡文（作者说明）之后、排在「关联作品」之前。
  const headings = await dialog.locator('h3').allTextContents();
  const descIndex = headings.indexOf('作者说明');
  const activeIndex = headings.indexOf('主动效果');
  const relatedIndex = headings.indexOf('关联作品');
  expect(activeIndex).toBeGreaterThan(descIndex);
  expect(activeIndex).toBeLessThan(relatedIndex);
});

// DEV-247（真人 2026-12-25）：主动效果的作品编辑页也加一份卡面预览——复用对局那颗 ActiveCard，
// 实例照 grantActive 的口径合成（满次数、起始冷却、可用），与局内刚发出的那颗同一副面孔：
// 次数不亮「不可用」、满次数时冷却行不显示（ActiveCard 自己的口径）。
test('DEV-247 the active work editor shows an active card-face preview', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  // DEV-248：说明里带上注释与引用链接——卡面那份要渲染成下划线标签，不能漏明文引用格式。
  const active = { kind: 'active', id: 'preview-active', name: '预览主动效果', author: '', revision: 1, description: '预览走查用说明：获得[星星](note:星辉的报酬)，参阅[环形地图](map:seed-orbit)。', scripts: [], activeType: 'battle', level: 2, cost: 3, maxUses: 5, cooldownAmount: 2, cooldownUnit: 'round' };
  const res = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: '预览走查', definitions: [active] } });
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: '预览主动效果', exact: true }).click();
  await expect(page.locator('.live-card-preview')).toHaveAttribute('aria-label', '主动效果卡面预览');
  const preview = page.locator('.live-card-preview .active-card');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('预览主动效果');
  await expect(preview).toContainText('战斗');
  await expect(preview).toContainText('✦ 3 · LV.2');
  await expect(preview).toContainText('5/5');
  await expect(preview).toContainText('预览走查用说明');
  // DEV-248：说明里的注释与引用链接渲染成下划线标签（与手牌卡／角色卡卡面同一档），
  // 明文引用格式（`(note:`／`(map:` 那截）不再漏在卡面上。
  await expect(preview.locator('.active-desc u')).toHaveText(['星星', '环形地图']);
  await expect(preview).not.toContainText('(note:');
  await expect(preview).not.toContainText('(map:');
  // 满次数 → 冷却行不显示（ActiveCard 自己的口径），与局内刚发出的那颗一致。
  await expect(preview).not.toContainText('轮次');
});

test('event graphs expose typed event ports and searchable object properties', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'event-parameters-card', name: '事件参数测试', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [{ event: 'onEffectRoll', body: [{ op: 'log', text: '骰子响应' }] }] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  await expect(editor.locator('.effect-node.entry')).toContainText('修正后骰点');
  await editor.getByRole('button', { name: '图设置', exact: true }).click();
  await editor.getByLabel('触发事件').selectOption('onDamage');
  await expect(editor.locator('.effect-node.entry')).toContainText('受伤单位');
  await expect(editor.locator('.effect-node.entry')).not.toContainText('骰子数量');
  await editor.getByRole('button', { name: '节点', exact: true }).click();
  await editor.getByLabel('搜索节点和属性').fill('获取属性');
  await editor.getByRole('button', { name: '获取属性', exact: true }).click();
  await expect(editor.locator('.effect-node').filter({ hasText: '获取属性' })).toBeVisible();
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  expect(library.definitions.find((d: {id: string}) => d.id === card.id).effectGraph.version).toBe(2);
});

// DEV-190（真人 2026-12-13）：以前只要打开作品的效果节点界面就算「进行了编辑」并自动存草稿；
// 改成作者真的改了图才标未保存、才自动存草稿。打开界面本身（含挂载时的迁移／签名同步回写）只同步草稿。
test('opening the effect graph of a saved work stays saved until the author changes something', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'draft-clean-card', name: '草稿干净卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: { version: 2, graphs: [createGraph('event', '使用', 'onPlay')], records: [], variables: [] } };
  const save = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 2, name: card.name, definitions: [card] } });
  expect(save.ok(), await save.text()).toBe(true);
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  // 只打开：仍是「已保存」——不标未保存、不自动存草稿。
  await expect(page.locator('.editor-state')).toHaveText('已保存');
  // 返回时不弹「有尚未保存的修改」的确认，也证明此刻没有未保存改动。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await expect(page.getByRole('heading', { name: '内容工坊', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `继续草稿 · ${card.name}`, exact: true })).toHaveCount(0);
  // 再进去，作者真的改了图（自动布局挪节点位置）才变未保存并自动存草稿。
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await editor.getByRole('button', { name: '自动布局', exact: true }).click();
  await expect(page.locator('.editor-state')).toHaveText('草稿已自动保存');
});

test('ordinary cards may add standard-event record graphs in the workshop (FB-020)', { tag: '@smoke' }, async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'ordinary-event-card', name: '普通事件订阅卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [{ event: 'onPlay', body: [{ op: 'log', text: '使用' }] }] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  // FB-024：事件图不提供常驻专用节点（已归入「常驻效果」大类，只在常驻图里可选）。
  await page.getByLabel('搜索节点和属性').fill('常驻属性修正');
  await expect(page.locator('.node-library-item', { hasText: '常驻属性修正' })).toHaveCount(0);
  await page.getByLabel('搜索节点和属性').fill('');
  // 复验口径：boost 这类普通卡片此前只能挂「使用卡片」，现在「新建图」里能看到标准受伤事件（在手记录）。
  const createGraph = editor.getByLabel('新建图');
  await expect(createGraph.locator('option[value="onDamage"]')).toHaveCount(1);
  await createGraph.selectOption('onDamage');
  await expect(editor.locator('.effect-node.entry').filter({ hasText: '入口' }).first()).toBeVisible();
});

test('card and character uploads fit their entire artwork into a square', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  for (const [kind, width, height] of [['卡片', 480, 240], ['角色', 240, 480]] as const) {
    await page.getByRole('button', { name: `新${kind}`, exact: true }).click();
    await page.getByRole('textbox', { name: '风味文本', exact: true }).fill('山上的灯还亮着。');
    await expect(page.locator('.live-card-preview .flavor-text')).toHaveText('山上的灯还亮着。');
    const png = await page.evaluate(({ width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.fillRect(0, 0, width, height);
      return canvas.toDataURL().split(',')[1];
    }, { width, height });
    await page.locator('input[type=file][accept^="image/"]').setInputFiles({ name: 'art.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.getByRole('status')).toContainText('256 × 256 WebP');
    const artwork = page.locator('.live-card-preview .card-art img');
    await expect(artwork).toHaveCSS('object-fit', 'contain');
    expect(await artwork.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const { width, height } = img.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
      return { square: width > 0 && Math.abs(width - height) < 0.1, size: [img.naturalWidth, img.naturalHeight], alpha: [alpha(128, 0), alpha(0, 128), alpha(128, 255), alpha(255, 128)] };
    })).toEqual({ square: true, size: [256, 256], alpha: width > height ? [0, 255, 0, 255] : [255, 0, 255, 0] });
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '返回作品库' }).click();
  }
});

// FB-145（真人 2026-12-20）：角色卡面也认作者主动添加的换行——手牌卡面、角色卡面与明细窗口统一成
// white-space:pre-wrap 那档。角色这份实时预览与等待室「你的角色」、作品明细里嵌的是同一份 `.character-card`，
// 在这儿量到就说明文那一路也成立（那两处在 app-lobby／app-play 要多开一间房，不值）。
test('the character card face respects manual line breaks like the details window (FB-145)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('卡面换行角色');
  await page.getByRole('textbox', { name: '作者说明', exact: true }).fill('第一行\n第二行');
  const desc = page.locator('.live-card-preview .character-card-info p').first();
  await expect(desc, '角色卡面说明与明细窗口同一档 pre-wrap').toHaveCSS('white-space', 'pre-wrap');
  await expect(desc).toContainText('第一行');
});

// DEV-233（真人 2026-12-22）：浏览器原生弹窗里的换行要真换行——工坊删除确认词条曾写成双反斜杠 `\\n`，
// JS 解析后仍是反斜杠加字母 n，confirm 里显示明文「\n」。同一排的复制不弹确认、只弹删除，
// 所以两颗一起量：删除的弹窗正文里第二行是作品名，复制点完直接「已复制」、不弹任何确认。
test('the workshop delete confirmation shows a real line break, not a literal \\n (DEV-233)', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const card = { kind: 'card', id: 'delete-confirm-card', name: '删除确认测试卡', author: '', revision: 1, description: '', cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '管理作品', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  // 先挂处理器再点：原生弹窗会挡住 click 本身，处理器里当场取消、把正文留下来断。
  let deleteMessage: string | undefined;
  page.once('dialog', d => { deleteMessage = d.message(); d.dismiss(); });
  await page.getByRole('button', { name: '删除所选', exact: true }).click();
  await expect.poll(() => deleteMessage).toBeDefined();
  expect(deleteMessage).toBe(`删除选中的 1 项作品？\n${card.name}`);
  expect(deleteMessage).not.toContain('\\n');
  let sawCopyDialog = false;
  page.once('dialog', d => { sawCopyDialog = true; d.dismiss(); });
  await page.getByRole('button', { name: '复制所选', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('已复制 1 项作品');
  expect(sawCopyDialog, '复制所选不弹浏览器确认').toBe(false);
});


// FB-103（真人 2026-11-24 10:45：「设计上作品图片是以正方形为前提的，但是实际游戏内显示作品图片的
// 比例并不统一，会根据不同场合发生变化。应当一并规定为 1:1 的显示区域」）——上一条钉的是**上传那一侧**
// （卡片／角色的图入库前自己补方），这一条钉**显示那一侧**：工坊实时预览、作品库每一行、首页「随机作品」
// 三处连着量同一件作品。改之前实测三种样子：作品库那一行里没插画的作品是 98x87（跟着那一行的文字高度走）、
// 首页那张是 300x220（列宽 300 配写死的 220 高），都是把正方形原图切掉一截或压扁。
test('an artwork keeps the same square shape in every place it is shown (FB-103)', async ({ page }) => {
  const name = '方图显示测试卡';
  // 各屏的问题攒到一起断一次：一次就能看完「哪些场合各不相同」那张清单，不用一趟一趟撞。
  const problems: string[] = [];
  const check = async (where: string, atLeast = 1) => { problems.push(...artAreaProblems(await artAreas(page), where, atLeast)); };
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill(name);
  await page.locator('input[type=file][accept^="image/"]').setInputFiles({ name: 'square.webp', mimeType: 'image/webp', buffer: Buffer.from(SQUARE_WEBP.split(',')[1], 'base64') });
  await expect(page.getByRole('status')).toContainText('64 × 64 WebP');
  // ① 工坊「作品属性」右侧那张实时卡面预览——作者第一眼看到的地方。
  await expect(page.locator('.live-card-preview .card-art img'), '实时预览里那张图在').toBeVisible();
  await check('工坊·实时卡面预览');
  await page.getByRole('button', { name: '保存作品', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('作品已保存');
  // ② 作品库那一行：带插画与不带插画的作品都要 1:1（不带插画那几处原本被那一行的文字高度带歪），
  //    地图那一行的棋盘预览在同一块图框里，一起算。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await expect(page.locator('.work-card-art img').first(), '作品库里有带插画的那一行').toBeVisible();
  const rows = await artAreas(page);
  expect(rows.filter(item => item.area === 'work-card-art').length, '作品库至少要量到两行图框').toBeGreaterThanOrEqual(2);
  problems.push(...artAreaProblems(rows, '工坊·作品库那一行'));
  // ③ 角色那份实时预览——等待室那块与作品明细里嵌的是同一个 `.character-card` 组件，样式只有这一份，
  //    所以在这儿量到就等于那两处也量到（那两处在 app-lobby／app-play 那条路上要多开一间房，不值）。
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('方图显示测试角色');
  await page.locator('input[type=file][accept^="image/"]').setInputFiles({ name: 'square.webp', mimeType: 'image/webp', buffer: Buffer.from(SQUARE_WEBP.split(',')[1], 'base64') });
  await expect(page.getByRole('status')).toContainText('64 × 64 WebP');
  await expect(page.locator('.live-card-preview .character-card .card-art img'), '角色那块预览里也在显示这张图').toBeVisible();
  await check('工坊·实时预览（角色，与等待室同一份样式）');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  // ④ 首页「随机作品」那张大图：把库过滤成只剩这一件，随机就固定抽到它。
  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    await route.fulfill({ response, json: { ...pack, definitions: pack.definitions.filter((work: { name: string }) => work.name === name) } });
  });
  await page.goto('/');
  const showcase = page.getByRole('region', { name: '随机作品' });
  await expect(showcase.getByRole('heading', { name })).toBeVisible();
  await expect(showcase.locator('.card-art img'), '首页那张也在显示这张图').toBeVisible();
  await check('首页·随机作品');
  mkdirSync('.cache/screenshots/fb103', { recursive: true });
  await showcase.screenshot({ path: '.cache/screenshots/fb103/workshop-list-and-showcase-square.png' });
  expect(problems, '作品图片的显示区域要一律 1:1，实测不合格的清单：\n' + problems.join('\n')).toEqual([]);
});


// FB-103 复验追加（真人 2026-11-24 13:53：「给首页随机展示的部分在地图以外的作品的图片上也加上圆角。
// 另外，适当缩小这些作品的图片在这里展示的大小」）。改之前实测：卡片／角色那块卡图 300x300、四角 border-radius 0px
// （1440／1024／390 三档都是硬直角），而同一个坑位换成展示地图时用的是 `.home-showcase-map` 那颗 8px 圆角——
// 同一个位置两种边角。现在两处对齐成同一颗 8px，并把那块从 300 收到 220（与地图预览那一块同宽同高，
// 抽到卡片还是抽到地图占位一样大，文字那一列从 704 拿回 784）。这一条按几何钉，不看类名在不在。
test('the home showcase frames non-map artwork with the same rounded corners in a smaller frame (FB-103)', async ({ page }) => {
  let keepKind = 'card';
  // 这一屏只留一件作品，免得「随机」把要量的那一块换成另一种形态（与上面那条同一手法：拦 /api/library 改响应）。
  await page.route('**/api/library', async route => {
    const response = await route.fetch();
    const pack = await response.json();
    const works = pack.definitions.filter((work: { kind: string; image?: string }) => work.kind === keepKind).slice(0, 1);
    if (keepKind === 'card') works[0].image = SQUARE_WEBP; // 64×64 正方形插画，等价于工坊保存那一刻的成品。
    await route.fulfill({ response, json: { ...pack, definitions: works } });
  });
  const readFrame = (selector: string) => page.locator(selector).evaluate(node => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const image = node.querySelector('img');
    return {
      width: Number(box.width.toFixed(1)), height: Number(box.height.toFixed(1)),
      radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
      overflow: style.overflow,
      fit: image ? getComputedStyle(image).objectFit : '',
      natural: image ? `${(image as HTMLImageElement).naturalWidth}x${(image as HTMLImageElement).naturalHeight}` : '',
    };
  });
  const showcase = page.getByRole('region', { name: '随机作品' });
  await page.goto('/');
  await expect(showcase.locator('.home-showcase-art .card-art > img')).toBeVisible();
  await expect.poll(() => showcase.locator('.home-showcase-art .card-art > img').evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(64);
  const art = await readFrame('.home-showcase-art .card-art');
  // ① 四角真的圆了（`.card-art` 自带 overflow:hidden，所以那颗圆角会把插画四角裁掉，不是只把底色变圆）。
  expect(art.radius).toEqual(['8px', '8px', '8px', '8px']);
  expect(art.overflow).toBe('hidden');
  // ② 那块收小到 220 见方（改之前这里量到的是 300x300），并且仍是一比一：64×64 的原图整幅可见、没被切。
  expect(art.width).toBeLessThanOrEqual(220.5);
  expect(art.width).toBeGreaterThanOrEqual(200);
  expect(Math.abs(art.width - art.height)).toBeLessThan(0.6);
  expect(art.natural).toBe('64x64');
  expect(art.fit).toBe('contain');
  mkdirSync('.cache/screenshots/fb103', { recursive: true });
  await showcase.screenshot({ path: '.cache/screenshots/fb103/home-art-rounded-1440.png' });
  // ③ 手机那一档同样有圆角、同样 1:1，并且整页不横向溢出（窄屏那一列本来就是 1fr，靠 max-width 兜住）。
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const phone = await readFrame('.home-showcase-art .card-art');
  expect(phone.radius).toEqual(['8px', '8px', '8px', '8px']);
  expect(Math.abs(phone.width - phone.height)).toBeLessThan(0.6);
  expect(phone.width).toBeLessThanOrEqual(220.5);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBe(390);
  await showcase.screenshot({ path: '.cache/screenshots/fb103/home-art-rounded-phone.png' });
  // ④ 同一个坑位换成地图：那颗圆角与卡片这一处同一颗、那一块也是 220 见方（这次追加就是为了抹平这个差别）。
  await page.setViewportSize({ width: 1440, height: 1100 });
  keepKind = 'map';
  await page.reload();
  await expect(showcase.locator('.home-showcase-map .board-svg')).toBeVisible();
  const map = await readFrame('.home-showcase-map');
  expect(map.radius).toEqual(['8px', '8px', '8px', '8px']);
  expect(map.width).toBeCloseTo(art.width, 0);
  expect(Math.abs(map.width - map.height)).toBeLessThan(1);
  await showcase.screenshot({ path: '.cache/screenshots/fb103/home-map-rounded-1440.png' });
});


test('saving highlights the invalid block on its inline reserve page', async ({ page, request }) => {
  const { hostKey } = await (await request.get('/api/config')).json();
  const reserve = { kind: 'reserve', author: '', revision: 1, stacking: 'stack', unit: 'turn', description: '', scripts: [] };
  const removed = { ...reserve, id: 'highlight-removed', name: '待移除储备' };
  const source = { ...reserve, id: 'highlight-source', name: '定位测试储备', scripts: [{ event: 'turnStart', body: [
    { op: 'if', condition: { op: 'literal', value: true }, then: [{ op: 'endReserve', target: { op: 'context', key: 'self' }, reserveId: removed.id }], else: [] },
  ] }] };
  const card = { kind: 'card', id: 'highlight-card', name: '保存定位测试', author: '', revision: 1, description: '',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], inlineReserves: [source, removed] };
  const response = await request.post('/api/library', { headers: { 'X-Forge-Key': hostKey }, data: { format: 'orange-forge', version: 1, name: card.name, definitions: [card] } });
  expect(response.ok(), await response.text()).toBe(true);

  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('heading', { name: card.name, exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const pages = page.getByLabel('节点页面');
  await pages.selectOption(removed.id);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '移除储备效果' }).click();
  await page.getByRole('button', { name: '保存作品' }).click();
  await expect(page.getByRole('status')).toContainText('highlight-removed');
  await expect(pages).toHaveValue(source.id);
  const highlight = page.locator('.effect-node.traced');
  await expect(highlight).toHaveCount(1);
  await expect(highlight).toContainText('结束');
  await expect(highlight).toBeVisible();
});

test('the workshop keeps the draft and reports a mismatched local service before saving', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const name = page.getByLabel('作品名称');
  await name.fill('保留未保存的卡片');
  let saves = 0;
  page.on('request', request => { if (request.url().endsWith('/api/library') && request.method() === 'POST') saves++; });
  await page.route('**/api/config', async route => {
    const config = await (await route.fetch()).json();
    await route.fulfill({ json: { ...config, build: 'older-local-service' } });
  });
  await page.getByRole('button', { name: '保存作品' }).click();
  await expect(page.getByRole('status')).toContainText('网页和本机服务版本不一致');
  await expect(name).toHaveValue('保留未保存的卡片');
  expect(saves).toBe(0);
});

test('the workshop survives an unconfigured variable node and shows it in the generated text (FB-055)', async ({ page }) => {
  // 真人 2026-11-12 04:14 那一步：图里有个没选变量的「读取变量」节点，没保存也没测试，直接点卡片信息标签页 →
  // 整页空白；刷新后再点那条自动保存的草稿，还是空白。服务端保存会把这种图拦下（所以作品库存不进），
  // 能走到这一屏的只有本机 IndexedDB 里那份草稿——这里就按草稿这条路复现。
  const definition = {
    kind: 'card', id: 'fb55-card', name: '白屏回归卡片', author: '', revision: 1, description: '',
    cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false,
    // 曾经编译通过、后来被改坏的图：脚本里留着那条 graph，预览就是拿着它去读现在没配好的节点。
    scripts: [{ event: 'onPlay', body: [{ op: 'graph', graphId: 'fb55-graph', id: 'fb55-graph' }] }],
    effectGraph: {
      version: 2, variables: [], records: [],
      graphs: [{
        id: 'fb55-graph', kind: 'event', name: '使用此卡时', hook: 'onPlay', inputs: [], outputs: [],
        nodes: [
          { id: 'fb55-entry', type: 'entry', position: { x: 60, y: 300 }, config: {}, values: {} },
          { id: 'fb55-heal', type: 'action:heal', position: { x: 380, y: 300 }, config: {}, values: { amount: 1 } },
          { id: 'fb55-read', type: 'variable', position: { x: 380, y: 520 }, config: { variableId: '' }, values: {} },
        ],
        edges: [
          { id: 'fb55-e1', source: 'fb55-entry', sourcePort: 'next', target: 'fb55-heal', targetPort: 'in', kind: 'exec' },
          { id: 'fb55-e2', source: 'fb55-entry', sourcePort: 'self', target: 'fb55-heal', targetPort: 'target', kind: 'data' },
          { id: 'fb55-e3', source: 'fb55-read', sourcePort: 'value', target: 'fb55-heal', targetPort: 'amount', kind: 'data' },
        ],
      }],
    },
  };
  await page.goto('/');
  await page.evaluate((draft) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('orange-forge-drafts', 1);
    open.onupgradeneeded = () => { open.result.createObjectStore('drafts', { keyPath: 'id' }); };
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction('drafts', 'readwrite');
      transaction.objectStore('drafts').put({ id: draft.id, definition: draft, updated: Date.now() });
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
    open.onerror = () => reject(open.error);
  }), definition);
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '继续草稿 · 白屏回归卡片', exact: true }).click();
  // 「作品属性」正是默认标签页，那一屏要生成效果文本预览——修复前这里整片空白（React 19 把抛错的树全卸了）。
  await expect(page.locator('.property-form')).toBeVisible();
  await expect(page.locator('.error-boundary')).toHaveCount(0);
  await page.locator('.effect-text-preview summary').click();
  await expect(page.locator('.generated-effect')).toContainText('（变量未选择）');
  // 节点图那一侧本来就有兜底：节点上写提示、不进执行结算（这条顺带钉住「不是把校验放宽」）。
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.locator('.react-flow__node[data-id="fb55-read"]')).toContainText('请选择变量');
  await expect(page.getByLabel('对局日志，最新记录在前')).toHaveCount(0);
});

test('FB-133 creates independent and inline global works in the workshop', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新全局效果', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('工坊独立全局');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('工坊内置全局卡');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('工坊内置全局');
  const inlineHelp = page.getByLabel('储备效果说明').locator('..').locator('.help-tip');
  await expect(inlineHelp).toHaveAttribute('title', /note:/);
  await expect(inlineHelp).toHaveAttribute('title', /card:/);
  await page.getByLabel('效果类型', { exact: true }).selectOption('global');
  await page.getByLabel('新建图').selectOption('onReserveGain');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  expect(library.definitions.find((d: { name: string }) => d.name === '工坊独立全局')).toMatchObject({ kind: 'global', unit: 'chapter' });
  expect(library.definitions.find((d: { name: string }) => d.name === '工坊内置全局卡').inlineReserves[0]).toMatchObject({ kind: 'global', name: '工坊内置全局' });
});

test('the workshop saves standalone and inline reserve node documents', async ({ page, request }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新储备效果', exact: true }).click();
  await page.getByLabel('作品名称').fill('独立储备测试');
  await page.getByLabel('重复获得').selectOption('stack');
  await page.getByLabel('计时单位').selectOption({ label: '每回合消耗' });
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('新建图').selectOption('passive');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('储备测试卡');
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('随卡储备测试');
  await page.getByLabel('计时单位').selectOption({ label: '每回合消耗' });
  await page.getByLabel('新建图').selectOption('turnStart');
  await page.getByLabel('节点页面').selectOption({ label: '卡片效果' });
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const card = library.definitions.find((d: {name: string}) => d.name === '储备测试卡');
  expect(library.definitions.find((d: {name: string}) => d.name === '独立储备测试').unit).toBe('eachTurn');
  expect(card.inlineReserves[0].unit).toBe('eachTurn');
  expect(card.inlineReserves[0].effectGraph.graphs.some((g: {hook: string}) => g.hook === 'turnStart')).toBe(true);
  expect(library.definitions.some((d: {name: string}) => d.name === '随卡储备测试')).toBe(false);
});

test('the workshop lets a character carry its own inline reserves (FB-054)', async ({ page, request }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  await page.getByLabel('作品名称').fill('角色卡内储备测试');
  await page.getByRole('button', { name: /效果节点/ }).click();
  // FB-054：这块编辑器原本只在卡片下渲染。角色这边控件一份不加，只多一行「谁来授予」的说明。
  await expect(page.getByRole('button', { name: '新建卡内储备效果', exact: true })).toBeVisible();
  // 2026-11-25：那一圈从「只有本体」放开到整件作品，说明文字跟着改口（这一行仍钉住它显示在角色的那块面板上）。
  // FB-123（真人 2026-11-30）：那句「谁来授予」收在「卡内储备」那一行标题后的问号里，钉 title。
  await expect(page.locator('.inline-reserve-editor .help-tip')).toHaveAttribute('title', /角色的卡内储备只有这个角色那一圈能授予/);
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('随角色储备测试');
  await page.getByLabel('计时单位').selectOption('chapter');
  await page.getByLabel('新建图').selectOption('turnStart');
  // 「节点页面」第一项按作品种类写「角色效果」，卡片那边仍写「卡片效果」（selectOption 按 label 选不到就报错）。
  await page.getByLabel('节点页面').selectOption({ label: '角色效果' });
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const hero = library.definitions.find((d: {name: string}) => d.name === '角色卡内储备测试');
  expect(hero.kind).toBe('character');
  expect(hero.inlineReserves[0].unit).toBe('chapter');
  expect(hero.inlineReserves[0].effectGraph.graphs.some((g: {hook: string}) => g.hook === 'turnStart')).toBe(true);
  // 卡内储备随角色本体存，作品库不多出一项。
  expect(library.definitions.some((d: {name: string}) => d.name === '随角色储备测试')).toBe(false);
  // 只有卡片与角色有这个容器：地图的效果页仍然不该出现这块控件。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新地图', exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(page.getByRole('button', { name: '新建卡内储备效果', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
});

// FB-077（真人 2026-11-13 22:14：「去掉角色的『开局星星』的属性，对应功能要由房间设置以及角色效果来实现」）：
// 这一项现在只在野怪与 Boss 上留着，并且按他的说法改名「起始持有星星」；玩家角色那一行整个不出现。
// 旧包里玩家角色带着这条时怎么被丢掉、丢掉后仍然合法，钉在 tests/content.test.ts 与 graph.test.ts。
test('keeps the opening-stars attribute off player characters but on wild and boss (FB-077)', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新角色', exact: true }).click();
  const attributes = page.locator('.character-attributes');
  // 新建默认是玩家角色：这一项连名字都不出现，旁边几项照旧在。
  await expect(attributes.getByText('起始持有星星', { exact: true })).toHaveCount(0);
  await expect(attributes.getByText('星星', { exact: true })).toHaveCount(0);
  await expect(attributes.locator('label').first()).toBeVisible();
  await page.getByLabel('角色用途').selectOption({ label: '野怪' });
  await expect(attributes.getByText('起始持有星星', { exact: true })).toBeVisible();
  // 名字旁那句去处说明挂在字段名后那颗问号的 title 上（FB-123：NumberField 的 hint 走这条通道），
  // 免得作者找不到真人席位那几颗星在哪设。
  const starField = attributes.locator('label').filter({ hasText: '起始持有星星' });
  await expect(starField.locator('.help-tip')).toHaveAttribute('title', /等待室「对局设置」里设/);
  await page.screenshot({ path: '.cache/screenshots/第三十五波/light-02-工坊角色属性-野怪.png', fullPage: true });
  await page.getByLabel('角色用途').selectOption({ label: '玩家角色' });
  await expect(attributes.getByText('起始持有星星', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: '.cache/screenshots/第三十五波/light-03-工坊角色属性-玩家角色.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '.cache/screenshots/第三十五波/dark-03-工坊角色属性-玩家角色.png', fullPage: true });
  await page.emulateMedia({ colorScheme: null });
});

// DEV-205（真人 2026-12-15）：工坊卡片表单里的「起步卡」勾选框——与 Hyper 互斥（勾一颗清另一颗、
// 携带上限联动写 0），卡片类型下拉照它换「起步 · …」前缀。内容校验那侧的互斥与字节往返钉在
// tests/content.test.ts，起步槽与房间设置的走查在 tests/e2e/app-lobby.spec.ts。
test('the workshop starter checkbox is exclusive with hyper and relabels the card type (DEV-205)', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  // 这颗下拉用位置定位（`.form-columns` 里第一颗 select 就是「卡片类型」；NumberField 那几格是数字框不是 select）。
  const typeSelect = page.locator('.form-columns select').first();
  const hyperBox = page.getByLabel('角色 Hyper 卡（从公共牌堆中的空白 Hyper 卡转换）', { exact: true });
  const starterBox = page.getByLabel(/起步卡/);
  const copiesField = page.getByLabel('卡组携带上限', { exact: true });
  // 勾上起步卡：Hyper 那颗当场清掉、携带上限写 0，类型下拉换成「起步 · …」前缀。
  await starterBox.check();
  await expect(hyperBox).not.toBeChecked();
  await expect(copiesField).toHaveValue('0');
  await expect(typeSelect.locator('option:checked')).toHaveText('起步 · 增益');
  // 问号说明挂在字段名后面那颗问号上（title 通道，FB-123 同一档）。
  await expect(page.locator('.checkbox-label').filter({ hasText: '起步卡' }).locator('.help-tip')).toHaveAttribute('title', /与 Hyper 卡互斥/);
  // 勾上 Hyper：起步那颗反过来被清掉（两者互斥）。
  await hyperBox.check();
  await expect(starterBox).not.toBeChecked();
  await expect(typeSelect.locator('option:checked')).toHaveText('Hyper · 增益');
});

test('home, node editor, simulation, draft recovery and persistent save work offline', { tag: '@smoke' }, async ({ page }) => {
  const title = `自动化节点测试-${Date.now()}`, errors: string[] = [], external: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => { if (!new URL(req.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/)) external.push(req.url()); });
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click(); await page.getByLabel('作品名称', { exact: true }).fill(title);
  await page.getByRole('button', { name: /效果节点/ }).click();
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  await page.getByRole('button', { name: '调试节点', exact: true }).click(); await expect(page.getByText('效果执行完成', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '关闭测试台' }).click();
  await editor.getByRole('button', { name: '自动布局', exact: true }).click();
  await expect(editor.getByRole('button', { name: '自动布局', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '节点指南', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '节点指南' })).toContainText('对象属性目录');
  await page.getByRole('button', { name: '关闭指南' }).click();
  await expect(page.getByText('草稿已自动保存', { exact: true })).toBeVisible();
  await page.reload(); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: `继续草稿 · ${title}`, exact: true }).click();
  await expect(page.getByLabel('作品名称', { exact: true })).toHaveValue(title);
  await page.getByRole('button', { name: /效果节点/ }).click();
  await expect(editor.locator('.react-flow__node').first()).toBeVisible();
  mkdirSync('.cache/screenshots', { recursive: true }); await page.screenshot({ path: '.cache/screenshots/node-workshop.png', fullPage: true });
  await page.getByRole('button', { name: '保存作品', exact: true }).click(); await expect(page.getByRole('status')).toContainText('作品已保存');
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

// 「设置」里新增的那一组「作者名」（dev 2026-11-24）：设置过之后，工坊每一处新建作品的「创作者」
// 都默认填它，而不是那个固定的默认名；清除之后回到默认名。卡内储备走的是同一份 newReserve()，
// 判据与这里那条循环相同，所以不再单独点一遍。
test('an author name set in the settings page fills the creator field of every new work', async ({ page }) => {
  const author = `设置里的作者-${Date.now()}`;
  const creatorField = page.getByLabel('创作者', { exact: true });
  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const authorField = page.getByLabel('作者名', { exact: true });
  await expect(authorField).toBeVisible();
  // 没设置过：输入框是空的，那一行状态说明现在填的是默认名。
  await expect(authorField).toHaveValue('');
  await expect(page.locator('.settings-author-state')).toContainText('本地创作者');
  await authorField.fill(author);
  await page.getByRole('button', { name: '保存作者名', exact: true }).click();
  await expect(page.locator('.settings-author-state')).toContainText(author);
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/settings-author-name-page.png', fullPage: true });
  await page.reload();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByLabel('作者名', { exact: true })).toHaveValue(author);   // 站点数据，刷新与重开都在

  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  for (const button of ['新卡片', '新角色', '新储备效果', '新全局效果', '新地图']) {
    await page.getByRole('button', { name: button, exact: true }).click();
    // 地图那份基本信息藏在「地图设置」那一页里（那一栏不是新建之后第一眼就看到的地方）。
    if (button === '新地图') await page.getByRole('button', { name: '地图设置', exact: true }).click();
    await expect(creatorField, `${button} 的「创作者」那一栏`).toHaveValue(author);
    const descriptionHelp = page.getByRole('textbox', { name: '作者说明', exact: true }).locator('..').locator('.help-tip');
    await expect(descriptionHelp, `${button} 应提供注释与作品引用帮助`).toHaveAttribute('title', /note:/);
    await expect(descriptionHelp).toHaveAttribute('title', /card:.*character:.*map:.*reserve:.*global:.*subgraph:/);
    const tagsHelp = page.locator('.tag-editor-title .help-tip');
    await expect(tagsHelp).toHaveAttribute('title', /最多 16 个/);
    await expect(tagsHelp).not.toHaveAttribute('title', /card:|note:/);
    await descriptionHelp.click();
    await expect(page.getByRole('tooltip')).toContainText('[显示文字](note:补充说明)');
    await expect(page.getByRole('tooltip')).toContainText('[显示文字](global:全局效果ID)');
    if (button === '新全局效果') await page.screenshot({ path: '.cache/screenshots/dev183-help.png' });
    await page.keyboard.press('Escape');
    // 这份草稿不保存：确认框里选「仍要返回」，回作品库点下一颗新建。
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '返回作品库', exact: true }).click();
    await expect(page.getByRole('button', { name: button, exact: true })).toBeVisible();
  }
  mkdirSync('.cache/screenshots', { recursive: true });
  await page.screenshot({ path: '.cache/screenshots/settings-author-name-library.png', fullPage: true });

  // 清除之后回到那个默认名，新建的作品也跟着回去。
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '清除作者名', exact: true }).click();
  await expect(page.getByLabel('作者名', { exact: true })).toHaveValue('');
  await expect(page.locator('.settings-author-state')).toContainText('本地创作者');
  await page.reload();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByLabel('作者名', { exact: true })).toHaveValue('');   // 清除是真的抹掉了这条记录
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await expect(creatorField).toHaveValue('本地创作者');
  await page.screenshot({ path: '.cache/screenshots/settings-author-name-reset.png', fullPage: true });
});
// FB-109（真人 2026-11-25 01:21：「加大不同种类卡片之间颜色的视觉差距（增益-绿、事件-蓝、陷阱-紫、
// 礼物-粉、战斗-黄、旗帜-红、hyper-与具体类型无关一律橙色），并在各种需要显示卡面的地方的背景处也增加颜色区分
// （但此处要保证可读性，颜色需要明显更浅）」）。这里不靠肉眼比对，量三件事：
// ① 各卡片种类的卡图底色落在各自点名的那一档色相里，且两两夹角 ≥ 18 度（改前六档实测彼此只差十几度）；
// ② 卡面四周那一层与卡图同色相但明显更浅，而且仍浅到能让深字（--ink #344439）达到 WCAG 4.5 的对比度；
// ③ Hyper 与种类无关一律橙，各卡片种类换过去都不变；FB-143 场地卡深绿也进这一档。
test('the card kinds and hyper cards read as different colours, with a paler face around the artwork (FB-109)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  const preview = page.locator('.live-card-preview');
  await expect(preview, '基本信息那一页右侧应有实时卡面').toBeVisible();
  // DEV-215：实时预览的卡面也带类型字章与右下角水印（新卡片没有卡图，水印照加）。
  await expect(preview.locator('.hand-card .card-type-icon')).toHaveCount(1);
  await expect(preview.locator('.hand-card .hand-card-wm')).toHaveCount(1);
  const kindSelect = page.getByLabel('卡片类型');
  const read = async () => ({
    art: await preview.locator('.card-art').evaluate(node => getComputedStyle(node).backgroundColor),
    face: await preview.locator('.hand-card').evaluate(node => getComputedStyle(node).backgroundColor),
  });
  // 真人点名的七档，红那一档跨 0（HSL 色相 0 与 360 同色）。
  const BANDS: Record<string, [number, number]> = { boost: [90, 170], battle: [45, 70], trap: [250, 300], event: [190, 250], gift: [300, 345], banner: [345, 15], field: [90, 170] };
  const seen: Record<string, { hue: number; art: string; face: string }> = {};
  for (const kind of Object.keys(BANDS)) {
    await kindSelect.selectOption(kind);
    const colors = await read();
    const art = rgbToHsl(parseRgb(colors.art));
    expect(hueInBand(art.hue, BANDS[kind][0], BANDS[kind][1]), `${kind} 的卡图底色不在点名的那一档：${colors.art}`).toBe(true);
    const face = rgbToHsl(parseRgb(colors.face));
    expect(face.lightness, `${kind} 的卡面四周不比卡图那一块浅`).toBeGreaterThan(art.lightness + 4);
    expect(contrastRatio('#344439', colors.face), `${kind} 的卡面四周与正文对比不足：${colors.face}`).toBeGreaterThanOrEqual(4.5);
    seen[kind] = { hue: art.hue, art: colors.art, face: colors.face };
  }
  const kinds = Object.keys(seen);
  for (let left = 0; left < kinds.length; left++) {
    for (let right = left + 1; right < kinds.length; right++) {
      expect(hueGap(seen[kinds[left]].hue, seen[kinds[right]].hue), `${kinds[left]} 与 ${kinds[right]} 还是挤在一起`).toBeGreaterThanOrEqual(18);
    }
  }
  // Hyper：与具体类型无关一律橙（15–45 那一档），每种都切一遍看它压过种类色。
  const hyper = page.getByLabel('角色 Hyper 卡（从公共牌堆中的空白 Hyper 卡转换）');
  for (const kind of kinds) {
    await kindSelect.selectOption(kind);
    await hyper.check();
    const colors = await read();
    expect(hueInBand(rgbToHsl(parseRgb(colors.art)).hue, 15, 45), `Hyper 版的「${kind}」不是橙：${colors.art}`).toBe(true);
    expect(colors.art, `Hyper 版的「${kind}」与该种类本身同色，说明没压过种类`).not.toBe(seen[kind].art);
    await hyper.uncheck();
  }
});

// FB-143（真人 2026-12-16）：场地卡属性页多出「场地特效」与「场地背景图片」两节；背景链接复用地图背景校验口径。
test('FB-143 field cards expose fieldFx and field background editors and save them', async ({ page, request }) => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://bg.example/field-bg.png', route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称', { exact: true }).fill('工坊场地卡');
  await page.getByLabel('卡片类型').selectOption('field');
  await expect(page.locator('.field-fx-editor')).toHaveCount(1);
  await expect(page.locator('.field-background-editor')).toHaveCount(1);
  // 场地卡不显示「持有期间的展示」那一节（只有储备与 GIFT 有）。
  await expect(page.locator('.display-effect-editor:not(.field-fx-editor):not(.field-background-editor)')).toHaveCount(0);
  await page.locator('.field-fx-editor').getByLabel('特效种类').selectOption('rain');
  await page.locator('.field-fx-editor').getByLabel('配色').selectOption('seat');
  const bgUrl = page.locator('.field-background-editor').getByLabel('图片链接');
  await bgUrl.fill('https://bg.example/field-bg.png');
  await bgUrl.press('Enter');
  const backgroundEditor = page.locator('.field-background-editor');
  await expect(backgroundEditor.locator('[role="status"]')).toContainText('图片原始尺寸 1 × 1');
  const preview = backgroundEditor.locator('svg.field-background-preview');
  await expect(preview).toBeVisible();
  await expect(preview.locator('image.field-background')).toHaveAttribute('href', 'https://bg.example/field-bg.png');
  // 与地图背景同口径：勾上颜色蒙版即在同一份预览层出矩形，强度可直接调整。
  await backgroundEditor.getByLabel('颜色蒙版').check();
  const previewTint = preview.locator('rect.field-background-tint');
  await expect(previewTint).toHaveCount(1);
  await expect(previewTint).toHaveAttribute('fill', '#dc8555');
  await expect(previewTint).toHaveAttribute('opacity', '0.5');
  await backgroundEditor.getByLabel('蒙版强度（%）').fill('30');
  await expect(previewTint).toHaveAttribute('opacity', '0.3');
  // 无效链接当场点名，不落进作品。
  await bgUrl.fill('field.png');
  await bgUrl.press('Enter');
  await expect(page.locator('.field-background-editor [role="alert"]')).toContainText('背景图片的链接无效');
  await bgUrl.fill('https://bg.example/field-bg.png');
  await bgUrl.press('Enter');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.locator('.toast')).toContainText('作品已保存');
  const library = await (await request.get('/api/library')).json();
  const saved = library.definitions.find((d: { name: string }) => d.name === '工坊场地卡');
  expect(saved.cardType).toBe('field');
  expect(saved.fieldFx).toMatchObject({ kind: 'rain', tone: 'seat', source: 'image' });
  expect(saved.background).toEqual({ url: 'https://bg.example/field-bg.png', tint: { color: '#dc8555', opacity: 0.3 } });
});

// FB-120（真人 2026-11-30，DEV-136）：工坊里那一节「持有期间的展示」——控件摆在哪、覆盖哪几类作品、
// 写进作品的字段长什么样，都在这一条里钉死（这一族界面落点被打回过三次，所以按 confirm 正文逐条对）。
test('the workshop configures the resident display badge for reserves and GIFT cards only (FB-120)', async ({ page, request }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByLabel('作品名称').fill('徽标种类闸门卡');
  // 种类闸门①：默认那张 boost 卡没有这一节（只有储备效果与 GIFT 读这一条）。
  await expect(page.locator('.display-effect-editor')).toHaveCount(0);
  await page.getByLabel('卡片类型').selectOption('gift');
  await expect(page.locator('.display-effect-editor'), '卡片类型改成 GIFT 之后这一节才出现').toHaveCount(1);
  // 种类闸门②：卡片名下的卡内储备是储备，所以那一页也带同一份控件。
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByRole('button', { name: '新建卡内储备效果', exact: true }).click();
  await page.getByLabel('储备效果名称').fill('随卡常驻徽标');
  const inlineSection = page.locator('.inline-reserve-editor .display-effect-editor');
  await expect(inlineSection).toHaveCount(1);
  // 第二轮（真人 14:0x）：这一节是**两个下拉**——载体（展示形态）与动作（附加动作），这里各选一个，
  // 写进作品的就该是两层形状：`{ style: 载体, motion: 动作, source, text }`。
  await inlineSection.getByLabel('展示形态').selectOption('orbit');
  await inlineSection.getByLabel('附加动作').selectOption('spin');
  // 第三轮（真人 2026-11-30 16:2x：「作品内储备没有单独图片，在这个功能内让作品内储备套用主作品的图片」）：
  // 卡内储备这一层从头到尾没有「导入图片」的入口，所以这一页上那一档改叫「主作品的图像」，并当场写清套的是
  // 哪一张（对局里棋子旁那颗与侧栏那枚小徽走的是同一份按视角合成，见 `shared/displayEffects.ts` 的 `withDisplayOwnerImage`）。
  await expect(inlineSection.getByLabel('主作品的图像')).toHaveCount(1);
  await expect(inlineSection.locator('.display-source-caption .help-tip'), '这一页要说清那张图来自主作品（收在「内容来源」后的问号里）')
    .toHaveAttribute('title', /卡内储备这一层没有单独的图|还没上传图/);
  await expect(inlineSection.getByLabel('自定义文本')).toBeVisible();
  await inlineSection.getByLabel('自定义文本').check();
  await inlineSection.getByLabel('展示文本').fill('随卡徽标');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  let library = await (await request.get('/api/library')).json();
  let giftCard = library.definitions.find((item: { name: string }) => item.name === '徽标种类闸门卡');
  // 只有那份卡内储备带这一条，卡片自己没配就一个字都不多（「配了才有」）。
  expect(giftCard.inlineReserves[0].display).toEqual({ style: 'orbit', motion: 'spin', source: 'text', text: '随卡徽标' });
  expect('display' in giftCard).toBe(false);
  // 独立储备作品那一页：下拉的候选与顺序就是 labels.ts 那两份表，「不显示（默认）」与「静止（默认）」各排第一。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('button', { name: '新储备效果', exact: true }).click();
  await page.getByLabel('作品名称').fill('常驻徽标储备甲');
  const section = page.locator('.display-effect-editor');
  await expect(section).toHaveCount(1);
  await expect(section.getByLabel('展示形态').locator('option')).toHaveText(['不显示（默认）', '角标', '光环', '环绕', '飘落']);
  // 没配的状态：值是「不显示」，动作那一栏与来源单选、文本框都还没摆出来（这一节不预设任何东西）。
  await expect(section.getByLabel('展示形态')).toHaveValue('');
  await expect(section.getByLabel('附加动作')).toHaveCount(0);
  await expect(section.getByLabel('作品图像', { exact: true })).toHaveCount(0);
  await expect(section.getByLabel('展示文本')).toHaveCount(0);
  // 挑一档形态 → 动作栏与内容来源那两颗单选一起出现（二选一、不许混）。
  await section.getByLabel('展示形态').selectOption('aura');
  // 对照：独立储备自己那一层是允许带图的，措辞仍是「作品图像」，也不该冒出上面那句「套主作品」的说明。
  await expect(section.getByLabel('作品图像')).toHaveCount(1);
  await expect(section.locator('small').filter({ hasText: '卡内储备这一层没有单独的图' })).toHaveCount(0);
  await expect(section.locator('.help-tip[title*="卡内储备这一层没有单独的图"]')).toHaveCount(0);
  await expect(section.getByLabel('附加动作').locator('option')).toHaveText(['静止（默认）', '上下漂浮', '左右摇摆', '呼吸缩放', '明暗闪烁', '高频颤动', '擦除高光', '自身旋转']);
  await expect(section.getByLabel('附加动作')).toHaveValue('');
  await section.getByLabel('附加动作').selectOption('blink');
  await expect(section.getByLabel('作品图像', { exact: true })).toBeChecked();
  await section.getByLabel('自定义文本').check();
  await expect(section.getByLabel('展示文本')).toBeVisible();
  // 文本档留空不报错，界面上当场说一句「暂时按作品图像显示」（退让口径在 shared/displayEffects.ts）。
  await expect(page.getByText('这行还没填，所以暂时按上面的作品图像显示')).toBeVisible();
  await section.getByLabel('展示文本').fill('🔥蓄力中');
  // 字数按码点算：一个 emoji 算一个字，不是两个。
  await expect(page.locator('.help-tip[title*="已写 4 / 最多 24 个字"]'), 'FB-123：字数与「不裁字」那句收在「展示文本」后的问号里').toHaveCount(1);
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  await expect(page.getByRole('status')).toContainText('作品已保存');
  library = await (await request.get('/api/library')).json();
  expect(library.definitions.find((item: { name: string }) => item.name === '常驻徽标储备甲').display).toEqual({ style: 'aura', motion: 'blink', source: 'text', text: '🔥蓄力中' });
  // 回读：四处控件都按作品里那份值填回来（不是只存不读）。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.getByRole('heading', { name: '常驻徽标储备甲', exact: true }).click();
  await expect(page.locator('.display-effect-editor').getByLabel('展示形态')).toHaveValue('aura');
  await expect(page.locator('.display-effect-editor').getByLabel('附加动作')).toHaveValue('blink');
  await expect(page.locator('.display-effect-editor').getByLabel('自定义文本')).toBeChecked();
  await expect(page.locator('.display-effect-editor').getByLabel('展示文本')).toHaveValue('🔥蓄力中');
  // 旧值回显（第一轮那种 `style:'float'`）不在这里验：那条路走的是同一份 `displayCarrierOf`，
  // 单测 `tests/display-effects.test.ts` 钉映射，对局那侧 `app-play` 钉渲染（棋子旁那颗仍是角标＋上下漂浮）。
  // 「恢复默认」＝清掉整条：保存之后作品里不再带这一条（四个版本号与 .ojpack 结构一律没动）。
  await page.getByRole('button', { name: '恢复默认（不显示）', exact: true }).click();
  await expect(page.locator('.display-effect-editor').getByLabel('展示形态')).toHaveValue('');
  await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/library') && response.request().method() === 'POST' && response.ok()), page.getByRole('button', { name: '保存作品', exact: true }).click()]);
  library = await (await request.get('/api/library')).json();
  const cleared = library.definitions.find((item: { name: string }) => item.name === '常驻徽标储备甲');
  expect('display' in cleared).toBe(false);
});

// FB-142（真人 2026-12-15：「增加可以直接创建/编辑子图模板的功能」）：模板库直接新建一颗计算子图模板
// （不再只能从实际作品导出）→ 编辑面打开（与作品同一套节点图编辑器，「新建图」只给计算／执行子图）→
// 保存同 ID 原地覆盖 → 回库后那一行带「编辑」，点开照旧进编辑面。
test('the template library creates and edits a subgraph template directly (FB-142)', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const aside = page.locator('.workshop-templates');
  await aside.getByRole('button', { name: '新建子图模板', exact: true }).click();
  await aside.getByLabel('模板种类').selectOption('function');
  await aside.getByRole('button', { name: '创建模板', exact: true }).click();
  // 编辑面：标题＝模板图名（默认「新计算子图」）；与作品同一套节点图编辑器。
  await expect(page.locator('.editor-header h1')).toContainText('新计算子图');
  const editor = page.getByLabel('能力节点编辑器');
  await expect(editor).toBeVisible();
  // 模板库编辑档：「新建图」只给计算／执行子图（占位＋两项）；「事件与常驻图模板」那一节不出现。
  await expect(editor.getByLabel('新建图').locator('option')).toHaveCount(3);
  await expect(editor.locator('.graph-navigation details')).toHaveCount(0);
  // 保存：同 ID 原地覆盖，提示「已保存子图模板」。
  await page.getByRole('button', { name: '保存模板', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('已保存子图模板');
  // 回库（不脏，不问）：模板行进库，行首就是「编辑」。
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  const row = aside.locator('li').filter({ hasText: '新计算子图' });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.locator('.editor-header h1')).toContainText('新计算子图');
  await expect(editor).toBeVisible();
});
