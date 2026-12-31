import { describe, expect, it } from 'vitest';
import { AiService } from '../server/ai';
import { aiSystemPrompt, decodeAiEffects, effectReferenceIds, encodeAiEffects, parseAiResponse } from '../src/shared/aiEffects';
import { samplePack } from '../src/shared/sample';
import { batchStarterDefinition } from '../src/shared/batchAi';
import { dynamicCostPatch } from '../src/shared/cardCost';
import { createGraph, createNode, t, type EffectGraph } from '../src/shared/graph/types';
import type { CardDefinition, Definition } from '../src/shared/types';

function fixture() {
  const definition = structuredClone(samplePack().definitions.find(d=>d.kind==='card')!);
  const graph = createGraph('event','使用','onPlay'), change = createNode('action:change',{x:450,y:80}); change.config.stat='stars'; change.values.amount=3;
  graph.nodes.push(change); graph.edges.push({id:'exec1',source:graph.nodes[0].id,sourcePort:'next',target:change.id,targetPort:'in',kind:'exec'},{id:'data1',source:graph.nodes[0].id,sourcePort:'self',target:change.id,targetPort:'target',kind:'data'});
  definition.effectGraph={version:2,graphs:[graph],variables:[],records:[]}; definition.scripts=[];
  return definition;
}
const service = () => new AiService(() => samplePack().definitions);
async function done(ai:AiService,id:string) { for(let i=0;i<400;i++){const job=ai.get(id);if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,10));}throw new Error('test timed out'); }
const request=(definition:Definition)=>({definition,referenceIds:[]});

