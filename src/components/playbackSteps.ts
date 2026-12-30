import { presentationFields, type PresentationSnapshot } from '../shared/presentationState';
import type { GameEvent, PlayerView } from '../shared/types';
export type PlaybackView = PlayerView & { presentationResolution?: { seq: number; state?: PresentationSnapshot; hiddenSeqs: number[] } };
export function playbackSteps(previous: PlayerView, next: PlayerView): PlaybackView[] {
  const last = previous.events.at(-1)?.seq ?? 0;
  const groups: GameEvent[][] = [];
  for (const event of next.events.filter(event => event.seq > last)) {
    const group = groups.at(-1); const data = event.presentation;
    // 无演出数据的日志（音乐切换、换场地、洗牌）不占弹窗：只挂在当前组里，
    // 不打断相邻性——否则扣星与出卡之间隔一条这样的日志，费用就并不进出卡弹窗。
    if (!data) { if (group) group.push(event); else groups.push([event]); continue; }
    const before = [...(group ?? [])].reverse().find(item => item.presentation)?.presentation;
    const action = group?.[0].presentation;
    // DEV-289：战斗里的「0 点伤害」照普通伤害并入攻防演出（delta 0 也走 hit），显示「受到 0 点伤害」。
    const hit = action && ['attack', 'defend', 'evade'].includes(action.type) && data?.type === 'resource' && data.resource === 'hp' && data.delta <= 0 && data.actor === (action.type === 'attack' && 'target' in action ? action.target : action.actor);
    // 出卡的费用扣减与出卡事件在引擎里相邻发生（中间只可能隔无演出数据的日志）。
    // 把「消耗星星」并入出卡演出，战斗中两者就是同一步演出：只要出卡被演出，
    // 费用一定同时可见，也不会单独丢掉卡名。
    const payCost = data?.type === 'card' && before?.type === 'resource' && before.resource === 'stars' && before.delta < 0 && before.actor === data.actor;
    // 效果一次弃多张时逐张发事件；同角色的相邻弃牌并成一步演出，卡面同屏，日志仍逐条保留。
    const discardRun = data?.type === 'discard' && before?.type === 'discard' && before.actor === data.actor;
    const merge = payCost || hit || discardRun || before?.type === 'resource' && data?.type === 'resource' && before.actor === data.actor && before.resource === data.resource && Math.sign(before.delta) === Math.sign(data.delta)
      || before?.type === 'move' && data?.type === 'move' && before.method === 'walk' && data.method === 'walk' && before.actor === data.actor && before.path.at(-1) === data.path[0];
    if (merge && group) group.push(event); else groups.push([event]);
  }
  return [...groups.map(group => {
    // 组尾可能是挂进来的无演出日志，代表事件取组内最后一条带演出数据的事件（只剩无演出日志时退回组尾）。
    const event = [...group].reverse().find(item => item.presentation) ?? group.at(-1)!;
    const data = event.presentation;
    const first = group[0];
    const action = first.presentation;
    const combatResult = action && ['attack', 'defend', 'evade'].includes(action.type) && group.some(item => item.presentation?.type === 'resource');
    const playCost = data?.type === 'card' ? -group.reduce((sum, item) => sum + (item.presentation?.type === 'resource' && item.presentation.resource === 'stars' && item.presentation.delta < 0 ? item.presentation.delta : 0), 0) : 0;
    const discarded = data?.type === 'discard' ? group.reduce((sum, item) => sum + (item.presentation?.type === 'discard' ? item.presentation.count : 0), 0) : 0;
    const merged = combatResult ? { ...action, damage: { target: group.find(item => item.presentation?.type === 'resource')!.presentation!.actor, amount: -group.reduce((sum, item) => sum + (item.presentation?.type === 'resource' ? item.presentation.delta : 0), 0) } } : data?.type === 'card' && playCost > 0 ? { ...data, cost: playCost } : data?.type === 'discard' && discarded > 1 ? { ...data, count: discarded, source: group.every(item => item.presentation?.type === 'discard' && item.presentation.source === data.source) ? data.source : undefined } : data?.type === 'resource' ? { ...data, delta: group.reduce((sum, item) => sum + (item.presentation?.type === 'resource' ? item.presentation.delta : 0), 0) }
      : data?.type === 'move' && data.method === 'walk' ? { ...data, path: group.flatMap((item, index) => item.presentation?.type === 'move' ? item.presentation.path.slice(index ? 1 : 0) : []) } : data;
    const grouped = new Set(group.slice(0, -1).map(item => item.seq));
    const events = next.events.filter(item => item.seq <= event.seq).map(({ snapshot: _, ...item }) =>
      item.seq === event.seq ? { ...item, presentation: merged } : grouped.has(item.seq) ? { ...item, kind: 'info' as const, presentation: undefined } : item);
    const initial = combatResult ? first.snapshot : event.snapshot;
    const state = initial ? Object.fromEntries(presentationFields.map(key => [key, initial[key]])) : {};
    const dice = merged?.type === 'roll' || (!!merged && 'raw' in merged && merged.raw !== undefined);
    const presentationResolution = dice ? { seq: event.seq, state: combatResult ? event.snapshot : undefined, hiddenSeqs: group.map(item => item.seq) } : undefined;
    return { ...previous, ...state, catalog: next.catalog, id: next.id, you: next.you,
      presentationResolution, revision: next.revision, pending: previous.pending, events };
  }), next];
}
