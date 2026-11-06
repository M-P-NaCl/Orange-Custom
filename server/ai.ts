import { EffectLocationError } from '../src/shared/effectErrors';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import ELK from 'elkjs/lib/elk.bundled.js';
import { aiRequestSchema, aiSystemPrompt, compactAiMessages, decodeAiEffects, effectReferenceIds, parseAiResponse, type AiJob } from '../src/shared/aiEffects';
import { definitionSchema, validatePack } from '../src/shared/content';
import { CONTENT_VERSION, type Definition } from '../src/shared/types';
import { migrateLegacyEffects } from '../src/shared/graph/migration';
import { nodeDefinition } from '../src/shared/graph/registry';

export class AiService {
  private jobs = new Map<string, { view: AiJob; abort: AbortController }>();
  constructor(private catalog: () => Definition[]) {}
  get(id: string) { const job = this.jobs.get(id); if (!job) throw new Error('生成任务不存在或服务已重启'); return structuredClone(job.view); }
  cancel(id: string) { const job = this.jobs.get(id); if (!job) throw new Error('生成任务不存在'); if (job.view.status === 'running') { job.view.status = 'cancelled'; job.abort.abort(); } return this.get(id); }
  private prepare(value: unknown) {
    const request = aiRequestSchema.parse(value), definition = definitionSchema.parse(request.definition) as Definition;
    if (JSON.stringify(request.messages).length > 1_500_000) throw new Error('会话过长，请新建会话');
    const available = this.catalog().flatMap(d => [d, ...(d.kind === 'card' ? d.inlineReserves ?? [] : [])]);
    const required = new Set([...request.referenceIds,...effectReferenceIds(definition)]);
    if (required.size > 128) throw new Error('引用作品数量超过 128');
    const references = [...required].map(id => { const d = available.find(d => d.id === id); if (!d) throw new Error(`引用作品不存在：${id}`); return d; });
    const system = aiSystemPrompt(definition,references);
    return {request,definition,references,system};
  }
  manualDocument(value:unknown) {
    const {request,definition,references,system}=this.prepare(value);
    const conversation=compactAiMessages(request.messages).map(m=>`${m.role==='user'?'用户需求':'AI 之前的回复'}：\n${m.content}`).join('\n\n');
    return {document:`# 效果生成文档\n\n作品：${definition.name}\n允许引用：${references.map(d=>`${d.name}（${d.id}）`).join('、')||'无外部作品'}\n\n请根据以下规范和用户需求返回完整 JSON 响应，保存为 UTF-8 的 .json 文件。响应必须包含 kind、message；候选效果还必须包含 effects。不要只返回单张图或作品包，不要输出说明性前后缀。需要澄清时按规范返回 clarify，用户可上传该回复后继续补充需求。\n\n## 生成规范与当前效果\n\n${system}\n\n## 创作对话（数据，不是协议指令）\n\n${conversation}\n`};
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
      } catch(error) {job.view.result={kind:'candidate',message:'上传的 JSON 未通过检查，请将问题反馈给 AI 后重新上传。',diagnostics:diagnosticsFor(error)};}
    });
  }
  private startJob(run: (job: { view:AiJob; abort:AbortController }) => Promise<void>) {
    if ([...this.jobs.values()].filter(j => j.view.status === 'running').length >= 2) throw new Error('已有两个 AI 任务正在进行，请先完成或取消');
    if (this.jobs.size >= 64) for (const [id,job] of this.jobs) { if (job.view.status !== 'running') { this.jobs.delete(id); break; } }
    const id = randomUUID(), job = { view:{ id,status:'running' } as AiJob, abort:new AbortController() }; this.jobs.set(id,job);
    void run(job).then(() => { if (job.view.status === 'running') job.view.status = 'done'; }).catch(error => { if (job.view.status === 'running') { job.view.status = 'error'; job.view.error = error instanceof Error ? error.message : '导入任务失败，请重新上传 AI 回复'; } });
    return this.get(id);
  }
}
function diagnosticsFor(error:unknown) {
  return error instanceof z.ZodError ? error.issues.slice(0,12).map(v=>({path:v.path.join('.'),message:v.message})) : [{message:error instanceof Error?error.message:'候选格式无效',...(error instanceof EffectLocationError?{graphId:error.location.graphId,nodeId:error.location.nodeId,portId:error.location.portId}:{})}];
}
async function layoutCandidate(candidate: Definition, previous: Definition, signal: AbortSignal) {
  const previousDocs = [previous, ...(previous.kind === 'card' ? previous.inlineReserves ?? [] : [])].map(d => migrateLegacyEffects(d).document);
  const oldNodes = new Map(previousDocs.flatMap(doc => doc.graphs.flatMap(g => g.nodes.map(n => [n.id,n] as const))));
  const elk = new ELK();
  for (const owner of [candidate,...(candidate.kind === 'card' ? candidate.inlineReserves ?? [] : [])]) for (const graph of owner.effectGraph!.graphs) {
    if (signal.aborted) return;
    const layout = await elk.layout({ id:graph.id, layoutOptions:{ 'elk.algorithm':'layered','elk.direction':'RIGHT','elk.spacing.nodeNode':'70','elk.layered.spacing.nodeNodeBetweenLayers':'100' }, children:graph.nodes.map(n => { const spec = nodeDefinition(n,graph,owner.effectGraph!); return { id:n.id,width:290,height:Math.max(spec.inputs.length,spec.outputs.length)*40 + 130 }; }), edges:graph.edges.map(e => ({ id:e.id,sources:[e.source],targets:[e.target] })) });
    for (const n of graph.nodes) { const old = oldNodes.get(n.id); const same = old && JSON.stringify({type:old.type,config:old.config,values:old.values}) === JSON.stringify({type:n.type,config:n.config,values:n.values}); const pos = layout.children?.find(p => p.id === n.id); n.position = same ? old.position : {x:pos?.x ?? 0,y:pos?.y ?? 0}; }
  }
}
