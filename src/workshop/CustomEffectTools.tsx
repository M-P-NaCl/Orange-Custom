import { useState } from 'react';
// DEV-228 重设计（真人 2026-12-22「界面内预览很有可能不再起到作用，将预览按钮删除」）：
// 「自定义特效」节点属性页上只剩 **AI 编写** 一件工具——需求 → 生成需求文档（整份交给 AI）→
// AI 回复 JSON 文件上传回来 → parseCustomEffectResponse 校验后**直接填入节点的全部字段**
// （paramCount／css／markup／script）。实时预览整件删除：多段时间线在 260×160 小盒里排不出
// 先后与重叠，预览不再起作用。AI 编写与作品级「AI 编写效果」同一条分工（游戏端只生成文档）。
import { t } from '../shared/text';
import { aiApi } from '../client/ai';
import { writeClipboard } from '../client/platform';
import { CUSTOM_EFFECT_LIMITS } from '../shared/customEffectRuntime';
import { parseCustomEffectResponse } from '../shared/customEffectAi';

/** 属性页上 customEffect 那颗节点的 AI 编写面板（三块代码框在 GraphFields 那一份里）。 */
export function CustomEffectTools({ config, change }: { config: Record<string, unknown>; change: (key: string, value: unknown) => void }) {
  return <CustomEffectAi config={config} change={change} />;
}

/** AI 编写：需求 → 生成需求文档（整份交给 AI）→ AI 回复 JSON 上传回来 → 直接填入节点的全部字段。 */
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
        requirement, paramCount: Number(config.paramCount ?? 0),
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