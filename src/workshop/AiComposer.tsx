import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { t, tp } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
import { aiApi } from '../client/ai';
import { effectReferenceIds, encodeAiEffects, type AiJob, type AiMessage, type AiResult } from '../shared/aiEffects';
import { canonical } from '../shared/content';
import { migrateLegacyEffects } from '../shared/graph/migration';
import type { Definition, Catalog } from '../shared/types';
import { definitions } from '../shared/sample';
import { inlineReservesOf, supportsInlineReserves } from '../shared/inlineReserves';
// FB-045：AI 面板里露内部名的两处（引用清单每行的 `d.kind`、锁定清单里紧跟名字的裸 ID）改成中文显示名；
// ID 仍然要给（AI 文档里按 ID 引用作品），所以收进悬停提示，不再当正文展示。
import { contentWorkLabel } from '../shared/labels';
// FB-043：引用清单里长按一项看明细——直接复用作品库与卡片选择弹窗那套长按通道与明细弹窗，
// 不再为了「这件引用作品到底是什么」去关掉 AI 面板、回作品库找。
import { ContentDetails, inspectDefinition, type Inspection } from '../components/ContentDetails';
import { useInspectPress } from '../components/useInspectPress';
import '../components/ai.css';
const Preview = lazy(() => import('./GraphEditor').then(m => ({default:m.GraphEditor})));
export function aiFingerprint(d: Definition): string { const normalize = (v: Definition): unknown => ({ ...v, workspace:undefined,scripts:[],passive:undefined,passiveTarget:undefined,passiveEffect:undefined,effectGraph:migrateLegacyEffects(v).document,...(supportsInlineReserves(v) ? {inlineReserves:v.inlineReserves?.map(normalize)} : {}) }); return canonical(JSON.parse(JSON.stringify(normalize(d),(key,value)=>key === 'viewport' ? undefined : value))); }
interface ManualExport { document:string; baseline:string; request:{definition:Definition;referenceIds:string[];messages:AiMessage[]} }
interface Session { manual?:ManualExport; contextStart?:number; text: string; messages: AiMessage[]; selected: string[]; baseline?: string; job?: AiJob; history: AiResult[]; historyBaselines?: string[]; active: number; error?: string; base?: Definition }
const sessions = new Map<string,Session>();
export function AiComposer({ definition, catalog, open, close, openPanel, apply, extra }: { definition:Definition; catalog:Catalog; open:boolean; close:()=>void; openPanel?:()=>void; apply:(candidate:Definition,baseline:string)=>void; extra?:ReactNode }) {
  const [session,update] = useState<Session>(() => sessions.get(definition.id) ?? {text:'',messages:[],selected:[],history:[],active:-1});
  const set = (patch: Partial<Session>) => update(old => { const next = {...old,...patch}; sessions.set(definition.id,next); return next; });
  const [search,setSearch] = useState(''), [previewId,setPreview] = useState(''), [submitting,setSubmitting] = useState(false);
  // FB-043：引用清单里长按一项 → 弹出这份作品的明细（与作品库卡面、卡片选择弹窗同一套长按通道：
  // 500ms、位移 8px 取消；右键与 Shift+F10 同样触发）。明细是只读的，不改勾选、不改导出清单。
  const [referenceInspection,setReferenceInspection] = useState<Inspection>();
  const pressReference = useInspectPress<HTMLLabelElement>();
  useEffect(() => { if(session.job?.status !== 'running') return; const id = session.job.id, timer = setTimeout(() => { void aiApi<AiJob>(`jobs/${id}`).then(job => {
    if(job.status === 'done' && job.result) { const history = [...session.history,job.result]; const result = job.result; const content = result.candidate ? JSON.stringify({kind:result.kind,message:result.message,effects:encodeAiEffects(result.candidate).effects}) : JSON.stringify(result); set({job,history,historyBaselines:[...(session.historyBaselines ?? []),session.baseline!],active:history.length-1,messages:[...session.messages,{role:'assistant',content}]}); }
    else set({job,error:job.error});
  }).catch(e => set({job:undefined,error:e.message})); },700); return () => clearTimeout(timer); },[session.job]);
  const result = session.history[session.active], resultBaseline = session.historyBaselines?.[session.active] ?? session.baseline, currentFingerprint = aiFingerprint(definition), stale = !!resultBaseline && resultBaseline !== currentFingerprint, running = submitting || session.job?.status === 'running';
  const available = definitions(catalog).flatMap(d => [d,...inlineReservesOf(d)]).filter(d => d.id !== definition.id && !inlineReservesOf(definition).some(r => r.id === d.id));
  const required = [...new Set([...effectReferenceIds(definition),...(result?.candidate ? effectReferenceIds(result.candidate) : [])])];
  const selected = [...new Set([...required,...session.selected])];
  async function exportManual() {
    if(!session.text.trim())return;
    const base=stale?definition:result?.candidate??session.base??definition;
    const contextStart=stale?session.messages.length:session.contextStart??0;
    const messages:AiMessage[]=[...session.messages,{role:'user',content:session.text}];
    const request={definition:structuredClone(base),referenceIds:[...selected],messages:messages.slice(contextStart)};
    setSubmitting(true);
    try {
      const {document}=await aiApi<{document:string}>('manual/document','POST',request);
      const manual={document,request,baseline:currentFingerprint};
      set({manual,messages,contextStart,base,baseline:currentFingerprint,text:'',error:undefined,job:undefined});downloadDocument(document);
    } catch(e){set({error:(e as Error).message});}finally{setSubmitting(false);}
  }
  function downloadDocument(content:string) {
    const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=t('workshop.s166');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function importManual(file:File) {
    const manual=session.manual;if(!manual)return;
    setSubmitting(true);
    try {
      if(file.size>2_000_000)throw new Error(t('workshop.value_0.2'));
      const response=await file.text();
      const job=await aiApi<AiJob>('manual/import','POST',{request:manual.request,response});
      set({job,baseline:manual.baseline,error:undefined});
    }catch(e){set({error:(e as Error).message});}finally{setSubmitting(false);}
  }
  // FB-105 返工（真人 2026-11-25 10:47：「由「AI编写」按钮展开，然后需要在展开的部分中再点击另外一个按钮来进行收起，
  //   不符合直觉，视觉效果也很差，将其改为更通常的折叠展开的模式，且在折叠状态下让视觉上更显眼一些」）：
  //   这一行标题就是开关，点一下展开、再点一下收起，面板里不再放第二颗「关闭 AI 面板」；
  //   折叠着的时候整行写清「这是什么、能干什么」（作用那句从面板正文挪到这里，不再重复），
  //   「AI 编写效果」那句说明也从正文搬上来，展开时同样看得见。
  const header = <div className="ai-collapse" data-open={open ? 'true' : 'false'}>
    <button type="button" className="ai-collapse-toggle" aria-expanded={open} aria-label={open ? t('workshop.jsx.2') : t('workshop.s167')} title={open ? t('workshop.jsx.2') : t('workshop.s167')} onClick={() => (open ? close() : openPanel ? openPanel() : close())}>
      <span className="ai-collapse-chevron" aria-hidden="true" />
      <span className="ai-collapse-title">{t('workshop.jsx')}</span>
      <HelpTip className="ai-collapse-tip" text={t('workshop.jsx.3')} />
    </button>
    {extra}
  </div>;
  if (!open) return header;
  const candidate = result?.candidate, previews = candidate ? [candidate,...inlineReservesOf(candidate)] : [], preview = previews.find(d => d.id === previewId) ?? previews[0];
  return <> {header} <section className="ai-composer" aria-label={t('workshop.s167')} data-inspecting={referenceInspection ? 'true' : undefined}><details><summary>{t('workshop.jsxp', { p0: tp(definition.name), p1: tp(selected.length) })}</summary><ul>{selected.map(id => { const known = available.find(d => d.id === id) ?? definitions(catalog).find(d => d.id === id); return <li key={id} title={id}>{known ? `${known.name} · ${contentWorkLabel(known)}` : t('workshopx.9289', { p0: id })}{required.includes(id) ? t('workshop.s168') : ''}</li>; })}</ul><label>{t('workshop.jsx.4')}<input value={search} onChange={e => setSearch(e.target.value)} /></label><div className="ai-reference-list">{available.filter(d => `${d.name} ${d.id}`.includes(search)).map(d => <label key={d.id} className="ai-reference-row" title={t('workshopx.9279', { p0: contentWorkLabel(d), p1: d.id })} aria-label={`${d.name} · ${contentWorkLabel(d)}`} {...pressReference(() => setReferenceInspection(inspectDefinition(d)))}><input type="checkbox" checked={selected.includes(d.id)} disabled={running || required.includes(d.id)} onChange={e => set({selected:e.target.checked ? [...session.selected,d.id] : session.selected.filter(id => id !== d.id)})} />{d.name} · {contentWorkLabel(d)}
{/* FB-036：勾不掉的引用要就地写明原因——这些 ID 来自当前作品效果里的引用（effectReferenceIds），
      取消导出会让 AI 看不懂效果中的引用，所以复选框是禁用的；短标签放得下，全长解释在 title 里。 */}
{required.includes(d.id) && <small className="ai-reference-locked" title={t('workshop.s169')}>{t('workshop.jsx.5')}</small>}</label>)}</div></details><div className="ai-conversation">{session.messages.map((m,i) => <p key={i}><b>{m.role === 'user' ? t('workshop.value_30') : 'AI'}：</b>{m.role === 'user' ? m.content : (() => { try { return JSON.parse(m.content).message; } catch { return m.content; } })()}</p>)}</div><label>{t('workshop.jsx.6')}<textarea value={session.text} disabled={running} onChange={e => set({text:e.target.value})} placeholder={t('workshop.s170')} /></label><div className="inline-actions"><button className="button secondary" disabled={running} onClick={() => set({text:definition.description})}>{t('workshop.jsx.7')}</button><button className="button primary" disabled={running||!session.text.trim()} onClick={()=>void exportManual()}>{stale?t('workshop.s171'):t('workshop.s172')}</button><label className="button secondary">{t('workshop.jsx.8')}<input type="file" accept=".json,application/json,text/plain" disabled={running||!session.manual} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importManual(file);}} /></label>{session.job?.status === 'running' && <button className="button secondary" onClick={() => void aiApi<AiJob>(`jobs/${session.job!.id}`,'DELETE').then(job => set({job})).catch(e => set({error:e.message}))}>{t('workshop.jsx.9')}</button>}<button className="button secondary" disabled={running} onClick={() => set({messages:[],contextStart:0,history:[],historyBaselines:[],active:-1,baseline:undefined,base:undefined,error:undefined,job:undefined,manual:undefined})}>{t('workshop.jsx.10')}</button></div>{!session.manual?<p>{t('workshop.jsx.11')}</p>:<><HelpTip text={t('workshop.jsx.12')} />{session.manual.baseline!==currentFingerprint&&<p role="alert">{t('workshop.jsx.13')}</p>}<details><summary>{t('workshop.jsx.14')}</summary><textarea aria-label={t('workshop.s173')} readOnly value={session.manual.document} rows={12}/><button className="button secondary" onClick={()=>downloadDocument(session.manual!.document)}>{t('workshop.jsx.15')}</button></details></>}{running && <p role="status">{({validating:t('workshop.s174'),layout:t('workshop.s175')} as const)[session.job?.phase ?? 'validating']}</p>}{session.error && <p role="alert">{session.error}</p>}{session.job?.status === 'cancelled' && <p>{t('workshop.jsx.16')}</p>}{stale && <p role="alert">{t('workshop.jsx.17')}</p>}{session.history.length > 0 && <label>{t('workshop.jsx.18')}<select value={session.active} onChange={e => set({active:Number(e.target.value)})}>{session.history.map((r,i) => <option key={i} value={i}>{i+1} · {r.kind === 'candidate' ? t('workshop.s176') : r.kind === 'clarify' ? t('workshop.s177') : t('workshop.s178')}</option>)}</select></label>}{result && <article><h3>{result.kind === 'clarify' ? t('workshop.s179') : result.kind === 'unsupported' ? t('workshop.s180') : candidate ? t('workshop.s181') : t('workshop.s182')}</h3><p>{result.message}</p>{result.diagnostics?.map((d,i) => <p role="alert" key={i}>{d.message}{d.nodeId && t('workshopx.9290', { p0: d.nodeId })}{d.portId && t('workshopx.9291', { p0: d.portId })}{d.path && ` · ${d.path}`}</p>)}{candidate && <><p>{t('workshop.jsx.19')}</p><label>{t('workshop.jsx.20')}<select value={preview?.id} onChange={e => setPreview(e.target.value)}>{previews.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label><Suspense fallback={<p>{t('workshop.jsx.21')}</p>}><Preview key={`${session.active}:${preview.id}`} definition={preview} catalog={catalog} readOnly /></Suspense><button className="button primary" disabled={running || stale} onClick={() => apply(candidate,resultBaseline!)}>{t('workshop.jsx.22')}</button></>}</article>}{referenceInspection && <ContentDetails item={referenceInspection} catalog={catalog} close={() => setReferenceInspection(undefined)} />}</section></>;
}