import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import WebSocket from 'ws';
import { cache } from './common.mjs';

const until=async(check,label,timeout=45000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(check())return;await new Promise(done=>setTimeout(done,100));}throw new Error('Network timeout: '+label);};
function view(channel){return channel.messages.filter(message=>message.type==='room').at(-1)?.room;}
function welcome(channel){return channel.messages.find(message=>message.type==='welcome');}
async function wire(address,origin){const socket=new WebSocket(address,{origin});await new Promise((done,reject)=>{socket.once('open',done);socket.once('error',reject);});const messages=[];socket.on('message',bytes=>messages.push(JSON.parse(bytes.toString())));return {socket,messages,input:value=>socket.send(JSON.stringify(value))};}
class Harness extends EventEmitter {readyState=1;messages=[];pause(){}resume(){}send(value){this.messages.push(JSON.parse(value));}input(value){this.emit('message',Buffer.from(JSON.stringify(value)));}close(){this.readyState=3;this.emit('close');}}
export async function verifyNetworking({origin,roomOrigin,page,build}) {
  globalThis.__BUILD_ID__=build;
  const [{RoomManager},{PhotonService},{toCatalog,defaultDeck},{PROTOCOL_VERSION,RULE_VERSION,CONTENT_VERSION},{startGameService}]=await Promise.all([import('../../server/rooms.ts'),import('../../server/photon.ts'),import('../../src/shared/sample.ts'),import('../../src/shared/types.ts'),import('../../server/service.ts')]);
  const config=await fetch(origin+'/api/config').then(response=>response.json());
  const post=async(path,value)=>{const response=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-Forge-Key':config.hostKey},body:JSON.stringify(value)});assert.ok(response.ok,await response.clone().text());return response.json();};
  const hello=name=>({type:'hello',name,build,protocol:PROTOCOL_VERSION,rules:RULE_VERSION});
  const pack=await fetch(origin+'/api/library').then(response=>response.json()),catalog=toCatalog(pack);
  const connections=[];let peer,windows;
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
    const photon=await fetch(origin+'/api/photon').then(response=>response.json());
    const cloud=await wire(origin.replace('http','ws')+'/photon-room?mode=host&region=hk','http://127.0.0.1:24566');connections.push(cloud);cloud.input(hello('android-cloud-host'));
    await until(()=>welcome(cloud),'Android Photon WASM/TLS hello',60000);cloud.input({type:'create',name:'Android Photon smoke'});await until(()=>view(cloud),'Android cloud room');
    const cloudState=await fetch(origin+'/api/photon').then(response=>response.json()),code=cloudState.invite;assert.ok(code);
    const directory=mkdtempSync(join(cache,'cloud-peer-'));peer=new PhotonService(new RoomManager(directory));
    await peer.control({action:'config',config:{enabled:true,appId:photon.config.appId,region:'hk'}});const guest=new Harness();
    await peer.attach(guest,{mode:'join',region:'hk',code});guest.input(hello('windows-cloud-guest'));await until(()=>welcome(guest),'Windows Photon hello');guest.input({type:'join',roomId:code});await until(()=>view(guest)?.seats.length===2,'cloud cross-platform join');
    const pixel=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
    const artwork=Buffer.alloc(74000);pixel.copy(artwork);artwork.writeUInt32LE(artwork.length-8,4);artwork.write('JUNK',pixel.length);artwork.writeUInt32LE(artwork.length-pixel.length-8,pixel.length+4);
    const card={...structuredClone(catalog.cards['seed-pocket']),id:'android-network-card',name:'Android cloud content',image:'data:image/webp;base64,'+artwork.toString('base64')};
    guest.input({type:'propose',ids:[card.id],pack:{format:'orange-forge',version:CONTENT_VERSION,name:'smoke',definitions:[card]}});await until(()=>view(cloud)?.proposals?.length,'cloud proposal');
    cloud.input({type:'proposeRespond',proposalId:view(cloud).proposals[0].id,accept:true,target:'room',items:[card.id]});await until(()=>guest.messages.some(message=>message.type==='content'&&message.entries.some(entry=>entry.definition.id===card.id)),'cloud content round trip');
    for(const channel of [cloud,guest])channel.input({type:'configure',characterId:'seed-wanderer',deck:defaultDeck(catalog),ready:true});await until(()=>view(cloud).seats.every(seat=>seat.ready),'cloud ready');cloud.input({type:'start'});await until(()=>view(guest)?.game,'cloud start');
    assert.ok(view(guest).game.players.filter(player=>player.id!==view(guest).game.you).every(player=>player.hand.length===0));
    const token=welcome(guest).token,id=welcome(guest).playerId;guest.close();const resumed=new Harness();await peer.attach(resumed,{mode:'join',region:'hk',code});resumed.input({...hello('windows-cloud-guest'),token});await until(()=>welcome(resumed),'cloud reconnect');assert.equal(welcome(resumed).playerId,id);
    cloud.socket.terminate();await post('/api/photon',{action:'disconnect'});peer.stop();
    peer=new PhotonService(new RoomManager(mkdtempSync(join(cache,'cloud-host-'))));await peer.control({action:'config',config:{enabled:true,appId:photon.config.appId,region:'hk'}});
    const pcCloud=new Harness();await peer.attach(pcCloud,{mode:'host',region:'hk'});pcCloud.input(hello('windows-cloud-host'));await until(()=>welcome(pcCloud),'Windows cloud host');pcCloud.input({type:'create',name:'Windows hosted Android smoke'});await until(()=>view(pcCloud),'Windows cloud room');
    const reverseCode=peer.state().invite;
    const nativeCloud=await wire(origin.replace('http','ws')+'/photon-room?mode=join&region=hk&code='+encodeURIComponent(reverseCode),'http://127.0.0.1:24566');connections.push(nativeCloud);nativeCloud.input(hello('android-cloud-player'));await until(()=>welcome(nativeCloud),'Android joins Windows Photon host');nativeCloud.input({type:'join',roomId:reverseCode});await until(()=>view(nativeCloud)?.seats.length===2,'reverse cloud room view');
  } finally {for(const channel of connections)channel.socket.terminate();peer?.stop();await windows?.stop();await post('/api/photon',{action:'disconnect'});}
}
