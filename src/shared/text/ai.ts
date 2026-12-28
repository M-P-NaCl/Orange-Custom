/**
 * FB-046 词条 · ai 域：工坊「AI 生成效果」面板与生成服务上的提示与校验语。
 * 短句由 .cache/fb21-generic-convert.mjs 从 src/shared/aiEffects.ts 与 server/ai.ts 的原文登记，
 * 可重跑；长段（给模型看的那份说明书）另按段登记在同一个域里。key 前缀 ai.*。
 */
export const aiTexts = {
  'ai.response_too_large': '模型响应超过大小限制',
  // FB-054：卡内储备不再限定卡片，key 沿用旧名（不改 key，只改说法），角色也可以带。
  'ai.reserve_needs_card': '只有卡片与角色可以包含卡内储备',
  'ai.reserve_id_duplicated': '卡内储备标识重复',
  'ai.legacy_node_forbidden': '不能新建或改写旧版兼容节点，请使用类型化节点',
  'ai.lookup_needs_chosen_id': '按 ID 查找定义必须使用已选作品的固定 ID',
  'ai.runtime_instance_not_literal': '不能写入固定运行时实例，请通过上下文或查询取得对象',
  'ai.job_missing_or_restarted': '生成任务不存在或服务已重启',
  'ai.job_missing': '生成任务不存在',
  'ai.references_over_limit': '引用作品数量超过 128',
  'ai.too_many_jobs': '已有两个 AI 任务正在进行，请先完成或取消',
  'ai.batch_kind_unsupported': '批量 AI 暂不支持这种作品种类：{p0}',
  'ai.batch_definition_mismatch': '批量 AI 回复的作品定义不是有效对象',
  'ai.batch_id_conflict': '批量 AI 生成的作品 ID 与已有作品冲突',
  'ai.batch_item_failed': '{p0}：{p1}',
} as const;
