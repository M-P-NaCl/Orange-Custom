import { afterEach, expect, test, vi } from 'vitest';
import { saveFile, writeClipboard } from '../src/client/platform';
afterEach(()=>vi.unstubAllGlobals());
function bridge(failChunk=false,cancel=false){
  const chunks: Uint8Array[]=[],operations:string[]=[];
  const port:{postMessage(value:string):void;onmessage?:(event:{data:string})=>void}={postMessage(raw){const message=JSON.parse(raw);operations.push(message.op);if(message.op==='chunk')chunks.push(Buffer.from(message.args.data,'base64'));queueMicrotask(()=>port.onmessage?.({data:JSON.stringify({id:message.id,value:message.op==='begin'?'token':message.op==='finish'?!cancel:true,...failChunk&&message.op==='chunk'?{error:'storage failure'}:{}})}));}};
  vi.stubGlobal('window',{OrangeNative:port});return {chunks,operations};
}
test('Android byte transfer preserves binary and Unicode exports across native messages',async()=>{
  const fixture=bridge(),bytes=new TextEncoder().encode('Orange 橙子\u0000🌻'.repeat(15000));
  expect(await saveFile(bytes,'作品.ojpack','application/zip')).toBe(true);
  expect(new Uint8Array(Buffer.concat(fixture.chunks))).toEqual(bytes);
  expect(fixture.operations.at(-1)).toBe('finish');
  await writeClipboard('OC1:hk:clipboard');expect(fixture.operations.at(-1)).toBe('clipboard');
});
test('cancelled native exports do not report that a file was saved',async()=>{bridge(false,true);expect(await saveFile(new Uint8Array([1]),'cancel.ojpack')).toBe(false);});
test('native transfer failure rejects and releases the unfinished file',async()=>{
  const fixture=bridge(true);await expect(saveFile(new Uint8Array([1,2,3]),'failure.ojpack')).rejects.toThrow('storage failure');
  await vi.waitFor(()=>expect(fixture.operations).toContain('abort'));
});
