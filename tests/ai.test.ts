import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { AiService } from '../server/ai';
import { aiSystemPrompt, compactAiMessages, decodeAiEffects, encodeAiEffects, parseAiResponse } from '../src/shared/aiEffects';
import { samplePack } from '../src/shared/sample';
import { createGraph, createNode, t } from '../src/shared/graph/types';
import type { Definition } from '../src/shared/types';

const dirs:string[] = [], servers:Server[] = [];
afterEach(async () => { for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise<void>(resolve => s.close(()=>resolve())); } dirs.splice(0).forEach(d=>rmSync(d,{recursive:true,force:true})); });
function fixture() {
  const definition = structuredClone(samplePack().definitions.find(d=>d.kind==='card')!);
  const graph = createGraph('event','使用','onPlay'), change = createNode('action:change',{x:450,y:80}); change.config.stat='stars'; change.values.amount=3;
  graph.nodes.push(change); graph.edges.push({id:'exec1',source:graph.nodes[0].id,sourcePort:'next',target:change.id,targetPort:'in',kind:'exec'},{id:'data1',source:graph.nodes[0].id,sourcePort:'self',target:change.id,targetPort:'target',kind:'data'});
  definition.effectGraph={version:2,graphs:[graph],variables:[],records:[]}; definition.scripts=[];
  return definition;
}
async function mock(handler:(body:Record<string,unknown>,index:number)=>{ status?:number; text?:string; delay?:number; finishReason?:string }) {
  const calls:Record<string,unknown>[]=[];
  const server=createServer(async(req,res)=>{ const parts:Buffer[]=[]; for await(const p of req) parts.push(p); const body=JSON.parse(Buffer.concat(parts).toString()); calls.push(body); const result=handler(body,calls.length); if(result.delay) await new Promise(r=>setTimeout(r,result.delay)); if(res.destroyed)return;res.writeHead(result.status??200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{finish_reason:result.finishReason,message:{content:result.text??'OK'}}]})); });
  servers.push(server);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve)); const address=server.address() as {port:number}; return {url:`http://127.0.0.1:${address.port}/v1`,calls};
}
function service(url:string,timeout?:number) { const dir=mkdtempSync(join(tmpdir(),'forge-ai-'));dirs.push(dir);const ai=new AiService(dir,()=>samplePack().definitions,timeout);ai.saveSettings({profiles:[{id:'local',name:'Local',baseUrl:url,model:'mock',apiKey:'secret-test-key'}],defaultId:'local'});return {ai,dir}; }
async function done(ai:AiService,id:string) { for(let i=0;i<400;i++){const job=ai.get(id);if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,10));}throw new Error('test timed out'); }
const request=(definition:Definition)=>({profileId:'local',definition,referenceIds:[],messages:[{role:'user',content:'使用时获得3星星'}]});

