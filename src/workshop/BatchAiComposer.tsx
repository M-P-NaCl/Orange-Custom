import { useEffect, useMemo, useState } from 'react';
import { downloadFile } from '../client/platform';
import { defaultAuthorName } from '../client/authorName';
import { aiApi } from '../client/ai';
import { t, tp } from '../shared/text';
import { BATCH_AI_RESPONSE_MAX, BATCH_AI_TEXT_MAX } from '../shared/batchAi';
import { CONTENT_VERSION, type Catalog, type ContentPack, type Definition } from '../shared/types';
import { definitions } from '../shared/sample';
import { inlineReservesOf } from '../shared/inlineReserves';
import type { AiJob } from '../shared/aiEffects';
import { WorkPicker } from '../components/WorkPicker';
import '../components/ai.css';

interface Props {
  catalog: Catalog;
  savePack: (pack: ContentPack) => Promise<void>;
  notify: (message: string) => void;
  close: () => void;
}

export function BatchAiComposer({ catalog, savePack, notify, close }: Props) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [referencePicking, setReferencePicking] = useState(false);
  const [document, setDocument] = useState('');
  const [job, setJob] = useState<AiJob>();
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);

  const available = useMemo(() => definitions(catalog).flatMap(d => [d, ...inlineReservesOf(d)]), [catalog]);
  const running = submitting || saving || job?.status === 'running';
  const valid = text.trim().length > 0;
  const payload = () => ({ text, referenceIds: selectedIds, author: defaultAuthorName() });

  async function saveCandidates(candidates: Definition[]) {
    setSaving(true); setError(undefined);
    try {
      await savePack({ format: 'orange-forge', version: CONTENT_VERSION, name: t('workshop.batch_ai.pack_name'), definitions: candidates });
      notify(t('workshop.batch_ai.saved', { p0: tp(candidates.length) }));
      setText(''); setFileName(''); setSelectedIds([]); setDocument(''); setJob(undefined);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); }
  }
  useEffect(() => {
    if (job?.status !== 'running') return;
    let active = true;
    const id = job.id;
    const timer = setTimeout(() => {
      void aiApi<AiJob>(`jobs/${id}`).then(next => {
        if (!active) return;
        setJob(next);
        if (next.status === 'done' && next.result?.candidates) void saveCandidates(next.result.candidates);
        else if (next.error) setError(next.error);
      }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    }, 700);
    return () => { active = false; clearTimeout(timer); };
  }, [job]);

  async function readRequirements(file: File) {
    setSubmitting(true); setError(undefined);
    try {
      if (file.size > BATCH_AI_TEXT_MAX) throw new Error(t('workshop.batch_ai.file_too_large'));
      const content = await file.text();
      if (!content.trim()) throw new Error(t('workshop.batch_ai.file_required'));
      if (content.length > BATCH_AI_TEXT_MAX) throw new Error(t('workshop.batch_ai.file_too_large'));
      setText(content); setFileName(file.name); setDocument(''); setJob(undefined);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSubmitting(false); }
  }
  async function exportDocument() {
    if (!valid) { setError(t('workshop.batch_ai.file_required')); return; }
    setSubmitting(true); setError(undefined);
    try {
      const result = await aiApi<{ document: string }>('batch/document', 'POST', payload());
      setDocument(result.document);
      downloadFile(new TextEncoder().encode(result.document), t('workshop.batch_ai.document_name'), 'text/plain;charset=utf-8');
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSubmitting(false); }
  }
  async function importReply(file: File) {
    // 直接上传 AI 回复 JSON 不要求先上传需求文本；下载生成文档仍由 valid 守卫。
    setSubmitting(true); setError(undefined);
    try {
      if (file.size > BATCH_AI_RESPONSE_MAX) throw new Error(t('ai.response_too_large'));
      const response = await file.text();
      const next = await aiApi<AiJob>('batch/import', 'POST', { ...payload(), response });
      setJob(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSubmitting(false); }
  }

  return <section className="panel batch-ai-panel ai-composer" aria-label={t('workshop.batch_ai.title')}>
    <div className="section-heading"><h2>{t('workshop.batch_ai.title')}</h2><button type="button" className="button secondary" onClick={close}>{t('workshop.batch_ai.close')}</button></div>
    <p>{t('workshop.batch_ai.intro')}</p>
    <div className="inline-actions">
      <label className="button secondary">{t('workshop.batch_ai.text_file')}<input aria-label={t('workshop.batch_ai.text_file')} type="file" accept=".txt,text/plain" disabled={running} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void readRequirements(file); }} /></label>
      <button type="button" className="button secondary" disabled={running} onClick={() => setReferencePicking(true)}>{t('workshop.batch_ai.references')}</button>
    </div>
    {fileName && <p role="status">{t('workshop.batch_ai.file_loaded', { p0: tp(fileName) })}</p>}
    {referencePicking && <WorkPicker mode="multi" title={t('workpicker.pick_references')} entries={available.map(d => ({ definition: d }))} catalog={catalog} initialSelected={selectedIds} onConfirm={defs => { setSelectedIds(defs.map(d => d.id)); setReferencePicking(false); }} onClose={() => setReferencePicking(false)} />}
    <div className="inline-actions"><button type="button" className="button primary" disabled={!valid || running} onClick={() => void exportDocument()}>{t('workshop.batch_ai.download')}</button><label className="button secondary">{t('workshop.batch_ai.upload')}<input aria-label={t('workshop.batch_ai.upload')} type="file" accept=".json,application/json,text/plain" disabled={running} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importReply(file); }} /></label>{job?.status === 'running' && <button type="button" className="button secondary" onClick={() => void aiApi<AiJob>(`jobs/${job.id}`, 'DELETE').then(setJob).catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))}>{t('workshop.batch_ai.cancel')}</button>}</div>
    {document && <details><summary>{t('workshop.batch_ai.view_document')}</summary><textarea aria-label={t('workshop.batch_ai.document_content')} readOnly value={document} rows={12} /><button type="button" className="button secondary" onClick={() => downloadFile(new TextEncoder().encode(document), t('workshop.batch_ai.document_name'), 'text/plain;charset=utf-8')}>{t('workshop.batch_ai.download_again')}</button></details>}
    {running && <p role="status">{saving ? t('workshop.batch_ai.saving') : t('workshop.batch_ai.validating')}</p>}
    {error && <p role="alert">{error}</p>}
    {job?.status === 'cancelled' && <p>{t('workshop.batch_ai.cancelled')}</p>}
    {job?.result?.diagnostics && <div>{job.result.diagnostics.map((diagnostic, index) => <p role="alert" key={index}>{diagnostic.message}{diagnostic.path ? ` · ${diagnostic.path}` : ''}</p>)}</div>}
  </section>;
}
