/**
 * FB-046 词条 · engine 域（第三段：效果节点图运行时的校验语）。
 * 由 .cache/fb21-generic-convert.mjs 从 src/engine/graphRuntime.ts 的原文登记，可重跑；
 * key 一律 engine.graph_*。这些句子会出现在工坊沙箱的错误面板与对局日志里，
 * 措辞与词条化之前一字不差（engine / graph 的单测按整句断言）。
 */
export const engineGraphTexts = {
  'engine.graph_value_not_number': '需要数值',
  'engine.graph_list_too_long': '需要最多 256 项的列表',
  'engine.graph_recursion_limit': '子图递归或调用深度超过限制',
  'engine.graph_subgraph_missing': '子图不存在',
  'engine.graph_entry_missing': '图没有入口',
  'engine.graph_variable_missing': '变量不存在',
  'engine.graph_card_variable_needs_instance': '卡片记录变量只能用于卡片实例',
  'engine.graph_card_instance_gone': '卡片实例已失效',
  'engine.graph_reserve_instance_gone': '当前储备实例已失效',
  'engine.graph_no_current_reserve': '没有当前储备实例',
  'engine.graph_readonly_write_denied': '只读图不能写入存储',
  'engine.graph_data_node_missing': '数据节点不存在',
  'engine.graph_subgraph_output_missing': '子图没有返回此输出',
  'engine.graph_object_property_missing': '此类型没有该属性',
  'engine.graph_required_input_empty': '必填输入为空：类型实例',
  'engine.graph_exec_result_pending': '执行节点的结果尚未产生',
  'engine.graph_optional_value_empty': '可选值为空：取出可选值失败，可使用缺省值或存在判断处理',
  'engine.graph_value_not_record': '需要结构值',
  'engine.graph_list_query_signature_invalid': '列表查询子图签名无效',
  'engine.graph_list_operation_unknown': '未知列表操作',
  'engine.graph_flow_too_deep': '流程嵌套超过 32 层',
  'engine.graph_exec_node_missing': '执行节点不存在',
  'engine.graph_readonly_mutation_denied': '只读图不能改变状态',
  'engine.graph_variable_type_mismatch': '变量值类型不匹配',
  'engine.graph_context_not_persistable': '事件和战斗上下文不能持久保存',
  'engine.graph_card_memory_too_many': '卡片记录超过 64 项',
  'engine.graph_data_node_on_exec_wire': '数据节点不能接入执行线',
  'engine.compile_reserve_variable_scope': '储备实例变量只能在储备效果中使用',
  'engine.compile_card_variable_scope': '卡片记录变量只能在卡片效果中使用',
  'engine.compile_record_field_duplicated': '结构字段 ID 重复',
  'engine.compile_record_recursive': '自定义结构不能递归',
} as const;
