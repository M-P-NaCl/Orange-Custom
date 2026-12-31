import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game';
import { damageAdjustments, damageHp, type HookEvent } from '../src/engine/helpers';
import { nodeDefinition } from '../src/shared/graph/registry';
import { asNumber } from '../src/shared/effectValues';
import { damageScopeMatches, effectiveDamage, DAMAGE_NO_LIMIT, type DamageAdjustment, type DamageOperator } from '../src/shared/damageRules';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import { compileEffectGraph } from '../src/shared/graph/compiler';
import { decodePack, encodePack, validatePack } from '../src/shared/content';
import { effectText } from '../src/shared/effectText';
import type { EffectGraphDocument } from '../src/shared/graph/types';
import type { CardDefinition, Definition, GameState, PassiveEffect, Statement } from '../src/shared/types';

/**
 * FB-131（真人 2026-12-05 提，三轮确认）：常驻生效节点「伤害调整」。
 * 前半截钉判定层（damageRules.ts 的合并顺序、上下限与「负数按 0」），后半截钉引擎接线——
 * damageHp 那趟收集（方向 × 范围 × 收件人）、图节点那条编译路径、节点属性页的取值守卫，
 * 以及作品内容的存取往返与明细措辞。真人给的例子逐字钉进去：
 * 按顺序获得 +1、×2、−2 三条，打在原本 1 点的伤害上＝(1+1−2)×2＝0。
 */
function game(): GameState {
  const c = toCatalog(samplePack());
  const s = createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
  // 示例角色只有 5 点生命：这一组测试一笔笔叠着打，先把血抬高，免得中途倒地把伤害数字吃掉（onKO 也会多进一条事件）。
  for (const p of s.players) p.hp = 50;
  return s;
}
/** 一件只在指定人手里、带这份常驻图的 GIFT：常驻规则的收件人按「读它的那个席位」收口（与 stat-fixes 测试同款）。 */
function gift(s: GameState, id: string, name: string, body: Statement[], hand: number = 0, definitionId: string = 'seed-pocket') {
  s.catalog.cards[id] = { ...s.catalog.cards[definitionId], id, name, cardType: 'gift', cost: 0, passiveEffect: { target: { kind: 'self' }, body } } as CardDefinition;
  s.players[hand].hand = [{ uid: `${id}-card`, definitionId: id }, ...(s.players[hand].hand ?? [])];
  return id;
}
/** 一颗「伤害调整」语句（缺省＝受到的伤害、加 1、两类通用、不限上下限——各条测试只写它关心的那几个字段）。 */
function adjust(partial: Record<string, unknown> = {}): Statement {
  return { op: 'adjustDamage', direction: 'received', operator: '+', amount: literal(1), ...partial } as Statement;
}
/** 收集到的一条调整（判定层入参）。 */
function item(operator: DamageOperator, amount: number, extra: Partial<DamageAdjustment> = {}): DamageAdjustment {
  return { direction: 'received', operator, amount, min: DAMAGE_NO_LIMIT, max: DAMAGE_NO_LIMIT, sourceId: 's', sourceName: '', ...extra };
}

