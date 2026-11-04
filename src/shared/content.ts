import { z } from 'zod';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { CONTENT_VERSION, type Catalog, type ContentPack, type Definition, type Expr, type Statement, type Value } from './types';
import { definitions, toCatalog } from './sample';

export const MAX_PACK_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_BYTES = 16 * 1024 * 1024;
const name = z.string().min(1).max(80);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).refine(v=>!v.startsWith('__')&&!['constructor','prototype'].includes(v),'此 ID 由引擎保留');
const number = z.number().finite().int().min(-1_000_000).max(1_000_000);
const nodeId = z.string().max(100).optional();
const stats = z.enum(['hp', 'maxHp', 'stars', 'wins', 'atk', 'def', 'eva', 'rec', 'level', 'position', 'handSize', 'move']);
export const panelTypes = ['neutral', 'bonus', 'drop', 'draw', 'warp', 'encounter', 'home', 'boss', 'move', 'moveBonus', 'moveDrop', 'slide', 'ice', 'warpMove', 'warpNode', 'goo', 'heal', 'damage'] as const;
export const fieldEvents = ['regeneration', 'charity', 'randomWarp', 'miracle', 'airRaid', 'battlefield', 'mineLayer', 'sprint', 'homeRoulette', 'freeze', 'goo', 'amplify', 'backtrack', 'bomber', 'confusion', 'mystery', 'treasure', 'spores'] as const;
export const hookNames = ['onPlay', 'chapterStart', 'chapterEnd', 'turnStart', 'turnEnd', 'onDraw', 'onTake', 'onDiscard', 'beforeMove', 'afterMove', 'onLand', 'beforeBattle', 'afterBattle', 'onDamage', 'onKO', 'onRecover', 'onNorma', 'onCardPlayed', 'onTrap'] as const;
const safeVariable = z.string().min(1).max(80).refine(v => !['__proto__', 'prototype', 'constructor'].includes(v), '变量名称无效');
const value: z.ZodType<Value> = z.lazy(() => z.union([number, z.string().max(300), z.boolean(), z.array(value).max(256)]));
const expression: z.ZodType<Expr> = z.lazy(() => z.discriminatedUnion('op', [
  z.object({ op: z.literal('literal'), value, id: nodeId }),
  z.object({ op: z.literal('variable'), name: safeVariable, id: nodeId }),
  z.object({ op: z.literal('memory'), name: safeVariable, id: nodeId }),
  z.object({ op: z.literal('read'), target: expression, stat: stats, id: nodeId }),
  z.object({ op: z.literal('context'), key: z.enum(['self', 'target', 'eventPlayer', 'amount', 'chapter', 'players', 'opponents', 'panel', 'panels', 'hand', 'battleOpponent']), id: nodeId }),
  z.object({ op: z.literal('binary'), operator: z.enum(['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or']), left: expression, right: expression, id: nodeId }),
  z.object({ op: z.literal('not'), value: expression, id: nodeId }),
  z.object({ op: z.literal('random'), min: expression, max: expression, id: nodeId }),
  z.object({ op: z.literal('list'), items: z.array(expression).max(256), id: nodeId }),
  z.object({ op: z.literal('length'), list: expression, id: nodeId }),
  z.object({ op: z.literal('at'), list: expression, index: expression, id: nodeId }),
]));
const statements: z.ZodType<Statement[]> = z.lazy(() => z.array(statement).max(2048));
const statement: z.ZodType<Statement> = z.lazy(() => z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), name: safeVariable, value: expression, id: nodeId }),
  z.object({ op: z.literal('remember'), name: safeVariable, value: expression, id: nodeId }),
  z.object({ op: z.literal('activate'), duration: expression, unit: z.enum(['turn', 'chapter', 'battle']), id: nodeId }),
  z.object({ op: z.literal('revive'), target: expression, hp: expression, id: nodeId }),
  z.object({ op: z.literal('battle'), target: expression, id: nodeId }),
  z.object({ op: z.literal('transferCard'), target: expression, card: expression, id: nodeId }),
  z.object({ op: z.literal('change'), target: expression, stat: z.enum(['hp', 'stars', 'wins', 'maxHp']), amount: expression, id: nodeId }),
  z.object({ op: z.literal('heal'), target: expression, amount: expression, id: nodeId }),
  z.object({ op: z.literal('damage'), target: expression, amount: expression, id: nodeId }),
  z.object({ op: z.literal('draw'), target: expression, count: expression, mode: z.enum(['draw', 'take']), id: nodeId }),
  z.object({ op: z.literal('giveCard'), target: expression, cardId: id, id: nodeId }),
  z.object({ op: z.literal('discard'), target: expression, count: expression, id: nodeId }),
  z.object({ op: z.literal('move'), target: expression, panel: expression, id: nodeId }),
  z.object({ op: z.literal('panel'), panel: expression, panelType: z.enum(panelTypes), id: nodeId }),
  z.object({ op: z.literal('status'), target: expression, stat: z.enum(['atk', 'def', 'eva', 'rec', 'move', 'maxHp']), amount: expression, duration: expression, unit: z.enum(['turn', 'chapter', 'battle']), id: nodeId }),
  z.object({ op: z.literal('if'), condition: expression, then: statements, else: statements, id: nodeId }),
  z.object({ op: z.literal('repeat'), count: expression, body: statements, id: nodeId }),
  z.object({ op: z.literal('while'), condition: expression, body: statements, id: nodeId }),
  z.object({ op: z.literal('forEach'), list: expression, name: safeVariable, body: statements, id: nodeId }),
  z.object({ op: z.literal('choose'), options: expression, name: safeVariable, label: z.string().max(160), id: nodeId }),
  z.object({ op: z.literal('log'), text: z.string().max(300), id: nodeId }),
]));
function validImage(value: string) {
  if (!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(value)) return false;
  try {
    const data=Uint8Array.from(atob(value.split(',')[1]),c=>c.charCodeAt(0));
    const text=(offset:number,length:number)=>String.fromCharCode(...data.slice(offset,offset+length));
    if(data.length<30||text(0,4)!=='RIFF'||text(8,4)!=='WEBP')return false;
    const view=new DataView(data.buffer);let width=0,height=0;
    if(text(12,4)==='VP8X'){width=1+data[24]+(data[25]<<8)+(data[26]<<16);height=1+data[27]+(data[28]<<8)+(data[29]<<16);}
    else if(text(12,4)==='VP8L'&&data[20]===0x2f){const bits=view.getUint32(21,true);width=1+(bits&0x3fff);height=1+((bits>>>14)&0x3fff);}
    else if(text(12,4)==='VP8 '&&text(23,3)==='\x9d\x01\x2a'){width=view.getUint16(26,true)&0x3fff;height=view.getUint16(28,true)&0x3fff;}
    return width>0&&height>0&&width<=512&&height<=512;
  }catch{return false;}
}
const image = z.string().max(100_000).refine(validImage, '仅允许不超过 512 × 512 的有效压缩 WebP 图片').optional();
const base = { id, name, description: z.string().max(2000), author: z.string().max(80), revision: z.number().int().min(1).max(1_000_000), image, scripts: z.array(z.object({ event: z.enum(hookNames), body: statements })).max(32), workspace: z.record(z.unknown()).optional() };
const definitionSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('card'), cardType: z.enum(['boost', 'battle', 'trap', 'event', 'gift', 'banner']), cost: number.min(0), level: z.number().int().min(1).max(5), maxCopies: z.number().int().min(0).max(10), hyper: z.boolean() }),
  z.object({ ...base, kind: z.literal('character'), role: z.enum(['player', 'wild', 'boss']), hp: number.min(1), atk: number, def: number, eva: number, rec: number.min(1), hyperId: id.optional(), stars: number.min(0) }),
  z.object({ ...base, kind: z.literal('map'), panels: z.array(z.object({ id, x: z.number().finite().min(0).max(2000), y: z.number().finite().min(0).max(1600), type: z.enum(panelTypes), exits: z.array(id).min(1).max(8), label: z.string().max(40).optional(), warpGroup: z.number().int().min(0).max(3).optional(), multiplier: z.number().int().min(1).max(2).optional() })).min(4).max(256), spawns: z.record(z.array(id).min(4).max(8)), wildIds: z.array(id).min(1).max(16), bossId: id, events: z.array(z.enum(fieldEvents)).max(18), mineCardId: id.optional(), sporeCardIds: z.array(id).max(32).optional() }),
]);
const packSchema = z.object({ format: z.literal('orange-forge'), version: z.literal(CONTENT_VERSION), name, definitions: z.array(definitionSchema).min(1).max(512) });

