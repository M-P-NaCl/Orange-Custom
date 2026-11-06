import { lazy, Suspense, useEffect, useState } from 'react';
import { aiApi } from '../client/ai';
import { effectReferenceIds, encodeAiEffects, type AiJob, type AiMessage, type AiSettings, type AiResult } from '../shared/aiEffects';
import { canonical } from '../shared/content';
import { migrateLegacyEffects } from '../shared/graph/migration';
import type { Definition, Catalog } from '../shared/types';
import { definitions } from '../shared/sample';
import '../components/ai.css';
const Preview = lazy(() => import('./GraphEditor').then(m => ({default:m.GraphEditor})));
export function aiFingerprint(d: Definition): string { const normalize = (v: Definition): unknown => ({ ...v, workspace:undefined,scripts:[],passive:undefined,passiveTarget:undefined,passiveEffect:undefined,effectGraph:migrateLegacyEffects(v).document,...(v.kind === 'card' ? {inlineReserves:v.inlineReserves?.map(normalize)} : {}) }); return canonical(JSON.parse(JSON.stringify(normalize(d),(key,value)=>key === 'viewport' ? undefined : value))); }
interface ManualExport { document:string; baseline:string; request:{profileId:string;definition:Definition;referenceIds:string[];messages:AiMessage[]} }
interface Session { mode?:'api'|'manual'; manual?:ManualExport; contextStart?:number; text: string; messages: AiMessage[]; selected: string[]; profileId: string; baseline?: string; job?: AiJob; history: AiResult[]; historyBaselines?: string[]; active: number; error?: string; base?: Definition }
const sessions = new Map<string,Session>();
export function AiComposer({ definition, catalog, open, close, apply }: { definition:Definition; catalog:Catalog; open:boolean; close:()=>void; apply:(candidate:Definition,baseline:string)=>void }) {
  const [session,update] = useState<Session>(() => sessions.get(definition.id) ?? {text:'',messages:[],selected:[],profileId:'',history:[],active:-1});
  const set = (patch: Partial<Session>) => update(old => { const next = {...old,...patch}; sessions.set(definition.id,next); return next; });
  const [settings,setSettings] = useState<AiSettings>({profiles:[],defaultId:''}), [search,setSearch] = useState(''), [previewId,setPreview] = useState(''), [submitting,setSubmitting] = useState(false);
  useEffect(() => { if(open) void aiApi<AiSettings>('settings').then(setSettings).catch(e => set({error:e.message})); },[open]);
  useEffect(() => { if(session.job?.status !== 'running') return; const id = session.job.id, timer = setTimeout(() => { void aiApi<AiJob>(`jobs/${id}`).then(job => {
    if(job.status === 'done' && job.result) { const history = [...session.history,job.result]; const result = job.result; const content = result.candidate ? JSON.stringify({kind:result.kind,message:result.message,effects:encodeAiEffects(result.candidate).effects}) : JSON.stringify(result); set({job,history,historyBaselines:[...(session.historyBaselines ?? []),session.baseline!],active:history.length-1,messages:[...session.messages,{role:'assistant',content}]}); }
    else set({job,error:job.error});
  }).catch(e => set({job:undefined,error:e.message})); },700); return () => clearTimeout(timer); },[session.job]);
  const result = session.history[session.active], resultBaseline = session.historyBaselines?.[session.active] ?? session.baseline, currentFingerprint = aiFingerprint(definition), stale = !!resultBaseline && resultBaseline !== currentFingerprint, running = submitting || session.job?.status === 'running';
  const available = definitions(catalog).flatMap(d => [d,...(d.kind === 'card' ? d.inlineReserves ?? [] : [])]).filter(d => d.id !== definition.id && !(definition.kind === 'card' && definition.inlineReserves?.some(r => r.id === d.id)));
  const required = [...new Set([...effectReferenceIds(definition),...(result?.candidate ? effectReferenceIds(result.candidate) : [])])];
  const selected = [...new Set([...required,...session.selected])];
  async function generate() {
    if (!session.text.trim()) return;
    const base = stale ? definition : result?.candidate ?? session.base ?? definition;
    const contextStart = stale ? session.messages.length : session.contextStart ?? 0;
    const messages: AiMessage[] = [...session.messages,{role:'user',content:session.text}];
    setSubmitting(true);
    try { const job = await aiApi<AiJob>('jobs','POST',{profileId:session.profileId || settings.defaultId,definition:base,referenceIds:selected,messages:messages.slice(contextStart)}); set({job,messages,contextStart,base,baseline:currentFingerprint,text:'',error:undefined}); } catch(e) { set({error:(e as Error).message}); } finally { setSubmitting(false); }
  }
  async function exportManual() {
    if(!session.text.trim())return;
    const base=stale?definition:result?.candidate??session.base??definition;
    const contextStart=stale?session.messages.length:session.contextStart??0;
    const messages:AiMessage[]=[...session.messages,{role:'user',content:session.text}];
    const request={profileId:'',definition:structuredClone(base),referenceIds:[...selected],messages:messages.slice(contextStart)};
    setSubmitting(true);
    try {
      const {document}=await aiApi<{document:string}>('manual/document','POST',request);
      const manual={document,request,baseline:currentFingerprint};
      set({manual,messages,contextStart,base,baseline:currentFingerprint,text:'',error:undefined,job:undefined});downloadDocument(document);
    } catch(e){set({error:(e as Error).message});}finally{setSubmitting(false);}
  }
  function downloadDocument(content:string) {
    const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='效果生成文档.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function importManual(file:File) {
    const manual=session.manual;if(!manual)return;
    setSubmitting(true);
    try {
      if(file.size>2_000_000)throw new Error('JSON 文件超过 2 MB 限制');
      const response=await file.text();
      const job=await aiApi<AiJob>('manual/import','POST',{request:manual.request,response});
      set({job,baseline:manual.baseline,error:undefined});
    }catch(e){set({error:(e as Error).message});}finally{setSubmitting(false);}
  }
  if (!open) return null;
  const candidate = result?.candidate, previews = candidate ? [candidate,...(candidate.kind === 'card' ? candidate.inlineReserves ?? [] : [])] : [], preview = previews.find(d => d.id === previewId) ?? previews[0];
  return <section className="ai-composer" aria-label="AI 编写"><div className="section-heading"><h2>AI 编写效果</h2><button className="button secondary" onClick={close}>关闭 AI 面板</button></div><label>编写模式<select aria-label="编写模式" value={session.mode??'api'} disabled={running} onChange={e=>set({mode:e.target.value as 'api'|'manual',error:undefined})}><option value="api">API 模式</option><option value="manual">无 API 模式（手动导出 / 上传）</option></select></label><p>{session.mode==='manual'?'无需 API 配置。下载生成文档，手动交给网页端 AI，再上传其返回的 JSON 文件。导出不会联系第三方服务；文档包含当前作品和下面列出的引用。':'发送当前作品及下面列出的引用到所选 API。'}生成结果先预览，应用只修改草稿，不自动保存。</p>{session.mode!=='manual'&&<><label>API 配置<select value={session.profileId || settings.defaultId} disabled={running} onChange={e => set({profileId:e.target.value})}><option value="">选择配置</option>{settings.profiles.map(p => <option key={p.id} value={p.id}>{p.name} · {p.model}</option>)}</select></label>{!settings.profiles.length && <p>请先打开侧栏“设置”，添加 OpenAI 兼容 API，或切换到无 API 模式。</p>}</>}<details><summary>本次发送的作品：{definition.name} ＋ {selected.length} 个引用</summary><ul>{selected.map(id => <li key={id}>{available.find(d => d.id === id)?.name ?? `缺失作品 ${id}`} · {id}{required.includes(id) ? '（已有引用）' : ''}</li>)}</ul><label>查找外部作品<input value={search} onChange={e => setSearch(e.target.value)} /></label><div className="ai-reference-list">{available.filter(d => `${d.name} ${d.id}`.includes(search)).map(d => <label key={d.id}><input type="checkbox" checked={selected.includes(d.id)} disabled={running || required.includes(d.id)} onChange={e => set({selected:e.target.checked ? [...session.selected,d.id] : session.selected.filter(id => id !== d.id)})} />{d.name} · {d.kind}</label>)}</div></details><div className="ai-conversation">{session.messages.map((m,i) => <p key={i}><b>{m.role === 'user' ? '你' : 'AI'}：</b>{m.role === 'user' ? m.content : (() => { try { return JSON.parse(m.content).message; } catch { return m.content; } })()}</p>)}</div><label>效果描述或修改要求<textarea value={session.text} disabled={running} onChange={e => set({text:e.target.value})} placeholder="描述触发时机、目标和效果；也可回答 AI 的澄清问题。" /></label><div className="inline-actions"><button className="button secondary" disabled={running} onClick={() => set({text:definition.description})}>带入作品说明</button>{session.mode==='manual'?<><button className="button primary" disabled={running||!session.text.trim()} onClick={()=>void exportManual()}>{stale?'基于最新草稿生成文档':'下载生成文档'}</button><label className="button secondary">上传 AI 回复 JSON<input type="file" accept=".json,application/json,text/plain" disabled={running||!session.manual} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importManual(file);}} /></label></>:<button className="button primary" disabled={running || !session.text.trim() || !settings.profiles.length} onClick={() => void generate()}>{stale ? '基于最新草稿重新生成' : '发送给 AI'}</button>}{session.job?.status === 'running' && <button className="button secondary" onClick={() => void aiApi<AiJob>(`jobs/${session.job!.id}`,'DELETE').then(job => set({job})).catch(e => set({error:e.message}))}>取消生成</button>}<button className="button secondary" disabled={running} onClick={() => set({messages:[],contextStart:0,history:[],historyBaselines:[],active:-1,baseline:undefined,base:undefined,error:undefined,job:undefined,manual:undefined})}>新建会话</button></div>{session.mode==='manual'&&<>{!session.manual?<p>先填写需求并下载生成文档，再上传回复；上传时按照该次导出的作品版本和引用清单检查。</p>:<><p>上传按最近导出的文档检查。可在同一会话中上传澄清回复、补充需求后下载新文档，或将下方编译问题交给 AI 修正后重新上传。</p>{session.manual.baseline!==currentFingerprint&&<p role="alert">导出后原草稿已变化，旧文档的结果只能预览，不能覆盖当前草稿。请基于最新草稿重新下载文档。</p>}<details><summary>查看生成文档</summary><textarea aria-label="生成文档内容" readOnly value={session.manual.document} rows={12}/><button className="button secondary" onClick={()=>downloadDocument(session.manual!.document)}>再次下载文档</button></details></>}</>}{running && <p role="status">{session.job?.attempt ? `自动修复（${session.job.attempt}/2） · ` : ''}{({waiting:'等待模型完整响应（非流式）',receiving:'接收 API 响应',validating:'检查节点图',layout:'排列节点图'} as const)[session.job?.phase ?? 'waiting']}{session.job?.attemptStartedAt && ` · 本次已等待 ${Math.floor((Date.now()-session.job.attemptStartedAt)/1000)} 秒 / ${session.job.timeoutSeconds} 秒`}{session.job?.inputCharacters !== undefined && ` · 输入 ${session.job.inputCharacters.toLocaleString()} 字符（非 token 数）`}</p>}{session.error && <p role="alert">{session.error}</p>}{session.job?.status === 'cancelled' && <p>生成已取消，草稿未改变。</p>}{stale && <p role="alert">原草稿已变化，旧候选不能覆盖。请基于最新草稿重新生成。</p>}{session.history.length > 0 && <label>候选与回复历史<select value={session.active} onChange={e => set({active:Number(e.target.value)})}>{session.history.map((r,i) => <option key={i} value={i}>{i+1} · {r.kind === 'candidate' ? '候选' : r.kind === 'clarify' ? '需要澄清' : '暂不支持'}</option>)}</select></label>}{result && <article><h3>{result.kind === 'clarify' ? '请补充规则' : result.kind === 'unsupported' ? '当前无法实现' : candidate ? '候选已通过编译检查' : '候选检查失败'}</h3><p>{result.message}</p>{result.diagnostics?.map((d,i) => <p role="alert" key={i}>{d.message}{d.nodeId && ` · 节点 ${d.nodeId}`}{d.portId && ` · 端口 ${d.portId}`}{d.path && ` · ${d.path}`}</p>)}{candidate && <><p>编译通过不代表效果完全符合描述。应用后请使用测试台验证。</p><label>预览效果<select value={preview?.id} onChange={e => setPreview(e.target.value)}>{previews.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label><Suspense fallback={<p>载入候选节点图…</p>}><Preview key={`${session.active}:${preview.id}`} definition={preview} catalog={catalog} readOnly /></Suspense><button className="button primary" disabled={running || stale} onClick={() => apply(candidate,resultBaseline!)}>应用到草稿</button></>}</article>}</section>;
}
