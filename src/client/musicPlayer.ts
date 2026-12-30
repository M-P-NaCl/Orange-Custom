import { musicSourceEnabled, parseMusic, type Music } from '../shared/music';

export type MusicStatus = 'loading' | 'playing' | 'paused' | 'manual' | 'blocked' | 'failed' | 'ended';
export interface MusicController { dispose(): void; play(): void; pause(): void }
interface YoutubePlayer { playVideo(): void; pauseVideo(): void; destroy(): void }
interface YoutubeAPI { Player: new (element: HTMLElement, options: { videoId: string; width: string; height: string; playerVars: Record<string, string | number>; events: { onReady(): void; onStateChange(event: { data: number }): void; onError(): void; onAutoplayBlocked(): void } }) => YoutubePlayer }
interface SoundWidget { bind(event: string, fn: () => void): void; unbind(event: string): void; play(): void; pause(): void }
interface SoundAPI { Widget: ((element: HTMLIFrameElement) => SoundWidget) & { Events: Record<string, string> } }
interface SpotifyController { play(): void; pause(): void; destroy(): void; addListener(event: string, fn: (event: { data: { isPaused?: boolean; isBuffering?: boolean } }) => void): void }
interface SpotifyAPI { createController(element: HTMLElement, options: { uri: string; width: string; height: number }, callback: (controller: SpotifyController) => void): void }
type SDKWindow = Window & { YT?: YoutubeAPI; SC?: SoundAPI; onYouTubeIframeAPIReady?: () => void; onSpotifyIframeApiReady?: (api: SpotifyAPI) => void };
const scripts = new Map<string, Promise<void>>();
function script(url: string) {
  let promise = scripts.get(url);
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const tag = document.createElement('script'); tag.src = url; tag.async = true;
      const timeout = window.setTimeout(() => { tag.remove(); scripts.delete(url); reject(new Error('SDK timeout')); }, 15000);
      tag.onload = () => { window.clearTimeout(timeout); resolve(); }; tag.onerror = () => { window.clearTimeout(timeout); tag.remove(); scripts.delete(url); reject(new Error('SDK')); };
      document.head.append(tag);
    }); scripts.set(url, promise);
  }
  return promise;
}
let youtubeReady: Promise<YoutubeAPI> | undefined;
function youtube() {
  const w = window as SDKWindow;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  return youtubeReady ??= new Promise<YoutubeAPI>((resolve, reject) => {
    const previous = w.onYouTubeIframeAPIReady;
    const url = 'https://www.youtube.com/iframe_api';
    const fail = (error: unknown) => { window.clearTimeout(timeout); youtubeReady = undefined; scripts.delete(url); reject(error); };
    const timeout = window.setTimeout(() => fail(new Error('YouTube SDK readiness timeout')), 18000);
    w.onYouTubeIframeAPIReady = () => { previous?.(); if (w.YT) { window.clearTimeout(timeout); resolve(w.YT); } };
    void script(url).catch(fail);
  });
}
let spotifyReady: Promise<SpotifyAPI> | undefined;
function spotify() {
  return spotifyReady ??= new Promise<SpotifyAPI>((resolve, reject) => {
    const url = 'https://open.spotify.com/embed/iframe-api/v1';
    const fail = (error: unknown) => { window.clearTimeout(timeout); spotifyReady = undefined; scripts.delete(url); reject(error); };
    const timeout = window.setTimeout(() => fail(new Error('Spotify SDK readiness timeout')), 18000);
    (window as SDKWindow).onSpotifyIframeApiReady = api => { window.clearTimeout(timeout); resolve(api); };
    void script(url).catch(fail);
  });
}

