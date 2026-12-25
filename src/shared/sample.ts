import { requireCompiledGraph } from './graph/compiler';
import type { EffectGraph, EffectGraphDocument, GraphNode } from './graph/types';
import { CONTENT_VERSION, type CardDefinition, type Catalog, type CharacterDefinition, type ContentPack, type Expr, type MapDefinition, type PanelType, type Definition, type Value } from './types';

export const literal = (value: number | string | boolean): Expr => ({ op: 'literal', value });
export const self: Expr = { op: 'context', key: 'self' };
const base = { author: '内置', revision: 4, scripts: [] };
/** Stable, authored native graphs: IDs and layout never depend on migration or randomness. */
function nativeGraph(id:string, passive=false) {
  const graph:EffectGraph={id:`${id}-graph`,name:passive?'常驻生效':'使用此卡时',kind:passive?'passive':'event',...(passive?{}:{hook:'onPlay' as const}),inputs:[],outputs:[],nodes:[],edges:[]};
  const node=(key:string,type:string,x:number,y:number,values:Record<string,Value>={},config:Record<string,unknown>={}):GraphNode=>{const n={id:`${id}-${key}`,type,position:{x,y},values,config};graph.nodes.push(n);return n;};
  const edge=(from:GraphNode,output:string,to:GraphNode,input:string,kind:'exec'|'data'='data')=>graph.edges.push({id:`${id}-edge-${graph.edges.length}`,source:from.id,sourcePort:output,target:to.id,targetPort:input,kind});
  const entry=node('entry','entry',40,100);
  return {graph,node,edge,entry,document:{version:2,graphs:[graph],variables:[],records:[]} as EffectGraphDocument};
}
function compiled<T extends Definition>(definition:T, effectGraph:EffectGraphDocument={version:2,graphs:[],variables:[],records:[]}):T {
  const result=requireCompiledGraph(effectGraph,definition);return {...definition,effectGraph,scripts:result.scripts,passiveEffect:result.passiveEffect};
}
function card(id:string,name:string,description:string,build:(g:ReturnType<typeof nativeGraph>)=>void,extra:Partial<CardDefinition>={}):CardDefinition {
  const g=nativeGraph(id);build(g);
  return compiled({...base,id,kind:'card',name,description,cardType:'boost',cost:0,level:1,maxCopies:3,hyper:false,...extra},g.document);
}
export function samplePack(): ContentPack {
  const buff=nativeGraph('seed-brave-reserve',true), modifier=buff.node('atk','action:passiveModifier',400,100,{amount:1},{stat:'atk'});
  buff.edge(buff.entry,'next',modifier,'in','exec');buff.edge(buff.entry,'self',modifier,'target');
  const cards: CardDefinition[] = [
    // FB-120（真人 2026-11-30 12:4x 圈定待圈第⑤条：示例内容预配两件，一进对局就能看到「持有期间的展示」）。
    // 两处各演示一条口径：①「全员获得星星」改成 GIFT（示例里原来没有这个种类，它费用 5、每副示例牌堆里都有一张），
    // 配的是第二轮那档「环绕」——三颗 🎁 图标粒子绕着角色转一圈、中央不放小徽，再加一层「上下漂浮」动作，
    // 正好把「载体 × 动作」两层都当活样本演示一遍；②战斗卡「攻击提升」名下的卡内储备配「角标＋作品图像」，
    // 而示例作品本来就没有图，于是那颗圆徽走的是**没有图就用作品名第一个字**那条退让（显示「攻」），
    // 正好当活样本。四个版本号与 .ojpack 结构照旧不动，旧版读到这两条只是不显示。
    card('seed-rest','恢复','恢复 1 HP。',g=>{const n=g.node('heal','action:heal',400,100,{amount:1});g.edge(g.entry,'next',n,'in','exec');g.edge(g.entry,'self',n,'target');},{cost:5}),
    card('seed-pocket','获得星星','获得 5 颗星星。',g=>{const n=g.node('stars','action:change',400,100,{amount:5},{stat:'stars'});g.edge(g.entry,'next',n,'in','exec');g.edge(g.entry,'self',n,'target');}),
    card('seed-brave','攻击提升','这次战斗中攻击 +1。',g=>{const n=g.node('grant','action:grantReserve',400,100,{definition:{$ref:'reserveDefinition',id:'seed-brave-reserve'},duration:1,layers:1});g.edge(g.entry,'next',n,'in','exec');g.edge(g.entry,'self',n,'target');},{cardType:'battle',cost:5,inlineReserves:[compiled({...base,kind:'reserve',id:'seed-brave-reserve',name:'攻击提升',description:'',stacking:'cross',unit:'battle',display:{style:'badge',source:'image'}},buff.document)]}),
    card('seed-trip','伤害陷阱','触发时，对停在此格的角色造成 2 点伤害。',g=>{
      g.graph.name='有玩家踩中此陷阱时';const event=g.node('event','properties',330,300),target=g.node('target','unwrap',620,300),damage=g.node('damage','action:damage',900,100,{amount:2});
      g.edge(g.entry,'event',event,'object');g.edge(event,'eventTarget',target,'value');g.edge(target,'value',damage,'target');g.edge(g.entry,'next',damage,'in','exec');
    },{cardType:'trap',cost:5}),
    card('seed-together','全员获得星星','所有玩家各获得 3 颗星星。',g=>{
      const game=g.node('game','properties',330,320),loop=g.node('loop','forEach',650,100),gain=g.node('gain','action:change',1000,320,{amount:3},{stat:'stars'});
      g.edge(g.entry,'game',game,'object');g.edge(game,'players',loop,'list');g.edge(g.entry,'next',loop,'in','exec');g.edge(loop,'body',gain,'in','exec');g.edge(loop,'item',gain,'target');
    },{cardType:'gift',cost:5,display:{style:'orbit',source:'text',text:'🎁',motion:'float'}}),
    card('seed-hyper','目标恢复','为选定玩家恢复 2 HP，自己获得 8 颗星星。',g=>{
      const game=g.node('game','properties',330,340),choice=g.node('choose','choose',650,100,{}, {label:'选择一名玩家'}),heal=g.node('heal','action:heal',1000,100,{amount:2}),stars=g.node('stars','action:change',1350,100,{amount:8},{stat:'stars'});
      g.edge(g.entry,'game',game,'object');g.edge(game,'players',choice,'options');g.edge(g.entry,'next',choice,'in','exec');g.edge(choice,'next',heal,'in','exec');g.edge(choice,'value',heal,'target');g.edge(heal,'next',stars,'in','exec');g.edge(g.entry,'self',stars,'target');
    },{hyper:true,cost:10,level:2,maxCopies:0}),
    // DEV-205（真人 2026-12-15）：示例里的「起步卡」——与 Hyper 互斥的特殊卡：占独立起步槽（每副只能投 1 张）、
    // 开局必进对应玩家的起手手牌、进入弃牌堆时从游戏中移除。携带上限写 0（它不进普通构筑池，
    // defaultDeck 与预设候选都按这一条排除；引擎那侧 validateDeck / validateStarter 还有一道硬校验）。
    card('seed-starter','起步之力','获得 3 颗星星。',g=>{const n=g.node('stars','action:change',400,100,{amount:3},{stat:'stars'});g.edge(g.entry,'next',n,'in','exec');g.edge(g.entry,'self',n,'target');},{cost:2,maxCopies:0,starter:true}),
  ];
  const characters: CharacterDefinition[] = [
    // FB-077（真人 2026-11-13 22:14）：玩家角色不再有「开局星星」这条属性（写了也会在载入时被丢掉），
    // 所以内置这份直接不写；开局几颗星改由等待室的「对局设置」给（默认 0 颗，第一章开始每人 +1 星
    // 是 engine/fields.ts 那条章节开始收入，与改之前一模一样）。野怪与 Boss 那份保留，
    // 那一栏在它们身上叫「起始持有星星」。
    { ...base, id: 'seed-wanderer', kind: 'character', name: '基础角色', description: 'Hyper 卡：目标恢复。', role: 'player', hp: 5, handKeep: 3, cardUses: 1, atk: 0, def: 0, evd: 0, rec: 5, hyperId: 'seed-hyper' },
    { ...base, id: 'seed-wild', kind: 'character', name: '野怪', description: '', role: 'wild', hp: 3, handKeep: 3, cardUses: 1, atk: -1, def: -1, evd: 1, rec: 1, stars: 3 },
    { ...base, id: 'seed-boss', kind: 'character', name: 'Boss', description: '', role: 'boss', hp: 10, handKeep: 3, cardUses: 1, atk: 2, def: 1, evd: -1, rec: 1, stars: 20 },
  ];
  const panelTypes = ['bonus', 'draw', 'neutral', 'drop', 'encounter', 'bonus', 'warp', 'draw'] as const;
  const panels = Array.from({ length: 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2 - Math.PI / 2;
    return { id: `p${i}`, x: Math.round(450 + 355 * Math.cos(angle)), y: Math.round(380 + 295 * Math.sin(angle)), type: panelTypes[i % panelTypes.length], exits: [`p${(i + 1) % 48}`] };
  });
  const spawns: Record<string, string[]> = {};
  for (let count = 4; count <= 8; count++) spawns[count] = Array.from({ length: count }, (_, i) => `p${Math.floor(i * 48 / count)}`);
  const map: MapDefinition = { ...base, id: 'seed-orbit', kind: 'map', name: '环形地图', description: '48 格，支持 4–8 席。', panels, spawns, wildIds: ['seed-wild'], bossId: 'seed-boss', events: ['regeneration', 'charity'], mineCardId: 'seed-trip' };
  return { format: 'orange-forge', version: CONTENT_VERSION, name: '内置内容', definitions: [...cards, ...characters.map(d=>compiled(d)), compiled(map)] };
}
export function toCatalog(pack: ContentPack): Catalog {
  const catalog: Catalog = { cards: {}, characters: {}, maps: {} };
  for (const item of pack.definitions) {
    if (item.kind === 'card') catalog.cards[item.id] = item;
    if (item.kind === 'character') catalog.characters[item.id] = item;
    if (item.kind === 'map') catalog.maps[item.id] = item;
    if ((item.kind === 'reserve' || item.kind === 'global')) (catalog.reserves ??= {})[item.id] = item;
    if (item.kind === 'subgraph') (catalog.subgraphs ??= {})[item.id] = item;
    if (item.kind === 'active') (catalog.actives ??= {})[item.id] = item;
  }
  return catalog;
}
export function definitions(catalog: Catalog) { return [...Object.values(catalog.cards), ...Object.values(catalog.characters), ...Object.values(catalog.maps), ...Object.values(catalog.reserves ?? {}), ...Object.values(catalog.subgraphs ?? {}), ...Object.values(catalog.actives ?? {})]; }
/**
 * FB-071（真人 2026-11-13 13:31）：「新建地图」原来整份复制内置那张 48 格环形图，
 * 真人说「目前地图初始状态是一个庞大的环形地图……易用度相当欠缺」。这张 8 格小环是新的起手：
 * 一格一格看得见、方向只有一条环（连线不用重来）、类型给了六种样子、4–8 席的出生点都先填好，
 * 省得新建之后第一件事是删 40 格。作者内容，按 sample.ts 的口径不走词条。
 */
