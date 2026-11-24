import { MusicSwitch } from './MusicPanel';
import { useState } from 'react';
import type { ThemeName, ThemePreference } from '../client/theme';
import { savePassphrase, storedPassphrase } from '../client/passphrase';
import { AUTHOR_NAME_LIMIT, authorNameFallback, saveAuthorName, storedAuthorName } from '../client/authorName';
import { t } from '../shared/text';

/**
 * FB-035：设置页（早先随「AI 直连设置」一起撤掉的侧栏设置页在这里恢复）。
 * 目前三组：「外观」（跟随系统 / 浅色 / 深色）、「作品密码」（FB-040 加密导出用的口令）
 * 与「作者名」（新建作品时「创作者」那一栏默认填谁）。
 * 三组都只影响这台浏览器（站点数据），与房间、作品数据无关，所以不写进服务端，
 * 也不影响存档与协议版本。
 */
export function Settings({ theme, preference, setPreference }: {
  theme: ThemeName;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}) {
  const [passphrase, setPassphrase] = useState(() => storedPassphrase());
  const [hasPassphrase, setHasPassphrase] = useState(() => !!storedPassphrase());
  const [authorDraft, setAuthorDraft] = useState(() => storedAuthorName());
  const [authorSaved, setAuthorSaved] = useState(() => storedAuthorName());
  function commitPassphrase() {
    const value = passphrase.trim();
    savePassphrase(value);
    setPassphrase(value);
    setHasPassphrase(!!value);
  }
  // 这一格存下来的值是去掉两头空白、裁到上限之后的那一个：状态行显示的与新建作品真要填的从此同一个。
  function commitAuthorName(value: string) {
    const saved = saveAuthorName(value);
    setAuthorDraft(saved);
    setAuthorSaved(saved);
  }
  return <div className="page-inner settings-page">
    <h1>{t('room.ui.value_8.4')}</h1><section className="panel settings-section"><MusicSwitch /><p className="subtle">{t('music.help')}</p></section>
    <p className="lead">{t('room.ui.jsx.53')}</p>
    <section className="panel settings-section">
      <h2>{t('room.ui.jsx.54')}</h2>
      <p className="subtle">{t('room.ui.jsx.55')}</p>
      <div className="settings-choices" role="radiogroup" aria-label={t('room.ui.s203')}>
        {([['system', t('room.ui.s204'), t('room.ui.s205')], ['light', t('room.ui.s206'), t('room.ui.s207')], ['dark', t('room.ui.s208'), t('room.ui.s209')]] as const).map(([value, label, hint]) => <label key={value} className={`settings-choice ${preference === value ? 'active' : ''}`}>
          <input type="radio" name="theme-preference" value={value} aria-label={label} checked={preference === value} onChange={() => setPreference(value)} />
          <span><strong>{label}</strong><small>{hint}</small></span>
        </label>)}
      </div>
      <p className="settings-effective">{t('room.ui.jsx.56')}<strong>{theme === 'dark' ? t('room.ui.s208') : t('room.ui.s206')}</strong>{preference === 'system' && <span>{t('room.ui.jsx.57')}</span>}</p>
    </section>
    <section className="panel settings-section">
      <h2>{t('room.ui.s210')}</h2>
      <p className="subtle">{t('room.ui.jsx.58')}</p>
      <label>{t('room.ui.s210')}<input type="password" aria-label={t('room.ui.s210')} value={passphrase} placeholder={t('room.ui.s211')} onChange={event => setPassphrase(event.target.value)} /></label>
      <div className="inline-actions">
        <button className="button primary" onClick={commitPassphrase}>{t('room.ui.jsx.59')}</button>
        <button className="button secondary" onClick={() => { savePassphrase(''); setPassphrase(''); setHasPassphrase(false); }}>{t('room.ui.jsx.60')}</button>
      </div>
      <p className="settings-effective settings-passphrase-state">{t('room.ui.jsx.61')}<strong>{hasPassphrase ? t('room.ui.s212') : t('room.ui.s213')}</strong>{!hasPassphrase && <span>{t('room.ui.jsx.62')}</span>}</p>
      <p className="subtle">{t('room.ui.jsx.63')}</p>
    </section>
    <section className="panel settings-section">
      <h2>{t('workshop.author_name.title')}</h2>
      <p className="subtle">{t('workshop.author_name.hint')}</p>
      <label>{t('workshop.author_name.title')}<input aria-label={t('workshop.author_name.title')} maxLength={AUTHOR_NAME_LIMIT} value={authorDraft} placeholder={t('workshop.author_name.placeholder')} onChange={event => setAuthorDraft(event.target.value)} /></label>
      <div className="inline-actions">
        <button className="button primary" onClick={() => commitAuthorName(authorDraft)}>{t('workshop.author_name.save')}</button>
        <button className="button secondary" onClick={() => commitAuthorName('')}>{t('workshop.author_name.clear')}</button>
      </div>
      <p className="settings-effective settings-author-state">{t('workshop.author_name.effective')}<strong>{authorSaved || authorNameFallback()}</strong>{!authorSaved && <span>{t('workshop.author_name.unset_hint')}</span>}</p>
      <p className="subtle">{t('workshop.author_name.note')}</p>
    </section>
  </div>;
}
