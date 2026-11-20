import { STAT_LABELS } from './labels';
import { FIXABLE_STATS, isFixableStat } from './statFixes';
import { t } from './text';
import type { DurationUnit, FixableStat, ReserveDefinition } from './types';

// FB-066（真人 2026-11-13 01:19 提，全文在反馈表 `cli.mjs show FB-066`）：
// 「卡片要一个暂时的属性调整就得单独做一份储备效果，很不灵活」——所以「限时属性调整」这颗节点不要求作者自备储备，
// 它授予的是引擎自带的那一份：定义按 属性 + 增 / 减 + 计时单位 现合成，ID 用 __ 段保留。
//
// 与 FB-052 空白 Hyper 卡的 __hyper 同一条口径：作品 ID 禁 __ 开头，所以作者钉不住这份定义的引用，
// 它也不进作品库、不进 .ojpack 导出、不在「查找作品 ID」的候选里；对局与存档里它就是一条普通 ReserveInstance，
// 读档时按 ID 现合成同一定义，所以四个版本号、存档格式与房间快照一字不动。
//
// 为什么这样就不用新开第二条读数通道：合成定义的 passive 写那一项属性的 ±1，「层数＝调整幅度的绝对值」，
// 于是现成的常驻收集（helpers.passiveSources 里储备那一条循环 + passiveModifier 的 total + layers * value）
// 直接把它算进读数，与作者自制的储备走完全同一条合并口径；到期、结束、消耗、叠层也全是现成规则。
//
// 口径细节（2026-11-13 与真人确认）：
// ① 可调整的属性＝与「属性固定 / 常驻属性修正」同源那七项（FIXABLE_STATS 一份，不另列清单）；
// ② 计时沿用现成储备的四档（DURATION_LABELS 那一份措辞：自身回合 / 轮次 / 战斗 / 每回合消耗），数值填「永久」则持续到被结束或被消耗；
// ③ 同一属性同一方向的重复调整合并成一条（stacking: 'stack'：层数相加、剩余时间取最新一次），
//    不同方向是两份不同定义、各算一行，靠层数彼此抵不掉；
// ④ 这类内部储备不弹 FB-022 那种储备弹窗，只在日志各留一行（见 skipsReservePopup）。

export const STAT_TUNE_PREFIX = '__tune';
export type StatTuneDirection = 'up' | 'down';
const DURATION_UNITS: readonly DurationUnit[] = ['turn', 'chapter', 'battle', 'eachTurn'];

export function statTuneId(stat: FixableStat, direction: StatTuneDirection, unit: DurationUnit) {
  return `${STAT_TUNE_PREFIX}:${stat}:${direction}:${unit}`;
}

/** 把一个 __tune 形式的 ID 拆回 属性 / 增-减 / 计时单位；不是这个形式或任何一段取值不对就答 undefined。 */
export function parseStatTuneId(id: string): { stat: FixableStat; direction: StatTuneDirection; unit: DurationUnit } | undefined {
  if (!id.startsWith(`${STAT_TUNE_PREFIX}:`)) return undefined;
  const [, stat, direction, unit] = id.split(':');
  if (!isFixableStat(stat) || (direction !== 'up' && direction !== 'down') || !DURATION_UNITS.includes(unit as DurationUnit)) return undefined;
  return { stat, direction, unit: unit as DurationUnit };
}

export function isStatTuneId(id: string) { return parseStatTuneId(id) !== undefined; }

/**
 * FB-066 的弹窗口径：这类内部储备获得 / 到期都不弹储备窗（一局里太常见，弹起来比星星、HP 还密），
 * 玩家靠面板那一行加日志看得到。作者自己做的储备效果照旧弹 FB-022 那种窗。
 */
export function skipsReservePopup(definitionId: string) { return isStatTuneId(definitionId); }

const definitions = new Map<string, ReserveDefinition>();

/**
 * 现合成的那份储备定义。同一个 ID 每次答同一个对象（面板、明细与日志都按它读名字），
 * 但它不在 catalog 里，所以作品库、导出与内容校验都看不见它。
 */
export function statTuneDefinition(id: string): ReserveDefinition | undefined {
  const parsed = parseStatTuneId(id);
  if (!parsed) return undefined;
  const cached = definitions.get(id);
  if (cached) return cached;
  const rising = parsed.direction === 'up';
  const stat: FixableStat = parsed.stat;
  const definition: ReserveDefinition = {
    id,
    kind: 'reserve',
    name: t(rising ? 'engine.stat_tune.rising_name' : 'engine.stat_tune.falling_name', { stat: STAT_LABELS[stat] }),
    description: t(rising ? 'engine.stat_tune.rising_description' : 'engine.stat_tune.falling_description', { stat: STAT_LABELS[stat] }),
    author: '',
    revision: 1,
    tags: [],
    scripts: [],
    // 层数就是累计的调整量，所以这份定义的修正是每项 1 点，由 layers 放大（见 passiveSources / passiveModifier）。
    passive: { [stat]: rising ? 1 : -1 },
    stacking: 'stack',
    unit: parsed.unit,
  };
  definitions.set(id, definition);
  return definition;
}

/** 节点属性页与措辞用的两份清单：可调属性沿用 FIXABLE_STATS，计时单位沿用现成储备那四档。 */
export const STAT_TUNE_STATS = FIXABLE_STATS;
export const STAT_TUNE_UNITS = DURATION_UNITS;
