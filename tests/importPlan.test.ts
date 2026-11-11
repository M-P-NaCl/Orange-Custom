import { describe, expect, it } from 'vitest';
import { definitionReferenceIds, importReferenceClosure, pickPack } from '../src/client/importPlan';
import { validatePack } from '../src/shared/content';
import type { CardDefinition, Definition, MapDefinition, ReserveDefinition } from '../src/shared/types';

// FB-042：批量导入时「被引用的作品要跟着一起进」这件事的判定与闭包。
// 面板只是这份口径的界面（src/workshop/ImportPicker.tsx），所以规则在这里钉死。

function reserve(id: string, name = `储备 ${id}`): ReserveDefinition {
  return { id, kind: 'reserve', name, description: '', author: 'a', revision: 1, stacking: 'cross', unit: 'turn', scripts: [] } as ReserveDefinition;
}
function card(id: string, extra: Partial<CardDefinition> = {}): CardDefinition {
  return { id, kind: 'card', name: `卡片 ${id}`, description: '', author: 'a', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 3, hyper: false, scripts: [], ...extra } as CardDefinition;
}
function map(id: string, extra: Partial<MapDefinition> = {}): MapDefinition {
  return { id, kind: 'map', name: `地图 ${id}`, description: '', author: 'a', revision: 1, panels: [], spawns: {}, wildIds: [], bossId: '', events: [], scripts: [], ...extra } as MapDefinition;
}
function character(id: string, hyperId?: string, extra: Record<string, unknown> = {}): Definition {
  return { id, kind: 'character', name: `角色 ${id}`, description: '', author: 'a', revision: 1, role: 'player', hp: 5, handKeep: 3, cardUses: 1,
    atk: 3, def: 2, evd: 1, rec: 1, stars: 20, hyperId, scripts: [], ...extra } as unknown as Definition;
}

