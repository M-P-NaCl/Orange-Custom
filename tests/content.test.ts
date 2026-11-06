import { describe, expect, it } from 'vitest';
import { encodePack, decodePack, validatePack, mergePack, contentHash, upgradePackGraphs } from '../src/shared/content';
import { samplePack, toCatalog } from '../src/shared/sample';
import type { MapDefinition } from '../src/shared/types';

describe('portable, validated content',()=>{
  it('round trips the entire editable sample as a small compressed v2 pack',()=>{const pack=upgradePackGraphs(samplePack());const encoded=encodePack(pack);expect(encoded.length).toBeLessThan(16000);expect(decodePack(encoded)).toEqual(pack);});
  it('hashes content independently of object key order and changes with its scripts',async()=>{const a=samplePack().definitions[0];const b=Object.fromEntries(Object.entries(a).reverse()) as typeof a;expect(await contentHash(a)).toBe(await contentHash(b));b.name+='!';expect(await contentHash(a)).not.toBe(await contentHash(b));});
  it('rejects missing routes, isolated spawns and duplicate IDs',()=>{
    const pack=samplePack();const map=pack.definitions.find(d=>d.kind==='map') as MapDefinition;map.panels[0].exits=['missing'];expect(()=>validatePack(pack)).toThrow(/路线/);
    map.panels[0].exits=['p0'];expect(()=>validatePack(pack)).toThrow(/无法到达/);
    map.panels[0].exits=['p1'];map.panels[1].id='p0';expect(()=>validatePack(pack)).toThrow(/重复/);
  });
  it('rejects arbitrary executable code, nonfinite stats, unknown operations and reserved keys',()=>{
    const pack=samplePack();const card=pack.definitions[0];delete card.effectGraph;card.scripts=[{event:'onPlay',body:[{op:'eval',code:'process.exit()'} as never]}];expect(()=>validatePack(pack)).toThrow();
    const bad=JSON.parse('{"__proto__":{"polluted":true}}');expect(()=>validatePack(bad)).toThrow(/无效字段/);expect(({} as Record<string,unknown>).polluted).toBeUndefined();
    const next=samplePack();(next.definitions[0] as unknown as {cost:number}).cost=Infinity;expect(()=>validatePack(next)).toThrow();
  });
  it('rejects references that cannot be resolved by the merged room content',()=>{const pack=samplePack();const character=pack.definitions.find(d=>d.kind==='character'&&d.role==='player')!;if(character.kind==='character')character.hyperId='missing';expect(()=>mergePack(toCatalog(samplePack()),pack)).toThrow(/Hyper 卡/);});
  it('rejects oversized archives and deep expression structures before interpreting',()=>{
    expect(()=>decodePack(new Uint8Array(8*1024*1024+1))).toThrow(/8 MiB/);
    const pack=samplePack();let nested:unknown={op:'literal',value:1};for(let i=0;i<70;i++)nested={op:'not',value:nested};pack.definitions[0].scripts=[{event:'onPlay',body:[{op:'set',name:'x',value:nested as never}]}];expect(()=>validatePack(pack)).toThrow(/过深/);
  });
  it('rejects image URL scripts and invalid or oversized WebP payloads',()=>{const pack=samplePack();pack.definitions[0].image='javascript:alert(1)';expect(()=>validatePack(pack)).toThrow(/WebP/);pack.definitions[0].image='data:image/webp;base64,AAAA';expect(()=>validatePack(pack)).toThrow(/WebP/);});
});
