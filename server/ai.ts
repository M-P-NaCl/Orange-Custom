import { EffectLocationError } from '../src/shared/effectErrors';
import { t } from '../src/shared/text';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import ELK from 'elkjs/lib/elk.bundled.js';
import { aiDocumentRequestSchema, aiRequestSchema, aiSystemPrompt, decodeAiEffects, effectReferenceIds, parseAiResponse, type AiExchange, type AiJob } from '../src/shared/aiEffects';
// DEV-228（真人 2026-12-21）：「自定义特效」节点那颗 AI 编写——需求文档生成（同步、纯字符串，
// 契约与夹取口径在 customEffectAi／customEffectRuntime 两份里写一次）。
import { buildCustomEffectAiDocument } from '../src/shared/customEffectAi';
import { CUSTOM_EFFECT_LIMITS } from '../src/shared/customEffectRuntime';
import { definitionSchema, mergePack, validatePack } from '../src/shared/content';
import { bindCostGraph } from '../src/shared/cardCost';
import { CONTENT_VERSION, type Definition } from '../src/shared/types';
import { BATCH_AI_DOCUMENT_GUIDE, BATCH_AI_KINDS, BATCH_AI_TEXT_HEADING, batchDefaultName, batchDocumentRequestSchema, batchImportRequestSchema, batchStarterDefinition, batchSystemPrompt, parseBatchAiResponse, type BatchAiKind } from '../src/shared/batchAi';
import { samplePack, toCatalog } from '../src/shared/sample';
import { migrateLegacyEffects } from '../src/shared/graph/migration';
import { nodeDefinition } from '../src/shared/graph/registry';
import { inlineReservesOf } from '../src/shared/inlineReserves';

