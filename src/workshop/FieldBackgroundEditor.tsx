import { useEffect, useState } from 'react';
import { t, tp } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
import { isValidBackgroundUrl } from '../shared/mapBackground';
import { useBackgroundImage } from '../components/MapBackground';
import type { FieldBackground } from '../shared/types';

/**
 * FB-143：场地卡的「场地背景图片」控件。作品文件只存一条链接（复用地图背景的 URL 校验口径），
 * 展开场地后按显示区域等比放大铺满（长边贴合、居中裁切）、不随地图拖动；层级高于地图背景、低于棋盘内容。
 * 链接在输入框里逐键改（还没生效），Enter / blur 才落进作品；清空＝整条背景撤掉。
 * 只读作品（FB-040 原作者保护）一律禁编辑，与 MusicEditor／FieldFxEditor 同一条。
 */
export function FieldBackgroundEditor({ background, readonly, change }: {
  background?: FieldBackground;
  readonly?: boolean;
  change: (next: FieldBackground | undefined) => void;
}) {
  const [url, setUrl] = useState(background?.url ?? '');
  const [notice, setNotice] = useState('');
  useEffect(() => { setUrl(background?.url ?? ''); setNotice(''); }, [background?.url]);
  const entry = useBackgroundImage(background?.url);
  function commit() {
    const trimmed = url.trim();
    if (!trimmed) { change(undefined); setNotice(''); return; }
    if (!isValidBackgroundUrl(trimmed)) { setNotice(t('validate.background_url_invalid')); return; }
    setNotice('');
    if (background?.url === trimmed) return;
    change({ url: trimmed });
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
    <button type="button" className="text-button display-effect-reset" disabled={readonly || !background} onClick={() => { setUrl(''); setNotice(''); change(undefined); }}>{t('workshop.field_background.reset')}</button>
  </section>;
}
