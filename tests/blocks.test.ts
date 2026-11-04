import { describe, expect, it } from 'vitest';
import { Blockly, compileDefinitionWorkspace, compileWorkspace, definitionToolbox, definitionToWorkspace, scriptsToWorkspace } from '../src/workshop/blocks';
import { validatePack } from '../src/shared/content';
import { effectTextParts } from '../src/shared/effectText';
import { samplePack, literal, self } from '../src/shared/sample';
import type { Script } from '../src/shared/types';
const normalized=(data:unknown)=>JSON.parse(JSON.stringify(data,(key,value)=>key==='id'?undefined:value));
describe('editable effects use the same runtime program',()=>{
  it('round trips a card and its reserve in separate workspaces with a root passive block', () => {
    const card = samplePack().definitions.find(definition => definition.kind === 'card' && definition.inlineReserves?.length);
    if (card?.kind !== 'card') throw new Error('缺少样例卡');
    card.inlineReserves![0].scripts = [{ event: 'turnStart', turnScope: 'others', body: [{ op: 'log', text: '储备响应' }] }];
    card.inlineReserves![0].passiveTarget = { kind: 'seat', seat: 2 };
    const ws = new Blockly.Workspace();
    try {
      Blockly.serialization.workspaces.load(definitionToWorkspace(card), ws);
      const compiled = compileDefinitionWorkspace(ws, card);
      expect(ws.getTopBlocks(false).map(block => block.type)).toEqual(['f_card_activation']);
      expect(normalized(compiled.scripts)).toEqual(normalized(card.scripts));
      const reserve = card.inlineReserves![0];
      ws.clear();
      Blockly.serialization.workspaces.load(definitionToWorkspace(reserve), ws);
      const compiledReserve = compileDefinitionWorkspace(ws, reserve);
      expect(ws.getTopBlocks(false).map(block => block.type).sort()).toEqual(['f_event', 'f_passive']);
      expect(ws.getTopBlocks(false).find(block => block.type === 'f_passive')!.previousConnection).toBeNull();
      const pack = validatePack({ ...samplePack(), definitions: [{ ...card, ...compiled, inlineReserves: [{ ...reserve, ...compiledReserve }] }] });
      const result = pack.definitions[0];
      expect(result.kind === 'card' && result.inlineReserves?.[0]).toMatchObject({
        id: card.inlineReserves![0].id, passive: { atk: 1 }, passiveTarget: { kind: 'seat', seat: 2 },
        scripts: [{ event: 'turnStart', turnScope: 'others', body: [{ op: 'log', text: '储备响应' }] }],
      });
    } finally { ws.dispose(); }
  });
  it('shows the card activation root separately and rejects entry blocks from the wrong kind', () => {
    const pack = samplePack();
    const trap = pack.definitions.find(definition => definition.kind === 'card' && definition.cardType === 'trap')!;
    const character = pack.definitions.find(definition => definition.kind === 'character')!;
    const entries = (definition: typeof trap) => definitionToolbox(definition).contents[0].contents.map(block => block.type);
    expect(entries(trap)).toEqual(['f_card_activation']);
    if (trap.kind !== 'card') throw new Error('缺少陷阱样例');
    expect(entries({ ...trap, cardType: 'gift' })).toEqual(['f_card_activation', 'f_event']);
    expect(entries({ ...trap, cardType: 'banner' })).toEqual(['f_card_activation', 'f_event']);
    expect(entries(character)).toEqual(['f_event']);
    const ws = new Blockly.Workspace();
    try {
      Blockly.serialization.workspaces.load(definitionToWorkspace(trap), ws);
      expect(ws.getTopBlocks(false)[0].getFieldValue('LABEL')).toBe('触发此陷阱时');
      expect(compileDefinitionWorkspace(ws, trap).scripts[0].event).toBe('onPlay');
      expect(() => compileDefinitionWorkspace(ws, character)).toThrow(/只有卡片/);
      const invalidRoot = ws.newBlock('f_event');
      expect(() => compileDefinitionWorkspace(ws, trap)).toThrow(expect.objectContaining({
        message: expect.stringContaining('此卡只允许'), location: { blockId: invalidRoot.id },
      }));
      expect(() => compileDefinitionWorkspace(ws, { ...trap, cardType: 'gift' })).not.toThrow();
    } finally { ws.dispose(); }
  });
  it('removes only obsolete nodes and statements using obsolete value blocks', () => {
    const pack = samplePack();
    const keep = { op: 'log', text: '保留' };
    const card = { ...pack.definitions[0], workspace: { old: true }, scripts: [{ event: 'onPlay', body: [
      { op: 'activate' },
      { op: 'if', condition: literal(true), then: [{ op: 'status' }, keep], else: [] },
      { op: 'set', name: '旧查询', value: { op: 'effectRemaining' } },
    ] }] };
    const cleaned = validatePack({ ...pack, definitions: [card] }).definitions[0];
    expect(cleaned.workspace).toBeUndefined();
    expect(cleaned.scripts[0].body).toEqual([{ op: 'if', condition: literal(true), then: [keep], else: [] }]);
  });
  it('round trips effect dice, turn scopes, KO and ongoing effect controls', () => {
    const scripts: Script[] = [
      { event: 'turnStart', turnScope: 'others', body: [{ op: 'set', name: '点数', value: { op: 'rollDie', target: self } }] },
      { event: 'onEffectRoll', turnScope: 'self', body: [
        { op: 'grantReserve', target: self, reserveId: 'reserve-example', duration: literal(2), layers: { op: 'context', key: 'layers' } },
        { op: 'grantReserve', target: self, reserveId: 'reserve-example', duration: { op: 'literal', value: { infinity: 1 } }, layers: literal(1) },
        { op: 'set', name: '下界', value: { op: 'literal', value: { infinity: -1 } } },
        { op: 'endReserve', target: self, reserveId: 'reserve-example' },
        { op: 'consumeReserve', target: self, reserveId: 'reserve-example', mode: 'duration', amount: literal(2) },
        { op: 'set', name: '总层数', value: { op: 'reserveLayers', target: self, reserveId: 'reserve-example' } },
        { op: 'knockOut', target: self },
      ] },
    ];
    const workspace = new Blockly.Workspace();
    try {
      Blockly.serialization.workspaces.load(scriptsToWorkspace(scripts), workspace);
      expect(normalized(compileWorkspace(workspace))).toEqual(normalized(scripts));
      expect(effectTextParts(scripts)).toContain('在自己回合内，当效果骰掷出时：');
      expect(effectTextParts(scripts)).toContain('在其他玩家回合内，当回合开始时：');
      expect(effectTextParts([{ event: 'turnEnd', body: [] }])).toContain('在每个回合内，当回合结束时：');
      expect(effectTextParts(scripts).filter(part => typeof part !== 'string' && part.reserveId === 'reserve-example')).toHaveLength(5);
    } finally { workspace.dispose(); }
  });
  it('reconstructs and compiles every shipped example without changing behavior',()=>{
    for(const item of samplePack().definitions){const workspace=new Blockly.Workspace();try{Blockly.serialization.workspaces.load(scriptsToWorkspace(item.scripts),workspace);expect(normalized(compileWorkspace(workspace))).toEqual(normalized(item.scripts));}finally{workspace.dispose();}}
  });
  it('round trips persistent variables, choices, transfers, revival and revival',()=>{
    const scripts:Script[]=[{event:'onPlay',body:[{op:'remember',name:'计数',value:{op:'memory',name:'计数'}},{op:'revive',target:self,hp:literal(3)},{op:'choose',options:{op:'context',key:'hand'},name:'卡',label:'选卡'},{op:'transferCard',target:{op:'context',key:'target'},card:{op:'variable',name:'卡'}},{op:'battle',target:{op:'context',key:'target'}},{op:'if',condition:literal(true),then:[{op:'set',name:'列表',value:{op:'list',items:[literal(1),literal(2),literal(3),literal(4)]}}],else:[]}]}];
    const workspace=new Blockly.Workspace();try{Blockly.serialization.workspaces.load(scriptsToWorkspace(scripts),workspace);expect(normalized(compileWorkspace(workspace))).toEqual(normalized(scripts));}finally{workspace.dispose();}
  });
});
