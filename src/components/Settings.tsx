import type { ThemeName, ThemePreference } from '../client/theme';

/**
 * FB-035：设置页（早先随「AI 直连设置」一起撤掉的侧栏设置页在这里恢复）。
 * 目前只有「外观」一组：跟随系统 / 浅色 / 深色（沿用 FB-010 的黑夜模式开关，扩成三档）。
 * 这些偏好只影响这台浏览器（localStorage），与房间、作品数据无关，所以不写进服务端，
 * 也不影响存档与协议版本。
 */
export function Settings({ theme, preference, setPreference }: {
  theme: ThemeName;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}) {
  return <div className="page-inner settings-page">
    <h1>设置</h1>
    <p className="lead">这里放的只是这台浏览器自己的偏好。换设备、换浏览器，或者清除站点数据之后都会回到默认（跟随系统）。</p>
    <section className="panel settings-section">
      <h2>外观</h2>
      <p className="subtle">界面配色。选「跟随系统」时跟着系统的深浅色设置走，系统一切换界面立刻跟着变；选了浅色或深色就固定下来，不再受系统影响。</p>
      <div className="settings-choices" role="radiogroup" aria-label="配色模式">
        {([['system', '跟随系统', '与系统的深浅色设置保持一致'], ['light', '浅色', '始终是浅色界面'], ['dark', '深色', '始终是深色界面']] as const).map(([value, label, hint]) => <label key={value} className={`settings-choice ${preference === value ? 'active' : ''}`}>
          <input type="radio" name="theme-preference" value={value} aria-label={label} checked={preference === value} onChange={() => setPreference(value)} />
          <span><strong>{label}</strong><small>{hint}</small></span>
        </label>)}
      </div>
      <p className="settings-effective">当前生效：<strong>{theme === 'dark' ? '深色' : '浅色'}</strong>{preference === 'system' && <span>（跟随系统）</span>}</p>
    </section>
  </div>;
}
