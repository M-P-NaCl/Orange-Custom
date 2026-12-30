import type { GameEvent, PlayerView } from '../shared/types';

export function isPresentationEvent(event: GameEvent) {
  return !!event.presentation || (['roll', 'battle', 'norma'].includes(event.kind)) || (event.kind === 'card' && !!event.card);
}
export const BANNER_QUEUE_MS = 700;
export const BANNER_DWELL_MS = 3200;
const BANNER_TYPES = ['resource', 'draw', 'discard', 'cardTransfer', 'cardGenerated', 'reserve', 'fieldEvent', 'activeUse'] as const;
/** 横条类型：右上角堆叠、单图标，队列占用 700ms、横条停留 3200ms。 */
export function isBannerCue(event?: GameEvent) {
  return !!event?.presentation && BANNER_TYPES.includes(event.presentation.type as typeof BANNER_TYPES[number]);
}
/** DEV-240：横幅事件在棋子头上的浮字。`fieldEvent` 无固定棋主、不出浮字。 */
export interface PawnFloat { seq: number; actorId: string; kind: 'stars' | 'hp' | 'card' | 'reserve'; direction: 'gain' | 'loss'; text: string }
export function pawnFloatFor(event?: GameEvent): PawnFloat | undefined {
  const d = event?.presentation;
  if (!d || !isBannerCue(event)) return undefined;
  switch (d.type) {
    // DEV-289：「0 点伤害」的浮字按 loss 一侧（与负数伤害同档）；文本本就不带符号，读作「0 ♥」。
    case 'resource': return { seq: event.seq, actorId: d.actor, kind: d.resource, direction: d.delta <= 0 ? 'loss' : 'gain', text: `${d.delta > 0 ? '+' : d.delta < 0 ? '-' : ''}${Math.abs(d.delta)} ${d.resource === 'hp' ? '♥' : '✦'}` };
    case 'draw': return { seq: event.seq, actorId: d.actor, kind: 'card', direction: 'gain', text: `+${d.count} 🂡` };
    case 'discard': return { seq: event.seq, actorId: d.actor, kind: 'card', direction: 'loss', text: `-${d.count} 🂡` };
    case 'cardTransfer': return { seq: event.seq, actorId: d.actor, kind: 'card', direction: 'gain', text: '+1 🂡' };
    case 'cardGenerated': return { seq: event.seq, actorId: d.actor, kind: 'card', direction: 'gain', text: `+${d.count} 🂡` };
    case 'reserve': return { seq: event.seq, actorId: d.actor, kind: 'reserve', direction: d.action === 'gain' ? 'gain' : 'loss', text: `${d.action === 'gain' ? '+' : '-'}⚑ ${d.name}${d.amount !== undefined ? ` ×${d.amount}` : ''}` };
    default: return undefined;
  }
}
const priority = (event: GameEvent) => {
  const type = event.presentation?.type;
  return type === 'victory' ? 4 : type === 'norma' || type === 'boss' || type === 'battleEnd' ? 3
    // 掷骰弹窗必须排在资源/抽牌之类小弹窗之前：队列被裁剪时先牺牲后者，
    // 否则会出现「骰子没弹窗却已经自动投出并结算」。
    : ['battle', 'attack', 'defend', 'evade', 'ko', 'move', 'roll'].includes(type ?? '') ? 2 : type === 'resource' || type === 'draw' || type === 'reserve' || type === 'notice' || type === 'fieldEvent' || type === 'publicList' || type === 'cardTransfer' || type === 'cardGenerated' ? 0 : 1;
};
// 掷骰与结算级弹窗不会因为队列裁剪被丢掉，保证每个骰子弹窗都能出现。
const unprioritized = (event: GameEvent) => hasPresentationRoll(event) || ['area', 'norma', 'boss', 'battleEnd', 'victory'].includes(event.presentation?.type ?? '');

// Keep the playing cue stable; compact only the waiting portion in chronological order.
export function enqueuePresentation(queue: GameEvent[], incoming: GameEvent[]) {
  const next = [...queue];
  for (const event of incoming.filter(isPresentationEvent)) {
    if (next.some(item => item.seq === event.seq)) continue;
    const data = event.presentation;
    const last = next.at(-1)?.presentation;
    if (next.length > 1 && data?.type === 'move' && last?.type === 'move'
      && data.method === 'walk' && last.method === 'walk' && data.actor === last.actor && last.path.at(-1) === data.path[0]) {
      next[next.length - 1] = { ...event, presentation: { ...last, path: [...last.path, ...data.path.slice(1)] } };
      continue;
    }
    const merge = next.findIndex((item, index) => index > 0 && data?.type === 'resource'
      && item.presentation?.type === 'resource' && item.presentation.actor === data.actor && item.presentation.resource === data.resource);
    if (merge >= 0 && data?.type === 'resource') {
      const previous = next[merge].presentation;
      // 两条不同来源的同类变动合并成一条弹窗时，不再断言单一来源。
      const source = previous?.type === 'resource' && previous.source === data.source ? data.source : undefined;
      if (previous?.type === 'resource') next[merge] = { ...event, presentation: { ...data, delta: previous.delta + data.delta, ...(source && { source }) } };
    } else next.push(event);
    while (next.length > 7) {
      // 只裁剪可牺牲的弹窗（跳过正在播放的第 0 项）；掷骰与结算级弹窗保留到最后。
      let lowest = -1;
      for (let i = 1; i < next.length; i++) {
        if (unprioritized(next[i])) continue;
        if (lowest < 0 || priority(next[i]) < priority(next[lowest])) lowest = i;
      }
      if (lowest < 0) break;
      next.splice(lowest, 1);
    }
  }
  return next;
}
export const PRESENTATION_ENTER_MS = 300;
export const PRESENTATION_EXIT_MS = 250;

