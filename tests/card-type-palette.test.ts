import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD_TYPE_HUES, HYPER_HUE, NEUTRAL_HUE, STARTER_HUE, cardHueStyle, workHue } from '../src/shared/cardTypePalette';
import { blankHyperDefinition } from '../src/shared/blankHyper';
import type { CardType, Catalog } from '../src/shared/types';

// FB-109（真人 2026-11-25 01:21）：「加大不同种类卡片之间颜色的视觉差距（增益-绿、事件-蓝、陷阱-紫、
// 礼物-粉、战斗-黄、旗帜-红、hyper-与具体类型无关一律橙色），并在各种需要显示卡面的地方的背景处也增加颜色区分
// （但此处要保证可读性，颜色需要明显更浅）」。
// 这里钉三层：色相表本身落在点名的那一档、彼此拉得开；Hyper 覆盖种类；样式里「四周比卡图更浅」。
// 改前那六条 `.art-*` 的底色实测都在 #e1e9dd～#eee8d3 这一小片（见本页 DEV-118 那条），钉不住差距，
// 所以判据换成色相角距离＋样式里的明度差。

const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const presentation = readFileSync(new URL('../src/components/game-presentation.css', import.meta.url), 'utf8');

/** 真人点名的七档名字各自落在哪一段色相（红那一档跨 0）；DEV-205 的起步卡青色也钉一段；FB-143 的场地卡深绿也钉一段。 */
const BANDS: Record<CardType | 'hyper' | 'starter', [number, number, string]> = {
  boost: [90, 170, '绿'],
  event: [190, 250, '蓝'],
  trap: [250, 300, '紫'],
  gift: [300, 345, '粉'],
  battle: [45, 70, '黄'],
  banner: [345, 15, '红'],
  hyper: [15, 45, '橙'],
  starter: [150, 200, '青'],
  field: [90, 170, '深绿'],
};

function inBand(hue: number, from: number, to: number) {
  return from <= to ? hue >= from && hue <= to : hue >= from || hue <= to;
}

/** 色环上两个色相的最短夹角（0–180）。 */
function hueDistance(left: number, right: number) {
  const raw = Math.abs(left - right);
  return Math.min(raw, 360 - raw);
}

const TYPES = Object.keys(CARD_TYPE_HUES) as CardType[];
const card = (cardType: CardType, hyper = false, starter = false) => ({ kind: 'card' as const, cardType, hyper, starter });

