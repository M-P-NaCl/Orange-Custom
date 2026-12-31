import { nodeDefinition, nodeDefinitions, objectProperties } from './registry';
// 真人 2026-11-28：常量与创建列表的项目类型共用一张表（types.ts 那份是唯一来源），这里只把它翻成下拉项。
import { objectLabels, constantValueTypes, type EffectGraphDocument, type EffectGraph, type GraphNode, type ObjectKind, type NodeDefinition } from './types';
import { PANEL_LABELS, STAT_LABELS, CARD_LABELS, DURATION_LABELS, FLASH_ANCHOR_LABELS, FLASH_KIND_LABELS, FLASH_POWER_LABELS, FLASH_SCOPE_LABELS, FLASH_TONE_LABELS } from '../labels';
// DEV-153（结构 A2）：「特效范围」那颗下拉与「落点」那一行的去留都按种类派生，清单只在 effectFlashes.ts 一份。
import { flashAnchorForced, flashScopeOf } from '../effectFlashes';
import type { EffectFlashKind } from '../types';
// FB-058：「属性固定」可钉的属性清单与 zod 校验同源（shared/statFixes.ts），这里只负责把它翻成下拉项。
import { FIXABLE_STATS } from '../statFixes';
import { t } from '../text';
/**
 * 那颗「常量类型」下拉与「创建列表」的项目类型下拉共用这一份清单：
 * 四种数值／布尔／文本 + 四种可以直接选作品的定义（卡片／角色／地图／储备）。
 * 只有列表那一侧多一项「任意值」＝保持旧版行为（不限类型，列表类型按第 1 项填的值判断）。
 */