describe('AI effect authoring',()=>{
  it('round trips compact IDs, keeps layout and rejects malformed responses and unauthorized references',()=>{
    const d=fixture(),{effects}=encodeAiEffects(d);
    expect(effects.effect.graphs[0].nodes[0].position).toBeUndefined();
    const restored=decodeAiEffects(effects,d,[]);expect(restored.effectGraph).toEqual(d.effectGraph);
    expect(parseAiResponse('```json\n{"kind":"clarify","message":"持续几回合？"}\n```').kind).toBe('clarify');
    expect(()=>parseAiResponse('说明 {"kind":"clarify"}')).toThrow();
    effects.effect.graphs[0].nodes[1].values.target={$ref:'player',id:'fake-player'};
    expect(()=>decodeAiEffects(effects,d,[])).toThrow(/运行时实例/);
    effects.effect.graphs[0].nodes[1].values.target={$ref:'cardDefinition',id:'not-selected'};
    expect(()=>decodeAiEffects(effects,d,[])).toThrow(/引用/);
  });
  it('creates inline reserves using the shared function and record library',()=>{
    const d=fixture();if(d.kind!=='card')throw new Error();
    const {effects}=encodeAiEffects(d), reserveGraph=createGraph('event','回合','turnStart');
    effects.reserves.push({id:'poison',name:'中毒',description:'每回合生效',unit:'turn',stacking:'stack',effect:{version:2,graphs:[reserveGraph],variables:[],records:[]}});
    const result=decodeAiEffects(effects,d,[]);expect(result.kind==='card'&&result.inlineReserves?.[0].id).not.toBe('poison');
    expect(result.kind==='card'&&result.inlineReserves?.[0].effectGraph?.graphs[0].hook).toBe('turnStart');
  });
  it('does not confuse short node or edge IDs with builtin field and port names',()=>{
    const d=fixture(),{effects}=encodeAiEffects(d),g=effects.effect.graphs[0];
    const first=g.nodes[0].id,last=g.nodes[1].id;
    g.nodes[0].id='entry';g.nodes[1].id='values';
    g.edges.forEach(e=>{e.source=e.source===first?'entry':e.source;e.target=e.target===last?'values':e.target;});
    g.edges[1].id='target';
    expect(decodeAiEffects(effects,d,[]).effectGraph?.graphs[0].edges[1].targetPort).toBe('target');
  });
  it('compiles multi-event, passive and inline effects with shared typed functions and isolated memory',()=>{
    const d=fixture();if(d.kind!=='card')throw new Error();d.cardType='gift';
    const doc=d.effectGraph!,fn=createGraph('function','加成');fn.outputs=[{id:'amount',label:'数值',type:t.finite}];
    const ret=createNode('return');ret.values.amount=2;fn.nodes.push(ret);fn.edges.push({id:'fn-next',source:fn.nodes[0].id,sourcePort:'next',target:ret.id,targetPort:'in',kind:'exec'});
    const passive=createGraph('passive','常驻'),call=createNode('call'),modifier=createNode('action:passiveModifier');call.config.graphId=fn.id;modifier.config.stat='atk';passive.nodes.push(call,modifier);
    passive.edges.push({id:'p-next',source:passive.nodes[0].id,sourcePort:'next',target:modifier.id,targetPort:'in',kind:'exec'},{id:'p-self',source:passive.nodes[0].id,sourcePort:'self',target:modifier.id,targetPort:'target',kind:'data'},{id:'p-value',source:call.id,sourcePort:'amount',target:modifier.id,targetPort:'amount',kind:'data'});
    doc.graphs.push(fn,passive,createGraph('event','每回合','turnStart'));doc.variables.push({id:'storage',name:'累计',type:t.number,scope:'memory',default:0});doc.records.push({id:'stats',name:'统计',fields:[{id:'target',label:'数量',type:t.number,default:0}]});
    const {effects}=encodeAiEffects(d),inline=createGraph('event','储备回合','turnStart');
    const sharedFn=effects.effect.graphs.find(g=>g.kind==='function')!,inlineCall=createNode('call'),capture=createNode('capture');inlineCall.config.graphId=sharedFn.id;inline.nodes.push(inlineCall,capture);inline.edges.push({id:'r-next',source:inline.nodes[0].id,sourcePort:'next',target:capture.id,targetPort:'in',kind:'exec'},{id:'r-result',source:inlineCall.id,sourcePort:sharedFn.outputs[0].id,target:capture.id,targetPort:'value',kind:'data'});
    effects.reserves.push({id:'new-buff',name:'共享储备',description:'测试',unit:'turn',stacking:'stack',effect:{version:2,graphs:[inline],records:[],variables:[{id:'reserve-count',name:'储备计数',type:t.number,scope:'reserve',default:0}]}});
    const result=decodeAiEffects(effects,d,[]);if(result.kind!=='card')throw new Error();const reserve=result.inlineReserves![0];expect(result.effectGraph?.graphs).toHaveLength(4);expect(reserve.effectGraph?.graphs.some(g=>g.kind==='function')).toBe(true);expect(reserve.effectGraph?.records).toEqual(result.effectGraph?.records);expect(reserve.effectGraph?.variables.some(v=>v.name==='累计')).toBe(false);expect(reserve.effectGraph?.variables.some(v=>v.name==='储备计数')).toBe(true);
  });
  it('stores keys locally without returning them and supports retain, clear and restart',()=>{
    const {ai,dir}=service('http://127.0.0.1:12345/v1');
    expect(JSON.stringify(ai.readSettings())).not.toContain('secret-test-key');expect(readFileSync(join(dir,'ai-settings.json'),'utf8')).toContain('secret-test-key');
    const next=new AiService(dir,()=>[]);expect(next.readSettings().profiles[0].hasKey).toBe(true);
    next.saveSettings({...next.readSettings(),profiles:next.readSettings().profiles.map(p=>({...p,name:'Changed'}))});expect(readFileSync(join(dir,'ai-settings.json'),'utf8')).toContain('secret-test-key');
    next.saveSettings({...next.readSettings(),profiles:next.readSettings().profiles.map(p=>({...p,clearKey:true}))});expect(next.readSettings().profiles[0].hasKey).toBe(false);
  });
  it('repairs a bad candidate and uses only current work and selected summaries',async()=>{
    const d=fixture(), reply=JSON.stringify({kind:'candidate',message:'增加星星',effects:encodeAiEffects(d).effects});
    const mockApi=await mock((_,i)=>({text:i===1?'invalid':reply})),{ai}=service(mockApi.url);
    const job=await done(ai,ai.start(request(d)).id);expect(job.status).toBe('done');expect(job.result?.candidate?.effectGraph).toBeDefined();expect(mockApi.calls).toHaveLength(2);
    const system=JSON.stringify(mockApi.calls[0].messages);expect(system).toContain('允许外部引用：[]');expect(system).not.toContain('secret-test-key');expect(aiSystemPrompt(d,[])).not.toContain('undefined');
  });
  it('stops after two repairs, and returns questions without applying changes',async()=>{
    const mockApi=await mock(()=>({text:'{}'})),{ai}=service(mockApi.url),d=fixture();
    const result=await done(ai,ai.start(request(d)).id);expect(mockApi.calls).toHaveLength(3);expect(result.result?.candidate).toBeUndefined();expect(result.result?.diagnostics?.length).toBeGreaterThan(0);
    const questionApi=await mock(()=>({text:JSON.stringify({kind:'clarify',message:'目标是谁？'})})),other=service(questionApi.url).ai;
    expect((await done(other,other.start(request(d)).id)).result).toEqual({kind:'clarify',message:'目标是谁？'});
  });
  it('reports auth and rate-limit errors without retries or response body disclosure',async()=>{
    for(const status of [401,429]){const mockApi=await mock(()=>({status,text:'secret-test-key'})),{ai}=service(mockApi.url);const result=await done(ai,ai.start(request(fixture())).id);expect(result.status).toBe('error');expect(result.error).toMatch(status===401?/鉴权/:/限流/);expect(JSON.stringify(result)).not.toContain('secret-test-key');expect(mockApi.calls).toHaveLength(1);}
  });
  it('compacts the catalog and candidate history without dropping user requirements',()=>{
    const d=fixture(),prompt=aiSystemPrompt(d,[]);
    expect(prompt.length).toBeLessThan(40000);
    expect(prompt).toContain('optional<');expect(prompt).toContain('action:change');
    const messages=[{role:'user' as const,content:'保持原条件'}, {role:'assistant' as const,content:JSON.stringify({kind:'candidate',message:'修改摘要',effects:encodeAiEffects(d).effects})}, {role:'assistant' as const,content:'目标是谁？'}];
    const compact=compactAiMessages(messages);expect(compact[0]).toEqual(messages[0]);expect(compact[2]).toEqual(messages[2]);expect(compact[1].content).toContain('修改摘要');expect(compact[1].content).not.toContain('graphs');
  });
  it('defaults to ten minutes, persists custom limits and reports per-attempt progress',async()=>{
    const api=await mock(()=>({delay:100,text:JSON.stringify({kind:'clarify',message:'目标？'})})),{ai,dir}=service(api.url);
    expect(ai.readSettings().profiles[0].timeoutSeconds).toBe(600);
    const settings=ai.readSettings();settings.profiles[0].timeoutSeconds=900;ai.saveSettings(settings);
    expect(new AiService(dir,()=>[]).readSettings().profiles[0].timeoutSeconds).toBe(900);
    expect(()=>ai.saveSettings({...settings,profiles:settings.profiles.map(p=>({...p,timeoutSeconds:0}))})).toThrow();
    const job=ai.start(request(fixture()));expect(job.timeoutSeconds).toBe(900);expect(job.phase).toBe('waiting');expect(job.inputCharacters).toBeGreaterThan(1000);expect(job.attemptStartedAt).toBeGreaterThan(0);
    const result=await done(ai,job.id);expect(result.status).toBe('done');expect(result.responseBytes).toBeGreaterThan(0);
  });
  it('identifies output truncation without making automatic repair calls',async()=>{
    const api=await mock(()=>({text:'{',finishReason:'length'})),{ai}=service(api.url);
    const result=await done(ai,ai.start(request(fixture())).id);expect(result.error).toMatch(/输出长度上限/);expect(api.calls).toHaveLength(1);
  });
  it('uses direct node documents and rejects the withdrawn step protocol',()=>{
    const prompt=aiSystemPrompt(fixture(),[]);expect(prompt).toContain('sourcePort');expect(prompt).not.toContain('紧凑步骤协议');
    expect(()=>parseAiResponse(JSON.stringify({kind:'candidate',message:'旧协议',effects:{v:2,effect:{graphs:[]}}}))).toThrow();
  });
  it('exports and imports manually without API profiles or outgoing requests',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'forge-manual-'));dirs.push(dir);const d=fixture(),ai=new AiService(dir,()=>samplePack().definitions);
    const req={...request(d),profileId:''};const document=ai.manualDocument(req).document;
    expect(document).toContain('使用时获得3星星');expect(document).toContain('sourcePort');expect(document).toContain('允许外部引用：[]');expect(document).not.toContain('secret-test-key');
    expect(ai.readSettings().profiles).toHaveLength(0);
    const result=await done(ai,ai.importManual({request:req,response:JSON.stringify({kind:'candidate',message:'手动生成',effects:encodeAiEffects(d).effects})}).id);
    expect(result.result?.candidate?.effectGraph).toBeDefined();expect(result.status).toBe('done');
    const question=await done(ai,ai.importManual({request:req,response:'{"kind":"clarify","message":"持续多久？"}'}).id);expect(question.result?.kind).toBe('clarify');
  });
  it('rejects malformed and unauthorized manual JSON without an applyable candidate',async()=>{
    const {ai}=service('http://127.0.0.1:1/v1'),d=fixture(),req={...request(d),profileId:''};
    for(const response of ['not json',JSON.stringify({kind:'candidate',message:'未知引用',effects:{...encodeAiEffects(d).effects,effect:{...encodeAiEffects(d).effects.effect,graphs:encodeAiEffects(d).effects.effect.graphs.map(g=>({...g,nodes:g.nodes.map(n=>n.type==='action:change'?{...n,values:{...n.values,target:{$ref:'cardDefinition',id:'invented'}}}:n)}))}}})]){
      const result=await done(ai,ai.importManual({request:req,response}).id);expect(result.result?.candidate).toBeUndefined();expect(result.result?.diagnostics?.length).toBeGreaterThan(0);
    }
    expect(()=>ai.importManual({request:req,response:'x'.repeat(2_000_001)})).toThrow();
    expect(()=>ai.manualDocument({...req,referenceIds:['missing']})).toThrow(/引用作品不存在/);
  });
  it('times out and cancels upstream requests without resuming or applying results',async()=>{
    const mockApi=await mock(()=>({delay:200,text:'{}'})),{ai}=service(mockApi.url,20);expect((await done(ai,ai.start(request(fixture())).id)).error).toMatch(/超时/);
    const other=service(mockApi.url).ai,job=other.start(request(fixture()));other.cancel(job.id);expect(other.get(job.id).status).toBe('cancelled');await new Promise(r=>setTimeout(r,40));expect(other.get(job.id).result).toBeUndefined();
  });
});

