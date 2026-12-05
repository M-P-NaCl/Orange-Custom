import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { context } from '../src/engine/helpers';
import { defaultDeck, samplePack, toCatalog } from '../src/shared/sample';
import { decodePack, encodePack, validatePack } from '../src/shared/content';
import { nodeDefinition } from '../src/shared/graph/registry';
import { createGraph, createNode, type EffectGraphDocument } from '../src/shared/graph/types';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import { nodeConfigFields } from '../src/shared/graph/configuration';
import { nodePlacementProblems, recordNodeProblem } from '../src/shared/graph/placement';
import { enqueuePresentation, isPresentationEvent } from '../src/components/presentationQueue';
import { FLASH_ANCHOR_LABELS, FLASH_KIND_LABELS, FLASH_POWER_LABELS, FLASH_SCOPE_LABELS, FLASH_TONE_LABELS } from '../src/shared/labels';
import {
  EFFECT_FLASH_ANCHORS, EFFECT_FLASH_KINDS, EFFECT_FLASH_KINDS_BY_SCOPE, EFFECT_FLASH_POWERS, EFFECT_FLASH_SCOPES, EFFECT_FLASH_TONES,
  FLASH_CAMERA_CONCURRENCY, FLASH_CONCURRENCY, FLASH_DURATIONS, FLASH_IMPACT_COUNT, FLASH_RAIN_COUNT, FLASH_SHAKE_AMPLITUDES, FLASH_STORM_COUNT, FLASH_TEXT_KINDS, FLASH_TEXT_MAX, FLASH_VORTEX_RADIUS, FLASH_VORTEX_TURNS,
  admitCameraFlashes, admitFlashes, clampFlashText, firstKindOfScope, flashBannerFontSize, flashBannerTravel, flashBeamPath, flashColor, flashDurationMs, flashImpactLines, flashRays, flashRainPoints, flashRisePoints, flashScale, flashScopeOf, flashShockwaveScale, flashStarPath, flashStormPoints, flashSweepGeometry, flashTextSize, flashVignetteRadius, flashVortexPath, flashAnchorForced, isCameraFlashKind, resolveFlash,
} from '../src/shared/effectFlashes';
import { CONTENT_VERSION, type CardDefinition, type Catalog, type GameState, type PlayerSetup, type Statement } from '../src/shared/types';

/**
 * FB-121（真人 2026-11-30 的「展示特效」节点，`DEV-141`）：这颗节点是**纯展示**——
 * 这份判据钉的就是它「只画不判」的那几条：档位清单与中文名同源、退让梯子不抛错、
 * 事件不进演出队列（所以不产生等待）、数值与流程一字不动、端口随落点与种类动态给。
 * 画法与 keyframes 在 `components/Board.tsx`／`game-presentation.css`，那边由
 * `tests/presentation.test.ts` 那条 CSS 判据钉住（与 FB-120 那一族同一条做法）。
 */

const world = (over: Partial<Parameters<typeof resolveFlash>[1]> = {}) => ({
  self: 'u0', selfPanel: 'p1',
  isPlayer: (id: string) => ['u0', 'u1'].includes(id),
  isPanel: (id: string) => ['p1', 'p2'].includes(id),
  ...over,
});

function game(count = 2) {
  const catalog = toCatalog(samplePack());
  const seats: PlayerSetup[] = Array.from({ length: count }, (_, i) => ({ id: `u${i}`, name: `玩家${i}`, characterId: 'seed-wanderer', deck: defaultDeck(catalog), cpu: false }));
  // 与 tests/engine.test.ts 那个 fixture 同一做法：示例内容起一局、种子钉死，这里只用到两席。
  return createGame(catalog, 'seed-orbit', seats, 42);
}
function card(s: GameState, body: Statement[], triggerRecord = false) {
  s.catalog.cards['test-effect'] = { ...s.catalog.cards['seed-pocket'], id: 'test-effect', name: '测试特效卡', cost: 3, scripts: [{ event: 'onPlay', body }] };
  return { sourceId: 'test-effect', hook: 'onPlay' as const, context: { ...context(s, s.players[0].id), ...(triggerRecord ? { triggerRecord: true } : {}) } };
}
const effectCard = (definition: CardDefinition, body: CardDefinition['scripts'][number]['body']): CardDefinition => ({
  // 把示例作品自带的效果图清掉：这条测的是「只有 scripts 的老写法」那条迁移链（带着图的作品会直接走图，
  // 语句会被 compile 换成一条 graph 调用，那颗 showEffect 根本进不去）。
  ...definition, id: 'fx-probe', name: '特效探针', effectGraph: undefined, scripts: [{ event: 'onPlay', body }],
});

