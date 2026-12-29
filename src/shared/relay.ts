/** Transport protocol shared by the desktop host and Cloudflare relay. */
export const RELAY_VERSION = 1;
export const RELAY_CODE = /^[A-F0-9]{16}$/;
// JSON wrapping can expand an individual game message.
export const RELAY_MAX_FRAME = 32 * 1024 * 1024;
export const RELAY_MAX_MESSAGE = 16 * 1024 * 1024;
export type RelayToHost =
  | { type: 'ready'; version: number }
  | { type: 'open'; id: string }
  | { type: 'data'; id: string; data: string }
  | { type: 'close'; id: string };
export type RelayFromHost =
  | { type: 'init'; version: number; secret: string }
  | { type: 'data'; id: string; data: string }
  | { type: 'close'; id: string }
  | { type: 'stop' };
export function relayBase(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') return undefined;
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return undefined;
    return url.origin;
  } catch { return undefined; }
}
export function relaySocket(base: string, role: 'host' | 'client', code: string): string {
  const origin = relayBase(base);
  if (!origin || !RELAY_CODE.test(code)) throw new Error('Invalid relay address or code');
  const url = new URL(`/relay/${role}/${code}`, origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}
export function parseRelayFrame(raw: string): RelayToHost | RelayFromHost {
  if (new TextEncoder().encode(raw).length > RELAY_MAX_FRAME) throw new Error('Relay frame too large');
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object') throw new Error('Invalid relay frame');
  const id = typeof value.id === 'string' && /^[a-f0-9]{32}$/.test(value.id);
  if (value.type === 'ready' && Number.isInteger(value.version)) return value;
  if (value.type === 'init' && Number.isInteger(value.version) && typeof value.secret === 'string' && /^[a-f0-9]{64}$/.test(value.secret)) return value;
  if (value.type === 'open' && id || value.type === 'close' && id || value.type === 'stop') return value;
  if (value.type === 'data' && id && typeof value.data === 'string') return value;
  throw new Error('Invalid relay frame');
}
