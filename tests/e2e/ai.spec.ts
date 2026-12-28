import { test, expect } from './fixtures';

// 重设计（真人 2026-12-12）：游戏端只做「生成文档」与「校验上传的 JSON」——对话概念整个去掉。
// 这条钉住新契约：JSON 直接上传（不需要先下载文档）、响应就是效果快照本身（旧 clarify 回复被拒）、
// 文档里不再有创作对话；校验通过后草稿又变，旧候选不能应用，重新上传即恢复。
test('manual AI document and direct JSON upload validate without any conversation state', async ({page,request}) => {
  let apiJobs=0;page.on('request',req=>{if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/ai/jobs')apiJobs++;});
  await expect((await request.get('/api/ai/settings')).status()).toBe(404);
  const cfg = await (await request.get('/api/config')).json() as {hostKey:string};
  await expect((await request.post('/api/ai/jobs',{data:{definition:null},headers:{'X-Forge-Key':cfg.hostKey}})).status()).toBe(404);
  await page.goto('/');
  // FB-035 恢复了侧栏「设置」页，但它只有外观一栏；API 直连那套设置依旧不在。
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await expect(page.getByRole('radiogroup',{name:'配色模式'})).toBeVisible();
  await expect(page.getByLabel('API 配置',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();await page.getByRole('button',{name:'新卡片',exact:true}).click();await page.getByRole('button',{name:/效果节点/}).click();await page.getByRole('button',{name:'AI 编写',exact:true}).click();
  const panel=page.getByRole('region',{name:'AI 编写',exact:true});
  await expect(panel.getByLabel('编写模式',{exact:true})).toHaveCount(0);await expect(panel.getByLabel('API 配置',{exact:true})).toHaveCount(0);
  // 直接上传：没有下载过文档也能传；面板里也没有对话区。
  const upload=panel.getByLabel('上传 AI 回复 JSON');await expect(upload).toBeEnabled();
  await expect(panel.locator('.ai-conversation')).toHaveCount(0);
  await upload.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('not json')});await expect(panel.getByRole('heading',{name:'候选检查失败',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'应用到草稿',exact:true})).toHaveCount(0);
  // 旧的对话式回复（clarify）不再被接受：AI 侧的问题在它自己的对话里问。
  await upload.setInputFiles({name:'question.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({kind:'clarify',message:'目标是谁？'}))});await expect(panel.getByRole('heading',{name:'候选检查失败',exact:true})).toBeVisible();
  // 下载文档仍然要求先填需求；文档里不再有「创作对话」一节。
  await expect(panel.getByRole('button',{name:'下载生成文档',exact:true})).toBeDisabled();
  await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('使用后获得 5 星星');
  const download=page.waitForEvent('download');await panel.getByRole('button',{name:'下载生成文档',exact:true}).click();expect((await download).suggestedFilename()).toBe('效果生成文档.txt');
  await panel.getByText('查看生成文档',{exact:true}).click();await expect(panel.getByLabel('生成文档内容')).toContainText('使用后获得 5 星星');await expect(panel.getByLabel('生成文档内容')).toContainText('sourcePort');await expect(panel.getByLabel('生成文档内容')).not.toContainText('创作对话');
  // 上传的就是效果快照本身，没有 kind / message 外壳。
  const effects={version:1,effect:{version:2,graphs:[{id:'g',name:'使用',kind:'event',hook:'onPlay',inputs:[],outputs:[],nodes:[{id:'e',type:'entry',config:{},values:{}},{id:'s',type:'action:change',config:{stat:'stars'},values:{amount:5}}],edges:[{id:'x',source:'e',sourcePort:'next',target:'s',targetPort:'in',kind:'exec'},{id:'y',source:'e',sourcePort:'self',target:'s',targetPort:'target',kind:'data'}]}],variables:[],records:[]},reserves:[]};
  await upload.setInputFiles({name:'reply.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(effects))});await expect(panel.getByRole('heading',{name:'候选已通过编译检查',exact:true})).toBeVisible();await panel.getByRole('button',{name:'应用到草稿',exact:true}).click();await expect(page.getByRole('button',{name:'撤销 AI 应用',exact:true})).toBeVisible();await page.getByRole('button',{name:'撤销 AI 应用',exact:true}).click();
  const editor=page.getByLabel('能力节点编辑器',{exact:true});await editor.getByLabel('搜索节点和属性').fill('保存值');await editor.getByRole('button',{name:'保存值',exact:true}).click();
  // 校验通过之后草稿又变了：旧候选只能看着，重新上传即可恢复可用。
  await expect(panel.getByRole('button',{name:'应用到草稿',exact:true})).toBeDisabled();await expect(panel).toContainText('草稿在校验通过后又变化了');
  await upload.setInputFiles({name:'reply2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(effects))});await expect(panel.getByRole('heading',{name:'候选已通过编译检查',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'应用到草稿',exact:true})).toBeEnabled();
  expect(apiJobs).toBe(0);
});

// FB-043：AI 面板里长按一项引用作品就能看它的明细（右键与 Shift+F10 同一条路）。
// DEV-188：引用清单换成了通用作品选择窗口，长按通道跟着搬进窗口行（窗口行自带这条通道）。
test('a referenced work in the AI panel can be long-pressed to open its details (FB-043)', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'新卡片',exact:true}).click();
  await page.getByRole('button',{name:/效果节点/}).click();
  await page.getByRole('button',{name:'AI 编写',exact:true}).click();
  const panel=page.getByRole('region',{name:'AI 编写',exact:true});
  await panel.getByRole('button',{name:'带入作品说明',exact:true}).click();
  const download=page.waitForEvent('download');await panel.getByRole('button',{name:'下载生成文档',exact:true}).click();await download;
  // 引用挑选那颗按钮收在「本次参与的作品」那行折叠标题底下，先展开再点（旧清单也是这么露出来的）。
  await panel.getByText('本次参与的作品').click();
  await panel.getByRole('button',{name:'选择引用作品…',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'选择引用作品…',exact:true});
  await expect(dialog).toBeVisible();
  const rows=dialog.locator('.work-picker-row-label');
  await expect(rows.first()).toBeVisible();
  const firstRow=rows.first();
  const rowName=await firstRow.locator('strong').innerText();
  expect(rowName.length).toBeGreaterThan(0);
  // FB-045：清单里不露内部名——种类写中文（卡片 / 储备效果 / 玩家角色…），内部 ID 只在悬停提示里。
  const anyId=(await firstRow.getAttribute('title'))??'';
  expect(anyId).toContain('ID');
  const rowTexts=await rows.allInnerTexts();
  expect(rowTexts.some(text=>/ · (card|map|reserve|character)$/.test(text.trim()))).toBe(false);
  // 长按那一下不能顺带把勾选改掉：明细只是只读展示。
  const checkbox=firstRow.getByRole('checkbox');
  const before=await checkbox.isChecked();
  await firstRow.click({button:'right'});
  const details=page.locator('dialog.content-details');
  await expect(details.locator('header h2')).toHaveText(rowName);
  await expect(details).toBeVisible();
  await page.getByRole('button',{name:'关闭明细',exact:true}).click();
  await expect(page.locator('dialog.content-details')).toHaveCount(0);
  await expect(checkbox).toBeChecked({checked:before});
  // 键盘也能打开（Shift+F10 是可读屏的等价入口），窗口不会被这次长按搞坏。
  await firstRow.press('Shift+F10');
  await expect(page.locator('dialog.content-details').locator('header h2')).toHaveText(rowName);
  await page.getByRole('button',{name:'关闭明细',exact:true}).click();
  await expect(page.locator('dialog.content-details')).toHaveCount(0);
  // 窗口先收掉，回到面板本身；重设计后需求留在输入框里（旧流程下载完会清空它，因为那段文字已进对话）；
  // label 里嵌着控件、可及名会带上显示值，所以这里照 FB-059 的先例用角色＋模糊名。
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await panel.getByRole('textbox',{name:/效果描述或修改要求/}).fill('再获得 1 张卡片');
  await expect(panel.getByRole('button',{name:'下载生成文档',exact:true})).toBeEnabled();
});

// FB-059（真人 2026-11-12 18:21）：收起这份面板那颗按钮原来在标题行最右边，鼠标要跨整个面板才能点到，
// 改成在标题左边。只调 DOM 顺序（那一行是两端对齐的 flex，左右由顺序决定），文案与行为都不变。
// FB-059（真人 2026-11-12 18:21：「收起那颗按钮在右上角，鼠标要跨过整块面板才点得到」）当年把它挪到标题左边；
// FB-105 返工（真人 2026-11-25 10:47：「由「AI编写」按钮展开，然后需要在展开的部分中再点击另外一个按钮来进行收起，
// 不符合直觉」）现在整块收成一行标题的折叠，那颗按钮不再是面板里的第二颗。这里钉住 FB-059 真正要保护的两件事：
// **开关标记在标题左边**（不用跨过面板去找）与**收起不丢内容**（填过的要求还在）。
test('the AI panel toggles from one row with the switch left of its title (FB-059)', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'新卡片',exact:true}).click();
  await page.getByRole('button',{name:/效果节点/}).click();
  await page.getByRole('button',{name:'AI 编写',exact:true}).click();
  const panel=page.getByRole('region',{name:'AI 编写',exact:true});
  await expect(panel).toBeVisible();
  const head = page.locator('.ai-collapse-toggle');
  const chevronBox = await head.locator('.ai-collapse-chevron').boundingBox();
  const titleBox = await head.locator('.ai-collapse-title').boundingBox();
  expect(chevronBox, '折叠行有开关标记').not.toBeNull();
  expect(titleBox, '折叠行有标题').not.toBeNull();
  expect(chevronBox!.x, '开关标记在标题左边').toBeLessThan(titleBox!.x);
  // 展开着的面板里不再另放第二颗收起用的按钮。
  await expect(panel.getByRole('button', { name: '关闭 AI 面板' }), '面板里还有第二颗收起用的按钮').toHaveCount(0);
  // 先填一句要求，收起，再展开——内容还在（FB-059 那条「只收起、不丢会话」的行为没丢）。
  // 填过字之后这颗输入框的可及名会带上输入的内容（label 里嵌着控件，名字按显示值算），
  // 所以这里不按 exact 名字找，改用角色 + 模糊名（应用自己的可读性没动）。
  const ask = panel.getByRole('textbox', { name: /效果描述或修改要求/ });
  await ask.fill('保留我这段话');
  await head.click();
  await expect(page.getByRole('region', { name: 'AI 编写', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'AI 编写', exact: true }).click();
  await expect(ask).toHaveValue('保留我这段话');
  await page.screenshot({ path: '.cache/screenshots/第二十九波/light-02-AI面板收起按钮在左上.png' });
});

// FB-105（真人 2026-11-25 01:11：「目前AI编写部分非常占地方且预览和上下折叠会反复改变界面布局。
// 将其放到制作界面最底下（节点图的更下方）」）。这里钉三件事：
// ① 打开／关闭前后节点图那块的位置与高度**一字不变**（改前面板插在图上方，一展开就把整张图顶下去）；
// ② 面板与那一行折叠标题都排在节点图下面；
// ③ 返工（真人 2026-11-25 10:47）：**同一行标题就是开关**，点一下展开、再点一下收起；
//    折叠着的时候那一行仍然在、标题要显眼（比正文大一号的粗体），不能缩成一句看不清的小字。
test('the AI panel sits below the node graph and no longer moves it (FB-105)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'新卡片',exact:true}).click();
  await page.getByRole('button',{name:/效果节点/}).click();
  const editor = page.getByLabel('能力节点编辑器', { exact: true });
  await expect(editor).toBeVisible();
  const head = page.locator('.ai-collapse-toggle');
  const region = page.getByRole('region', { name: 'AI 编写', exact: true });
  // 量文档坐标（rect + scrollY），不量视口坐标：那一行现在在页面最底下，点它会顺带把页面滚一段，
  // 视口坐标跟着变，那样量到的是滚动条而不是布局（第一版就这么红过一次：差 36px）。
  const geometry = () => editor.evaluate(node => {
    const box = node.getBoundingClientRect();
    return { top: box.top + window.scrollY, height: box.height };
  });
  // 折叠态：没有面板，但那一行标题在、写得清、还显眼（真人点名「折叠状态下让视觉上更显眼一些」）。
  await expect(region).toHaveCount(0);
  await expect(head).toBeVisible();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  const titleFont = await head.locator('.ai-collapse-title').evaluate(node => {
    const style = getComputedStyle(node);
    return { size: parseFloat(style.fontSize), weight: Number(style.fontWeight), text: node.textContent ?? '' };
  });
  expect(titleFont.text.trim(), '折叠行没写这是什么').toBe('AI 编写效果');
  expect(titleFont.size, `折叠态标题字号 ${titleFont.size}px，不比正文显眼`).toBeGreaterThanOrEqual(15);
  expect(titleFont.weight, `折叠态标题字重 ${titleFont.weight}，不够显眼`).toBeGreaterThanOrEqual(700);
  const headBox = await head.boundingBox();
  expect(headBox, '折叠行有尺寸').not.toBeNull();
  expect(headBox!.width, '折叠行没有铺满那一排').toBeGreaterThan(600);
  const before = await geometry();
  expect(await head.evaluate(node => node.getBoundingClientRect().top + window.scrollY), '折叠行不在节点图下方').toBeGreaterThanOrEqual(before.top + before.height - 1);
  await head.click();
  await expect(region).toBeVisible();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  // 同一行就是收起的开关：可及名跟着变（读屏也听得懂现在这点是收起）。
  await expect(head).toHaveAttribute('aria-label', '关闭 AI 面板');
  const during = await geometry();
  expect(Math.abs(during.top - before.top), `打开 AI 面板后节点图被挪了 ${during.top - before.top}px`).toBeLessThan(1);
  expect(Math.abs(during.height - before.height), `打开 AI 面板后节点图高度变了 ${during.height - before.height}px`).toBeLessThan(1);
  expect(await region.evaluate(node => node.getBoundingClientRect().top + window.scrollY), 'AI 面板不在节点图下方').toBeGreaterThanOrEqual(during.top + during.height - 1);
  // 再点同一行就收起（不再需要在展开的部分里另找一颗按钮）。
  await head.click();
  await expect(region).toHaveCount(0);
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  const after = await geometry();
  expect(Math.abs(after.top - before.top), '收起 AI 面板后节点图没回到原位').toBeLessThan(1);
  expect(Math.abs(after.height - before.height), '收起 AI 面板后节点图高度没复原').toBeLessThan(1);
});

test('batch AI generates a confirmation-first document and saves multiple works (FB-150)', async ({page,request}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'批量 AI 生成',exact:true}).click();
  const panel=page.locator('.batch-ai-panel');await expect(panel).toBeVisible();
  const requirements='作品一：卡片，使用时获得 3 星星。作品二：储备，每回合恢复 1 HP。';
  await panel.locator('input[type=file]').nth(0).setInputFiles({name:'requirements.txt',mimeType:'text/plain',buffer:Buffer.from(requirements)});
  await expect(panel.getByText('已读取 requirements.txt',{exact:true})).toBeVisible();
  const download=page.waitForEvent('download');await panel.getByRole('button',{name:'下载批量生成文档',exact:true}).click();expect((await download).suggestedFilename()).toBe('批量效果生成文档.txt');
  const card={kind:'card',id:'fb150-card',name:'AI 批量卡',effectGraph:{version:2,graphs:[],variables:[],records:[]}};
  const reserve={kind:'reserve',id:'fb150-reserve',name:'AI 批量储备',effectGraph:{version:2,graphs:[],variables:[],records:[]}};
  const response=JSON.stringify({version:1,works:[{definition:card},{definition:reserve}]});
  await panel.getByLabel('上传 AI 回复 JSON').setInputFiles({name:'reply.json',mimeType:'application/json',buffer:Buffer.from(response)});
  await expect(page.getByText('已批量保存 2 件作品',{exact:true})).toBeVisible();
  const library=await (await request.get('/api/library')).json();expect(library.definitions.some((d:{id:string})=>d.id==='fb150-card')).toBe(true);expect(library.definitions.some((d:{id:string})=>d.id==='fb150-reserve')).toBe(true);
});

test('batch AI uploads a JSON reply without requirements text (FB-150)', async ({page,request}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'批量 AI 生成',exact:true}).click();
  const panel=page.locator('.batch-ai-panel');await expect(panel).toBeVisible();
  await expect(panel.getByRole('button',{name:'下载批量生成文档',exact:true})).toBeDisabled();
  const card={kind:'card',id:'fb150-direct-card',name:'AI 直接导入卡',effectGraph:{version:2,graphs:[],variables:[],records:[]}};
  const response=JSON.stringify({version:1,works:[{definition:card}]});
  await panel.getByLabel('上传 AI 回复 JSON').setInputFiles({name:'reply.json',mimeType:'application/json',buffer:Buffer.from(response)});
  await expect(page.getByText('已批量保存 1 件作品',{exact:true})).toBeVisible();
  const library=await (await request.get('/api/library')).json();expect(library.definitions.some((d:{id:string})=>d.id==='fb150-direct-card')).toBe(true);
});
