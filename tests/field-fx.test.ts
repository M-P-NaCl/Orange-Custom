import { describe, expect, it } from 'vitest';
import {
  FIELD_FX_DRAW_ORDER, FIELD_FX_KINDS, FIELD_FX_MAX_KINDS, FIELD_FX_PARTICLE_COUNTS,
  fieldFxContent, fieldFxDensity, fieldFxLayers, fieldFxParticleCount, fieldFxParticles, fieldFxUsesContent,
} from '../src/shared/fieldFx';
import type { CardDefinition, Definition, FieldFx, ReserveDefinition } from '../src/shared/types';

/**
 * FB-137（真人 2026-12-14「给全局效果增加场地特效」，DEV-192）：场地特效那份**数据与几何**的走查。
 * 与 `display-effects.test.ts` 同一条分工：这份模块只画不判（引擎一字未改），判据全在
 * 「哪几帧在场、同种怎么合并、几类封顶、内容取自哪件定义、粒子摆在哪儿」这几条上；
 * 真实渲染与豁免闸门那些面在浏览器走查里钉（`tests/e2e/app-sandbox.spec.ts`）。
 */

function globalFx(id: string, fieldFx: FieldFx, extra: Partial<ReserveDefinition> = {}): ReserveDefinition {
  return { id, kind: 'global', name: `全局 ${id}`, author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], fieldFx, ...extra } as ReserveDefinition;
}
function bareGlobal(id: string, extra: Partial<ReserveDefinition> = {}): ReserveDefinition {
  return { id, kind: 'global', name: `全局 ${id}`, author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], ...extra } as ReserveDefinition;
}
function reserveWithFx(id: string, fieldFx: FieldFx): ReserveDefinition {
  return { id, kind: 'reserve', name: `储备 ${id}`, author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], fieldFx } as ReserveDefinition;
}
function fieldCard(id: string, fieldFx?: FieldFx): CardDefinition {
  return { id, kind: 'card', name: `场地 ${id}`, author: '', revision: 1, description: '', scripts: [], cardType: 'field', cost: 0, level: 1, maxCopies: 1, hyper: false, ...(fieldFx ? { fieldFx } : {}) } as CardDefinition;
}
/** 一份「按 ID 反查定义」的目录（Board 那边传的是 `withDisplayOwnerImage(findReserve)`，形状一样）。 */
function lookupOf(...definitions: Definition[]) {
  const map = new Map(definitions.map(item => [item.id, item]));
  return (id: string) => map.get(id);
}

