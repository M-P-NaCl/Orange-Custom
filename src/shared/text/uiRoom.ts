/**
 * FB-046 词条 · room 域（界面层：房间分享面板上以属性写法出现的可见文案）。
 * 由 .cache/fb21-ui-attrs.mjs 从 src/components/RoomSharing.tsx 的原文抓取登记
 * （跑之前先 .cache/reset-dict.mjs 清空，落盘的就是源码此刻引用的全部 key；
 * key 名取自 .cache/fb21-keys-uiRoom.json，句子原文一律从源码复制，不手抄）。
 * 这个文件只搬 title / aria-label / closeLabel / confirmLabel / note 这类属性值：
 * JSX 文本节点和 JSX 表达式里的字符串要看标签边界，仍交给逐行脚本处理。措辞一字未改。
 */
export const uiRoomTexts = {
  'room.ui_proposals_aria_label': '待处理的分享提案',
  'room.ui_conflict_hint': '这件作品在房里或别的提案里还有另一个版本，接纳时要选保留哪一版。',
  'room.ui_pick_title': '选择要提交给房间的作品',
  'room.ui_pick_close': '关闭提交选择',
  'room.ui_pick_confirm': '提交所选',
  'room.ui_pick_note': '提交只是把作品交给房主过目，不会改动房主的作品库；房主若把它收进工坊，那份会是只读作品。',
  'room.ui_adopt_close': '关闭提案选择',
  'room.ui_adopt_title': '把房间作品加入我的工坊',
  'room.ui_adopt_room_close': '关闭房间作品选择',
  'room.ui_adopt_room_confirm': '加入我的工坊',
  'room.ui_adopt_note': '加入工坊的作品一律只读（不能编辑 / 复制 / 导出，可以删除，也会被同 ID 的新版本覆盖）；想要可编辑的版本，请向原作者要一份明文包另行导入。',
} as const;
