import { useState } from 'react';
import { unzipSync } from 'fflate';
import { isAndroidApp, nativeBackup, stageNativeRestore, commitNativeRestore } from '../client/platform';
import { snapshotBrowser, restoreBrowser, validateBrowserBackup } from '../client/browserBackup';
import { APP_VERSION, PROTOCOL_VERSION, RULE_VERSION } from '../shared/types';
import { validatePack } from '../shared/content';
import { t } from '../shared/text';
export function DataBackup() {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  if(!isAndroidApp())return null;
  async function backup(){setBusy(true);setMessage('');try{const data=await snapshotBrowser();if(await nativeBackup(new TextEncoder().encode(JSON.stringify(data)),PROTOCOL_VERSION,RULE_VERSION))setMessage(t('mobile.backup_saved'));}catch(error){setMessage((error as Error).message);}finally{setBusy(false);}}
  async function restore(file:File){
    setBusy(true);setMessage('');let previous:Awaited<ReturnType<typeof snapshotBrowser>>|undefined;
    try{
      if(file.size>256*1024*1024)throw new Error(t('mobile.backup_invalid'));
      const bytes=new Uint8Array(await file.arrayBuffer());let total=0;
      const archive=unzipSync(bytes,{filter:entry=>{total+=entry.originalSize;if(total>256*1024*1024)throw new Error(t('mobile.backup_invalid'));return ['manifest.json','browser.json','library.json','rooms.json'].includes(entry.name);}});
      const manifest=JSON.parse(new TextDecoder().decode(archive['manifest.json']));
      if(manifest.format!=='orange-custom-backup'||manifest.version!==1||manifest.protocol!==PROTOCOL_VERSION||manifest.rules!==RULE_VERSION)throw new Error(t('mobile.backup_invalid'));
      if(archive['library.json'])validatePack(JSON.parse(new TextDecoder().decode(archive['library.json'])),true);
      const rooms=JSON.parse(new TextDecoder().decode(archive['rooms.json']));if(rooms.version!==APP_VERSION||rooms.rules!==RULE_VERSION||!Array.isArray(rooms.rooms)||!Array.isArray(rooms.sessions))throw new Error(t('mobile.backup_invalid'));
      const browser=validateBrowserBackup(JSON.parse(new TextDecoder().decode(archive['browser.json'])));
      if(!confirm(t('mobile.restore_confirm')))return;
      const token=await stageNativeRestore(bytes,PROTOCOL_VERSION,RULE_VERSION);previous=await snapshotBrowser();await restoreBrowser(browser);await commitNativeRestore(token);setMessage(t('mobile.restore_restarting'));
    }catch(error){if(previous)await restoreBrowser(previous).catch(()=>{});setMessage((error as Error).message);}finally{setBusy(false);}
  }
  return <section className="panel settings-section"><h2>{t('mobile.backup_title')}</h2><p>{t('mobile.backup_hint')}</p><div className="inline-actions"><button className="button secondary" disabled={busy} onClick={()=>void backup()}>{t('mobile.backup_export')}</button><label className="button secondary">{t('mobile.backup_import')}<input type="file" accept=".ojbackup,application/zip" hidden disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void restore(file);}}/></label></div>{message&&<p role="status">{message}</p>}</section>;
}
