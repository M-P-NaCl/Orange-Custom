import { t } from '../shared/text';

interface NativePort { postMessage(value: string): void; onmessage?: (event: { data: string }) => void }
declare global { interface Window { OrangeNative?: NativePort } }
const pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
let sequence = 0;
export const isAndroidApp = () => typeof window !== 'undefined' && !!window.OrangeNative;
function request<T>(op: string, args: unknown): Promise<T> {
  const port = window.OrangeNative;
  if (!port) return Promise.reject(new Error(t('mobile.bridge_missing')));
  port.onmessage = event => {
    let message: { id: string; value: T; error?: string };
    try { message = JSON.parse(event.data); } catch { return; }
    const call = pending.get(message.id); if (!call) return;
    clearTimeout(call.timer); pending.delete(message.id);
    if (message.error) call.reject(new Error(message.error)); else call.resolve(message.value);
  };
  return new Promise<T>((resolve, reject) => {
    const id = String(++sequence);
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(t('mobile.operation_timeout'))); }, 300_000);
    pending.set(id, { resolve: value => resolve(value as T), reject, timer });
    try { port.postMessage(JSON.stringify({ id, op, args })); } catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}
/** Explicit byte transfer avoids unreliable blob URL downloads in Android WebView. */
export async function saveFile(bytes: Uint8Array, name: string, mime = 'application/octet-stream'): Promise<boolean> {
  if (!isAndroidApp()) {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
  }
  const token = await request<string>('begin', { name, mime, size: bytes.length });
  try {
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      let binary = ''; for (const byte of bytes.subarray(offset, offset + 32768)) binary += String.fromCharCode(byte);
      await request('chunk', { token, data: btoa(binary) });
    }
    return await request<boolean>('finish', { token });
  } catch (error) { void request('abort', { token }).catch(() => {}); throw error; }
}
export function reportPlatformError(error: unknown) {
  window.dispatchEvent(new CustomEvent('forge-platform-error', { detail: error instanceof Error ? error.message : String(error) }));
}
export function downloadFile(bytes: Uint8Array, name: string, mime?: string) { void saveFile(bytes, name, mime).catch(reportPlatformError); }
export async function writeClipboard(text: string) {
  if (isAndroidApp()) await request('clipboard', { text }); else await navigator.clipboard.writeText(text);
}
async function uploadBackup(bytes:Uint8Array) {
  const token=await request<string>('begin',{name:'backup.ojbackup',mime:'application/zip',size:bytes.length});
  try{for(let offset=0;offset<bytes.length;offset+=32768){let binary='';for(const byte of bytes.subarray(offset,offset+32768))binary+=String.fromCharCode(byte);await request('chunk',{token,data:btoa(binary)});}return token;}
  catch(error){void request('abort',{token}).catch(()=>{});throw error;}
}
export async function nativeBackup(browser:Uint8Array,protocol:number,rules:string){const token=await uploadBackup(browser);return request<boolean>('backup',{token,protocol,rules});}
export async function stageNativeRestore(bytes:Uint8Array,protocol:number,rules:string){const token=await uploadBackup(bytes);return request<string>('stage-restore',{token,protocol,rules});}
export async function commitNativeRestore(token:string){return request<boolean>('restore',{token});}
