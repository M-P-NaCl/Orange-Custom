import { describe, expect, it } from 'vitest';
import { validatePack } from '../src/shared/content';
import {
  BACKGROUND_SCALE_MAX,
  BACKGROUND_SCALE_MIN,
  BACKGROUND_TINT_DEFAULT_OPACITY,
  backgroundGeometry,
  backgroundTileSize,
  fieldBackgroundGeometry,
  isValidBackgroundUrl,
  normalizeBackground,
} from '../src/shared/mapBackground';
import { samplePack } from '../src/shared/sample';
import type { CardDefinition, FieldBackground, MapBackground } from '../src/shared/types';

// DEV-173（真人 2026-12-09）：地图「背景图片」——作品文件只存链接与摆放参数，几何在
// shared/mapBackground.ts 一处算、渲染在 components/MapBackground.tsx 一处收口。
// 这里钉的是纯几何与保存校验那一侧的口径：对局棋盘与编辑器画布读的是同一份，所以这两处钉死＝两处相同。
const layout = { left: 0, top: 0, right: 900, bottom: 760 };
const natural = { width: 200, height: 100 };
const config = (patch: Partial<MapBackground> = {}): MapBackground =>
  ({ url: 'https://example.com/bg.png', scale: 1, tile: false, offsetX: 0, offsetY: 0, ...patch });

describe('DEV-173：背景图片的链接口径与缺省收口', () => {
  it('accepts http(s) links and absolute paths, rejects everything else', () => {
    expect(isValidBackgroundUrl('https://example.com/bg.png')).toBe(true);
    expect(isValidBackgroundUrl('http://192.168.1.8:24567/bg.png')).toBe(true);
    expect(isValidBackgroundUrl('/assets/bg.png')).toBe(true);
    expect(isValidBackgroundUrl('data:image/webp;base64,AAAA')).toBe(false);
    expect(isValidBackgroundUrl('bg.png')).toBe(false);
    expect(isValidBackgroundUrl('')).toBe(false);
  });

  it('normalizes half-written drafts: missing fields fall back, scale clamps into range', () => {
    const normalized = normalizeBackground({ url: 'https://example.com/bg.png', scale: Number.NaN, tile: undefined as unknown as boolean, offsetX: Number.NaN, offsetY: -5 } as MapBackground);
    expect(normalized).toEqual({ url: 'https://example.com/bg.png', scale: 1, tile: false, offsetX: 0, offsetY: -5, opacity: 1 });
    expect(normalizeBackground(config({ scale: 0.0001 })).scale).toBe(BACKGROUND_SCALE_MIN);
    expect(normalizeBackground(config({ scale: 999 })).scale).toBe(BACKGROUND_SCALE_MAX);
  });
});

// DEV-174（真人 2026-12-09 第二轮）：整体透明度／颜色蒙版两项简单调整——缺省＝不动，越界夹取。
// （同一波加过的亮度在 DEV-175 整条移除，这里不再钉它。）
describe('DEV-174：整体透明度与颜色蒙版的缺省与夹取', () => {
  it('fills the adjustments and clamps them into range', () => {
    expect(normalizeBackground(config())).toMatchObject({ opacity: 1 });
    expect(normalizeBackground(config()).tint).toBeUndefined();
    expect(normalizeBackground(config({ opacity: 5 })).opacity).toBe(1);
    expect(normalizeBackground(config({ opacity: -1 })).opacity).toBe(0);
    expect(normalizeBackground(config({ opacity: 0.4 })).opacity).toBe(0.4);
  });

  it('clamps the tint strength and keeps the color untouched', () => {
    expect(normalizeBackground(config({ tint: { color: '#dc8555', opacity: Number.NaN } })).tint)
      .toEqual({ color: '#dc8555', opacity: BACKGROUND_TINT_DEFAULT_OPACITY });
    expect(normalizeBackground(config({ tint: { color: '#dc8555', opacity: 3 } })).tint?.opacity).toBe(1);
    expect(normalizeBackground(config({ tint: { color: '#dc8555', opacity: -2 } })).tint?.opacity).toBe(0);
  });
});