// Total lifetime includes entry, a readable hold, and the complete exit.
/**
 * FB-079（真人 2026-11-13 22:17）：第三个参数是「游戏节奏」给的弹窗停留倍数（1＝快，1.5＝慢）。
 * 只放大弹窗停留：棋盘上走格子那一段是移动演出、不是弹窗，放大它玩家会以为棋盘变卡了；
 * 「无」这一档等于原来的关闭动画，直接走原来那条 1000 毫秒的路，不再乘。
 */
export function presentationDuration(event: GameEvent, reduced: boolean, paceScale = 1) {
  if (isBannerCue(event)) return BANNER_QUEUE_MS;
  if (event.presentation?.type === 'move') return reduced ? 0 : event.presentation.method === 'warp' ? 960 : movementStepMs(event.presentation) * Math.max(1, event.presentation.path.length - 1) + 120;
  // DEV-228：「自定义特效」的停留＝代码返回的 durationMs（引擎已夹 [200, 5000]）——**不乘节奏
  // 倍数**：它是特效不是弹窗阅读时间（真人拍板「duration 由代码返回」）；「无」那一档照旧走
  // 1000ms 总闸。priority 与 blocksChoice 都不进豁免清单：普通档可裁剪、压住待选择。
  if (event.presentation?.type === 'customEffect') return reduced ? 1000 : event.presentation.durationMs;
  // 范围叠加层没有中央弹窗，单独固定三档时长：无 750、快 1000、慢 1750 毫秒。
  if (event.presentation?.type === 'area') return reduced ? 750 : paceScale === 1.5 ? 1750 : 1000;
  if (reduced) return 1000;
  const hold = popupHoldMs(event);
  return paceScale === 1 ? hold : Math.round(hold * paceScale);
}
/** 一条事件该停多久（不 scaled 的原值）。拆出来只为让上面那个倍数只落在弹窗上。 */
function popupHoldMs(event: GameEvent) {
  // FB-032：「弹窗提示」按文字长度给一点阅读时间，长句不会一闪就没了（上限 3.2 秒）。
  const notice = event.presentation?.type === 'notice' ? Math.min(3_200, 1_350 + (event.presentation.text.length * 90)) : 0;
  if (notice) return notice;
  // FB-057：没指定选择者的公开列表——一份列表要能读完，按项数给时间，它不进 blocksChoice。
  // 真人 2026-11-12 16:34 打回「自动关闭有点快」：从「上限 4 秒」放大到「基准 4 秒、每多一项再加 1.2 秒、上限 12 秒」。
  const publicList = event.presentation?.type === 'publicList' ? Math.min(12_000, 4_000 + event.presentation.items.length * 1_200) : 0;
  if (publicList) return publicList;
  // FB-065（真人 11-13 01:18）：抽卡 / 弃卡 / 储备这三类一局里最常见的演出，整体时长与星星、HP 那档统一（800 毫秒）。
  // 配套的出场动画在 game-presentation.css 里也压到同一档（600ms + 180ms 延迟），保证在这段停留里走完不被截断。
  const quick = ['resource', 'turn', 'draw', 'discard', 'reserve', 'cardTransfer', 'cardGenerated'].includes(event.presentation?.type ?? '');
  return ['norma', 'victory', 'boss'].includes(event.presentation?.type ?? '') ? 2050 : quick ? 800 : 1350;
}
export function blocksChoice(event?: GameEvent) {
  if (isBannerCue(event)) return false;
  // FB-053：场地事件发动的弹窗只是公告，不该压住玩家的待选择（一轮回合并可能弹好几条）。
  // FB-057：没指定选择者的公开列表同样只是公告级展示，谁都不该被它按住不动。
  return !!event && !['resource', 'turn', 'draw', 'fieldEvent', 'publicList', 'cardTransfer', 'cardGenerated'].includes(event.presentation?.type ?? '');
}

export function hasPresentationRoll(event?: GameEvent) {
  const data = event?.presentation;
  return data?.type === 'roll' || (!!data && ['attack', 'defend', 'evade'].includes(data.type) && 'raw' in data && data.raw !== undefined);
}

export function movementStepMs(data: Extract<NonNullable<GameEvent['presentation']>, { type: 'move' }>) {
  return data.method === 'warp' ? 420 : Math.min(420, 4200 / Math.max(1, data.path.length - 1));
}

// Use the original initiative, never the actor of the current strike. Archived
// events carry their own pair because the live battle may already have ended.
export function presentationBattleSides(game: Pick<PlayerView, 'events' | 'battle'>, cue?: GameEvent) {
  const data = cue?.presentation;
  if (!data || !('target' in data) || !data.target || !['battle', 'battleEnd', 'attack', 'defend', 'evade'].includes(data.type)) return;
  if ('battle' in data && data.battle) return data.battle;
  if (data.type === 'battle') return { attacker: data.actor, defender: data.target };
  const samePair = (a: string, b: string) => [a, b].includes(data.actor) && [a, b].includes(data.target!);
  const start = [...game.events].reverse().find(event => event.seq <= cue!.seq && event.presentation?.type === 'battle'
    && samePair(event.presentation.actor, event.presentation.target))?.presentation;
  if (start?.type === 'battle') return { attacker: start.actor, defender: start.target };
  if (game.battle && samePair(game.battle.attacker, game.battle.defender)) return { attacker: game.battle.attacker, defender: game.battle.defender };
  return { attacker: data.actor, defender: data.target };
}

export const DICE_ROLL_MS = 500;
