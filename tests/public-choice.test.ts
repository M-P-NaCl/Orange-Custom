import { describe, expect, it } from 'vitest';
import { applyCommand, createGame, getPlayerView } from '../src/engine/game';
import { executeEffect } from '../src/engine/effects';
import { context } from '../src/engine/helpers';
import { defaultDeck, literal, samplePack, toCatalog } from '../src/shared/sample';
import { createGraph, createNode, type EffectGraphDocument } from '../src/shared/graph/types';
import { requireCompiledGraph } from '../src/shared/graph/compiler';
import { CHOICE_SKIP_VALUE, type CardDefinition, type GameState, type Statement } from '../src/shared/types';

/**
 * FB-057：「公开列表」执行节点。真人 2026-11-12 05:1x 拍的三条口径都钉在这里：
 * ① 接了「选择者」＝选择者那一侧与现有「玩家选择」完全一致（同一份 pending、同一套卡片窗口、同一份答案校验），
 *    差别只是这份 pending 标了 publicView，别人也看得见选项、但只有 actor 提交得动；
 * ② 不接「选择者」＝纯展示：不挂 pending、不阻塞流程，「存入变量」写空值，全员各弹一次只能看的窗口；
 * ③ 提交之后日志写清是谁选的、选了什么（别人那份窗口随 pending 消失自动收起）。
 */
function game(): GameState {
  const c = toCatalog(samplePack());
  return createGame(c, 'seed-orbit', Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, name: `旅人${i}`, characterId: 'seed-wanderer', deck: defaultDeck(c) })), 99);
}
/** 把脚本挂到一张测试卡上并给出激活入口（沿用既有测试的做法，直接跑 executeEffect 的通道）。 */
function probe(s: GameState, body: Statement[], actor = 'u0', target = 'u1') {
  s.catalog.cards['fb057-probe'] = { ...s.catalog.cards['seed-pocket'], id: 'fb057-probe', name: '公开探针', description: '给大家看一眼再让一个人挑。', scripts: [{ event: 'onPlay', body }] };
  return { sourceId: 'fb057-probe', hook: 'onPlay' as const, context: context(s, actor, target), cost: 0, discard: false };
}
const options = { op: 'list' as const, items: [literal('甲项'), literal('乙项')] };

