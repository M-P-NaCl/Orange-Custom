import { writeClipboard } from '../client/platform';
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { t } from '../shared/text';
import { HelpTip } from './HelpTip';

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
    <div className="section-heading"><h2>{t('room.ui.jsx.64')}<HelpTip text={t('room.ui.jsx.65') + `http://192.168.1.8:${port}` + t('room.ui.jsx.76')} /></h2></div>
    <label>{t('room.ui.jsx.66')}<input type="url" placeholder={`http://192.168.1.8:${port}`} value={address} onChange={event => {
      setAddress(event.target.value);
      localStorage.setItem('forge-invite-address', event.target.value);
    }} /></label>
    {link && <><label>{t('room.ui.jsx.67')}<input readOnly value={link} onFocus={event => event.target.select()} /></label>
      <button className="button secondary" onClick={async () => {
        try { await writeClipboard(link); notify(t('room.ui.s237')); }
        catch { notify(t('room.ui.s238')); }
      }}><Copy size={16} />{t('room.ui.jsx.68')}</button></>}
  </section>;
}
