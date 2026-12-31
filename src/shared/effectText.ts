import { DURATION_LABELS, FLASH_ANCHOR_LABELS, FLASH_KIND_LABELS, FLASH_POWER_LABELS, FLASH_TONE_LABELS, HOOK_LABELS, PANEL_LABELS, RESPONSE_EVENT_LABELS, DAMAGE_SCOPE_LABELS, STAT_LABELS, TURN_SCOPE_LABELS } from './labels';
// FB-131：「伤害调整」的上下限哨兵（-1＝不限）与这条链上的口径来源（damageRules.ts）。
import { DAMAGE_NO_LIMIT } from './damageRules';
// 2026-12-09：「常驻属性修正」运算的缺省推断（diceMultiply＝×、其余＝＋）与口径来源（statRules.ts）。
import { defaultStatOperator } from './statRules';
// DEV-153：措辞里那条「落点」也要读钉死口径（全屏八件＋震屏／拉远全图一律写「画面中央」）。
import { flashAnchorForced } from './effectFlashes';
import type { CardType, Expr, Hook, PassiveEffect, Script, Statement } from './types';
import { displayValue, isInfinite } from './effectValues';
import { cardActivationLabel } from './effectRoots';
// FB-056：「使用卡片限制」的条件摘要与引擎判定共用一份措辞（cardUseRules 是这条链上唯一的口径来源）。
import { cardUseFilterSummary } from './cardUseRules';
import type { ContentLink, ContentLinkKind, ContentLinkPart } from './contentLinks';

import { effectContextLabel } from './effectContext';
import { authoredContentLinks } from './contentLinks';
import type { EffectGraphDocument } from './graph/types';
import { graphEffectText } from './graph/text';
// FB-046：本文件自动生成的中文句子全部来自词条字典（effect 域）。这里原来的 template 助手叫
// text()、类型助手工厂叫 t()，所以词条函数按别名引入，免得撞名。
import { textRaw, tx } from './text';

// 句子来自词条，填进去的段落可能是纯文本，也可能是可点的作品链接，所以两种都收。
type TextParam = string | ContentLinkPart | ContentLinkPart[];

/** Legacy statements pin a stored card or reserve by id; show that id as a link into its details. */
function workLink(kind: ContentLinkKind, id: string): ContentLink {
  return { label: id, kind, id };
}

/**
 * 取一条词条，并把里面的 {占位符} 换成**段落**（纯字符串或作品链接对象），拼成可显示的文字。
 * 与 core.ts 的 t() 同义，只是有两处刻意的差别：
 *  1. t() 会把参数写成字符串——这里必须保住作品链接那种可点的段，否则效果明细里
 *     「点击跳到那张卡」就没了；
 *  2. t() 要求占位符必须给参数，而旧版语句里有可选字段（例如只写 cardId 的「生成卡片」没有
 *     target），template 会把它们渲染成「undefined」，这里照旧写出来而不是抛错——
 *     词条化只改文本从哪来，不能顺手改显示。
 * 多传了词条里没有的参数仍然抛错（那说明 key 选错或句子写漏了）。
 */
