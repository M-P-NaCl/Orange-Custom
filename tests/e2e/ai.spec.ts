import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';

test('AI settings, clarification, preview, apply, undo, stale rejection and cancellation', async ({page,request}) => {
  let calls = 0, delay = 0;
  const messages: string[] = [];
  const effects = { version:1,effect:{version:2,graphs:[{id:'g',name:'使用此卡',kind:'event',hook:'onPlay',inputs:[],outputs:[],nodes:[{id:'entry',type:'entry',config:{},values:{}},{id:'reward',type:'action:change',config:{stat:'stars'},values:{amount:5}}],edges:[{id:'exec',source:'entry',sourcePort:'next',target:'reward',targetPort:'in',kind:'exec'},{id:'target',source:'entry',sourcePort:'self',target:'reward',targetPort:'target',kind:'data'}]}],variables:[],records:[]},reserves:[] };
  const mock = createServer(async(req,res)=>{ const parts:Buffer[]=[];for await(const chunk of req)parts.push(chunk);const body=JSON.parse(Buffer.concat(parts).toString());messages.push(JSON.stringify(body));calls++;const result=calls===1?{kind:'clarify',message:'奖励的目标是谁？'}:{kind:'candidate',message:'使用时效果拥有者获得 5 星星。',effects};if(delay)await new Promise(r=>setTimeout(r,delay));if(!res.destroyed){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(result)}}]}));} });
  await new Promise<void>(resolve=>mock.listen(0,'127.0.0.1',resolve));const address=mock.address() as {port:number};
  try {
    await page.goto('/');await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('button',{name:'新增 API 配置',exact:true}).click();
    const profile=page.locator('.ai-profile').last();await profile.getByLabel('配置名称',{exact:true}).fill('浏览器模拟 API');await profile.getByLabel('API 根地址',{exact:true}).fill(`http://127.0.0.1:${address.port}/v1`);await profile.getByLabel('模型名',{exact:true}).fill('mock');await expect(profile.getByLabel('单次请求超时（秒）',{exact:true})).toHaveValue('600');await profile.getByLabel('单次请求超时（秒）',{exact:true}).fill('900');await profile.locator('input[type=password]').fill('browser-secret');await profile.getByRole('button',{name:/设为默认|默认配置/}).click();await page.getByRole('button',{name:'保存设置',exact:true}).click();await expect(page.getByRole('status')).toContainText('API 设置已保存');
    const settings=await (await request.get('/api/ai/settings')).text();expect(settings).not.toContain('browser-secret');expect(JSON.parse(settings).profiles.some((p:{timeoutSeconds:number})=>p.timeoutSeconds===900)).toBe(true);
    await page.getByRole('button',{name:'内容工坊',exact:true}).click();await page.getByRole('button',{name:'新卡片',exact:true}).click();await page.getByLabel('作品名称',{exact:true}).fill('AI 浏览器验收');await page.getByRole('button',{name:/效果节点/}).click();
    await page.getByRole('button',{name:'AI 编写',exact:true}).click();const panel=page.getByRole('region',{name:'AI 编写',exact:true});
    await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('使用时奖励 5 星星');await panel.getByRole('button',{name:'发送给 AI',exact:true}).click();await expect(panel.getByRole('heading',{name:'请补充规则',exact:true})).toBeVisible();
    await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('效果拥有者');await panel.getByRole('button',{name:'发送给 AI',exact:true}).click();await expect(panel.getByRole('heading',{name:'候选已通过编译检查',exact:true})).toBeVisible();
    const editor=page.getByLabel('能力节点编辑器',{exact:true}),before=await editor.locator('.react-flow__node').count();await expect(panel.getByLabel('只读能力节点图')).toBeVisible();await panel.getByRole('button',{name:'应用到草稿',exact:true}).click();await expect(editor.locator('.react-flow__node')).toHaveCount(2);
    await page.getByRole('button',{name:'撤销 AI 应用',exact:true}).click();await expect(editor.locator('.react-flow__node')).toHaveCount(before);
    await editor.getByLabel('搜索节点和属性').fill('保存值');await editor.getByRole('button',{name:'保存值',exact:true}).click();await expect(panel.getByRole('button',{name:'应用到草稿',exact:true})).toBeDisabled();await expect(panel).toContainText('原草稿已变化');
    delay=1500;await panel.getByLabel('效果描述或修改要求',{exact:true}).fill('保持最新草稿，奖励改成5');await panel.getByRole('button',{name:'基于最新草稿重新生成',exact:true}).click();await expect(panel).toContainText('等待模型完整响应');await expect(panel).toContainText('/ 900 秒');await panel.getByRole('button',{name:'取消生成',exact:true}).click();await expect(panel).toContainText('生成已取消');
    await panel.getByRole('button',{name:'关闭 AI 面板',exact:true}).click();await page.getByRole('button',{name:'AI 编写',exact:true}).click();await expect(panel).toContainText('奖励的目标是谁');
    expect(messages[0]).toContain('允许外部引用：[]');expect(messages.join('')).not.toContain('browser-secret');
  } finally {mock.closeAllConnections();await new Promise<void>(resolve=>mock.close(()=>resolve()));}
});
