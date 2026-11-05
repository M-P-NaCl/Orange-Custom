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
        id: card.inlineReserves![0].id,
        passiveEffect: { body: [{
          op: 'passiveModifier', stat: 'atk', amount: literal(1),
          target: { op: 'at', list: { op: 'context', key: 'players' }, index: literal(1) },
        }] },
        scripts: [{ event: 'turnStart', turnScope: 'others', body: [{ op: 'log', text: '储备响应' }] }],
      });
    } finally { ws.dispose(); }
  });
  it('hides the player input for all-player modifiers and restores its connection when switched back', () => {
    const card = samplePack().definitions.find(definition => definition.kind === 'card' && definition.inlineReserves?.length);
    if (card?.kind !== 'card') throw new Error('缺少样例卡');
    const reserve = card.inlineReserves![0];
    const ws = new Blockly.Workspace();
    try {
      Blockly.serialization.workspaces.load(definitionToWorkspace({
        ...reserve, passiveEffect: { body: [{ op: 'passiveModifier', stat: 'atk', amount: literal(1), target: self }] },
      }), ws);
      const modifier = ws.getTopBlocks(false).find(root => root.type === 'f_passive')!.getInputTargetBlock('BODY')!;
      expect(modifier.getInput('TARGET')!.isVisible()).toBe(true);
      modifier.setFieldValue('all', 'SCOPE');
      expect(modifier.getInput('TARGET')!.isVisible()).toBe(false);
      expect(compileDefinitionWorkspace(ws, reserve).passiveEffect?.body[0]).toMatchObject({ target: 'all' });
      modifier.setFieldValue('player', 'SCOPE');
      expect(modifier.getInput('TARGET')!.isVisible()).toBe(true);
      expect(compileDefinitionWorkspace(ws, reserve).passiveEffect?.body[0]).toMatchObject({ target: self });
    } finally { ws.dispose(); }
  });
  it('rejects mismatched nodes nested inside either root and locates the offending block', () => {
    const pack = samplePack();
    const character = pack.definitions.find(definition => definition.kind === 'character')!;
    const modifier = { op: 'passiveModifier', id: 'modifier', stat: 'atk', amount: literal(2) } as const;
    const eventNode = { op: 'log', id: 'log', text: '事件操作' } as const;
    const invalidExpression = { ...modifier, amount: { op: 'random', id: 'random', min: literal(1), max: literal(2) } } as const;
    const ws = new Blockly.Workspace();
    try {
      for (const [node, inPassive, invalidId] of [
        [modifier, false, 'modifier'], [eventNode, true, 'log'], [invalidExpression, true, 'random'],
      ] as const) {
        const body = [{ op: 'if', condition: literal(true), then: [], else: [node] }] satisfies Script['body'];
        const definition = {
          ...character,
          scripts: inPassive ? [] : [{ event: 'turnStart' as const, body }],
          passiveEffect: inPassive ? { target: { kind: 'self' as const }, body } : undefined,
        };
        Blockly.serialization.workspaces.load(definitionToWorkspace(definition), ws);
        expect(() => compileDefinitionWorkspace(ws, definition)).toThrow(expect.objectContaining({
          location: expect.objectContaining({ blockId: invalidId }),
        }));
        expect(() => validatePack({ ...pack, definitions: [definition] })).toThrow(expect.objectContaining({
          location: expect.objectContaining({ blockId: invalidId }),
        }));
        ws.clear();
      }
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
      const activation = ws.getTopBlocks(false)[0];
      expect(activation.getFieldValue('LABEL')).toBe('有玩家踩中此陷阱时');
      expect(activation.getInput('EVENT_PARAMETER_eventTarget')?.fieldRow[0].getText()).toBe('事件作用对象：踩中这张陷阱的单位');
      expect(activation.getInput('EVENT_PARAMETER_panel')).not.toBeNull();
      activation.setFieldValue('使用此卡时', 'LABEL');
      expect(activation.getInput('EVENT_PARAMETER_eventTarget')).toBeNull();
      expect(activation.getInput('EVENT_PARAMETER_panel')).toBeNull();
      expect(activation.getInput('EVENT_PARAMETER_eventPlayer')).toBeNull();
      expect(compileDefinitionWorkspace(ws, trap).scripts[0].event).toBe('onPlay');
      expect(() => compileDefinitionWorkspace(ws, character)).toThrow(/只有卡片/);
      const invalidRoot = ws.newBlock('f_event');
      expect(() => compileDefinitionWorkspace(ws, trap)).toThrow(expect.objectContaining({
        message: expect.stringContaining('此卡只允许'), location: { blockId: invalidRoot.id },
      }));
      const gift = { ...trap, cardType: 'gift' } as const;
      expect(() => compileDefinitionWorkspace(ws, gift)).toThrow(/此入口不能读取/);
      activation.getInputTargetBlock('BODY')!.getInputTargetBlock('TARGET')!.setFieldValue('self', 'KEY');
      expect(() => compileDefinitionWorkspace(ws, gift)).not.toThrow();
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
        { op: 'set', name: '掷骰者', value: { op: 'context', key: 'eventActor' } },
        { op: 'set', name: '修正后点数', value: { op: 'context', key: 'eventRollTotal' } },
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
      expect(effectTextParts(scripts)).toContain('有单位掷骰后（仅拥有者回合）：');
      expect(effectTextParts(scripts)).toContain('有玩家开始回合时（仅其他玩家回合）：');
      expect(effectTextParts([{ event: 'turnEnd', body: [] }])).toContain('有玩家结束回合时：');
      expect(effectTextParts(scripts).filter(part => typeof part !== 'string' && part.reserveId === 'reserve-example')).toHaveLength(5);
    } finally { workspace.dispose(); }
  });
  it('reconstructs and compiles every shipped example without changing behavior',()=>{
    for(const item of samplePack().definitions){const workspace=new Blockly.Workspace();try{Blockly.serialization.workspaces.load(scriptsToWorkspace(item.scripts),workspace);expect(normalized(compileWorkspace(workspace))).toEqual(normalized(item.scripts));}finally{workspace.dispose();}}
  });
  it('locates incompatible inputs and context values at compile and pack validation', () => {
    const pack = samplePack();
    const card = pack.definitions.find(item => item.kind === 'card' && item.cardType === 'boost')!;
    const map = pack.definitions.find(item => item.kind === 'map')!;
    const wild = pack.definitions.find(item => item.kind === 'character' && item.role === 'wild')!;
    const cases = [
      { ...card, scripts: [{ id: 'root', event: 'onPlay', body: [
        { op: 'change', target: self, stat: 'stars', amount: { ...literal('文本'), id: 'bad' } },
      ] }] },
      { ...card, scripts: [{ event: 'onPlay', body: [
        { op: 'draw', target: self, count: { op: 'literal', value: { infinity: 1 }, id: 'bad' }, mode: 'draw' },
      ] }] },
      { ...card, scripts: [{ event: 'onPlay', body: [
        { op: 'set', name: '层数', value: { op: 'context', key: 'layers', id: 'bad' } },
      ] }] },
      { ...card, scripts: [{ event: 'onPlay', body: [
        { op: 'set', name: '对手', value: { op: 'context', key: 'battleOpponent', id: 'bad' } },
      ] }] },
      { ...map, scripts: [{ event: 'turnStart', body: [
        { op: 'set', name: '生命', value: { op: 'context', key: 'eventHp', id: 'bad' } },
      ] }] },
      { ...map, scripts: [{ id: 'bad', event: 'turnStart', turnScope: 'self', body: [] }] },
      { ...wild, scripts: [{ event: 'beforeBattle', body: [
        { op: 'draw', target: { ...self, id: 'bad' }, count: literal(1), mode: 'draw' },
      ] }] },
      { ...wild, scripts: [], passiveEffect: { body: [
        { op: 'passiveModifier', stat: 'atk', target: self, amount: { ...literal('文本'), id: 'bad' } },
      ] } },
    ] satisfies import('../src/shared/types').Definition[];
    for (const definition of cases) {
      const workspace = new Blockly.Workspace();
      try {
        Blockly.serialization.workspaces.load(definitionToWorkspace(definition), workspace);
        const error = expect.objectContaining({ location: expect.objectContaining({ blockId: 'bad' }) });
        expect(() => compileDefinitionWorkspace(workspace, definition)).toThrow(error);
        expect(() => validatePack({ ...pack, definitions: [definition] })).toThrow(error);
      } finally { workspace.dispose(); }
    }
  });
  it('round trips persistent variables, choices, transfers, revival and revival',()=>{
    const scripts:Script[]=[{event:'onPlay',body:[{op:'remember',name:'计数',value:{op:'memory',name:'计数'}},{op:'revive',target:self,hp:literal(3)},{op:'choose',options:{op:'context',key:'hand'},name:'卡',label:'选卡'},{op:'transferCard',target:{op:'context',key:'eventTarget'},card:{op:'variable',name:'卡'}},{op:'battle',target:{op:'context',key:'eventTarget'}},{op:'if',condition:literal(true),then:[{op:'set',name:'列表',value:{op:'list',items:[literal(1),literal(2),literal(3),literal(4)]}}],else:[]}]}];
    const workspace=new Blockly.Workspace();try{Blockly.serialization.workspaces.load(scriptsToWorkspace(scripts),workspace);expect(normalized(compileWorkspace(workspace))).toEqual(normalized(scripts));}finally{workspace.dispose();}
  });
});
