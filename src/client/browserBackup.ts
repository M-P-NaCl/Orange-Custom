import { t } from '../shared/text';
export interface BrowserBackup {
  version: 1;
  local: Record<string, string>;
  databases: { name: string; rows: { key: string; value: unknown }[] }[];
}
const stores = [
  { name: 'orange-forge', store: 'content', keyPath: undefined },
  { name: 'orange-forge-drafts', store: 'drafts', keyPath: 'id' },
] as const;
export function retainedLocalSettings(local: Record<string, string>) {
  return Object.fromEntries(Object.entries(local).filter(([key]) => !key.startsWith('forge-photon-token:')));
}
function open(spec: typeof stores[number]): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{const request=indexedDB.open(spec.name,1);request.onupgradeneeded=()=>request.result.createObjectStore(spec.store,spec.keyPath?{keyPath:spec.keyPath}:undefined);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
}
export function validateBrowserBackup(value: unknown): BrowserBackup {
  const data=value as BrowserBackup;
  if(!data||data.version!==1||!data.local||typeof data.local!=='object'||Array.isArray(data.local)||Object.values(data.local).some(value=>typeof value!=='string')||!Array.isArray(data.databases)||data.databases.length!==stores.length)throw new Error(t('mobile.backup_invalid'));
  const names=new Set<string>();
  for(const database of data.databases){if(!stores.some(spec=>spec.name===database.name)||names.has(database.name)||!Array.isArray(database.rows)||database.rows.some(row=>!row||typeof row.key!=='string'||!Object.hasOwn(row,'value')))throw new Error(t('mobile.backup_invalid'));names.add(database.name);}
  return data;
}
export async function snapshotBrowser(): Promise<BrowserBackup> {
  const local=retainedLocalSettings(Object.fromEntries(Array.from({length:localStorage.length},(_,index)=>localStorage.key(index)!).map(key=>[key,localStorage.getItem(key)!])));
  const databases=await Promise.all(stores.map(async spec=>{
    const db=await open(spec);
    try{return await new Promise<BrowserBackup['databases'][number]>((resolve,reject)=>{
      const transaction=db.transaction(spec.store),store=transaction.objectStore(spec.store),keys=store.getAllKeys(),values=store.getAll();
      transaction.oncomplete=()=>resolve({name:spec.name,rows:keys.result.map((key,index)=>({key:String(key),value:values.result[index]}))});transaction.onerror=()=>reject(transaction.error);
    });}finally{db.close();}
  }));
  return {version:1,local,databases};
}
export async function restoreBrowser(value: BrowserBackup) {
  const data=validateBrowserBackup(value);
  for(const spec of stores){const db=await open(spec);try{await new Promise<void>((resolve,reject)=>{const transaction=db.transaction(spec.store,'readwrite'),store=transaction.objectStore(spec.store);store.clear();for(const row of data.databases.find(database=>database.name===spec.name)!.rows){if(spec.keyPath)store.put(row.value);else store.put(row.value,row.key);}transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});}finally{db.close();}}
  localStorage.clear();for(const [key,value] of Object.entries(retainedLocalSettings(data.local)))localStorage.setItem(key,value);
}
