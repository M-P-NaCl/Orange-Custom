import type { Definition } from '../shared/types';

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
