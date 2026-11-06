import { EffectLocationError } from '../src/shared/effectErrors';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import ELK from 'elkjs/lib/elk.bundled.js';
import { aiRequestSchema, aiSystemPrompt, compactAiMessages, decodeAiEffects, effectReferenceIds, parseAiResponse, type AiJob, type AiMessage, type AiSettings } from '../src/shared/aiEffects';
import { definitionSchema, validatePack } from '../src/shared/content';
import { CONTENT_VERSION, type Definition } from '../src/shared/types';
import { migrateLegacyEffects } from '../src/shared/graph/migration';
import { nodeDefinition } from '../src/shared/graph/registry';

const profileSchema = z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(80), baseUrl: z.string().max(2000).refine(value => { try { const u = new URL(value); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash; } catch { return false; } }, 'API 根地址无效'), model: z.string().min(1).max(200), apiKey: z.string().max(8000).default(''), timeoutSeconds: z.number().int().min(30).max(1800).default(600) });
type Profile = z.infer<typeof profileSchema>;
const settingsSchema = z.object({ profiles: z.array(profileSchema).max(20), defaultId: z.string().max(100) });
export class AiService {
  private settings: z.infer<typeof settingsSchema> = { profiles: [], defaultId: '' };
  private jobs = new Map<string, { view: AiJob; abort: AbortController }>();
  private file: string;
  private loadError = false;
  constructor(dataDir: string, private catalog: () => Definition[], private timeoutMs?: number) {
    this.file = join(dataDir, 'ai-settings.json');
    if (existsSync(this.file)) { try { this.settings = settingsSchema.parse(JSON.parse(readFileSync(this.file, 'utf8'))); } catch { this.loadError = true; } }
  }
  readSettings(): AiSettings { if(this.loadError) throw new Error('AI 配置文件损坏，请在设置页重新填写并保存；原文件尚未改动'); return { profiles: this.settings.profiles.map(({ apiKey, ...p }) => ({ ...p, hasKey: !!apiKey })), defaultId: this.settings.defaultId }; }
  saveSettings(value: unknown) {
    const incoming = z.object({ profiles: z.array(profileSchema.omit({ apiKey:true }).extend({ apiKey: z.string().max(8000).optional(), clearKey: z.boolean().optional() })).max(20), defaultId: z.string().max(100) }).parse(value);
    if (new Set(incoming.profiles.map(p => p.id)).size !== incoming.profiles.length) throw new Error('配置标识重复');
    if (incoming.defaultId && !incoming.profiles.some(p => p.id === incoming.defaultId)) throw new Error('默认配置不存在');
    const settings = { defaultId: incoming.defaultId, profiles: incoming.profiles.map(({ clearKey, ...p }) => ({ ...p, apiKey: clearKey ? '' : p.apiKey ?? this.settings.profiles.find(old => old.id === p.id)?.apiKey ?? '' })) };
    const temp = `${this.file}.tmp`; writeFileSync(temp, JSON.stringify(settings, null, 2), { mode: 0o600 }); renameSync(temp,this.file); this.settings = settings; this.loadError = false; return this.readSettings();
  }
  get(id: string) { const job = this.jobs.get(id); if (!job) throw new Error('生成任务不存在或服务已重启'); return structuredClone(job.view); }
  cancel(id: string) { const job = this.jobs.get(id); if (!job) throw new Error('生成任务不存在'); if (job.view.status === 'running') { job.view.status = 'cancelled'; job.abort.abort(); } return this.get(id); }
  private profile(id: string) { const p = this.settings.profiles.find(p => p.id === (id || this.settings.defaultId)); if (!p) throw new Error('请先在设置中保存 API 配置'); return structuredClone(p); }
  private async complete(profile: Profile, messages: { role: string; content: string }[], signal: AbortSignal, progress?: (patch: Partial<AiJob>) => void) {
    const abort = new AbortController(), cancel = () => abort.abort(); signal.addEventListener('abort',cancel,{once:true});
    const timeoutMs = this.timeoutMs ?? profile.timeoutSeconds * 1000;
    progress?.({phase:'waiting',attemptStartedAt:Date.now(),timeoutSeconds:timeoutMs/1000,inputCharacters:messages.reduce((sum,m)=>sum+m.content.length,0),responseBytes:0});
    let timedOut = false; const timer = setTimeout(() => { timedOut = true; abort.abort(); },timeoutMs);
    try {
      if (signal.aborted) throw new Error('cancelled');
      const response = await fetch(`${profile.baseUrl.replace(/\/+$/, '')}/chat/completions`, { method:'POST', redirect:'error', headers:{ 'Content-Type':'application/json', ...(profile.apiKey ? { Authorization:`Bearer ${profile.apiKey}` } : {}) }, body:JSON.stringify({ model:profile.model, messages, stream:false }), signal:abort.signal });
      if (!response.ok) { await response.body?.cancel(); throw new AiHttpError(response.status === 401 || response.status === 403 ? 'API 鉴权失败，请检查密钥和权限' : response.status === 429 ? 'API 请求受到限流，请稍后重试' : `API 请求失败（HTTP ${response.status}）`); }
      progress?.({phase:'receiving'});
      const reader = response.body?.getReader(); if (!reader) throw new AiHttpError('API 返回了空响应');
      let bytes = 0; const chunks: Uint8Array[] = [];
      while (true) { const part = await reader.read(); if (part.done) break; bytes += part.value.length; if (bytes > 4_000_000) { await reader.cancel(); throw new AiHttpError('API 响应超过大小限制'); } chunks.push(part.value); progress?.({responseBytes:bytes}); }
      let payload: unknown; try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AiHttpError('API 未返回有效 JSON 响应'); }
      const parsed = z.object({ choices:z.array(z.object({ finish_reason:z.string().nullable().optional(), message:z.object({ content:z.string() }) })).min(1) }).safeParse(payload);
      if (!parsed.success) throw new AiHttpError('API 响应缺少 choices[0].message.content 文本');
      if (parsed.data.choices[0].finish_reason === 'length') throw new AiHttpError('模型达到输出长度上限，未返回完整结果。请缩小本次需求或调整 API 服务的输出上限；增加本机超时无法解决截断。');
      return parsed.data.choices[0].message.content;
    } catch (error) { if (signal.aborted) throw new AiHttpError('已取消生成'); if (timedOut) throw new AiHttpError(`本机等待完整 API 响应超时（${timeoutMs/1000} 秒），已中止请求，未应用修改。可在设置中增加单次请求超时；非流式响应在完成前无法预览节点。`); if (error instanceof AiHttpError) throw error; throw new AiHttpError('无法连接 API，请检查地址与网络'); }
    finally { clearTimeout(timer); signal.removeEventListener('abort',cancel); }
  }
  test(profileId: string) { return this.startJob(async job => { await this.complete(this.profile(profileId),[{ role:'user',content:'Reply with OK.' }],job.abort.signal); job.view.result = { kind:'clarify', message:'连接成功' }; }); }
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
  start(value: unknown) {
    const {request,definition,references,system}=this.prepare(value),profile=this.profile(request.profileId);
    return this.startJob(async job => {
      const messages: { role:string; content:string }[] = [{ role:'system',content:system }, ...compactAiMessages(request.messages)];
      for (let attempt = 0; attempt < 3; attempt++) {
        if (job.abort.signal.aborted) return; job.view.attempt = attempt;
        const raw = await this.complete(profile,messages,job.abort.signal,patch=>Object.assign(job.view,patch));
        try {
          job.view.phase = 'validating';
          const result = parseAiResponse(raw);
          if (result.kind !== 'candidate') { job.view.result = result; return; }
          const candidate = decodeAiEffects(result.effects,definition,references);
          validatePack({ format:'orange-forge',version:CONTENT_VERSION,name: candidate.name,definitions:[candidate] });
          job.view.phase = 'layout';
          await layoutCandidate(candidate,definition,job.abort.signal);
          if (job.abort.signal.aborted) return;
          job.view.result = { kind:'candidate',message:result.message,candidate }; return;
        } catch (error) {
          const diagnostics = diagnosticsFor(error);
          job.view.result = { kind:'candidate',message:'候选未通过检查，请继续修改。',diagnostics };
          if (attempt === 2) return;
          messages.push({ role:'assistant',content:raw },{ role:'user',content:`候选检查失败，请修复并返回完整响应。诊断：${JSON.stringify(diagnostics)}` });
        }
      }
    });
  }
  private startJob(run: (job: { view:AiJob; abort:AbortController }) => Promise<void>) {
    if ([...this.jobs.values()].filter(j => j.view.status === 'running').length >= 2) throw new Error('已有两个 AI 请求正在进行，请先完成或取消');
    if (this.jobs.size >= 64) for (const [id,job] of this.jobs) { if (job.view.status !== 'running') { this.jobs.delete(id); break; } }
    const id = randomUUID(), job = { view:{ id,status:'running',attempt:0 } as AiJob, abort:new AbortController() }; this.jobs.set(id,job);
    void run(job).then(() => { if (job.view.status === 'running') job.view.status = 'done'; }).catch(error => { if (job.view.status === 'running') { job.view.status = 'error'; job.view.error = error instanceof AiHttpError ? error.message : '生成任务失败，请检查配置或重新生成'; } });
    return this.get(id);
  }
}
function diagnosticsFor(error:unknown) {
  return error instanceof z.ZodError ? error.issues.slice(0,12).map(v=>({path:v.path.join('.'),message:v.message})) : [{message:error instanceof Error?error.message:'候选格式无效',...(error instanceof EffectLocationError?{graphId:error.location.graphId,nodeId:error.location.nodeId,portId:error.location.portId}:{})}];
}
class AiHttpError extends Error {}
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
