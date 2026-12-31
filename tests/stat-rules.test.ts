import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game';
import { passiveAdjustments, roll, stat, context, type HookEvent } from '../src/engine/helpers';
import { evaluatePassiveModifier } from '../src/engine/effects';
import { grantReserve } from '../src/engine/reserves';
import { nodeDefinition } from '../src/shared/graph/registry';
import { graphEffectText } from '../src/shared/graph/text';
import { asNumber } from '../src/shared/effectValues';
import { effectiveStat, type StatAdjustment } from '../src/shared/statRules';
import { upgradeLegacyStats } from '../src/shared/legacyStats';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import { effectText } from '../src/shared/effectText';
import type { EffectGraphDocument } from '../src/shared/graph/types';
import type { CardDefinition, Definition, GameState, PassiveEffect, ReserveDefinition, Statement } from '../src/shared/types';

/**
 * 2026-12-09（真人提）：给「常驻属性修正」像「伤害调整」一样增加「运算」一项——运算类型与其一致
 *（+ − × ÷ % 下限 上限），合并严格走「加减-乘除-下限-上限」、与获得顺序无关，在这之上最后再处理
 *「能力固定」；骰子数量增加与倍率合并成「骰子数量」一项。2026-12-31（真人改口径）：取模（%）从
 * 乘除段挪到最后，合并顺序变为「加减-乘除-下限-上限-取余」。前半截钉判定层（statRules.effectiveStat），
 * 后半截钉引擎接线（stat() / roll() / 收集通道 / 迁移兼容）与界面措辞。真人给的例子逐字钉进去：
 * 按顺序获得 +1、×2、−2 三条，打在原本 5 点攻击上＝(5 + 1 − 2) × 2＝8（按获得顺序算会是 9）。
 */
function game(): GameState {
  const c = toCatalog(samplePack());
  return createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
}
/** 一件只在指定人手里、带这份常驻图的 GIFT：常驻规则的收件人按「读它的那个席位」收口（与 damage-rules 测试同款）。 */
function gift(s: GameState, id: string, name: string, body: Statement[], hand: number = 0, definitionId: string = 'seed-pocket') {
  s.catalog.cards[id] = { ...s.catalog.cards[definitionId], id, name, cardType: 'gift', cost: 0, passiveEffect: { target: { kind: 'self' }, body } } as CardDefinition;
  s.players[hand].hand = [{ uid: `${id}-card`, definitionId: id }, ...(s.players[hand].hand ?? [])];
  return id;
}
/** 一颗「常驻属性修正」语句（缺省＝攻击、加 1、无场合限定——各条测试只写它关心的那几个字段）。 */
function modifier(partial: Record<string, unknown> = {}): Statement {
  return { op: 'passiveModifier', stat: 'atk', operator: '+', amount: literal(1), ...partial } as Statement;
}
/** 收集到的一条修正（判定层入参）。 */
function item(operator: StatAdjustment['operator'], amount: number, extra: Partial<StatAdjustment> = {}): StatAdjustment {
  return { operator, amount, sourceId: 's', sourceName: '', ...extra };
}

