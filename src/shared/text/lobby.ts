/**
 * FB-046 词条 · lobby 域（搬迁中，见反馈表 FB-046 的分波计划）。
 */
 export const lobbyTexts = {
  'lobby.deck_search': '搜索卡名或卡文',
  'lobby.deck_type': '卡片类型',
  'lobby.deck_all': '全部',
  'lobby.deck_empty': '没有符合条件的卡片',
  'lobby.deck_cost': '费用',
  'lobby.deck_limit': '最多携带 {count} 张',
  'lobby.deck_picked': '已携带一览',
  'lobby.deck_picked_empty': '还没有携带卡片',
  // DEV-205（真人 2026-12-15）：起步卡槽——独立于卡组的单独位置，每副只能投 1 张。
  'lobby.deck_starter': '起步卡',
  'lobby.deck_starter_none': '（不投入）',
  'lobby.deck_starter_hint': '起步卡占单独的起步槽（每副只能投 1 张，与卡组张数无关），开局必进你的起手手牌、占 1 个起始手卡位；进入弃牌堆时从游戏中移除。',
  'lobby.address_invalid': '请输入有效的房主地址',
  'lobby.service_not_ready': '本机服务尚未准备完成',
  'lobby.payload_invalid': '收到的内容校验失败',
  'lobby.plain_3': '尚未连接',
  'lobby.plain_4': '尚未连接房主服务',
  'lobby.plain_5': '正在连接…',
  'lobby.plain_6': '该房间已不存在，或席位凭证已失效',
  'lobby.plain_7': '已连接',
  'lobby.plain_8': '版本不一致',
  'lobby.plain_9': '同步失败',
  'lobby.plain_10': '连接断开，正在重连…',
  'lobby.plain_11': '已断开',
  'lobby.plain_12': '无法连接，正在重试…',
  'lobby.s13': 'AI 请求失败',
  'lobby.s14': '上次房间',
  'lobby.s15': '无外部作品',
} as const;