export class AiService {
  private jobs = new Map<string, { view: AiJob; abort: AbortController }>();
  constructor(private catalog: () => Definition[]) {}
  get(id: string) { const job = this.jobs.get(id); if (!job) throw new Error(t('ai.job_missing_or_restarted')); return structuredClone(job.view); }
  cancel(id: string) { const job = this.jobs.get(id); if (!job) throw new Error(t('ai.job_missing')); if (job.view.status === 'running') { job.view.status = 'cancelled'; job.abort.abort(); } return this.get(id); }
  private prepare<T extends z.ZodTypeAny>(value: unknown, schema: T) {
    const request = schema.parse(value), definition = definitionSchema.parse(request.definition) as Definition;
    // FB-054：可作为引用出现的卡内储备，卡片与角色两边都要收进来。
    const available = this.catalog().flatMap(d => [d, ...inlineReservesOf(d)]);
    const required = new Set([...request.referenceIds,...effectReferenceIds(definition)]);
    if (required.size > 128) throw new Error(t('ai.references_over_limit'));
    const references = [...required].map(id => { const d = available.find(d => d.id === id); if (!d) throw new Error(t('enginegraph.11144', { p0: id })); return d; });
    const system = aiSystemPrompt(definition,references);
    return {request,definition,references,system};
  }
  manualDocument(value:unknown) {
    const {request,definition,references,system}=this.prepare(value,aiDocumentRequestSchema);
    // 文档头只交代交付方式；响应格式、字段定义和自查清单都留在规范正文的编号小节里，避免两处说法不一致。
    return {document:`# 效果生成文档

作品：${definition.name}
本次可引用的作品：${references.map(d=>`${d.name}（${d.id}）`).join('、')||t('lobby.s15')}

## 任务说明

按文末「需求」一节修改「当前效果」的节点图，并按规范第 1 节只返回一个 JSON 对象（效果快照本身），不要在 JSON 前后加说明文字。关键条件不清楚时直接在对话里向创作者提问，创作者会转达你的问题。

## 创作者用法（AI 可以忽略本节）

1. 把下面「效果生成规范」开头直到文末的全部内容交给 AI。
2. 要求 AI 只输出 JSON，另存为 UTF-8 编码的 .json 文件，单个文件不超过 2 MB。
3. 回到游戏点「上传 AI 回复 JSON」——不需要先下载本文档就能直接上传。被拒绝时把问题清单原样贴回 AI 对话，让它修正后再上传一次。
4. 把文档交给 AI 之后又改过草稿的话，重新下载一份让 AI 重新生成，免得候选与草稿对不上。

## 效果生成规范

${system}

## 需求

${request.requirement}
`};
  }
  /**
   * DEV-228 重设计：「自定义特效」那颗节点的 AI 编写——只生成需求文档（与 manualDocument 同一条分工：
   * 游戏端只生成文档，对话与生成都在 AI 那一侧）。这颗节点的结果是它自己的配置 JSON
   * （paramCount／css／markup／script 四个字段）上传回来校验后直接填入——文档把契约讲全，AI 只拿它就能写。
   */
  customEffectDocument(value:unknown) {
    const input = z.object({
      requirement: z.string().max(4_000), paramCount: z.number().int().min(0).max(CUSTOM_EFFECT_LIMITS.paramMax),
      css: z.string().max(CUSTOM_EFFECT_LIMITS.cssMax).optional(),
      markup: z.string().max(CUSTOM_EFFECT_LIMITS.markupMax).optional(),
      script: z.string().max(CUSTOM_EFFECT_LIMITS.scriptMax).optional(),
    }).parse(value);
    return { document: buildCustomEffectAiDocument(input) };
  }
  batchDocument(value: unknown) {
    const input = batchDocumentRequestSchema.parse(value);
    const template = samplePack().definitions.find(d => d.kind === 'card');
    if (!template) throw new Error(t('server.plain_80'));
    const { system } = this.prepare({ definition: template, referenceIds: input.referenceIds, requirement: input.text }, aiDocumentRequestSchema);
    return { document: `${BATCH_AI_DOCUMENT_GUIDE}\n${batchSystemPrompt(system)}\n\n${BATCH_AI_TEXT_HEADING}\n${input.text}` };
  }
  importBatch(value: unknown) {
    const input = batchImportRequestSchema.parse(value);
    const author = input.author?.trim() ? input.author : t('workshop.value_5.5');
    return this.startJob(async job => {
      job.view.phase = 'validating';
      let currentIndex = -1;
      try {
        const response = parseBatchAiResponse(input.response);
        const available = this.catalog().flatMap(d => [d, ...inlineReservesOf(d)]);
        const references = input.referenceIds.map(id => {
          const reference = available.find(d => d.id === id);
          if (!reference) throw new Error(t('enginegraph.11144', { p0: id }));
          return reference;
        });
        const candidates = response.works.map((item, index) => {
          currentIndex = index;
          return normalizeBatchCandidate(item.definition, author, references);
        });
        currentIndex = -1;
        const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: t('server.library.pack_name'), definitions: candidates };
        const validated = validatePack(pack);
        const existing = new Set(this.catalog().map(definition => definition.id));
        if (validated.definitions.some(definition => existing.has(definition.id))) throw new Error(t('ai.batch_id_conflict'));
        const current = toCatalog({ format: 'orange-forge' as const, version: CONTENT_VERSION, name: t('server.library.pack_name'), definitions: this.catalog() });
        mergePack(current, validated, true);
        job.view.phase = 'layout';
        for (let index = 0; index < validated.definitions.length; index++) {
          if (job.abort.signal.aborted) return;
          await layoutCandidate(validated.definitions[index], undefined, job.abort.signal);
        }
        if (!job.abort.signal.aborted) job.view.result = { candidates: validated.definitions };
      } catch (error) {
        const diagnostics = diagnosticsFor(error).map(diagnostic => currentIndex >= 0 ? {
          ...diagnostic,
          message: t('ai.batch_item_failed', { p0: String(currentIndex + 1), p1: diagnostic.message }),
          path: `works.${currentIndex}${ 'path' in diagnostic && diagnostic.path ? `.${diagnostic.path}` : '' }`,
        } : diagnostic);
        job.view.result = { diagnostics };
      }
    });
  }
  importManual(value:unknown) {
    // 直接上传：按这一次提交的作品与引用清单校验，不依赖是否先下载过文档。
    const input=z.object({definition:z.unknown(),referenceIds:z.array(z.string().max(100)).max(128),response:z.string().max(2_000_000)}).parse(value);
    const {definition,references}=this.prepare(input,aiRequestSchema);
    return this.startJob(async job=>{
      job.view.phase='validating';
      try {
        // 响应就是效果快照本身；通过即整体替换当前效果，不再有别的回复种类。
        const candidate=decodeAiEffects(parseAiResponse(input.response),definition,references);
        validatePack({format:'orange-forge',version:CONTENT_VERSION,name:candidate.name,definitions:[candidate]});
        job.view.phase='layout';await layoutCandidate(candidate,definition,job.abort.signal);
        if(!job.abort.signal.aborted)job.view.result={candidate};
      } catch(error) {job.view.result={diagnostics:diagnosticsFor(error)};}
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
function normalizeBatchCandidate(raw: unknown, author: string, references: Definition[]): Definition {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(t('ai.batch_definition_mismatch'));
  const value = raw as Record<string, unknown>;
  const kind = value.kind as BatchAiKind;
  if (!BATCH_AI_KINDS.includes(kind)) throw new Error(t('ai.batch_kind_unsupported', { p0: String(value.kind ?? '') }));
  const id = typeof value.id === 'string' && value.id ? value.id : `${kind}-${randomUUID().slice(0, 12)}`;
  const name = typeof value.name === 'string' && value.name ? value.name : batchDefaultName(kind);
  const description = typeof value.description === 'string' ? value.description : '';
  const starter = batchStarterDefinition(kind, id, name, description, author);
  const cleaned = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
  const { effects, ...definitionValue } = cleaned;
  const merged: Record<string, unknown> = { ...starter, ...definitionValue };
  if (typeof merged.id !== 'string' || !merged.id) merged.id = id;
  if (typeof merged.name !== 'string' || !merged.name) merged.name = name;
  if (typeof merged.author !== 'string' || !merged.author.trim()) merged.author = author;
  if (effects !== undefined) {
    // 批量与单件共用 effects 快照；先补 Defaults，再经同一解码器返回内部 effectGraph。
    const original = definitionSchema.parse({ ...merged, effectGraph: undefined }) as Definition;
    return bindCostGraphIfNeeded(decodeAiEffects(effects as AiExchange, original, references));
  }
  return bindCostGraphIfNeeded(definitionSchema.parse(merged) as Definition);
}
// 费用图绑定（DEV-288）：批量通道里 AI 直接给 effectGraph（或不带 effects）时，decodeAiEffects 那条补回
// 逻辑不走——这里按同一套口径把「费用来自动态计算」的绑定补上，否则开了动态费用却没绑费用图的作品
// 当场报「找不到费用计算子图」。effects 那条已经补过，这里认得出就原样返回。
function bindCostGraphIfNeeded(definition: Definition): Definition {
  return definition.kind === 'card' && definition.dynamicCost ? bindCostGraph(definition) : definition;
}
function diagnosticsFor(error:unknown) {
  return error instanceof z.ZodError ? error.issues.slice(0,12).map(v=>({path:v.path.join('.'),message:v.message})) : [{message:error instanceof Error?error.message:t('server.plain_81'),...(error instanceof EffectLocationError?{graphId:error.location.graphId,nodeId:error.location.nodeId,portId:error.location.portId}:{})}];
}
async function layoutCandidate(candidate: Definition, previous: Definition | undefined, signal: AbortSignal) {
  const previousDocs = previous ? [previous, ...inlineReservesOf(previous)].map(d => migrateLegacyEffects(d).document) : [];
  const oldNodes = new Map(previousDocs.flatMap(doc => doc.graphs.flatMap(g => g.nodes.map(n => [n.id,n] as const))));
  const elk = new ELK();
  for (const owner of [candidate,...inlineReservesOf(candidate)]) for (const graph of owner.effectGraph!.graphs) {
    if (signal.aborted) return;
    const layout = await elk.layout({ id:graph.id, layoutOptions:{ 'elk.algorithm':'layered','elk.direction':'RIGHT','elk.spacing.nodeNode':'70','elk.layered.spacing.nodeNodeBetweenLayers':'100' }, children:graph.nodes.map(n => { const spec = nodeDefinition(n,graph,owner.effectGraph!); return { id:n.id,width:290,height:Math.max(spec.inputs.length,spec.outputs.length)*40 + 130 }; }), edges:graph.edges.map(e => ({ id:e.id,sources:[e.source],targets:[e.target] })) });
    for (const n of graph.nodes) { const old = oldNodes.get(n.id); const same = old && JSON.stringify({type:old.type,config:old.config,values:old.values}) === JSON.stringify({type:n.type,config:n.config,values:n.values}); const pos = layout.children?.find(p => p.id === n.id); const oldPosition = same ? old?.position : undefined; n.position = oldPosition ?? {x:pos?.x ?? 0,y:pos?.y ?? 0}; }
  }
}
