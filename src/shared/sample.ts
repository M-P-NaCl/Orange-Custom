import { CONTENT_VERSION, type CardDefinition, type Catalog, type CharacterDefinition, type ContentPack, type Expr, type MapDefinition, type Statement } from './types';

export const literal = (value: number | string | boolean): Expr => ({ op: 'literal', value });
export const self: Expr = { op: 'context', key: 'self' };
export const target: Expr = { op: 'context', key: 'target' };
const base = { author: '橙匠工坊', revision: 1, scripts: [] };
function card(id: string, name: string, description: string, body: Statement[], extra: Partial<CardDefinition> = {}): CardDefinition {
  return { ...base, id, kind: 'card', name, description, cardType: 'boost', cost: 0, level: 1, maxCopies: 3, hyper: false, scripts: [{ event: 'onPlay', body }], ...extra };
}
export function samplePack(): ContentPack {
  const cards: CardDefinition[] = [
    card('seed-rest', '片刻小憩', '恢复 1 点生命。给下一段旅程留一点余力。', [{ op: 'change', target: self, stat: 'hp', amount: literal(1), id: 'rest-heal' }], { cost: 5 }),
    card('seed-pocket', '口袋星光', '获得 5 颗星星。微小的收获，也值得庆祝。', [{ op: 'change', target: self, stat: 'stars', amount: literal(5), id: 'pocket-stars' }]),
    card('seed-brave', '鼓起勇气', '这次战斗中攻击 +1。', [{ op: 'status', target: self, stat: 'atk', amount: literal(1), duration: literal(1), unit: 'battle', id: 'brave-atk' }], { cardType: 'battle', cost: 5 }),
    card('seed-trip', '打个趔趄', '陷阱：停在这里的角色失去 2 点生命。', [{ op: 'change', target, stat: 'hp', amount: literal(-2), id: 'trip-damage' }], { cardType: 'trap', cost: 5 }),
    card('seed-together', '分享时刻', '所有玩家各获得 3 颗星星。', [{ op: 'forEach', list: { op: 'context', key: 'players' }, name: '伙伴', body: [{ op: 'change', target: { op: 'variable', name: '伙伴' }, stat: 'stars', amount: literal(3), id: 'together-gain' }], id: 'together-loop' }], { cardType: 'event', cost: 5 }),
    card('seed-hyper', '向光而行', '选择一名玩家，为其恢复 2 点生命；自己获得 8 颗星星。', [{ op: 'choose', options: { op: 'context', key: 'players' }, name: '受赠者', label: '选择一位接受光芒的旅人', id: 'hyper-choose' }, { op: 'change', target: { op: 'variable', name: '受赠者' }, stat: 'hp', amount: literal(2), id: 'hyper-heal' }, { op: 'change', target: self, stat: 'stars', amount: literal(8), id: 'hyper-stars' }], { hyper: true, cost: 10, level: 2, maxCopies: 0 }),
  ];
  const characters: CharacterDefinition[] = [
    { ...base, id: 'seed-wanderer', kind: 'character', name: '拾光旅人', description: '背上行囊，带着自己的故事出发。没有额外被动，适合开始创作。', role: 'player', hp: 5, atk: 0, def: 0, eva: 0, rec: 5, stars: 0, hyperId: 'seed-hyper' },
    { ...base, id: 'seed-wild', kind: 'character', name: '纸团怪', description: '从废弃草稿中跳出来的小家伙。', role: 'wild', hp: 3, atk: -1, def: -1, eva: 1, rec: 1, stars: 3 },
    { ...base, id: 'seed-boss', kind: 'character', name: '墨迹巨像', description: '还没完成的灵感，聚成了巨大的影子。', role: 'boss', hp: 10, atk: 2, def: 1, eva: -1, rec: 1, stars: 20 },
  ];
  const panelTypes = ['bonus', 'draw', 'neutral', 'drop', 'encounter', 'bonus', 'warp', 'draw'] as const;
  const panels = Array.from({ length: 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2 - Math.PI / 2;
    return { id: `p${i}`, x: Math.round(450 + 355 * Math.cos(angle)), y: Math.round(380 + 295 * Math.sin(angle)), type: panelTypes[i % panelTypes.length], exits: [`p${(i + 1) % 48}`] };
  });
  const spawns: Record<string, string[]> = {};
  for (let count = 4; count <= 8; count++) spawns[count] = Array.from({ length: count }, (_, i) => `p${Math.floor(i * 48 / count)}`);
  const map: MapDefinition = { ...base, id: 'seed-orbit', kind: 'map', name: '初见环岛', description: '沿着星光的轨迹，绕一圈新的相遇。支持 4–8 席位。', panels, spawns, wildIds: ['seed-wild'], bossId: 'seed-boss', events: ['regeneration', 'charity'], mineCardId: 'seed-trip' };
  return { format: 'orange-forge', version: CONTENT_VERSION, name: '初见 · 创作起点', definitions: [...cards, ...characters, map] };
}
export function toCatalog(pack: ContentPack): Catalog {
  const catalog: Catalog = { cards: {}, characters: {}, maps: {} };
  for (const item of pack.definitions) {
    if (item.kind === 'card') catalog.cards[item.id] = item;
    if (item.kind === 'character') catalog.characters[item.id] = item;
    if (item.kind === 'map') catalog.maps[item.id] = item;
  }
  return catalog;
}
export function definitions(catalog: Catalog) { return [...Object.values(catalog.cards), ...Object.values(catalog.characters), ...Object.values(catalog.maps)]; }
export function defaultDeck(catalog: Catalog): string[] {
  const cards = Object.values(catalog.cards).filter(c => !c.hyper && c.maxCopies > 0);
  const result: string[] = [];
  for (let copy = 0; copy < 10; copy++) for (const c of cards) if (copy < c.maxCopies && result.length < 10) result.push(c.id);
  return result;
}