describe('public list choices (FB-057)', () => {
  it('asks only the named chooser while every other seat still sees the same options', () => {
    const s = game();
    const activation = probe(s, [
      { op: 'choosePublic', options, target: literal('u1'), name: ' picked'.trim(), label: '挑一项' },
      { op: 'remember', name: '选了', value: { op: 'variable', name: 'picked' } },
    ] as Statement[]);
    const first = executeEffect(s, activation);
    // 挂起等回答：actor 是被指定的那个人，这份 pending 标了「对全员可见」。
    expect(first.state.pending?.actor).toBe('u1');
    expect(first.state.pending?.publicView).toBe(true);
    expect(first.state.pending?.kind).toBe('effect');
    expect(first.state.pending?.label).toBe('挑一项');
    // 窗口顶上那句说明沿用触发作品的描述（与 FB-025 那一路同一口径）。
    expect(first.state.pending?.description).toBe('给大家看一眼再让一个人挑。');
    // 别人不再被清空选项——这是 FB-057 的核心改动（原来是 actor 之外一律清空）。
    const viewer = getPlayerView(first.state, 'u0');
    expect((viewer.pending?.options ?? []).map(option => option.value)).toEqual(['甲项', '乙项']);
    expect(viewer.pending?.actor).toBe('u1');
    expect((getPlayerView(first.state, 'u1').pending?.options ?? []).length).toBe(2);

    // 只有被指定的人提交得动：别人（含观战视角下的其他席位）交上来的答案按无效处理。
    const choiceId = first.state.pending!.id;
    expect(() => applyCommand(first.state, 'u0', { id: 'x', choiceId, value: '甲项' })).toThrow();
    expect(() => applyCommand(first.state, 'u2', { id: 'x', choiceId, value: '甲项' })).toThrow();

    const after = applyCommand(first.state, 'u1', { id: 'x', choiceId, value: '乙项' });
    expect(after.pending).toBeUndefined();
    // 选中的值照常写进「存入变量」，流程继续往下走（后面那条 remember 生效了）。
    expect(after.memory['fb057-probe:u0'].选了).toBe('乙项');
    // 日志写清是谁选的、选了什么（口径第四条）。
    const line = after.events.filter(event => event.kind === 'info').at(-1);
    expect(line?.text).toContain('旅人1');
    expect(line?.text).toContain('乙项');
  });

  it('shows the list to everyone without blocking the flow when no chooser is given', () => {
    const s = game();
    const activation = probe(s, [
      { op: 'choosePublic', options, name: 'picked', label: '给大家看看' },
      // 「存入变量」这时写的是空值；后面那条语句必须照常执行，不能被这次展示卡住。
      { op: 'remember', name: '选了', value: { op: 'variable', name: 'picked' } },
      { op: 'change', target: { op: 'context', key: 'self' }, stat: 'stars', amount: literal(1) },
    ] as Statement[]);
    const done = executeEffect(s, activation);
    // 不挂 pending、不等待（真人 05:1x 第三条：不能挂起一个没人提交的答案）。
    expect(done.state.pending).toBeUndefined();
    expect(done.state.effect).toBeUndefined();
    expect(done.trace.error).toBeUndefined();
    expect(done.state.memory['fb057-probe:u0'].选了).toBe('');
    expect(Number(done.state.players[0].stars)).toBe(Number(s.players[0].stars) + 1);
    // 全员弹一次只能看的窗口：一条公告级演出（不进 blocksChoice、不参与思考限时）。
    const cue = done.state.events.map(event => event.presentation).filter(data => data?.type === 'publicList');
    expect(cue).toHaveLength(1);
    if (cue[0]?.type !== 'publicList') throw new Error('公开列表的演出没发出来');
    expect(cue[0].title).toBe('给大家看看');
    expect(cue[0].description).toBe('给大家看一眼再让一个人挑。');
    expect(cue[0].items.map(item => item.label)).toEqual(['甲项', '乙项']);
    // 演出对所有席位一视同仁（观战也能看到这份列表）。
    expect(getPlayerView(done.state, 'u2').pending).toBeUndefined();
  });

  it('keeps the card marks on the options so onlookers get card faces, zones and long-press details', () => {
    const s = game();
    // 全部选项都能解析成卡片时，引擎照旧标出 card / cardId / cardZone（FB-025 / FB-027 一路口径），
    // 观众那份只能看的窗口靠这两个字段画卡面与「来源 · 卡组」，长按也才开得出明细。
    const refs = [
      { $ref: 'cardDefinition', id: 'seed-rest' },
      { $ref: 'cardDefinition', id: 'seed-pocket' },
    ];
    const activation = probe(s, [{ op: 'choosePublic', options: { op: 'literal', value: refs }, target: literal('u1'), name: 'picked', label: '挑一种卡' }] as Statement[]);
    const first = executeEffect(s, activation);
    const viewerOptions = getPlayerView(first.state, 'u0').pending?.options ?? [];
    expect(viewerOptions).toHaveLength(2);
    expect(viewerOptions.map(option => [option.card, option.cardId, option.cardZone])).toEqual([
      [true, 'seed-rest', 'definition'],
      [true, 'seed-pocket', 'definition'],
    ]);
    // 选择者那份拿到的是同样的两份选项（不因为公开而少字段、换形态）。
    expect(getPlayerView(first.state, 'u1').pending?.options).toEqual(viewerOptions);
  });

  it('lets an author wire the node in a node graph and pause like 玩家选择 does', () => {
    // 作者在节点图里拼的这颗节点（工坊与 AI 都走这条路）：运行时要与「玩家选择」同样地挂起等答案，
    // 同样靠那条 pending 通道把选项发给所有人（graphRuntime 里那支 choosePublic 分支）。
    const s = game();
    const graph = createGraph('event', '使用此卡时', 'onPlay');
    const chooser = createNode('choosePublic', { x: 460, y: 120 });
    chooser.config.label = '挑一项';
    chooser.values.options = ['甲项', '乙项'];
    graph.nodes.push(chooser);
    graph.edges.push(
      { id: 'e-run', source: graph.nodes[0].id, sourcePort: 'next', target: chooser.id, targetPort: 'in', kind: 'exec' },
      { id: 'e-target', source: graph.nodes[0].id, sourcePort: 'self', target: chooser.id, targetPort: 'target', kind: 'data' },
    );
    const document: EffectGraphDocument = { version: 2, graphs: [graph], variables: [], records: [] };
    // 服务端保存也是这么编译的（`requireCompiledGraph`），这里跟着同一条路拿到 scripts / 常驻图再塞回目录，
    // 引擎跑的就是作者拼出来的那张节点图。
    const base = { ...s.catalog.cards['seed-pocket'], id: 'fb057-graph', name: '公开图', description: '节点图版的公开列表。' } as CardDefinition;
    const result = requireCompiledGraph(document, base);
    s.catalog.cards['fb057-graph'] = { ...base, effectGraph: document, scripts: result.scripts, passiveEffect: result.passiveEffect } as CardDefinition;
    const first = executeEffect(s, { sourceId: 'fb057-graph', hook: 'onPlay', context: context(s, 'u0', 'u1'), cost: 0, discard: false });
    // 「选择者」接的是入口的「自己」，所以挂起的这份等待归 u0，且标成对全员可见。
    expect(first.state.pending?.actor).toBe('u0');
    expect(first.state.pending?.publicView).toBe(true);
    expect(first.state.pending?.label).toBe('挑一项');
    // 别人那份视图同样拿到选项（图路径与语句路径共用同一条下发通道）。
    expect((getPlayerView(first.state, 'u1').pending?.options ?? []).map(option => option.value)).toEqual(['甲项', '乙项']);
    const resumed = executeEffect(first.state, first.state.effect!.activation, [...first.state.effect!.answers, '甲项']);
    expect(resumed.trace.error).toBeUndefined();
    expect(resumed.state.pending).toBeUndefined();
  });

  it('lets the computer answer for the chooser when its seat is taken over', () => {
    const s = game();
    const activation = probe(s, [
      { op: 'choosePublic', options, target: literal('u1'), name: 'picked', label: '挑一项' },
      { op: 'remember', name: '选了', value: { op: 'variable', name: 'picked' } },
    ] as Statement[]);
    const first = executeEffect(s, activation);
    // 选择者那一席被 CPU 接管时，这份 pending 有 actor，所以走现成的 CPU 代打通道（口径第三条只管没人可选的那种）。
    s.players[1].cpu = true;
    const resumed = executeEffect(first.state, first.state.effect!.activation, [...first.state.effect!.answers, '甲项']);
    expect(resumed.trace.error).toBeUndefined();
    expect(resumed.state.memory['fb057-probe:u0'].选了).toBe('甲项');
  });

  // FB-149：「公开列表（多选）」——选择者从中挑多项（结果＝列表），不接选择者＝纯展示（结果＝空列表）。
  it('lets the chooser pick a list for 公开列表（多选）and falls back to an empty list without one (FB-149)', () => {
    const s = game();
    const activation = probe(s, [
      { op: 'choosePublicMany', options, target: literal('u1'), min: literal(2), max: literal(2), name: 'picked', label: '挑两项' },
      { op: 'remember', name: '选了', value: { op: 'variable', name: 'picked' } },
    ] as Statement[]);
    const first = executeEffect(s, activation);
    expect(first.state.pending?.actor).toBe('u1');
    expect(first.state.pending?.publicView).toBe(true);
    expect(first.state.pending?.multi).toEqual({ min: 2, max: 2 });
    // 只有选择者提交得动；一项不够下限（2），两项才行——结果按清单顺序写成列表。
    const choiceId = first.state.pending!.id;
    expect(() => applyCommand(first.state, 'u0', { id: 'pm-0', choiceId, value: CHOICE_SKIP_VALUE, values: ['甲项'] })).toThrow();
    expect(() => applyCommand(first.state, 'u1', { id: 'pm-1', choiceId, value: CHOICE_SKIP_VALUE, values: ['甲项'] })).toThrow('不是一个合法选项');
    const after = applyCommand(first.state, 'u1', { id: 'pm-2', choiceId, value: CHOICE_SKIP_VALUE, values: ['乙项', '甲项'] });
    expect(after.pending).toBeUndefined();
    expect(after.memory['fb057-probe:u0'].选了).toEqual(['甲项', '乙项']);
    // 不接选择者＝纯展示：不挂 pending、流程不等待，「存入变量」写空列表，并留一条公告级演出。
    const s2 = game();
    const done = executeEffect(s2, probe(s2, [
      { op: 'choosePublicMany', options, name: 'picked', label: '给大家看看' },
      { op: 'remember', name: '选了', value: { op: 'variable', name: 'picked' } },
    ] as Statement[]));
    expect(done.state.pending).toBeUndefined();
    expect(done.trace.error).toBeUndefined();
    expect(done.state.memory['fb057-probe:u0'].选了).toEqual([]);
    expect(done.state.events.map(event => event.presentation).filter(data => data?.type === 'publicList')).toHaveLength(1);
  });
});
