/**
 * FB-046 词条 · server 域：房主服务与本机接口抛给界面的句子（第 1 波）。
 *
 * 这些都是界面上看得到的文字：WebSocket 的错误提示、提示条里的 notice、HTTP 接口的 `error` 字段、
 * 以及会被写进存档的默认名（房间名、内容包名）。只进控制台、界面不显示的日志不进这里
 * （见 `scripts/text-allow.json` 的 console 豁免）。
 * 措辞逐字照搬词条化之前的写法。
 */
export const serverTexts = {
  // 连接与身份
  'server.hello.version_mismatch': '游戏端版本不一致，请所有玩家使用同一份游戏包',
  'server.hello.already_authenticated': '此连接已经完成身份验证',
  'server.hello.token_kind_mismatch': '席位凭证与加入方式不匹配',
  'server.hello.default_name': '玩家',
  'server.hello.seat_taken_elsewhere': '席位已在另一个窗口连接，本窗口不再控制该席位',
  'server.session.not_connected': '请先连接游戏服务',
  'server.session.need_room': '请先创建或加入房间',
  'server.session.host_only': '只有本机房主可以创建房间',
  'server.session.host_only_action': '只有房主可以执行此操作',
  'server.session.leave_first': '请先离开当前房间',
  'server.session.guest_limited': '网页访客只可使用房间已有内容构筑和游戏',

  // 建房 / 加入 / 观战
  'server.room.limit_reached': '房间数量已达上限',
  'server.room.default_name': '一起创造下一局',
  'server.room.not_found': '房间不存在，请检查房间码',
  'server.room.started_rejoin': '对局已经开始，仅原玩家可重连；也可以改用「观战」跟随本局',
  'server.room.full': '房间已满',
  'server.room.spectator_limit': '观战人数已达上限（16 位）',
  'server.room.host_cannot_be_kicked': '房主不能移出你自己',
  'server.room.no_kick_after_start': '对局已经开始，不能移出玩家席位',
  'server.room.player_not_in_room': '该玩家已不在房间中',
  'server.room.start_needs_ready': '需要所有真人玩家在线并准备完成',
  'server.room.content_frozen': '本局内容已经固定，请在下一局修改',
  'server.room.chat_too_fast': '发送太快，请等几秒再发',
  'server.room.command_before_start': '对局尚未开始，或正在等待房主恢复',
  'server.room.character_unavailable': '请选择可用的玩家角色',
  'server.room.map_not_found': '地图不存在',
  'server.room.cpu_takeover_log': '{name} 超过思考时间，本回合剩余操作由 CPU 接管',
  'server.room.cpu_failure_prefix': 'CPU 操作失败：',

  // 按作品分享（FB-047）
  'server.share.nothing_selected': '没有勾选任何作品，无法提交',
  'server.share.too_many_pending': '你已有 4 份提案待房主处理',
  'server.share.room_queue_full': '待处理提案已满 16 份，请房主先处理',
  'server.share.work_missing': '提案里有作品已不存在，请重新勾选',
  'server.share.broken_references': '这些卡片引用的作品没有一起提交，进房后会成为损坏卡：{names}',
  'server.share.notice_submitted': '已提交 {count} 项作品，等待房主确认',
  'server.share.proposal_gone': '提案不存在，可能已被处理',
  'server.share.notice_rejected': '已退回 {author} 的提案（{count} 项未加入）',
  'server.share.nothing_checked': '没有勾选任何作品',
  'server.share.pack_name': '{author}的分享',
  'server.share.workshop_pack_name': '房间分享',
  'server.share.room_pack_name': '房间作品',
  'server.share.notice_added_room': '已加入本局房间 {count} 项',
  'server.share.notice_added_room_copies': '（其中 {count} 项是「保留双方」的副本）',
  'server.share.notice_added_workshop': '已加入我的工坊 {count} 项，均为只读',
  'server.share.notice_overwrote_editable': '其中 {count} 项覆盖了本机原本可编辑的作品，现在也变成只读：{names}',
  'server.share.nothing_adoptable': '没有可加入的内容',
  'server.share.notice_separator': '；',
  'server.share.work_not_in_room': '部分作品已不在房间里，请刷新后重试',
  'server.share.notice_room_to_workshop': '已把 {count} 项房间作品加入我的工坊，均为只读（不能编辑 / 复制 / 导出，可以删除，也会被同 ID 的新版本覆盖）',
  'server.share.notice_room_overwrote': '其中 {count} 项覆盖了原本可编辑的作品：{names}',

  // 存档与内容库读取失败（界面上的迁移提示；console.error 也统一从这里取前缀）
  'server.save.restore_failed_prefix': '无法读取续局文件，原文件保留：',
  'server.save.library_failed_detail': '内容库读取失败，原文件保留在 {path}：{error}',
  'server.save.library_failed_prefix': '内容库读取失败，原文件保留：',
  'server.save.migration_failed': '转换失败，原作品已保留',

  // 本机内容库操作
  'server.library.works_missing': '部分作品已不存在，请刷新列表后重试',
  'server.library.pack_name': '我的工坊',
  'server.library.minimum_content': '工坊需至少保留一张地图、一个玩家角色，以及能组成 10 张牌的普通卡片',

  // 本机 HTTP 接口的 error 字段
  'server.http.guest_path': '网页访客只可访问游戏页面',
  'server.http.need_build_join': '网页加入需要正式构建，请运行 npm run build 和 npm start',
  'server.http.not_found': '接口不存在',
  'server.http.bad_request': '请求无效',
  'server.http.rate_limited': '操作过于频繁，请稍后再试',
  'server.http.bad_message': '消息格式无效',
  'server.http.generic_failure': '操作失败',
  'server.http.too_large': '内容体积超过 16 MiB',
  'server.http.bad_path': '路径无效',
  'server.http.missing_page': '网页文件不存在，请先构建游戏',
  'server.http.loopback_only': '本地客户端仅允许通过回环地址访问',
  'server.http.origin_mismatch': '来源不匹配',
  'server.http.bad_host_key': '本机操作凭证无效',
  'server.http.api_not_found': '接口不存在',
  'server.http.page_not_found': '页面不存在',
  'server.http.request_failed': '请求失败',
  'server.http.browser_blocked': '无法自动打开浏览器，请手动访问 {address}',
  'server.http.port_busy': '本机端口 {port} 正被占用。若已有游戏在运行，请关闭它的命令行窗口。',

  // 命令行窗口里那几行（只有包机用户在控制台看得到，同样不留写死中文）
  'server.console.startup_failed_prefix': '启动失败：',
  'server.console.banner_title': 'Orange Custom',
  'server.console.banner_address': '本机网页：{address}',
  'server.console.banner_room_port': '创建房间后，联机端口：{port}',
  'server.console.banner_data_dir': '数据目录：{path}',
  'server.console.banner_exit': '关闭此命令行窗口即可退出游戏。',
} as const;