export function starterMap(): MapDefinition {
  const types: PanelType[] = ['bonus', 'draw', 'encounter', 'neutral', 'drop', 'heal', 'moveBonus', 'neutral'];
  const panels = Array.from({ length: 8 }, (_, index) => {
    const angle = (index / 8) * Math.PI * 2 - Math.PI / 2;
    return { id: `t${index + 1}`, x: Math.round(450 + 150 * Math.cos(angle)), y: Math.round(380 + 150 * Math.sin(angle)), type: types[index], exits: [`t${(index + 1) % 8 + 1}`] };
  });
  const spawns: Record<string, string[]> = {};
  for (let count = 4; count <= 8; count++) spawns[count] = Array.from({ length: count }, (_, index) => `t${Math.round(index * 8 / count) + 1}`);
  const map: MapDefinition = { ...base, id: 'starter', kind: 'map', name: '小环地图', description: '8 格小环，4–8 席的出生点都已填好；照着它加格、连线、改类型就行。', panels, spawns, wildIds: ['seed-wild'], bossId: 'seed-boss', events: ['regeneration', 'charity'] };
  return compiled(map);
}
/**
 * 一副「够开局」的默认卡组，给 CPU 补位、工坊沙盒与测试用。
 * FB-089（真人 2026-11-23 10:43）：张数由房间「卡组数量」决定，默认仍是 10 张；
 * 这套内容本身凑不满时交回实际张数（少于 size），由 `validateDeck` 当场点名，不静默少给。
 */
export function defaultDeck(catalog: Catalog, unavailable: readonly string[] = [], size = 10): string[] {
  // DEV-205：起步卡不进普通构筑池（它占独立起步槽，每副只能投 1 张，与卡组张数无关）。
  const cards = Object.values(catalog.cards).filter(c => !c.hyper && !c.starter && c.maxCopies > 0 && !unavailable.includes(c.id));
  const result: string[] = [];
  for (let copy = 0; copy < size; copy++) for (const c of cards) if (copy < c.maxCopies && result.length < size) result.push(c.id);
  return result;
}
