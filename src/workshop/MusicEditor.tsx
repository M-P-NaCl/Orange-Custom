import { useState } from 'react';
import { availableMusicSources, musicSourceEnabled, musicSourceLabels, parseMusic, type Music } from '../shared/music';
import { t } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
import { MusicPanel } from '../components/MusicPanel';

export function MusicEditor({ music, change, readonly }: { music?: Music; change: (value: Music | undefined) => void; readonly?: boolean }) {
  const [preview, setPreview] = useState(false);
  const available = !music || musicSourceEnabled(music.source);
  let error = '';
  if (music?.url) { try { parseMusic(music); } catch { error = t('music.invalid'); } }
  const update = (value: Music | undefined) => { setPreview(false); change(value); };
  return <details className="music-editor" onToggle={event => { if (!event.currentTarget.open) setPreview(false); }}><summary>{t('music.label')}<HelpTip text={t('music.help')} /></summary><fieldset>
    <label>{t('music.source')}<select aria-label={t('music.source')} disabled={readonly} value={available ? music?.source ?? '' : 'unavailable'} onChange={event => update(event.target.value ? { source: event.target.value as Music['source'], url: '' } : undefined)}>{!available && <option value="unavailable" hidden disabled>{t('music.unavailable')}</option>}<option value="">{t('music.none')}</option>{availableMusicSources.map(source => <option key={source} value={source}>{musicSourceLabels[source]}</option>)}</select></label>
    {!available && <p role="status">{t('music.unavailable')}</p>}
    {music && available && <><label>{t('music.url')}<input aria-label={t('music.url')} maxLength={2048} readOnly={readonly} value={music.url} onChange={event => update({ ...music, url: event.target.value })} /></label>{error && <p role="alert">{error}</p>}<button type="button" className="button secondary" disabled={!music.url || !!error} onClick={() => setPreview(value => !value)}>{preview ? t('music.stop') : t('music.preview')}</button></>}
    {preview && available && <MusicPanel music={music} />}
  </fieldset></details>;
}