describe('card kinds get hues the reporter named (FB-109)', () => {
  it('puts every kind in the colour band the reporter named', () => {
    for (const type of TYPES) {
      const [from, to, name] = BANDS[type];
      expect(inBand(CARD_TYPE_HUES[type], from, to), `${type} 应该是${name}`).toBe(true);
    }
    const [from, to, name] = BANDS.hyper;
    expect(inBand(HYPER_HUE, from, to), `hyper 应该是${name}`).toBe(true);
    const [starterFrom, starterTo, starterName] = BANDS.starter;
    expect(inBand(STARTER_HUE, starterFrom, starterTo), `starter 应该是${starterName}`).toBe(true);
  });

  it('keeps the nine hues far enough apart to tell at a glance', () => {
    const entries = [...TYPES.map(type => [type, CARD_TYPE_HUES[type]] as const), ['hyper', HYPER_HUE] as const, ['starter', STARTER_HUE] as const];
    for (let left = 0; left < entries.length; left++) {
      for (let right = left + 1; right < entries.length; right++) {
        const [nameLeft, hueLeft] = entries[left];
        const [nameRight, hueRight] = entries[right];
        // 改前六档彼此只差几度到十几度（增益 vs 旗帜实测 12），肉眼分不出；至少 18 度才不会再挤成一团。
        expect(hueDistance(hueLeft, hueRight), `${nameLeft} 与 ${nameRight} 挤在一起`).toBeGreaterThanOrEqual(18);
      }
    }
    expect(NEUTRAL_HUE).not.toBe(HYPER_HUE);
  });

  it('paints a hyper card orange whatever its card type is', () => {
    for (const type of TYPES) {
      expect(workHue(card(type, true))).toBe(HYPER_HUE);
      // 不带 hyper 标记时才按种类上色。
      expect(workHue(card(type, false))).toBe(CARD_TYPE_HUES[type]);
      expect(workHue(card(type))).toBe(CARD_TYPE_HUES[type]);
    }
  });

  it('paints a starter card cyan whatever its card type is (DEV-205)', () => {
    for (const type of TYPES) {
      expect(workHue(card(type, false, true))).toBe(STARTER_HUE);
      // 起步卡与 Hyper 互斥（内容校验挡着），色相表这边 starter 优先读，两者不会同时为真。
      expect(workHue(card(type, true, true))).toBe(STARTER_HUE);
      expect(workHue(card(type, false, false))).toBe(CARD_TYPE_HUES[type]);
    }
    expect(cardHueStyle(card('trap', false, true))).toEqual({ '--card-h': String(STARTER_HUE) });
  });

  it('colours the built-in blank hyper card like the real one (FB-052 stays distinguishable by badge)', () => {
    const blank = blankHyperDefinition({ cards: {}, characters: {} } as Catalog, undefined);
    expect(blank.hyper).toBe(true);
    expect(workHue(blank)).toBe(HYPER_HUE);
  });

  it('gives non-card works their own hues and falls back when there is nothing to read', () => {
    expect(workHue({ kind: 'character' })).not.toBe(HYPER_HUE);
    expect(workHue({ kind: 'map' })).not.toBe(HYPER_HUE);
    expect(workHue({ kind: 'reserve' })).toBe(NEUTRAL_HUE);
    expect(workHue(undefined)).toBe(NEUTRAL_HUE);
    expect(cardHueStyle(card('trap'))).toEqual({ '--card-h': String(CARD_TYPE_HUES.trap) });
  });

  it('drives every surface from that one hue and keeps the surrounding face lighter', () => {
    // 卡图这一块：改前六条 `.art-*` 各写一组 hex，现在只剩色相变量＋一档明度。
    expect(styles, '`.art-*` 那六条各写 hex 的旧做法不该回来').not.toMatch(/\.art-(?:boost|battle|trap|event|gift|banner|field|character|map)\{background:/);
    const art = styles.match(/\.card-art\{[^}]*background:hsl\(var\(--card-h,\d+\)\s+(\d+)%\s+(\d+)%\)/);
    const hand = styles.match(/\.hand-card\{[^}]*background:hsl\(var\(--card-h,\d+\)\s+(\d+)%\s+(\d+)%\)/);
    const work = styles.match(/\.work-card\{[^}]*background:hsl\(var\(--card-h,\d+\)\s+(\d+)%\s+(\d+)%\)/);
    const cue = presentation.match(/\.cue-card-face\s*\{[^}]*background:\s*hsl\(var\(--card-h,\s*\d+\)\s+(\d+)%\s+(\d+)%\)/);
    const dot = styles.match(/\.card-type-dot\{[^}]*background:hsl\(var\(--card-h,\d+\)\s+(\d+)%\s+(\d+)%\)/);
    for (const [name, match] of [['.card-art', art], ['.hand-card', hand], ['.work-card', work], ['.cue-card-face', cue], ['.card-type-dot', dot]] as const) {
      expect(match, `${name} 应读 --card-h 上色`).not.toBeNull();
    }
    // 「四周的背景要明显更浅」：卡面容器比卡图那一块至少浅 5 个明度点（这里实测 98 对 90）。
    const artLightness = Number(art![2]);
    expect(Number(hand![2])).toBeGreaterThanOrEqual(artLightness + 5);
    expect(Number(work![2])).toBeGreaterThanOrEqual(artLightness + 5);
    expect(Number(cue![2])).toBeGreaterThanOrEqual(artLightness + 5);
    // 可读性：卡面里头的正文是深色字（--ink #344439 一档），所以四周底色必须留在 95 明度以上。
    expect(Number(hand![2])).toBeGreaterThanOrEqual(95);
    expect(Number(work![2])).toBeGreaterThanOrEqual(95);
  });

  it('puts the hue on the elements that show a card face, not only on the artwork', () => {
    const handCard = readFileSync(new URL('../src/components/HandCard.tsx', import.meta.url), 'utf8');
    const row = readFileSync(new URL('../src/workshop/Workshop.tsx', import.meta.url), 'utf8');
    const art = readFileSync(new URL('../src/components/CardArt.tsx', import.meta.url), 'utf8');
    const cue = readFileSync(new URL('../src/components/GamePresentation.tsx', import.meta.url), 'utf8');
    for (const [name, source] of [['HandCard', handCard], ['Workshop 作品库那一行', row], ['CardArt', art], ['出卡那块卡面', cue]] as const) {
      expect(source, `${name} 应挂 cardHueStyle`).toMatch(/cardHueStyle\(/);
    }
  });
});
