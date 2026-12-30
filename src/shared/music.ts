import { z } from 'zod';
import { t } from './text';

export const musicSources = ['direct', 'youtube', 'soundcloud', 'bilibili', 'spotify', 'netease'] as const;
export type MusicSource = typeof musicSources[number];
// Keep direct-link data and its adapter compatible while the feature is not offered.
export const DIRECT_MUSIC_ENABLED = false;
export function musicSourceEnabled(source: MusicSource): boolean { return source !== 'direct' || DIRECT_MUSIC_ENABLED; }
export const availableMusicSources = musicSources.filter(musicSourceEnabled);
export interface Music { source: MusicSource; url: string }
export interface MusicValue { $music: Music }
export const musicSourceLabels: Record<MusicSource, string> = {
  direct: t('music.direct'), youtube: 'YouTube', soundcloud: 'SoundCloud', bilibili: 'Bilibili', spotify: 'Spotify', netease: t('music.netease'),
};

/** Pure URL validation: never fetch a link on the host or during content validation. */
export function parseMusic(music: Music): { url: string; key: string; video: boolean } {
  const fail = (): never => { throw new Error(t('music.invalid')); };
  if (!musicSources.includes(music.source) || typeof music.url !== 'string' || music.url.length > 2048) return fail();
  let u: URL;
  try { u = new URL(music.url.trim()); } catch { return fail(); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port && u.port !== '443') return fail();
  const host = u.hostname.toLowerCase();
  const clean = (url: string, id: string, video = false) => ({ url, key: `${music.source}:${id}`, video });
  if (music.source === 'direct') {
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || !host.includes('.') || host.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(host)
      || /(^|\.)(youtube\.com|youtu\.be|soundcloud\.com|bilibili\.com|b23\.tv|spotify\.com|spotify\.link|music\.163\.com|163cn\.tv)$/.test(host)) return fail();
    u.hash = '';
    return clean(u.href, u.href, /\.(mp4|webm|ogv)$/i.test(u.pathname));
  }
  if (music.source === 'youtube') {
    let id = '';
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
      id = u.pathname === '/watch' ? u.searchParams.get('v') ?? '' : u.pathname.match(/^\/(?:shorts|embed)\/([^/]+)\/?$/)?.[1] ?? '';
    }
    if (!/^[\w-]{11}$/.test(id)) return fail();
    return clean(`https://www.youtube.com/watch?v=${id}`, id, true);
  }
  if (music.source === 'soundcloud') {
    if (!['soundcloud.com', 'www.soundcloud.com'].includes(host) || !/^\/[^/]+\/[^/]+\/?$/.test(u.pathname) || /^\/(sets|discover|charts|you)\//.test(u.pathname) || u.pathname.split('/')[2] === 'sets') return fail();
    const path = u.pathname.replace(/\/$/, '');
    return clean(`https://soundcloud.com${path}`, path);
  }
  if (music.source === 'bilibili') {
    const id = u.pathname.match(/^\/video\/(BV[\w]{10})\/?$/)?.[1];
    if (!['bilibili.com', 'www.bilibili.com', 'm.bilibili.com'].includes(host) || !id) return fail();
    const pages = u.searchParams.getAll('p');
    const page = pages[0] ?? '1';
    if (pages.length > 1 || !/^[1-9]\d{0,8}$/.test(page)) return fail();
    return clean(`https://www.bilibili.com/video/${id}${page === '1' ? '' : `?p=${page}`}`, page === '1' ? id : `${id}:p${page}`, true);
  }
  if (music.source === 'spotify') {
    const id = u.pathname.match(/^\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})\/?$/)?.[1];
    if (host !== 'open.spotify.com' || !id) return fail();
    return clean(`https://open.spotify.com/track/${id}`, id);
  }
  const route = u.hash.startsWith('#/') ? new URL(u.hash.slice(1), u.origin) : u;
  const id = route.searchParams.get('id');
  const kind = route.pathname.match(/^\/(?:m\/)?(song|program|dj|djradio)$/)?.[1];
  if (host !== 'music.163.com' || !kind || !id || !/^\d{1,20}$/.test(id)) return fail();
  const normalized = kind === 'djradio' ? 'dj' : kind;
  return clean(`https://music.163.com/${normalized}?id=${id}`, normalized === 'song' ? id : `${normalized}:${id}`);
}

export const musicSchema = z.object({ source: z.enum(musicSources), url: z.string().max(2048) }).strict()
  .superRefine((value, ctx) => { try { parseMusic(value); } catch { ctx.addIssue({ code: 'custom', message: t('music.invalid') }); } });
export const musicValueSchema = z.object({ $music: musicSchema }).strict();
export function isMusicValue(value: unknown): value is MusicValue { return musicValueSchema.safeParse(value).success; }
export function containsMusic(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if ('$music' in value) return true;
  return Object.values(value).some(containsMusic);
}
export function musicKey(value: Music | null | undefined) { return value ? parseMusic(value).key : ''; }
