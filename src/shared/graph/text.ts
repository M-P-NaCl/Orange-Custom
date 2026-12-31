import type { EffectGraphDocument, EffectGraph, GraphNode } from './types';
import type { Value } from '../types';
import { t } from '../text';
import { nodeDefinition, nodeDefinitions } from './registry';
import { contentLinkMarkup, definitionReferenceKind } from '../contentLinks';
import { displayValue } from '../effectValues';
// FB-056：常驻「使用卡片」两节点的条件摘要与作品明细同一份措辞（cardUseRules 是口径来源）。
import { cardUseFilterSummary, type CardUseFilter } from '../cardUseRules';
// FB-058：「属性固定」要点名钉住的属性，属性名沿用 STAT_LABELS 那一套（与「获取属性」的写法同源）。
import { STAT_LABELS, DAMAGE_DIRECTION_LABELS, DAMAGE_SCOPE_LABELS } from '../labels';
// FB-131：「伤害调整」那行生成文本的摘要（方向 / 范围 / 运算 / 上下限）与它的哨兵值。
import { DAMAGE_NO_LIMIT } from '../damageRules';
// 2026-12-09：「常驻属性修正」生成文本里的运算缺省推断（statRules 是口径来源）。
import { defaultStatOperator } from '../statRules';

/**
 * FB-055：生成效果文本时，节点可能还没配好（变量没选、属性没选、子图没挑），
 * `nodeDefinition` 对这种情况是抛错的。节点图自己渲染时有兜底（`nodePresentation` / `configuration`），
 * 这里也得同样兜住——否则一句「请选择变量」会把整页连 React 树一起崩掉（真人 2026-11-12 04:14 的白屏）。
 */
function fallbackNodeDefinition(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) {
  try { return nodeDefinition(node, graph, document); }
  catch { return nodeDefinitions.find(definition => definition.type === node.type); }
}

/** 钉住一件作品的常量写成详情链接；这条以前只在端口上出现过，真人 2026-11-28 起「常量」节点自己也能选作品定义。 */
function constantMarkup(value: Value): string {
  if (value && typeof value === 'object' && '$ref' in value && typeof value.id === 'string') {
    const kind = definitionReferenceKind(value.$ref);
    if (kind) return contentLinkMarkup(kind, value.id, value.id);
  }
  return displayValue(value);
}
/** FB-138：「获得随从」节点属性的摘要行——只写非缺省的那几档（缺省＝不代替 / 全场合 / 不共用 / 不可交换 / 可复活）。 */
function followerGrantNote(config: Record<string, unknown>): string {
  const notes: string[] = [];
  const mode = String(config.battleMode ?? 'none');
  if (mode !== 'none') notes.push(mode === 'optional' ? t('graph.follower_battle_optional') : t('graph.follower_battle_forced'));
  if (config.scopeDef === false && config.scopeAtk !== false) notes.push(t('graph.follower_scope_def_only'));
  else if (config.scopeAtk === false && config.scopeDef !== false) notes.push(t('graph.follower_scope_atk_only'));
  if (config.share === true) notes.push(t('graph.follower_share_note'));
  if (config.swap === true) notes.push(t('graph.follower_swap_note'));
  if (config.revive === false) notes.push(t('graph.follower_no_revive_note'));
  return notes.join(t('graph.follower_note_separator'));
}

