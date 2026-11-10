import { useState } from 'react';
import type { ThemeName, ThemePreference } from '../client/theme';
import { savePassphrase, storedPassphrase } from '../client/passphrase';
import { t } from '../shared/text';

/**
 * FB-035：设置页（早先随「AI 直连设置」一起撤掉的侧栏设置页在这里恢复）。
 * 目前两组：「外观」（跟随系统 / 浅色 / 深色）与「作品密码」（FB-040 加密导出用的口令）。
 * 两组都只影响这台浏览器（站点数据），与房间、作品数据无关，所以不写进服务端，
 * 也不影响存档与协议版本。
 */
export function Settings({ theme, preference, setPreference }: {
  theme: ThemeName;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}) {
  const [passphrase, setPassphrase] = useState(() => storedPassphrase());
  const [hasPassphrase, setHasPassphrase] = useState(() => !!storedPassphrase());
  function commitPassphrase() {
    const value = passphrase.trim();
    savePassphrase(value);
    setPassphrase(value);
    setHasPassphrase(!!value);
  }
  return <div className="page-inner settings-page">
    <h1>设置</h1>
    <p className="lead">这里放的只是这台浏览器自己的偏好。换设备、换浏览器，或者清除站点数据之后都会回到默认。</p>
    <section className="panel settings-section">
      <h2>外观</h2>
      <p className="subtle">界面配色。选「跟随系统」时跟着系统的深浅色设置走，系统一切换界面立刻跟着变；选了浅色或深色就固定下来，不再受系统影响。</p>
      <div className="settings-choices" role="radiogroup" aria-label={t('room.ui.s203')}>
        {([['system', t('room.ui.s204'), t('room.ui.s205')], ['light', t('room.ui.s206'), t('room.ui.s207')], ['dark', t('room.ui.s208'), t('room.ui.s209')]] as const).map(([value, label, hint]) => <label key={value} className={`settings-choice ${preference === value ? 'active' : ''}`}>
          <input type="radio" name="theme-preference" value={value} aria-label={label} checked={preference === value} onChange={() => setPreference(value)} />
          <span><strong>{label}</strong><small>{hint}</small></span>
        </label>)}
      </div>
      <p className="settings-effective">当前生效：<strong>{theme === 'dark' ? t('room.ui.s208') : t('room.ui.s206')}</strong>{preference === 'system' && <span>（跟随系统）</span>}</p>
    </section>
    <section className="panel settings-section">
      <h2>作品密码</h2>
      <p className="subtle">加密导出作品包时写进包里的口令。这不是把作品加密：包里的内容仍是明文，任何端都能读、也能只读导入；这道口令只决定「导入的人能不能编辑、复制或再导出这批作品」，防止分享出去的卡片被别人随手改一改又当成原作者的版本。</p>
      <label>作品密码<input type="password" aria-label={t('room.ui.s210')} value={passphrase} placeholder={t('room.ui.s211')} onChange={event => setPassphrase(event.target.value)} /></label>
      <div className="inline-actions">
        <button className="button primary" onClick={commitPassphrase}>保存作品密码</button>
        <button className="button secondary" onClick={() => { savePassphrase(''); setPassphrase(''); setHasPassphrase(false); }}>清除</button>
      </div>
      <p className="settings-effective settings-passphrase-state">当前：<strong>{hasPassphrase ? t('room.ui.s212') : t('room.ui.s213')}</strong>{!hasPassphrase && <span>（未设置时，工坊里的「加密导出」会把你带回这一页）</span>}</p>
      <p className="subtle">密码只存在这台浏览器里，不上传服务端、也不写进存档：换设备、换浏览器或清除站点数据后就找不回来，那时候内容包只能只读导入。改了密码之后，用旧密码导出的包同样验不过，也只剩只读导入这一条路，所以同一批创作的人要约定用同一个密码。</p>
    </section>
  </div>;
}
