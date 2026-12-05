import { expect, test } from 'vitest';
import { retainedLocalSettings, validateBrowserBackup } from '../src/client/browserBackup';

test('retired cloud seat credentials stay out of new and restored browser backups', () => {
  expect(retainedLocalSettings({ 'forge-photon-token:old-app:hk:host': 'secret', 'forge-token:ws://127.0.0.1:24566/room': 'lan-seat', 'forge-author-name': '作者' })).toEqual({
    'forge-token:ws://127.0.0.1:24566/room': 'lan-seat',
    'forge-author-name': '作者',
  });
});
test('browser backups preserve settings, cache keys and independent graph drafts',()=>{
  const data={version:1,local:{'forge-author-name':'作者🌻'},databases:[{name:'orange-forge',rows:[{key:'hash',value:{id:'card'}}]},{name:'orange-forge-drafts',rows:[{key:'draft',value:{id:'draft',updated:42,definition:{name:'草稿'}}}]}]};
  expect(validateBrowserBackup(data)).toEqual(data);
});
test('foreign, duplicate or malformed backup databases are rejected before any storage write',()=>{
  const valid={version:1,local:{},databases:[{name:'orange-forge',rows:[]},{name:'orange-forge-drafts',rows:[]}]};
  for(const data of [null,{...valid,version:2},{...valid,local:{key:123}},{...valid,databases:[{name:'other',rows:[]},valid.databases[1]]},{...valid,databases:[valid.databases[0],valid.databases[0]]},{...valid,databases:[{name:'orange-forge',rows:[{key:'missing-value'}]},valid.databases[1]]}])expect(()=>validateBrowserBackup(data)).toThrow();
});
