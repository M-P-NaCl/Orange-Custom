import { useEffect, useState } from 'react';
// DEV-228（真人 2026-12-21「使用脚本或代码（例如说 css）进行精细设计的特效用节点」）：
// 「自定义特效」节点属性页上的两件工具——**实时预览**与**AI 编写**。
// 预览把三段代码按运行时同一份口径（customEffectRuntime 的 runCustomScript／scopeCss／
// sanitizeSvgMarkup）在 260×160 的小盒里画一遍，400ms 防抖；AI 编写与作品级「AI 编写效果」
// 同一条分工（游戏端只生成文档）：需求文档整份交给 AI，AI 回复一个 **JSON 文件**（这颗节点
// 自己的配置：scope／tone／anchor／css／markup／script 七个字段全写全），上传回来经
// parseCustomEffectResponse 校验后**直接填入节点的全部字段**——不走整件作品快照那条路。
import { t } from '../shared/text';
import { aiApi } from '../client/ai';
import { writeClipboard } from '../client/platform';
import { CUSTOM_EFFECT_LIMITS, runCustomScript, sanitizeSvgMarkup, scopeCss } from '../shared/customEffectRuntime';
import { parseCustomEffectResponse } from '../shared/customEffectAi';
import { flashColor } from '../shared/effectFlashes';
import type { CustomEffectScope, EffectFlashTone } from '../shared/types';

/** 属性页上 customEffect 那颗节点的代码框（等宽多行）与两件工具。 */
export function CustomEffectTools({ config, change }: { config: Record<string, unknown>; change: (key: string, value: unknown) => void }) {
  const scope = String(config.scope ?? 'board') as CustomEffectScope;
  const tone = String(config.tone ?? 'seat') as EffectFlashTone;
  return <>
    <CustomEffectPreview config={config} scope={scope} tone={tone} />
    <CustomEffectAi config={config} change={change} />
  </>;
}

/** 实时预览：脚本跑一遍（拿退让后的假 ctx）、返回的 markup/css 覆盖静态两段，小盒里画一次。 */
function CustomEffectPreview({ config, scope, tone }: { config: Record<string, unknown>; scope: CustomEffectScope; tone: EffectFlashTone }) {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<{ markup: string; css: string; error?: string }>();
  useEffect(() => {
    if (!open) return;
    // 400ms 防抖：边打边算会把每次按键都变成一次脚本执行；停手 400ms 才画。
    const timer = setTimeout(() => {
      const result = runCustomScript(String(config.script ?? ''), { seq: 0, text: '', color: flashColor(tone), scope }, 1);
      setSnapshot({
        markup: result.markup ?? String(config.markup ?? ''),
        css: result.css ?? String(config.css ?? ''),
        ...(result.error ? { error: result.error } : {}),
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [open, config.script, config.markup, config.css, scope, tone]);
  return <div className="custom-effect-tools">
    <button type="button" className="button secondary" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? t('workshop.custom_preview_hide') : t('workshop.custom_preview')}</button>
    {open && scope === 'camera' && <p className="subtle">{t('workshop.custom_preview_camera')}</p>}
    {open && scope !== 'camera' && <>
      {snapshot?.error && <p role="alert" className="custom-effect-error">{snapshot.error}</p>}
      <svg className="custom-effect-preview" viewBox="-130 -80 260 160" aria-hidden="true">
        <style>{scopeCss(snapshot?.css ?? String(config.css ?? ''), 'fx-custom-preview')}</style>
        <g className="fx-custom-preview"><g className="fx-custom" dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(snapshot?.markup ?? String(config.markup ?? '')) }} /></g>
      </svg>
    </>}
  </div>;
}

/** AI 编写：需求 → 生成需求文档（整份交给 AI）→ 三段代码粘贴框 → 填入本节点。 */
function CustomEffectAi({ config, change }: { config: Record<string, unknown>; change: (key: string, value: unknown) => void }) {
  const [requirement, setRequirement] = useState('');
  const [doc, setDoc] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function generate() {
    if (!requirement.trim()) return;
    setBusy(true);
    try {
      const { document } = await aiApi<{ document: string }>('custom/document', 'POST', {
        requirement, scope: String(config.scope ?? 'board'), tone: String(config.tone ?? 'seat'),
        css: String(config.css ?? ''), markup: String(config.markup ?? ''), script: String(config.script ?? ''),
      });
      setDoc(document); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  // AI 回复的 JSON 上传回来：取值／长度／脚本语法都校验，过了就直接填入节点的全部字段。
  async function upload(file: File) {
    setBusy(true);
    try {
      if (file.size > 512_000) throw new Error(t('workshop.custom_ai.json_too_large'));
      const result = parseCustomEffectResponse(await file.text());
      if (result.error) throw new Error(result.error);
      for (const [key, value] of Object.entries(result.config ?? {})) change(key, value);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  return <div className="custom-effect-ai">
    <label>{t('workshop.custom_ai.requirement')}<textarea value={requirement} rows={3} placeholder={t('workshop.custom_ai.requirement_hint')} onChange={event => setRequirement(event.target.value)} /></label>
    <div className="inline-actions">
      <button type="button" className="button primary" disabled={busy || !requirement.trim()} onClick={() => void generate()}>{t('workshop.custom_ai.generate')}</button>
      {!!doc && <button type="button" className="button secondary" onClick={() => void writeClipboard(doc)}>{t('workshop.custom_ai.copy_doc')}</button>}
      <label className="button secondary">{t('workshop.custom_ai.upload')}<input type="file" accept=".json,application/json,text/plain" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} /></label>
    </div>
    {!!error && <p role="alert">{error}</p>}
    {!!doc && <label>{t('workshop.custom_ai.doc')}<textarea aria-label={t('workshop.custom_ai.doc')} readOnly value={doc} rows={10} /></label>}
    <p className="subtle">{t('workshop.custom_ai.json_hint')}</p>
    <p className="subtle">{t('workshop.custom_ai.limits', { p0: CUSTOM_EFFECT_LIMITS.cssMax, p1: CUSTOM_EFFECT_LIMITS.markupMax, p2: CUSTOM_EFFECT_LIMITS.scriptMax })}</p>
  </div>;
}
