import { afterEach, expect, test } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { startGameService, type GameService } from '../server/service';
const running: GameService[] = [];
afterEach(async () => { await Promise.all(running.splice(0).map(service => service.stop())); });
function directory() { mkdirSync('.cache', { recursive: true }); return mkdtempSync(resolve('.cache/service-test-')); }

test('shared Android host preserves management boundaries and persists local content across restart', async () => {
  const dataDir = directory(), clientDir = directory(); writeFileSync(join(clientDir,'index.html'), '<title>isolated-client</title>');
  const service = await startGameService({ dataDir, clientDir, localPort: 0, platform: 'android' }); running.push(service);
  const origin = `http://127.0.0.1:${service.localPort}`;
  const config = await fetch(origin+'/api/config').then(response => response.json()); expect(config.platform).toBe('android');
  expect(await fetch(origin).then(response=>response.text())).toContain('isolated-client');
  expect((await fetch(origin+'/api/library',{method:'POST',body:'{}'})).status).toBe(403);
  expect((await fetch(origin+'/api/checkpoint',{method:'POST'})).status).toBe(403);
  expect((await fetch(origin+'/api/checkpoint',{method:'POST',headers:{'X-Forge-Key':config.hostKey}})).status).toBe(200);
  expect((await fetch(origin+'/api/library',{headers:{Origin:'https://unrelated.invalid'}})).status).toBe(403);
  const pack = await fetch(origin+'/api/library').then(response => response.json());
  const card = structuredClone(pack.definitions.find((definition: {kind:string}) => definition.kind==='card')); card.id='android-persist'; card.name='Android persistence';
  expect((await fetch(origin+'/api/library',{method:'POST',headers:{'X-Forge-Key':config.hostKey,'Content-Type':'application/json'},body:JSON.stringify({format:'orange-forge',version:5,name:'test',definitions:[card]})})).status).toBe(200);
  await service.stop(); await service.stop();
  const resumed = await startGameService({ dataDir, clientDir, localPort: 0, platform:'android' }); running.push(resumed);
  const library = await fetch(`http://127.0.0.1:${resumed.localPort}/api/library`).then(response=>response.json()); expect(library.definitions.some((definition:{id:string})=>definition.id===card.id)).toBe(true);
});

test('busy ports fail without killing or replacing the original service', async () => {
  const first=await startGameService({dataDir:directory(),localPort:0}); running.push(first);
  await expect(startGameService({dataDir:directory(),localPort:first.localPort,platform:'android'})).rejects.toMatchObject({code:'EADDRINUSE'});
  expect((await fetch(`http://127.0.0.1:${first.localPort}/api/config`)).ok).toBe(true);
});