describe('import selection dependency closure (FB-042)', () => {
  it('collects references from scripts, node graphs and structural fields', () => {
    const booster = card('card-a', {
      // 脚本通道：grantReserve / endReserve / consumeReserve / reserveLayers 的 reserveId、giveCard 的 cardId。
      scripts: [
        { event: 'onPlay', id: 's1', body: [
          { op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'res-1', duration: { op: 'literal', value: 3 }, layers: { op: 'literal', value: 1 } },
          { op: 'giveCard', target: { op: 'context', key: 'self' }, cardId: 'card-b' },
        ] },
        { event: 'turnEnd', id: 's2', body: [{ op: 'consumeReserve', target: { op: 'context', key: 'self' }, reserveId: 'res-2', mode: 'layers', amount: { op: 'literal', value: 1 } }] },
      ],
      // 节点图通道：config 里的固定 ID、$ref 与「查找对象」用数据线接进来的 ID。
      effectGraph: { version: 2, graphs: [{ id: 'g', name: '使用', kind: 'event', hook: 'onPlay', inputs: [], outputs: [], nodes: [
        { id: 'e', type: 'entry', position: { x: 0, y: 0 }, config: {}, values: {} },
        { id: 'n1', type: 'action:endReserve', position: { x: 10, y: 0 }, config: { reserveId: 'res-3' }, values: {} },
        { id: 'n2', type: 'lookup', position: { x: 20, y: 0 }, config: { object: 'character' }, values: { id: 'char-1' } },
        { id: 'n4', type: 'lookup', position: { x: 25, y: 0 }, config: { object: 'reserveDefinition', id: 'res-4' }, values: {} },
        { id: 'n5', type: 'lookup', position: { x: 28, y: 0 }, config: { object: 'map' }, values: { id: { op: 'literal', value: 'map-9' } as never } },
        { id: 'n3', type: 'action:log', position: { x: 30, y: 0 }, config: {}, values: { text: { $ref: 'cardDefinition', id: 'card-c' } } },
      ], edges: [] }], variables: [], records: [] },
    });
    expect(definitionReferenceIds(booster).sort()).toEqual(['card-b', 'card-c', 'char-1', 'map-9', 'res-1', 'res-2', 'res-3', 'res-4']);

    const stage = map('map-1', { bossId: 'boss-1', wildIds: ['wild-1', 'wild-2'], mineCardId: 'card-d', sporeCardIds: ['card-e'] });
    expect(definitionReferenceIds(stage).sort()).toEqual(['boss-1', 'card-d', 'card-e', 'wild-1', 'wild-2']);
    expect(definitionReferenceIds(character('hero-1', 'hyper-1'))).toEqual(['hyper-1']);
  });

  it('ignores self references and inline reserves, which travel with their own work', () => {
    const inline = reserve('res-inline', '卡内储备');
    const owner = card('card-own', {
      inlineReserves: [inline],
      scripts: [{ event: 'onPlay', id: 's', body: [
        { op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'res-inline', duration: { op: 'literal', value: 1 }, layers: { op: 'literal', value: 1 } },
        { op: 'giveCard', target: { op: 'context', key: 'self' }, cardId: 'card-own' },
      ] }],
    });
    expect(definitionReferenceIds(owner)).toEqual([]);
    // FB-054：角色的卡内储备同样随本体走，不因「自己引用自己那份」多带一项，也不进引用闭包。
    const hero = character('hero-own', undefined, {
      inlineReserves: [reserve('res-hero', '角色的卡内储备')],
      scripts: [{ event: 'chapterStart', id: 's', body: [
        { op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'res-hero', duration: { op: 'literal', value: 1 }, layers: { op: 'literal', value: 1 } },
        { op: 'giveCard', target: { op: 'context', key: 'self' }, cardId: 'hero-own' },
      ] }],
    });
    expect(definitionReferenceIds(hero)).toEqual([]);
  });

  it('pulls referenced candidates along, but not ones the local library already has', () => {
    const users = card('card-user', { scripts: [{ event: 'onPlay', id: 's', body: [
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'res-fresh', duration: { op: 'literal', value: 1 }, layers: { op: 'literal', value: 1 } },
      { op: 'giveCard', target: { op: 'context', key: 'self' }, cardId: 'res-old' },
    ] }] });
    const candidates = [users, reserve('res-fresh'), card('res-old')];
    const existingLibrary = new Set(['res-old']);
    // 只勾了「用得到别人的那张卡」：包内没有的引用被自动带上，库里已有替身的那份不必强带。
    const { selected, auto } = importReferenceClosure(candidates, new Set(['card-user']), existingLibrary);
    expect([...selected].sort()).toEqual(['card-user', 'res-fresh']);
    expect([...auto]).toEqual(['res-fresh']);
    // 库里没有替身时，同一份引用就必须跟着进来了。
    const strict = importReferenceClosure(candidates, new Set(['card-user']), new Set());
    expect([...strict.selected].sort()).toEqual(['card-user', 'res-fresh', 'res-old']);
    expect([...strict.auto].sort()).toEqual(['res-fresh', 'res-old']);
    // 什么都不勾 → 什么都不进，面板上「取消」就是这条路。
    const none = importReferenceClosure(candidates, new Set(), new Set());
    expect(none.selected.size).toBe(0);
    expect(none.auto.size).toBe(0);
  });

  it('keeps the overwrite-released reference out unless another new work needs it', () => {
    // 需求里那句「默认不勾选会导致覆盖的作品，除非有其它新作品引用了更新的老作品」：
    // new-a 覆盖库里的 res-old（默认不勾），new-b 引用它 → 只要 new-b 被勾上，res-old 就被自动带回来。
    const freshReserve = reserve('res-old');
    const user = card('card-new-b', { scripts: [{ event: 'onPlay', id: 's', body: [
      { op: 'grantReserve', target: { op: 'context', key: 'self' }, reserveId: 'res-old', duration: { op: 'literal', value: 1 }, layers: { op: 'literal', value: 1 } },
    ] }] });
    const candidates = [freshReserve, user];
    const withUser = importReferenceClosure(candidates, new Set(['card-new-b']), new Set());
    expect([...withUser.selected].sort()).toEqual(['card-new-b', 'res-old']);
    expect([...withUser.auto]).toEqual(['res-old']);
    const withoutUser = importReferenceClosure(candidates, new Set<string>(), new Set());
    expect(withoutUser.selected.size).toBe(0);
    // 取消引用它的那一项，被引用的那份就跟着松开了（面板说明里写的就是这件事）。
    const released = importReferenceClosure(candidates, new Set(['res-old']), new Set());
    expect([...released.selected]).toEqual(['res-old']);
    expect(released.auto.size).toBe(0);
  });

  it('builds one submittable pack from the picked works only', () => {
    const candidates = [card('card-1'), card('card-2'), reserve('res-3')];
    const pack = pickPack('批量导入', candidates, new Set(['card-1', 'res-3']));
    expect(pack?.definitions.map(definition => definition.id)).toEqual(['card-1', 'res-3']);
    expect(pack?.format).toBe('orange-forge');
    expect(() => validatePack(pack)).not.toThrow();
    // 一项都没勾时不建包（validatePack 要求 definitions 至少 1 项）。
    expect(pickPack('批量导入', candidates, new Set())).toBeUndefined();
  });
});
