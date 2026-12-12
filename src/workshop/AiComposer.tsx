import { downloadFile } from '../client/platform';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { t, tp } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
import { aiApi } from '../client/ai';
import { effectReferenceIds, type AiJob, type AiResult } from '../shared/aiEffects';
import { canonical } from '../shared/content';
import { migrateLegacyEffects } from '../shared/graph/migration';
import type { Definition, Catalog } from '../shared/types';
import { definitions } from '../shared/sample';
import { inlineReservesOf, supportsInlineReserves } from '../shared/inlineReserves';
// FB-045：AI 面板里露内部名的两处（引用清单每行的 `d.kind`、锁定清单里紧跟名字的裸 ID）改成中文显示名；
// ID 仍然要给（AI 文档里按 ID 引用作品），所以收进悬停提示，不再当正文展示。
import { contentWorkLabel } from '../shared/labels';
// DEV-188：引用清单从内嵌的复选框列表换成通用作品选择窗口（多选模式）；
// FB-043 的「长按一项看明细」跟着搬进窗口里（窗口行自带那条长按通道）。
import { WorkPicker } from '../components/WorkPicker';
import '../components/ai.css';
const Preview = lazy(() => import('./GraphEditor').then(m => ({default:m.GraphEditor})));
export function aiFingerprint(d: Definition): string { const normalize = (v: Definition): unknown => ({ ...v, workspace:undefined,scripts:[],passive:undefined,passiveTarget:undefined,passiveEffect:undefined,effectGraph:migrateLegacyEffects(v).document,...(supportsInlineReserves(v) ? {inlineReserves:v.inlineReserves?.map(normalize)} : {}) }); return canonical(JSON.parse(JSON.stringify(normalize(d),(key,value)=>key === 'viewport' ? undefined : value))); }
// 重设计（真人 2026-12-12）：游戏端只做「生成文档」与「校验上传的 JSON」，对话概念整个去掉——
// 没有消息列表、没有候选历史；AI 返回的 JSON 直接上传校验，不需要先下载文档；
// AI 侧的问题在它自己的对话里问，不再通过 JSON 的 clarify / unsupported 回复交互。
interface Session { text: string; selected: string[]; document?: string; result?: AiResult; baseline?: string; job?: AiJob; error?: string }
const sessions = new Map<string,Session>();
export function AiComposer({ definition, catalog, open, close, openPanel, apply, extra }: { definition:Definition; catalog:Catalog; open:boolean; close:()=>void; openPanel?:()=>void; apply:(candidate:Definition,baseline:string)=>void; extra?:ReactNode }) {
  const [session,update] = useState<Session>(() => sessions.get(definition.id) ?? {text:'',selected:[]});
  const set = (patch: Partial<Session>) => update(old => { const next = {...old,...patch}; sessions.set(definition.id,next); return next; });
  const [previewId,setPreview] = useState(''), [submitting,setSubmitting] = useState(false);
  // DEV-188：引用挑选改成打开通用作品选择窗口；FB-043 的长按看明细在窗口行里照旧可用。
  const [referencePicking,setReferencePicking] = useState(false);
  useEffect(() => { if(session.job?.status !== 'running') return; const id = session.job.id, timer = setTimeout(() => { void aiApi<AiJob>(`jobs/${id}`).then(job => {
    if(job.status === 'done' && job.result) set({job,result:job.result,error:undefined});
    else set({job,error:job.error});
  }).catch(e => set({job:undefined,error:e.message})); },700); return () => clearTimeout(timer); },[session.job]);
  const result = session.result, candidate = result?.candidate, currentFingerprint = aiFingerprint(definition), stale = !!candidate && session.baseline !== currentFingerprint, running = submitting || session.job?.status === 'running';
  const available = definitions(catalog).flatMap(d => [d,...inlineReservesOf(d)]).filter(d => d.id !== definition.id && !inlineReservesOf(definition).some(r => r.id === d.id));
  const required = [...new Set([...effectReferenceIds(definition),...(candidate ? effectReferenceIds(candidate) : [])])];
  const selected = [...new Set([...required,...session.selected])];
  async function exportManual() {
    if(!session.text.trim())return;
    setSubmitting(true);
    try {
      // 文档按当前草稿与勾选的引用清单现生成；没有要保存的会话快照，上传校验也不依赖它。
      const {document}=await aiApi<{document:string}>('manual/document','POST',{definition,referenceIds:selected,requirement:session.text});
      set({document,error:undefined});downloadDocument(document);
    } catch(e){set({error:(e as Error).message});}finally{setSubmitting(false);}
  }
  function downloadDocument(content:string) {
    downloadFile(new TextEncoder().encode(content), t('workshop.s166'), 'text/plain;charset=utf-8');
  }
  async function importManual(file:File) {
    // 直接上传：校验按这一次的作品与引用清单进行，不要求先下载过文档；基线记在这一刻，
    // 校验通过之后又改了草稿，就拦下应用，免得旧候选盖掉新改动。
    const baseline=aiFingerprint(definition);
    setSubmitting(true);
    try {
      if(file.size>2_000_000)throw new Error(t('workshop.value_0.2'));
      const response=await file.text();
      const job=await aiApi<AiJob>('manual/import','POST',{definition,referenceIds:selected,response});
      set({job,baseline,result:undefined,error:undefined});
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
  const previews = candidate ? [candidate,...inlineReservesOf(candidate)] : [], preview = previews.find(d => d.id === previewId) ?? previews[0];
  return <> {header} <section className="ai-composer" aria-label={t('workshop.s167')}><details><summary>{t('workshop.jsxp', { p0: tp(definition.name), p1: tp(selected.length) })}</summary><ul>{selected.map(id => { const known = available.find(d => d.id === id) ?? definitions(catalog).find(d => d.id === id); return <li key={id} title={id}>{known ? `${known.name} · ${contentWorkLabel(known)}` : t('workshopx.9289', { p0: id })}{required.includes(id) ? t('workshop.s168') : ''}</li>; })}</ul><div className="inline-actions"><button type="button" className="button secondary" disabled={running} onClick={() => setReferencePicking(true)}>{t('workpicker.pick_references')}</button></div></details>{referencePicking && <WorkPicker mode="multi" title={t('workpicker.pick_references')} entries={available.map(d => ({ definition: d, locked: required.includes(d.id), lockedLabel: t('workshop.jsx.5'), lockedReason: t('workshop.s169') }))} catalog={catalog} initialSelected={selected} onConfirm={defs => {
    // FB-036：勾不掉的引用在窗口里锁住（复选框禁用且始终选中）；必选但不在候选池里的引用（例如指向池外作品）原样保住。
    const dangling = required.filter(id => !available.some(d => d.id === id)); set({ selected: [...new Set([...defs.map(d => d.id), ...dangling])] });
  }} onClose={() => setReferencePicking(false)} />}<label>{t('workshop.jsx.6')}<textarea value={session.text} disabled={running} onChange={e => set({text:e.target.value})} placeholder={t('workshop.s170')} /></label><div className="inline-actions"><button className="button secondary" disabled={running} onClick={() => set({text:definition.description})}>{t('workshop.jsx.7')}</button><button className="button primary" disabled={running||!session.text.trim()} onClick={()=>void exportManual()}>{t('workshop.s172')}</button><label className="button secondary">{t('workshop.jsx.8')}<input type="file" accept=".json,application/json,text/plain" disabled={running} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importManual(file);}} /></label>{session.job?.status === 'running' && <button className="button secondary" onClick={() => void aiApi<AiJob>(`jobs/${session.job!.id}`,'DELETE').then(job => set({job})).catch(e => set({error:e.message}))}>{t('workshop.jsx.9')}</button>}</div><p>{t('workshop.jsx.11')}</p><HelpTip text={t('workshop.jsx.12')} />{session.document && <details><summary>{t('workshop.jsx.14')}</summary><textarea aria-label={t('workshop.s173')} readOnly value={session.document} rows={12}/><button className="button secondary" onClick={()=>downloadDocument(session.document!)}>{t('workshop.jsx.15')}</button></details>}{running && <p role="status">{({validating:t('workshop.s174'),layout:t('workshop.s175')} as const)[session.job?.phase ?? 'validating']}</p>}{session.error && <p role="alert">{session.error}</p>}{session.job?.status === 'cancelled' && <p>{t('workshop.jsx.16')}</p>}{stale && <p role="alert">{t('workshop.jsx.17')}</p>}{result && <article><h3>{candidate ? t('workshop.s181') : t('workshop.s182')}</h3>{result.diagnostics?.map((d,i) => <p role="alert" key={i}>{d.message}{d.nodeId && t('workshopx.9290', { p0: d.nodeId })}{d.portId && t('workshopx.9291', { p0: d.portId })}{d.path && ` · ${d.path}`}</p>)}{candidate && <><p>{t('workshop.jsx.19')}</p><label>{t('workshop.jsx.20')}<select value={preview?.id} onChange={e => setPreview(e.target.value)}>{previews.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label><Suspense fallback={<p>{t('workshop.jsx.21')}</p>}><Preview key={`${session.job?.id ?? 'result'}:${preview.id}`} definition={preview} catalog={catalog} readOnly /></Suspense><button className="button primary" disabled={running || stale} onClick={() => apply(candidate,session.baseline!)}>{t('workshop.jsx.22')}</button></>}</article>}</section></>;
}