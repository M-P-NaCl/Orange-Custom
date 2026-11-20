import { useEffect, useRef, useState } from 'react';
import type { Music } from '../shared/music';
import { musicKey, musicSourceEnabled, parseMusic } from '../shared/music';
import { t } from '../shared/text';
import { mountMusic, type MusicController, type MusicStatus } from '../client/musicPlayer';
import { setMusicEnabled, useMusicEnabled } from '../client/musicPreference';
import './music.css';

export function MusicSwitch({ allowed = true }: { allowed?: boolean }) {
  const enabled = useMusicEnabled();
  return <label className="motion-toggle music-switch"><input type="checkbox" role="switch" aria-label={t('music.enabled')} checked={enabled} disabled={!allowed} onChange={event => setMusicEnabled(event.target.checked)} />{t('music.enabled')}{!allowed && <small>{t('music.forbidden')}</small>}</label>;
}
export function MusicPanel({ music, enabled = true, session = '' }: { music?: Music | null; enabled?: boolean; session?: string }) {
  const target = useRef<HTMLDivElement>(null), controller = useRef<MusicController | undefined>(undefined);
  const [status, setStatus] = useState<MusicStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const messages: Record<MusicStatus, string> = { loading: t('music.loading'), playing: t('music.playing'), paused: t('music.paused'), manual: t('music.manual'), blocked: t('music.blocked'), failed: t('music.failed'), ended: t('music.ended') };
  let key = '', url = '', invalid = false;
  const available = !music || musicSourceEnabled(music.source);
  try { key = musicKey(music); url = music ? parseMusic(music).url : ''; } catch { invalid = true; }
  useEffect(() => {
    if (!enabled || !music || !available || invalid || !target.current) return;
    const current = mountMusic(target.current, music, setStatus); controller.current = current;
    return () => { controller.current = undefined; current.dispose(); };
    // Stable resource identity prevents ordinary snapshots and equivalent links from restarting music.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, session, attempt, invalid, available]);
  if (!enabled || !music) return null;
  if (!available) return <section className="music-panel" aria-label={t('music.label')}><strong>{t('music.label')}</strong><p role="status">{t('music.unavailable')}</p></section>;
  return <section className="music-panel" aria-label={t('music.label')}>
    <strong>{t('music.label')}</strong><p role="status">{invalid ? t('music.invalid') : messages[status]}</p>
    <div className={`music-player music-player-${music.source}`} ref={target} />
    {!invalid && <div className="inline-actions">{['direct', 'youtube', 'soundcloud', 'spotify'].includes(music.source) && <button type="button" onClick={() => controller.current?.play()}>{t('music.play')}</button>}{['direct', 'youtube', 'soundcloud', 'spotify'].includes(music.source) && <button type="button" onClick={() => controller.current?.pause()}>{t('music.pause')}</button>}<button type="button" onClick={() => setAttempt(value => value + 1)}>{t('music.retry')}</button><a href={url} target="_blank" rel="noopener noreferrer">{t('music.open')}</a></div>}
    {!['direct', 'youtube'].includes(music.source) && <small>{t('music.once')}</small>}
  </section>;
}
export function GameMusic({ music, allowed, session }: { music?: Music | null; allowed: boolean; session: string }) {
  const enabled = useMusicEnabled();
  return <MusicPanel music={music} enabled={enabled && allowed} session={session} />;
}
