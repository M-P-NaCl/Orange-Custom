import { describe, expect, it } from 'vitest';
import {
  DISPLAY_ANCHOR_Y, DISPLAY_BED_RADIUS, DISPLAY_DRIFT_ANGLES, DISPLAY_DRIFT_RADIUS, DISPLAY_ORBIT_COUNT, DISPLAY_ORBIT_PARTICLE,
  DISPLAY_ORBIT_RADIUS, DISPLAY_ORBIT_STEP, DISPLAY_PARTICLE_TEXT_FONT_MIN, DISPLAY_PARTICLE_TEXT_MAX_WIDTH,
  DISPLAY_COUNT_DIGIT_WIDTH, DISPLAY_COUNT_GAP, DISPLAY_COUNT_PAD_RIGHT, DISPLAY_COUNT_TIMES_WIDTH,
  displayTextWidth,
  DISPLAY_ROW_MAX_WIDTH, DISPLAY_SEAT_ANGLE_OFFSET, DISPLAY_TEXT_FONT_MAX, DISPLAY_TEXT_FONT_MIN,
  displayCarrierOf, displayChipContent, displayCodePoints, displayMarkerOf, displayOwnerImage, displayPillGeometry, resolveDisplayContent, seatDisplayMarkers, supportsDisplayEffect, withDisplayOwnerImage,
} from '../src/shared/displayEffects';
import type { CardDefinition, Definition, ReserveDefinition, WorkDisplay } from '../src/shared/types';

/**
 * FB-120（真人 2026-11-30，DEV-136）：作品「持有期间的展示」那份**数据与几何**的走查。
 * 这份模块只画不判（引擎一字未改），所以判据全在「谁该有几颗、每颗多大、排在哪儿」这几条上；
 * 真实渲染与点击不挡选择那些面在浏览器走查里钉（`tests/e2e/app-play.spec.ts`／`app-workshop.spec.ts`）。
 */

function reserve(id: string, extra: Partial<ReserveDefinition> = {}): ReserveDefinition {
  return { id, kind: 'reserve', name: `储备 ${id}`, author: '', revision: 1, description: '', stacking: 'stack', unit: 'turn', scripts: [], ...extra } as ReserveDefinition;
}
function card(id: string, cardType: CardDefinition['cardType'], extra: Partial<CardDefinition> = {}): CardDefinition {
  return { id, kind: 'card', name: `卡片 ${id}`, author: '', revision: 1, description: '', cardType, cost: 0, level: 1, maxCopies: 3, hyper: false, scripts: [], ...extra } as CardDefinition;
}
/** 一份「按 ID 反查定义」的目录（Board 那边传的是 `findReserve` ＋ `catalog.cards`，形状一样）。 */
function lookupOf(...definitions: Definition[]) {
  const map = new Map(definitions.map(item => [item.id, item]));
  return (id: string) => map.get(id);
}

