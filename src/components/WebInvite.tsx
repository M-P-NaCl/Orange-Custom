import { useState } from 'react';
import { Copy } from 'lucide-react';
import { t } from '../shared/text';

export function WebInvite({ roomId, port, notify }: { roomId: string; port: number; notify: (message: string) => void }) {
  const [address, setAddress] = useState(() => localStorage.getItem('forge-invite-address') ?? '');
  let link = '';
  try {
    const base = new URL(address.trim());
    if (['http:', 'https:'].includes(base.protocol) && !base.username && !base.password) {
      const url = new URL('/join', base);
      url.searchParams.set('room', roomId);
      link = url.href;
    }
  } catch { /* Wait for a complete address. */ }
  return <section className="panel web-invite">
    <div className="section-heading"><h2>网页邀请</h2></div>
    <p className="subtle">朋友可用浏览器打开链接。填写朋友能访问的房主地址，例如局域网的 <code>http://192.168.1.8:{port}</code>，或你配置的 HTTPS 域名。</p>
    <label>网页访问地址<input type="url" placeholder={`http://192.168.1.8:${port}`} value={address} onChange={event => {
      setAddress(event.target.value);
      localStorage.setItem('forge-invite-address', event.target.value);
    }} /></label>
    {link && <><label>网页邀请链接<input readOnly value={link} onFocus={event => event.target.select()} /></label>
      <button className="button secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(link); notify(t('room.ui.s237')); }
        catch { notify(t('room.ui.s238')); }
      }}><Copy size={16} />复制邀请链接</button></>}
  </section>;
}
