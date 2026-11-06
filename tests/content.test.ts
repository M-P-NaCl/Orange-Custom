import { describe, expect, it } from 'vitest';
import { encodePack, decodePack, validatePack, mergePack, contentHash, upgradePackGraphs } from '../src/shared/content';
import { upgradeLegacyStats } from '../src/shared/legacyStats';
import { authoredContentLinks, collectDefinitionReferences } from '../src/shared/contentLinks';
import { effectTextParts } from '../src/shared/effectText';
import { graphEffectText } from '../src/shared/graph/text';
import type { EffectGraphDocument } from '../src/shared/graph/types';
import { samplePack, toCatalog } from '../src/shared/sample';
import type { CharacterDefinition, Definition, MapDefinition } from '../src/shared/types';

describe('portable, validated content',()=>{
  it('upgrades the legacy evade spelling and the missing hand cap before validating',()=>{
    const pack=structuredClone(samplePack());
    const hero=pack.definitions.find(d=>d.kind==='character'&&d.role==='player')! as unknown as Record<string,unknown>;
    hero.eva=2; delete hero.evd; delete hero.handKeep;
    const validated=validatePack(pack);
    const upgraded=validated.definitions.find(d=>d.kind==='character'&&d.role==='player')! as CharacterDefinition;
    expect(upgraded.evd).toBe(2); expect(Object.hasOwn(upgraded,'eva')).toBe(false); expect(upgraded.handKeep).toBe(3);
  });
  it('renames eva in passive values, scripts, node configs and property ports, and only those places',()=>{
    const legacy={ kind:'character', id:'old', name:'旧角色', role:'player', eva:{ infinity:1 }, passive:{ eva:-1, atk:1 }, handKeep:4,
      passiveEffect:{ body:[{ op:'passiveModifier', stat:'eva', amount:{ op:'literal', value:1 } },{ op:'read', target:{ op:'context', key:'self' }, stat:'atk' }] },
      effectGraph:{ version:2, graphs:[{ id:'g', kind:'passive', nodes:[
        { id:'n1', type:'action:passiveModifier', position:{ x:0, y:0 }, config:{ stat:'eva' }, values:{} },
        { id:'n2', type:'properties', position:{ x:0, y:0 }, config:{}, values:{} },
        { id:'n3', type:'kit:sortProperty', position:{ x:0, y:0 }, config:{ object:'unit', property:'base_eva' }, values:{} },
        { id:'n4', type:'properties', position:{ x:0, y:0 }, config:{ recordId:'r' }, values:{ object:{ $record:'r', fields:{ eva:1 } } } },
      ], edges:[
        { id:'e1', source:'n2', sourcePort:'eva', target:'n1', targetPort:'amount', kind:'data' },
        { id:'e2', source:'n4', sourcePort:'eva', target:'n3', targetPort:'list', kind:'data' },
      ], inputs:[], outputs:[] }], variables:[{ id:'v', name:'eva', type:{ kind:'finite' }, scope:'local', default:0 }], records:[] },
    } as unknown as Definition;
    const upgraded=upgradeLegacyStats(legacy) as unknown as Record<string, any>;
    expect(upgraded.evd).toEqual({ infinity:1 }); expect(Object.hasOwn(upgraded,'eva')).toBe(false);
    expect(upgraded.passive).toEqual({ evd:-1, atk:1 }); expect(upgraded.handKeep).toBe(4);
    expect(upgraded.passiveEffect.body[0].stat).toBe('evd'); expect(upgraded.passiveEffect.body[1].stat).toBe('atk');
    const graph=upgraded.effectGraph.graphs[0];
    expect(graph.nodes[0].config.stat).toBe('evd'); expect(graph.nodes[2].config.property).toBe('base_evd');
    expect(graph.edges[0].sourcePort).toBe('evd');
    // 结构字段与变量名是作者的自定义标识，不参与属性名升级。
    expect(graph.edges[1].sourcePort).toBe('eva'); expect(graph.nodes[3].values.object.fields.eva).toBe(1);
    expect(upgraded.effectGraph.variables[0].name).toBe('eva');
  });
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
describe('content links into other definitions',()=>{
  it('parses reserve and card link markup without touching other brackets',()=>{
    const parts=authoredContentLinks('参阅[外部说明](reserve:link-external)与[目标卡](card:link-target)，[普通文字]保留。');
    expect(parts.filter(part=>typeof part!=='string')).toEqual([{label:'外部说明',reserveId:'link-external'},{label:'目标卡',cardId:'link-target'}]);
    expect(authoredContentLinks('示例[方括号]文本（reserve:not-markup）').every(part=>typeof part==='string')).toBe(true);
  });
  it('collects references from authored text, legacy scripts and the whole graph document',()=>{
    const into={reserve:new Set<string>(),card:new Set<string>()};
    const definition={kind:'card',id:'c',name:'c',author:'',revision:1,description:'见[卡](card:other-card)。',cardType:'boost',cost:0,level:1,maxCopies:1,hyper:false,
      scripts:[{event:'onPlay',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:'given-card'},{op:'grantReserve',target:{op:'context',key:'self'},duration:{op:'literal',value:1},layers:{op:'literal',value:1},reserveId:'given-reserve'}]}],
      effectGraph:{version:2,graphs:[{id:'g',name:'g',kind:'event',hook:'onPlay',nodes:[
        {id:'n1',type:'action:giveCard',position:{x:0,y:0},config:{},values:{definition:{$ref:'cardDefinition',id:'graph-card'}}},
        {id:'n2',type:'legacy:read',position:{x:0,y:0},config:{reserveId:'legacy-reserve'},values:{}},
        {id:'n3',type:'lookup',position:{x:0,y:0},config:{object:'cardDefinition'},values:{id:'found-card'}},
      ],edges:[],inputs:[],outputs:[]}],variables:[{id:'v',name:'v',type:{kind:'text'},scope:'local',default:'{$ref:cardDefinition,id:nope}'}],records:[]}} as unknown as Definition;
    collectDefinitionReferences(definition,into);
    expect([...into.card].sort()).toEqual(['found-card','given-card','graph-card','other-card']);
    expect([...into.reserve].sort()).toEqual(['given-reserve','legacy-reserve']);
  });
  it('renders fixed card and reserve constants in generated graph text as link markup',()=>{
    const document={version:2,graphs:[{id:'g',name:'g',kind:'event',hook:'onPlay',nodes:[
      {id:'e',type:'entry',position:{x:0,y:0},config:{},values:{}},
      {id:'give',type:'action:giveCard',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'p1'},definition:{$ref:'cardDefinition',id:'link-target'}}},
      {id:'grant',type:'action:grantReserve',position:{x:0,y:0},config:{},values:{target:{$ref:'player',id:'p1'},definition:{$ref:'reserveDefinition',id:'link-external'},duration:1,layers:1}},
    ],edges:[
      {id:'x',source:'e',sourcePort:'next',target:'give',targetPort:'in',kind:'exec'},
      {id:'y',source:'give',sourcePort:'next',target:'grant',targetPort:'in',kind:'exec'},
    ],inputs:[],outputs:[]}],variables:[],records:[]} as EffectGraphDocument;
    expect(graphEffectText(document,'g')).toContain('[link-target](card:link-target)');
    expect(graphEffectText(document,'g')).toContain('[link-external](reserve:link-external)');
    const parts=effectTextParts([{event:'onPlay',body:[{op:'graph',graphId:'g'}]}],'boost',undefined,document);
    expect(parts.some(part=>typeof part!=='string'&&'cardId' in part&&part.cardId==='link-target')).toBe(true);
    expect(parts.some(part=>typeof part!=='string'&&'reserveId' in part&&part.reserveId==='link-external')).toBe(true);
  });
  it('keeps legacy giveCard script text as a resolvable card link',()=>{
    const parts=effectTextParts([{event:'onPlay',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:'legacy-target'}]}],'boost');
    expect(parts.some(part=>typeof part!=='string'&&'cardId' in part&&part.cardId==='legacy-target')).toBe(true);
    expect(effectTextParts([{event:'onPlay',body:[{op:'giveCard',target:{op:'context',key:'self'},cardId:'legacy-target'}]}],'boost').map(part=>typeof part==='string'?part:part.label).join('')).toContain('legacy-target');
  });
});
