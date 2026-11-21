import { t } from '../shared/text';
import { setSoundEnabled, setSoundVolume, useSoundPreference } from '../client/soundPreference';
import './sound.css';

export function SoundControls() {
  const { enabled, volume } = useSoundPreference();
  return <div className="sound-controls">
    <label className="motion-toggle"><input type="checkbox" role="switch" aria-label={t('sound.enabled')} checked={enabled} onChange={event => setSoundEnabled(event.target.checked)} />{t('sound.enabled')}</label>
    <label className="sound-volume"><span>{t('sound.volume')}</span><input type="range" min="0" max="100" value={Math.round(volume * 100)} disabled={!enabled} aria-label={t('sound.volume')} onChange={event => setSoundVolume(Number(event.target.value) / 100)} /><output>{Math.round(volume * 100)}%</output></label>
  </div>;
}
