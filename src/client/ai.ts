import { t } from '../shared/text';
export async function aiApi<T>(path: string, method = 'GET', value?: unknown): Promise<T> {
  const config = method === 'GET' ? undefined : await fetch('/api/config').then(r => r.json());
  const response = await fetch(`/api/ai/${path}`, { method, headers: { 'Content-Type':'application/json', ...(config ? { 'X-Forge-Key':config.hostKey } : {}) }, ...(value !== undefined ? { body:JSON.stringify(value) } : {}) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error ?? t('lobby.s13')); return result;
}
