import { describe, expect, it } from 'vitest';
import { createGame, applyCommand, advance, getPlayerView } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { damageHp, context, stat } from '../src/engine/helpers';
import { chapterEvents } from '../src/engine/fields';
import { defaultDeck, literal, samplePack, self, toCatalog } from '../src/shared/sample';
import type { GameState, Statement } from '../src/shared/types';

function game(){const c=toCatalog(samplePack());return createGame(c,'seed-orbit',Array.from({length:4},(_,i)=>({id:`u${i}`,name:`旅人${i}`,characterId:'seed-wanderer',deck:defaultDeck(c)})),99);}
function choose(s:GameState,value:string){return applyCommand(s,s.pending!.actor,{id:'test',choiceId:s.pending!.id,value});}
function withScript(s:GameState,body:Statement[]){s.catalog.cards['custom']={...s.catalog.cards['seed-pocket'],id:'custom',scripts:[{event:'onPlay',body}]};return{sourceId:'custom',hook:'onPlay' as const,context:context(s,'u0')};}
describe('modern mechanics and creative content',()=>{
  it('uses strict evade comparison and minimum defend damage',()=>{
    for(const mode of ['def','eva']){
      let s=game();s.battle={attacker:'u0',defender:'u1',choices:{},revealed:true,strike:1,currentAttacker:'u0',currentDefender:'u1',attackRoll:1};s.tasks=[];s.pending={id:'defense',actor:'u1',kind:'defense',label:'选择',options:[{value:mode,label:mode}]};
      if(mode==='eva')s.catalog.characters['seed-wanderer'].eva=-100;
      s=choose(s,mode);expect(s.players[1].hp).toBe(4);expect(s.battle).toBeUndefined();
    }
  });
  it('caps positive battle attributes at nine',()=>{const s=game();s.catalog.characters['seed-wanderer'].atk=50;expect(stat(s,'u0','atk')).toBe(9);});
  it('awards all wild stars and doubles wild wins on a double encounter',()=>{const s=game();const n=s.npcs.find(n=>!n.boss)!;n.stars=17;s.battle={attacker:'u0',defender:n.id,choices:{},revealed:true,strike:0,bonusWin:true};damageHp(s,n.id,99,'u0',[],true);expect(s.players[0].stars).toBe(18);expect(s.players[0].wins).toBe(2);});
  it('sets traps without executing their damage until landing',()=>{
    let s=game();s.players[0].stars=20;s.players[0].hand=[{uid:'trip',definitionId:'seed-trip'}];s.pending!.options.push({value:'trip',label:'放陷阱'});s=choose(s,'trip');expect(s.players[0].hp).toBe(5);expect(s.traps).toHaveLength(1);expect(s.players[0].stars).toBe(15);
    const placement = getPlayerView(s, 'u1').events.at(-1)!;
    expect(placement.text).toContain('放置陷阱');
    expect(placement.text).not.toContain(s.catalog.cards['seed-trip'].name);
    expect(placement.sourceId).toBeUndefined();
    s.pending=undefined;s.tasks=[{type:'land'}];s=advance(s);expect(s.traps).toHaveLength(0);expect(s.players[0].hp).toBe(4); // trap -2, home +1
  });
  it('skips the original panel when a trap forcibly relocates its victim',()=>{
    let s=game();const panel=s.catalog.maps[s.mapId].panels.find(p=>p.type==='bonus')!;s.players[0].position=panel.id;s.players[0].home='p12';s.players[0].stars=0;
    s.catalog.cards['teleport']={...s.catalog.cards['seed-trip'],id:'teleport',scripts:[{event:'onPlay',body:[{op:'move',target:{op:'context',key:'target'},panel:literal('p2')}]}]};s.traps=[{owner:'u1',panel:panel.id,hidden:true,card:{uid:'t',definitionId:'teleport'}}];s.pending=undefined;s.tasks=[{type:'land'}];s=advance(s);expect(s.players[0].position).toBe('p2');expect(s.players[0].stars).toBe(0);
  });
  it('banner effects persist on the board and stop after another player lands',()=>{
    let s=game();s.catalog.cards['banner']={...s.catalog.cards['seed-pocket'],id:'banner',cardType:'banner',scripts:[{event:'turnStart',body:[{op:'change',target:self,stat:'stars',amount:literal(2)}]}]};s.players[0].hand=[{uid:'flag',definitionId:'banner'}];s.pending!.options.push({value:'flag',label:'放旗帜'});s=choose(s,'flag');expect(s.banners).toHaveLength(1);
    s=executeEffect(s,{sourceId:'__hook',hook:'turnStart',context:context(s,'u1')}).state;expect(s.players[0].stars).toBe(3);
    s.turn=1;s.players[1].position=s.banners[0].panel;s.pending=undefined;s.tasks=[{type:'land'}];s=advance(s);expect(s.banners).toHaveLength(0);expect(s.discard.some(c=>c.definitionId==='banner')).toBe(true);
  });
  it('memory remains isolated by content and owner across activations',()=>{
    const s=game();const act=withScript(s,[{op:'remember',name:'计数',value:{op:'binary',operator:'+',left:{op:'memory',name:'计数'},right:literal(1)}}]);let a=executeEffect(s,act).state;a=executeEffect(a,act).state;const b=executeEffect(a,{...act,context:context(a,'u1')}).state;expect(b.memory['custom:u0']['计数']).toBe(2);expect(b.memory['custom:u1']['计数']).toBe(1);expect(getPlayerView(b,'u0')).not.toHaveProperty('memory');
  });
  it('numeric choices keep their type and can be used in arithmetic',()=>{const s=game();const act=withScript(s,[{op:'choose',options:{op:'list',items:[literal(2),literal(5)]},name:'数值',label:'请选择数值'},{op:'change',target:self,stat:'stars',amount:{op:'variable',name:'数值'}}]);const r=executeEffect(s,act,['5']);expect(r.trace.error).toBeUndefined();expect(r.state.players[0].stars).toBe(6);});
  it('enforces the operation budget across separate engine hook activations',()=>{const s=game();s.chainSteps=9999;const act=withScript(s,[{op:'change',target:self,stat:'stars',amount:literal(5)}]);const r=executeEffect(s,act);expect(r.trace.error).toContain('10000');expect(r.state.players[0].stars).toBe(1);});
  it('air raid precedes regeneration regardless of map author ordering',()=>{const s=game();s.catalog.maps[s.mapId].events=['regeneration','airRaid'];s.chapter=5;s.players[0].hp=1;chapterEvents(s);expect(s.players[0].ko).toBe(true);expect(s.players[0].hp).toBe(0);});
  it('freezes a third of panels while preserving homes and expires next chapter',()=>{const s=game();s.catalog.maps[s.mapId].events=['freeze'];s.chapter=5;chapterEvents(s);expect(Object.values(s.chapterOverrides).filter(v=>v==='ice')).toHaveLength(16);for(const p of s.players)expect(s.chapterOverrides[p.home]).toBeUndefined();s.chapter=6;chapterEvents(s);expect(s.chapterOverrides).toEqual({});});
  it('sprint activates every sixth chapter and home roulette every ninth',()=>{const s=game();s.catalog.maps[s.mapId].events=['sprint','homeRoulette'];s.chapter=5;chapterEvents(s);expect(s.activeFieldEvents).toEqual([]);s.chapter=6;chapterEvents(s);expect(s.activeFieldEvents).toEqual(['sprint']);s.chapter=9;chapterEvents(s);expect(s.activeFieldEvents).toEqual(['homeRoulette']);});
  it('conceals even the owner card definitions during confusion',()=>{const s=game();s.catalog.maps[s.mapId].events=['confusion'];s.chapter=7;chapterEvents(s);const view=getPlayerView(s,'u0');expect(view.players[0].hand.every(c=>c.definitionId==='__hidden')).toBe(true);expect(s.players[0].hand.every(c=>c.definitionId!=='__hidden')).toBe(true);});
  it('requires same-group warp nodes and retains movement after teleport',()=>{
    let s=game();const panels=s.catalog.maps[s.mapId].panels;panels.find(p=>p.id==='p1')!.type='warpNode';panels.find(p=>p.id==='p10')!.type='warpNode';panels.find(p=>p.id==='p20')!.type='warpNode';panels.find(p=>p.id==='p20')!.warpGroup=1;s.players[0].position='p1';s.movement=3;s.pending=undefined;s.tasks=[{type:'arrive'}];s=advance(s);expect(s.pending?.kind).toBe('warpNode');expect(s.pending?.options.map(o=>o.value)).toEqual(['p1','p10']);expect(s.movement).toBe(3);s=choose(s,'p10');expect(s.players[0].position).not.toBe('p1');
  });
});
