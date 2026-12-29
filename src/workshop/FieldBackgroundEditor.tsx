import { useEffect, useState } from 'react';
import { t, tp } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
import { BACKGROUND_TINT_DEFAULT_OPACITY, isValidBackgroundUrl } from '../shared/mapBackground';
import { FieldBackgroundLayer, useBackgroundImage } from '../components/MapBackground';
import type { FieldBackground } from '../shared/types';

/**
 * FB-143：场地卡的「场地背景图片」控件。作品文件只存链接与可选的颜色蒙版（复用地图背景的校验口径），
 * 展开场地后按显示区域等比放大铺满（长边贴合、居中裁切）、不随地图拖动；层级高于地图背景、低于棋盘内容。
 * 链接在输入框里逐键改（还没生效），Enter / blur 才落进作品；清空＝整条背景撤掉。
 * 预览与对局共用 FieldBackgroundLayer，蒙版也与地图背景同口径。
 * 只读作品（FB-040 原作者保护）一律禁编辑，与 MusicEditor／FieldFxEditor 同一条。
 */
const previewRect = { x: 0, y: 0, width: 800, height: 450 };

export function FieldBackgroundEditor({ background, readonly, change }: {
  background?: FieldBackground;
  readonly?: boolean;
  change: (next: FieldBackground | undefined) => void;
}) {
  const [url, setUrl] = useState(background?.url ?? '');
  const [notice, setNotice] = useState('');
  useEffect(() => { setUrl(background?.url ?? ''); setNotice(''); }, [background?.url]);
  const entry = useBackgroundImage(background?.url);
  function patch(next: Partial<FieldBackground>) {
    if (!background) return;
    change({ ...background, ...next });
  }
  function commit() {
    const trimmed = url.trim();
    if (!trimmed) { change(undefined); setNotice(''); return; }
    if (!isValidBackgroundUrl(trimmed)) { setNotice(t('validate.background_url_invalid')); return; }
    setNotice('');
    if (background?.url === trimmed) return;
    change(background ? { ...background, url: trimmed } : { url: trimmed });
  }
  return <section className="display-effect-editor field-background-editor">
    <div className="section-heading"><h3>{t('workshop.field_background.section')}<HelpTip text={t('workshop.field_background.hint')} /></h3></div>
    <label>{t('workshop.field_background.url')}
      <input type="text" inputMode="url" placeholder="https://…" value={url} disabled={readonly}
        aria-invalid={!!notice}
        onChange={event => setUrl(event.target.value)}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
    </label>
    {notice && <p className="subtle field-background-notice" role="alert">{notice}</p>}
    <p className="subtle" role="status">{!background ? t('workshop.field_background.none')
      : entry?.status === 'ready' ? t('workshop.field_background.size', { w: tp(entry.width), h: tp(entry.height) })
      : entry?.status === 'error' ? t('workshop.field_background.error')
      : t('workshop.field_background.loading')}</p>
    {background && entry?.status === 'ready' && <svg className="field-background-preview" viewBox="0 0 800 450"
      role="img" aria-label={t('workshop.field_background.preview')}>
      <FieldBackgroundLayer background={background} rect={previewRect} />
    </svg>}
    <label className="checkbox-label"><input type="checkbox" checked={!!background?.tint}
      disabled={readonly || !background}
      onChange={event => patch({ tint: event.target.checked ? { color: '#dc8555', opacity: BACKGROUND_TINT_DEFAULT_OPACITY } : undefined })}
    />{t('workshop.map.background_tint')}</label>
    {background?.tint && <>
      <label>{t('workshop.map.background_tint_color')}
        <input type="color" disabled={readonly} value={background.tint.color}
          onChange={event => patch({ tint: { ...background.tint!, color: event.target.value } })} />
      </label>
      <label>{t('workshop.map.background_tint_strength')}
        <input type="range" min={0} max={100} step={1} disabled={readonly}
          value={Math.round(background.tint.opacity * 100)}
          onChange={event => patch({ tint: { ...background.tint!, opacity: Number(event.target.value) / 100 } })} />
      </label>
    </>}
    <button type="button" className="text-button display-effect-reset" disabled={readonly || !background} onClick={() => { setUrl(''); setNotice(''); change(undefined); }}>{t('workshop.field_background.reset')}</button>
  </section>;
}
