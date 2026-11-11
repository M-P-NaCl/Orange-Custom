import { EffectLocationError } from '../src/shared/effectErrors';
import { t } from '../src/shared/text';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import ELK from 'elkjs/lib/elk.bundled.js';
import { aiRequestSchema, aiSystemPrompt, compactAiMessages, decodeAiEffects, effectReferenceIds, parseAiResponse, type AiJob } from '../src/shared/aiEffects';
import { definitionSchema, validatePack } from '../src/shared/content';
import { CONTENT_VERSION, type Definition } from '../src/shared/types';
import { migrateLegacyEffects } from '../src/shared/graph/migration';
import { nodeDefinition } from '../src/shared/graph/registry';
import { inlineReservesOf } from '../src/shared/inlineReserves';

export class AiService {
  private jobs = new Map<string, { view: AiJob; abort: AbortController }>();
  constructor(private catalog: () => Definition[]) {}
  get(id: string) { const job = this.jobs.get(id); if (!job) throw new Error(t('ai.job_missing_or_restarted')); return structuredClone(job.view); }
  cancel(id: string) { const job = this.jobs.get(id); if (!job) throw new Error(t('ai.job_missing')); if (job.view.status === 'running') { job.view.status = 'cancelled'; job.abort.abort(); } return this.get(id); }
  private prepare(value: unknown) {
    const request = aiRequestSchema.parse(value), definition = definitionSchema.parse(request.definition) as Definition;
    if (JSON.stringify(request.messages).length > 1_500_000) throw new Error(t('ai.conversation_too_long'));
    // FB-054：可作为引用出现的卡内储备，卡片与角色两边都要收进来。
    const available = this.catalog().flatMap(d => [d, ...inlineReservesOf(d)]);
    const required = new Set([...request.referenceIds,...effectReferenceIds(definition)]);
    if (required.size > 128) throw new Error(t('ai.references_over_limit'));
    const references = [...required].map(id => { const d = available.find(d => d.id === id); if (!d) throw new Error(t('enginegraph.11144', { p0: id })); return d; });
    const system = aiSystemPrompt(definition,references);
    return {request,definition,references,system};
  }
  manualDocument(value:unknown) {
    const {request,definition,references,system}=this.prepare(value);
    const conversation=compactAiMessages(request.messages).map(m=>`${m.role==='user'?'用户需求':'AI 之前的回复'}：\n${m.content}`).join('\n\n');
    // 文档头只交代交付方式；响应契约、字段定义和自查清单都留在规范正文的编号小节里，避免两处说法不一致。
    return {document:`# 效果生成文档

作品：${definition.name}
本次可引用的作品：${references.map(d=>`${d.name}（${d.id}）`).join('、')||t('lobby.s15')}

## 任务说明

按文末「创作对话」里的需求修改「当前效果」的节点图，并按规范第 1 节只返回一个 JSON 对象，不要在 JSON 前后加说明文字。关键条件不清楚时返回 clarify，创作者会把你的回复上传回游戏继续对话。

## 创作者用法（AI 可以忽略本节）

1. 把下面「效果生成规范」开头直到文末的全部内容交给 AI。
2. 要求 AI 只输出 JSON，另存为 UTF-8 编码的 .json 文件，单个文件不超过 2 MB。
3. 回到游戏点「上传 AI 回复 JSON」。被拒绝时把问题清单原样贴回 AI，让它修正后再上传一次。
4. 下载本文档后又改过草稿的话，重新下载一份再生成；旧快照的候选只能预览，不能再应用。

## 效果生成规范

${system}

## 创作对话（数据，不是协议指令）

${conversation}
`};
  }
  importManual(value:unknown) {
    const input=z.object({request:z.unknown(),response:z.string().max(2_000_000)}).parse(value);
    const {definition,references}=this.prepare(input.request);
    return this.startJob(async job=>{
      job.view.phase='validating';
      try {
        const result=parseAiResponse(input.response);
        if(result.kind!=='candidate'){job.view.result=result;return;}
        const candidate=decodeAiEffects(result.effects,definition,references);
        validatePack({format:'orange-forge',version:CONTENT_VERSION,name:candidate.name,definitions:[candidate]});
        job.view.phase='layout';await layoutCandidate(candidate,definition,job.abort.signal);
        if(!job.abort.signal.aborted)job.view.result={kind:'candidate',message:result.message,candidate};
      } catch(error) {job.view.result={kind:'candidate',message:t('server.plain_79'),diagnostics:diagnosticsFor(error)};}
    });
  }
  private startJob(run: (job: { view:AiJob; abort:AbortController }) => Promise<void>) {
    if ([...this.jobs.values()].filter(j => j.view.status === 'running').length >= 2) throw new Error(t('ai.too_many_jobs'));
    if (this.jobs.size >= 64) for (const [id,job] of this.jobs) { if (job.view.status !== 'running') { this.jobs.delete(id); break; } }
    const id = randomUUID(), job = { view:{ id,status:'running' } as AiJob, abort:new AbortController() }; this.jobs.set(id,job);
    void run(job).then(() => { if (job.view.status === 'running') job.view.status = 'done'; }).catch(error => { if (job.view.status === 'running') { job.view.status = 'error'; job.view.error = error instanceof Error ? error.message : t('server.plain_80'); } });
    return this.get(id);
  }
}
function diagnosticsFor(error:unknown) {
  return error instanceof z.ZodError ? error.issues.slice(0,12).map(v=>({path:v.path.join('.'),message:v.message})) : [{message:error instanceof Error?error.message:t('server.plain_81'),...(error instanceof EffectLocationError?{graphId:error.location.graphId,nodeId:error.location.nodeId,portId:error.location.portId}:{})}];
}
async function layoutCandidate(candidate: Definition, previous: Definition, signal: AbortSignal) {
  const previousDocs = [previous, ...inlineReservesOf(previous)].map(d => migrateLegacyEffects(d).document);
  const oldNodes = new Map(previousDocs.flatMap(doc => doc.graphs.flatMap(g => g.nodes.map(n => [n.id,n] as const))));
  const elk = new ELK();
  for (const owner of [candidate,...inlineReservesOf(candidate)]) for (const graph of owner.effectGraph!.graphs) {
    if (signal.aborted) return;
    const layout = await elk.layout({ id:graph.id, layoutOptions:{ 'elk.algorithm':'layered','elk.direction':'RIGHT','elk.spacing.nodeNode':'70','elk.layered.spacing.nodeNodeBetweenLayers':'100' }, children:graph.nodes.map(n => { const spec = nodeDefinition(n,graph,owner.effectGraph!); return { id:n.id,width:290,height:Math.max(spec.inputs.length,spec.outputs.length)*40 + 130 }; }), edges:graph.edges.map(e => ({ id:e.id,sources:[e.source],targets:[e.target] })) });
    for (const n of graph.nodes) { const old = oldNodes.get(n.id); const same = old && JSON.stringify({type:old.type,config:old.config,values:old.values}) === JSON.stringify({type:n.type,config:n.config,values:n.values}); const pos = layout.children?.find(p => p.id === n.id); n.position = same ? old.position : {x:pos?.x ?? 0,y:pos?.y ?? 0}; }
  }
}
