import type { Definition } from '../shared/types';

let database: Promise<IDBDatabase> | undefined;
function db() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('orange-forge-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  return database;
}
export async function readGraphDraft(id: string): Promise<Definition | undefined> {
  const database = await db();
  return new Promise((resolve, reject) => { const request = database.transaction('drafts').objectStore('drafts').get(id); request.onsuccess = () => resolve(request.result?.definition); request.onerror = () => reject(request.error); });
}
export async function listGraphDrafts(): Promise<Definition[]> {
  const database = await db();
  return new Promise((resolve, reject) => { const request = database.transaction('drafts').objectStore('drafts').getAll(); request.onsuccess = () => resolve((request.result as { definition: Definition; updated: number }[]).sort((a, b) => b.updated - a.updated).map(v => v.definition)); request.onerror = () => reject(request.error); });
}
let writes = Promise.resolve();
export function writeGraphDraft(definition: Definition | undefined, id = definition?.id) {
  const snapshot = definition && structuredClone(definition);
  const operation = async () => {
    if (!id) return;
    const database = await db();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('drafts', 'readwrite'), store = transaction.objectStore('drafts');
      if (snapshot) store.put({ id, definition: snapshot, updated: Date.now() }); else store.delete(id);
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
  };
  writes = writes.catch(() => {}).then(operation); return writes;
}
