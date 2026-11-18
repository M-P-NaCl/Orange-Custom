// Keep the bundled identifier out of casual plain-text searches.
export const PHOTON_DEFAULT_APP_ID = atob('YWUwOTcyYTUtZDk4My00NTZkLWI2MzYtNjlhNzliYTdjMmFj');
export const PHOTON_REGIONS = ['hk', 'asia', 'jp', 'kr', 'eu', 'us', 'usw', 'au', 'in', 'cae', 'za', 'sa', 'tr', 'uae', 'ussc'] as const;
export interface PhotonConfig { enabled: boolean; appId: string; region: string }
export interface PhotonOptions { mode: 'host' | 'join'; region: string; code?: string; visible?: boolean; resume?: string }
export interface PhotonListing { code: string; name: string; count: number; running: boolean }
export interface PhotonSavedRoom { id: string; name: string; token: string; region: string; visible: boolean }
export interface PhotonState {
  config: PhotonConfig; phase: 'idle' | 'connecting' | 'lobby' | 'room' | 'reconnecting' | 'error';
  error?: string; invite?: string; visible: boolean; region: string; rooms: PhotonListing[]; saved: PhotonSavedRoom[];
  progress?: { direction: 'send' | 'receive'; bytes: number; total: number };
  diagnostics?: { sentBytes: number; receivedBytes: number; retries: number; peakQueuedBytes: number };
}
export function parsePhotonCode(code: string) {
  const match = /^OC1:([a-z]+):([A-F0-9]{12})$/i.exec(code.trim());
  if (!match || !(PHOTON_REGIONS as readonly string[]).includes(match[1].toLowerCase())) throw new Error('Invalid Photon room code');
  return { region: match[1].toLowerCase(), room: match[2].toUpperCase() };
}
