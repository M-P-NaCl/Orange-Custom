// DEV-188：通用「浏览并选择作品」窗口自己的文案。能复用既有词条的（种类名、排序筛选面板、
// 批量勾选钮、复制钮、空态、只读徽标、冲突摘要等）都直接复用，这里只放窗口与触发按钮独有的句子。
// 域名单词全小写（workpicker）：核对脚本的 key 规则只认小写蛇形。
export const workPickerTexts = {
  'workpicker.select_work': '选择 {p0}',
  'workpicker.clear': '清除选择',
  'workpicker.clear_hint': '清除当前选择，把它留空。',
  'workpicker.empty_pool': '这里还没有可以挑选的作品。',
  'workpicker.pool_empty_hint': '当前没有可选择的同类作品。',
  'workpicker.selected_count': '已选 {p0} 项',
  'workpicker.close': '关闭',
  'workpicker.list': '作品清单',
  'workpicker.category': '作品类别',
  'workpicker.pick_references': '选择引用作品…',
  'workpicker.none_selected': '未选择',
  'workpicker.unavailable_hint': '这件作品已不在清单里，可选别的，或清除选择。',
  'workpicker.use_version': '用这版：{p0}',
  'workpicker.keep_both': '保留双方：把{p0}另存副本加入房间（引用自动重映射）',
};