const scalarTypeLabels: Record<string, string> = { number: t('graph.option.value_type_number'), finite: t('graph.option.value_type_finite'), boolean: t('graph.option.value_type_boolean'), text: t('graph.option.value_type_text') };
function constantTypeChoices(withAny: boolean): [string, string][] {
  return [...(withAny ? [['any', t('graph.type.any')] as [string, string]] : []), ...constantValueTypes.map(id => [id, scalarTypeLabels[id] ?? objectLabels[id as ObjectKind]] as [string, string])];
}
function configurationPresentation(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) { try { return { spec: nodeDefinition(node, graph, document), issue: undefined as string | undefined }; } catch (error) { const spec: NodeDefinition = nodeDefinitions.find(n => n.type === node.type) ?? { type:node.type,label:node.type,category:t('graph.fallback.category'),description:t('graph.fallback.description'),mode:'pure',passive:false,inputs:[],outputs:[] }; return { spec, issue: error instanceof Error ? error.message : t('graph.fallback.issue') }; } }
export function nodeConfigFields(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) {
  const options: Record<string, [string, string][]> = {
    panelType: Object.entries(PANEL_LABELS),
    object: Object.entries(objectLabels), operator: ['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or'].map(v => [v, v]),
        key: node.type === 'context' ? [['self', t('graph.option.context_self')], ['game', t('graph.option.context_game')], ['event', t('graph.option.context_event')], ['reserve', t('graph.option.context_reserve')], ['battle', t('graph.option.context_battle')], ['cardInstance', t('graph.option.context_card_instance')]] : [],
    valueType: constantTypeChoices(false), itemType: constantTypeChoices(true),
    variableId: document.variables.map(v => [v.id, v.name]), recordId: document.records.map(r => [r.id, r.name]),
    graphId: document.graphs.filter(g => ['function', 'procedure'].includes(g.kind) && g.id !== graph.id).map(g => [g.id, g.name]), functionId: document.graphs.filter(g => g.kind === 'function' && g.id !== graph.id).map(g => [g.id, g.name]),
    operation: [['length', t('graph.option.operation_length')], ['at', t('graph.option.operation_at')], ['contains', t('graph.option.operation_contains')], ['unique', t('graph.option.operation_unique')], ['filter', t('graph.option.operation_filter')], ['map', t('graph.option.operation_map')], ['find', t('graph.option.operation_find')], ['count', t('graph.option.operation_count')], ['sum', t('graph.option.operation_sum')], ['sort', t('graph.option.operation_sort')]],
    // FB-061（真人 11-12 22:49）：「调整属性」的属性下拉去掉手牌上限——它已经是角色属性，改它走常驻效果那条通道。
    // FB-066（真人 11-13 01:19）：「限时属性调整」的可调属性与「属性固定」同源那七项，共用 FIXABLE_STATS 一份，免得四处各写一套。
    // 2026-12-09：骰子数量增加与倍率合并成「骰子数量」一项（运算承担增减与倍率），旧值 diceMultiply 不再出现在候选里。
    stat: (node.type.endsWith(':passiveModifier') ? ['atk', 'def', 'evd', 'rec', 'move', 'handKeep', 'cardUses', 'diceCount'] : node.type.endsWith(':fixStat') || node.type.endsWith(':adjustStatTimed') ? FIXABLE_STATS : node.type.endsWith(':change') ? ['hp', 'maxHp', 'stars', 'wins'] : ['hp', 'maxHp', 'handKeep', 'cardUses', 'stars', 'wins', 'atk', 'def', 'evd', 'rec', 'move']).map(v => [v, STAT_LABELS[v as keyof typeof STAT_LABELS] ?? v]),
    mode: node.type === 'action:restrictCardUse' ? [['cannot', t('graph.option.card_mode_cannot')], ['canOnly', t('graph.option.card_mode_can_only')]] : node.type === 'action:adjustCardCost' ? [['add', t('graph.option.card_cost_add')], ['multiply', t('graph.option.card_cost_multiply')]] : node.type.includes('draw') ? [['draw', t('graph.option.mode_draw')], ['take', t('graph.option.mode_take')]] : [['layers', t('graph.option.mode_layers')], ['duration', t('graph.option.mode_duration')]],
    // FB-056：「使用卡片限制」的几颗下拉；费用与等级用数字输入框（-1 是不限），标签是逗号分隔的文本框。
    cardType: node.type === 'action:restrictCardUse' ? [['all', t('graph.option.card_type_all')], ...Object.entries(CARD_LABELS)] : [],
    hyper: node.type === 'action:restrictCardUse' ? [['all', t('graph.option.card_type_all')], ['yes', t('graph.option.hyper_yes')], ['no', t('graph.option.hyper_no')]] : [],
    tagMode: node.type === 'action:restrictCardUse' ? [['any', t('graph.option.tag_mode_any')], ['all', t('graph.option.tag_mode_all')]] : [],
    // 「卡片条件」（真人 2026-12-09）：这两颗常驻节点各可以接一张**本作品的计算子图**
    //（1 进卡片实例、1 出布尔，true＝满足筛选）；候选只列计算子图（与「计算子图」的显示口径、
    // 动态费用先例一致），执行子图与共享子图 catalog 不进。不选（空串）＝没有这一条——
    // 与 variableId / functionId 那几颗同一条做法：下拉的「请选择」占位就是「无」。
    conditionGraphId: (node.type === 'action:restrictCardUse' || node.type === 'action:adjustCardCost')
      ? document.graphs.filter(g => g.kind === 'function' && g.id !== graph.id).map(g => [g.id, g.name] as [string, string])
      : [],
    // FB-018：「加入卡组」的放置位置。
    position: [['top', t('graph.option.position_top')], ['bottom', t('graph.option.position_bottom')]],
    // FB-066（真人 11-13 01:19）：「限时属性调整」的计时单位，沿用储备效果那四档（DURATION_LABELS 一份，不另写一套措辞）。
    unit: Object.entries(DURATION_LABELS),
    // FB-138（真人 2026-12-14）：「获得随从」的「代替战斗」三档（否 / 可选 / 强制）——候选与注册表那份同源。
    battleMode: node.type === 'action:grantFollower' ? [['none', t('graph.option.follower_battle_none')], ['optional', t('graph.option.follower_battle_optional')], ['forced', t('graph.option.follower_battle_forced')]] : [],
    // DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」那几个下拉。候选与顺序就是 `shared/effectFlashes.ts`
    // 那几张清单配上 labels.ts 那几张中文表（与 FIXABLE_STATS 同一条口径：一份清单两边共用，不在此处另摆一套）。
    // 只在这颗节点上出现——别的节点没有这几个 config 键。
    // DEV-153（结构 A2）：种类下拉只列**当前范围**里的那几件；范围本身是虚拟的（由种类派生，见下面 config 那一段）。
    // DEV-228 重设计：「自定义特效」不再借这三颗下拉——范围／配色／落点全进脚本返回的 steps，
    // 这颗节点上只剩 scope 那一行也不出（showEffect 照旧）。
    scope: node.type === 'action:showEffect' ? Object.entries(FLASH_SCOPE_LABELS) : [],
    effect: node.type === 'action:showEffect'
      ? Object.entries(FLASH_KIND_LABELS).filter(([id]) => flashScopeOf(id as EffectFlashKind) === flashScopeOf(String(node.config.effect ?? 'burst') as EffectFlashKind))
      : [],
    power: node.type === 'action:showEffect' ? Object.entries(FLASH_POWER_LABELS) : [],
    tone: node.type === 'action:showEffect' ? Object.entries(FLASH_TONE_LABELS) : [],
    anchor: node.type === 'action:showEffect' ? Object.entries(FLASH_ANCHOR_LABELS) : [],
    property: (objectProperties[String(node.config.object ?? 'unit') as ObjectKind] ?? []).map(p => [p.id, p.label]),
    field: document.records.find(r => r.id === node.config.recordId)?.fields.map(f => [f.id, f.label]) ?? [],
  };
  const labels: Record<string, string> = { cardType: t('graph.field_label.card_type'), hyper: t('graph.field_label.hyper'), excludeKO: t('graph.field_label.exclude_ko'), excludeSelf: t('graph.field_label.exclude_self'), descending: t('graph.field_label.descending'), highest: t('graph.field_label.highest'), reset: t('graph.field_label.reset'), end: t('graph.field_label.end'), includeMin: t('graph.field_label.include_min'), includeMax: t('graph.field_label.include_max'), rounding: t('graph.field_label.rounding'), ranges: t('graph.field_label.ranges'), cases: t('graph.field_label.cases'), object: t('graph.field_label.object'), property: t('graph.field_label.property'), key: t('graph.field_label.key'), valueType: t('graph.field_label.value_type'), itemType: t('graph.field_label.item_type'), operator: t('graph.field_label.operator'), variableId: t('graph.field_label.variable_id'), recordId: t('graph.field_label.record_id'), graphId: t('graph.field_label.graph_id'), functionId: t('graph.field_label.function_id'), operation: t('graph.field_label.operation'), field: t('graph.field_label.field'), count: t('graph.field_label.count'), stat: t('graph.field_label.stat'), mode: t('graph.field_label.mode'), costMin: t('graph.field_label.cost_min'), costMax: t('graph.field_label.cost_max'), levelMin: t('graph.field_label.level_min'), levelMax: t('graph.field_label.level_max'), tags: t('graph.field_label.tags'), tagMode: t('graph.field_label.tag_mode'), conditionGraphId: t('graph.field_label.card_condition'), label: t('graph.field_label.label'), text: t('graph.field_label.text'), name: t('graph.field_label.name'), reserveId: t('graph.field_label.reserve_id'), cardId: t('graph.field_label.card_id'), panelType: t('graph.field_label.panel_type'), turnScope: t('graph.field_label.turn_scope'), unit: t('graph.field_label.duration_unit'),
    // FB-138：「获得随从」那颗属性页上五个配置项的字段名（代替战斗下拉＋场合 / 共用 / 可交换 / 可复活四个勾选）。
    battleMode: t('graph.field_label.follower_battle_mode'), scopeDef: t('graph.field_label.follower_scope_def'), scopeAtk: t('graph.field_label.follower_scope_atk'), share: t('graph.field_label.follower_share'), swap: t('graph.field_label.follower_swap'), revive: t('graph.field_label.follower_revive'),
    // 「伤害调整」的字段名；上下限数字框只供旧作品的已有配置使用。
    direction: t('graph.field_label.damage_direction'), min: t('graph.field_label.damage_min'), max: t('graph.field_label.damage_max'), scopes: t('graph.field_label.damage_scopes'),
    // DEV-141（FB-121）：「展示特效」那五个下拉的字段名（共用两个字在那儿看不出在选什么，与上面 fx_* 那几条词条一一对应）。
    scope: t('graph.field_label.fx_scope'), effect: t('graph.field_label.fx_kind'), power: t('graph.field_label.fx_power'), tone: t('graph.field_label.fx_tone'), anchor: t('graph.field_label.fx_anchor'),
    // DEV-228 重设计：「自定义特效」三段代码那三个代码框的字段名＋「参数数量」那颗数字框的字段名。
    css: t('graph.field_label.fx_custom_css'), markup: t('graph.field_label.fx_custom_markup'), script: t('graph.field_label.fx_custom_script'), paramCount: t('graph.field_label.param_count') };
  const { spec, issue } = configurationPresentation(node, graph, document);
  Object.assign(options, spec.configOptions);
  let config: Record<string, unknown> = { ...spec.config, ...node.config };
  // DEV-153（结构 A2）：这颗节点上还有两处「虚拟」处理——
  // ① 「特效范围」那一行排在最前，它的值是**由种类派生**的（`flashScopeOf`），node.config 里不存这个键；
  //    作者换范围时 `GraphEditor` 的 setConfig 把种类换成该范围的第一件，下一轮渲染这一行自然跟着变。
  // ② 落点钉死画面中央的种类（全屏八件＋震屏／拉远全图）不出落点那一行——那一档改落点没有任何作用，
  //    摆着只会让作者多问一句（引擎那侧的 `resolveFlash` 读的是同一份 `flashAnchorForced`）。
  if (node.type === 'action:showEffect') {
    const kind = String(config.effect ?? 'burst') as EffectFlashKind;
    const anchored = flashAnchorForced(kind) ? Object.fromEntries(Object.entries(config).filter(([key]) => key !== 'anchor')) : config;
    config = { scope: flashScopeOf(kind), ...anchored };
  }
  // DEV-228 重设计：「自定义特效」的属性页只剩参数数量与三段代码——旧节点 config 里可能还带着
  // scope／tone／anchor／text／target／panel 那些旧键，一并滤掉不显示（视为需重配，不迁移）。
  if (node.type === 'action:customEffect') {
    config = Object.fromEntries(Object.entries(config).filter(([key]) => ['paramCount', 'css', 'markup', 'script'].includes(key)));
  }
  if (config.subgraphId) {
    delete config.subgraphId;
    delete config.subgraphSignature;
    delete config.graphId;
    delete config.functionId;
  }
  if (node.type === 'action:useCard') {
    labels.requireLevel = t('graph.field_label.use_card_require_level');
    labels.payCost = t('graph.field_label.use_card_pay_cost');
  }
  // 「玩家选择」的「可选」：字段名写具体一点（共用的两个字看不出是「这次选择可以不做」）。
  if (node.type === 'choose') labels.optional = t('graph.field_label.choose_optional');
  // DEV-295（真人 2026-12-31）：「目标检测/升级」的「无视目标」——属性页勾选框（跳过 Norma 目标对照、始终视为达成）。
  labels.ignoreGoal = t('graph.field_label.ignore_goal');
  // FB-056：这两条常驻节点的 mode 换成语义具体的字段名（共用的「方式」在这两个节点上看不出在选什么）。
  if (node.type === 'action:restrictCardUse') labels.mode = t('graph.field_label.card_use_mode');
  if (node.type === 'action:adjustCardCost') labels.mode = t('graph.field_label.cost_mode');
  // FB-058：这颗节点上的「属性」写全一点（共用的两个字在那儿看不出是「要固定的那一项」）。
  if (node.type === 'action:fixStat') labels.stat = t('graph.field_label.stat_fix');
  // FB-066（真人 11-13 01:19）：这颗节点上的「属性」也写全（共用两个字看不出是「要限时调整的那一项」）。
  if (node.type === 'action:adjustStatTimed') labels.stat = t('graph.field_label.stat_timed_adjust');
  return { options, labels, spec, issue, config };
}
