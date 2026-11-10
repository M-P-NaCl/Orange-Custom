/**
 * FB-046 词条 · engine 域（第四段：预制组合节点在运行时抛的校验语，以及连线的即时提示）。
 * 由 .cache/fb21-generic-convert.mjs 从 src/engine/graphConvenience.ts 与
 * src/shared/graph/editing.ts 的原文登记，可重跑；key 一律 engine.*，措辞一字未改
 * （工坊沙箱错误面板、节点日志与 graph / convenience 单测都按整句比对）。
 */
export const engineConvenienceTexts = {
  'engine.value_not_number': '需要数值',
  'engine.arithmetic_undefined': '数值运算没有定义（例如正负无穷相加）',
  'engine.list_over_256': '列表最多 256 项',
  'engine.object_gone': '对象已失效',
  'engine.predicate_must_return_boolean': '条件子图必须返回布尔值',
  'engine.needs_player': '需要玩家',
  'engine.cost_range_inverted': '最低费用不能大于最高费用',
  'engine.card_definition_missing': '卡片定义不存在',
  'engine.needs_player_or_panel': '需要玩家或格子对象',
  'engine.weight_not_finite_nonneg': '权重必须为有限非负数',
  'engine.options_weights_mismatch': '选项与权重数量不一致',
  'engine.total_weight_not_positive': '总权重必须为有限正数',
  'engine.probability_out_of_range': '概率须在 0–100',
  'engine.threshold_not_positive': '阈值必须为有限正数',
  'engine.first_time_flag_needs_boolean': '首次发生标记需要布尔变量',
  'engine.bounds_inverted': '下限不能大于上限',
  'engine.infinity_substitute_not_finite': '无穷替代值必须是有限数值',
  'engine.rounding_invalid': '取整方式无效',
  'engine.edit_edge_node_missing': '连接节点不存在',
  'engine.edit_port_kind_mismatch': '执行与数据端口不能混接',
  'engine.edit_needs_object': '请连接对象或结构实例',
} as const;
