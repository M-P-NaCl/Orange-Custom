import { EFFECT_LIMIT, type Activation, type Definition, type EffectContext, type Expr, type GameState, type Hook, type Statement, type Value } from '../shared/types';
import { integer } from '../shared/random';
import { bounded, changeHp, context, damageHp, discardCard, drawCards, healHp, log, player, reconcileMaxHp, removeDisabled, stat, uid, unit, unitName, type HookEvent } from './helpers';

export interface TraceStep { blockId?: string; op: string; variables: Record<string, Value>; step: number; sourceId: string }
export interface EffectTrace { steps: TraceStep[]; operations: number; error?: string; blockId?: string; sourceId?: string; waiting?: boolean }
class NeedChoice extends Error { constructor(public actor: string, public options: string[], public label: string) { super(label); } }
class ScriptFault extends Error { constructor(message: string, public sourceId: string, public blockId?: string) { super(message); } }
interface Job { source: Definition; hook: Hook; context: EffectContext }
export function findDefinition(s: GameState, id: string): Definition | undefined { return s.catalog.cards[id] ?? s.catalog.characters[id] ?? s.catalog.maps[id]; }

function listeners(s: GameState, event: HookEvent): Job[] {
  const jobs: Job[] = [];
  const add = (id: string, self: string) => {
    const source = findDefinition(s, id);
    if (source && !s.disabled.includes(id) && source.scripts.some(v => v.event === event.hook)) jobs.push({ source, hook: event.hook, context: { ...event.context, self } });
  };
  for (const p of s.players) {
    add(p.characterId, p.id);
    for (const c of p.hand) if (s.catalog.cards[c.definitionId]?.cardType === 'gift') add(c.definitionId, p.id);
  }
  for (const n of s.npcs) if ((s.battle && [s.battle.attacker, s.battle.defender].includes(n.id)) || (event.hook==='afterBattle'&&[event.context.eventPlayer,event.context.target].includes(n.id))) add(n.characterId, n.id);
  add(s.mapId, event.context.eventPlayer);
  for (const effect of s.activeEffects) add(effect.sourceId, effect.owner);
  for (const banner of s.banners) add(banner.card.definitionId, banner.owner);
  return jobs;
}

