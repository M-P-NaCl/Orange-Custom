import { selectedSounds, type SoundAction } from './selectedSounds';
import { SOUND_PREFERENCE_EVENT, soundEnabled, soundVolume } from './soundPreference';

/** Local one-shots. Loading or autoplay failures never block game presentation. */
export class SoundPlayer {
  private context?: AudioContext;
  private master?: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private voices = new Set<AudioBufferSourceNode>();
  private last = new Map<SoundAction, number>();
  private generation = 0;
  private disposed = false;
  private activate = () => {
    if (this.disposed || !soundEnabled() || soundVolume() === 0 || document.hidden) return;
    try {
      if (!this.context) {
        this.context = new AudioContext(); this.master = this.context.createGain();
        this.master.gain.value = soundVolume(); this.master.connect(this.context.destination);
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch { /* Missing or blocked audio is non-fatal. */ }
  };
  private preference = () => {
    if (this.master && this.context) this.master.gain.setValueAtTime(soundVolume(), this.context.currentTime);
    if (!soundEnabled() || soundVolume() === 0) this.stop();
    else if (navigator.userActivation?.hasBeenActive) this.activate();
  };
  private visibility = () => { if (document.hidden) this.stop(); };
  mount() {
    this.disposed = false;
    window.addEventListener('pointerdown', this.activate, true); window.addEventListener('keydown', this.activate, true);
    window.addEventListener(SOUND_PREFERENCE_EVENT, this.preference); window.addEventListener('storage', this.preference);
    document.addEventListener('visibilitychange', this.visibility);
    if (navigator.userActivation?.hasBeenActive) this.activate();
  }
  play(action: SoundAction, stillCurrent: () => boolean = () => true) {
    const file = selectedSounds[action], requested = performance.now();
    if (!file || this.disposed || !soundEnabled() || soundVolume() === 0 || document.hidden) return;
    if (!this.context && navigator.userActivation?.hasBeenActive) this.activate();
    const context = this.context, master = this.master;
    if (!context || !master) return;
    if (requested - (this.last.get(action) ?? -Infinity) < 90) return;
    this.last.set(action, requested);
    const generation = this.generation;
    let buffer = this.buffers.get(file);
    if (!buffer) {
      buffer = fetch(`/sfx/${file}`).then(response => {
        if (!response.ok) throw Error('sound load failed');
        return response.arrayBuffer();
      }).then(bytes => context.decodeAudioData(bytes));
      this.buffers.set(file, buffer);
      void buffer.catch(() => this.buffers.delete(file));
    }
    void buffer.then(decoded => {
      // Never play an old queued click after a late download or audio-unlock gesture.
      if (this.disposed || generation !== this.generation || context.state !== 'running' || document.hidden || !soundEnabled() || soundVolume() === 0 || performance.now() - requested > 600 || !stillCurrent()) return;
      if (this.voices.size >= 4) this.voices.values().next().value?.stop();
      const source = context.createBufferSource(); source.buffer = decoded;
      source.connect(master);
      this.voices.add(source);
      source.onended = () => { this.voices.delete(source); source.disconnect(); };
      source.start();
    }).catch(() => {});
  }
  stop() {
    this.generation++;
    for (const source of this.voices) { try { source.stop(); } catch { /* Already ended. */ } }
    this.voices.clear();
  }
  dispose() {
    this.disposed = true; this.stop();
    window.removeEventListener('pointerdown', this.activate, true); window.removeEventListener('keydown', this.activate, true);
    window.removeEventListener(SOUND_PREFERENCE_EVENT, this.preference); window.removeEventListener('storage', this.preference);
    document.removeEventListener('visibilitychange', this.visibility);
    void this.context?.close().catch(() => {}); this.context = undefined; this.master = undefined;
    this.buffers.clear(); this.last.clear();
  }
}