describe('field effects (FB-137)', () => {
  it('draws only global works that configure fieldFx — reserves and bare globals stay out', () => {
    const rain = globalFx('fx-rain', { kind: 'rain', tone: 'blue', source: 'image' });
    const bare = bareGlobal('fx-bare');
    const plain = reserveWithFx('fx-reserve', { kind: 'snow', tone: 'white', source: 'image' });
    const layers = fieldFxLayers({
      reserves: [{ definitionId: rain.id, layers: 1 }, { definitionId: bare.id, layers: 1 }, { definitionId: plain.id, layers: 1 }],
      lookup: lookupOf(rain, bare, plain),
    });
    // 「配了才有」且只对 kind:'global'：储备作品带着这一条不画（与卡片带 display 的惰性口径一致）。
    expect(layers.map(layer => layer.definitionId)).toEqual([rain.id]);
    // 查不到定义也静默跳过，不抛错。
    expect(fieldFxLayers({ reserves: [{ definitionId: 'fx-ghost', layers: 1 }], lookup: lookupOf(rain) })).toEqual([]);
    expect(fieldFxLayers({ reserves: [], lookup: lookupOf(rain) })).toEqual([]);
    expect(fieldFxLayers({ lookup: lookupOf(rain) })).toEqual([]);
  });

  it('merges same-kind instances by the stacking rule and thickens density up to three tiers', () => {
    const stacked = globalFx('fx-stack', { kind: 'rain', tone: 'blue', source: 'image' }, { stacking: 'stack' });
    const crossed = globalFx('fx-cross', { kind: 'snow', tone: 'white', source: 'image' }, { stacking: 'cross' });
    const merged = fieldFxLayers({
      reserves: [
        { definitionId: stacked.id, layers: 2 }, { definitionId: stacked.id, layers: 3 },
        { definitionId: crossed.id, layers: 9 }, { definitionId: crossed.id, layers: 1 },
      ],
      lookup: lookupOf(stacked, crossed),
    });
    expect(merged.map(layer => [layer.kind, layer.count])).toEqual([['rain', 5], ['snow', 2]]);
    expect(merged.map(layer => layer.density)).toEqual([2, 1.5]);
    // 密度三档封顶：3 份与 10 份都是封顶那一档（画多少颗由 fieldFxParticleCount 与封顶现算）。
    expect(fieldFxDensity(1)).toBe(1);
    expect(fieldFxDensity(2)).toBe(1.5);
    expect(fieldFxDensity(3)).toBe(2);
    expect(fieldFxDensity(999)).toBe(2);
    // 同种合并时内容与配色取**最新**那份贡献实例的定义（真人拍板「以最新那份为准」）。
    const first = globalFx('fx-old', { kind: 'fog', tone: 'white', source: 'image' }, { stacking: 'cross' });
    const last = globalFx('fx-new', { kind: 'fog', tone: 'purple', source: 'image' }, { stacking: 'cross' });
    const latest = fieldFxLayers({
      reserves: [{ definitionId: first.id, layers: 1 }, { definitionId: last.id, layers: 1 }],
      lookup: lookupOf(first, last),
    });
    expect(latest).toHaveLength(1);
    expect([latest[0].definitionId, latest[0].tone, latest[0].count]).toEqual([last.id, 'purple', 2]);
  });

  it('treats an unfolded field card as the newest source and carries its owner seat (FB-143)', () => {
    // 同种：场地卡与全局雨合并成一帧，count 加 1，最新定义/配色取场地卡，席位色取展开者席位（seat）。
    const globalRain = globalFx('fx-global-rain', { kind: 'rain', tone: 'blue', source: 'image' }, { stacking: 'stack' });
    const fieldRain = fieldCard('fx-field-rain', { kind: 'rain', tone: 'seat', source: 'image' });
    const merged = fieldFxLayers({
      reserves: [{ definitionId: globalRain.id, layers: 2 }],
      field: { definitionId: fieldRain.id, seat: 3 },
      lookup: lookupOf(globalRain, fieldRain),
    });
    expect(merged).toHaveLength(1);
    expect([merged[0].kind, merged[0].definitionId, merged[0].tone, merged[0].count, merged[0].density, merged[0].seat])
      .toEqual(['rain', 'fx-field-rain', 'seat', 3, 2, 3]);
    // 异种：场地卡算最新一份来源，必进三类上限；最早的全局类被挤掉，留下的照固定层序排。
    const kinds = ['rain', 'snow', 'fog', 'stars'] as const;
    const globals = kinds.map(kind => globalFx(`fx-${kind}`, { kind, tone: 'gold', source: 'image' }, { stacking: 'cross' }));
    const fieldFirefly = fieldCard('fx-field-firefly', { kind: 'firefly', tone: 'seat', source: 'image' });
    const kept = fieldFxLayers({
      reserves: globals.map(item => ({ definitionId: item.id, layers: 1 })),
      field: { definitionId: fieldFirefly.id, seat: 1 },
      lookup: lookupOf(...globals, fieldFirefly),
    });
    expect(kept).toHaveLength(FIELD_FX_MAX_KINDS);
    expect(kept.map(layer => layer.kind)).toEqual(['fog', 'firefly', 'stars']);
    expect(kept.find(layer => layer.kind === 'firefly')?.seat).toBe(1);
    // 场地卡没配 fieldFx 不画；查不到定义也静默跳过。
    const bare = fieldCard('fx-field-bare');
    expect(fieldFxLayers({ field: { definitionId: bare.id, seat: 0 }, lookup: lookupOf(bare) })).toEqual([]);
    expect(fieldFxLayers({ field: { definitionId: 'fx-field-ghost', seat: 0 }, lookup: lookupOf(bare) })).toEqual([]);
  });

  it('keeps at most the three newest kinds and drops the older ones', () => {
    const kinds = ['rain', 'snow', 'fog', 'stars'] as const;
    const defs = kinds.map(kind => globalFx(`fx-${kind}`, { kind, tone: 'gold', source: 'image' }, { stacking: 'cross' }));
    // 授予顺序＝reserves 数组顺序（引擎 push 到末尾）：rain 最早、stars 最新。
    const layers = fieldFxLayers({
      reserves: defs.map(item => ({ definitionId: item.id, layers: 1 })),
      lookup: lookupOf(...defs),
    });
    expect(layers).toHaveLength(FIELD_FX_MAX_KINDS);
    // 最新的三类（stars／fog／snow）留在场上，最早的 rain 当场不画；留下的照固定层序排。
    expect(layers.map(layer => layer.kind)).toEqual(['fog', 'snow', 'stars']);
    // 恰好三类时照旧全画（上限是「最多三类」，不是「满三类才挤」）。
    const three = fieldFxLayers({
      reserves: defs.slice(1).map(item => ({ definitionId: item.id, layers: 1 })),
      lookup: lookupOf(...defs.slice(1)),
    });
    expect(three.map(layer => layer.kind)).toEqual(['fog', 'snow', 'stars']);
  });

  it('orders layers by the fixed kind order regardless of grant order', () => {
    // 横幅先给、雾后给：合并清单仍照 FIELD_FX_DRAW_ORDER（雾在横幅前），与获得顺序无关；
    // 横幅由 Board 单独取出去画在低层（格子下方、背景图上方），清单里的位置不变。
    const banner = globalFx('fx-banner', { kind: 'iconBanner', tone: 'gold', source: 'text', text: '风暴' });
    const fog = globalFx('fx-fog', { kind: 'fog', tone: 'white', source: 'image' });
    const layers = fieldFxLayers({
      reserves: [{ definitionId: banner.id, layers: 1 }, { definitionId: fog.id, layers: 1 }],
      lookup: lookupOf(banner, fog),
    });
    expect(layers.map(layer => layer.kind)).toEqual(['fog', 'iconBanner']);
    expect(FIELD_FX_DRAW_ORDER.indexOf('fog')).toBeLessThan(FIELD_FX_DRAW_ORDER.indexOf('iconBanner'));
    // 追记拍板 2026-12-14 删「落叶」：八种。
    expect(FIELD_FX_KINDS).toHaveLength(8);
  });

  it('resolves icon content through the FB-120 ladder, and only for the three icon kinds', () => {
    const fieldFx = (source: FieldFx['source'], text?: string): FieldFx => ({ kind: 'iconFall', tone: 'gold', source, ...(text ? { text } : {}) });
    // ① 文本档且填了 → 原样用（首尾空白照 FB-120 去掉）。
    expect(fieldFxContent(fieldFx('text', '  🎁  '), { name: '甲' })).toEqual({ source: 'text', text: '🎁' });
    // ② 文本档留空（或只有空白）→ 作品图像。
    expect(fieldFxContent(fieldFx('text', '   '), { name: '甲', image: 'data:image/webp;base64,AAAA' })).toEqual({ source: 'image', image: 'data:image/webp;base64,AAAA' });
    // ③ 都没有 → 作品名第一个码点顶上。
    expect(fieldFxContent(fieldFx('text'), { name: '风暴将至' })).toEqual({ source: 'image', glyph: '风' });
    expect(fieldFxContent(fieldFx('image'), { name: '甲' })).toEqual({ source: 'image', glyph: '甲' });
    // 六件矢量不读内容；图文三件才读。
    expect(fieldFxUsesContent('iconFall')).toBe(true);
    expect(fieldFxUsesContent('iconRise')).toBe(true);
    expect(fieldFxUsesContent('iconBanner')).toBe(true);
    expect(fieldFxUsesContent('rain')).toBe(false);
    const vector = fieldFxLayers({ reserves: [{ definitionId: 'fx-rain', layers: 1 }], lookup: lookupOf(globalFx('fx-rain', { kind: 'rain', tone: 'blue', source: 'text', text: '雨' })) });
    expect(vector[0].content).toBeUndefined();
    const icon = fieldFxLayers({ reserves: [{ definitionId: 'fx-icon', layers: 1 }], lookup: lookupOf(globalFx('fx-icon', { kind: 'iconRise', tone: 'gold', source: 'text', text: '灵' })) });
    expect(icon[0].content).toEqual({ source: 'text', text: '灵' });
  });

  it('caps particle counts per kind and always one banner', () => {
    expect(fieldFxParticleCount('rain', 1)).toBe(FIELD_FX_PARTICLE_COUNTS.rain.base);
    expect(fieldFxParticleCount('rain', 1.5)).toBe(39);
    expect(fieldFxParticleCount('rain', 2)).toBe(FIELD_FX_PARTICLE_COUNTS.rain.cap);
    // 雾带加到封顶就停（3 带×2＝6，被封顶截到 5）。
    expect(fieldFxParticleCount('fog', 2)).toBe(FIELD_FX_PARTICLE_COUNTS.fog.cap);
    expect(fieldFxParticleCount('iconBanner', 2)).toBe(1);
  });

  it('lays out particles deterministically inside the viewport, and differently per definition', () => {
    const rect = { x: -40, y: -20, width: 880, height: 540 };
    const layer = { kind: 'snow' as const, definitionId: 'fx-snow', tone: 'white' as const, count: 1, density: 2 };
    const first = fieldFxParticles(layer, rect);
    const second = fieldFxParticles(layer, rect);
    // 确定性：同一份输入两次跑一字不差（LAN 两端、刷新页面都照这份画）。
    expect(first).toEqual(second);
    expect(first).toHaveLength(FIELD_FX_PARTICLE_COUNTS.snow.cap);
    // 粒子都落在视口（含出屏余量）之内，行程与相位都是数不是 NaN。
    for (const particle of first) {
      expect(particle.x).toBeGreaterThanOrEqual(rect.x - 1);
      expect(particle.x).toBeLessThanOrEqual(rect.x + rect.width + 1);
      expect(Number.isFinite(particle.travel)).toBe(true);
      expect(particle.delay).toBeGreaterThanOrEqual(0);
      expect(particle.duration).toBeGreaterThan(0);
    }
    // 不同定义各摆各的（种子带定义 ID），不会两台机器各画一列一样的。
    const other = fieldFxParticles({ ...layer, definitionId: 'fx-snow-2' }, rect);
    expect(other.map(particle => `${particle.x}:${particle.y}`)).not.toEqual(first.map(particle => `${particle.x}:${particle.y}`));
    // 追记 2026-12-14（雨斜落／雪飘摆）：雨那一颗的横向行程是恒定斜移、约行程的 12–18%（丝身照
    // 同一角度倾斜；追记三 19:0x 方向反向、量不变）；雪是 20–44px 的飘摆幅度（摆挂内层独立通道、
    // 周期 1200ms；追记四 19:0x 放大摆幅并让垂直下落慢一半——时长 6000–10000ms）。
    const rain = fieldFxParticles({ kind: 'rain', definitionId: 'fx-rain', tone: 'blue', count: 1, density: 1 }, rect);
    expect(rain).toHaveLength(FIELD_FX_PARTICLE_COUNTS.rain.base);
    for (const particle of rain) {
      const ratio = particle.sway / particle.travel;
      expect(ratio).toBeLessThanOrEqual(-0.11);
      expect(ratio).toBeGreaterThanOrEqual(-0.19);
      expect(particle.sway).toBeLessThan(0);
    }
    const flakes = fieldFxParticles({ kind: 'snow', definitionId: 'fx-snow', tone: 'white', count: 1, density: 1 }, rect);
    for (const particle of flakes) { expect(particle.sway).toBeGreaterThanOrEqual(20); expect(particle.sway).toBeLessThanOrEqual(44); expect(particle.duration).toBeGreaterThanOrEqual(6000); }
    // 追记拍板 2026-12-14：图文下落／上浮的图标／文本放大到约两倍（边长 9–12 → 18–24；
    // 文本档照粒子宽现缩，跟着一起大）。
    const fall = fieldFxParticles({ kind: 'iconFall', definitionId: 'fx-icon-fall', tone: 'gold', count: 1, density: 1 }, rect);
    expect(fall).toHaveLength(FIELD_FX_PARTICLE_COUNTS.iconFall.base);
    for (const particle of fall) { expect(particle.size).toBeGreaterThanOrEqual(18); expect(particle.size).toBeLessThanOrEqual(24); }
    const rise = fieldFxParticles({ kind: 'iconRise', definitionId: 'fx-icon-rise', tone: 'gold', count: 1, density: 1 }, rect);
    expect(rise).toHaveLength(FIELD_FX_PARTICLE_COUNTS.iconRise.base);
    for (const particle of rise) { expect(particle.size).toBeGreaterThanOrEqual(18); expect(particle.size).toBeLessThanOrEqual(24); }
    // 横幅恒一颗，且位置钉在视口正中一带、横越整块区域。
    const banner = fieldFxParticles({ kind: 'iconBanner', definitionId: 'fx-banner', tone: 'gold', count: 3, density: 2 }, rect);
    expect(banner).toHaveLength(1);
    expect(banner[0].travel).toBe(rect.width);
    expect(banner[0].y).toBeGreaterThan(rect.y);
  });
});