function se(key: string, params: Record<string, TextParam | undefined> = {}): ContentLinkPart[] {
  const value = textRaw(key as never);
  const slots = [...value.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(match => match[1]);
  const extra = Object.keys(params).filter(name => !slots.includes(name));
  if (extra.length) throw new Error(tx('text.error.unexpected_params', { key, names: extra.join(', ') }));
  const parts: ContentLinkPart[] = [];
  let cursor = 0;
  for (const match of value.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    if ((match.index ?? 0) > cursor) parts.push(value.slice(cursor, match.index));
    const item = params[match[1]];
    if (Array.isArray(item)) parts.push(...item);
    else if (item !== undefined && item !== null && typeof item !== 'string') parts.push(item);
    else parts.push(String(item));
    cursor = (match.index ?? 0) + match[0].length;
  }
  if (cursor < value.length) parts.push(value.slice(cursor));
  return parts;
}

function expression(expr: Expr, hook?: Hook, cardType?: CardType): ContentLinkPart[] {
  const e = (value: Expr) => expression(value, hook, cardType);
  switch (expr.op) {
    case 'literal': return [isInfinite(expr.value) || Array.isArray(expr.value) ? displayValue(expr.value)
      : typeof expr.value === 'boolean' ? expr.value ? tx('effect.expr.true') : tx('effect.expr.false') : JSON.stringify(expr.value)];
    case 'variable': return se('effect.expr.variable', { name: expr.name });
    case 'memory': return se('effect.expr.memory', { name: expr.name });
    case 'context': return [effectContextLabel(expr.key, hook, cardType)];
    case 'read': return se('effect.expr.read', { target: e(expr.target), stat: STAT_LABELS[expr.stat] });
    case 'binary': {
      // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：'concat' 在生成文本里写「拼接」，
      // 其余照旧用符号与「且 / 或 / 除以 / 取余」。
      const op = ({ concat: tx('node.binary_text_op_concat'), and: tx('effect.expr.operator_and'), or: tx('effect.expr.operator_or'), '/': tx('effect.expr.operator_divide'), '%': tx('effect.expr.operator_modulo') } as Record<string, string>)[expr.operator] ?? expr.operator;
      return se('effect.expr.binary', { left: e(expr.left), op, right: e(expr.right) });
    }
    case 'not': return se('effect.expr.not', { value: e(expr.value) });
    case 'random': return se('effect.expr.random', { min: e(expr.min), max: e(expr.max) });
    case 'reserveLayers': return se('effect.expr.reserve_layers', { target: e(expr.target), reserve: workLink('reserve', expr.reserveId) });
    case 'rollDie': return se('effect.expr.roll_die', { target: e(expr.target), hook: HOOK_LABELS.onEffectRoll });
    case 'list': return se('effect.expr.list', { items: expr.items.flatMap((item, index) => index ? [tx('effect.expr.list_separator'), ...e(item)] : e(item)) });
    case 'length': return se('effect.expr.length', { list: e(expr.list) });
    case 'at': return se('effect.expr.at', { list: e(expr.list), index: e(expr.index) });
  }
}

function statements(body: Statement[], depth: number, hook?: Hook, cardType?: CardType, graph?: EffectGraphDocument): ContentLinkPart[][] {
  const prefix = '　'.repeat(depth);
  const nested = (nodes: Statement[]) => statements(nodes, depth + 1, hook, cardType, graph);
  const e = (value: Expr) => expression(value, hook, cardType);
  return body.flatMap<ContentLinkPart[]>(node => {
    const line = (parts: ContentLinkPart[]) => [prefix, ...parts];
    switch (node.op) {
      case 'graph': return [[prefix, ...authoredContentLinks(graph ? graphEffectText(graph, node.graphId) : tx('effect.statement.graph_missing'))]];
      case 'passiveModifier': {
        const who = node.target === 'all' ? tx('effect.statement.all_players') : e(node.target ?? { op: 'context', key: 'self' });
        const scope = Array.isArray(node.purposes) && node.purposes.length ? tx('effect.statement.dice_scope', { purposes: node.purposes.join(tx('effect.statement.dice_scope_separator')) }) : '';
        if (node.stat === 'diceFaces') return [line(se('effect.statement.dice_faces', { who, scope, faces: node.faces?.length ? node.faces.join('、') : tx('effect.statement.dice_faces_missing') }))];
        // 2026-12-09：运算感知——运算缺省按属性推断（骰子倍率旧值＝×、其余＝＋）；措辞复用伤害那组
        //（加上 / 减去 / 乘以 / 除以 / 取余 / 以下限 / 以上限），与「伤害调整」明细同一套读法。
        const operator = node.operator ?? defaultStatOperator(node.stat);
        const amount = e(node.amount);
        const change = se(operator === 'min' ? 'effect.statement.damage_minimum'
          : operator === 'max' ? 'effect.statement.damage_maximum'
          : operator === '+' ? 'effect.statement.damage_add'
          : operator === '-' ? 'effect.statement.damage_subtract'
            : operator === '*' ? 'effect.statement.damage_multiply'
              : operator === '/' ? 'effect.statement.damage_divide' : 'effect.statement.damage_modulo', { amount });
        return [line(se('effect.statement.passive_modifier', { who, stat: STAT_LABELS[node.stat], change }))];
      }
      case 'restrictDiceFaces': {
        const who = node.target === 'all' ? tx('effect.statement.all_players') : e(node.target ?? { op: 'context', key: 'self' });
        const scope = Array.isArray(node.purposes) && node.purposes.length ? tx('effect.statement.dice_scope', { purposes: node.purposes.join(tx('effect.statement.dice_scope_separator')) }) : '';
        return [line(se('effect.statement.dice_faces', { who, scope, faces: node.faces?.length ? node.faces.join('、') : tx('effect.statement.dice_faces_missing') }))];
      }
      // FB-056：两条「使用卡片」常驻语句——读者在作品明细里要能看出压了谁、怎么压的（条件摘要出自 cardUseRules）。
      case 'restrictCardUse': {
        const who = node.target === 'all' ? tx('effect.statement.all_players') : e(node.target ?? { op: 'context', key: 'self' });
        return [line(se(node.mode === 'canOnly' ? 'effect.statement.restrict_card_use_can_only' : 'effect.statement.restrict_card_use_cannot',
          { who, conditions: cardUseFilterSummary(node) }))];
      }
      case 'adjustCardCost': {
        const who = node.target === 'all' ? tx('effect.statement.all_players') : e(node.target ?? { op: 'context', key: 'self' });
        const paid = e(node.amount);
        return [line(se('effect.statement.adjust_card_cost', { who, change: node.mode === 'multiply'
          ? se('effect.statement.card_cost_multiply', { amount: paid })
          : se('effect.statement.card_cost_add', { amount: paid }) }))];
      }
      // FB-131（真人 2026-12-05）：「伤害调整」——读者要能在明细里看出调的是谁的、造成还是受到、
      // 哪种伤害、怎么调；范围全不勾写「攻击与效果」，旧作品独立界限仍附在句尾。
      case 'adjustDamage': {
        const who = node.target === 'all' ? tx('effect.statement.all_players') : e(node.target ?? { op: 'context', key: 'self' });
        const direction = node.direction === 'dealt' ? tx('effect.statement.damage_direction_dealt') : tx('effect.statement.damage_direction_received');
        const scopes = Array.isArray(node.scopes) ? node.scopes : [];
        const scope = scopes.length ? scopes.map(item => DAMAGE_SCOPE_LABELS[item]).join(tx('effect.statement.damage_scope_separator')) : tx('effect.statement.damage_scope_all');
        const amount = e(node.amount);
        const change = se(node.operator === 'min' ? 'effect.statement.damage_minimum'
          : node.operator === 'max' ? 'effect.statement.damage_maximum'
          : node.operator === '+' ? 'effect.statement.damage_add'
          : node.operator === '-' ? 'effect.statement.damage_subtract'
            : node.operator === '*' ? 'effect.statement.damage_multiply'
              : node.operator === '/' ? 'effect.statement.damage_divide' : 'effect.statement.damage_modulo', { amount });
        const min = node.min !== undefined && node.min > DAMAGE_NO_LIMIT ? String(node.min) : '';
        const max = node.max !== undefined && node.max > DAMAGE_NO_LIMIT ? String(node.max) : '';
        const bounds = min && max ? se('effect.statement.damage_bounds', { min, max })
          : min ? se('effect.statement.damage_bounds_min_only', { min })
            : max ? se('effect.statement.damage_bounds_max_only', { max }) : [];
        return [line(se('effect.statement.adjust_damage', { who, direction, scope, change, bounds }))];
      }
      // FB-058（真人 11-12 18:16）：「属性固定」——读者要能在明细里看出钉住了谁、把哪一项钉成了多少。
      case 'fixStat': {
        const who = node.target === 'all' ? tx('effect.statement.all_players') : e(node.target ?? { op: 'context', key: 'self' });
        return [line(se('effect.statement.fix_stat', { who, stat: STAT_LABELS[node.stat], amount: e(node.amount) }))];
      }
      // FB-066（真人 11-13 01:19）：「限时属性调整」——把属性、幅度、持续时间与计时单位都念出来。
      case 'adjustStatTimed': return [line(se('effect.statement.adjust_stat_timed', {
        who: e(node.target ?? { op: 'context', key: 'self' }),
        stat: STAT_LABELS[node.stat],
        amount: e(node.amount),
        duration: e(node.duration),
        unit: DURATION_LABELS[node.unit],
      }))];
      case 'grantReserve': return [line(se('effect.statement.grant_reserve', { target: e(node.target), reserve: workLink('reserve', node.reserveId), duration: e(node.duration), layers: e(node.layers) }))];
      case 'endReserve': return [line(se('effect.statement.end_reserve', { target: e(node.target), reserve: workLink('reserve', node.reserveId) }))];
      case 'consumeReserve': return [line(se('effect.statement.consume_reserve', { target: e(node.target), reserve: workLink('reserve', node.reserveId), amount: e(node.amount), unit: node.mode === 'layers' ? tx('effect.statement.consume_layers') : tx('effect.statement.consume_duration') }))];
      case 'set': return [line(se('effect.statement.set', { name: node.name, value: e(node.value) }))];
      case 'remember': return [node.scope === 'card' ? line(se('effect.statement.remember_card', { value: e(node.value), name: node.name })) : line(se('effect.statement.remember_memory', { value: e(node.value), name: node.name }))];
      case 'setMarker': return [line(se('effect.statement.set_marker', { value: e(node.value) }))];
      case 'revive': return [line(se('effect.statement.revive', { target: e(node.target), hp: e(node.hp) }))];
      case 'knockOut': return [line(se('effect.statement.knock_out', { target: e(node.target) }))];
      case 'battle': return [line(se('effect.statement.battle', { target: e(node.target) }))];
      // DEV-295（真人 2026-12-31）：「目标检测/升级」——明细写明检测的是谁；
      // 「无视目标」开着时把「始终视为达成」也注明（星星与胜利数照样不变）。
      case 'normaCheck': return [line(node.ignoreGoal === true
        ? se('effect.statement.norma_check_ignore', { who: e(node.target) })
        : se('effect.statement.norma_check', { who: e(node.target) }))];
      case 'transferCard': return [line(se('effect.statement.transfer_card', { card: e(node.card), target: e(node.target) }))];
      case 'change': {
        if (node.stat === 'hp') return [line(se('effect.statement.change_hp', { target: e(node.target), amount: e(node.amount) }))];
        const cap = node.stat === 'maxHp' ? tx('effect.statement.change_cap') : '';
        return [line(se('effect.statement.change', { target: e(node.target), stat: STAT_LABELS[node.stat], amount: e(node.amount), cap }))];
      }
      case 'heal': return [line(se('effect.statement.heal', { target: e(node.target), amount: e(node.amount) }))];
      case 'damage': return [line(se('effect.statement.damage', { target: e(node.target), amount: e(node.amount) }))];
      case 'draw': return [line(se('effect.statement.draw', { target: e(node.target), mode: node.mode === 'draw' ? tx('effect.statement.draw_mode_draw') : tx('effect.statement.draw_mode_take'), count: e(node.count) }))];
      case 'giveCard': return [line(se('effect.statement.give_card', { target: e(node.target), card: workLink('card', node.cardId) }))];
      case 'discard': return [line(se('effect.statement.discard', { target: e(node.target), count: e(node.count) }))];
      case 'deckToHand': return [line(se('effect.statement.deck_to_hand', { cards: e(node.cards), target: e(node.target) }))];
      case 'deckToDiscard': return [line(se('effect.statement.deck_to_discard', { cards: e(node.cards), target: e(node.target) }))];
      case 'addToDeck': {
        const where = node.position === 'bottom' ? tx('effect.statement.deck_bottom') : tx('effect.statement.deck_top');
        if (node.cards === undefined) return [line(se('effect.statement.add_new_to_deck', { card: workLink('card', node.cardId ?? ''), where }))];
        if (node.cardId === undefined) return [line(se('effect.statement.move_list_to_deck', { cards: e(node.cards), where }))];
        return [line(se('effect.statement.move_list_with_new_to_deck', { cards: e(node.cards), card: workLink('card', node.cardId), where }))];
      }
      case 'shuffleDeck': return [line(se('effect.statement.shuffle_deck'))];
      case 'move': return [line(se('effect.statement.move', { target: e(node.target), panel: e(node.panel) }))];
      case 'panel': return [line(se('effect.statement.panel', { panel: e(node.panel), panelType: PANEL_LABELS[node.panelType] }))];
      case 'if': return [line(se('effect.statement.if', { condition: e(node.condition) })), ...nested(node.then), ...(node.else.length ? [line(se('effect.statement.else')), ...nested(node.else)] : [])];
      case 'repeat': return [line(se('effect.statement.repeat', { count: e(node.count) })), ...nested(node.body)];
      case 'while': return [line(se('effect.statement.while', { condition: e(node.condition) })), ...nested(node.body)];
      case 'forEach': return [line(se('effect.statement.for_each', { list: e(node.list), name: node.name })), ...nested(node.body)];
      // 「可选」的玩家选择：明细里写明也可以不选（不选时变量写空值）。
      // 真人 2026-12-15：接了「操作者」时改用「让 {who} 选择」的说法——那份选项只下发给他看。
      case 'choose': return [line(node.operator
        ? se(node.optional === true ? 'effect.statement.choose_optional_operator' : 'effect.statement.choose_operator', { options: e(node.options), who: e(node.operator), name: node.name, label: JSON.stringify(node.label) })
        : node.optional === true
          ? se('effect.statement.choose_optional', { options: e(node.options), name: node.name, label: JSON.stringify(node.label) })
          : se('effect.statement.choose', { options: e(node.options), name: node.name, label: JSON.stringify(node.label) }))];
      // FB-149：「玩家选择（多选）」——明细里写明挑的是「下限～上限」项、结果是列表；接了操作者写「让谁挑」。
      case 'chooseMany': return [line(node.operator
        ? se('effect.statement.choose_many_operator', { options: e(node.options), who: e(node.operator), min: e(node.min ?? { op: 'literal', value: 1 }), max: e(node.max ?? { op: 'literal', value: 256 }), name: node.name, label: JSON.stringify(node.label) })
        : se('effect.statement.choose_many', { options: e(node.options), min: e(node.min ?? { op: 'literal', value: 1 }), max: e(node.max ?? { op: 'literal', value: 256 }), name: node.name, label: JSON.stringify(node.label) }))];
      // FB-057：「公开列表」——接了「选择者」就写明由谁挑，没接就写明「只展示、不等待、变量写空值」。
      case 'choosePublic': return [line(node.target
        ? se('effect.statement.choose_public', { options: e(node.options), who: e(node.target), name: node.name, label: JSON.stringify(node.label) })
        : se('effect.statement.choose_public_no_chooser', { options: e(node.options), name: node.name, label: JSON.stringify(node.label) }))];
      // FB-149：「公开列表（多选）」——同 chooseMany 那档的多选版措辞。
      case 'choosePublicMany': return [line(node.target
        ? se('effect.statement.choose_public_many', { options: e(node.options), who: e(node.target), min: e(node.min ?? { op: 'literal', value: 1 }), max: e(node.max ?? { op: 'literal', value: 256 }), name: node.name, label: JSON.stringify(node.label) })
        : se('effect.statement.choose_public_many_no_chooser', { options: e(node.options), min: e(node.min ?? { op: 'literal', value: 1 }), max: e(node.max ?? { op: 'literal', value: 256 }), name: node.name, label: JSON.stringify(node.label) }))];
      // 「展示列表」（真人 2026-12-12）：只给指定玩家看、只确认不选择，明细里同样写明。
      // DEV-212（真人 2026-12-16）：「玩家」没接时默认效果拥有者——明细里用那一档的说法。
      case 'displayList': return [line(node.target
        ? se('effect.statement.display_list', { options: e(node.options), who: e(node.target), label: JSON.stringify(node.label) })
        : se('effect.statement.display_list_self', { options: e(node.options), label: JSON.stringify(node.label) }))];
      // FB-138（真人 2026-12-14）：「随从」三颗语句——明细写明目标与作品；「获得随从」把节点上配的
      // 代替战斗 / 场合 / 共用 / 可交换 / 可复活也摘要出来（与节点图生成文本同一套措辞）。
      case 'grantFollower': {
        const notes: string[] = [];
        const mode = node.battleMode ?? 'none';
        if (mode !== 'none') notes.push(mode === 'optional' ? tx('effect.follower_battle_optional') : tx('effect.follower_battle_forced'));
        if (node.scopeDef === false && node.scopeAtk !== false) notes.push(tx('effect.follower_scope_def_only'));
        else if (node.scopeAtk === false && node.scopeDef !== false) notes.push(tx('effect.follower_scope_atk_only'));
        if (node.share === true) notes.push(tx('effect.follower_share_note'));
        if (node.swap === true) notes.push(tx('effect.follower_swap_note'));
        if (node.revive === false) notes.push(tx('effect.follower_no_revive_note'));
        return [line(se('effect.statement.grant_follower', { who: e(node.target), work: workLink('character', node.characterId), note: notes.length ? tx('effect.follower_note_prefix', { notes: notes.join(tx('effect.follower_note_separator')) }) : '' }))];
      }
      case 'swapFollower': return [line(se('effect.statement.swap_follower', { who: e(node.target) }))];
      case 'loseFollower': return [line(se('effect.statement.lose_follower', { who: e(node.target) }))];
      case 'log': return [line(se('effect.statement.log', { text: JSON.stringify(node.text) }))];
      // FB-032：「弹窗提示」只出画面、不进结算，措辞里写明，免得作者以为它会改状态。
      case 'playMusic': return [[prefix, tx('music.action_help')]];
      case 'notice': return [line(se('effect.statement.notice', { text: JSON.stringify(node.text) }))];
      // DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」与「弹窗提示」同一档——只出画面、不进结算。
      // 五个档位都是节点属性里的代码，中文名走 labels.ts 那几张表（与工坊那几个下拉同源）。
      // DEV-153：落点钉死画面中央的种类（全屏八件＋震屏／拉远全图）在这句措辞里也写「画面中央」——
      // 作者存的那个 anchor 在那几档上不起作用，措辞不能照抄它（引擎 resolveFlash 与属性页读同一份口径）。
      case 'showEffect': return [line(se('effect.statement.show_effect', {
        kind: FLASH_KIND_LABELS[node.effect] ?? node.effect,
        power: FLASH_POWER_LABELS[node.power ?? 'normal'],
        tone: FLASH_TONE_LABELS[node.tone ?? 'seat'],
        anchor: FLASH_ANCHOR_LABELS[flashAnchorForced(node.effect) ? 'center' : node.anchor ?? 'unit'],
      }))];
      // DEV-228 重设计：「自定义特效」——范围／配色／落点三档没了（全进脚本返回的 steps）；
      // 措辞只写参数数量与「一条特效含数个段、按偏移排先后」这条时间线口径。
      case 'customEffect': return [line(se('effect.statement.custom_effect', {
        paramCount: String(node.paramCount ?? 0),
      }))];
    }
  });
}

export function effectTextParts(scripts: Script[], cardType?: CardType, passive?: PassiveEffect, graph?: EffectGraphDocument): ContentLinkPart[] {
  const playLabel = cardActivationLabel(cardType);
  // FB-020（第三轮）：普通卡片（非 GIFT / BANNER）的标准事件只在其处于手牌期间以只读记录模式执行，明细里逐段标注。
  // FB-143：场地卡在手未展开只响应 onPlay/onAcquire（onAcquire 只读），其余事件展开场地后才全功率生效。
  const handOnly = cardType !== undefined && cardType !== 'gift' && cardType !== 'banner' && cardType !== 'field';
  if (!scripts.length && !passive) return [tx('effect.part.empty')];
  const parts = scripts.flatMap((script, index): ContentLinkPart[] => {
    let heading = playLabel;
    if (script.event !== 'onPlay') {
      const event = RESPONSE_EVENT_LABELS[script.event];
      const scope = script.turnScope && script.turnScope !== 'all' ? tx('effect.part.event_scope', { scope: TURN_SCOPE_LABELS[script.turnScope] }) : '';
      heading = cardType === 'field' && script.event !== 'onAcquire'
        ? tx('effect.part.field_only', { event, scope })
        : handOnly ? tx('effect.part.hand_only', { event, scope }) : `${event}${scope}`;
    }
    return [
      index ? '\n\n' : '',
      tx('effect.part.heading', { heading }),
      ...(script.body.length ? statements(script.body, 1, script.event, cardType, graph).flatMap(line => ['\n', ...line]) : [tx('effect.part.nothing')]),
    ];
  });
  if (passive) parts.push(
    scripts.length ? '\n\n' : '',
    tx('effect.part.passive'),
    ...(passive.body.length ? statements(passive.body, 1, undefined, undefined, graph).flatMap(line => ['\n', ...line]) : [tx('effect.part.nothing')]),
  );
  return parts;
}

export function effectText(scripts: Script[], cardType?: CardType, passive?: PassiveEffect, graph?: EffectGraphDocument): string {
  return effectTextParts(scripts, cardType, passive, graph).map(part => typeof part === 'string' ? part : part.label).join('');
}
