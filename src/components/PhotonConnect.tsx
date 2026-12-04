import { writeClipboard } from '../client/platform';
import { useEffect, useState } from 'react';
import type { useRoom, LocalConfig } from '../client/useRoom';
import { PHOTON_REGIONS, parsePhotonCode, type PhotonConfig, type PhotonState } from '../shared/photon';
import { t } from '../shared/text';
import { HelpTip } from './HelpTip';
import './photon.css';

export async function photonControl(config: LocalConfig, value: unknown): Promise<PhotonState> {
  const response = await fetch('/api/photon', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forge-Key': config.hostKey }, body: JSON.stringify(value) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
export function usePhotonState(active = true) {
  const [state, setState] = useState<PhotonState>();
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const update = () => fetch('/api/photon', { cache: 'no-store' }).then(r => r.ok ? r.json() : undefined).then(value => { if (alive && value) setState(value); }).catch(() => {});
    void update(); const timer = setInterval(() => void update(), 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [active]);
  return { state, setState };
}
export function PhotonSettings({ config, notify }: { config?: LocalConfig; notify: (message: string) => void }) {
  const { state, setState } = usePhotonState();
  const [draft, setDraft] = useState<PhotonConfig>(); const [busy, setBusy] = useState(false);
  useEffect(() => { if (state && !draft) setDraft(state.config); }, [state, draft]);
  async function save(reset = false) {
    if (!config || !draft) return;
    setBusy(true);
    try { const next = await photonControl(config, reset ? { action: 'resetAppId' } : { action: 'config', config: draft }); setState(next); setDraft(next.config); }
    catch (error) { notify(String(error)); } finally { setBusy(false); }
  }
  if (!draft) return null;
  return <section className="panel settings-section"><h2>{t('photon.mode')}<HelpTip text={t('photon.settings_hint')} /></h2>
    <label className="checkbox-label"><input type="checkbox" checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} />{t('photon.enable')}</label>
    <label>{t('photon.app_id')}<input type="password" autoComplete="off" spellCheck={false} value={draft.appId} maxLength={36} onChange={e => setDraft({ ...draft, appId: e.target.value.trim() })} /></label>
    <label>{t('photon.region')}<select value={draft.region} onChange={e => setDraft({ ...draft, region: e.target.value })}>{PHOTON_REGIONS.map(region => <option key={region} value={region}>{region.toUpperCase()}</option>)}</select></label>
    <div className="inline-actions"><button className="button primary" disabled={busy} onClick={() => void save()}>{t('photon.save')}</button><button className="button secondary" disabled={busy} onClick={() => void save(true)}>{t('photon.reset_app_id')}</button></div>
  </section>;
}
export function PhotonConnect({ network, config, name, setName, notify }: { network: ReturnType<typeof useRoom>; config?: LocalConfig; name: string; setName: (value: string) => void; notify: (message: string) => void }) {
  const { state, setState } = usePhotonState();
  const [region, setRegion] = useState(''); const [code, setCode] = useState(''); const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false);
  const selectedRegion = region || state?.config.region || 'hk';
  useEffect(() => () => {
    if (!config) return;
    void fetch('/api/photon', { cache: 'no-store' }).then(r => r.json()).then((current: PhotonState) => {
      if (current.phase === 'lobby') return photonControl(config, { action: 'disconnect' });
    }).catch(() => {});
  }, [config]);
  async function control(value: unknown) {
    if (!config) return;
    setBusy(true); try { setState(await photonControl(config, value)); } catch (error) { notify(String(error)); } finally { setBusy(false); }
  }
  function connect(watch = false, invite = code) {
    try { const parsed = parsePhotonCode(invite); network.connectPhoton({ appId: state?.config.appId ?? '', mode: 'join', region: parsed.region, code: invite.trim().toUpperCase().replace(`:${parsed.region.toUpperCase()}:`, `:${parsed.region}:`) }, name, watch); }
    catch { notify(t('photon.invalid_code')); }
  }
  const disabled = busy || !config || !name.trim() || !state?.config.enabled || !state.config.appId;
  return <div className="connect-layout photon-connect-layout"><section className="connect-form panel">
    <h2>{t('photon.mode')}</h2><label>{t('room.ui.text_1.2')}<input value={name} maxLength={24} onChange={e => setName(e.target.value)} /></label>
    <label>{t('photon.region')}<select value={selectedRegion} disabled={busy} onChange={e => setRegion(e.target.value)}>{PHOTON_REGIONS.map(r => <option key={r} value={r}>{r.toUpperCase()}</option>)}</select></label>
    <button className="button secondary wide" disabled={disabled} onClick={() => void control({ action: 'lobby', region: selectedRegion })}>{t('photon.connect')}</button>
    <label className="checkbox-label"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} />{t('photon.public')}</label>
    <button className="button primary wide" disabled={disabled} onClick={() => network.connectPhoton({ mode: 'host', region: selectedRegion, visible, appId: state!.config.appId }, name)}>{t('photon.create')}</button>
    <label>{t('photon.code')}<input value={code} maxLength={64} onChange={e => setCode(e.target.value)} /></label>
    <div className="inline-actions"><button className="button secondary" disabled={disabled || !code} onClick={() => connect()}>{t('photon.join')}</button><button className="button secondary" disabled={disabled || !code} onClick={() => connect(true)}>{t('photon.watch')}</button></div>
    <button className="text-button" onClick={() => void control({ action: 'disconnect' })}>{t('photon.close')}</button>
    {!state?.config.appId && <p className="subtle">{t('photon.missing')}</p>}
    <p role="status">{state?.error ? t('photon.error', { error: state.error }) : state?.phase === 'connecting' ? t('photon.connecting') : state?.phase === 'lobby' ? t('photon.connect') : network.transport === 'photon' && state?.phase === 'room' ? t('photon.joined_waiting') : network.transport === 'photon' ? network.status : t('photon.idle')}</p>
    <PhotonTransferStatus progress={state?.progress} />
    {state?.saved.map(saved => <button className="button secondary wide" key={saved.id} disabled={disabled} onClick={() => network.connectPhoton({ mode: 'host', region: saved.region, visible: saved.visible, resume: saved.token, appId: state.config.appId }, name)}>{t('photon.resume')} · {saved.name}</button>)}
  </section><section className="panel"><h2>{t('photon.lobby')} · {selectedRegion.toUpperCase()}</h2>
    {(!state?.rooms.length || state.region !== selectedRegion) && <p className="subtle">{t('photon.empty')}</p>}
    {state?.region === selectedRegion && state.rooms.map(room => <div className="seat-row" key={room.code}><div><strong>{room.name}</strong><small>{t('photon.count', { count: room.count })}</small></div><button className="button secondary" disabled={disabled || room.count >= 8} onClick={() => connect(false, room.code)}>{t('photon.join')}</button><button className="text-button" disabled={disabled} onClick={() => connect(true, room.code)}>{t('photon.watch')}</button></div>)}
  </section></div>;
}
export function PhotonRoomInfo({ network, config, host, notify }: { network: ReturnType<typeof useRoom>; config?: LocalConfig; host: boolean; notify: (message: string) => void }) {
  const { state } = usePhotonState(network.transport === 'photon');
  if (network.transport !== 'photon') return null;
  const progress = state?.progress;
  return <section className="panel"><strong>{t('photon.mode')}</strong><p role="status">{network.status}</p>
    <label>{t('photon.code')}<input readOnly value={state?.invite ?? ''} /></label>
    <button className="button secondary" onClick={() => { const code = state?.invite; if (code) void writeClipboard(code).catch(() => notify(code)); }}>{t('photon.copy')}</button>
    {host && config && !network.room?.running && <label className="checkbox-label"><input type="checkbox" checked={state?.visible ?? false} onChange={e => { void photonControl(config, { action: 'visibility', visible: e.target.checked }).catch(error => notify(String(error))); }} />{t('photon.public')}</label>}
    <PhotonTransferStatus progress={progress} />
  </section>;
}
function PhotonTransferStatus({ progress }: { progress?: PhotonState['progress'] }) {
  if (!progress || progress.bytes >= progress.total) return null;
  return <div className="photon-transfer" role="status"><p>{t('photon.transfer', { direction: t(progress.direction === 'send' ? 'photon.send' : 'photon.receive'), bytes: Math.ceil(progress.bytes / 1024), total: Math.ceil(progress.total / 1024) })}</p><progress aria-label={t('photon.transfer_progress')} value={progress.bytes} max={progress.total} /></div>;
}
