import type { EffectContext, GameState, Value } from '../shared/types';
import { findReserve } from './reserves';
import { t } from '../shared/text';
import { isReference, type GraphNode } from '../shared/graph/types';
import { asNumber, isInfinite, storeNumber } from '../shared/effectValues';
import { lookupObject, objectProperty, ref } from './graphObjects';
import { resolveCardDefinition } from '../shared/blankHyper';
// 动态费用：按费用筛手牌的那三颗端口读现算出来的费用（跑图与兜底都在 cardCost 一份，与 helpers ↔ effects 同一类循环引用）。
import { cardBaseCost } from './cardCost';

export interface ConvenienceHost {
  state: GameState; context: EffectContext; passive: boolean;
  tick(): void;
  random(min: number, max: number): number;
  roll(target: Value): Value;
  /** 真人 2026-12-15：operator＝「操作者」端口的值（可选玩家；空值＝效果拥有者），只有多项那一路用得上。 */
  choose(options: Value[], label: string, operator?: Value): Value;
  predicate(functionId: string, value: Value): Value;
  readVariable(id: string): Value;
  writeVariable(id: string, value: Value): void;
}
export const graphNumber = (v: Value): number => { if (isInfinite(v)) return asNumber(v); if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(t('engine.value_not_number')); return v; };
const num = graphNumber;
function saved(n: number): Value { if (Number.isNaN(n)) throw new Error(t('engine.arithmetic_undefined')); return storeNumber(n); }
function integer(v: Value, max = Number.MAX_SAFE_INTEGER): number { const n = num(v); if (!Number.isSafeInteger(n) || n < 0 || n > max) throw new Error(t('enginegraph.11119', { p0: max })); return n; }
function items(v: Value): Value[] { if (!Array.isArray(v) || v.length > 256) throw new Error(t('engine.list_over_256')); return v; }
function key(v: Value): string {
  if (isReference(v)) return `${['unit', 'player', 'npc', 'follower'].includes(v.$ref) ? 'unit' : v.$ref}:${v.id}`;
  if (Array.isArray(v)) return `[${v.map(key).join(',')}]`;
  if (v && typeof v === 'object' && '$record' in v) return `${v.$record}:{${Object.keys(v.fields).sort().map(k => `${JSON.stringify(k)}:${key(v.fields[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
function compare(a: Value, b: Value): number {
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  const left = num(a), right = num(b); return left < right ? -1 : left > right ? 1 : 0;
}
function matches(a: Value, b: Value, op: string): boolean {
  if (op === '==') return key(a) === key(b); if (op === '!=') return key(a) !== key(b);
  // FB-019：「包含/不包含」用于标签判断（列表是否含某文本）与文本筛选（是否含子串）；属性为空视为不含。
  if (op === 'contains' || op === 'notContains') {
    const has = Array.isArray(a) ? a.some(item => key(item) === key(b)) : typeof a === 'string' && typeof b === 'string' && b.length > 0 && a.includes(b);
    return op === 'contains' ? has : !has;
  }
  const c = compare(a, b); return op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0;
}

export function runConvenience(node: GraphNode, input: Record<string, Value>, host: ConvenienceHost): { outputs: Record<string, Value>; branch?: string } {
  let id = node.type.slice(4);
  const globalQuery = ({ globalInstances: 'reserveInstances', globalLayers: 'reserveLayers' } as Record<string, string>)[id];
  if (globalQuery) { id = globalQuery; input = { ...input, target: { $ref: 'unit', id: '__global' } }; }
  const cfg = node.config, state = host.state;
  const result = (value: Value) => ({ outputs: { value } });
  const branch = (yes: boolean, outputs: Record<string, Value> = {}) => ({ outputs, branch: yes ? 'then' : 'else' });
  const prop = (object: Value, field: string): Value => { host.tick(); return objectProperty(state, object, field, host.context, host.passive); };
  const alive = (v: Value) => v !== null && (!isReference(v) || !!lookupObject(state, v.$ref, v.id, host.context));
  const validObject = (v: Value) => { if (!isReference(v) || !alive(v)) throw new Error(t('engine.object_gone')); return v; };
  const list = () => items(input.list);
  const predicate = (value: Value): boolean => { host.tick(); const result = host.predicate(String(cfg.functionId), value); if (typeof result !== 'boolean') throw new Error(t('engine.predicate_must_return_boolean')); return result; };
  if (['reserveLayers', 'hasReserve', 'reserveInstances', 'reserveTime', 'reserveBonus'].includes(id)) {
    const owner = globalQuery ? '__global' : validObject(input.target).id, definition = validObject(input.definition).id;
    if (globalQuery && findReserve(state.catalog, definition)?.kind !== 'global') throw new Error(t('global.node_help'));
    const reserves = (state.reserves ?? []).filter(r => { host.tick(); return r.owner === owner && r.definitionId === definition; });
    const layers = reserves.reduce((sum, r) => { host.tick(); return sum + r.layers; }, 0);
    if (id === 'reserveLayers') return result(layers);
    if (id === 'hasReserve') { const min = integer(input.minimum); return result(reserves.length > 0 && layers >= min); }
    if (id === 'reserveInstances') return result(reserves.map(r => ref('reserve', r.id)));
    if (id === 'reserveBonus') { const value = layers ? num(input.perLayer) * layers : 0; return result(saved(input.cap === null ? value : Math.min(value, num(input.cap)))); }
    const times = reserves.map(r => r.remaining === 'permanent' ? Infinity : r.remaining);
    return { outputs: { min: times.length ? saved(Math.min(...times)) : null, max: times.length ? saved(Math.max(...times)) : null, permanent: times.includes(Infinity) } };
  }
  if (['filterHand', 'countHand', 'hasCard'].includes(id)) {
    const player = state.players.find(p => p.id === validObject(input.player).id); if (!player) throw new Error(t('engine.needs_player'));
    const definition = input.definition === null ? null : validObject(input.definition).id;
    let min = 0, max = Infinity;
    if (id !== 'hasCard') { min = num(input.minCost); max = num(input.maxCost); if (min > max) throw new Error(t('engine.cost_range_inverted')); }
    const cards = player.hand.filter(c => {
      // FB-052：手牌里的卡片按实例上的 definitionId 现取定义（万一是空白 Hyper 也不会当场报「卡片定义不存在」）。
      host.tick(); const d = resolveCardDefinition(state.catalog, c.definitionId, player.characterId); if (!d) throw new Error(t('engine.card_definition_missing'));
      // 动态费用（真人 2026-11-19）：这三颗「按费用筛手牌」的端口读的是**这个席位手里这张卡此刻的费用**，
      // 不是卡面那格固定数字；没接费用子图的卡照旧读 `cost`，一字未变。
      const cost = cardBaseCost(state, d, player.id, c.uid);
      return (!definition || d.id === definition) && (id === 'hasCard' || (cfg.cardType === 'all' || d.cardType === cfg.cardType) && (cfg.hyper === 'all' || d.hyper === (cfg.hyper === 'yes')) && cost >= min && cost <= max);
    });
    return result(id === 'filterHand' ? cards.map(c => ref('card', c.uid)) : id === 'countHand' ? cards.length : cards.length >= integer(input.minimum));
  }
  switch (id) {
    case 'unitKind': {
      // FB-138：随从是第三种单位——「判断单位类型」多一档 isFollower 与 follower 引用。
      const who = validObject(input.target).id, player = state.players.find(p => p.id === who), npc = state.npcs.find(p => p.id === who), follower = state.players.find(p => p.follower?.id === who)?.follower;
      return { outputs: { isPlayer: !!player, isWild: !!npc && !npc.boss, isBoss: !!npc?.boss, isFollower: !!follower, player: player ? ref('player', who) : null, wild: npc && !npc.boss ? ref('npc', who) : null, boss: npc?.boss ? ref('npc', who) : null, follower: follower ? ref('follower', who) : null } };
    }
    case 'otherPlayers': { const who = validObject(input.player).id; return result(state.players.filter(p => { host.tick(); return p.id !== who && (!cfg.excludeKO || !p.ko); }).map(p => ref('player', p.id))); }
    case 'samePanel': {
      const origin = validObject(input.origin), player = state.players.find(p => p.id === origin.id && ['player', 'unit'].includes(origin.$ref));
      if (!player && origin.$ref !== 'panel') throw new Error(t('engine.needs_player_or_panel'));
      return result(state.players.filter(p => { host.tick(); return p.position === (player?.position ?? origin.id) && (!cfg.excludeSelf || p.id !== player?.id) && (!cfg.excludeKO || !p.ko); }).map(p => ref('player', p.id)));
    }
    case 'opponent': { const who = validObject(input.target).id, b = state.battle; return result(b && (who === b.attacker || who === b.defender) ? lookupObject(state, 'unit', who === b.attacker ? b.defender : b.attacker, host.context) : null); }
    case 'health': {
      const hp = num(prop(input.target, 'hp')), max = num(prop(input.target, 'maxHp'));
      return { outputs: { hp: saved(hp), maxHp: saved(max), missing: saved(Math.max(0, max - hp)), excess: saved(Math.max(0, hp - max)), percent: max === 0 ? 0 : saved(Math.floor(hp / max * 100)), full: hp >= max } };
    }
    case 'compareUnits': { const a = num(prop(input.left, String(cfg.property))), b = num(prop(input.right, String(cfg.property))); return { outputs: { difference: saved(a === b ? 0 : a - b), greater: a > b, equal: a === b, less: a < b } }; }
    case 'filterProperty': return result(list().filter(v => matches(prop(v, String(cfg.property)), input.compare, String(cfg.operator))));
    // FB-018：查看牌堆顶最多 64 张（只读，不触发事件）。
    case 'deckTop': return result(state.deck.slice(0, Math.min(64, Math.max(0, Math.round(num(input.count))))).map(card => ref('card', card.uid)));
    // DEV-67：弃牌堆的「顶」＝最后进堆的那张（`discardCard` 是 push，所以数组尾就是顶），返回顺序从新到旧。
    // 其余口径与 deckTop 一致：只读、不改变弃牌堆、不触发弃牌事件、封顶 64、不足就给现有张数。
    case 'discardTop': { const take = Math.min(64, Math.max(0, Math.round(num(input.count)))); const from = Math.max(0, state.discard.length - take); return result(state.discard.slice(from).reverse().map(card => ref('card', card.uid))); }
    case 'sortProperty': {
      const rows = list().map((value, index) => ({ value, index, key: prop(value, String(cfg.property)) }));
      rows.sort((a, b) => { host.tick(); return compare(a.key, b.key) * (cfg.descending ? -1 : 1) || a.index - b.index; }); return result(rows.map(r => r.value));
    }
    case 'extremeProperty': case 'aggregateProperty': {
      const rows = list().map(value => ({ value, n: num(prop(value, String(cfg.property))) }));
      if (id === 'aggregateProperty') return { outputs: { sum: saved(rows.reduce((sum, row) => sum + row.n, 0)), min: rows.length ? saved(Math.min(...rows.map(r => r.n))) : null, max: rows.length ? saved(Math.max(...rows.map(r => r.n))) : null } };
      const extreme = rows.length ? (cfg.highest ? Math.max : Math.min)(...rows.map(r => r.n)) : null;
      return { outputs: { extreme: extreme === null ? null : saved(extreme), items: rows.filter(r => r.n === extreme).map(r => r.value) } };
    }
    case 'uniqueProperty': { const seen = new Set<string>(); return result(list().filter(v => { const k = key(prop(v, String(cfg.property))); if (seen.has(k)) return false; seen.add(k); return true; })); }
    case 'randomItem': { const values = list(); return result(values.length ? values[host.random(0, values.length - 1)] : null); }
    case 'weightedChoice': {
      const values = list(), weights = items(input.weights).map(v => { host.tick(); const n = num(v); if (n < 0 || !Number.isFinite(n)) throw new Error(t('engine.weight_not_finite_nonneg')); return n; });
      if (values.length !== weights.length) throw new Error(t('engine.options_weights_mismatch')); if (!values.length) return result(null);
      const total = weights.reduce((sum, v) => sum + v, 0); if (total <= 0 || !Number.isFinite(total)) throw new Error(t('engine.total_weight_not_positive'));
      const pick = host.random(0, 0xffffffff) / 0x100000000 * total; let sum = 0;
      for (let i = 0; i < weights.length; i++) { host.tick(); sum += weights[i]; if (pick < sum) return result(values[i]); }
      return result(values[weights.length - 1 - [...weights].reverse().findIndex(w => w > 0)]);
    }
    case 'chance': { const chance = num(input.percent); if (chance < 0 || chance > 100) throw new Error(t('engine.probability_out_of_range')); const success = host.random(0, 0xffffffff) / 0x100000000 < chance / 100; return branch(success, { success }); }
    case 'rollMany': { const count = integer(input.count, 256), rolls: Value[] = []; for (let i = 0; i < count; i++) { host.tick(); rolls.push(host.roll(input.target)); } return { outputs: { rolls, sum: saved(rolls.reduce<number>((sum, v) => sum + num(v), 0)) } }; }
    case 'increment': case 'counter': {
      const variable = String(cfg.variableId), before = host.readVariable(variable), total = num(before) + num(input.amount); let value = total, reached = false;
      if (id === 'counter') { const threshold = num(input.threshold); if (!Number.isFinite(threshold) || threshold <= 0) throw new Error(t('engine.threshold_not_positive')); reached = total >= threshold; if (reached) value = cfg.reset === 'zero' ? 0 : cfg.reset === 'subtract' ? total - threshold : total; }
      host.writeVariable(variable, saved(value)); return id === 'counter' ? branch(reached, { total: saved(total), value: saved(value), reached }) : { outputs: { before, value: saved(value) } };
    }
    case 'firstTime': { const variable = String(cfg.variableId), value = host.readVariable(variable); if (typeof value !== 'boolean') throw new Error(t('engine.first_time_flag_needs_boolean')); if (!value) host.writeVariable(variable, true); return branch(!value, { first: !value }); }
    case 'clamp': case 'inRange': { const value = num(input.value), min = num(input.min), max = num(input.max); if (min > max) throw new Error(t('engine.bounds_inverted')); return result(id === 'clamp' ? saved(Math.max(min, Math.min(max, value))) : (cfg.includeMin ? value >= min : value > min) && (cfg.includeMax ? value <= max : value < max)); }
    case 'safeDivide': { const denominator = num(input.denominator); return result(denominator === 0 ? input.fallback : saved(Math.trunc(num(input.numerator) / denominator))); }
    case 'toFinite': {
      const value = input.value;
      if (isInfinite(value)) {
        const replacement = value.infinity === 1 ? input.posInf : input.negInf;
        if (isInfinite(replacement) || typeof replacement !== 'number' || !Number.isFinite(replacement)) throw new Error(t('engine.infinity_substitute_not_finite'));
        return result(replacement);
      }
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(t('engine.value_not_number'));
      return result(value);
    }
    case 'scale': { const value = num(input.base) * num(input.percent) / 100; const round = { floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc, round: Math.round }[String(cfg.rounding)]; if (!round) throw new Error(t('engine.rounding_invalid')); return result(saved(round(value))); }
    case 'shortfall': { const current = num(input.current), target = num(input.target); return result(current === target ? 0 : saved(Math.max(0, target - current))); }
    case 'nonempty': { const count = list().length; return branch(count > 0, { count }); }
    case 'whenPresent': return branch(alive(input.value), { value: alive(input.value) ? input.value : null });
    // 真人 2026-12-15：「操作者」输入——多项那一路由这位玩家来选择（input.operator 为空值时语句
    // 照旧挂效果拥有者）；单项那一路本来就不问人，操作者无关。
    case 'chooseOrOnly': { const options = list(); return options.length ? branch(true, { value: options.length === 1 ? options[0] : host.choose(options, String(cfg.label), input.operator ?? undefined) }) : branch(false, { value: null }); }
    case 'rangeSwitch': {
      const value = num(input.value), ranges = cfg.ranges as { min: number; max: number }[];
      const index = ranges.findIndex(r => { host.tick(); return value >= r.min && value <= r.max; }); return { outputs: {}, branch: index < 0 ? 'otherwise' : `case${index}` };
    }
    case 'enumSwitch': { const index = (cfg.cases as string[]).findIndex(v => { host.tick(); return v === input.value; }); return { outputs: {}, branch: index < 0 ? 'otherwise' : `case${index}` }; }
    case 'exclude': return result(list().filter(v => { host.tick(); return key(v) !== key(input.excluded); }));
    case 'slice': { const values = list(), count = integer(input.count); return result(count === 0 ? [] : cfg.end ? values.slice(-count) : values.slice(0, count)); }
    // DEV-209：「插入列表」——新元素插在「索引」那个位置（从 0 开始）；不接（空值）＝加入尾部；
    // 越界的位置夹取到首尾（负数按 0、超出长度按尾部）。输出插入后的新列表，原列表不变。
    case 'insert': {
      const values = list();
      const index = input.index === null || input.index === undefined ? values.length : Math.max(0, Math.min(values.length, Math.round(num(input.index))));
      return result([...values.slice(0, index), input.item, ...values.slice(index)]);
    }
    case 'quantify': { const matches = list().map(predicate); return { outputs: { any: matches.some(Boolean), all: matches.every(Boolean) } }; }
    case 'partition': { const matching: Value[] = [], remaining: Value[] = []; for (const v of list()) (predicate(v) ? matching : remaining).push(v); return { outputs: { matching, remaining } }; }
    default: throw new Error(t('enginegraph.11147', { p0: id }));
  }
}