describe('DEV-173：摆放几何（对局与编辑器同一份）', () => {
  it('scales tiles by the image natural size', () => {
    expect(backgroundTileSize(natural, 1)).toEqual({ width: 200, height: 100 });
    expect(backgroundTileSize(natural, 2.5)).toEqual({ width: 500, height: 250 });
    expect(backgroundTileSize(natural, BACKGROUND_SCALE_MIN)).toEqual({ width: 2, height: 1 });
  });

  it('places a single image at the rect origin plus its offsets, uniformly scaled', () => {
    expect(backgroundGeometry(config({ offsetX: 40, offsetY: -25 }), natural, layout))
      .toEqual({ kind: 'single', x: 40, y: -25, width: 200, height: 100 });
    expect(backgroundGeometry(config({ scale: 2 }), natural, layout))
      .toEqual({ kind: 'single', x: 0, y: 0, width: 400, height: 200 });
  });

  it('tiles with the grid origin at the rect origin plus the phase offsets', () => {
    expect(backgroundGeometry(config({ tile: true, scale: 0.5, offsetX: 12, offsetY: 7 }), natural, layout))
      .toEqual({ kind: 'tile', x: 12, y: 7, width: 100, height: 50 });
  });

  it('offsets are relative to the board rect, whatever rect the two hosts pass', () => {
    const shifted = { left: -90, top: -40, right: 900, bottom: 760 };
    expect(backgroundGeometry(config({ offsetX: 10 }), natural, shifted))
      .toEqual({ kind: 'single', x: -80, y: -40, width: 200, height: 100 });
  });

  it('draws nothing until the natural size is known, and never for a degenerate image', () => {
    expect(backgroundGeometry(config(), undefined, layout)).toBeUndefined();
    expect(backgroundGeometry(config(), { width: 0, height: 0 }, layout)).toBeUndefined();
  });
});

describe('DEV-173：保存校验那一侧', () => {
  const mapOf = (pack: ReturnType<typeof samplePack>) => pack.definitions.find(item => item.kind === 'map')!;

  it('keeps old maps without a background valid and unchanged', () => {
    const pack = samplePack();
    const validated = validatePack(pack);
    expect(mapOf(validated).background).toBeUndefined();
  });

  it('round-trips a full background config through the pack', () => {
    const pack = samplePack();
    (mapOf(pack) as { background?: MapBackground }).background = config({ tile: true, scale: 1.5, offsetX: -30, offsetY: 18 });
    const validated = validatePack(pack);
    expect(mapOf(validated).background).toEqual(config({ tile: true, scale: 1.5, offsetX: -30, offsetY: 18 }));
  });

  it('fills the defaults when only the link is given', () => {
    const pack = samplePack();
    (mapOf(pack) as { background?: MapBackground }).background = { url: 'https://example.com/bg.png' } as MapBackground;
    const validated = validatePack(pack);
    expect(mapOf(validated).background).toEqual(config());
  });

  it('rejects a link that is not a network connection or absolute path', () => {
    const pack = samplePack();
    (mapOf(pack) as { background?: MapBackground }).background = { url: 'bg.png', scale: 1, tile: false, offsetX: 0, offsetY: 0 };
    expect(() => validatePack(pack)).toThrow('背景图片的链接无效');
  });

  it('round-trips the DEV-174 adjustments through the pack', () => {
    const pack = samplePack();
    (mapOf(pack) as { background?: MapBackground }).background = { ...config(), opacity: 0.4, tint: { color: '#dc8555', opacity: 0.6 } };
    expect(mapOf(validatePack(pack)).background).toEqual({ ...config(), opacity: 0.4, tint: { color: '#dc8555', opacity: 0.6 } });
  });

  it('rejects a tint color that is not #rrggbb and a strength out of range', () => {
    const pack = samplePack();
    (mapOf(pack) as { background?: MapBackground }).background = { ...config(), tint: { color: 'orange', opacity: 0.5 } };
    expect(() => validatePack(pack)).toThrow();
    const other = samplePack();
    (mapOf(other) as { background?: MapBackground }).background = { ...config(), tint: { color: '#dc8555', opacity: 1.5 } };
    expect(() => validatePack(other)).toThrow();
  });
});

