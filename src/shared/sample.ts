import { CONTENT_VERSION, type CardDefinition, type Catalog, type CharacterDefinition, type ContentPack, type Expr, type MapDefinition, type Statement } from './types';

export const literal = (value: number | string | boolean): Expr => ({ op: 'literal', value });
export const self: Expr = { op: 'context', key: 'self' };
const trapTarget: Expr = { op: 'context', key: 'eventTarget' };
const base = { author: '内置', revision: 2, scripts: [] };
function card(id: string, name: string, description: string, body: Statement[], extra: Partial<CardDefinition> = {}): CardDefinition {
  return { ...base, id, kind: 'card', name, description, cardType: 'boost', cost: 0, level: 1, maxCopies: 3, hyper: false, scripts: [{ event: 'onPlay', body }], ...extra };
}
export function samplePack(): ContentPack {
  const cards: CardDefinition[] = [
    card('seed-rest', '恢复', '恢复 1 HP。', [{ op: 'heal', target: self, amount: literal(1), id: 'rest-heal' }], { cost: 5, revision: 3 }),
    card('seed-pocket', '获得星星', '获得 5 颗星星。', [{ op: 'change', target: self, stat: 'stars', amount: literal(5), id: 'pocket-stars' }]),
    card('seed-brave', '攻击提升', '这次战斗中攻击 +1。', [{ op: 'grantReserve', target: self, reserveId: 'seed-brave-reserve', duration: literal(1), layers: literal(1), id: 'brave-atk' }], {
      cardType: 'battle', cost: 5, revision: 3,
      inlineReserves: [{ ...base, kind: 'reserve', id: 'seed-brave-reserve', name: '攻击提升', description: '', stacking: 'cross', unit: 'battle', passive: { atk: 1 } }],
    }),
    card('seed-trip', '伤害陷阱', '触发时，对停在此格的角色造成 2 点伤害。', [{ op: 'damage', target: trapTarget, amount: literal(2), id: 'trip-damage' }], { cardType: 'trap', cost: 5, revision: 3 }),
    card('seed-together', '全员获得星星', '所有玩家各获得 3 颗星星。', [{ op: 'forEach', list: { op: 'context', key: 'players' }, name: '玩家', body: [{ op: 'change', target: { op: 'variable', name: '玩家' }, stat: 'stars', amount: literal(3), id: 'together-gain' }], id: 'together-loop' }], { cardType: 'event', cost: 5 }),
    card('seed-hyper', '目标恢复', '为选定玩家恢复 2 HP，自己获得 8 颗星星。', [{ op: 'choose', options: { op: 'context', key: 'players' }, name: '目标玩家', label: '选择一名玩家', id: 'hyper-choose' }, { op: 'heal', target: { op: 'variable', name: '目标玩家' }, amount: literal(2), id: 'hyper-heal' }, { op: 'change', target: self, stat: 'stars', amount: literal(8), id: 'hyper-stars' }], { hyper: true, cost: 10, level: 2, maxCopies: 0, revision: 3 }),
  ];
  const characters: CharacterDefinition[] = [
    { ...base, id: 'seed-wanderer', kind: 'character', name: '基础角色', description: 'Hyper 卡：目标恢复。', role: 'player', hp: 5, atk: 0, def: 0, eva: 0, rec: 5, stars: 0, hyperId: 'seed-hyper' },
    { ...base, id: 'seed-wild', kind: 'character', name: '野怪', description: '', role: 'wild', hp: 3, atk: -1, def: -1, eva: 1, rec: 1, stars: 3 },
    { ...base, id: 'seed-boss', kind: 'character', name: 'Boss', description: '', role: 'boss', hp: 10, atk: 2, def: 1, eva: -1, rec: 1, stars: 20 },
  ];
  const panelTypes = ['bonus', 'draw', 'neutral', 'drop', 'encounter', 'bonus', 'warp', 'draw'] as const;
  const panels = Array.from({ length: 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2 - Math.PI / 2;
    return { id: `p${i}`, x: Math.round(450 + 355 * Math.cos(angle)), y: Math.round(380 + 295 * Math.sin(angle)), type: panelTypes[i % panelTypes.length], exits: [`p${(i + 1) % 48}`] };
  });
  const spawns: Record<string, string[]> = {};
  for (let count = 4; count <= 8; count++) spawns[count] = Array.from({ length: count }, (_, i) => `p${Math.floor(i * 48 / count)}`);
  const map: MapDefinition = { ...base, id: 'seed-orbit', kind: 'map', name: '环形地图', description: '48 格，支持 4–8 席。', panels, spawns, wildIds: ['seed-wild'], bossId: 'seed-boss', events: ['regeneration', 'charity'], mineCardId: 'seed-trip' };
  return { format: 'orange-forge', version: CONTENT_VERSION, name: '内置内容', definitions: [...cards, ...characters, map] };
}
export function toCatalog(pack: ContentPack): Catalog {
  const catalog: Catalog = { cards: {}, characters: {}, maps: {} };
  for (const item of pack.definitions) {
    if (item.kind === 'card') catalog.cards[item.id] = item;
    if (item.kind === 'character') catalog.characters[item.id] = item;
    if (item.kind === 'map') catalog.maps[item.id] = item;
    if (item.kind === 'reserve') (catalog.reserves ??= {})[item.id] = item;
  }
  return catalog;
}
export function definitions(catalog: Catalog) { return [...Object.values(catalog.cards), ...Object.values(catalog.characters), ...Object.values(catalog.maps), ...Object.values(catalog.reserves ?? {})]; }
export function defaultDeck(catalog: Catalog, unavailable: readonly string[] = []): string[] {
  const cards = Object.values(catalog.cards).filter(c => !c.hyper && c.maxCopies > 0 && !unavailable.includes(c.id));
  const result: string[] = [];
  for (let copy = 0; copy < 10; copy++) for (const c of cards) if (copy < c.maxCopies && result.length < 10) result.push(c.id);
  return result;
}