describe('held-work display badges (FB-120)', () => {
  it('draws nothing until the author configures it, and only for reserves and GIFT cards', () => {
    const unset = reserve('fb120-unset');
    const boost = card('fb120-boost', 'boost', { display: { style: 'badge', source: 'image' } });
    const markers = seatDisplayMarkers({
      reserves: [{ definitionId: unset.id, layers: 2 }],
      gifts: [{ definitionId: boost.id, count: 3 }],
      lookup: lookupOf(unset, boost),
    });
    // ①「配了才有」：没配的储备不画；② 生效范围：非 GIFT 的卡哪怕配了也不画（工坊那两处控件也不给）。
    expect(markers).toEqual([]);
    // 「能不能配」看种类（工坊那一节显示与否），「画不画」看有没有配——没配的储备仍然有那一节，只是对局里什么都不画。
    expect(supportsDisplayEffect(unset)).toBe(true);
    expect(supportsDisplayEffect(boost)).toBe(false);
    expect(supportsDisplayEffect(card('fb120-gift', 'gift'))).toBe(true);
    expect(supportsDisplayEffect(reserve('fb120-r'))).toBe(true);
    expect(supportsDisplayEffect(card('fb120-battle', 'battle'))).toBe(false);
    expect(supportsDisplayEffect(card('fb120-banner', 'banner'))).toBe(false);
    expect(supportsDisplayEffect(undefined)).toBe(false);
  });

  it('merges layers, instances and held copies into one badge per work, counted', () => {
    const stacked = reserve('fb120-stack', { stacking: 'stack', display: { style: 'badge', source: 'image' } });
    const crossed = reserve('fb120-cross', { stacking: 'cross', display: { style: 'badge', source: 'image' } });
    const gift = card('fb120-gift', 'gift', { display: { style: 'badge', source: 'image' } });
    const markers = seatDisplayMarkers({
      reserves: [
        { definitionId: stacked.id, layers: 3 }, { definitionId: stacked.id, layers: 2 },
        { definitionId: crossed.id, layers: 1 }, { definitionId: crossed.id, layers: 1 },
      ],
      gifts: [{ definitionId: gift.id, count: 4 }],
      lookup: lookupOf(stacked, crossed, gift),
    });
    // 叠加型按层数之和（3＋2＝5），交叉型按实例数（两份＝2），GIFT 按手牌张数（4）。
    expect(markers.map(marker => [marker.definitionId, marker.count])).toEqual([
      ['fb120-cross', 2], ['fb120-stack', 5], ['fb120-gift', 4],
    ]);
    // 排序确定性：储备在前、GIFT 在后，同组按作品 ID 升序（上面那份输入顺序是打乱的），
    // 最要紧那份永远在贴近棋子的那一排（排布本身另有下面那条走查）。
    expect(markers[0].y).toBe(DISPLAY_ANCHOR_Y);
    // 只有一份时不标数字（界面上就不出现「×1」那种噪声）。
    const single = seatDisplayMarkers({ reserves: [{ definitionId: stacked.id, layers: 1 }], lookup: lookupOf(stacked) });
    expect(single[0].count).toBeUndefined();
    expect(single[0].shape).toBe('circle');
  });

  it('packs badges row by row without any cap, nearest row first (no "+N")', () => {
    const badge = (id: string, style: 'badge' | 'aura' = 'badge') =>
      reserve(id, { display: { style, source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const four = [badge('fb120-a'), badge('fb120-b'), badge('fb120-c'), badge('fb120-d')];
    const markers = seatDisplayMarkers({ reserves: four.map(item => ({ definitionId: item.id, layers: 1 })), lookup: lookupOf(...four) });
    const diameter = DISPLAY_BED_RADIUS * 2;
    // 四颗圆徽：一排最多三颗（3×10.4＋2×0.6＝32.4 在一格宽 34 之内，第四颗要 43.4），第四颗往上叠一排。
    expect(markers.map(marker => [marker.x, marker.y])).toEqual([
      [-11, DISPLAY_ANCHOR_Y], [0, DISPLAY_ANCHOR_Y], [11, DISPLAY_ANCHOR_Y], [0, DISPLAY_ANCHOR_Y - diameter - 1.6],
    ]);
    // 不封顶：既没有「＋N」那颗，颗数也不被砍。
    expect(markers.length).toBe(4);
    expect(markers.every(marker => marker.definitionId.startsWith('fb120-'))).toBe(true);
    // 光环那一档本体之外还有一圈（外沿 15.6），所以一排只装得下两颗；第三颗自己上一排。
    const three = [badge('fb120-x', 'aura'), badge('fb120-y', 'aura'), badge('fb120-z', 'aura')];
    const ringed = seatDisplayMarkers({ reserves: three.map(item => ({ definitionId: item.id, layers: 1 })), lookup: lookupOf(...three) });
    expect(ringed.map(marker => marker.y)).toEqual([DISPLAY_ANCHOR_Y, DISPLAY_ANCHOR_Y, DISPLAY_ANCHOR_Y - (7.8 * 2 + 1.6)]);
    expect(Math.max(...ringed.map(marker => marker.halfWidth * 2))).toBeLessThanOrEqual(DISPLAY_ROW_MAX_WIDTH);
    // 光环那一档外沿更宽（本体 10.4 ＋ 那一圈 2.6×2 = 15.6），一排只塞得下两颗，第三颗得起新的一排。
    const auras = ['fb120-a1', 'fb120-a2', 'fb120-a3'].map(id => badge(id, 'aura'));
    const wide = seatDisplayMarkers({ reserves: auras.map(item => ({ definitionId: item.id, layers: 1 })), lookup: lookupOf(...auras) });
    expect(wide.map(marker => marker.x)).toEqual([-8.1, 8.1, 0]);
    expect(wide.map(marker => marker.y)).toEqual([DISPLAY_ANCHOR_Y, DISPLAY_ANCHOR_Y, DISPLAY_ANCHOR_Y - (15.6 + 1.6)]);
  });

  it('keeps the author text whole on the board, shrinking the font before widening the pill', () => {
    const short = displayPillGeometry('加速');
    expect(short.fontSize).toBe(DISPLAY_TEXT_FONT_MAX);
    // 每码点倍数是 2026-12-01 在真浏览器里量出来的：汉字 1.06 em（照实测取，多留的富余会摊到两侧把数字推远）、emoji 取 1.4（实测 1.37，各家字形差得多，兜一下）。
    expect(short.width).toBeCloseTo(2 * 1.06 * DISPLAY_TEXT_FONT_MAX + 4.8, 4);
    // 长文本：字号先降到下限 3，再往外把胶囊加宽——**不裁字**，所以那 20 个字原样留在 marker.text 上。
    const long = '蓄'.repeat(20);
    const shrunk = displayPillGeometry(long);
    expect(shrunk.fontSize).toBe(DISPLAY_TEXT_FONT_MIN);
    expect(shrunk.width).toBeCloseTo(20 * 1.06 * DISPLAY_TEXT_FONT_MIN + 4.8, 4);
    expect(shrunk.width).toBeGreaterThan(DISPLAY_ROW_MAX_WIDTH);
    const work = reserve('fb120-longtext', { display: { style: 'badge', source: 'text', text: long } });
    const [marker] = seatDisplayMarkers({ reserves: [{ definitionId: work.id, layers: 1 }], lookup: lookupOf(work) });
    expect(marker.text).toBe(long);
    expect(marker.shape).toBe('pill');
    // 独占一排，并且排在贴近棋子那一行（不因为宽就被挪走）。
    const other = reserve('fb120-side', { display: { style: 'badge', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const pair = seatDisplayMarkers({ reserves: [{ definitionId: work.id, layers: 1 }, { definitionId: other.id, layers: 1 }], lookup: lookupOf(work, other) });
    expect(pair.map(marker2 => marker2.y)).toEqual([DISPLAY_ANCHOR_Y, DISPLAY_ANCHOR_Y - (shrunk.height + 1.6)]);
    // emoji 按码点估宽：一个 🔥 当一个方块字，不是两个半字。
    expect(displayCodePoints('🔥🔥').length).toBe(2);
    expect('🔥🔥'.length).toBe(4);
  });

  it('makes room for the ×N tail and falls back to the work image, then the first character of the name', () => {
    const imaged = reserve('fb120-img', { display: { style: 'badge', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const [alone] = seatDisplayMarkers({ reserves: [{ definitionId: imaged.id, layers: 1 }], lookup: lookupOf(imaged) });
    expect(alone.shape).toBe('circle');
    expect(alone.countX).toBeUndefined();
    const [stacked] = seatDisplayMarkers({ reserves: [{ definitionId: imaged.id, layers: 4 }], lookup: lookupOf(imaged) });
    // 要标「×4」就得让出右边那一截：本体改成圆角胶囊，内容往左挪、数字在右。
    expect(stacked.shape).toBe('pill');
    expect(stacked.count).toBe(4);
    expect(stacked.contentX).toBeLessThan(0);
    expect(stacked.countX!).toBeGreaterThan(0);
    // 真人 2026-11-30 13:4x：图标显示不再固定垫那层圆底板——作品图本身就是那颗图标。
    expect(alone.plate, '有作品图就不垫底板').toBe(false);
    expect(stacked.plate, '图像带「×N」同样不垫').toBe(false);
    const initial = reserve('fb120-initial', { name: '烈焰', display: { style: 'badge', source: 'text' } });
    const [fallback] = seatDisplayMarkers({ reserves: [{ definitionId: initial.id, layers: 1 }], lookup: lookupOf(initial) });
    expect(fallback.plate, '没有作品图、用名字第一个字顶上时仍留底板（一个字裸摆在棋盘上读不出来）').toBe(true);
    const word = reserve('fb120-word', { display: { style: 'float', source: 'text', text: '🔥蓄力中' }, image: 'data:image/webp;base64,AAAA' });
    const [pill] = seatDisplayMarkers({ reserves: [{ definitionId: word.id, layers: 1 }], lookup: lookupOf(word) });
    expect(pill.plate, '作者文本那档是胶囊托底，本来就不是圆，照旧留').toBe(true);
    // 退让一：文本档留空 → 按作品图像显示；退让二：也没有图 → 用作品名第一个码点顶上。
    const emptyText = reserve('fb120-emptytext', { name: '烈焰', display: { style: 'badge', source: 'text' } });
    expect(resolveDisplayContent(emptyText)).toEqual({ source: 'image', glyph: '烈' });
    const emojiName = reserve('fb120-emojiname', { name: '🔥名字', display: { style: 'badge', source: 'text', text: '  ' } });
    expect(resolveDisplayContent(emojiName)?.glyph).toBe('🔥');
    // 退让三：图像档但 text 也在（旧包或别的工具写的）→ 只认图像，两者不许混。
    const mixed = reserve('fb120-mixed', { display: { style: 'badge', source: 'image', text: '多余' }, image: 'data:image/webp;base64,AAAA' });
    expect(resolveDisplayContent(mixed)).toEqual({ source: 'image', image: 'data:image/webp;base64,AAAA' });
    // 没配 display 的作品：三处入口都给 undefined（棋盘、侧栏小徽、工坊显示与否同源）。
    const plain = reserve('fb120-plain');
    expect(resolveDisplayContent(plain)).toBeUndefined();
    expect(displayChipContent(plain)).toBeUndefined();
    expect(displayMarkerOf({ definitionId: plain.id, count: 1 }, plain)).toBeUndefined();
    expect(displayChipContent(imaged)).toEqual({ source: 'image', image: 'data:image/webp;base64,AAAA' });
  });

  it('drops the round-one motion field in favour of the two-layer reading', () => {
    // 第一轮的「漂浮」是载体，第二轮它是动作：旧值必须照样读得出，而且**不回写数据**。
    const legacy = reserve('fb120-legacy', { display: { style: 'float', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    expect(displayCarrierOf(legacy.display!)).toEqual({ carrier: 'badge', motion: 'float' });
    const [marker] = seatDisplayMarkers({ reserves: [{ definitionId: legacy.id, layers: 1 }], lookup: lookupOf(legacy) });
    expect(marker.carrier).toBe('badge');
    expect(marker.action).toBe('float');
    expect(marker.loop).toBe(true);
    expect(marker.anchored).toBe(true);
    expect(legacy.display, '旧作品一字不改（不迁移、不回写），作者下次自己存才落成两层').toEqual({ style: 'float', source: 'image' });
    // 旧值同时带着新动作时，尊重显式写下的那个动作。
    const both = reserve('fb120-both', { display: { style: 'float', motion: 'blink', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    expect(displayCarrierOf(both.display!)).toEqual({ carrier: 'badge', motion: 'blink' });
  });

  it('reads a legacy sparkle work as a plain badge now that the carrier is gone', () => {
    const starry = reserve('fb120-starry', { display: { style: 'sparkle', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    expect(displayCarrierOf(starry.display!)).toEqual({ carrier: 'badge', motion: undefined });
    const [marker] = seatDisplayMarkers({ reserves: [{ definitionId: starry.id, layers: 1 }], lookup: lookupOf(starry) });
    expect(marker.carrier).toBe('badge');
    expect(marker.anchored).toBe(true);
    expect(marker.particles, '普通徽标不撒粒子').toEqual([]);
    expect(marker.loop, '没带动作就是静止的一颗').toBe(false);
    expect(starry.display, '旧数据不迁移').toEqual({ style: 'sparkle', source: 'image' });
  });

  it('paints the orbit carrier as icon particles around the pawn, with no centre badge and no layout slot', () => {
    const orbit = reserve('fb120-orbit', { display: { style: 'orbit', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const [marker] = seatDisplayMarkers({ reserves: [{ definitionId: orbit.id, layers: 1 }], lookup: lookupOf(orbit), seat: 0 });
    expect(marker.anchored, '环绕中央不放本体（图标自己就是特效），所以不占那一排的槽位').toBe(false);
    expect([marker.x, marker.y], '不参与排布就留在棋子中心').toEqual([0, 0]);
    expect(marker.particles).toHaveLength(DISPLAY_ORBIT_COUNT);
    expect(marker.orbitRadius).toBe(DISPLAY_ORBIT_RADIUS);
    for (const particle of marker.particles) expect(Math.hypot(particle.x, particle.y)).toBeCloseTo(DISPLAY_ORBIT_RADIUS, 1);
    // 第一颗在正上方，另外两颗按 120° 等分——静止时也要读得出是「围着角色的一圈」。
    expect(marker.particles[0].x).toBe(0);
    expect(marker.particles[0].y).toBe(-DISPLAY_ORBIT_RADIUS);
    expect(marker.particles[1].x).toBeGreaterThan(0);
    expect(marker.particles[2].x).toBeLessThan(0);
    expect(marker.loop).toBe(true);
  });

  it('stirs the orbit by seat and steps the radius out for a second orbit on the same seat', () => {
    const one = reserve('fb120-orbit-a', { display: { style: 'orbit', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const two = reserve('fb120-orbit-b', { display: { style: 'orbit', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const lookup = lookupOf(one, two);
    const sameSeat = seatDisplayMarkers({ reserves: [{ definitionId: one.id, layers: 1 }, { definitionId: two.id, layers: 1 }], lookup, seat: 0 });
    expect(sameSeat.map(marker => marker.orbitRadius), '同席两份环绕一档一档往外让，两圈才分得开')
      .toEqual([DISPLAY_ORBIT_RADIUS, DISPLAY_ORBIT_RADIUS + DISPLAY_ORBIT_STEP]);
    const otherSeat = seatDisplayMarkers({ reserves: [{ definitionId: one.id, layers: 1 }], lookup, seat: 1 });
    // 两人挤同一格时整圈按席位错 40°（360÷3 等分是 120°，错 40° 就完全分开）：第一颗从正上方挪到右上方。
    expect(otherSeat[0].particles[0]).toMatchObject({ x: 9.64, y: -11.49 });
    expect(otherSeat[0].particles[0].x, '席位错开靠角度，不靠改半径').toBeGreaterThan(0);
  });

  it('keeps the centre badge for the drift carrier and drops three particles out of phase', () => {
    const drift = reserve('fb120-drift', { display: { style: 'drift', source: 'image' }, image: 'data:image/webp;base64,AAAA' });
    const [marker] = seatDisplayMarkers({ reserves: [{ definitionId: drift.id, layers: 1 }], lookup: lookupOf(drift) });
    expect(marker.anchored, '飘落这一档中央不放本体（真人 14:5x），也不占那一排的槽位').toBe(false);
    expect([marker.x, marker.y], '不参与排布就留在棋子中心').toEqual([0, 0]);
    // 三颗分布在角色图标上方与两侧：半径 13（与环绕同一圈位置），角度 −150／−90／−30。
    expect(marker.particles.map(particle => [particle.x, particle.y]))
      .toEqual(DISPLAY_DRIFT_ANGLES.map(angle => {
        const rad = (angle * Math.PI) / 180;
        return [Number((Math.cos(rad) * DISPLAY_DRIFT_RADIUS).toFixed(2)), Number((Math.sin(rad) * DISPLAY_DRIFT_RADIUS).toFixed(2))];
      }));
    expect(marker.particles[1]).toMatchObject({ x: 0, y: -DISPLAY_DRIFT_RADIUS });
    const delays = marker.particles.map(particle => particle.delay);
    expect(delays[0]).toBe(0);
    expect(delays[1]).toBeGreaterThan(delays[0]);
    expect(delays[2]).toBeGreaterThan(delays[1]);
  });

  it('给层数「×N」留出的位置既不越框、也不与内容之间空一大段（真人 2026-12-01：「数字离得比较远，且有爆框现象」）', () => {
    // 根因两条，都在这儿钉住：① 那把尺以前**连乘号都没算**（实测整个「×2」墨迹 6.6，以前只留 6.2，
    //    于是数字右沿顶出边框 0.55——真人在光环那一圈上看得最清楚）；② 内容区右边那道内边距照留着，
    //    数字又按「整体居中让位」摆，富余全落在中间，看着就是「离得远」。
    expect(DISPLAY_COUNT_TIMES_WIDTH + DISPLAY_COUNT_DIGIT_WIDTH, '「×2」实测墨迹 6.6，预留必须盖得住').toBeGreaterThanOrEqual(6.6);
    expect(DISPLAY_COUNT_TIMES_WIDTH + 2 * DISPLAY_COUNT_DIGIT_WIDTH, '「×10」实测 9.3').toBeGreaterThanOrEqual(9.3);
    expect(DISPLAY_COUNT_TIMES_WIDTH + 3 * DISPLAY_COUNT_DIGIT_WIDTH, '「×100」实测 12.1').toBeGreaterThanOrEqual(12.1);
    const work = reserve('fb120-countfit', { stacking: 'stack', display: { style: 'aura', source: 'text', text: '🔥蓄力中' } });
    const [marker] = seatDisplayMarkers({ reserves: [{ definitionId: work.id, layers: 2 }], lookup: lookupOf(work) });
    const ink = DISPLAY_COUNT_TIMES_WIDTH + DISPLAY_COUNT_DIGIT_WIDTH;
    // 内容那一段的「排字宽度」（不含左右内边距）：数字就该接在它右边、只剩一条窄缝。
    const advance = displayTextWidth('🔥蓄力中', marker.fontSize);
    const advanceRight = marker.contentX! + advance / 2;
    expect(marker.shape, '带层数就得长成胶囊，才装得下内容加数字').toBe('pill');
    expect(+(marker.countX! + ink / 2).toFixed(2), '数字墨迹的右沿要在边框里面，还留着右边距').toBeLessThanOrEqual(+(marker.width / 2 - DISPLAY_COUNT_PAD_RIGHT + 0.01).toFixed(2));
    expect(+(marker.countX! - ink / 2 - advanceRight).toFixed(2), '数字与内容之间只有那条窄缝（不许空一大段）').toBeCloseTo(DISPLAY_COUNT_GAP, 1);
    expect(+(marker.contentX! - advance / 2).toFixed(2), '内容的左沿也要留在边框里面（那道左内边距还在）').toBeGreaterThanOrEqual(+(-marker.width / 2).toFixed(2));
  });

  it('shrinks an author line used as particles but still draws every character', () => {
    const short = reserve('fb120-short', { display: { style: 'orbit', source: 'text', text: '🔥' } });
    const [shortMarker] = seatDisplayMarkers({ reserves: [{ definitionId: short.id, layers: 1 }], lookup: lookupOf(short) });
    expect(shortMarker.particles[0].font).toBe(DISPLAY_ORBIT_PARTICLE);
    const long = reserve('fb120-long', { display: { style: 'orbit', source: 'text', text: '蓄力中蓄势待发状态持续' } });
    const [longMarker] = seatDisplayMarkers({ reserves: [{ definitionId: long.id, layers: 1 }], lookup: lookupOf(long) });
    const particle = longMarker.particles[0];
    expect(particle.font).toBeLessThan(DISPLAY_ORBIT_PARTICLE);
    expect(particle.font).toBeGreaterThanOrEqual(DISPLAY_PARTICLE_TEXT_FONT_MIN);
    // 缩字号是为了别让一行字把整圈撑破：10 个方块字若按 4.6 那个字号要 46 单位，缩完只剩二十几。
    expect(particle.width).toBeLessThan(displayCodePoints('蓄力中蓄势待发状态持续').length * DISPLAY_ORBIT_PARTICLE);
    expect(particle.width, '缩完仍把这一行整排放下（全画不裁），只多那点字距余量').toBeLessThanOrEqual(DISPLAY_PARTICLE_TEXT_MAX_WIDTH * 1.05);
  });
});

describe('卡内储备套用主作品那张图（FB-120 第三轮，真人 2026-11-30 16:2x：「作品内储备没有单独图片，在这个功能内让作品内储备套用主作品的图片」）', () => {
  const HOST = 'data:image/webp;base64,HOST';
  const BOSS = 'data:image/webp;base64,BOSS';
  const OWN = 'data:image/webp;base64,OWN';
  const imageSource: WorkDisplay = { style: 'badge', source: 'image' };
  const inline = reserve('inline-bare', { display: imageSource });
  const inlineOwn = reserve('inline-own', { image: OWN, display: imageSource });
  const inlineFromCharacter = reserve('inline-character', { display: imageSource });
  const inlineBareOwner = reserve('inline-no-image', { display: imageSource });
  const standalone = reserve('standalone-bare', { display: imageSource });
  const gift = card('gift-bare', 'gift', { display: imageSource });
  const catalog = {
    cards: {
      host: card('host', 'boost', { image: HOST, inlineReserves: [inline, inlineOwn] }),
      bare: card('bare', 'boost', { inlineReserves: [inlineBareOwner] }),
    },
    characters: { boss: { id: 'boss', image: BOSS, inlineReserves: [inlineFromCharacter] } },
  };
  // 两处落点（棋盘那颗与侧栏那枚）传的是同一份包装后的查表，所以这里也只测这一层。
  const lookup = withDisplayOwnerImage(lookupOf(inline, inlineOwn, inlineFromCharacter, inlineBareOwner, standalone, gift), catalog);

  it('卡内储备自己没有图时，图像档读的是主作品那张', () => {
    const content = resolveDisplayContent(lookup(inline.id)!);
    expect(content).toEqual({ source: 'image', image: HOST });
    const marker = displayMarkerOf({ definitionId: inline.id, count: 1 }, lookup(inline.id)!);
    // 用上图就不该再垫那层白圆底板——反过来说，底板还在就等于没套上（那条首字退让）。
    expect(marker?.plate, '用上图就不该垫首字那颗白圆底板').toBe(false);
    expect(displayChipContent(lookup(inline.id))?.image, '侧栏那枚小徽与棋盘那颗同源').toBe(HOST);
  });

  it('角色名下的卡内储备同样套角色那张图', () => {
    expect(resolveDisplayContent(lookup(inlineFromCharacter.id)!)).toEqual({ source: 'image', image: BOSS });
  });

  it('卡内储备哪天自己带上了图就以它为准，不被主作品覆盖', () => {
    expect(lookup(inlineOwn.id)?.image, '存量包或别处写进来的图优先').toBe(OWN);
  });

  it('两边都没图时仍退到「作品名第一个字」那条老退让', () => {
    const content = resolveDisplayContent(lookup(inlineBareOwner.id)!);
    expect(content?.image, '宿主卡也没图 → 不硬塞一张').toBeUndefined();
    expect(content?.glyph).toBe('储');
    expect(displayMarkerOf({ definitionId: inlineBareOwner.id, count: 1 }, lookup(inlineBareOwner.id)!)?.plate, '这时候仍要那颗底板托着裸字').toBe(true);
  });

  it('独立储备不去别处找图：它自己那一层本来就允许带图，查不到主作品就照旧退首字', () => {
    expect(displayOwnerImage(catalog, standalone.id), '独立储备不挂在任何作品名下').toBeUndefined();
    const content = resolveDisplayContent(lookup(standalone.id)!);
    expect(content?.image).toBeUndefined();
    expect(content?.glyph).toBe('储');
  });

  it('非储备种类（GIFT 卡）一律原样透传，不去找什么主作品', () => {
    expect(lookup(gift.id)).toBe(gift);
    expect(lookup('no-such-id'), '查不到的还是查不到').toBeUndefined();
  });
});
