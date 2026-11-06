import { describe, expect, it } from 'vitest';
import oldSeeds from './fixtures/legacy-seeds.json';
import { samplePack, toCatalog, defaultDeck } from '../src/shared/sample';
import { validatePack } from '../src/shared/content';
import { upgradeLegacyStats } from '../src/shared/legacyStats';
import { createGame } from '../src/engine/game';
import { context, stat } from '../src/engine/helpers';
import { executeEffect } from '../src/engine/effects';
import type { CharacterDefinition, ContentPack } from '../src/shared/types';

describe('native built-in effects',()=>{
  it('ships deterministic native documents for every built-in and inline reserve',()=>{
    const pack=samplePack();expect(samplePack()).toEqual(pack);expect(()=>validatePack(pack)).not.toThrow();
    for(const d of pack.definitions.flatMap(d=>[d,...(d.kind==='card'?d.inlineReserves??[]:[])])){
      expect(d.effectGraph?.version).toBe(2);expect(d.effectGraph?.graphs.flatMap(g=>g.nodes).some(n=>n.type.startsWith('legacy:'))).toBe(false);
      expect(d.scripts.every(s=>s.body.every(n=>n.op==='graph'))).toBe(true);expect(d.passive).toBeUndefined();
    }
  });
  it.each(['seed-rest','seed-pocket','seed-brave','seed-trip','seed-together','seed-hyper'])('preserves %s game state, events and choice replay',id=>{
    const run=(pack:ContentPack)=>{
      const catalog=toCatalog(pack),state=createGame(catalog,'seed-orbit',[{id:'u0',name:'玩家',characterId:'seed-wanderer',deck:defaultDeck(catalog),cpu:false}],42);
      state.players.forEach(p=>{p.hp=2;});
      const activation={sourceId:id,hook:'onPlay' as const,context:context(state,'u0',state.players[1].id)};
      const waiting=executeEffect(state,activation);
      const result=waiting.trace.waiting?executeEffect(state,activation,[waiting.state.pending!.options[1].value]):waiting;
      expect(result.trace.error).toBeUndefined();
      if(waiting.trace.waiting)expect(waiting.state.players).toEqual(state.players);
      return {result,options:waiting.state.pending?.options.map(o=>o.label),waiting:waiting.trace.waiting};
    };
    // 旧内置作品先按载入规则升级（eva→evd、补默认手牌上限），再与当前内置内容对比。
    const old=run(upgradeLegacyStats(oldSeeds as ContentPack)),native=run(samplePack());
    expect(native.waiting).toBe(old.waiting);expect(native.options).toEqual(old.options);
    expect(native.result.state.players).toEqual(old.result.state.players);expect(native.result.state.reserves).toEqual(old.result.state.reserves);expect(native.result.state.events).toEqual(old.result.state.events);expect(native.result.state.rng).toBe(old.result.state.rng);
    if(id==='seed-brave')expect(stat(native.result.state,'u0','atk')).toBe(stat(old.result.state,'u0','atk'));
  });
  it('upgrades legacy built-ins to the unified evade name and the default hand cap',()=>{
    const upgraded=upgradeLegacyStats(oldSeeds as ContentPack);
    const characters=upgraded.definitions.filter(d=>d.kind==='character') as CharacterDefinition[];
    const current=toCatalog(samplePack()).characters;
    expect(characters.length).toBeGreaterThan(0);
    for(const character of characters){
      expect(character.handKeep).toBe(3);expect(Object.hasOwn(character,'eva')).toBe(false);
      expect(character.evd).toEqual(current[character.id]?.evd);
    }
  });
});