export function graphEffectText(document: EffectGraphDocument, graphId: string): string {
  const graph = document.graphs.find(g => g.id === graphId); if (!graph) return t('engine.plain_74');
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const next = (id: string, port = 'next') => graph.edges.find(e => e.kind === 'exec' && e.source === id && e.sourcePort === port)?.target;
  function value(node: GraphNode, port: string, depth = 0): string {
    if (depth > 12) return '…';
    const edge = graph!.edges.find(e => e.kind === 'data' && e.target === node.id && e.targetPort === port);
    if (edge) {
      const source = nodes.get(edge.source); if (!source) return t('engine.plain_75');
      const spec = fallbackNodeDefinition(source, graph!, document);
      if (source.type === 'literal') return constantMarkup(source.values.value ?? 0);
      // FB-055：变量没选（或所选变量已删）——与节点图上的提示同一意思，写在这一行里而不是抛错。
      if ((source.type === 'variable' || source.type === 'setVariable') && !document.variables.some(v => v.id === source.config.variableId)) return t('effect.text.variable_unselected');
      if (source.type === 'properties') return t('enginegraph.11150', { p0: value(source, 'object', depth + 1), p1: spec?.outputs.find(p => p.id === edge.sourcePort)?.label ?? edge.sourcePort });
      if (source.type === 'property') return t('enginegraph.11150', { p0: value(source, 'object', depth + 1), p1: spec?.label.split(' · ')[1] ?? String(source.config.property ?? '') });
      if (source.type === 'binary') {
        // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：'concat' 这一行写「拼接」（与 shared/effectText.ts 同一条口径），
        // 其余算法仍按符号写，免得整段读起来像换了套记号。
        const operator = String(source.config.operator ?? '+');
        const word = operator === 'concat' ? t('node.binary_text_op_concat') : operator;
        return `（${value(source, 'left', depth + 1)} ${word} ${value(source, 'right', depth + 1)}）`;
      }
      return source.label ?? (source.type === 'entry' ? spec?.outputs.find(p => p.id === edge.sourcePort)?.label ?? t('engine.plain_76') : spec?.label ?? source.type);
    }
    const input = fallbackNodeDefinition(node, graph!, document)?.inputs.find(p => p.id === port);
    const constant = Object.hasOwn(node.values, port) ? node.values[port] : input?.default;
    // A constant that pins a stored work becomes a details link for that kind of work.
    return constant === undefined ? t('engine.plain_77') : constantMarkup(constant);
  }
  const lines: string[] = [], visited = new Set<string>();
  function walk(start: string | undefined, depth: number) {
    let cursor = start;
    while (cursor && lines.length < 300) {
      if (visited.has(cursor)) { lines.push(t('engine.plain_78')); return; } visited.add(cursor);
      const node = nodes.get(cursor); if (!node) return;
      const spec = fallbackNodeDefinition(node, graph!, document), prefix = '　'.repeat(depth);
      const inputs = (spec?.inputs ?? []).filter(p => p.type.kind !== 'exec').map(p => `${p.label}：${value(node, p.id)}`).join('；');
      // FB-056：这两条常驻节点的条件与「加值还是倍率」都写在节点属性里（没有端口），生成文本要点出来，
      // 否则读者在作品详情里只看到「使用卡片限制（对象：自己）」，等于没说。
      // 「卡片条件」（真人 2026-12-09）：接了计算子图时把图名一并写出来（文档在手，解析真名）。
      // FB-058：「属性固定」钉的是哪一项属性写在节点属性里（不是端口），要点名，否则读者只看到「固定数值：3」。
      // 「伤害调整」的方向 / 范围 / 运算在节点属性里，下限与上限的数值走「修正」端口；旧作品单独存的界限仍会显示。
      const conditionName = (node.type === 'action:restrictCardUse' || node.type === 'action:adjustCardCost') && node.config.conditionGraphId
        ? document.graphs.find(g => g.id === node.config.conditionGraphId)?.name
        : undefined;
      const conditionText = conditionName
        ? t('effect.statement.card_filter_condition', { name: conditionName })
        : (node.type === 'action:restrictCardUse' || node.type === 'action:adjustCardCost') && node.config.conditionGraphId
          ? t('effect.statement.card_filter_condition_unknown') : '';
      const ruleNote = node.type === 'action:restrictCardUse' ? cardUseFilterSummary(node.config as CardUseFilter, conditionName)
        : node.type === 'action:adjustCardCost' ? (node.config.mode === 'multiply' ? t('effect.statement.card_cost_mode_multiply') : t('effect.statement.card_cost_mode_add')) + (conditionText ? ` · ${conditionText}` : '')
        : node.type === 'action:fixStat' ? t('effect.statement.fix_stat_node', { stat: STAT_LABELS[String(node.config.stat ?? '') as keyof typeof STAT_LABELS] ?? String(node.config.stat ?? '') })
        // 2026-12-09：「常驻属性修正」的运算写在节点属性里（不是端口），生成文本要点出来，
        // 否则读者在作品明细里只看到「常驻属性修正（属性：攻击；修正：2）」，不知道这颗按哪种运算参与合并。
        : node.type === 'action:passiveModifier' ? t('effect.statement.passive_modifier_node', {
          stat: STAT_LABELS[String(node.config.stat ?? '') as keyof typeof STAT_LABELS] ?? String(node.config.stat ?? ''),
          operator: String(node.config.operator ?? defaultStatOperator(String(node.config.stat ?? ''))),
        })
        : node.type === 'action:adjustDamage' ? t('effect.statement.adjust_damage_node', {
          direction: DAMAGE_DIRECTION_LABELS[String(node.config.direction ?? '') as 'dealt' | 'received'] ?? String(node.config.direction ?? ''),
          scope: Array.isArray(node.config.scopes) && node.config.scopes.length
            ? node.config.scopes.map(scope => DAMAGE_SCOPE_LABELS[String(scope) as 'attack' | 'effect'] ?? String(scope)).join(t('effect.statement.damage_scope_separator'))
            : t('effect.statement.damage_scope_all'),
          operator: String(node.config.operator ?? '+'),
        }) + (Number(node.config.min ?? DAMAGE_NO_LIMIT) > DAMAGE_NO_LIMIT || Number(node.config.max ?? DAMAGE_NO_LIMIT) > DAMAGE_NO_LIMIT
          ? ` · ${t('effect.statement.damage_legacy_bounds', {
            min: Number(node.config.min ?? DAMAGE_NO_LIMIT) > DAMAGE_NO_LIMIT ? String(node.config.min) : t('effect.statement.damage_unlimited'),
            max: Number(node.config.max ?? DAMAGE_NO_LIMIT) > DAMAGE_NO_LIMIT ? String(node.config.max) : t('effect.statement.damage_unlimited'),
          })}` : '')
          // 「可选」的玩家选择：开没开「可选」写在节点属性里（不是端口），生成文本要点出来——
          // 不然读者在作品明细里只看到「玩家选择（选项：…）」，不知道这颗可以不选。
          : node.type === 'choose' && node.config.optional === true ? t('effect.statement.choose_optional_note')
          // DEV-295：「目标检测/升级」的「无视目标」写在节点属性里（不是端口），生成文本同样点出来——
          // 不然读者在作品明细里只看到「目标检测/升级（目标玩家：…）」，不知道这颗始终视为达成。
          : node.type === 'action:normaCheck' && node.config.ignoreGoal === true ? t('effect.statement.norma_check_ignore_note')
          // FB-138：「获得随从」——代替战斗三档 / 场合勾选 / 共用 / 可交换 / 可复活都写在节点属性里，
          // 生成文本同样把配了的部分点出来（缺省＝不代替 / 全场合 / 不共用 / 不可交换 / 可复活，不写）。
          : node.type === 'action:grantFollower' ? followerGrantNote(node.config) : '';
      if (node.type !== 'entry') lines.push(`${prefix}${node.label ?? spec?.label ?? node.type}${inputs ? `（${inputs}${ruleNote ? `；${ruleNote}` : ''}）` : ruleNote ? `（${ruleNote}）` : ''}`);
      for (const port of (spec?.outputs ?? []).filter(p => p.type.kind === 'exec' && p.id !== 'next')) {
        if (!next(node.id, port.id)) continue;
        lines.push(`${prefix} ${port.label}：`); walk(next(node.id, port.id), depth + 1);
      }
      cursor = next(node.id);
    }
  }
  walk(graph.nodes.find(n => n.type === 'entry')?.id, 0);
  return lines.join('\n') || t('engine.plain_79');
}