export function executeEffect(base: GameState, activation: Activation, answers: string[] = [], traceEnabled = false): { state: GameState; trace: EffectTrace } {
  const s = structuredClone(base); delete s.pending; delete s.effect;
  const trace: EffectTrace = { steps: [], operations: 0 };
  let answerIndex = 0; let currentSource = activation.sourceId; let currentBlock: string | undefined;
  const hooks: HookEvent[] = []; const jobs: Job[] = [];
  const tick = (node?: { id?: string; op?: string }, vars?: Record<string, Value>) => {
    currentBlock = node?.id ?? currentBlock;
    if (++trace.operations + base.chainSteps > EFFECT_LIMIT) throw new ScriptFault(`效果执行超过 ${EFFECT_LIMIT} 步`, currentSource, currentBlock);
    if (traceEnabled && node?.op && trace.steps.length < 2000) trace.steps.push({ blockId: node.id, op: node.op, variables: structuredClone(vars ?? {}), step: trace.operations, sourceId: currentSource });
  };
  const numeric = (v: Value) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('需要有效数字'); return bounded(v, -1_000_000); };
  const list = (v: Value): Value[] => { if (!Array.isArray(v) || v.length > 256) throw new Error('需要最多包含 256 项的列表'); return v; };
  function evaluate(expr: Expr, ctx: EffectContext, vars: Record<string, Value>, depth = 0): Value {
    tick(expr); if (depth > 48) throw new Error('表达式嵌套超过限制');
    const ev = (e: Expr) => evaluate(e, ctx, vars, depth + 1);
    switch (expr.op) {
      case 'literal': return expr.value;
      case 'variable': if (!Object.hasOwn(vars, expr.name)) throw new Error(`变量「${expr.name}」尚未赋值`); return vars[expr.name];
      case 'memory': return s.memory[`${currentSource}:${ctx.self}`]?.[expr.name] ?? 0;
      case 'context':
        if (expr.key === 'chapter') return s.chapter;
        if (expr.key === 'players') return s.players.map(p => p.id);
        if (expr.key === 'opponents') return s.players.filter(p => p.id !== ctx.self).map(p => p.id);
        if (expr.key === 'panels') return s.catalog.maps[s.mapId].panels.map(p => p.id);
        if (expr.key === 'hand') return s.players.find(p => p.id === ctx.self)?.hand.map(c => c.uid) ?? [];
        if (expr.key === 'battleOpponent') return s.battle ? (s.battle.attacker === ctx.self ? s.battle.defender : s.battle.attacker) : ctx.self===ctx.eventPlayer ? ctx.target : ctx.eventPlayer;
        return ctx[expr.key];
      case 'read': return stat(s, String(ev(expr.target)), expr.stat);
      case 'random': { const min = numeric(ev(expr.min)); const max = numeric(ev(expr.max)); if (max < min) throw new Error('随机数上限小于下限'); return integer(s, min, max); }
      case 'not': return !ev(expr.value);
      case 'list': return expr.items.map(ev);
      case 'length': return list(ev(expr.list)).length;
      case 'at': { const items = list(ev(expr.list)); const i = numeric(ev(expr.index)); if (i < 0 || i >= items.length) throw new Error('列表索引越界'); return items[i]; }
      case 'binary': {
        const left = ev(expr.left); const right = ev(expr.right);
        switch (expr.operator) {
          case '==': return left === right; case '!=': return left !== right;
          case 'and': return !!left && !!right; case 'or': return !!left || !!right;
          case '+': return bounded(numeric(left) + numeric(right), -1_000_000);
          case '-': return bounded(numeric(left) - numeric(right), -1_000_000);
          case '*': return bounded(numeric(left) * numeric(right), -1_000_000);
          case '/': if (!numeric(right)) throw new Error('不能除以零'); return bounded(numeric(left) / numeric(right), -1_000_000);
          case '%': if (!numeric(right)) throw new Error('不能除以零'); return numeric(left) % numeric(right);
          case '<': return numeric(left) < numeric(right); case '<=': return numeric(left) <= numeric(right);
          case '>': return numeric(left) > numeric(right); case '>=': return numeric(left) >= numeric(right);
        }
      }
    }
  }
  function run(nodes: Statement[], ctx: EffectContext, vars: Record<string, Value>, depth = 0): void {
    if (depth > 32) throw new Error('积木嵌套超过 32 层');
    const ev = (expr: Expr) => evaluate(expr, ctx, vars);
    for (const node of nodes) {
      tick(node, vars);
      switch (node.op) {
        case 'set': vars[node.name] = ev(node.value); break;
        case 'remember': {
          const key = `${currentSource}:${ctx.self}`; s.memory[key] ??= Object.create(null);
          if (Object.keys(s.memory[key]).length >= 128 && !Object.hasOwn(s.memory[key], node.name)) throw new Error('存储变量超过 128 个');
          s.memory[key][node.name] = ev(node.value); break;
        }
        case 'activate': {
          if (s.activeEffects.length >= 1024) throw new Error('持续脚本数量超过限制');
          s.activeEffects.push({ sourceId: currentSource, owner: ctx.self, remaining: bounded(numeric(ev(node.duration)), 1, 9999), unit: node.unit }); break;
        }
        case 'revive': {
          const p = player(s, String(ev(node.target))); if (p.ko) { p.ko = false; p.hp = bounded(numeric(ev(node.hp)), 1, Number(stat(s, p.id, 'maxHp'))); hooks.push({ hook: 'onRecover', context: context(s, p.id) }); } break;
        }
        case 'battle': {
          const target = String(ev(node.target)); const attacker = player(s, ctx.self); const defender = unit(s, target);
          if (attacker.ko || defender.hp <= 0 || target === ctx.self || s.battle) throw new Error('当前不能发起这场战斗');
          s.tasks.unshift({ type: 'beginBattle', player: ctx.self, target }); break;
        }
        case 'transferCard': {
          const p = player(s, ctx.self); const target = player(s, String(ev(node.target))); const cardUid = String(ev(node.card));
          const index = p.hand.findIndex(c => c.uid === cardUid); if (index < 0) throw new Error('要转交的卡片不在自己的手中');
          if (target.hand.length >= 256) throw new Error('目标手牌数量超过限制'); target.hand.push(p.hand.splice(index, 1)[0]);
          hooks.push({ hook: 'onTake', context: context(s, target.id) }); break;
        }
        case 'change': {
          const id = String(ev(node.target)); const amount = numeric(ev(node.amount)); const p = unit(s, id);
          if (node.stat === 'hp') changeHp(s, id, amount, ctx.self, hooks);
          else if (node.stat === 'maxHp') {
            const previousMax = Number(stat(s, id, 'maxHp'));
            p.statuses.push({ id: uid(s), sourceId: currentSource, sourcePlayer: ctx.self, stat: 'maxHp', amount, remaining: 1_000_000, unit: 'chapter' });
            reconcileMaxHp(s, p, previousMax);
          }
          else if (node.stat === 'stars') p.stars = bounded(p.stars + amount);
          else if ('wins' in p) p.wins = bounded(p.wins + amount);
          break;
        }
        case 'heal': healHp(s, String(ev(node.target)), numeric(ev(node.amount))); break;
        case 'damage': damageHp(s, String(ev(node.target)), numeric(ev(node.amount)), ctx.self, hooks); break;
        case 'draw': drawCards(s, String(ev(node.target)), numeric(ev(node.count)), node.mode, hooks); break;
        case 'giveCard': {
          const p = player(s, String(ev(node.target))); if (!s.catalog.cards[node.cardId]) throw new Error(`卡片 ${node.cardId} 不存在`);
          if (p.hand.length >= 256) throw new Error('手牌数量超过限制');
          if (!s.disabled.includes(node.cardId)) { p.hand.push({ uid: uid(s, 'c'), definitionId: node.cardId, generated: true }); hooks.push({ hook: 'onTake', context: context(s, p.id) }); } break;
        }
        case 'discard': {
          const p = player(s, String(ev(node.target))); const count = bounded(numeric(ev(node.count)), 0, 256);
          for (let i = 0; i < count && p.hand.length; i++) { discardCard(s, p.hand.shift()!); hooks.push({ hook: 'onDiscard', context: context(s, p.id) }); } break;
        }
        case 'move': {
          const p = player(s, String(ev(node.target))); const panel = String(ev(node.panel));
          if (!s.catalog.maps[s.mapId].panels.some(t => t.id === panel)) throw new Error(`格子 ${panel} 不存在`);
          p.position = panel; hooks.push({ hook: 'afterMove', context: context(s, p.id) }); break;
        }
        case 'panel': { const panel = String(ev(node.panel)); if (!s.catalog.maps[s.mapId].panels.some(t => t.id === panel)) throw new Error('要修改的格子不存在'); s.panelOverrides[panel] = node.panelType; break; }
        case 'status': {
          const p = unit(s, String(ev(node.target))); if (p.statuses.length > 1024) throw new Error('持续效果数量超过限制');
          p.statuses.push({ id: uid(s, 's'), sourceId: currentSource, sourcePlayer: ctx.self, stat: node.stat, amount: numeric(ev(node.amount)), remaining: bounded(numeric(ev(node.duration)), 1, 9999), unit: node.unit });
          break;
        }
        case 'if': run(ev(node.condition) ? node.then : node.else, ctx, vars, depth + 1); break;
        case 'repeat': { const count = bounded(numeric(ev(node.count)), 0); for (let i = 0; i < count; i++) { tick(node); run(node.body, ctx, vars, depth + 1); } break; }
        case 'while': while (ev(node.condition)) { tick(node); run(node.body, ctx, vars, depth + 1); } break;
        case 'forEach': for (const item of list(ev(node.list))) { tick(node); vars[node.name] = item; run(node.body, ctx, vars, depth + 1); } break;
        case 'choose': {
          const values=list(ev(node.options));if(values.some(v=>Array.isArray(v)))throw new Error('选择列表中的选项必须是数字、文本或布尔值');
          const options = [...new Set(values.map(String))]; if (!options.length) throw new Error('没有可选择的目标');
          if (answerIndex >= 64) throw new Error('单个效果的选择次数超过 64');
          const answer = answers[answerIndex++];
          if (answer === undefined) throw new NeedChoice(ctx.self, options, node.label);
          if (!options.includes(answer)) throw new Error('效果选择不合法'); vars[node.name] = values.find(v=>String(v)===answer)!; break;
        }
        case 'log': log(s, node.text, 'card', { sourceId: currentSource }); break;
      }
      if (hooks.length + jobs.length > 1024) throw new Error('效果事件队列超过 1024');
    }
  }
  try {
    if (activation.sourceId === '__hook') {
      jobs.push(...listeners(s, { hook: activation.hook, context: activation.context }));
    } else {
      const source = findDefinition(s, activation.sourceId);
      if (!source) throw new Error('效果来源不存在');
      if (s.disabled.includes(source.id)) return { state: s, trace };
      if (activation.cost) { const p = player(s, activation.context.self); if (p.stars < activation.cost) throw new Error('星星不足'); p.stars -= activation.cost; }
      if ((activation.discard || activation.place) && activation.cardUid) {
        const p = player(s, activation.context.self); const i = p.hand.findIndex(c => c.uid === activation.cardUid);
        if (i < 0) throw new Error('卡片不在手中'); const [card] = p.hand.splice(i, 1);
        if (activation.place) (activation.place === 'trap' ? s.traps : s.banners).push({ card, panel: p.position, owner: p.id, hidden: activation.place === 'trap' });
        else discardCard(s, card);
      }
      if (activation.place !== 'trap') jobs.push({ source, hook: activation.hook, context: activation.context });
      if (activation.hook === 'onPlay') hooks.push({ hook: 'onCardPlayed', context: activation.context });
    }
    while (jobs.length || hooks.length) {
      if (!jobs.length) jobs.push(...listeners(s, hooks.shift()!));
      const job = jobs.shift(); if (!job) continue;
      currentSource = job.source.id; if (s.disabled.includes(currentSource)) continue;
      tick();
      const vars: Record<string, Value> = Object.create(null);
      for (const script of job.source.scripts.filter(v => v.event === job.hook)) run(script.body, job.context, vars);
    }
    if (activation.place === 'trap') {
      const owner = player(s, activation.context.self);
      log(s, `${owner.name} 在 ${activation.context.panel} 放置陷阱`, 'card');
    } else if (activation.sourceId !== '__hook') {
      log(s, `${unitName(s, activation.context.self)}：${findDefinition(s, activation.sourceId)?.name}已结算`, 'card', { sourceId: activation.sourceId });
    }
    s.chainSteps = base.chainSteps + trace.operations;
    return { state: s, trace };
  } catch (error) {
    if (error instanceof NeedChoice) {
      const waiting = structuredClone(base);
      waiting.effect = { activation, answers };
      waiting.pending = { id: `effect-${base.revision}-${answers.length}`, actor: error.actor, kind: 'effect', label: error.label, options: error.options.map(value => ({ value, label: s.players.find(p => p.id === value)?.name ?? s.npcs.find(n => n.id === value)?.characterId ?? value })) };
      trace.waiting = true; return { state: waiting, trace };
    }
    const failed = structuredClone(base); delete failed.effect; delete failed.pending;
    failed.chainSteps=0;
    const message = error instanceof Error ? error.message : String(error);
    const sourceId = error instanceof ScriptFault ? error.sourceId : currentSource;
    removeDisabled(failed, sourceId);
    log(failed, `已禁用「${findDefinition(failed, sourceId)?.name ?? sourceId}」：${message}`, 'error', { sourceId, blockId: currentBlock });
    trace.error = message; trace.blockId = currentBlock; trace.sourceId = sourceId;
    return { state: failed, trace };
  }
}