describe('2026-12-09 passive modifier operations', () => {
  it('merges by operator class, not by acquisition order — the real example lands on 8', () => {
    // 真人原话的例子换成属性侧：+1、×2、−2 三条，打在原本 5 点攻击上＝(5 + 1 − 2) × 2＝8。
    const plus = item('+', 1), times = item('*', 2), minus = item('-', 2);
    expect(effectiveStat(5, [plus, times, minus])).toBe(8);
    // 与获得顺序无关：加减那几条换个位置，结果不变。
    expect(effectiveStat(5, [minus, plus, times])).toBe(8);
    // 加减先于乘除：基础 3 点上挂 ×2 与 +1 → (3+1)×2＝8，不是 3×2+1＝7。
    expect(effectiveStat(3, [times, plus])).toBe(8);
    expect(effectiveStat(3, [plus, times])).toBe(8);
  });

  it('accumulates additions and subtractions without a zero floor (stats may be negative)', () => {
    expect(effectiveStat(5, [item('+', 2), item('+', 3)])).toBe(10);
    expect(effectiveStat(5, [item('-', 2), item('-', 3)])).toBe(0);
    // 属性这边没有「负数按 0」：1 − 5 ＝ −4 就是 −4（各属性既有上下限在结算侧收口）。
    expect(effectiveStat(1, [item('-', 5)])).toBe(-4);
    expect(effectiveStat(1, [item('-', 5), item('+', 5)])).toBe(1);
  });

  it('applies multiply, divide and modulo one by one without rounding midway', () => {
    expect(effectiveStat(3, [item('*', 2)])).toBe(6);
    expect(effectiveStat(3, [item('*', 0)])).toBe(0);
    // ÷ 是真除：3 ÷ 2 ＝ 1.5，中途不取整。
    expect(effectiveStat(3, [item('/', 2)])).toBe(1.5);
    expect(effectiveStat(7, [item('%', 3)])).toBe(1);
    // 除数为 0 的 ÷ / % 跳过，非有限数值不参与——别把读数算成 NaN。
    expect(effectiveStat(4, [item('/', 0)])).toBe(4);
    expect(effectiveStat(4, [item('%', 0)])).toBe(4);
    expect(effectiveStat(4, [item('*', Number.POSITIVE_INFINITY)])).toBe(4);
    // 负除数合法（符号翻转）：7 ÷ −2 ＝ −3.5。
    expect(effectiveStat(7, [item('/', -2)])).toBe(-3.5);
    // 取余逐颗按结算顺序来（% 不交换；2026-12-31 起排在最后）：10 %7 %3 与 10 %3 %7 不同。
    expect(effectiveStat(10, [item('%', 7), item('%', 3)])).toBe(0);
    expect(effectiveStat(10, [item('%', 3), item('%', 7)])).toBe(1);
  });

  it('applies modulo last, after the bound clamps (2026-12-31)', () => {
    // 取余排在上限之后：先下限再取余。(0+3)→下限 5 抬到 5→5 % 3＝2（旧顺序会是 3 % 3＝0→抬到 5）。
    expect(effectiveStat(0, [item('+', 3), item('min', 5), item('%', 3)])).toBe(2);
    // 上限先压：10→max 8 压到 8→8 % 3＝2（旧顺序会是 10 % 3＝1）。
    expect(effectiveStat(10, [item('max', 8), item('%', 3)])).toBe(2);
    // 取余之后不再回夹：min 5 不会把 3 抬回去——10 % 7＝3 落在下限以下（「取余最后」的固有结果）。
    expect(effectiveStat(10, [item('min', 5), item('%', 7)])).toBe(3);
    // 取余段照旧跳过 0 除数与非有限。
    expect(effectiveStat(10, [item('min', 2), item('%', 0)])).toBe(10);
    expect(effectiveStat(5, [item('min', Number.POSITIVE_INFINITY), item('%', 3)])).toBe(Number.POSITIVE_INFINITY);
    // 多条 % 仍按结算顺序逐颗来（上限之后）：15 %7 %4＝1，15 %4 %7＝3。
    expect(effectiveStat(20, [item('max', 15), item('%', 7), item('%', 4)])).toBe(1);
    expect(effectiveStat(20, [item('max', 15), item('%', 4), item('%', 7)])).toBe(3);
  });

  it('clamps with the strictest bounds after all arithmetic — lower before upper', () => {
    expect(effectiveStat(1, [item('+', 2), item('min', 3)])).toBe(3);
    expect(effectiveStat(1, [item('+', 2), item('max', 2)])).toBe(2);
    // 下限与上限打架（下限 5、上限 2）：先下限后上限，上限赢——那正是这条顺序。
    expect(effectiveStat(1, [item('+', 2), item('min', 5), item('max', 2)])).toBe(2);
    // 多条各有限：下限取最严（4）。
    expect(effectiveStat(1, [item('+', 2), item('min', 2), item('*', 1), item('min', 4)])).toBe(4);
    // 上限取最严（6）。
    expect(effectiveStat(20, [item('*', 1), item('max', 10), item('max', 6)])).toBe(6);
    // 界限只夹结果、不改运算：下限 100 时 (1−5) 先算完再夹 → 100。
    expect(effectiveStat(1, [item('min', 100), item('-', 5), item('max', 200)])).toBe(100);
  });

  it('guards the node config in the editor: bad stat or operator is named on the spot', () => {
    const graph = { kind: 'passive' } as never, document = { graphs: [], variables: [], records: [] } as never;
    const node = (config: Record<string, unknown>) => ({ id: 'm', type: 'action:passiveModifier', position: { x: 0, y: 0 }, config, values: {} });
    expect(() => nodeDefinition(node({ stat: 'atk', operator: '^' }) as never, graph, document)).toThrow();
    expect(() => nodeDefinition(node({ stat: 'hp', operator: '+' }) as never, graph, document)).toThrow();
    // 取值对的那颗：运算候选与「伤害调整」同源（七种、下限 / 上限措辞一致）。
    const spec = nodeDefinition(node({ stat: 'diceCount', operator: '*' }) as never, graph, document);
    expect(spec.configOptions?.operator?.map(([id]) => id)).toEqual(['+', '-', '*', '/', '%', 'min', 'max']);
    expect(spec.configOptions?.operator?.find(([id]) => id === 'min')?.[1]).toBe('下限');
    // 缺省运算：不带 operator 的旧节点按「＋」读，不报错。
    expect(() => nodeDefinition(node({ stat: 'atk' }) as never, graph, document)).not.toThrow();
  });

  it('merges passive modifiers on the stat reading, independent of acquisition order', () => {
    const s = game();
    // 三件作品各贡献一条（GIFT 挂在手牌上＝按手牌顺序结算）：(0 + 1 − 2) × 2 ＝ −2，攻击读成 −2。
    gift(s, 'sr-a', '加一', [modifier({ operator: '+', amount: literal(1) })]);
    gift(s, 'sr-b', '乘二', [modifier({ operator: '*', amount: literal(2) })]);
    gift(s, 'sr-c', '减二', [modifier({ operator: '-', amount: literal(2) })]);
    expect(stat(s, 'u0', 'atk')).toBe(-2);
    // 与获得顺序无关：把手牌顺序倒过来（结算顺序跟着变），结果不变。
    s.players[0].hand = [{ uid: 'sr-a-card', definitionId: 'sr-a' }, { uid: 'sr-b-card', definitionId: 'sr-b' }, { uid: 'sr-c-card', definitionId: 'sr-c' }, ...s.players[0].hand.slice(3)];
    expect(stat(s, 'u0', 'atk')).toBe(-2);
    // 除数为 0 的 ÷ 跳过：挂一条 ÷0，读数不变（−2）。
    gift(s, 'sr-d', '除零', [modifier({ operator: '/', amount: literal(0) })]);
    expect(stat(s, 'u0', 'atk')).toBe(-2);
    // 禁用作品整份撤下（与现成常驻规则同一条口径）。
    s.disabled = ['sr-a', 'sr-b', 'sr-c'];
    expect(stat(s, 'u0', 'atk')).toBe(0);
    s.disabled = [];
    // 只压读它的那个席位：u1 手里没有这三件作品。
    expect(stat(s, 'u1', 'atk')).toBe(0);
  });

  it('settles modulo after bounds on the stat reading too (2026-12-31)', () => {
    const s = game();
    // 引擎接线同一条口径：(0+3) → 下限 5 → 5 % 3 ＝ 2（旧顺序会是 3 % 3 ＝ 0 → 抬到 5）。
    gift(s, 'sr-mod-last', '取余最后', [modifier({ operator: '+', amount: literal(3) }), modifier({ operator: 'min', amount: literal(5) }), modifier({ operator: '%', amount: literal(3) })]);
    expect(stat(s, 'u0', 'atk')).toBe(2);
  });

  it('keeps the fixed value last: fixStat replaces the whole merged reading', () => {
    const s = game();
    // 「能力固定」排在这条链之上最后处理：×2 的修正照常参与合并，但读数最终是钉住的那个数。
    gift(s, 'sr-fix', '钉住', [{ op: 'fixStat', stat: 'atk', amount: literal(4) } as Statement]);
    gift(s, 'sr-times', '乘二', [modifier({ operator: '*', amount: literal(2) })]);
    expect(stat(s, 'u0', 'atk')).toBe(4);
    // 撤掉固定后回到合并口径：(0 + 0) × 2 ＝ 0（纯乘除的加值基数是 0）。
    s.players[0].hand = s.players[0].hand.filter(card => card.definitionId !== 'sr-fix');
    expect(stat(s, 'u0', 'atk')).toBe(0);
    // 手牌上限的 0 下限照旧收口：钉负数按 0 算（钉 0 本身就是 0）。
    gift(s, 'sr-fix2', '钉手牌', [{ op: 'fixStat', stat: 'handKeep', amount: literal(-1) } as Statement]);
    expect(stat(s, 'u0', 'handKeep')).toBe(0);
  });

  it('merges dice count with operators and clamps to 1–12 per roll', () => {
    const s = game();
    const dice = (definitionId: string, body: Statement[]) => { s.catalog.cards[definitionId] = { ...s.catalog.cards['seed-pocket'], id: definitionId, name: definitionId, cardType: 'gift', cost: 0, passiveEffect: { target: { kind: 'self' }, body } } as CardDefinition; s.players[0].hand = [{ uid: `${definitionId}-card`, definitionId }, ...s.players[0].hand]; };
    // 加 2：(1 + 2) ＝ 3 枚。
    dice('sr-dice-plus', [modifier({ stat: 'diceCount', amount: literal(2) })]);
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(3);
    // 再挂一条 ×2：(1 + 2) × 2 ＝ 6 枚（倍率乘在「基础＋加值」之上，与旧「数量＋倍率」同一条口径）。
    dice('sr-dice-times', [modifier({ stat: 'diceCount', operator: '*', amount: literal(2) })]);
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(6);
    // 上限夹到 12：再挂 ×3 会到 18，夹成 12。
    dice('sr-dice-cap', [modifier({ stat: 'diceCount', operator: '*', amount: literal(3) })]);
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(12);
    // 下限抬到 4：(1 + 2) × 2 × 3 ＝ 18 已过上限；去掉上限那条，改挂下限 4 → 4。
    s.players[0].hand = s.players[0].hand.filter(card => !['sr-dice-cap'].includes(card.definitionId));
    dice('sr-dice-floor', [modifier({ stat: 'diceCount', operator: 'min', amount: literal(4) })]);
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(6);
    // 场合限定：只对「移动」生效的那条，在攻击掷骰里不参合。
    s.players[0].hand = [];
    dice('sr-dice-gated', [modifier({ stat: 'diceCount', amount: literal(5), purposes: ['移动'] })]);
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(6);
    expect(roll(s, 'u0', 'atk', [] as HookEvent[]).dice).toBe(1);
  });

  it('scales reserve layers on additions only, mirroring the old dice-multiply behaviour', () => {
    const s = game();
    const def: ReserveDefinition = { id: 'sr-layers', kind: 'reserve', name: '层数修正', author: '', description: '', revision: 1, unit: 'turn', stacking: 'stack', scripts: [], passiveEffect: { target: { kind: 'self' }, body: [modifier({ amount: literal(1) }), modifier({ operator: '*', amount: literal(2) })] } };
    s.catalog.reserves = { ...(s.catalog.reserves ?? {}), [def.id]: def };
    // 3 层：加值 ×3（0 + 3），倍率不按层缩放 → (0 + 3) × 2 ＝ 6。
    grantReserve(s, def, 'u0', 3, 3);
    expect(stat(s, 'u0', 'atk')).toBe(6);
    // 1 层时同一条 = (0 + 1) × 2 ＝ 2——层数只放大加减，与旧「骰子数量倍率忽略层数」一致。
    s.reserves = s.reserves!.map(instance => ({ ...instance, layers: 1 }));
    expect(stat(s, 'u0', 'atk')).toBe(2);
  });

  it('keeps legacy works settled: diceMultiply reads as ×, missing operator reads as +', () => {
    const s = game();
    // 旧语句（stat: diceMultiply、没有 operator）：按乘算，倍率 3 → (1 + 0) × 3 ＝ 3 枚。
    gift(s, 'sr-legacy-mul', '旧倍率', [{ op: 'passiveModifier', stat: 'diceMultiply', amount: literal(3) } as Statement]);
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(3);
    // 旧语句（stat: diceCount、没有 operator）：按加算 → 1 + 2 ＝ 3 枚。
    s.players[0].hand = [{ uid: 'sr-legacy-add-card', definitionId: 'sr-legacy-add' }];
    s.catalog.cards['sr-legacy-add'] = { ...s.catalog.cards['seed-pocket'], id: 'sr-legacy-add', name: '旧加值', cardType: 'gift', cost: 0, passiveEffect: { target: { kind: 'self' }, body: [{ op: 'passiveModifier', stat: 'diceCount', amount: literal(2) } as Statement] } } as CardDefinition;
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(3);
    // 简单通道（definition.passive）：diceMultiply 照旧乘算、diceCount 照旧加算（不迁移字段）。
    //（先清空手牌，只剩角色那份简单通道：(1 + 1) × 2 ＝ 4 枚。）
    s.players[0].hand = [];
    const character = s.catalog.characters['seed-wanderer'];
    character.passive = { ...(character.passive ?? {}), diceMultiply: 2, diceCount: 1 };
    expect(roll(s, 'u0', 'move', [] as HookEvent[]).dice).toBe(4);
    // 收集通道的署名（与 damageAdjustments 同款）：每条都带上来源作品名与 ID。
    const items = passiveAdjustments(s, s.players[0], 'diceCount');
    expect(items).toHaveLength(2);
    expect(items.every(entry => entry.sourceName === '基础角色' && entry.sourceId === 'seed-wanderer')).toBe(true);
    expect(evaluatePassiveModifier(s, 'probe', { body: [modifier({ operator: '*', amount: literal(2) })] }, context(s, 'u0'), 'atk', 'u0', true)).toBe(0);
  });

  it('migrates diceMultiply to diceCount + × on load, and round-trips the operator', () => {
    const pack = { format: 'orange-forge' as const, version: 5, name: 'SR', definitions: [
      { kind: 'card' as const, id: 'sr-mig', name: '迁移', author: '', revision: 1, description: '', cardType: 'gift' as const, cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
        effectGraph: { version: 2 as const, graphs: [{ id: 'g', name: '常驻', kind: 'passive' as const, nodes: [
          { id: 'e', type: 'entry' as const, position: { x: 0, y: 0 }, config: {}, values: {} },
          { id: 'm', type: 'action:passiveModifier' as const, position: { x: 300, y: 0 }, config: { stat: 'diceMultiply' }, values: { amount: 2 } },
        ], edges: [{ id: 'x', kind: 'exec' as const, source: 'e', sourcePort: 'next', target: 'm', targetPort: 'in' }], inputs: [], outputs: [] }], variables: [], records: [] },
        passiveEffect: { target: { kind: 'self' as const }, body: [{ op: 'passiveModifier' as const, stat: 'diceMultiply' as const, amount: { op: 'literal' as const, value: 2 } }] },
      },
    ] };
    const upgraded = upgradeLegacyStats(pack) as typeof pack;
    const graph = upgraded.definitions[0].effectGraph!.graphs[0];
    expect(graph.nodes.find(node => node.id === 'm')?.config).toMatchObject({ stat: 'diceCount', operator: '*' });
    expect(upgraded.definitions[0].passiveEffect!.body[0]).toMatchObject({ stat: 'diceCount', operator: '*' });
    // 已经带 operator 的新节点不动（改写成 diceCount ＋ × 只对缺 operator 的旧值生效）。
    const fresh = upgradeLegacyStats({ kind: 'card' as const, id: 'sr-fresh', name: '新', author: '', revision: 1, description: '', cardType: 'gift' as const, cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
      passiveEffect: { target: { kind: 'self' as const }, body: [{ op: 'passiveModifier' as const, stat: 'diceCount' as const, operator: '+' as const, amount: { op: 'literal' as const, value: 1 } }] } }) as { passiveEffect?: PassiveEffect };
    expect(fresh.passiveEffect!.body[0]).toMatchObject({ stat: 'diceCount', operator: '+' });
  });

  it('writes the operator into the details text and the generated node line', () => {
    // 作品明细那句（语句侧）：运算措辞复用伤害那组，并把顺序写出来。
    const text = effectText([], undefined, { target: { kind: 'self' }, body: [modifier({ operator: '*', amount: literal(2) })] });
    expect(text).toContain('乘以');
    expect(text).toContain('先加减、再乘除、再下限后上限、最后取余');
    expect(text).toContain('能力固定最后');
    const minText = effectText([], undefined, { target: { kind: 'self' }, body: [modifier({ stat: 'diceCount', operator: 'min', amount: literal(3) } as Statement)] });
    expect(minText).toContain('以下限 3 约束');
    // 节点生成文本那条（图侧）：属性名与运算都要读得出来。
    const document = { version: 2, graphs: [{ id: 'g1', name: '常驻生效', kind: 'passive', nodes: [
      { id: 'e', type: 'entry', position: { x: 0, y: 0 }, config: {}, values: {} },
      { id: 'm', type: 'action:passiveModifier', position: { x: 300, y: 0 }, config: { stat: 'atk', operator: '*' }, values: { amount: 2 } },
    ], edges: [{ id: 'x', kind: 'exec', source: 'e', sourcePort: 'next', target: 'm', targetPort: 'in' }], inputs: [], outputs: [] }], variables: [], records: [] } as unknown as EffectGraphDocument;
    const line = graphEffectText(document, 'g1');
    expect(line).toContain('常驻属性修正');
    expect(line).toContain('运算 *');
  });
});
