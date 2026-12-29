import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { writeClipboard } from '../client/platform';
import { t } from '../shared/text';

type RelayStatus = { configured: boolean; phase: 'connecting' | 'online' | 'reconnecting' | 'closed'; code?: string };
export function RelayPanel({ roomId, hostKey, notify }: { roomId: string; hostKey: string; notify: (message: string) => void }) {
  const [status, setStatus] = useState<RelayStatus>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => { void fetch(`/api/relay/status?roomId=${encodeURIComponent(roomId)}`, { cache: 'no-store' })
      .then(response => response.ok ? response.json() as Promise<RelayStatus> : undefined)
      .then(value => { if (active && value) setStatus(value); }).catch(() => {}); };
    refresh(); const timer = setInterval(refresh, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [roomId]);
  async function change(action: 'start' | 'stop') {
    setBusy(true);
    try {
      const response = await fetch(`/api/relay/${action}`, { method: 'POST', headers: { 'X-Forge-Key': hostKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ roomId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? t('relay.failed'));
      setStatus(result);
    } catch (error) { notify(error instanceof Error ? error.message : t('relay.failed')); }
    finally { setBusy(false); }
  }
  const enabled = !!status && status.phase !== 'closed';
  return <section className="panel web-invite" aria-label={t('relay.public')}>
    <div className="section-heading"><h2>{t('relay.public')}</h2></div>
    {!status?.configured ? <p className="subtle">{t('relay.unconfigured')}</p> : <>
      <p className="subtle">{t('relay.hint')}</p>
      {enabled && <p role="status">{t(status.phase === 'online' ? 'relay.online' : status.phase === 'reconnecting' ? 'relay.reconnecting' : 'relay.connecting')}</p>}
      {status.code && status.phase === 'online' && <>
        <label>{t('relay.code')}<input readOnly value={status.code} onFocus={event => event.target.select()} /></label>
        <button className="button secondary" onClick={async () => { try { await writeClipboard(status.code!); notify(t('relay.copied')); } catch { notify(status.code!); } }}><Copy size={16} />{t('relay.copy')}</button>
      </>}
      <button className="button secondary" disabled={busy} onClick={() => void change(enabled ? 'stop' : 'start')}>{t(enabled ? 'relay.disable' : 'relay.enable')}</button>
    </>}
  </section>;
}