function checkDepth(input: unknown, depth = 0, count = { n: 0 }): void {
  if (++count.n > 150_000 || depth > 64) throw new Error('内容结构过深或过大');
  if (input && typeof input === 'object') for (const [key, child] of Object.entries(input)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('内容包含无效字段');
    checkDepth(child, depth + 1, count);
  }
}
export function validatePack(input: unknown): ContentPack {
  const json = JSON.stringify(input);
  if (new TextEncoder().encode(json).length > MAX_JSON_BYTES) throw new Error('内容包展开后不能超过 16 MiB');
  checkDepth(input);
  const result = packSchema.safeParse(input);
  if (!result.success) throw new Error(result.error.issues.slice(0, 3).map(i => `${i.path.join('.')}：${i.message}`).join('；'));
  const pack = result.data as ContentPack;
  if (new Set(pack.definitions.map(d => d.id)).size !== pack.definitions.length) throw new Error('内容 ID 不能重复');
  for (const definition of pack.definitions) if (definition.kind === 'map') validateMap(definition);
  return pack;
}
export function validateMap(map: import('./types').MapDefinition) {
  const ids = new Set(map.panels.map(p => p.id));
  if (ids.size !== map.panels.length) throw new Error('地图存在重复格子 ID');
  for (const panel of map.panels) if (panel.exits.some(exit => !ids.has(exit))) throw new Error(`格子 ${panel.id} 的路线指向不存在的格子`);
  if (!Object.keys(map.spawns).length) throw new Error('地图至少需要一套出生点配置');
  for (const [count, spawns] of Object.entries(map.spawns)) {
    if (!['4', '5', '6', '7', '8'].includes(count) || Number(count) !== spawns.length || new Set(spawns).size !== spawns.length || spawns.some(p => !ids.has(p))) throw new Error(`${count} 人出生点无效`);
    for (const start of spawns) {
      const reached = new Set([start]); const queue = [start];
      while (queue.length) {
        const current = queue.shift()!;
        for (const exit of map.panels.find(p => p.id === current)!.exits) if (!reached.has(exit)) { reached.add(exit); queue.push(exit); }
      }
      if (spawns.some(p => !reached.has(p))) throw new Error(`从出生点 ${start} 无法到达其他出生点`);
    }
  }
}
export function validateReferences(catalog: Catalog): void {
  for (const character of Object.values(catalog.characters)) {
    if (character.role === 'player' && (!character.hyperId || !catalog.cards[character.hyperId]?.hyper)) throw new Error(`${character.name} 需要一张有效的专属卡`);
  }
  for (const map of Object.values(catalog.maps)) {
    validateMap(map);
    if (!catalog.characters[map.bossId] || catalog.characters[map.bossId].role !== 'boss') throw new Error(`${map.name} 的 Boss 无效`);
    if (map.wildIds.some(i => catalog.characters[i]?.role !== 'wild')) throw new Error(`${map.name} 的野怪无效`);
    if (map.events.includes('mineLayer') && catalog.cards[map.mineCardId ?? '']?.cardType !== 'trap') throw new Error('地雷事件需要指定陷阱卡');
    if (map.events.includes('spores') && (!map.sporeCardIds?.length || map.sporeCardIds.some(id => !catalog.cards[id]))) throw new Error('孢子事件需要指定有效的自制卡片');
  }
  const visit = (nodes: Statement[], owner: Definition) => { for (const node of nodes) {
    if (node.op === 'giveCard' && !catalog.cards[node.cardId]) throw new Error(`${owner.name} 引用了不存在的卡片 ${node.cardId}`);
    if (node.op === 'if') { visit(node.then, owner); visit(node.else, owner); }
    if ('body' in node) visit(node.body, owner);
  } };
  for (const definition of definitions(catalog)) for (const script of definition.scripts) visit(script.body, definition);
}
export function mergePack(catalog: Catalog, pack: ContentPack): Catalog {
  const merged = toCatalog(validatePack({ ...pack, definitions: [...definitions(catalog).filter(d => !pack.definitions.some(n => n.id === d.id)), ...pack.definitions] }));
  validateReferences(merged); return merged;
}
export function encodePack(pack: ContentPack): Uint8Array {
  const validated = validatePack(pack);
  return zipSync({ 'content.json': strToU8(JSON.stringify(validated)) }, { level: 9 });
}
export function decodePack(bytes: Uint8Array): ContentPack {
  if (bytes.length > MAX_PACK_BYTES) throw new Error('压缩内容包不能超过 8 MiB');
  if (bytes[0] === 123) return validatePack(JSON.parse(strFromU8(bytes)));
  let expanded = 0;
  const files = unzipSync(bytes, { filter: file => {
    expanded += file.originalSize;
    if (expanded > MAX_JSON_BYTES || file.originalSize > MAX_JSON_BYTES) throw new Error('内容包展开体积超限');
    return file.name === 'content.json';
  } });
  if (!files['content.json']) throw new Error('内容包缺少 content.json');
  return validatePack(JSON.parse(strFromU8(files['content.json'])));
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().filter(k => (value as Record<string, unknown>)[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export async function contentHash(definition: Definition): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(definition));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