describe('FB-143：场地背景图片的等比铺满几何与保存校验', () => {
  const viewRect = { x: -40, y: -20, width: 880, height: 540 };
  const fieldBg = (url = 'https://example.com/field.png'): FieldBackground => ({ url });
  const fieldCard = (extra: Record<string, unknown>): CardDefinition => ({
    id: 'fb143-field', kind: 'card', name: '场地卡', author: '', revision: 1, description: '', scripts: [],
    cardType: 'field', cost: 0, level: 1, maxCopies: 1, hyper: false, ...extra,
  } as CardDefinition);

  it('covers the display rect by scaling the long side and centres the crop', () => {
    // 横图：宽 880 / 200 = 4.4，高 540 / 100 = 5.4 → 取 5.4（长边贴合），宽 1080 超出 rect 居中裁切。
    expect(fieldBackgroundGeometry(fieldBg(), { width: 200, height: 100 }, viewRect))
      .toEqual({ x: -140, y: -20, width: 1080, height: 540 });
    // 竖图：宽 880 / 100 = 8.8，高 540 / 200 = 2.7 → 取 8.8，高 1760 居中裁切。
    expect(fieldBackgroundGeometry(fieldBg(), { width: 100, height: 200 }, viewRect))
      .toEqual({ x: -40, y: -630, width: 880, height: 1760 });
    // 原始尺寸未知或退化时不画。
    expect(fieldBackgroundGeometry(fieldBg(), undefined, viewRect)).toBeUndefined();
    expect(fieldBackgroundGeometry(fieldBg(), { width: 0, height: 0 }, viewRect)).toBeUndefined();
    expect(fieldBackgroundGeometry(fieldBg(), { width: 200, height: 100 }, { x: 0, y: 0, width: 0, height: 0 })).toBeUndefined();
  });

  it('round-trips a field background through the pack and rejects invalid links or extra fields', () => {
    const pack = { format: 'orange-forge' as const, version: 8, name: 'FB-143', definitions: [
      fieldCard({ background: fieldBg() }),
      fieldCard({ id: 'fb143-plain' }),
    ] };
    const validated = validatePack(pack);
    expect((validated.definitions.find(item => item.id === 'fb143-field') as CardDefinition).background).toEqual(fieldBg());
    expect('background' in validated.definitions.find(item => item.id === 'fb143-plain')!).toBe(false);
    expect(() => validatePack({ ...pack, definitions: [fieldCard({ background: { url: 'field.png' } })] })).toThrow('背景图片的链接无效');
    expect(() => validatePack({ ...pack, definitions: [fieldCard({ background: { url: 'https://example.com/field.png', tile: true } })] })).toThrow();
  });

  it('round-trips the map-style color mask and fills its default strength', () => {
    const pack = { format: 'orange-forge' as const, version: 8, name: 'field background tint', definitions: [
      fieldCard({ background: { url: 'https://example.com/field.png', tint: { color: '#dc8555', opacity: 0.6 } } }),
    ] };
    const validated = validatePack(pack);
    expect((validated.definitions.find(item => item.id === 'fb143-field') as CardDefinition).background)
      .toEqual({ url: 'https://example.com/field.png', tint: { color: '#dc8555', opacity: 0.6 } });

    const defaulted = validatePack({ ...pack, definitions: [fieldCard({ background: { url: 'https://example.com/field.png', tint: { color: '#dc8555' } } })] });
    expect((defaulted.definitions.find(item => item.id === 'fb143-field') as CardDefinition).background?.tint)
      .toEqual({ color: '#dc8555', opacity: BACKGROUND_TINT_DEFAULT_OPACITY });
    expect(() => validatePack({ ...pack, definitions: [fieldCard({ background: { url: 'https://example.com/field.png', tint: { color: 'orange', opacity: 0.5 } } })] })).toThrow();
    expect(() => validatePack({ ...pack, definitions: [fieldCard({ background: { url: 'https://example.com/field.png', tint: { color: '#dc8555', opacity: 1.5 } } })] })).toThrow();
  });
});
