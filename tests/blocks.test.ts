import { describe, expect, it } from 'vitest';
import { Blockly, compileWorkspace, scriptsToWorkspace } from '../src/workshop/blocks';
import { samplePack, literal, self } from '../src/shared/sample';
import type { Script } from '../src/shared/types';
const normalized=(data:unknown)=>JSON.parse(JSON.stringify(data,(key,value)=>key==='id'?undefined:value));
describe('editable effects use the same runtime program',()=>{
  it('reconstructs and compiles every shipped example without changing behavior',()=>{
    for(const item of samplePack().definitions){const workspace=new Blockly.Workspace();try{Blockly.serialization.workspaces.load(scriptsToWorkspace(item.scripts),workspace);expect(normalized(compileWorkspace(workspace))).toEqual(normalized(item.scripts));}finally{workspace.dispose();}}
  });
  it('round trips persistent variables, choices, transfers, revival and ongoing scripts',()=>{
    const scripts:Script[]=[{event:'onPlay',body:[{op:'remember',name:'计数',value:{op:'memory',name:'计数'}},{op:'activate',duration:literal(3),unit:'chapter'},{op:'revive',target:self,hp:literal(3)},{op:'choose',options:{op:'context',key:'hand'},name:'卡',label:'选卡'},{op:'transferCard',target:{op:'context',key:'target'},card:{op:'variable',name:'卡'}},{op:'battle',target:{op:'context',key:'target'}},{op:'if',condition:literal(true),then:[{op:'set',name:'列表',value:{op:'list',items:[literal(1),literal(2),literal(3),literal(4)]}}],else:[]}]}];
    const workspace=new Blockly.Workspace();try{Blockly.serialization.workspaces.load(scriptsToWorkspace(scripts),workspace);expect(normalized(compileWorkspace(workspace))).toEqual(normalized(scripts));}finally{workspace.dispose();}
  });
});
