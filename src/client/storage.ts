import type { Definition } from '../shared/types';
import { t } from '../shared/text';

export interface SavedHostRoom { id: string; name: string; token: string; savedAt?: number }

export function formatSavedAt(savedAt?: number): string {
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return t('room.ui.saved_time_unknown');
  const date = new Date(savedAt);
  return Number.isNaN(date.getTime()) ? t('room.ui.saved_time_unknown') : date.toLocaleString();
}

export function savedHostRooms(url: string): SavedHostRoom[] {
  const rooms: SavedHostRoom[] = JSON.parse(localStorage.getItem(`forge-host-rooms:${url}`) ?? '[]');
  const legacy = localStorage.getItem(`forge-token:${url}`);
  if (legacy && !rooms.some(room => room.token === legacy)) rooms.push({ id: '', name: t('lobby.s14'), token: legacy });
  return rooms;
}

export function rememberHostRoom(url: string, room: SavedHostRoom) {
  const saved = savedHostRooms(url);
  const previous = saved.find(entry => entry.id === room.id || entry.token === room.token);
  const rooms = saved.filter(entry => entry.id && entry.id !== room.id && entry.token !== room.token);
  localStorage.setItem(`forge-host-rooms:${url}`, JSON.stringify([{ ...room, savedAt: room.savedAt ?? previous?.savedAt ?? Date.now() }, ...rooms]));
  if (localStorage.getItem(`forge-token:${url}`) === room.token) localStorage.removeItem(`forge-token:${url}`);
}

export function forgetHostRoom(url: string, token: string) {
  const rooms = savedHostRooms(url).filter(saved => saved.id && saved.token !== token);
  localStorage.setItem(`forge-host-rooms:${url}`, JSON.stringify(rooms));
  if (localStorage.getItem(`forge-token:${url}`) === token) localStorage.removeItem(`forge-token:${url}`);
}

// 「清空已保存房间」先取回全部席位凭证（含旧版单房间记录），交给服务端删除对应房间后再抹掉本地记录。
export function hostRoomTokens(url: string): string[] {
  return [...new Set(savedHostRooms(url).map(saved => saved.token))];
}
export function clearHostRooms(url: string) {
  localStorage.removeItem(`forge-host-rooms:${url}`);
  localStorage.removeItem(`forge-token:${url}`);
}

let database: Promise<IDBDatabase> | undefined;
function db() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('orange-forge', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('content');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  return database;
}
export async function readCache(): Promise<Map<string, Definition>> {
  const database = await db(); const tx = database.transaction('content', 'readonly'); const store = tx.objectStore('content');
  const [keys, values] = await Promise.all([
    new Promise<IDBValidKey[]>((resolve, reject) => { const q = store.getAllKeys(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); }),
    new Promise<Definition[]>((resolve, reject) => { const q = store.getAll(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); }),
  ]);
  return new Map(keys.map((k, i) => [String(k), values[i]]));
}
export async function writeCache(entries: { hash: string; definition: Definition }[]) {
  const database = await db(); const tx = database.transaction('content', 'readwrite');
  for (const entry of entries) tx.objectStore('content').put(entry.definition, entry.hash);
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
}