describe('FB-121 展示特效：档位与几何', () => {
  it('五张档位清单与那五张中文表一一对应（加了档位忘了配中文名会当场红）', () => {
    expect(Object.keys(FLASH_KIND_LABELS)).toEqual([...EFFECT_FLASH_KINDS]);
    expect(Object.keys(FLASH_POWER_LABELS)).toEqual([...EFFECT_FLASH_POWERS]);
    expect(Object.keys(FLASH_TONE_LABELS)).toEqual([...EFFECT_FLASH_TONES]);
    expect(Object.keys(FLASH_ANCHOR_LABELS)).toEqual([...EFFECT_FLASH_ANCHORS]);
    expect(Object.keys(FLASH_SCOPE_LABELS)).toEqual([...EFFECT_FLASH_SCOPES]);
    // 首批四件套（真人 2026-11-30 20:4x 圈的）＋ DEV-152（真人 2026-12-05）追加的六种 ＋ DEV-153（真人 2026-12-05）
    // 追加的全屏八件与镜头四件，书写顺序就是下拉顺序：棋盘十件 → 全屏八件 → 镜头四件。
    expect(EFFECT_FLASH_KINDS).toEqual(['burst', 'ring', 'rise', 'text', 'doubleRing', 'tileGlow', 'starRain', 'starBurst', 'vortex', 'beam',
      'screenFlash', 'shockwave', 'sweep', 'starStorm', 'edgeGlow', 'vignette', 'impactLines', 'banner',
      'shake', 'punchIn', 'zoomOut', 'panTo']);
  });

  it('DEV-153：三张范围清单恰好把二十二种分完，范围由种类派生、第一件可查', () => {
    // 分组与平表是同一份东西的两种读法：合并起来必须正好等于平表，一颗不多一颗不少、顺序也对。
    expect([...EFFECT_FLASH_KINDS_BY_SCOPE.board, ...EFFECT_FLASH_KINDS_BY_SCOPE.fullscreen, ...EFFECT_FLASH_KINDS_BY_SCOPE.camera]).toEqual([...EFFECT_FLASH_KINDS]);
    const all = Object.values(EFFECT_FLASH_KINDS_BY_SCOPE).flat();
    expect(new Set(all).size).toBe(all.length);
    for (const scope of EFFECT_FLASH_SCOPES) {
      for (const kind of EFFECT_FLASH_KINDS_BY_SCOPE[scope]) expect(flashScopeOf(kind)).toBe(scope);
      expect(firstKindOfScope(scope)).toBe(EFFECT_FLASH_KINDS_BY_SCOPE[scope][0]);
    }
    // 认不出的代码（手改数据）落棋盘档，不抛错。
    expect(flashScopeOf('meteor' as never)).toBe('board');
    // 通道判定：镜头四件走镜头通道，其余走棋盘通道；落点钉死画面中央的是全屏八件＋震屏＋拉远全图。
    expect([...EFFECT_FLASH_KINDS].filter(isCameraFlashKind)).toEqual(['shake', 'punchIn', 'zoomOut', 'panTo']);
    expect([...EFFECT_FLASH_KINDS].filter(flashAnchorForced)).toEqual([...EFFECT_FLASH_KINDS_BY_SCOPE.fullscreen, 'shake', 'zoomOut']);
    // 推近特写与平移聚焦仍要落点（朝谁推、移去哪），别被误钉死。
    expect(flashAnchorForced('punchIn')).toBe(false);
    expect(flashAnchorForced('panTo')).toBe(false);
    // 读文本端口的种类：棋盘的文字飘升与全屏的大字横幅。
    expect([...FLASH_TEXT_KINDS]).toEqual(['text', 'banner']);
  });

  it('DEV-153：镜头通道同屏一颗、替换式——新来的留下，旧的不要（与棋盘通道丢新式相反）', () => {
    const three = ['first', 'second', 'third'];
    expect(admitCameraFlashes(three)).toEqual(['third']);
    expect(admitCameraFlashes(['only'])).toEqual(['only']);
    expect(admitCameraFlashes([])).toEqual([]);
    expect(admitCameraFlashes(three, 2)).toEqual(['second', 'third']);
    expect(FLASH_CAMERA_CONCURRENCY).toBe(1);
    // 震屏振幅按强度三档递增（镜头量尺都是有限正数）。
    expect(FLASH_SHAKE_AMPLITUDES.small).toBeLessThan(FLASH_SHAKE_AMPLITUDES.normal);
    expect(FLASH_SHAKE_AMPLITUDES.normal).toBeLessThan(FLASH_SHAKE_AMPLITUDES.large);
  });

  it('强度三档同时改尺寸与时长，且都是有限正数', () => {
    expect(flashDurationMs('small')).toBeLessThan(flashDurationMs('normal'));
    expect(flashDurationMs('normal')).toBeLessThan(flashDurationMs('large'));
    expect(flashScale('small')).toBeLessThan(flashScale('normal'));
    expect(flashScale('normal')).toBeLessThan(flashScale('large'));
    for (const power of EFFECT_FLASH_POWERS) {
      expect(Number.isFinite(flashDurationMs(power)) && flashDurationMs(power) > 0).toBe(true);
      expect(FLASH_DURATIONS[power]).toBe(flashDurationMs(power));
    }
    expect(FLASH_CONCURRENCY).toBe(6);
  });

  it('同屏并发只留前六颗，多出来的直接丢（不排队积压），已经满屏就一颗都不收', () => {
    // 一次性特效不该排到下一次行动前面，所以这里是「丢新的」而不是「排队等位」。
    const eight = Array.from({ length: 8 }, (_, index) => index);
    expect(admitFlashes(eight, 0)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(admitFlashes(eight, 4)).toEqual([0, 1]);
    expect(admitFlashes(eight, FLASH_CONCURRENCY)).toEqual([]);
    expect(admitFlashes(eight, FLASH_CONCURRENCY + 5)).toEqual([]);
    expect(admitFlashes([], 2)).toEqual([]);
  });

  it('闪光爆芯的八条放射线关于原点对称，第一条朝正上方', () => {
    const rays = flashRays();
    expect(rays).toHaveLength(8);
    expect(rays[0]).toMatchObject({ x1: 0, y1: -7, x2: 0, y2: -20 });
    for (const ray of rays) {
      const from = Math.hypot(ray.x1, ray.y1), to = Math.hypot(ray.x2, ray.y2);
      expect(to).toBeGreaterThan(from);
    }
    // 中心对称：每条线的**端点**都有一条反向的（整朵闪光不会偏向一边）。
    // 这里比的是端点集合而不是整条线：反向那条线的两个端点会互换角色，按整条比永远对不上。
    const tips = new Set(rays.map(ray => `${ray.x2},${ray.y2}`));
    const starts = new Set(rays.map(ray => `${ray.x1},${ray.y1}`));
    for (const ray of rays) {
      expect(tips.has(`${-ray.x2},${-ray.y2}`)).toBe(true);
      expect(starts.has(`${-ray.x1},${-ray.y1}`)).toBe(true);
    }
  });

  it('光点上浮那五颗等分、错相位，且最后一颗正好在整组时长内飘完', () => {
    const points = flashRisePoints('normal');
    expect(points).toHaveLength(5);
    expect(points.map(point => point.x)).toEqual([-6, -3, 0, 3, 6]);
    const total = flashDurationMs('normal');
    let last = 0;
    points.forEach((point, index) => {
      expect(point.delay).toBeGreaterThanOrEqual(index === 0 ? 0 : points[index - 1].delay);
      last = Math.max(last, point.delay + point.duration);
    });
    expect(last).toBeLessThanOrEqual(total);
    // 强度换档：时长按比例走，相位差不变（画面上只是整体变慢，不是散得更开）。
    const small = flashRisePoints('small');
    expect(small.map(point => point.x)).toEqual(points.map(point => point.x));
    expect(small[1].delay).toBeLessThan(points[1].delay);
  });

  it('文字档按码点截到 12 个字、缩字号但不裁字', () => {
    expect(clampFlashText('  蓄力中  ')).toBe('蓄力中');
    expect(clampFlashText('一二三四五六七八九十十一十二')).toHaveLength(FLASH_TEXT_MAX);
    // emoji 是一对代理，按码点算一个字（不能被劈成两半）
    const emoji = '🔥'.repeat(20);
    expect(clampFlashText(emoji)).toBe('🔥'.repeat(FLASH_TEXT_MAX));
    expect(Array.from(clampFlashText(emoji))).toHaveLength(FLASH_TEXT_MAX);
    // 短文本用上限字号，长文本只能缩、不能裁：字号停在地板上不越界
    expect(flashTextSize('蓄', 'unit')).toBeGreaterThan(flashTextSize('蓄力中蓄力中蓄力', 'unit'));
    expect(flashTextSize('蓄力中蓄力中蓄力中蓄力中蓄力中蓄力中', 'unit')).toBeGreaterThanOrEqual(3.2);
    // 画面中央那一档装得更多，所以同样一行字不会比挂在棋子上的那档缩得更狠
    expect(flashTextSize('一二三四五六七八九十', 'center')).toBeGreaterThanOrEqual(flashTextSize('一二三四五六七八九十', 'panel'));
  });

  it('颜色只有七个出口，席位色读不到就退中性灰', () => {
    expect(flashColor('gold')).toBe('#d9a13a');
    expect(flashColor('white')).toBe('#f4f6ef');
    // DEV-152 追加的四种配色。
    expect(flashColor('red')).toBe('#e2574c');
    expect(flashColor('blue')).toBe('#5aa7d9');
    expect(flashColor('green')).toBe('#5fae6e');
    expect(flashColor('purple')).toBe('#a678d9');
    expect(flashColor('seat', '#e98349')).toBe('#e98349');
    expect(flashColor('seat')).toBe('#8d958a');
  });

  it('DEV-152 新几何：星芒八顶点交替内外、螺线从圆心绕两圈爬到最外沿、光柱下宽上窄', () => {
    // 星芒：八个顶点，偶数索引在外接半径、奇数在内凹半径（四成），第一个尖朝正上方。
    // 容差按数据层那把尺（坐标一律 round 到两位小数）来给，不按浮点全精度。
    const star = flashStarPath(10);
    const vertices = star.slice(2, -2).split(' L ').map(point => point.split(' ').map(Number));
    expect(vertices).toHaveLength(8);
    expect(vertices[0]).toEqual([0, -10]);
    expect(Math.hypot(...vertices[1]!)).toBeCloseTo(4, 2);
    expect(Math.hypot(...vertices[2]!)).toBeCloseTo(10, 2);
    // 螺线：起点在圆心、终点在最外沿，绕 FLASH_VORTEX_TURNS 圈（每 15° 一个点）。
    const vortex = flashVortexPath().slice(2).split(' L ').map(point => point.split(' ').map(Number));
    expect(vortex[0]).toEqual([0, 0]);
    expect(Math.hypot(...vortex.at(-1)!)).toBeCloseTo(FLASH_VORTEX_RADIUS, 2);
    expect(vortex).toHaveLength(FLASH_VORTEX_TURNS * 24 + 1);
    // 光柱：底边比顶边宽（收腰柱体），底边在落点下方、顶边在上方。
    const beam = flashBeamPath().slice(2, -2).split(' L ').map(point => point.split(' ').map(Number));
    expect(beam).toHaveLength(4);
    expect(Math.abs(beam[0]![0]!)).toBeGreaterThan(Math.abs(beam[1]![0]!));
    expect(beam[0]![1]!).toBeGreaterThan(beam[1]![1]!);
  });

  it('DEV-152 落星雨那四颗等分、错相位，且最后一颗正好在整组时长内落完（与光点上浮同一把尺）', () => {
    const points = flashRainPoints('normal');
    expect(points).toHaveLength(FLASH_RAIN_COUNT);
    expect(points.map(point => point.x)).toEqual([-8, -8 / 3, 8 / 3, 8].map(value => Number(value.toFixed(2))));
    const total = flashDurationMs('normal');
    let last = 0;
    points.forEach((point, index) => {
      expect(point.delay).toBeGreaterThanOrEqual(index === 0 ? 0 : points[index - 1]!.delay);
      last = Math.max(last, point.delay + point.duration);
    });
    expect(last).toBeLessThanOrEqual(total);
  });

  it('DEV-153 全屏星雨那十四颗错相位铺满盘宽，且最后一颗正好在整组时长内落完', () => {
    const board = { x: 100, y: 50, width: 900, height: 500 };
    const points = flashStormPoints(board, 'normal');
    expect(points).toHaveLength(FLASH_STORM_COUNT);
    // 起跳点都在盘顶上方、横向不重复（黄金比错开），整场雨铺满盘宽。
    for (const point of points) expect(point.y).toBe(board.y - 24);
    const xs = points.map(point => point.x);
    expect(new Set(xs).size).toBe(points.length);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(board.x);
    expect(Math.max(...xs)).toBeLessThanOrEqual(board.x + board.width);
    // 「最后一颗在整组时长内落完」与光点上浮／落星雨同一把尺。
    const total = flashDurationMs('normal');
    let last = 0;
    points.forEach((point, index) => {
      expect(point.delay).toBeGreaterThanOrEqual(index === 0 ? 0 : points[index - 1]!.delay);
      last = Math.max(last, point.delay + point.duration);
    });
    expect(last).toBeLessThanOrEqual(total);
    // 强度换档：整组只是变慢，分布不动（与光点上浮同一条判据）。
    const small = flashStormPoints(board, 'small');
    expect(small.map(point => point.x)).toEqual(xs);
    expect(small[1]!.delay).toBeLessThan(points[1]!.delay);
  });

  it('DEV-153 全屏几何：冲击波罩得住最远的角、放射线端点落在盘边、扫光行程＝盘宽＋两条带宽', () => {
    const board = { x: 0, y: 0, width: 800, height: 500 };
    // 冲击波：倍数＝到最远角的距离÷基准半径；起点偏在角上那圈当然比盘心那圈大。
    const centerScale = flashShockwaveScale({ x: 400, y: 250 }, board);
    const cornerScale = flashShockwaveScale({ x: 0, y: 0 }, board);
    expect(centerScale).toBeGreaterThan(0);
    expect(cornerScale).toBeGreaterThan(centerScale);
    expect(Math.hypot(800, 500) / 24).toBeCloseTo(cornerScale, 2);
    // 放射冲击线：十二条，都从原点出发，端点全部落在盘边（不出盘、也不缩在盘心）。
    const lines = flashImpactLines({ x: 400, y: 250 }, board);
    expect(lines).toHaveLength(FLASH_IMPACT_COUNT);
    for (const line of lines) {
      expect(line.x1).toBe(400); expect(line.y1).toBe(250);
      expect(line.x2).toBeGreaterThanOrEqual(-0.01); expect(line.x2).toBeLessThanOrEqual(800.01);
      expect(line.y2).toBeGreaterThanOrEqual(-0.01); expect(line.y2).toBeLessThanOrEqual(500.01);
      expect(Math.abs(line.x2 - 400) + Math.abs(line.y2 - 250)).toBeGreaterThan(0);
    }
    // 第一条朝正上方（与 flashRays 同一口径，不随档位歪掉）。
    expect(lines[0]!.x2).toBe(400);
    expect(lines[0]!.y2).toBeLessThan(250);
    // 扫光：亮带不窄于 36 单位、行程＝盘宽＋两条带宽、起点在盘左缘外一条带宽处、旋转中心＝盘心。
    const sweep = flashSweepGeometry(board);
    expect(sweep.bandWidth).toBeGreaterThanOrEqual(36);
    expect(sweep.travel).toBe(sweep.bandWidth * 2 + 800);
    expect(sweep.from).toBe(-sweep.bandWidth);
    expect(sweep.cx).toBe(400); expect(sweep.cy).toBe(250);
    // 暗角：半径＝半对角线×1.06（彩色边缘落在盘外一点点，四角才压得住）。
    expect(flashVignetteRadius(board)).toBeCloseTo(Math.hypot(800, 500) / 2 * 1.06, 2);
  });

  it('DEV-153 大字横幅：字号按盘宽缩但不低于地板，空文本给上限字号，横扫起讫在盘外', () => {
    const board = { x: 100, y: 50, width: 900, height: 500 };
    const narrow = { x: 0, y: 0, width: 200, height: 500 };
    // 九百宽的盘上十二个字装得下（不缩）；两百宽的窄盘上同一行字必须缩到地板之上。
    expect(flashBannerFontSize(board, '一二三四五六七八九十十一十二')).toBe(30);
    expect(flashBannerFontSize(narrow, '一二三四五六七八九十十一十二')).toBeLessThan(30);
    expect(flashBannerFontSize(narrow, '一二三四五六七八九十十一十二')).toBeGreaterThanOrEqual(4);
    // 空文本直接给上限（resolveFlash 会把它退成全屏色闪，不会画一颗空横幅）。
    expect(flashBannerFontSize(board, '')).toBe(30);
    const travel = flashBannerTravel(board, '蓄力中', flashBannerFontSize(board, '蓄力中'));
    expect(travel.from).toBeLessThan(board.x);
    expect(travel.to).toBeGreaterThan(board.x + board.width);
  });
});

describe('FB-121 展示特效：落点退让梯子', () => {
  it('挂在单位：认到的玩家就上那个人，认不到就退触发者，再退画面中央', () => {
    expect(resolveFlash({ anchor: 'unit', unit: 'u1' }, world())).toMatchObject({ anchor: 'unit', unit: 'u1', actor: 'u0' });
    expect(resolveFlash({ anchor: 'unit', unit: '' }, world())).toMatchObject({ anchor: 'unit', unit: 'u0' });
    // 野怪（棋盘上没有它的棋子）与不存在的 ID 同一处理：退到触发者
    expect(resolveFlash({ anchor: 'unit', unit: 'npc-1' }, world())).toMatchObject({ anchor: 'unit', unit: 'u0' });
    const wild = world({ self: 'npc-9', isPlayer: (id: string) => id === 'u1' });
    expect(resolveFlash({ anchor: 'unit', unit: 'npc-1' }, wild)).toMatchObject({ anchor: 'center' });
    // 触发者是野怪时不带 actor（席位色读不到，交给中性灰），也不抛错
    expect(resolveFlash({ anchor: 'unit', unit: 'npc-1' }, wild).actor).toBeUndefined();
  });

  it('落在格子：认到的格子就上那格，认不到退到触发者所在格，再退画面中央', () => {
    expect(resolveFlash({ anchor: 'panel', panel: 'p2' }, world())).toMatchObject({ anchor: 'panel', panel: 'p2' });
    expect(resolveFlash({ anchor: 'panel', panel: '' }, world())).toMatchObject({ anchor: 'panel', panel: 'p1' });
    expect(resolveFlash({ anchor: 'panel', panel: 'p9' }, world())).toMatchObject({ anchor: 'panel', panel: 'p1' });
    expect(resolveFlash({ anchor: 'panel', panel: 'p9' }, world({ selfPanel: undefined }))).toMatchObject({ anchor: 'center' });
  });

  it('画面中央那一档不解析任何端口，也不带落点字段', () => {
    const flash = resolveFlash({ anchor: 'center', unit: 'u1', panel: 'p2' }, world());
    expect(flash).toMatchObject({ anchor: 'center' });
    expect(flash.unit).toBeUndefined();
    expect(flash.panel).toBeUndefined();
  });

  it('档位代码写了不认识的值一律落默认档，不抛错（手改数据与旧包都不该炸）', () => {
    const flash = resolveFlash({ kind: 'meteor', power: 'huge', tone: 'neon', anchor: 'screen' }, world());
    expect(flash).toMatchObject({ kind: 'burst', power: 'normal', tone: 'seat', anchor: 'unit', unit: 'u0' });
  });

  it('文字档留空退成闪光爆芯；写了解释就原样带上（已按码点截断）', () => {
    expect(resolveFlash({ kind: 'text', text: '  ' }, world())).toMatchObject({ kind: 'burst' });
    const typed = resolveFlash({ kind: 'text', text: '🔥蓄力中', anchor: 'panel', panel: 'p2' }, world());
    expect(typed).toMatchObject({ kind: 'text', text: '🔥蓄力中', anchor: 'panel', panel: 'p2' });
  });

  it('DEV-153：落点钉死的种类连落点端口都不读——全屏八件与震屏／拉远全图一律画面中央', () => {
    // anchor 写了 unit、两个端口都接上，出来照样是 center，也不带 unit／panel 字段。
    expect(resolveFlash({ kind: 'screenFlash', anchor: 'unit', unit: 'u1', panel: 'p2' }, world())).toMatchObject({ kind: 'screenFlash', anchor: 'center' });
    expect(resolveFlash({ kind: 'banner', anchor: 'panel', panel: 'p2', text: '✨' }, world())).toMatchObject({ kind: 'banner', anchor: 'center' });
    expect(resolveFlash({ kind: 'shake', anchor: 'panel', panel: 'p2' }, world()).unit).toBeUndefined();
    expect(resolveFlash({ kind: 'zoomOut', anchor: 'unit', unit: 'u1' }, world()).panel).toBeUndefined();
    // 推近特写与平移聚焦**不**钉死：照旧读落点端口（朝谁推、移去哪）。
    expect(resolveFlash({ kind: 'punchIn', anchor: 'unit', unit: 'u1' }, world())).toMatchObject({ kind: 'punchIn', anchor: 'unit', unit: 'u1' });
    expect(resolveFlash({ kind: 'panTo', anchor: 'panel', panel: 'p2' }, world())).toMatchObject({ kind: 'panTo', anchor: 'panel', panel: 'p2' });
    // 野怪触发的「挂在单位」推近也照旧退让（钉死口径不改那条梯子）。
    const wild = world({ self: 'npc-9', isPlayer: (id: string) => id === 'u1' });
    expect(resolveFlash({ kind: 'punchIn', anchor: 'unit', unit: 'npc-1' }, wild)).toMatchObject({ anchor: 'center' });
  });

  it('DEV-153：大字横幅留空退成全屏色闪（与文字档留空退成爆芯同一把尺）', () => {
    expect(resolveFlash({ kind: 'banner', text: '   ' }, world())).toMatchObject({ kind: 'screenFlash' });
    const typed = resolveFlash({ kind: 'banner', text: 'Boss 出现', anchor: 'unit', unit: 'u1' }, world());
    expect(typed).toMatchObject({ kind: 'banner', text: 'Boss 出现', anchor: 'center' });
  });
});

describe('FB-121 展示特效：语句、下发与「只画不判」', () => {
  it('语句进内容包时一字不动地留下，非法档位代码被校验点名', () => {
    const catalog = toCatalog(samplePack());
    const definition = effectCard(catalog.cards['seed-brave'], [
      // 落点用一条文本常量：「触发格子」这一读法在卡片的「使用卡片时」入口本来就不给（effectInputs.ts 那张闸门），
      // 这条要钉的是字段能否原样进包，不是端口能接谁。
      { op: 'showEffect', effect: 'rise', power: 'large', tone: 'gold', anchor: 'panel', panel: { op: 'literal', value: 'p1' }, text: { op: 'literal', value: 'X' } },
    ]);
    const pack = { format: 'orange-forge' as const, version: CONTENT_VERSION, name: '探针', definitions: [definition] };
    const validated = validatePack(pack);
    expect(validated.definitions[0].scripts[0].body[0]).toMatchObject({ op: 'showEffect', effect: 'rise', power: 'large', tone: 'gold', anchor: 'panel' });
    // 只有 scripts 的老作品导出时会现搬成图（`upgradePackGraphs`），那颗节点必须搬得过去——
    // 新 op 一旦漏进 registry 的 legacy 白名单或那张 legacyInputs，这里就会报「未知旧版操作」/「端口不存在」。
    const packed = encodePack(validated);
    const lifted = decodePack(packed).definitions[0];
    expect(JSON.stringify(lifted.effectGraph?.graphs ?? [])).toContain('showEffect');
    // zod 那四个 enum 是取值闸门（与节点属性页那四个下拉、与 shared/effectFlashes.ts 那四张清单同源）
    const broken = effectCard(catalog.cards['seed-brave'], [{ op: 'showEffect', effect: 'meteor' as never }]);
    expect(() => validatePack({ ...pack, definitions: [broken] })).toThrow(/Invalid enum value/);
  });

  it('跑一条 showEffect：只落一条隐藏日志、没有演出弹窗，数值与手牌一字不动', () => {
    const s = game();
    const before = structuredClone(s.players);
    const activation = card(s, [{ op: 'showEffect', effect: 'burst', power: 'small', tone: 'seat', anchor: 'unit' }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.players).toEqual(before);
    const event = result.state.events.at(-1);
    expect(event?.logHidden).toBe(true);
    expect(event?.presentation).toBeUndefined();
    // 不进演出队列＝不占那 7 项额度、不会被 blocksChoice 按住待选择、也不产生等待（②那条）
    expect(isPresentationEvent(event!)).toBe(false);
    expect(event?.fx).toMatchObject({ kind: 'burst', power: 'small', tone: 'seat', anchor: 'unit', unit: 'u0', actor: 'u0' });
  });

  it('走效果图那条路也一样：节点上的档位与端口经 operation 通道落成同一条 fx 数据', () => {
    // 作者现在都在图上连线，这条钉的是「图节点 → `operation()` → 语句」那段桥（config 原样进语句、
    // 端口值折成字面量），语句那条路上一格已经钉过同一个 case。
    const s = game();
    const definition = { ...s.catalog.cards['seed-pocket'], id: 'fx-graph-card', effectGraph: undefined, scripts: [] };
    const graph = createGraph('event', '特效图', 'onPlay');
    const node = createNode('action:showEffect');
    node.config = { effect: 'text', power: 'large', tone: 'white', anchor: 'panel' };
    node.values.panel = { $ref: 'panel', id: 'p1' };
    node.values.text = '✨命中';
    graph.nodes.push(node);
    graph.edges.push({ id: 'fx-exec', source: graph.nodes[0].id, sourcePort: 'next', target: node.id, targetPort: 'in', kind: 'exec' });
    const document: EffectGraphDocument = { version: 2, graphs: [graph], records: [], variables: [] };
    const compiled = requireCompiledGraph(document, definition);
    s.catalog.cards[definition.id] = { ...definition, effectGraph: document, scripts: compiled.scripts };
    const run = executeEffect(s, { sourceId: definition.id, hook: 'onPlay', context: context(s, 'u0') }, [], true);
    expect(run.trace.error).toBeUndefined();
    const event = run.state.events.at(-1)!;
    expect(event.logHidden).toBe(true);
    // 与「播放音乐」那条同款判据：这条事件根本进不了演出队列（不占额度、不产生等待）
    expect(enqueuePresentation([], [event])).toEqual([]);
    expect(event.fx).toMatchObject({ kind: 'text', power: 'large', tone: 'white', anchor: 'panel', panel: 'p1', text: '✨命中' });
  });

  it('落点端口留空（求值出来是 null）不抛错，直接挂在触发者身上', () => {
    const s = game();
    const activation = card(s, [{ op: 'showEffect', effect: 'ring', target: { op: 'literal', value: null }, panel: { op: 'literal', value: null } }]);
    const result = executeEffect(s, activation);
    expect(result.trace.error).toBeUndefined();
    expect(result.state.events.at(-1)?.fx).toMatchObject({ anchor: 'unit', unit: 'u0' });
  });

  it('指定格子时落在那一格；引用到野怪时退到触发者（退让不抛错）', () => {
    const s = game();
    const panel = s.catalog.maps[s.mapId].panels[1].id;
    const activation = card(s, [{ op: 'showEffect', effect: 'text', anchor: 'panel', panel: { op: 'literal', value: panel }, text: { op: 'literal', value: '✨命中' } }]);
    expect(executeEffect(s, activation).state.events.at(-1)?.fx).toMatchObject({ anchor: 'panel', panel, kind: 'text', text: '✨命中' });
    const wild = card(s, [{ op: 'showEffect', effect: 'burst', anchor: 'unit', target: { op: 'literal', value: 'no-such-unit' } }]);
    expect(executeEffect(s, wild).state.events.at(-1)?.fx).toMatchObject({ anchor: 'unit', unit: 'u0' });
  });

  it('不接「文本」端口时文字档退成闪光爆芯，而不是画一颗空壳', () => {
    const s = game();
    const activation = card(s, [{ op: 'showEffect', effect: 'text', anchor: 'unit' }]);
    expect(executeEffect(s, activation).state.events.at(-1)?.fx).toMatchObject({ kind: 'burst' });
  });

  it('DEV-153：全屏与镜头种类照样走同一条隐藏日志通道，落点按钉死口径解析', () => {
    const s = game();
    // 大字横幅：带文本原样下发、落点钉死画面中央（anchor 写了也不起作用）、隐藏日志不进演出队列。
    const banner = card(s, [{ op: 'showEffect', effect: 'banner', tone: 'green', anchor: 'unit', text: { op: 'literal', value: '✨Boss 出现' } }]);
    const bannerEvent = executeEffect(s, banner).state.events.at(-1);
    expect(bannerEvent?.logHidden).toBe(true);
    expect(bannerEvent?.presentation).toBeUndefined();
    expect(bannerEvent?.fx).toMatchObject({ kind: 'banner', tone: 'green', anchor: 'center', text: '✨Boss 出现' });
    // 震屏：落点端口接了也读不到（钉死口径），强度照旧带下去。
    const shake = card(s, [{ op: 'showEffect', effect: 'shake', power: 'large', anchor: 'unit', target: { op: 'literal', value: null } }]);
    expect(executeEffect(s, shake).state.events.at(-1)?.fx).toMatchObject({ kind: 'shake', power: 'large', anchor: 'center' });
    // 推近特写：不钉死，目标单位照旧挂在 fx 上（界面那侧拿它算推近到哪）。
    const punch = card(s, [{ op: 'showEffect', effect: 'punchIn', anchor: 'unit', target: { op: 'literal', value: 'u1' } }]);
    expect(executeEffect(s, punch).state.events.at(-1)?.fx).toMatchObject({ kind: 'punchIn', anchor: 'unit', unit: 'u1' });
  });

  it('在手触发记录里可用（白名单三处一起放行），而常驻图仍不收这颗', () => {
    expect(recordNodeProblem('action:showEffect')).toBeUndefined();
    const s = game();
    const activation = card(s, [{ op: 'showEffect', effect: 'rise' }], true);
    expect(executeEffect(s, activation).trace.error).toBeUndefined();
    // 常驻图里不放：常驻图每次被读都会闪一下，那正是这一族要避免的
    const node = createNode('action:showEffect');
    const passiveGraph = createGraph('passive', '@passive');
    passiveGraph.nodes.push(node);
    const document = { version: 2 as const, graphs: [passiveGraph], variables: [], records: [] };
    const spec = nodeDefinition(node, passiveGraph, document);
    expect(nodePlacementProblems(node, spec, passiveGraph, s.catalog.cards['seed-brave']).join('\n')).toContain('只读图不能执行此操作');
  });
});

describe('FB-121 展示特效：节点端口与属性页', () => {
  const documentOf = (node: ReturnType<typeof createNode>) => {
    const graph = createGraph('event', '测试', 'onPlay');
    graph.nodes.push(node);
    return { graph, document: { version: 2 as const, graphs: [graph], variables: [], records: [] } };
  };
  const portsOf = (config: Record<string, unknown>) => {
    const node = { ...createNode('action:showEffect'), config };
    const { graph, document } = documentOf(node);
    return nodeDefinition(node, graph, document).inputs.map(port => port.id);
  };

  it('端口只有落点与种类用得上的那一个，换档就换一个端口', () => {
    expect(portsOf({ effect: 'burst', power: 'normal', tone: 'seat', anchor: 'unit' })).toEqual(['in', 'target']);
    expect(portsOf({ effect: 'ring', power: 'normal', tone: 'gold', anchor: 'panel' })).toEqual(['in', 'panel']);
    expect(portsOf({ effect: 'burst', power: 'normal', tone: 'white', anchor: 'center' })).toEqual(['in']);
    expect(portsOf({ effect: 'text', power: 'large', tone: 'seat', anchor: 'unit' })).toEqual(['in', 'target', 'text']);
    expect(portsOf({ effect: 'text', power: 'large', tone: 'seat', anchor: 'center' })).toEqual(['in', 'text']);
    // DEV-153：全屏那几件没有落点端口（钉死画面中央），大字横幅读文本端口。
    expect(portsOf({ effect: 'screenFlash', power: 'normal', tone: 'seat', anchor: 'unit' })).toEqual(['in']);
    expect(portsOf({ effect: 'banner', power: 'normal', tone: 'seat', anchor: 'unit' })).toEqual(['in', 'text']);
    // 镜头那几件：震屏与拉远全图一个端口都不要；推近与平移照落点给（与棋盘种类同一套端口逻辑）。
    expect(portsOf({ effect: 'shake', power: 'normal', tone: 'seat', anchor: 'unit' })).toEqual(['in']);
    expect(portsOf({ effect: 'zoomOut', power: 'normal', tone: 'seat', anchor: 'unit' })).toEqual(['in']);
    expect(portsOf({ effect: 'punchIn', power: 'normal', tone: 'seat', anchor: 'unit' })).toEqual(['in', 'target']);
    expect(portsOf({ effect: 'panTo', power: 'normal', tone: 'seat', anchor: 'panel' })).toEqual(['in', 'panel']);
  });

  it('五个下拉的候选与顺序就是那几张表（作者看到的与引擎认的是同一份），种类按范围收窄', () => {
    const node = { ...createNode('action:showEffect') };
    const { graph, document } = documentOf(node);
    node.config = { ...nodeDefinition(node, graph, document).config };
    const fields = nodeConfigFields(node, graph, document);
    expect(fields.options.scope).toEqual(Object.entries(FLASH_SCOPE_LABELS));
    expect(fields.options.power).toEqual(Object.entries(FLASH_POWER_LABELS));
    expect(fields.options.tone).toEqual(Object.entries(FLASH_TONE_LABELS));
    expect(fields.options.anchor).toEqual(Object.entries(FLASH_ANCHOR_LABELS));
    // 默认是爆芯（棋盘范围）：种类下拉只列那十件，范围行是棋盘特效，落点那一行在。
    expect(fields.options.effect.map(([id]) => id)).toEqual([...EFFECT_FLASH_KINDS_BY_SCOPE.board]);
    expect(fields.config).toMatchObject({ scope: 'board', effect: 'burst' });
    expect(fields.config).toHaveProperty('anchor');
    expect(fields.labels).toMatchObject({ scope: '特效范围', effect: '特效种类', power: '强度', tone: '配色', anchor: '落点' });
    // 换到全屏种类：范围行跟着变成全屏特效，种类下拉收窄成那八件，落点那一行撤掉。
    const full = { ...createNode('action:showEffect'), config: { effect: 'shockwave', power: 'normal', tone: 'seat', anchor: 'unit' } };
    const fullDoc = documentOf(full);
    const fullFields = nodeConfigFields(full, fullDoc.graph, fullDoc.document);
    expect(fullFields.config).toMatchObject({ scope: 'fullscreen' });
    expect(fullFields.config).not.toHaveProperty('anchor');
    expect(fullFields.options.effect.map(([id]) => id)).toEqual([...EFFECT_FLASH_KINDS_BY_SCOPE.fullscreen]);
    // 镜头范围：推近特写还带落点行；震屏没有（那一档落点钉死）。
    const cam = { ...createNode('action:showEffect'), config: { effect: 'punchIn', power: 'normal', tone: 'seat', anchor: 'unit' } };
    const camDoc = documentOf(cam);
    const camFields = nodeConfigFields(cam, camDoc.graph, camDoc.document);
    expect(camFields.config).toMatchObject({ scope: 'camera' });
    expect(camFields.config).toHaveProperty('anchor');
    const shake = { ...createNode('action:showEffect'), config: { effect: 'shake', power: 'normal', tone: 'seat', anchor: 'unit' } };
    const shakeDoc = documentOf(shake);
    expect(nodeConfigFields(shake, shakeDoc.graph, shakeDoc.document).config).not.toHaveProperty('anchor');
    // 别的节点没有被这五个键误伤（候选空＝那颗节点上根本不出现这几行）。
    const other = { ...createNode('action:log') };
    other.config = { text: '' };
    const otherFields = nodeConfigFields(other, graph, document);
    expect(otherFields.options.scope).toEqual([]);
    expect(otherFields.options.effect).toEqual([]);
    expect(otherFields.options.power).toEqual([]);
    expect(otherFields.options.anchor).toEqual([]);
  });

  it('默认档＝闪光爆芯／标准／席位色／挂在单位身上（不配也有一件能看的东西）', () => {
    const node = createNode('action:showEffect');
    const { graph, document } = documentOf(node);
    expect(nodeDefinition(node, graph, document).config).toMatchObject({ effect: 'burst', power: 'normal', tone: 'seat', anchor: 'unit' });
  });
});