describe('AI effect authoring',()=>{
  it('FB-133 keeps inline global effect kinds through AI exchange', () => {
    const d = fixture();
    if (d.kind !== 'card') throw new Error('expected card');
    d.inlineReserves = [{ kind: 'global', id: 'inline-weather', name: '天气', description: '', author: '', revision: 1, stacking: 'stack', unit: 'chapter', scripts: [], effectGraph: { version: 2, graphs: [], variables: [], records: [] } }];
    const result = decodeAiEffects(encodeAiEffects(d).effects, d, []);
    expect(result.kind === 'card' && result.inlineReserves?.[0].kind).toBe('global');
  });
  it('round trips compact IDs, keeps layout and rejects malformed responses and unauthorized references',()=>{
    const d=fixture(),{effects}=encodeAiEffects(d);
    expect(effects.effect.graphs[0].nodes[0].position).toBeUndefined();
    const restored=decodeAiEffects(effects,d,[]);expect(restored.effectGraph).toEqual(d.effectGraph);
    // 响应就是效果快照本身：带围栏的裸快照照常解析；旧对话格式的回复（clarify / candidate 外壳）一律拒绝。
    expect(parseAiResponse('```json\n' + JSON.stringify(effects) + '\n```')).toEqual(effects);
    expect(()=>parseAiResponse('说明 {"version":1}')).toThrow();
    expect(()=>parseAiResponse(JSON.stringify({kind:'candidate',message:'旧对话格式',effects}))).toThrow();
    effects.effect.graphs[0].nodes[1].values.target={$ref:'player',id:'fake-player'};
    expect(()=>decodeAiEffects(effects,d,[])).toThrow(/运行时实例/);
    effects.effect.graphs[0].nodes[1].values.target={$ref:'cardDefinition',id:'not-selected'};
    expect(()=>decodeAiEffects(effects,d,[])).toThrow(/引用/);
  });
  it('counts works referenced by the decoded candidate as locked references (FB-036)', () => {
    // AI 面板把这份清单里的引用画成勾不掉，并在旁边就地写明「效果内引用」，所以清单本身要先钉住。
    const d = fixture();
    // 引用的必须是「另一件」作品：自己的 id 会被清单剔掉（示例库第一张卡就是 seed-rest）。
    const other = samplePack().definitions.filter(item => item.kind === 'card' && item.id !== d.id)[0]!;
    const reference = structuredClone(other);
    expect(effectReferenceIds(d)).toEqual([]);                                  // 草稿本身没有外部引用
    const { effects } = encodeAiEffects(d);
    effects.effect.graphs[0].nodes[1].values.target = { $ref: 'cardDefinition', id: other.id };
    const decoded = decodeAiEffects(effects, d, [reference]);
    expect(effectReferenceIds(decoded)).toEqual([other.id]);                     // 候选里的引用进了必须清单
    expect(() => decodeAiEffects(effects, d, [])).toThrow(/引用未获允许/);         // 没在导出清单里的引用仍然被拒
  });
    it('creates inline reserves using the shared function and record library',()=>{
    const d=fixture();if(d.kind!=='card')throw new Error();
    const {effects}=encodeAiEffects(d), reserveGraph=createGraph('event','回合','turnStart');
    effects.reserves.push({id:'poison',name:'中毒',description:'每回合生效',unit:'turn',stacking:'stack',effect:{version:2,graphs:[reserveGraph],variables:[],records:[]}});
    const result=decodeAiEffects(effects,d,[]);expect(result.kind==='card'&&result.inlineReserves?.[0].id).not.toBe('poison');
    expect(result.kind==='card'&&result.inlineReserves?.[0].effectGraph?.graphs[0].hook).toBe('turnStart');
  });
  // FB-054：AI 那条通道不再限定卡片——角色也能读写卡内储备，交换格式仍是 version:1 的 {effect,reserves}。
  it('round trips inline reserves on a character and still rejects them on other kinds of work',()=>{
    const hero=structuredClone(samplePack().definitions.find(d=>d.kind==='character'&&d.role==='player')!) as Definition;
    hero.effectGraph={version:2,graphs:[createGraph('event','章节开始','chapterStart')],variables:[],records:[]}; hero.scripts=[];
    const {effects}=encodeAiEffects(hero);
    expect(effects.reserves).toEqual([]);
    effects.reserves.push({id:'hero-rage',name:'角色狂暴',description:'',unit:'chapter',stacking:'cross',effect:{version:2,graphs:[createGraph('event','回合','turnStart')],variables:[],records:[]}});
    const decoded=decodeAiEffects(effects,hero,[]);if(decoded.kind!=='character')throw new Error();
    expect(decoded.inlineReserves?.[0].name).toBe('角色狂暴');
    expect(decoded.inlineReserves?.[0].id).toMatch(/^reserve-/);
    // 再走一遍：沿用现有那份保持原 ID，不该每次都换个新号。
    const again=decodeAiEffects(encodeAiEffects(decoded).effects,decoded,[]);if(again.kind!=='character')throw new Error();
    expect(again.inlineReserves?.[0].id).toBe(decoded.inlineReserves?.[0].id);
    // 地图仍然没有这个容器。
    const stage=structuredClone(samplePack().definitions.find(d=>d.kind==='map')!) as Definition;
    const stageEffects=encodeAiEffects(stage).effects;
    stageEffects.reserves.push({id:'stage-rage',name:'场地储备',description:'',unit:'turn',stacking:'cross',effect:{version:2,graphs:[],variables:[],records:[]}});
    expect(()=>decodeAiEffects(stageEffects,stage,[])).toThrow(/卡内储备/);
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
  it('keeps the catalog and authoring guide complete and within budget',()=>{
    const d=fixture(),prompt=aiSystemPrompt(d,[]);
    // 规范正文改成编号说明书后变长，上限只用来兜住节点目录与当前快照这些数据块膨胀（卡组节点、手牌标记、点数限定与卡片事件订阅词表并入后仍在 52000 内；
    // FB-054 又把「卡内储备也开放给角色」写进 reserves 那两行，余量提到 52400，仍然只是兜底、不是目标值；
    // FB-056 新增「使用卡片限制 / 使用费用修正」两个常驻节点，目录按节点名 + 一句话说明自动收录，余量提到 53400；
    // FB-057 再加一颗「公开列表」（choosePublic）与那颗可选的「选择者」端口，余量提到 54400，仍然只是兜底、不是目标值；
    // FB-058 再加一颗「属性固定」（action:fixStat，常驻图专用、结算排在属性修正之后），余量提到 55400；
    // FB-066 再加一颗「限时属性调整」（action:adjustStatTimed，内部走引擎自带的储备）与 FB-067「计算 / 比较」的文本档说明，余量提到 56400，仍然只是兜底、不是目标值；
    // DEV-67 再加一颗「获取弃牌堆顶 X 张」（kit:discardTop，与「获取卡组顶 X 张」同一形状、同一分类的只读查询），余量提到 57400，仍然只是兜底、不是目标值；
    // DEV-73 再加两颗「结束战斗」「结束回合」（action:endBattle / action:endTurn，只登记一次中止请求、不当场改流程），余量提到 58400，仍然只是兜底、不是目标值；
    // 动态费用（真人 11-19）往说明书第 9 节加了两行（那台费用计算机怎么喂参、读不到按 0，以及「获取属性 → 费用」读的是现算值），
    // 目录本身没多节点，正文长了 80 多字，余量提到 59400，仍然只是兜底、不是目标值）。
    // selectArea adds dynamic geometry ports and all six shape contracts to the authoring guide.
    // DEV-141（真人 2026-11-30 的 FB-121）：再加一颗「展示特效」（action:showEffect）——目录按节点名＋一句话
    // 说明自动收录，说明书第 7 节还要写明它的端口随「落点」与「种类」变，多约 640 字，余量提到 63000，
    // 仍然只是兜底、不是目标值。
    // DEV-153（真人 2026-12-05）：那颗节点扩到二十二种、分三种范围，第 7 节那段要写清范围由种类派生、
    // 全屏与镜头两族的端口与并发口径（镜头同屏只有一颗），多约 580 字，余量提到 64000，仍然只是兜底。
    // DEV-160 / FB-131（真人 2026-12-05）：再加一颗常驻「伤害调整」（action:adjustDamage）——目录按节点名＋
    // 一句话说明自动收录，说明书第 9 节还要写明它的方向 / 运算 / 范围勾选 / 上下限与那条合并顺序，
    // 多约 600 字，余量提到 65000，仍然只是兜底。
    // DEV-164：编写指导扩充后实测 65553 字符，预算保留 947 字符余量。
    // 「卡片条件」（真人 2026-12-09）：说明书第 9 节给两条常驻节点补了 conditionGraphId 的形状与语义，
    // 实测 66768 字符，预算提到 67000，仍然只是兜底。
    // 2026-12-09：「常驻属性修正」加「运算」与骰子数量合并——第 9 节那条补了运算口径与合并顺序，
    // 实测 67220 字符，预算提到 67500，仍然只是兜底。
    // FB-133 adds five nodes and global ownership guidance; retain the complete catalog.
    // FB-138（真人 2026-12-14）：再加「随从」四颗节点与一节随从口径（第 7 节那条 config 形状也进目录），
    // 实测 72663 字符，预算提到 73000，仍然只是兜底。
    // 真人 2026-12-15（操作者）：choose 与 kit:chooseOrOnly 的「操作者」端口进目录、节点说明加一段，
    // 实测 73082 字符，预算提到 73500，仍然只是兜底。
    // DEV-209（2026-12-16）：再加一颗「插入列表」（kit:insert，列表/整理）——目录行自动收录，
    // 实测 73448 字符，预算 73500 不动（余量 52，仍然只是兜底）。
    // DEV-212（2026-12-16）：「展示列表」的「玩家」改可选——目录说明与编写指导各加一句，
    // 节点说明那段措辞随即压紧，预算 73500 仍不动（仍然只是兜底）。
    // FB-143（2026-12-16）：场地卡规则与音乐回退链进说明书，实测 73499 字符，预算 73500 仍不动（余量 1）。
    // DEV-214（2026-12-16）：对局「场地卡」属性与「清除场地」节点自动进目录（属性行＋节点行约 264 字），
    // 余量只剩 1，压不下这档结构性增量——预算提到 73800，仍然只是兜底。
    // FB-149（2026-12-21）：再加「玩家选择（多选）」与「公开列表（多选）」——目录按节点名＋一句话说明自动
    // 收录，第 7 节又多一行讲 min / max 与「结果＝列表」，实测约 75100 字符，预算提到 75500，仍然只是兜底。
    // DEV-228（2026-12-21）：再加一颗「自定义特效」（action:customEffect）——目录行自动收录，第 7 节
    // 又多一行讲三段代码契约、端口随 scope 变与「进队列并等待」，预算提到 76500，仍然只是兜底。
    // DEV-231（2026-12-22）：那颗节点功能过于复杂——作品级 AI 编写把它入口化：第 7 节剔除契约、
    // 目录说明压成入口＋空壳规则（完整契约只留在那颗节点自己的 AI 编写文档里），
    // 实测 75897 字符，预算 76500 不动（余量 603，仍然只是兜底）。
    // DEV-241：再加 7 颗主动效果节点，目录行自动收录，实测约 78586 字符，预算提到 79000，仍然只是兜底。
    // 本轮同一事件手卡／场上双图说明：实测 79040 字符，预算提到 79500，仍然只是兜底。
    // DEV-295（2026-12-31）：再加一颗「目标检测/升级」（action:normaCheck）——目录行自动收录
    //（节点名＋一句话说明），实测 79732 字符，预算提到 80000，仍然只是兜底。
    expect(prompt.length).toBeLessThan(80000);
    expect(prompt).toContain('action:customEffect');
    // DEV-231：空壳规则与「明确需求才添加」要写在作品级文档里（AI 才只加空壳、不替它写三段代码）；
    // 具体契约的词剔除出作品级文档——seatColor／durationMs／steps／offset-path 只留在那颗节点的 AI 编写文档里。
    expect(prompt).toContain('只在需求明确要用它时才添加');
    expect(prompt).toContain('空壳');
    expect(prompt).not.toContain('seatColor');expect(prompt).not.toContain('durationMs');expect(prompt).not.toContain('steps');expect(prompt).not.toContain('offset-path');
    expect(prompt).toContain('target 可选（不接＝效果拥有者）');
    expect(prompt).toContain('optional<');expect(prompt).toContain('action:change');expect(prompt).not.toContain('undefined');
    // FB-143：场地卡在手只响应 onPlay/onAcquire、展开后全功率与音乐回退链要写进说明书。
    expect(prompt).toContain('FIELD 手牌也只响应 onPlay 与 onAcquire');
    expect(prompt).toContain('场地卡＝展开场地时按卡片音乐→使用者角色音乐→地图音乐→停止回退');
    expect(prompt).toContain('triggerLocation');
    expect(prompt).toContain('"hand" 表示仅在手牌中按只读记录响应');
    expect(prompt).toContain('同一触发位置只允许一张');
    // DEV-214：场地卡属性与「清除场地」节点要进目录（AI 才写得出「清除场地」「读对局场地卡」）。
    expect(prompt).toContain('action:clearField');expect(prompt).toContain('fieldCard');
    // FB-138：随那一节与「获得随从」那颗节点的口径要都在（AI 才会把代替战斗 / 共用 / 交换写对）。
    expect(prompt).toContain('随从（FB-138）');expect(prompt).toContain('action:grantFollower');
    // DEV-141（FB-121）：这颗一次性特效节点要进目录，并且那条「端口会随 config 变」的口径得写在说明书里，
    // 否则 AI 会给「画面中央」那一档白接一条 target 数据线（实际端口里没有它）。
    expect(prompt).toContain('action:showEffect');expect(prompt).toContain('anchor=panel 才有 panel');
    // DEV-153：范围分组与镜头通道的口径也要在（AI 才会把「震屏」串进流程、不会给震屏白接落点端口）。
    expect(prompt).toContain('镜头特效同屏只有一颗');expect(prompt).toContain('effect 为 text 或 banner 才有 text');
    // DEV-73：两颗中止节点得进目录（含「双方已经打出的战斗卡都会照常结算」这条口径），AI 才写得出「打完这张卡就把战斗收掉」。
    expect(prompt).toContain('action:endBattle');expect(prompt).toContain('action:endTurn');
    expect(prompt).toContain('结束战斗');expect(prompt).toContain('双方已经选出的战斗卡都会在这场战斗里照常结算完');
    // 动态费用（真人 11-19）：AI 得知道 `dynamicCost` 这条标记是什么、那张自动生成的费用图喂哪三个参数、
    // 以及「获取属性 → 费用」读的是现算出来的基础值——不然它会照着 cost 那格判断一张卡贵不贵。
    expect(prompt).toContain('dynamicCost');expect(prompt).toContain('第一个输出端口 cost 的数值就是这张卡此刻的基础费用');
    // FB-066：这颗节点要在目录与规范正文里，AI 才知道「暂时的属性调整」不必先做一份储备效果。
    expect(prompt).toContain('action:adjustStatTimed');expect(prompt).toContain('__tune:');
    // FB-067：拼接是算法表里多出来的一项（不是并行模式），目录与说明书都要写清它输出文本。
    expect(prompt).toContain('concat');expect(prompt).toContain('文本拼接');
    // FB-056：新节点必须出现在目录里，AI 才写得出这两条；说明文本也在目录里，读者与 AI 看的是同一份措辞。
    expect(prompt).toContain('action:restrictCardUse');expect(prompt).toContain('action:adjustCardCost');
    // 「卡片条件」（真人 2026-12-09）：两条常驻节点的 config 里多了这颗计算子图，说明书要写清形状与语义。
    expect(prompt).toContain('conditionGraphId');expect(prompt).toContain('1 个输入端口接卡片实例');
    // 2026-12-09：「常驻属性修正」的运算口径与骰子数量合并要写进说明书，AI 才会给骰子数量挂乘除、给界限挂下限上限。
    expect(prompt).toContain('operator":"+"');expect(prompt).toContain('先全部加减累加');expect(prompt).toContain('diceMultiply 已并入它');
    // FB-057：「公开列表」连同那颗可选的「选择者」端口也要在目录里（AI 只用 nodes/inputs 描述构图）。
    expect(prompt).toContain('choosePublic');
    // FB-149：两颗多选节点也要进目录（AI 才写得出「挑 2–3 项」「结果是列表」）。
    expect(prompt).toContain('chooseMany');expect(prompt).toContain('choosePublicMany');
    // FB-058：「属性固定」也要进节点目录与规范正文，AI 才知道有这颗节点、以及它不是加法。
    expect(prompt).toContain('action:fixStat');
    expect(prompt).toContain('config 与 values 的分工');expect(prompt).toContain('返回前自查');
    // 重设计后没有对话：说明书按「需求」一节指路，响应契约只剩效果快照本身。
    expect(prompt).toContain('## 1 响应格式');expect(prompt).not.toContain('创作对话');
  });
  it('uses direct node documents and rejects the withdrawn step protocol',()=>{
    const prompt=aiSystemPrompt(fixture(),[]);expect(prompt).toContain('sourcePort');expect(prompt).not.toContain('紧凑步骤协议');
    expect(()=>parseAiResponse(JSON.stringify({kind:'candidate',message:'旧协议',effects:{v:2,effect:{graphs:[]}}}))).toThrow();
  });
  it('exports and imports manually without API profiles or outgoing requests',async()=>{
    const d=fixture(),ai=service(),req=request(d),document=ai.manualDocument({...req,requirement:'使用时获得3星星'}).document;
    expect(document).toContain('使用时获得3星星');expect(document).toContain('sourcePort');expect(document).toContain('### 允许外部引用');expect(document).toContain('创作者用法');expect(document).toContain('## 需求');expect(document).not.toContain('创作对话');expect(document).not.toContain('chat/completions');
    const result=await done(ai,ai.importManual({...req,response:JSON.stringify(encodeAiEffects(d).effects)}).id);
    expect(result.result?.candidate?.effectGraph).toBeDefined();expect(result.status).toBe('done');
    // 旧的对话式回复不再被接受：clarify 直接按检查失败处理，问题清单给诊断。
    const question=await done(ai,ai.importManual({...req,response:'{"kind":"clarify","message":"持续多久？"}'}).id);expect(question.result?.candidate).toBeUndefined();expect(question.result?.diagnostics?.length).toBeGreaterThan(0);
  });
  it('rejects malformed and unauthorized manual JSON without an applyable candidate',async()=>{
    const ai=service(),d=fixture(),req=request(d);
    for(const response of ['not json',JSON.stringify({kind:'candidate',message:'未知引用',effects:{...encodeAiEffects(d).effects,effect:{...encodeAiEffects(d).effects.effect,graphs:encodeAiEffects(d).effects.effect.graphs.map(g=>({...g,nodes:g.nodes.map(n=>n.type==='action:change'?{...n,values:{...n.values,target:{$ref:'cardDefinition',id:'invented'}}}:n)}))}}})]){
      const result=await done(ai,ai.importManual({...req,response}).id);expect(result.result?.candidate).toBeUndefined();expect(result.result?.diagnostics?.length).toBeGreaterThan(0);
    }
    expect(()=>ai.importManual({...req,response:'x'.repeat(2_000_001)})).toThrow();
    expect(()=>ai.manualDocument({...req,referenceIds:['missing'],requirement:'x'})).toThrow(/引用作品不存在/);
  });
  it('cancels a running manual import without applying a candidate',()=>{
    const ai=service(),d=fixture(),job=ai.importManual({...request(d),response:JSON.stringify(encodeAiEffects(d).effects)});
    expect(ai.cancel(job.id).status).toBe('cancelled');expect(ai.get(job.id).result).toBeUndefined();
    expect(()=>ai.get('missing-job')).toThrow(/任务不存在/);
  });
});

describe('batch AI authoring (FB-150 / DEV-255)',()=>{
  it('builds one confirmation-first document and accepts a complete multi-work response',async()=>{
    const card=batchStarterDefinition('card','batch-card-1','批量卡','', '测试');
    const reserve=batchStarterDefinition('reserve','batch-reserve-1','批量储备','', '测试');
    const text='作品一：卡片，使用时获得 3 星星。作品二：储备，每回合恢复 1 HP。';
    const ai=service();
    const document=ai.batchDocument({text,referenceIds:[]}).document;
    expect(document).toContain('先整理再编写');expect(document).toContain('向创作者提出一次确认');expect(document).toContain(text);expect(document).toContain('### 节点目录');expect(document).not.toContain('### 主作品');expect(document).not.toContain('### 当前效果');
    // DEV-288：批量是新建作品、没有「当前效果」可改——文档开头那几句不能留着单件通道的「改当前效果／先读主作品与当前效果」。
    expect(document).toContain('为每件作品编写效果快照');expect(document).toContain('先读文末的「需求」一节与上面的批量回复格式');expect(document).not.toContain('修改第 13 节「当前效果」');expect(document).not.toContain('先读文末的主作品、当前效果');
    const response=JSON.stringify({version:1,works:[{definition:card},{definition:reserve}]});
    const result=await done(ai,ai.importBatch({text,referenceIds:[],response}).id);
    expect(result.status).toBe('done');expect(result.result?.candidates).toHaveLength(2);
  });
  it('rejects a mismatched batch response without candidates',async()=>{
    const text='一件卡片，使用时获得 3 星星。';
    const response=JSON.stringify({version:1,works:[{definition:null}]});
    const ai=service();const result=await done(ai,ai.importBatch({text,referenceIds:[],response}).id);
    expect(result.result?.candidates).toBeUndefined();expect(result.result?.diagnostics?.length).toBeGreaterThan(0);
  });
  it('fills new-work defaults when AI omits author and revision',async()=>{
    const definition={kind:'card',name:'默认卡',level:2,cost:4,effectGraph:{version:2,graphs:[],variables:[],records:[]}};
    const explicit={kind:'reserve',id:'explicit-reserve',name:'显式储备',author:'AI作者',revision:4,stacking:'stack',unit:'battle',effectGraph:{version:2,graphs:[],variables:[],records:[]}};
    const response=JSON.stringify({version:1,works:[{definition},{definition:explicit}]});
    const ai=service();const result=await done(ai,ai.importBatch({text:'一件卡片。',referenceIds:[],response,author:'测试作者'}).id);
    const candidate=result.result?.candidates?.[0];
    expect(candidate?.author).toBe('测试作者');expect(candidate?.revision).toBe(1);
    if(candidate?.kind!=='card')throw new Error('expected card');
    expect(candidate.id).toMatch(/^card-/);expect(candidate.cardType).toBe('boost');expect(candidate.level).toBe(2);expect(candidate.cost).toBe(4);expect(candidate.maxCopies).toBe(3);
    const other=result.result?.candidates?.[1];
    if(other?.kind!=='reserve')throw new Error('expected reserve');
    expect(other?.author).toBe('AI作者');expect(other?.revision).toBe(4);expect(other?.stacking).toBe('stack');expect(other?.unit).toBe('battle');
  });
  it('imports the single-work effects snapshot through the batch response',async()=>{
    const original=fixture(),card=batchStarterDefinition('card','batch-effects-card','批量效果卡','', '测试');
    const {effects}=encodeAiEffects(original);
    const response=JSON.stringify({version:1,works:[{definition:{...card,effects}}]});
    const ai=service();const result=await done(ai,ai.importBatch({text:'一件带效果的卡片。',referenceIds:[],response}).id);
    expect(result.status).toBe('done');expect(result.result?.diagnostics).toBeUndefined();
    const candidate=result.result?.candidates?.[0];
    expect(candidate?.effectGraph?.graphs).toHaveLength(1);expect(candidate?.scripts).toHaveLength(1);
  });
  it('accepts a batch reply without requirements text',async()=>{
    const card=batchStarterDefinition('card','batch-direct-card','直接导入卡','', '测试');
    const response=JSON.stringify({version:1,works:[{definition:card}]});
    const ai=service();const result=await done(ai,ai.importBatch({referenceIds:[],response}).id);
    expect(result.status).toBe('done');expect(result.result?.candidates).toHaveLength(1);
  });
});

// 真人反馈：AI 生成的动态费用卡当场报「找不到费用计算子图」。AI 通道（单件与批量）重建候选时，
// 那张专属费用图可能丢了、换了 id，或（批量）根本没绑 costGraphId——解码侧要按「认得出沿用、认不出生成」补回。
describe('AI dynamic-cost binding',()=>{
  const dynamicFixture = () => {
    const card = fixture();
    if (card.kind !== 'card') throw new Error('expected card');
    card.dynamicCost = true;
    Object.assign(card, dynamicCostPatch(card, true));
    return card;
  };
  const costPorts = (card: CardDefinition) => card.effectGraph!.graphs.find(graph => graph.id === card.costGraphId);
  it('regenerates the cost subgraph when the returned snapshot drops it (single)', () => {
    const card = dynamicFixture();
    const { effects } = encodeAiEffects(card);
    const stripped = { ...effects, effect: { ...effects.effect, graphs: effects.effect.graphs.filter(graph => graph.kind !== 'function') } };
    const result = decodeAiEffects(stripped, card, []);
    if (result.kind !== 'card') throw new Error('expected card');
    expect(result.dynamicCost).toBe(true);
    expect(result.costGraphId).toBeTruthy();
    const costGraph = costPorts(result);
    expect(costGraph?.kind).toBe('function');
    expect(costGraph?.inputs.map(port => port.id)).toEqual(['user', 'card', 'base', 'game']);
    expect(costGraph?.outputs[0].id).toBe('cost');
  });
  it('keeps the same cost subgraph when the snapshot carries it back (single)', () => {
    const card = dynamicFixture();
    const result = decodeAiEffects(encodeAiEffects(card).effects, card, []);
    if (result.kind !== 'card') throw new Error('expected card');
    expect(result.costGraphId).toBe(card.costGraphId);
    expect(result.effectGraph!.graphs.filter(graph => graph.kind === 'function')).toHaveLength(1);
  });
  it('binds a fresh cost subgraph for a dynamic-cost card in a batch reply', async () => {
    const card = batchStarterDefinition('card', 'batch-dyn-card', '批量动态卡', '', '测试');
    const effects = { version: 1 as const, effect: { version: 2 as const, graphs: [createGraph('event', '使用此卡', 'onPlay')], variables: [], records: [] }, reserves: [] };
    const response = JSON.stringify({ version: 1, works: [{ definition: { ...card, dynamicCost: true, effects } }] });
    const ai = service();
    const result = await done(ai, ai.importBatch({ text: '一张动态费用卡。', referenceIds: [], response }).id);
    expect(result.status).toBe('done');
    expect(result.result?.diagnostics).toBeUndefined();
    const candidate = result.result?.candidates?.[0];
    if (candidate?.kind !== 'card') throw new Error('expected card');
    expect(candidate.dynamicCost).toBe(true);
    expect(candidate.costGraphId).toBeTruthy();
    const costGraph = costPorts(candidate);
    expect(costGraph?.kind).toBe('function');
    expect(costGraph?.inputs.map(port => port.id)).toEqual(['user', 'card', 'base', 'game']);
    expect(costGraph?.outputs[0].id).toBe('cost');
  });
  it('binds a fresh cost subgraph when a batch card supplies effectGraph directly (no effects snapshot)', async () => {
    // 批量通道里 AI 直接给 effectGraph（不走 decodeAiEffects）时，normalizeBatchCandidate 也要补回绑定。
    const card = batchStarterDefinition('card', 'batch-dyn-direct', '批量直供卡', '', '测试');
    const definition = { ...card, dynamicCost: true, effectGraph: { version: 2 as const, graphs: [createGraph('event', '使用此卡', 'onPlay')], variables: [], records: [] } };
    const response = JSON.stringify({ version: 1, works: [{ definition }] });
    const ai = service();
    const result = await done(ai, ai.importBatch({ text: '一张动态费用卡。', referenceIds: [], response }).id);
    expect(result.status).toBe('done');
    expect(result.result?.diagnostics).toBeUndefined();
    const candidate = result.result?.candidates?.[0];
    if (candidate?.kind !== 'card') throw new Error('expected card');
    expect(candidate.dynamicCost).toBe(true);
    expect(candidate.costGraphId).toBeTruthy();
    const costGraph = costPorts(candidate);
    expect(costGraph?.kind).toBe('function');
    expect(costGraph?.inputs.map(port => port.id)).toEqual(['user', 'card', 'base', 'game']);
    expect(costGraph?.outputs[0].id).toBe('cost');
  });
  it('remaps the card-condition subgraph reference (conditionGraphId)', () => {
    const document = { version: 2 as const, graphs: [] as EffectGraph[], variables: [], records: [] };
    const card: CardDefinition = { kind: 'card', cardType: 'boost', id: 'cond-card', name: '条件卡', author: '', description: '', revision: 1,
      cost: 3, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: document };
    const event = createGraph('event', '使用此卡', 'onPlay');
    const condition = createGraph('function', '条件');
    condition.inputs = [{ id: 'card', label: '卡片', type: t.optional(t.object('card')) }];
    condition.outputs = [{ id: 'ok', label: '满足', type: t.boolean }];
    const returns = createNode('return'); returns.values.ok = true;
    condition.nodes.push(returns);
    condition.edges.push({ id: 'c-next', kind: 'exec', source: condition.nodes[0].id, sourcePort: 'next', target: returns.id, targetPort: 'in' });
    const limit = createNode('action:restrictCardUse'); limit.config.conditionGraphId = condition.id;
    event.nodes.push(limit);
    event.edges.push({ id: 'c-exec', kind: 'exec', source: event.nodes[0].id, sourcePort: 'next', target: limit.id, targetPort: 'in' });
    event.edges.push({ id: 'c-target', kind: 'data', source: event.nodes[0].id, sourcePort: 'self', target: limit.id, targetPort: 'target' });
    document.graphs.push(event, condition);
    const result = decodeAiEffects(encodeAiEffects(card).effects, card, []);
    if (result.kind !== 'card') throw new Error('expected card');
    const node = result.effectGraph!.graphs.flatMap(graph => graph.nodes).find(item => item.type === 'action:restrictCardUse');
    expect(node?.config.conditionGraphId).toBeTruthy();
    expect(result.effectGraph!.graphs.some(graph => graph.id === node?.config.conditionGraphId)).toBe(true);
  });
});
