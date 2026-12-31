import { test, expect, localURL } from './fixtures';
import { readFileSync } from 'node:fs';

test('explanation popups escape the clipped inspector and stay readable at viewport edges (FB-129)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  // A help marker inside a label must keep the field's accessible name when open.
  const label = page.locator('.property-form label').filter({ has: page.locator('.help-tip') }).first();
  const field = label.locator('input,select').first();
  const name = await field.getAttribute('aria-label');
  const labelText = await label.innerText();
  const fieldHelp = label.locator('.help-tip');
  await fieldHelp.click();
  await expect(page.getByRole('tooltip')).toBeVisible();
  expect(await label.innerText()).toBe(labelText);
  expect(await field.getAttribute('aria-label')).toBe(name);
  await fieldHelp.click();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('创建列表');
  await page.locator('.node-library').getByRole('button', { name: '创建列表', exact: true }).click();
  await page.locator('.react-flow__node').filter({ hasText: '创建列表' }).last().locator('header').click();
  const inspector = page.locator('.graph-inspector');
  const marker = inspector.locator('.help-tip[title*="「任意值」＝不限类型"]');
  await marker.scrollIntoViewIfNeeded();
  // The real inspector scrolls and clips. A transformed ancestor must not regain control of the popup.
  await inspector.evaluate(node => { node.style.transform = 'translateZ(0)'; });
  const readable = () => page.getByRole('tooltip').evaluate(node => {
    const box = node.getBoundingClientRect();
    const points = [[box.left + 5, box.top + 5], [box.right - 5, box.top + 5], [box.left + 5, box.bottom - 5], [box.right - 5, box.bottom - 5]];
    return box.left >= 7 && box.top >= 7 && box.right <= innerWidth - 7 && box.bottom <= innerHeight - 7
      && points.every(([x, y]) => node.contains(document.elementFromPoint(x, y)));
  });
  await marker.click();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await expect.poll(readable).toBe(true);
  const panel = (await page.getByRole('tooltip').boundingBox())!;
  const container = (await inspector.boundingBox())!;
  expect(panel.x).toBeLessThan(container.x);
  await page.getByRole('tooltip').click();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await marker.focus(); await page.keyboard.press('Enter');
  await expect.poll(readable).toBe(true);
  await page.screenshot({ path: '.cache/screenshots/fb129-inspector.png' });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 600 });
  // 触摸编辑档默认收起检查器（inspectorOpen 默认 false）：用「节点属性／收起属性」按钮打开，
  // 并以 aria-expanded 把关、再等 marker 可见——用瞬时 isVisible 会把关跟 compact 档切换竞态。
  const inspectorToggle = page.getByRole('button', { name: /^(节点属性|收起属性)$/ });
  if (await inspectorToggle.getAttribute('aria-expanded') !== 'true') await inspectorToggle.click();
  await expect(marker).toBeVisible();
  await marker.scrollIntoViewIfNeeded();
  await marker.click();
  await expect.poll(readable).toBe(true);
  await page.setViewportSize({ width: 320, height: 360 });
  await expect.poll(readable).toBe(true);
  await page.getByRole('tooltip').focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await marker.scrollIntoViewIfNeeded(); await marker.click();
  await page.getByRole('tooltip').evaluate(node => { node.scrollTop = node.scrollHeight; });
  await expect.poll(readable).toBe(true);
  await page.screenshot({ path: '.cache/screenshots/fb129-phone.png' });
  await page.setViewportSize({ width: 320, height: 100 });
  await expect.poll(readable).toBe(true);
  const popup = page.getByRole('tooltip');
  expect(await popup.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
  await popup.focus(); await page.keyboard.press('End');
  await expect.poll(() => popup.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 600 });
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '概览', exact: true }).click();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});

test('explanation popups work above a modal, preserve its controls and dismiss before the modal (FB-129)', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 650 }, baseURL: localURL() });
  await context.addInitScript(() => localStorage.setItem('forge-theme', 'dark'));
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  await page.getByLabel('搜索节点和属性').fill('选定区域');
  await page.locator('.node-library').getByRole('button', { name: '选定区域', exact: true }).click();
  await page.locator('.react-flow__node').filter({ hasText: '选定区域' }).last().locator('header').click();
  await page.getByRole('button', { name: '节点属性', exact: true }).click();
  await page.getByRole('button', { name: '设置区域形状', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '设置区域形状', exact: true });
  const marker = dialog.locator('h3 .help-tip');
  await marker.tap();
  const popup = page.getByRole('tooltip');
  await expect(popup).toBeVisible();
  expect(await popup.evaluate(node => node.matches(':popover-open') && !!node.closest('dialog:modal'))).toBe(true);
  expect(await popup.evaluate(node => { const box = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(box.left + 10, box.top + 10)); })).toBe(true);
  await popup.focus(); await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0); await expect(dialog).toBeVisible();
  await marker.focus(); await page.keyboard.press(' ');
  await expect(popup).toBeVisible();
  await dialog.locator('h3').click();
  await expect(popup).toHaveCount(0);
  await marker.click();
  await expect(popup).toHaveCSS('background-color', 'rgb(41, 43, 41)');
  await page.screenshot({ path: '.cache/screenshots/fb129-modal-dark.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog).toHaveCount(0); await expect(popup).toHaveCount(0);
  await context.close();
});