/** Owns exactly one player. Cleanup invalidates asynchronous SDK work before removing the iframe. */
export function mountMusic(container: HTMLElement, music: Music, report: (status: MusicStatus) => void): MusicController {
  if (!musicSourceEnabled(music.source)) {
    report('failed');
    return { dispose() {}, play() {}, pause() {} };
  }
  const parsed = parseMusic(music);
  let active = true;
  let disposed = false;
  let cleanup = () => {};
  let play = () => {};
  let pause = () => {};
  const state = (status: MusicStatus) => { if (active) report(status); };
  const timer = window.setTimeout(() => ready('failed'), 25000);
  function dispose() {
    if (disposed) return;
    disposed = true; active = false; window.clearTimeout(timer);
    try { cleanup(); } catch { /* Third-party players may already have removed their own iframe. */ }
    container.replaceChildren();
  }
  const ready = (status: MusicStatus) => { if (!active) return; window.clearTimeout(timer); state(status); if (status === 'failed') dispose(); };
  const iframe = (url: string) => {
    const frame = document.createElement('iframe'); frame.src = url;
    frame.title = music.source; frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.referrerPolicy = 'strict-origin'; frame.allowFullscreen = true;
    frame.onload = () => ready('manual'); frame.onerror = () => ready('failed');
    container.append(frame); return frame;
  };
  state('loading');
  if (music.source === 'direct') {
    const media = document.createElement(parsed.video ? 'video' : 'audio'); media.controls = true; media.loop = true; media.preload = 'none';
    if (media instanceof HTMLVideoElement) media.playsInline = true;
    media.onplaying = () => ready('playing'); media.onended = () => ready('ended'); media.onerror = () => ready('failed');
    media.onpause = () => ready('paused');
    media.onwaiting = () => state('loading');
    play = () => { if (active) void media.play().catch(error => ready(error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'failed')); };
    pause = () => media.pause(); media.src = parsed.url; container.append(media); play();
    cleanup = () => { media.onplaying = media.onended = media.onerror = media.onwaiting = media.onpause = null; media.pause(); media.removeAttribute('src'); media.load(); };
  } else if (music.source === 'youtube') {
    const id = new URL(parsed.url).searchParams.get('v')!;
    const host = iframe(`https://www.youtube.com/embed/${id}?${new URLSearchParams({ enablejsapi: '1', origin: location.origin, playsinline: '1', controls: '1', loop: '1', playlist: id, autoplay: '1' })}`);
    void youtube().then(api => {
      if (!active) return;
      const player = new api.Player(host, { videoId: id, width: '480', height: '270',
        playerVars: { origin: location.origin, playsinline: 1, controls: 1, loop: 1, playlist: id, autoplay: 1 },
        events: { onReady: () => ready('manual'), onStateChange: event => { if (event.data === 1) ready('playing'); else if (event.data === 0) ready('ended'); else if (event.data === 2) ready('paused'); }, onError: () => ready('failed'), onAutoplayBlocked: () => ready('blocked') } });
      // API-generated iframe must override the guest page's no-referrer policy too.
      container.querySelector('iframe')?.setAttribute('referrerpolicy', 'strict-origin');
      cleanup = () => player.destroy(); play = () => player.playVideo(); pause = () => player.pauseVideo();
    }).catch(() => ready('failed'));
  } else if (music.source === 'soundcloud') {
    const frame = iframe(`https://w.soundcloud.com/player/?${new URLSearchParams({ url: parsed.url, auto_play: 'true' })}`);
    void script('https://w.soundcloud.com/player/api.js').then(() => {
      if (!active) return;
      const api = (window as SDKWindow).SC; if (!api) return ready('failed');
      const widget = api.Widget(frame), events = api.Widget.Events;
      widget.bind(events.READY, () => ready('manual')); widget.bind(events.PLAY, () => ready('playing'));
      widget.bind(events.PAUSE, () => ready('paused'));
      widget.bind(events.FINISH, () => ready('ended')); widget.bind(events.ERROR, () => ready('failed'));
      play = () => widget.play(); pause = () => widget.pause();
      cleanup = () => { Object.values(events).forEach(event => widget.unbind(event)); widget.pause(); };
    }).catch(() => ready('failed'));
  } else if (music.source === 'spotify') {
    const host = document.createElement('div'); container.append(host);
    void spotify().then(api => {
      if (!active) return;
      api.createController(host, { uri: `spotify:track:${parsed.key.split(':')[1]}`, width: '100%', height: 152 }, controller => {
        if (!active) { controller.destroy(); return; }
        cleanup = () => controller.destroy(); play = () => controller.play(); pause = () => controller.pause();
        controller.addListener('ready', () => { if (!active) return; ready('manual'); controller.play(); });
        controller.addListener('playback_update', event => { if (event.data.isPaused) ready('paused'); else if (!event.data.isBuffering) ready('playing'); });
        container.querySelector('iframe')?.setAttribute('allow', 'autoplay; encrypted-media; fullscreen; picture-in-picture');
      });
    }).catch(() => ready('failed'));
  } else if (music.source === 'bilibili') {
    const video = new URL(parsed.url);
    iframe(`https://player.bilibili.com/player.html?${new URLSearchParams({ bvid: parsed.key.split(':')[1], p: video.searchParams.get('p') ?? '1', autoplay: '1', danmaku: '0' })}`);
  } else {
    const track = new URL(parsed.url);
    const type = track.pathname === '/song' ? '2' : '3';
    iframe(`https://music.163.com/outchain/player?${new URLSearchParams({ type, id: track.searchParams.get('id')!, auto: '1', height: '66' })}`);
  }
  return { dispose, play() { if (active) play(); }, pause() { if (active) pause(); } };
}