describe('FB-131 damage adjustment rules', () => {
  it('merges by operator class, not by acquisition order — the real example lands on 0', () => {
    // 真人原话：按顺序获得 +1、*2、-2 的效果时，造成原本 1 点伤害，最终会变为 0 点。
    // 先全部加减（1+1-2＝0），再乘除（0×2＝0）；若按获得顺序算会是 1，正是要区分的那种。
    const plus = item('+', 1), times = item('*', 2), minus = item('-', 2);
    expect(effectiveDamage(1, [plus, times, minus])).toBe(0);
    // 与获得顺序无关：加减那几条换个位置，结果不变。
    expect(effectiveDamage(1, [minus, plus, times])).toBe(0);
    // 加减先于乘除：基础 5 点上挂 ×2 与 +1 → (5+1)×2＝12，不是 5×2+1＝11。
    expect(effectiveDamage(5, [times, plus])).toBe(12);
    expect(effectiveDamage(5, [plus, times])).toBe(12);
  });

  it('accumulates additions and subtractions, clamping negatives only at the end', () => {
    expect(effectiveDamage(5, [item('+', 2), item('+', 3)])).toBe(10);
    expect(effectiveDamage(5, [item('-', 2), item('-', 3)])).toBe(0);
    // 中途可以为负、最后才按 0：1 − 5 ＝ −4 → 0；但 −5 再 +5 是 1，不是先夹成 0 再加。
    expect(effectiveDamage(1, [item('-', 5)])).toBe(0);
    expect(effectiveDamage(1, [item('-', 5), item('+', 5)])).toBe(1);
    expect(effectiveDamage(3, [item('-', 10)])).toBe(0);
  });

  it('applies multiply, divide and modulo one by one without rounding midway', () => {
    expect(effectiveDamage(3, [item('*', 2)])).toBe(6);
    expect(effectiveDamage(3, [item('*', 0)])).toBe(0);
    // ÷ 是真除：3 ÷ 2 ＝ 1.5，中途不取整（取整只在引擎伤害结算那一步的 bounded()）。
    expect(effectiveDamage(3, [item('/', 2)])).toBe(1.5);
    expect(effectiveDamage(7, [item('%', 3)])).toBe(1);
    // 除数为 0 的 ÷ / % 跳过，非有限数值不参与——别把伤害算成 NaN。
    expect(effectiveDamage(4, [item('/', 0)])).toBe(4);
    expect(effectiveDamage(4, [item('%', 0)])).toBe(4);
    expect(effectiveDamage(4, [item('*', Number.POSITIVE_INFINITY)])).toBe(4);
    // 负除数合法（符号翻转，最后由「负数按 0」收口）：7 ÷ −2 ＝ −3.5 → 0。
    expect(effectiveDamage(7, [item('/', -2)])).toBe(0);
    // 取余逐颗按结算顺序来（% 不交换；2026-12-31 起排在最后）：10 %7 %3 与 10 %3 %7 不同。
    expect(effectiveDamage(10, [item('%', 7), item('%', 3)])).toBe(0);
    expect(effectiveDamage(10, [item('%', 3), item('%', 7)])).toBe(1);
  });

  it('applies modulo last, after the bound clamps and before the zero floor (2026-12-31)', () => {
    // 取余排在上限之后：min 5 不会把 3 抬回去——10 % 7 ＝ 3 落在下限以下（旧顺序会是 3 → 抬到 5）。
    expect(effectiveDamage(10, [item('min', 5), item('%', 7)])).toBe(3);
    // 上限先压：10 → max 8 压到 8 → 8 % 3 ＝ 2（旧顺序会是 10 % 3 ＝ 1）。
    expect(effectiveDamage(10, [item('max', 8), item('%', 3)])).toBe(2);
    // 取余段照旧跳过 0 除数与非有限。
    expect(effectiveDamage(4, [item('min', 2), item('%', 0)])).toBe(4);
    expect(effectiveDamage(5, [item('min', Number.POSITIVE_INFINITY), item('%', 3)])).toBe(Number.POSITIVE_INFINITY);
    // 负读数取余后仍由「负数按 0」收口：1 − 5 ＝ −4，−4 % 3 ＝ −1 → 0。
    expect(effectiveDamage(1, [item('-', 5), item('%', 3)])).toBe(0);
  });

  it('clamps with the strictest bounds after all arithmetic — lower before upper, negative last', () => {
    // 单颗上下限：(1+2)＝3，下限 3 → 3；上限 2 → 2。
    expect(effectiveDamage(1, [item('+', 2), item('min', 3)])).toBe(3);
    expect(effectiveDamage(1, [item('+', 2), item('max', 2)])).toBe(2);
    // 下限与上限打架（下限 5、上限 2）：先下限后上限，上限赢——那正是这条顺序。
    expect(effectiveDamage(1, [item('+', 2), item('min', 5), item('max', 2)])).toBe(2);
    // 多条各有限：下限取最严（4）；-1 的不参与。
    expect(effectiveDamage(1, [item('+', 2), item('min', 2), item('*', 1), item('min', 4)])).toBe(4);
    // 上限取最严（6）。
    expect(effectiveDamage(20, [item('*', 1), item('max', 10), item('max', 6)])).toBe(6);
    // 界限只夹结果、不改运算：下限 100 时 (1−5) 先算完再夹 → 100。
    expect(effectiveDamage(1, [item('min', 100), item('-', 5), item('max', 200)])).toBe(100);
    // Old works with separate bound properties continue to settle identically.
    expect(effectiveDamage(1, [item('+', 2, { min: 5, max: 2 })])).toBe(2);
  });

  it('matches damage scope by checkbox, empty meaning both kinds', () => {
    expect(damageScopeMatches([], true)).toBe(true);
    expect(damageScopeMatches([], false)).toBe(true);
    expect(damageScopeMatches(undefined, true)).toBe(true);
    expect(damageScopeMatches(['attack'], true)).toBe(true);
    expect(damageScopeMatches(['attack'], false)).toBe(false);
    expect(damageScopeMatches(['effect'], true)).toBe(false);
    expect(damageScopeMatches(['effect'], false)).toBe(true);
    expect(damageScopeMatches(['attack', 'effect'], true)).toBe(true);
    expect(damageScopeMatches(['attack', 'effect'], false)).toBe(true);
  });

  it('collects per damage event: direction × scope × recipient, and fills the source name', () => {
    const s = game();
    const id = gift(s, 'fb131-plus', '伤害加值', [adjust({ operator: '+', amount: literal(2) })]);
    expect(damageAdjustments(s, 'u0', false, 'received')).toHaveLength(1);
    // 来源名与来源 ID 都署上（与「使用费用修正」同一条收口，界面与日志要写清是谁压的）。
    const collected = damageAdjustments(s, 'u0', false, 'received')[0];
    expect(collected.sourceName).toBe('伤害加值');
    expect(collected.sourceId).toBe(id);
    expect(collected.operator).toBe('+');
    expect(collected.amount).toBe(2);
    // 方向是这趟查询的口径：u0 身上这条是「受到的」，查「造成的」那趟收不到它。
    expect(damageAdjustments(s, 'u0', false, 'dealt')).toHaveLength(0);
    // 没挂任何调整的单位两趟都空（damageHp 里那条「原样通过」的快路）。
    expect(damageAdjustments(s, 'u1', true, 'dealt')).toHaveLength(0);
    // 禁用作品整份撤下（与现成常驻规则同一条口径）。
    s.disabled = [id];
    expect(damageAdjustments(s, 'u0', false, 'received')).toHaveLength(0);
  });

  it('adjusts damage at damageHp: effect damage, combat damage and each direction side', () => {
    const s = game();
    const before = asNumber(s.players[0].hp);
    gift(s, 'fb131-plus', '伤害加值', [adjust({ operator: '+', amount: literal(2) })]);
    // 效果伤害（combat=false）：3 ＋ 2 ＝ 5 点，伤害事件里也是 5（onDamage 的 amount 照调整后的数）。
    let hooks: HookEvent[] = [];
    damageHp(s, 'u0', 3, 'u1', hooks, false);
    expect(asNumber(s.players[0].hp)).toBe(before - 5);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].hook).toBe('onDamage');
    expect(hooks[0].context.amount).toBe(5);
    // 攻击伤害（combat=true）：同一件作品、同一个方向，战斗里那笔照调（累计掉 10 点）。
    hooks = [];
    damageHp(s, 'u0', 3, 'u1', hooks, true);
    expect(asNumber(s.players[0].hp)).toBe(before - 10);
    // 方向反过来：fb131-plus 是 u0「受到的」、fb131-dealt 是 u0「造成的」。
    gift(s, 'fb131-dealt', '造伤加值', [adjust({ direction: 'dealt', operator: '+', amount: literal(2) })]);
    // u0 打 u1：u0 的「造成的」那条适用（3 ＋ 2 ＝ 5）；「受到的」那条与这笔无关。
    damageHp(s, 'u1', 3, 'u0', [], false);
    expect(asNumber(s.players[1].hp)).toBe(before - 5);
    // u1 打 u2：来源那侧（u1）与承受那侧（u2）都没有对得上的条目 → 原样 3 点。
    damageHp(s, 'u2', 3, 'u1', [], false);
    expect(asNumber(s.players[2].hp)).toBe(before - 3);
  });

  it('filters by the scope checkboxes: attack-only skips effect damage', () => {
    const s = game();
    const before = asNumber(s.players[0].hp);
    gift(s, 'fb131-attack', '只调攻击', [adjust({ operator: '+', amount: literal(2), scopes: ['attack'] })]);
    damageHp(s, 'u0', 3, 'u1', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 3); // 效果伤害：没勾「效果伤害」就不适用
    damageHp(s, 'u0', 3, 'u1', [], true);
    expect(asNumber(s.players[0].hp)).toBe(before - 8); // 攻击伤害：3 ＋ 2 ＝ 5
  });

  it('runs the real example end to end: +1, ×2, −2 on 1 point lands on 0, on 5 lands on 8', () => {
    const s = game();
    const before = asNumber(s.players[0].hp);
    gift(s, 'fb131-a', '加一', [adjust({ operator: '+', amount: literal(1) })]);
    gift(s, 'fb131-b', '乘二', [adjust({ operator: '*', amount: literal(2) })]);
    gift(s, 'fb131-c', '减二', [adjust({ operator: '-', amount: literal(2) })]);
    // 三件作品各贡献一条，合并按类型分组（与获得顺序无关）：(1+1−2)×2＝0——HP 一点不掉；
    // DEV-289：落在 0 上就算「造成了 0 点伤害」，伤害事件照发、onDamage 数值 0。
    const hooks: HookEvent[] = [];
    damageHp(s, 'u0', 1, 'u1', hooks, false);
    expect(asNumber(s.players[0].hp)).toBe(before);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].hook).toBe('onDamage');
    expect(hooks[0].context.amount).toBe(0);
    // 同一组调整打在 5 点上：(5+1−2)×2＝8。
    damageHp(s, 'u0', 5, 'u1', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 8);
  });

  it('clamps with bounds at damageHp and treats a negative result as 0', () => {
    const s = game();
    const before = asNumber(s.players[0].hp);
    const drop = (definitionId: string) => { s.players[0].hand = s.players[0].hand.filter(card => card.definitionId !== definitionId); s.players[0].hp = before; };
    // 下限把 1 点抬到 2 点。
    gift(s, 'fb131-floor', '至少两点', [adjust({ operator: 'min', amount: literal(2) })]);
    damageHp(s, 'u0', 1, 'u1', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 2);
    // 上限：3 ＋ 5 ＝ 8，上限 2 → 2 点。
    drop('fb131-floor');
    gift(s, 'fb131-ceiling', '至多两点', [adjust({ operator: 'max', amount: literal(2) })]);
    damageHp(s, 'u0', 3, 'u1', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 2);
    // 负数按 0：1 − 9 ＝ −8 → 0，HP 一点不掉——DEV-289：落在 0 上算「造成了 0 点伤害」，伤害事件照发（数值 0）。
    drop('fb131-ceiling');
    gift(s, 'fb131-sub', '减到底', [adjust({ operator: '-', amount: literal(9) })]);
    const hooks: HookEvent[] = [];
    damageHp(s, 'u0', 1, 'u1', hooks, false);
    expect(asNumber(s.players[0].hp)).toBe(before);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].hook).toBe('onDamage');
    expect(hooks[0].context.amount).toBe(0);
  });

  it('counts a damage that lands on 0 as a real "0 damage" event (DEV-289)', () => {
    const s = game();
    const before = asNumber(s.players[0].hp);
    // 从一开始就是 0：效果伤害 0 点、没有任何调整——也算「造成了 0 点伤害」。
    let hooks: HookEvent[] = [];
    damageHp(s, 'u0', 0, 'u1', hooks, false);
    expect(asNumber(s.players[0].hp)).toBe(before);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].hook).toBe('onDamage');
    expect(hooks[0].context.amount).toBe(0);
    // ×0 调整：3 × 0 ＝ 0——同样落在 0 上，算「0 点伤害」。
    gift(s, 'fb131-zero', '乘零', [adjust({ operator: '*', amount: literal(0) })]);
    hooks = [];
    damageHp(s, 'u0', 3, 'u1', hooks, false);
    expect(asNumber(s.players[0].hp)).toBe(before);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].hook).toBe('onDamage');
    expect(hooks[0].context.amount).toBe(0);
    // 日志照发一行「受到 0 点伤害」，不是「没有受到伤害这回事」。
    expect(s.events.at(-1)!.text).toContain('受到 0 点伤害');
  });

  it('applies both directions when the same unit deals damage to itself', () => {
    const s = game();
    const before = asNumber(s.players[0].hp);
    gift(s, 'fb131-self', '自伤双调', [adjust({ direction: 'received', operator: '+', amount: literal(1) }), adjust({ direction: 'dealt', operator: '+', amount: literal(1) })]);
    // 场地伤害那类 source＝target 的场合：造成的与受到的各收各的，两颗都适用 → 2 ＋ 1 ＋ 1 ＝ 4。
    damageHp(s, 'u0', 2, 'u0', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 4);
  });

  it('guards the node config in the editor: bad direction or operator is named on the spot', () => {
    const graph = { kind: 'passive' } as never, document = { graphs: [], variables: [], records: [] } as never;
    const node = (config: Record<string, unknown>) => ({ id: 'd', type: 'action:adjustDamage', position: { x: 0, y: 0 }, config, values: {} });
    expect(() => nodeDefinition(node({ direction: 'both', operator: '+' }) as never, graph, document)).toThrow();
    expect(() => nodeDefinition(node({ direction: 'received', operator: '^' }) as never, graph, document)).toThrow();
    expect(() => nodeDefinition(node({ direction: 'received', operator: '+', scopes: ['battle'] }) as never, graph, document)).toThrow();
    // 取值对的那颗：两颗下拉的候选与措辞同源（方向表、算法表那套数值运算）。
    const spec = nodeDefinition(node({ direction: 'received', operator: '*' }) as never, graph, document);
    expect(spec.configOptions?.direction).toEqual([['dealt', '造成的伤害'], ['received', '受到的伤害']]);
    expect(spec.configOptions?.operator?.map(([id]) => id)).toEqual(['+', '-', '*', '/', '%', 'min', 'max']);
  });

  it('carries the node through graph compilation, content validation and the details text', () => {
    // 图节点那条路（工坊实际存的形状）：常驻图里的「伤害调整」节点编译成语句、config 原样透传。
    const s = game();
    const document = { version: 2, graphs: [{ id: 'g1', name: '常驻生效', kind: 'passive', nodes: [
      { id: 'e', type: 'entry', position: { x: 0, y: 0 }, config: {}, values: {} },
      { id: 'd', type: 'action:adjustDamage', position: { x: 300, y: 0 }, config: { direction: 'received', operator: '+', scopes: ['effect'], min: 0, max: 5 }, values: { amount: 2 } },
    ], edges: [
      { id: 'x', kind: 'exec', source: 'e', sourcePort: 'next', target: 'd', targetPort: 'in' },
      { id: 'y', kind: 'data', source: 'e', sourcePort: 'self', target: 'd', targetPort: 'target' },
    ], inputs: [], outputs: [] }], variables: [], records: [] } as unknown as EffectGraphDocument;
    const card = { kind: 'card', id: 'fb131-card', name: '伤害加值', author: '', revision: 1, description: '', cardType: 'gift', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [], effectGraph: document } as unknown as Definition;
    const compiled = compileEffectGraph(document, card);
    expect(compiled.passiveEffect?.body[0]).toMatchObject({ op: 'graph', graphId: 'g1' });
    // 运行时那条「graph」语句会按来源 ID 回查 definition.effectGraph——两份都要挂在作品上（与 validatePack 编译出来的形状一致）。
    s.catalog.cards['fb131-gift'] = { ...s.catalog.cards['seed-pocket'], id: 'fb131-gift', name: '图编译加值', cardType: 'gift', cost: 0, effectGraph: document, passiveEffect: compiled.passiveEffect as PassiveEffect } as CardDefinition;
    s.players[0].hand = [{ uid: 'fb131-gift-card', definitionId: 'fb131-gift' }, ...s.players[0].hand];
    const before = asNumber(s.players[0].hp);
    damageHp(s, 'u0', 1, 'u1', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 3); // 1 ＋ 2 ＝ 3，在上限 5 之内
    damageHp(s, 'u0', 9, 'u1', [], false);
    expect(asNumber(s.players[0].hp)).toBe(before - 8); // 9 ＋ 2 ＝ 11，上限 5 → 只扣 5 点
    // 内容存取：validatePack 认这颗节点，导出 → 导入一趟之后节点配置一字不动。
    const pack = { format: 'orange-forge' as const, version: 5, name: 'FB-131', definitions: [card] };
    const round = decodePack(encodePack(validatePack(pack)));
    const roundCard = round.definitions.find(definition => definition.id === 'fb131-card') as CardDefinition;
    expect(roundCard.passiveEffect).toBeDefined();
    const roundDocument = roundCard.effectGraph as { graphs: { nodes: { id: string; config: Record<string, unknown> }[] }[] };
    expect(roundDocument.graphs[0].nodes.find(node => node.id === 'd')?.config).toMatchObject({ direction: 'received', operator: '+', scopes: ['effect'], min: 0, max: 5 });
    // 旧式语句那条路：方向写错当场拒（discriminated union 的枚举）。
    const bad = { format: 'orange-forge' as const, version: 5, name: 'FB-131', definitions: [{ ...card, effectGraph: undefined, passiveEffect: { target: { kind: 'self' as const }, body: [{ op: 'adjustDamage', direction: 'both', operator: '+', amount: literal(1) } as unknown as Statement] } }] };
    expect(() => validatePack(bad)).toThrow();
    // 作品明细那句生成文本：谁、哪个方向、哪种伤害、怎么调、上下限，都要读得出来。
    const text = effectText([], undefined, { target: { kind: 'self' }, body: [adjust({ direction: 'received', operator: '*', amount: literal(2), scopes: ['effect'], min: 0, max: 5 })] });
    expect(text).toContain('受到的');
    expect(text).toContain('效果伤害');
    expect(text).toContain('乘以');
    expect(text).toContain('伤害下限 0、伤害上限 5');
    expect(text).toContain('再下限后上限、最后取余');
    expect(effectText([], undefined, { target: { kind: 'self' }, body: [adjust({ operator: 'min', amount: literal(3) }), adjust({ operator: 'max', amount: literal(8) })] })).toContain('以下限 3 约束');
    expect(effectText([], undefined, { target: { kind: 'self' }, body: [adjust({ operator: 'max', amount: literal(8) })] })).toContain('以上限 8 约束');
  });
});
