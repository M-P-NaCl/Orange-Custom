import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import WebSocket from 'ws';
import { cache } from './common.mjs';

const until=async(check,label,timeout=45000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(check())return;await new Promise(done=>setTimeout(done,100));}throw new Error('Network timeout: '+label);};
function view(channel){return channel.messages.filter(message=>message.type==='room').at(-1)?.room;}
function welcome(channel){return channel.messages.find(message=>message.type==='welcome');}
async function wire(address,origin){const socket=new WebSocket(address,{origin});await new Promise((done,reject)=>{socket.once('open',done);socket.once('error',reject);});const messages=[];socket.on('message',bytes=>messages.push(JSON.parse(bytes.toString())));return {socket,messages,input:value=>socket.send(JSON.stringify(value))};}
export async function verifyNetworking({origin,roomOrigin,page,build}) {
  globalThis.__BUILD_ID__=build;
  const [{toCatalog,defaultDeck},{PROTOCOL_VERSION,RULE_VERSION},{startGameService}]=await Promise.all([import('../../src/shared/sample.ts'),import('../../src/shared/types.ts'),import('../../server/service.ts')]);
  const config=await fetch(origin+'/api/config').then(response=>response.json());
  const post=async(path,value)=>{const response=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-Forge-Key':config.hostKey},body:JSON.stringify(value)});assert.ok(response.ok,await response.clone().text());return response.json();};
  const hello=name=>({type:'hello',name,build,protocol:PROTOCOL_VERSION,rules:RULE_VERSION});
  const pack=await fetch(origin+'/api/library').then(response=>response.json()),catalog=toCatalog(pack);
  const connections=[];let windows;
  try {
    await post('/api/host',{});
    const host=await wire(origin.replace('http','ws')+'/room','http://127.0.0.1:24566');connections.push(host);
    host.input({...hello('android-lan-host'),hostKey:config.hostKey});await until(()=>welcome(host),'LAN host hello');host.input({type:'create',name:'Android LAN smoke'});await until(()=>view(host),'LAN create');
    const visitor=await wire(roomOrigin.replace('http','ws')+'/guest-room',roomOrigin);connections.push(visitor);visitor.input(hello('windows-guest'));await until(()=>welcome(visitor),'Windows guest hello');visitor.input({type:'join',roomId:view(host).id});await until(()=>view(visitor)?.seats.length===2,'LAN guest joins Android');
    for(const channel of [host,visitor])channel.input({type:'configure',characterId:'seed-wanderer',deck:defaultDeck(catalog),ready:true});
    await until(()=>view(host).seats.every(seat=>seat.ready),'LAN decks');host.input({type:'start'});await until(()=>view(visitor)?.game,'LAN match');
    assert.ok(view(visitor).game.players.filter(player=>player.id!==view(visitor).game.you).every(player=>player.hand.length===0));
    host.socket.close();visitor.socket.close();
    // A Windows-hosted listener must also accept the Android WebView as a player.
    const data=mkdtempSync(join(cache,'windows-host-'));windows=await startGameService({dataDir:data,localPort:0,roomPort:0});
    const pcOrigin=`http://127.0.0.1:${windows.localPort}`,pcConfig=await fetch(pcOrigin+'/api/config').then(response=>response.json());
    assert.equal(pcConfig.build,build,'Windows peer must use the same build identity');
    const pcPack=await fetch(pcOrigin+'/api/library').then(response=>response.json());
    const pc=await wire(pcOrigin.replace('http','ws')+'/room',pcOrigin);connections.push(pc);pc.input({...hello('windows-host'),hostKey:pcConfig.hostKey});await until(()=>welcome(pc),'Windows hello');pc.input({type:'create',name:'Windows LAN smoke'});await until(()=>view(pc),'Windows create');
    await fetch(pcOrigin+'/api/host',{method:'POST',headers:{'X-Forge-Key':pcConfig.hostKey}});
    const nativePlayer=await page.evaluate(async({port,roomId,hello,deck})=>new Promise((done,reject)=>{
      const ws=new WebSocket(`ws://10.0.2.2:${port}/room`);const deadline=setTimeout(()=>{ws.close();reject(new Error('Android LAN peer timeout'));},15000);
      ws.onopen=()=>ws.send(JSON.stringify(hello));ws.onerror=()=>reject(new Error('Android LAN socket failed'));
      ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.type==='error'){clearTimeout(deadline);ws.close();reject(new Error(message.message));return;}if(message.type==='welcome'){ws.send(JSON.stringify({type:'catalog',hashes:[]}));ws.send(JSON.stringify({type:'join',roomId}));ws.send(JSON.stringify({type:'configure',characterId:'seed-wanderer',deck,ready:true}));}
        if(message.type==='room'&&message.room.seats.length===2&&message.room.seats.some(seat=>seat.ready)){clearTimeout(deadline);ws.close();done(message.room.seats.length);}};
    }),{port:windows.roomPort,roomId:view(pc).id,hello:hello('android-lan-player'),deck:defaultDeck(toCatalog(pcPack))});
    assert.equal(nativePlayer,2);
  } finally {for(const channel of connections)channel.socket.terminate();await windows?.stop();}
}