test('the left menu collapses to an icon rail and hands the freed width to the page (FB-085)', async ({ page }) => {
  // 真人 2026-11-20 14:58 提的这条要的是「屏幕其余元素的排版别被挤乱」，所以这里钉的不是按钮本身，
  // 而是收起来之后的三件事：内容区把让出来的宽度全接住（不是留一条空档）、导航只剩图标但还能点、
  // 底部那颗深色模式开关在图标条里仍然点得着。当面定的口径是不写本机存储，最后一并钉住。
  await page.goto('/');
  const shell = page.locator('.app-shell');
  const collapse = page.getByRole('button', { name: '收起左侧菜单', exact: true });
  const expand = page.getByRole('button', { name: '展开左侧菜单', exact: true });
  const sidebarWidth = async () => (await page.locator('.sidebar').boundingBox())!.width;
  const contentWidth = async () => (await page.locator('.main-content').boundingBox())!.width;
  const home = page.getByRole('button', { name: '概览', exact: true });
  const wide = await sidebarWidth();
  const pageWide = await contentWidth();
  expect(wide).toBeGreaterThan(200);
  await collapse.click();
  await expect(shell).toHaveClass(/nav-collapsed/);
  // 收起来那一档与窄屏 ≤900px 的自动图标栏是同一套尺寸（styles.css 的 .app-shell.nav-collapsed .sidebar）。
  expect(await sidebarWidth()).toBeLessThanOrEqual(80);
  expect(await contentWidth()).toBeGreaterThan(pageWide);
  // 图标条上仍能导航：文字藏了、图标还在、可访问名没丢（读屏与点选都不受影响）。
  await expect(home.locator('span')).toBeHidden();
  await expect(home.locator('svg')).toBeVisible();
  await expect(page.locator('.sidebar-footer')).toBeVisible();
  await expect(page.locator('.sidebar-footer .theme-toggle svg')).toBeVisible();
  // 骑缝那颗钮没跑到屏幕外（它一半在侧栏内一半在外）。按类名取：可访问名跟着状态翻，别拿名字定位它自己。
  const knob = (await page.locator('.sidebar-collapse').boundingBox())!;
  expect(knob.x).toBeGreaterThan(0);
  // 那颗钮只有一个，名字跟着状态翻（收起 ⇄ 展开），读屏不会同时报两条。
  await expect(page.getByRole('button', { name: '收起左侧菜单', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await expect(page.getByRole('button', { name: '新角色', exact: true })).toBeVisible();
  await home.click();
  await expect(page.locator('h1')).toHaveText('Orange Custom');
  // 再点一次展开，尺寸回到从前那一档。
  await expand.click();
  await expect(shell).not.toHaveClass(/nav-collapsed/);
  expect(await sidebarWidth()).toBe(wide);
  expect(await contentWidth()).toBe(pageWide);
  // 不跨刷新记忆（与「动画效果」「音乐开关」那两条记 localStorage 的口味不同，是他当面选的）。
  await collapse.click();
  await expect(shell).toHaveClass(/nav-collapsed/);
  await page.reload();
  await expect(page.locator('.app-shell')).not.toHaveClass(/nav-collapsed/);
  // 窄屏本来就是图标栏，那颗按钮不该再多占一处（≤900px 那条媒体查询把它藏了）。
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(collapse).toBeHidden();
  await expect(page.locator('.nav-item').first().locator('span')).toBeHidden();
});


test('the sidebar footer version tracks the package version injected at build time (DEV-296)', async ({ page }) => {
  // 左下角那颗版本号从前读的是存档格式版本 APP_VERSION（冻在 0.1.0，从没跟过发行号）；DEV-296 起
  // 构建时从 package.json 注入（与包体同号，每次打包自动同步）。这里钉的就是这条同步本身：
  // 页脚版本必须等于当前 package.json 的发行版本号——下一次升版本忘了同步，这条当场报错。
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  await page.goto('/');
  await expect(page.locator('.sidebar-footer')).toContainText(`v${version}`);
});


test('the night mode switch restyles the shell and survives reloads (FB-010)', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  const lightShell = await page.locator('.workshop-page').evaluate(node => getComputedStyle(node).color);
  await page.getByRole('button', { name: '黑夜模式', exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.workshop-page')).not.toHaveCSS('color', lightShell);
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: '浅色模式', exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
});


test('a connected node input can be dragged to reroute or delete its wire (FB-039)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.getByRole('button', { name: /效果节点/ }).click();
  const canvas = page.locator('.graph-canvas');
  const center = async (target: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
    const rect = await target.boundingBox();
    if (!rect) throw new Error('端点没有位置');
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  };
  // FB-039 返工：那颗圆环按真人意见不再画出来，输入端口那一整片（判定半径 14）都是操作区。
  // 这里按「离哪个端口最近」找出该拖哪一颗透明端点，并从端口偏右下的位置起手，
  // 验证不一定要正中端口也能拖起来。
  const anchorNear = async (handle: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
    const port = await center(handle);
    const anchors = canvas.locator('.react-flow__edgeupdater-target');
    // 端点是连线渲染完之后才挂上去的，先等到位再量距离；不等就会出现「一个都没找到」的偶发失败。
    await expect(anchors).toHaveCount(2, { timeout: 15_000 });
    let best: { x: number; y: number } | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0, count = await anchors.count(); i < count; i++) {
      const point = await center(anchors.nth(i));
      const distance = Math.hypot(point.x - port.x, point.y - port.y);
      if (distance < bestDistance) { bestDistance = distance; best = point; }
    }
    if (!best || bestDistance > 60) throw new Error(`离输入端口 ${Math.round(bestDistance)}px 内没有可拖的连线端点`);
    return best;
  };
  const heal = canvas.locator('.react-flow__node').filter({ hasText: '治疗' }).first();
  const execIn = heal.locator('.react-flow__handle[data-handleid="in"]');
  // 新建卡片的默认图是「入口 → 治疗」：两条连线都在，执行入口是可拖的已连接状态。
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
  await expect(execIn).toHaveClass(/port-linked/);
  // DEV-237：两端圆点命中半径都 ≥16（r 6 + stroke 20），且圆心处 elementFromPoint
  // 认得到圆点本身（不是别的连线的交互线）；交互线收窄到 8。
  const hit = await page.evaluate(() => {
    const anchors = [...document.querySelectorAll('.react-flow__edgeupdater-source, .react-flow__edgeupdater-target')];
    return {
      anchors: anchors.map(a => {
        const style = getComputedStyle(a);
        const r = parseFloat(style.getPropertyValue('r'));
        return { r, hitRadius: r + parseFloat(style.getPropertyValue('stroke-width')) / 2 };
      }),
      interaction: document.querySelector('.react-flow__edge-interaction') ? parseFloat(getComputedStyle(document.querySelector('.react-flow__edge-interaction')!).getPropertyValue('stroke-width')) : 0,
      topmost: anchors.map(a => { const rect = a.getBoundingClientRect(); const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2); return top?.classList.contains('react-flow__edgeupdater-source') || top?.classList.contains('react-flow__edgeupdater-target'); }),
    };
  });
  expect(hit.anchors).toHaveLength(4);
  expect(hit.anchors.every(a => a.hitRadius >= 16)).toBe(true);
  expect(hit.interaction).toBeLessThanOrEqual(8);
  expect(hit.topmost.every(Boolean)).toBe(true);
  // 1) 拖到画布空白处松手 → 这条执行连线被删掉
  const pane = await canvas.boundingBox();
  const start = await anchorNear(execIn);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(pane!.x + 30, pane!.y + 30, { steps: 14 });
  await page.mouse.up();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(1);
  await expect(execIn).not.toHaveClass(/port-linked/);
  // 2) 撤销把删掉的连线找回来
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
  await expect(execIn).toHaveClass(/port-linked/);
  // 3) 同一次拖动里改接：把「治疗」的执行入口挪到「造成伤害」的执行入口
  await page.getByLabel('搜索节点和属性').fill('造成伤害');
  await page.locator('.node-library').getByRole('button', { name: '造成伤害', exact: true }).first().click();
  const damage = canvas.locator('.react-flow__node').filter({ hasText: '造成伤害' }).first();
  await expect(damage).toBeVisible();
  // 新节点落在画布正中，可能压住旧节点，先自动布局把图整理开再拖端点。
  await page.getByRole('button', { name: /自动布局|布局中/ }).click();
  await expect(page.getByRole('button', { name: '自动布局' })).toHaveText('自动布局');
  const from = await anchorNear(execIn);
  const to = await center(damage.locator('.react-flow__handle[data-handleid="in"]'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(damage.locator('.react-flow__handle[data-handleid="in"]')).toHaveClass(/port-linked/);
  await expect(execIn).not.toHaveClass(/port-linked/);
  // 改接不是丢线：总数仍是两条（执行线换了落点，数据线没动）
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
});


test('the settings page offers three colour-scheme choices and remembers the pick (FB-035)', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');   // 没选过就是跟随系统，测试环境是浅色
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByRole('radiogroup', { name: '配色模式' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '跟随系统' })).toBeChecked();
  await page.getByRole('radio', { name: '深色' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.settings-effective').first()).toContainText('深色');   // 外观那一组的状态行（作品密码组另有一行）
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');   // 手动档写进站点数据，刷新与重开都保持
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('radio', { name: '跟随系统' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');   // 交回系统 = 立刻跟着系统的浅色
  await page.getByRole('button', { name: '黑夜模式', exact: true }).click();   // 侧栏一键切换＝写死手动档
  await expect(html).toHaveAttribute('data-theme', 'dark');
});

test('every explanation marker rides the same line as the title it follows (FB-123)', async ({ page }) => {
  // 真人 2026-11-30 复验：「目前有的问号在同一行有的问号会换行，应该统一成前者」。
  // 会换行的只有一个形状：列向 flex 的 <label>（字段名一行、控件一行）里把问号当兄弟节点插进去，问号就掉到下一行。
  // 这条量的是几何——凡前面有正文的落点，问号都必须贴在那行正文的右端，不许换行。
  const offLine = () => [...document.querySelectorAll('.help-tip')].flatMap((node) => {
    const tip = node.getBoundingClientRect();
    const text = [...(node.parentElement?.childNodes ?? [])].find(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    if (!text) return [];                       // 前面没有正文的落点（折叠行、工具行）不比
    const range = document.createRange();
    range.selectNode(text);
    const line = range.getBoundingClientRect();
    const sameLine = tip.left >= line.right - 4 && tip.top < line.top + 40 && tip.bottom > line.top - 8;
    return sameLine ? [] : [{ 正文: text.textContent?.trim().slice(0, 12), 文字行: Math.round(line.top), 文字右端: Math.round(line.right), 问号行: Math.round(tip.top), 问号左端: Math.round(tip.left) }];
  });
  const inlineOn = async (where: string) => expect(await page.evaluate(offLine), `${where}：有问号被拆到了下一行`).toEqual([]);

  await page.goto('/');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.waitForSelector('.settings-page');
  await inlineOn('设置页');

  await page.getByRole('button', { name: '内容工坊', exact: true }).click();
  await page.waitForSelector('.workshop-create-strip');
  await page.getByRole('button', { name: '新卡片', exact: true }).click();
  await page.waitForSelector('.property-form');
  // 「作品名注音」「使用费用（星星）」两颗就是原来会换行的那两处（列向 flex 的 label）
  await expect(page.locator('.property-form .help-tip')).not.toHaveCount(0);
  await inlineOn('工坊「作品属性」');

  // 新作品的草稿算「尚未保存」，退出编辑会先问一句（既知行为），这里直接确认退出
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '返回作品库', exact: true }).click();
  await page.waitForSelector('.workshop-create-strip');
  await page.getByRole('button', { name: '新储备效果', exact: true }).click();
  await page.waitForSelector('.display-effect-editor');
  await page.getByLabel('展示形态').selectOption('badge');
  await page.getByLabel('自定义文本').check();
  // 三颗都在场才算数：区块标题、附加动作、展示文本
  await expect(page.locator('.display-effect-editor .help-tip')).toHaveCount(3);
  await inlineOn('工坊「持有期间的展示」');
});

test('the guide page lists the follower rules right after the battle rules (FB-138)', async ({ page }) => {
  // FB-138（真人 2026-12-14）：指南页面新增「随从」一篇——位置钉在「战斗与恢复」之后、「制作与分享」之前，四段正文都渲染。
  await page.goto('/');
  await page.getByRole('button', { name: '规则与指南', exact: true }).click();
  await page.waitForSelector('.help-page');
  const titles = await page.locator('.help-grid article h2').allTextContents();
  const follower = titles.indexOf('随从');
  expect(follower).toBeGreaterThan(titles.indexOf('战斗与恢复'));
  expect(follower).toBeLessThan(titles.indexOf('制作与分享'));
  const article = page.locator('.help-grid article').filter({ has: page.getByRole('heading', { name: '随从', exact: true }) });
  await expect(article).toContainText('「获得随从」节点可接任意角色作品');
  await expect(article).toContainText('进攻时');
  await expect(article).toContainText('防守时');
  await expect(article).toContainText('不损失星星');
  await expect(article).toContainText('随从交换');
  await expect(article).toContainText('可复活');
});
