import { test, expect } from '@playwright/test';

test('manual AI export and upload validate before applying and need no API service', async ({page,request}) => {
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
  const upload=panel.getByLabel('上传 AI 回复 JSON');await expect(upload).toBeDisabled();
  await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('使用后获得 5 星星');
  const download=page.waitForEvent('download');await panel.getByRole('button',{name:'下载生成文档',exact:true}).click();expect((await download).suggestedFilename()).toBe('效果生成文档.txt');
  await panel.getByText('查看生成文档',{exact:true}).click();await expect(panel.getByLabel('生成文档内容')).toContainText('使用后获得 5 星星');await expect(panel.getByLabel('生成文档内容')).toContainText('sourcePort');
  await upload.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('not json')});await expect(panel.getByRole('heading',{name:'候选检查失败',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'应用到草稿',exact:true})).toHaveCount(0);
  await upload.setInputFiles({name:'question.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({kind:'clarify',message:'目标是谁？'}))});await expect(panel.getByRole('heading',{name:'请补充规则',exact:true})).toBeVisible();
  await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('效果拥有者');await panel.getByRole('button',{name:'下载生成文档',exact:true}).click();
  const effects={version:1,effect:{version:2,graphs:[{id:'g',name:'使用',kind:'event',hook:'onPlay',inputs:[],outputs:[],nodes:[{id:'e',type:'entry',config:{},values:{}},{id:'s',type:'action:change',config:{stat:'stars'},values:{amount:5}}],edges:[{id:'x',source:'e',sourcePort:'next',target:'s',targetPort:'in',kind:'exec'},{id:'y',source:'e',sourcePort:'self',target:'s',targetPort:'target',kind:'data'}]}],variables:[],records:[]},reserves:[]};
  const good={name:'reply.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({kind:'candidate',message:'获得星星',effects}))};
  await upload.setInputFiles(good);await expect(panel.getByRole('heading',{name:'候选已通过编译检查',exact:true})).toBeVisible();await panel.getByRole('button',{name:'应用到草稿',exact:true}).click();await expect(page.getByRole('button',{name:'撤销 AI 应用',exact:true})).toBeVisible();await page.getByRole('button',{name:'撤销 AI 应用',exact:true}).click();
  const editor=page.getByLabel('能力节点编辑器',{exact:true});await editor.getByLabel('搜索节点和属性').fill('保存值');await editor.getByRole('button',{name:'保存值',exact:true}).click();
  await upload.setInputFiles(good);await expect(panel.getByRole('button',{name:'应用到草稿',exact:true})).toBeDisabled();await expect(panel).toContainText('导出后原草稿已变化');expect(apiJobs).toBe(0);
});

// FB-043：AI 面板的引用清单里长按一项就能看这件作品的明细（右键与 Shift+F10 同一条路）。
test('a referenced work in the AI panel can be long-pressed to open its details (FB-043)', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'新卡片',exact:true}).click();
  await page.getByRole('button',{name:/效果节点/}).click();
  await page.getByRole('button',{name:'AI 编写',exact:true}).click();
  const panel=page.getByRole('region',{name:'AI 编写',exact:true});
  await panel.getByRole('button',{name:'带入作品说明',exact:true}).click();
  const download=page.waitForEvent('download');await panel.getByRole('button',{name:'下载生成文档',exact:true}).click();await download;
  await panel.getByText('本次导出的作品').click();
  const rows=panel.locator('.ai-reference-row');
  await expect(rows.first()).toBeVisible();
  const firstRow=rows.first();
  const rowName=(await firstRow.innerText()).split(' · ')[0].trim();
  expect(rowName.length).toBeGreaterThan(0);
  // FB-045：清单里不露内部名——种类写中文（卡片 / 储备效果 / 玩家角色…），内部 ID 只在悬停提示里。
  await expect(firstRow).toContainText(/ · (卡片|地图|储备效果|玩家角色|野怪|Boss)$/);
  const rowTexts=await rows.allInnerTexts();
  expect(rowTexts.some(text=>/ · (card|map|reserve|character)$/.test(text.trim()))).toBe(false);
  const anyId=(await rows.first().getAttribute('title'))??'';
  expect(anyId).toContain('ID');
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
  // 键盘也能打开（Shift+F10 是可读屏的等价入口），面板不会被这次长按搞坏。
  await firstRow.press('Shift+F10');
  await expect(page.locator('dialog.content-details').locator('header h2')).toHaveText(rowName);
  await page.getByRole('button',{name:'关闭明细',exact:true}).click();
  await expect(page.locator('dialog.content-details')).toHaveCount(0);
  await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('再获得 1 张卡片');
  await expect(panel.getByRole('button',{name:'下载生成文档',exact:true})).toBeEnabled();
});

// FB-059（真人 2026-11-12 18:21）：收起这份面板那颗按钮原来在标题行最右边，鼠标要跨整个面板才能点到，
// 改成在标题左边。只调 DOM 顺序（那一行是两端对齐的 flex，左右由顺序决定），文案与行为都不变。
test('the AI panel collapse button sits at the left of its heading (FB-059)', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'内容工坊',exact:true}).click();
  await page.getByRole('button',{name:'新卡片',exact:true}).click();
  await page.getByRole('button',{name:/效果节点/}).click();
  await page.getByRole('button',{name:'AI 编写',exact:true}).click();
  const panel=page.getByRole('region',{name:'AI 编写',exact:true});
  await expect(panel).toBeVisible();
  const heading = panel.locator('.section-heading').first();
  await expect(heading.locator('button'), '标题行只有这一颗按钮').toHaveCount(1);
  // DOM 顺序即左右：按钮在标题之前＝落在左边。
  const buttonBox = await heading.locator('button').boundingBox();
  const headingBox = await heading.locator('h2').boundingBox();
  expect(buttonBox, '按钮有位置').not.toBeNull();
  expect(headingBox, '标题有位置').not.toBeNull();
  expect(buttonBox!.x, '按钮在标题左边').toBeLessThan(headingBox!.x);
  await page.screenshot({ path: '.cache/screenshots/第二十九波/light-02-AI面板收起按钮在左上.png' });
  // 位置改了还能用：点它就收起面板（会话内容不丢，这是原来的行为）。
  await heading.locator('button').click();
  await expect(page.getByRole('region',{name:'AI 编写',exact:true})).toHaveCount(0);
});
