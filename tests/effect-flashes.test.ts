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
import { FLASH_ANCHOR_LABELS, FLASH_KIND_LABELS, FLASH_POWER_LABELS, FLASH_TONE_LABELS } from '../src/shared/labels';
import {
  EFFECT_FLASH_ANCHORS, EFFECT_FLASH_KINDS, EFFECT_FLASH_POWERS, EFFECT_FLASH_TONES,
  FLASH_CONCURRENCY, FLASH_DURATIONS, FLASH_TEXT_MAX,
  admitFlashes, clampFlashText, flashColor, flashDurationMs, flashRays, flashRisePoints, flashScale, flashTextSize, resolveFlash,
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
  it('四张档位清单与那四张中文表一一对应（加了档位忘了配中文名会当场红）', () => {
    expect(Object.keys(FLASH_KIND_LABELS)).toEqual([...EFFECT_FLASH_KINDS]);
    expect(Object.keys(FLASH_POWER_LABELS)).toEqual([...EFFECT_FLASH_POWERS]);
    expect(Object.keys(FLASH_TONE_LABELS)).toEqual([...EFFECT_FLASH_TONES]);
    expect(Object.keys(FLASH_ANCHOR_LABELS)).toEqual([...EFFECT_FLASH_ANCHORS]);
    // 首批就是四件套（真人 2026-11-30 20:4x 圈的「四件套最省」）：双环反转、格子亮起、落星雨没进来。
    expect(EFFECT_FLASH_KINDS).toEqual(['burst', 'ring', 'rise', 'text']);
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

  it('颜色只有三个出口，席位色读不到就退中性灰', () => {
    expect(flashColor('gold')).toBe('#d9a13a');
    expect(flashColor('white')).toBe('#f4f6ef');
    expect(flashColor('seat', '#e98349')).toBe('#e98349');
    expect(flashColor('seat')).toBe('#8d958a');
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
  });

  it('四个下拉的候选与顺序就是那四张表（作者看到的与引擎认的是同一份）', () => {
    const node = { ...createNode('action:showEffect') };
    const { graph, document } = documentOf(node);
    node.config = { ...nodeDefinition(node, graph, document).config };
    const fields = nodeConfigFields(node, graph, document);
    expect(fields.options.effect).toEqual(Object.entries(FLASH_KIND_LABELS));
    expect(fields.options.power).toEqual(Object.entries(FLASH_POWER_LABELS));
    expect(fields.options.tone).toEqual(Object.entries(FLASH_TONE_LABELS));
    expect(fields.options.anchor).toEqual(Object.entries(FLASH_ANCHOR_LABELS));
    expect(fields.labels).toMatchObject({ effect: '特效种类', power: '强度', tone: '配色', anchor: '落点' });
    // 别的节点没有被这四个键误伤（候选空＝那颗节点上根本不出现这几行）
    const other = { ...createNode('action:log') };
    other.config = { text: '' };
    const otherFields = nodeConfigFields(other, graph, document);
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

