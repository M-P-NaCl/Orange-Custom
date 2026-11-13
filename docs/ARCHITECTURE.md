# 架构与协议

## 进程与边界

游戏包运行 Node.js 服务。本地 HTTP 服务只监听回环地址 24566，提供桌面网页、工坊文件和本机管理接口。创建房间时另外监听外部联机端口 24567，提供 `/join?room=房间码` 的访客网页、静态资源、WebSocket 和 `/health`。访客端口无本机文件或管理接口。网页邀请使用正式构建，开发服务器仅在本机提供 Vite 资源。

UI 使用 React、SVG、React Flow 和 ELK，依赖均随游戏包提供，没有字体或媒体 CDN。游戏的确定性 TypeScript 引擎不依赖 React、DOM、网络或系统时间，可在 Node 和浏览器测试台执行。

## 内容接口

`ContentPack` 包含格式标识、内容版本、名称与定义数组。定义包括卡片、角色、地图和储备。v2 的 `effectGraph` 是唯一创作来源，包含事件图、常驻图、子图、类型、变量、节点、连接及布局。`scripts` / `passiveEffect` 是可重建的执行缓存，房主保存和接纳内容时重新检查、编译，忽略客户端缓存。v1 导入根据脚本迁移，旧 workspace 不参与执行。

属性名的兼容升级集中在 `src/shared/legacyStats.ts`：闪避早期写作 `eva`，现统一为 `evd`；角色早期没有手牌上限 `handKeep`（回合结束可保留的张数，默认 3）与可用卡片次数 `cardUses`（回合内移动前可使用卡片的次数，默认 1，旧作品与旧存档缺字段均按默认结算；旧存档玩家的 `usedCard` 布尔在续局 `normalizeSavedResources` 时换算成 `cardsPlayed` 计数）。`validatePack` 在检查与编译前升级内容包、单个作品或作品列表，旧房间续局经 `src/shared/content.ts` 的 `upgradeStoredDefinition`，浏览器草稿读取时同样升级。升级只针对角色字段、常驻数值、脚本 `stat`、节点配置与「获取属性」连线端口这些固定位置，作者的变量名、结构字段名和作品 ID 保持原样，且只在保存时落地、不写回旧文件。FB-018 的卡组操作与 FB-020 的在手记录都新增可选字段而不升版本：卡片实例 `memory`（内部记录 / 手牌标记）是可选，缺省即无记录，旧存档与旧内容包原样通过校验；实例 `memory` 随玩家手牌进入 `PlayerView`（只发给拥有者，混淆时不下发），对局状态存房间时一并持久化，无需迁移。FB-020 的在手记录在复验第三轮改为「所有卡片订阅标准事件」模型：`effectRoots.event` 对所有作品为真，普通卡片的事件脚本由 `listeners()` 绑定卡片实例并以只读记录模式（`ctx.triggerRecord`）派发，`Hook`、内容 schema 与版本标识都未新增取值；早期预览版短暂引入的 `triggers` 字段与 `onHandXxx` 事件已废弃（从未随发布包分发），旧包导入时 zod 直接忽略未知字段。FB-025 的卡片专用选择弹窗同样只加可选面：`PendingChoice.options` 上的 `card` / `cardId` 都可选，pending 会随对局状态进 `rooms.json` 续局存档与 WS 消息，但两边都可缺省——旧客户端读到带这两个字段的选项只是不弹卡片弹窗、退回通用按钮列表，新客户端读没有它们的旧 pending 也走通用列表，所以存档 / 协议 / 内容 / 规则四个版本号都没上调，也不需要迁移。FB-027 第十波再加一个同口径的可选面 `cardZone`（来源区域代码 ownHand / otherHand / deck / discard / trap / banner / playing / definition，界面按 `src/shared/labels.ts` 的 `CARD_ZONE_LABELS` 渲染成「来源 · 卡组」这类标签；引擎只下发代码，措辞改动不动引擎）：旧客户端读不到它只是不显示来源标签，卡片弹窗照旧可用。同波次还加了 pending 级可选 `description`（触发这次选择的作品说明，卡片弹窗拿它当说明文字，空文本不下发）：旧客户端读不到就没有那一行，版本标识同样不动。FB-054 给角色的卡内储备走的是同一条口径：`CharacterDefinition.inlineReserves` 是与卡片同名的可选字段（同 16 项上限、同一条「作品 ID 全局唯一」判定、同一份 `reserveSchema` 内层校验），`CONTENT_VERSION` 与四个版本号一律不动，旧角色作品缺省即没有，旧包与旧存档原样通过校验；存档侧照 `storedCardSchema` 补了 `storedCharacterSchema`，内层那份旧 `scripts` 形状按 unknown 收下、再由 `upgradeStoredDefinition` 剔掉已废弃语句。「谁能授予」这条判定静态与运行时各一处（`validateScriptReferences` 的 `grantReserve` 分支与 `effectRunner` 的 `grantReserve`），两处都改走 `src/shared/inlineReserves.ts` 的 `supportsInlineReserves` / `inlineReservesOf` / `isOwnInlineReserve`，`findReserve` 也一并扫卡片与角色——以前散在十几个文件里的 `kind === 'card' ? … : []` 全部收进这一处，免得下次再加作品种类时漏掉一处。唯一的向下不兼容点写明白：旧版读到角色携带的这份储备会被 zod 剥掉字段，引用它的效果在旧版判「引用缺失」（卡片那一层旧版本来就认，只有角色这条是新面），所以带角色卡内储备的内容包只在新版之间流转。

FB-052 的空白 Hyper 卡是这套版本口径里的一个特例，值得单独写清：**它不是一件作品，而是一个引擎保留的卡片身份**。牌堆里的空白实例仍是 `{uid, definitionId:'__hyper', blank:true}`（实例形状一字未改），但 `__hyper` 现在对应一张**按视角现合成的定义**（`src/shared/blankHyper.ts` 的 `blankHyperDefinition` / `resolveCardDefinition`）：数值抄自「读它的那个席位」角色的 `hyperId` 那张真 Hyper 卡（类型 / 费用 / 等级 / 标签 / 效果都跟着走），名称、种类标签与说明换成空白那一份（`common.card_type.blank_hyper_*`），好让界面与成品卡分得开。这份合成定义**只存在于两处**——服务端按席位下发的视图目录（`getPlayerView` 往 `PlayerView.catalog.cards['__hyper']` 注入一份，卡片弹窗、明细、日志都从这份目录渲染）与效果结算现取（`resolveObject` 的 `cardDefinition` 分支、卡片实例的 `definition` / `tags` 属性、手牌筛选三处）；**不进 `GameState.catalog`、不进存档、不进房间内容、不进作品库与导出**，所以四个版本号与 `CONTENT_VERSION` 一律不动，也不需要迁移。视角角色的取法：界面按查看者自己的角色，结算按执行效果的玩家（`ctx.self`），野怪 / Boss 与观战这类没有自己角色的视角兜到本局第一个带 Hyper 卡的玩家角色——同一张公共牌堆里的空白卡因此在不同席位眼里数值可以不同，这是「公共牌堆不认主人」的必然结果。`__hyper` 以 `__` 开头，而作品 ID 的校验本来就禁止这个前缀（`validate.id_engine_reserved`），所以作者既造不出一件撞车的作品、也钉不死它（`validateScriptReferences` 按「卡片定义不存在」拦下，运行时 `addToDeck` 那条也报错），只能筛不能引用。旧的向下不兼容点一个没有：旧客户端读到 `cardId:'__hyper'` 只是查不到定义、退回通用按钮（标签已是「空白 · X」这类可读文字），旧存档与旧房间快照里的空白实例原样能跑。「是空白 Hyper」这条属性读的是实例**当前**是否还是空白（`definitionId === '__hyper'`），不是那个要留到弃牌时还原身份的内部 `blank` 标记，免得作者拿它筛手牌时把已经变成成品 Hyper 的那张也算进去。

FB-053 给演出判别联合加了第五个变体 `{ type:'fieldEvent', actor:'', event, name, text, source? }`：场地事件在轮次开始**发动**的那一刻，一项弹一次窗（真人 2026-11-12 04:48 拍的口径：不做同回合并、不用横幅）。复验返工（同日 15:41）钉了两件事：① **弹窗排在该项效果结算之前**——`fields.ts` 主循环里那条带演出的 log 挪到每一项效果分支之前，客户端按事件顺序播演出，于是玩家先看清「这一轮发动了什么」，随后才见到掉血 / 回血 / 抽牌那些窗（事件与存档格式一字未动，只是事件流里的先后变了；神秘那条本来就在抽中时先弹，天然满足）。② **正文只写事件名**，不再拼「X 发动了」——`text` 直接取 `FIELD_LABELS[event]`，词条 `engine.field_event.popup` 随之从字典删掉（留着就是死 key），眉行「场地事件」`room.ui.field_event_eyebrow` 与来源行 FB-004 那份 `engineconv.1050`「场地事件「X」」都不动，日志那行 `enginegraph.11146` 也照旧。神秘抽中的那项仍改弹 `engine.field_event.mystery_popup`「神秘事件抽中「X」」并用 `mysteryPick` 让主循环对它只补日志、不再补第二个窗；中文名只取 `FIELD_LABELS` 一处，界面不另写一套。它是**公告级**演出：`presentationQueue` 给它与资源 / 抽牌 / 储备 / 弹窗提示同一档最低优先级（队列被裁剪时先牺牲它，掷骰与战斗结算那批照旧保留到最后），并加进 `blocksChoice` 的例外名单（弹窗期间玩家的待选择照样能点）。兼容口径与 `discard` / `reserve` / `notice` 三次完全一样：变体只加不改，事件与存档格式一字不动，旧客户端读到不认识的 `type` 只是不弹这个窗，四个版本号一律不动。

FB-047 复验返工（真人 2026-11-11 23:55：「重复卡片在选择加入房间时没有默认不勾选」）钉的是一条**判定基准**的不变量：分享面板上「这件已经有了吗」必须按**这份清单要写进的那个目标**现算内容哈希来比——加入本局房间就比房间内那份，加入我的工坊就比本机工坊库里那份；原先一律拿本机工坊库当基准，于是房里一字不差那份被当新作品默认勾上、房里已有而库里没有的那件连徽标都没有。判定收在 `src/shared/roomSharing.ts` 的 `sharePickFlags(existing, existingHash, incomingHash)`，返回三种结论：目标里没有（默认勾）、`same`（与目标里那份一字不差，默认不勾）、`revision`（同 ID 内容不同，默认不勾并写明会覆盖谁）；哈希还没现算出来时**不猜**，维持默认勾选。两处刻意的不对称：目标写进工坊而本机那份**原本可编辑**时，即使内容一字不差也仍按「会覆盖」报——接纳一律走 `readOnlyWorks`，会把可编辑性吃掉，不该被「内容相同」盖过去；本机那份**已是只读**时沿用 FB-042 复验过的口径，不标覆盖、照常默认勾。`same` 那份仍可手动勾上（想重发一份一模一样的要留出路），只是默认不勾，且引用闭包把它当「目标里已有」，不会因为别的作品引用它就强制勾选。协议、`Room.proposals`、消息面、服务端接纳与写库逻辑一字未动，只有房主端那份清单的默认值与徽标变了。

校验包括输入长度、结构深度、数值、节点类型与端口、引用、地图连通性、有效 WebP 尺寸与内容总量。图片不接受远程 URL、SVG 或 HTML。解释器不调用 eval、Function、JavaScript 代码生成器、网络或文件 API。

每个作品按键排序的规范 JSON 计算 SHA-256，图片也属于其哈希的一部分。浏览器在安全上下文中验证内容并在 IndexedDB 按哈希缓存。局域网 HTTP 等非安全上下文使用页面内存缓存。房主仅发送缺少的作品，状态快照不重复包含整个内容库。

卡文互链的统一语法 `[显示文字](kind:id)`，`kind` 取四种作品之一（`card` / `character` / `map` / `reserve`），由 `src/shared/contentLinks.ts` 解析与生成，链接片段统一为 `{ label, kind, id }`，`reserveLinks.ts` 保留旧储备名导出；`graphEffectText` 与 `effectTextParts` 把节点图与脚本里写死的定义常量（`$ref` 为 `cardDefinition` / `character` / `map` / `reserveDefinition`）输出成同一标记，`collectDefinitionReferences` 另收集作品字段里钉住的其他作品（角色的 `hyperId`，地图的 `wildIds` / `bossId` / `mineCardId` / `sporeCardIds`）。明细弹窗 `src/components/ContentDetails.tsx` 按 kind 从房间或库目录解析、渲染链接，支持跨四种作品的多级跳转与「返回上一项」，把引用汇总为「相关储备效果」与「关联作品」两区并标注每条是什么作品，角色与其 Hyper 卡在两个方向都互相列出。链接只是展示层标记，不改内容 schema、版本或结算；未识别的标记仍原样显示。

FB-068（真人 2026-11-13 02:47：「节点生成的效果文本」太长且重要性低于相关作品）只动这份展示层的**段落顺序与折叠**：明细的渲染顺序改成「基本信息 → 作者说明 → 相关储备效果 → 关联作品 → 节点生成的效果文本 → 查看效果节点」，最后两段都默认收起，各由一颗 `button.button secondary` + `aria-expanded` 的按钮展开（「展开 / 收起效果文本」两条新词条；「查看 / 收起效果节点」沿用现成那两条，两者可访问名不撞车），折叠状态是组件内 `useState`，`open()` 跳到另一件作品与「返回上一项」都把它重置回收起——这与「查看效果节点」原本的处理一致，好处是不需要存档、也不需要界面偏好，代价是翻回来时不记住上一次张着。**为什么不做成 `<details>`**：工坊「作品属性」页那行预览确实是 `<details>`（`.effect-text-preview summary`），但同一份明细弹窗里已经有一颗 `aria-expanded` 按钮，两种控件混在一个弹窗里会让读屏听到的结构不一致；折叠只作用于展示，`effectTextParts` / `graphEffectText` 与 FB-055 那两条兜底（没配变量写「（变量未选择）」、作品坏了不白屏）一字未改，只是默认不渲染进 DOM，所以两条 e2e 用例要先点展开再断言。

DEV-40 将地图编辑画布从对局棋盘拆到 `src/workshop/MapCanvas.tsx`。画布自行管理取景、命中、橡皮筋和整组移动预览，松手后由 `MapEditor.tsx` 提交一个草稿补丁。编辑器复用对局格子的类型和配色。撤销按操作记录所改字段及选区，打开效果页或地图沙盒时工作区保持挂载。历史应用前核对改动字段，避免盖掉从效果编辑器或其他入口写入的更新。

`src/shared/mapEditing.ts` 继续负责格子 ID、图内引用同步、出生席位和删格的草稿变换。工作区删格时使用保留缺口的策略，删格和清线都允许草稿暂时出现空出口。`content.ts` 的 `mapTopologyIssues` 与正式 `validateMap` 共用有向可达和出生点检查，编辑器还能把问题定位到格子或人数档。保存、导入、房间和沙盒仍使用原有 `MapDefinition`、作品包及完整校验。

地图可选字段 `titlePosition` 和 `placementBounds` 随作品保存和分享。标题由 `BoardTitle.tsx` 供地图预览和实际棋盘共用，`mapLayout.ts` 计算默认中心及取景范围。摆放边界约束格子中心，编辑器铺放和移动与内容校验使用相同的坐标范围。旧地图缺省为自动居中及原坐标范围，旧版读取新地图时会忽略这两个字段。

## 进程与边界

游戏包运行 Node.js 服务。本地 HTTP 服务只监听回环地址 24566，提供桌面网页、工坊文件和本机管理接口。创建房间时另外监听外部联机端口 24567，提供 `/join?room=房间码` 的访客网页、静态资源、WebSocket 和 `/health`。访客端口无本机文件或管理接口。网页邀请使用正式构建，开发服务器仅在本机提供 Vite 资源。

UI 使用 React、SVG、React Flow 和 ELK，依赖均随游戏包提供，没有字体或媒体 CDN。游戏的确定性 TypeScript 引擎不依赖 React、DOM、网络或系统时间，可在 Node 和浏览器测试台执行。

## 内容接口

`ContentPack` 包含格式标识、内容版本、名称与定义数组。定义包括卡片、角色、地图和储备。v2 的 `effectGraph` 是唯一创作来源，包含事件图、常驻图、子图、类型、变量、节点、连接及布局。`scripts` / `passiveEffect` 是可重建的执行缓存，房主保存和接纳内容时重新检查、编译，忽略客户端缓存。v1 导入根据脚本迁移，旧 workspace 不参与执行。

属性名的兼容升级集中在 `src/shared/legacyStats.ts`：闪避早期写作 `eva`，现统一为 `evd`；角色早期没有手牌上限 `handKeep`（回合结束可保留的张数，默认 3）与可用卡片次数 `cardUses`（回合内移动前可使用卡片的次数，默认 1，旧作品与旧存档缺字段均按默认结算；旧存档玩家的 `usedCard` 布尔在续局 `normalizeSavedResources` 时换算成 `cardsPlayed` 计数）。`validatePack` 在检查与编译前升级内容包、单个作品或作品列表，旧房间续局经 `src/shared/content.ts` 的 `upgradeStoredDefinition`，浏览器草稿读取时同样升级。升级只针对角色字段、常驻数值、脚本 `stat`、节点配置与「获取属性」连线端口这些固定位置，作者的变量名、结构字段名和作品 ID 保持原样，且只在保存时落地、不写回旧文件。FB-018 的卡组操作与 FB-020 的在手记录都新增可选字段而不升版本：卡片实例 `memory`（内部记录 / 手牌标记）是可选，缺省即无记录，旧存档与旧内容包原样通过校验；实例 `memory` 随玩家手牌进入 `PlayerView`（只发给拥有者，混淆时不下发），对局状态存房间时一并持久化，无需迁移。FB-020 的在手记录在复验第三轮改为「所有卡片订阅标准事件」模型：`effectRoots.event` 对所有作品为真，普通卡片的事件脚本由 `listeners()` 绑定卡片实例并以只读记录模式（`ctx.triggerRecord`）派发，`Hook`、内容 schema 与版本标识都未新增取值；早期预览版短暂引入的 `triggers` 字段与 `onHandXxx` 事件已废弃（从未随发布包分发），旧包导入时 zod 直接忽略未知字段。FB-025 的卡片专用选择弹窗同样只加可选面：`PendingChoice.options` 上的 `card` / `cardId` 都可选，pending 会随对局状态进 `rooms.json` 续局存档与 WS 消息，但两边都可缺省——旧客户端读到带这两个字段的选项只是不弹卡片弹窗、退回通用按钮列表，新客户端读没有它们的旧 pending 也走通用列表，所以存档 / 协议 / 内容 / 规则四个版本号都没上调，也不需要迁移。FB-027 第十波再加一个同口径的可选面 `cardZone`（来源区域代码 ownHand / otherHand / deck / discard / trap / banner / playing / definition，界面按 `src/shared/labels.ts` 的 `CARD_ZONE_LABELS` 渲染成「来源 · 卡组」这类标签；引擎只下发代码，措辞改动不动引擎）：旧客户端读不到它只是不显示来源标签，卡片弹窗照旧可用。同波次还加了 pending 级可选 `description`（触发这次选择的作品说明，卡片弹窗拿它当说明文字，空文本不下发）：旧客户端读不到就没有那一行，版本标识同样不动。FB-054 给角色的卡内储备走的是同一条口径：`CharacterDefinition.inlineReserves` 是与卡片同名的可选字段（同 16 项上限、同一条「作品 ID 全局唯一」判定、同一份 `reserveSchema` 内层校验），`CONTENT_VERSION` 与四个版本号一律不动，旧角色作品缺省即没有，旧包与旧存档原样通过校验；存档侧照 `storedCardSchema` 补了 `storedCharacterSchema`，内层那份旧 `scripts` 形状按 unknown 收下、再由 `upgradeStoredDefinition` 剔掉已废弃语句。「谁能授予」这条判定静态与运行时各一处（`validateScriptReferences` 的 `grantReserve` 分支与 `effectRunner` 的 `grantReserve`），两处都改走 `src/shared/inlineReserves.ts` 的 `supportsInlineReserves` / `inlineReservesOf` / `isOwnInlineReserve`，`findReserve` 也一并扫卡片与角色——以前散在十几个文件里的 `kind === 'card' ? … : []` 全部收进这一处，免得下次再加作品种类时漏掉一处。唯一的向下不兼容点写明白：旧版读到角色携带的这份储备会被 zod 剥掉字段，引用它的效果在旧版判「引用缺失」（卡片那一层旧版本来就认，只有角色这条是新面），所以带角色卡内储备的内容包只在新版之间流转。

FB-052 的空白 Hyper 卡是这套版本口径里的一个特例，值得单独写清：**它不是一件作品，而是一个引擎保留的卡片身份**。牌堆里的空白实例仍是 `{uid, definitionId:'__hyper', blank:true}`（实例形状一字未改），但 `__hyper` 现在对应一张**按视角现合成的定义**（`src/shared/blankHyper.ts` 的 `blankHyperDefinition` / `resolveCardDefinition`）：数值抄自「读它的那个席位」角色的 `hyperId` 那张真 Hyper 卡（类型 / 费用 / 等级 / 标签 / 效果都跟着走），名称、种类标签与说明换成空白那一份（`common.card_type.blank_hyper_*`），好让界面与成品卡分得开。这份合成定义**只存在于两处**——服务端按席位下发的视图目录（`getPlayerView` 往 `PlayerView.catalog.cards['__hyper']` 注入一份，卡片弹窗、明细、日志都从这份目录渲染）与效果结算现取（`resolveObject` 的 `cardDefinition` 分支、卡片实例的 `definition` / `tags` 属性、手牌筛选三处）；**不进 `GameState.catalog`、不进存档、不进房间内容、不进作品库与导出**，所以四个版本号与 `CONTENT_VERSION` 一律不动，也不需要迁移。视角角色的取法：界面按查看者自己的角色，结算按执行效果的玩家（`ctx.self`），野怪 / Boss 与观战这类没有自己角色的视角兜到本局第一个带 Hyper 卡的玩家角色——同一张公共牌堆里的空白卡因此在不同席位眼里数值可以不同，这是「公共牌堆不认主人」的必然结果。`__hyper` 以 `__` 开头，而作品 ID 的校验本来就禁止这个前缀（`validate.id_engine_reserved`），所以作者既造不出一件撞车的作品、也钉不死它（`validateScriptReferences` 按「卡片定义不存在」拦下，运行时 `addToDeck` 那条也报错），只能筛不能引用。旧的向下不兼容点一个没有：旧客户端读到 `cardId:'__hyper'` 只是查不到定义、退回通用按钮（标签已是「空白 · X」这类可读文字），旧存档与旧房间快照里的空白实例原样能跑。「是空白 Hyper」这条属性读的是实例**当前**是否还是空白（`definitionId === '__hyper'`），不是那个要留到弃牌时还原身份的内部 `blank` 标记，免得作者拿它筛手牌时把已经变成成品 Hyper 的那张也算进去。

FB-053 给演出判别联合加了第五个变体 `{ type:'fieldEvent', actor:'', event, name, text, source? }`：场地事件在轮次开始**发动**的那一刻，一项弹一次窗（真人 2026-11-12 04:48 拍的口径：不做同回合并、不用横幅）。复验返工（同日 15:41）钉了两件事：① **弹窗排在该项效果结算之前**——`fields.ts` 主循环里那条带演出的 log 挪到每一项效果分支之前，客户端按事件顺序播演出，于是玩家先看清「这一轮发动了什么」，随后才见到掉血 / 回血 / 抽牌那些窗（事件与存档格式一字未动，只是事件流里的先后变了；神秘那条本来就在抽中时先弹，天然满足）。② **正文只写事件名**，不再拼「X 发动了」——`text` 直接取 `FIELD_LABELS[event]`，词条 `engine.field_event.popup` 随之从字典删掉（留着就是死 key），眉行「场地事件」`room.ui.field_event_eyebrow` 与来源行 FB-004 那份 `engineconv.1050`「场地事件「X」」都不动，日志那行 `enginegraph.11146` 也照旧。神秘抽中的那项仍改弹 `engine.field_event.mystery_popup`「神秘事件抽中「X」」并用 `mysteryPick` 让主循环对它只补日志、不再补第二个窗；中文名只取 `FIELD_LABELS` 一处，界面不另写一套。它是**公告级**演出：`presentationQueue` 给它与资源 / 抽牌 / 储备 / 弹窗提示同一档最低优先级（队列被裁剪时先牺牲它，掷骰与战斗结算那批照旧保留到最后），并加进 `blocksChoice` 的例外名单（弹窗期间玩家的待选择照样能点）。兼容口径与 `discard` / `reserve` / `notice` 三次完全一样：变体只加不改，事件与存档格式一字不动，旧客户端读到不认识的 `type` 只是不弹这个窗，四个版本号一律不动。

FB-047 复验返工（真人 2026-11-11 23:55：「重复卡片在选择加入房间时没有默认不勾选」）钉的是一条**判定基准**的不变量：分享面板上「这件已经有了吗」必须按**这份清单要写进的那个目标**现算内容哈希来比——加入本局房间就比房间内那份，加入我的工坊就比本机工坊库里那份；原先一律拿本机工坊库当基准，于是房里一字不差那份被当新作品默认勾上、房里已有而库里没有的那件连徽标都没有。判定收在 `src/shared/roomSharing.ts` 的 `sharePickFlags(existing, existingHash, incomingHash)`，返回三种结论：目标里没有（默认勾）、`same`（与目标里那份一字不差，默认不勾）、`revision`（同 ID 内容不同，默认不勾并写明会覆盖谁）；哈希还没现算出来时**不猜**，维持默认勾选。两处刻意的不对称：目标写进工坊而本机那份**原本可编辑**时，即使内容一字不差也仍按「会覆盖」报——接纳一律走 `readOnlyWorks`，会把可编辑性吃掉，不该被「内容相同」盖过去；本机那份**已是只读**时沿用 FB-042 复验过的口径，不标覆盖、照常默认勾。`same` 那份仍可手动勾上（想重发一份一模一样的要留出路），只是默认不勾，且引用闭包把它当「目标里已有」，不会因为别的作品引用它就强制勾选。协议、`Room.proposals`、消息面、服务端接纳与写库逻辑一字未动，只有房主端那份清单的默认值与徽标变了。

校验包括输入长度、结构深度、数值、节点类型与端口、引用、地图连通性、有效 WebP 尺寸与内容总量。图片不接受远程 URL、SVG 或 HTML。解释器不调用 eval、Function、JavaScript 代码生成器、网络或文件 API。

每个作品按键排序的规范 JSON 计算 SHA-256，图片也属于其哈希的一部分。浏览器在安全上下文中验证内容并在 IndexedDB 按哈希缓存。局域网 HTTP 等非安全上下文使用页面内存缓存。房主仅发送缺少的作品，状态快照不重复包含整个内容库。

卡文互链的统一语法 `[显示文字](kind:id)`，`kind` 取四种作品之一（`card` / `character` / `map` / `reserve`），由 `src/shared/contentLinks.ts` 解析与生成，链接片段统一为 `{ label, kind, id }`，`reserveLinks.ts` 保留旧储备名导出；`graphEffectText` 与 `effectTextParts` 把节点图与脚本里写死的定义常量（`$ref` 为 `cardDefinition` / `character` / `map` / `reserveDefinition`）输出成同一标记，`collectDefinitionReferences` 另收集作品字段里钉住的其他作品（角色的 `hyperId`，地图的 `wildIds` / `bossId` / `mineCardId` / `sporeCardIds`）。明细弹窗 `src/components/ContentDetails.tsx` 按 kind 从房间或库目录解析、渲染链接，支持跨四种作品的多级跳转与「返回上一项」，把引用汇总为「相关储备效果」与「关联作品」两区并标注每条是什么作品，角色与其 Hyper 卡在两个方向都互相列出。链接只是展示层标记，不改内容 schema、版本或结算；未识别的标记仍原样显示。

FB-068（真人 2026-11-13 02:47：「节点生成的效果文本」太长且重要性低于相关作品）只动这份展示层的**段落顺序与折叠**：明细的渲染顺序改成「基本信息 → 作者说明 → 相关储备效果 → 关联作品 → 节点生成的效果文本 → 查看效果节点」，最后两段都默认收起，各由一颗 `button.button secondary` + `aria-expanded` 的按钮展开（「展开 / 收起效果文本」两条新词条；「查看 / 收起效果节点」沿用现成那两条，两者可访问名不撞车），折叠状态是组件内 `useState`，`open()` 跳到另一件作品与「返回上一项」都把它重置回收起——这与「查看效果节点」原本的处理一致，好处是不需要存档、也不需要界面偏好，代价是翻回来时不记住上一次张着。**为什么不做成 `<details>`**：工坊「作品属性」页那行预览确实是 `<details>`（`.effect-text-preview summary`），但同一份明细弹窗里已经有一颗 `aria-expanded` 按钮，两种控件混在一个弹窗里会让读屏听到的结构不一致；折叠只作用于展示，`effectTextParts` / `graphEffectText` 与 FB-055 那两条兜底（没配变量写「（变量未选择）」、作品坏了不白屏）一字未改，只是默认不渲染进 DOM，所以两条 e2e 用例要先点展开再断言。

 与保留名单导出成 `contentIdPattern` / `RESERVED_CONTENT_IDS`，作品 ID 与格子 ID 同一条判定。`renamePanelId` 的同步范围是**这张图自己**：`panels`（它自己的 ID 与所有指向它的 `exits`）、`spawns` 每一档、以及这张图的 `scripts` / `effectGraph` 里指向那格的两种写法（对象引用 `{ $ref:'panel', id }` 与文本常量 `{ op:'literal', value: 旧ID }`），返回改动处数给界面报「同步了 N 处」；**别的作品里钉死的格子不跟着改**（卡片效果里 `$ref:'panel'` 钉的是某张图的某格，跨作品改名对不上），这句写在词条 `workshop.map.id_hint` 与 CREATION 里，不当成隐藏行为。② **`removePanels` 补了两条原来没人管的连锁**：被删格子的上游出口抹完可能变成空数组，而 `content.ts` 要求每格出口至少一条——以前是界面留着空数组、保存时才发现，现在改指**离它最近的一格**（候选要排掉自己，否则第一版把格子接回了自己）并在提示里报补了几格，有向环被切断仍由作者用「连接路线」接回去、`validateMap` 照旧拦；出生点里有格子被删时那一席**留成空串**（`'4'`…`'8'` 每档长度恒等于人数，席位编号不串位），空串保存时判「N 人出生点无效」，界面提前用「还差 X 席」报出来——所以 `MapDefinition.spawns` 里出现空串只可能是**草稿态**，绝不会进存档。③ **镜头与框选是 `components/Board.tsx` 的新可选面，不是新行为**：`cameraTools`（自由镜头 + 画布上三颗按钮，`components/useBoardCamera.ts` 因此多了 `freeLook` / `zoomMin` 两个选项与 `setView` / `fitTo` 两个出口，对局那边一个都不传，所以跟随回合玩家那两段照旧、`viewBox` 从「有 `turn` 才动」变成「`turn` 或 `freeLook` 才动」）、`marquee` / `multiSelected` / `onMarqueeSelect` / `onPanelToggle`（空白处拖框多选、Shift 加选）、`spawnSeats`（按席位画席位色编号徽标）。两个实测坑写在这：按下时**落在格子上就不开始框选**（`closest('[data-panel]')` 先让给格子——出生点模式和连接模式下格子的按下不会自己截走事件，否则框选会把那一下的 click 吞掉，点选出生点与连线全都点不动）；浏览器在指针拖出可视区时会补一次 **`pointercancel`**，把它只当“取消”就会把这一趟白拖（e2e 从画布角落起拖当场复现过），所以 `onPointerCancel` 现在与 `onPointerUp` 走同一个结算函数。复验加要求（真人 2026-11-13 15:05：「在工具栏中添加按钮，用于切换框选和拖拽」）之后，「在空白处拖拽干什么」不再是写死的一套：`workshop/MapEditor.tsx` 手里多一份界面态 `canvasDrag: 'pan' | 'marquee'`，**默认 'pan'**（他挑的），只有 'marquee' 时才给 `Board` 传 `marquee`，关掉时那一下按下直接走 `useBoardCamera` 的平移那条路（`pointerDown` 记指针 → `pointerMove` 挪 `viewBox`），搬格子与「在图上点选出生点」都不受这两颗影响。跟着改了两处判定：`Board` 的 Shift 加选回滚保护改成看 `onPanelToggle` 在不在（原来是看 `marquee`，默认平移模式下 Shift 加选会被随后那一下 click 清成单选）；`onClickCapture` 的「拖过就别把这一下当点击」条件把 `cameraTools` 也算进去（平移结束在一格上方时不该顺手选中它）。四个版本号、`.ojpack` 结构、WS 消息面、存档格式与房间快照一字未动：改的都在工坊这侧的数据形状之内，旧地图读进来照旧能编辑。

FB-072（真人 2026-11-13 21:28：「增加不同格子之间的区分度…带移动的格子使用的图标与对应的非移动版本相同」）把格子的视觉收成一层：新增 `src/shared/panelVisuals.ts` 是 18 类格子的**填充、图标、箭头标记、图例顺序**唯一出处，衬环颜色不手填第二张表而是**从填充现推**（`panelStroke()`＝同色相、CIE L* 少 20；Lab ↔ sRGB 换算手写在这份里，无第三方依赖），`PANEL_STROKES` 由它 map 出来，所以改了填充不会忘改衬环。改前这份知识散在四处：`components/Board.tsx` 顶部两行写死的 `PANEL_COLORS` / `PANEL_SYMBOLS`（对局棋盘、概览页 `HomeShowcase`、工坊地图预览 `Workshop` 都读它）、`workshop/MapCanvas.tsx` 再从 `Board` 转 import 一遍、`components/Play.tsx` 那块「地图图例」又把其中六个色值**另写一遍硬码**且名称重复定义了六个词条——所以改色必然漂移。现在三处都读 `panelVisuals.ts`，图例那 18 行的名称走现成的 `common.panel.*`（那六个重复词条 `room.ui.jsx.40-45` 随之下线），六个色值的硬码删除。画法收在 `src/components/PanelGlyph.tsx`：主图标 +（仅那三对同名重复的）右侧两道箭头，系数全部按传入 `fontSize` 缩放（对局 22、工坊画布 19），所以两边不会一处改一处忘；箭头颜色走 CSS（`.panel-move-arrow`，对局在 `styles.css`、工坊在 `mapWorkspace.css` 各一档墨色），因为工坊那侧的图标墨色本来就是 CSS 给的。**「区分度」不靠肉眼验收**：判据（两两 CIE76 ΔE ≥ 15、点名三对 ≥ 20、填充 L* ≥ 55、衬环比填充暗 ≥ 15 且在纸面色上差 ≥ 25）钉在 `tests/panel-visuals.test.ts`，改任何一格颜色都要先过它——这条是把我原本只想「看着拉开」的判断变成可回归的口径。

FB-073（真人 2026-11-13 21:55：混乱时卡面写「增益卡·1级·0费用」）新增 `src/shared/hiddenCard.ts` 一处放那个保留 ID `__hidden` 与判定函数 `isHiddenCard()`：`engine/game.ts` 的 `getPlayerView`、`shared/presentationState.ts` 的 `projectPresentation`、`components/HandCard.tsx` 的暗牌卡面三处都读它（改前三处各写一遍硬码）。根因纯粹在显示层——遮罩是对的（`tests/advanced-rules.test.ts` 早就钉了「连卡主自己的卡片定义都要遮掉」），但 `GameHand.tsx` 顶上那张占位卡带着 `cardType: 'boost'` / `level: 1` / `cost: 0`，`HandCard.tsx` 的「类型 · 等级 · 费用」照写，读起来就像这张卡真是 0 费用 1 级增益卡；现在这行在暗牌下整个不渲染，卡面按暗牌处理（`.is-hidden-card`，与 FB-052 空白 Hyper 卡「压暗 + 虚线」同档）。仍是纯展示层：混乱的引擎规则、`FieldEvent` 枚举与四个版本号一字未动。

## 房间通信

游戏端通过 `/room` WebSocket 连接，网页访客通过与邀请网页同源的 `/guest-room` 连接。`hello` 包含协议版本、规则版本、构建哈希、昵称与可选席位凭证。房主创建房间需要本机独有凭证。访客席位凭证绑定访客入口，服务端只允许其加入、离开、同步目录、使用已有内容配置卡组和角色，以及发送对局操作。

房间消息包括创建/加入、配置角色与卡组、选择地图、按作品分享（`propose` / `proposeRespond` / `roomToWorkshop`）、准备和开始，另有 `watch`（不占席位加入观战）、`kick`（房主移出等待室席位或任意时刻的观众）、`timer`（房主设置思考限时秒数，0 关闭）与 `chat`（FB-029 的局内文字聊天）。游戏消息为 `PlayerCommand { id, choiceId, value }`。房主检查命令所属席位、待选择事项和合法选项，再将其转成游戏状态与事件。

FB-029：聊天走房间快照而不是对局事件——服务端把消息清洗成一行（折行压空格、掐 200 字），每会话 10 秒限 5 条，房间只留最近 60 条，随 `RoomView.chat` 下发给席位与观众（属公共信息，不泄露手牌），因此它不进对局事件流、不参与演出队列与存档版本，正在播放弹窗时也能发。处理位置在「本局内容已经固定」那道闸门之前，对局进行中同样能聊；`ClientMessage` 新增分支与 `RoomView` 新增可选字段都是向后兼容的扩展，四个版本号一律不动（旧客户端不发消息、忽略多余字段）。等待室真人席位的默认卡组也在这波改成空数组（FB-028，`validateDeck` 的 10 张硬校验与 CPU 补位的 `defaultDeck` 都没动）。

FB-047 把「整包分享」换成「按作品分享」，协议不留旧面（真人给的口径：游戏端不一致的玩家本来就进不了房）：`Room.submissions` 改成 `Room.proposals`（每项含 pack 快照、提交者席位与昵称、按项现算的内容哈希、状态），`RoomView.submissions` 改成 `RoomView.proposals`（附每项完整 definition，与房内既有内容同级可见）；`ClientMessage` 删 `submit` / `approve`，新增 `propose {pack, ids}`、`proposeRespond {proposalId, accept, target?, items?, adopt?, keepBothCopies?, adoptRoomAsCopies?}` 与 `roomToWorkshop {ids}`；`ServerMessage` 新增 `notice`（服务端把结果写成一行人话，客户端只弹提示条）。旧 `rooms.json` 里读到的 `submissions` 直接忽略并补齐 `proposals: []`。这套通道不碰 `.ojpack` 结构、`CONTENT_VERSION`、存档格式与另外三个版本号，并且只在未开局时开放——落在原来「本局内容已经固定」那道闸门上（`roomToWorkshop` 同样只在建房之后、开局之前）。

FB-041 修的是观战与席位端「切回前台补播」（FB-002 / FB-008）的一条时序不变量：`useSynchronizedPresentation` 在切走那一刻记下的「看到第几步」必须取 **`game`（本钩子按播放进度推进、也就是画面此刻停着的那份视图）**，不能取 `incoming`（服务端最新那条）。因为切走常常与一条新事件挤进同一次提交（真人快速切标签页、观战端刚收到包就切走、或弹窗还在播的时候就切走），用 `incoming` 记会把那条算成「已经看过」，切回来 `missed` 为空就直接 return，那一步演出永远不补。这个 effect 声明在把状态推向实值的两个 effect **之前**，所以同一次提交里读到的 `game` 正是用户此刻看到的画面——顺序是这条口径的一部分，挪动 effect 就会破。顺带被同一次修正覆盖到的另一条真缺陷：弹窗还在播的时候切走，旧写法会把已下发但还没演到的那几步一并标成已看过、从此跳过。事件与存档格式、四个版本号都没动；`presentation.spec.ts` 那条用例现在连敲四轮同样的竞态，单跑也钉得住（已用「换回旧写法立刻红」反证过）。

落点与校验：`target` 缺省即「加入本局房间」，走 `mergePack` 合进 `room.catalog`、按内容哈希增量下发给各席位（沿用 `content` 消息，访客侧不改），并把全部席位的 `ready` 归 false 逼人重新构筑；`target: "workshop"` 与 `roomToWorkshop` 只写房主本机的 `/api/library`，写入前先过 `readOnlyWorks`（即 FB-040 的 `readOnlyImport`）把每一项标成 `locked: true`，同时统计「覆盖了本机原本可编辑的作品」并在提示里点名。参与者不再写房主的库：入口按语义去掉，服务端也只在房主会话处理工坊写入（`/api/library` 本来就只认回环地址，房间端口对所有非 GET 一律 405）。提交与接纳都会跑一遍 `unavailableCardIds`：引用缺口直接拒绝并报「会成为损坏卡：…」，而不是等房主收进去之后才发现。

版本冲突的判定与解算集中在 `src/shared/roomSharing.ts`：`groupShareVersions` 按内容哈希给每件作品分组，哈希种类多于 1 才算撞车（一字不差的重复提交不算）；`resolveShareAdoption` 决定采用哪一版，落选的那版按真人要的「保留双方」走 `src/workshop/copyWorks.ts` 那份副本重映射——节点图引用、说明里的跳转链接、`grantReserve` / `giveCard`、角色 Hyper 卡、地图的 Boss / 野怪 / 布雷 / 孢子卡片都跟着改指到副本，所以两版能在同一局里同时成立。界面上的挑选面板复用 FB-042 那份 `src/workshop/ImportPicker.tsx`（新增 `conflicts` / `adopt` 两个可选面），因此排序、搜索、类型标签页与「勾选 / 取消勾选当前结果」的口径工坊和房间完全一致。

观战连接记在房间的 `spectators` 名单里，广播时其 `RoomView` 带 `spectator: true`、观战名单与席位在线状态；服务端按「不属于任何席位」的连接下发只读 `PlayerView`（看不到任何手牌与私有选项），因此观众不进席位、不参与 CPU 调度的等待判定。设置了思考限时时，房间快照对人的待操作选择附 `pendingTimer.deadline`；到点后该席位本回合剩余操作由服务端置为 CPU 代打（`log` 一条「超过思考时间」事件），回合指针移走即交还，席位刷新页面也不会被永久接管。

每个席位记住近期成功命令 ID，重复命令不再执行；旧 choiceId 失效。每次广播使用专属 `PlayerView`，不发送随机种子、牌堆顺序、其他人手牌、对方秘密战斗卡选择、脚本存储变量或其他人的卡组配置。视图里每位玩家和每个野怪的 `handKeep`、玩家的 `cardUses`（可用卡片次数）与当前属性 `combat`（生命上限与 ATK / DEF / EVD / REC）由服务端按角色属性、状态修正与常驻修正结算后下发，客户端不重复规则；演出快照里的这几类数值也按同一口径下发：引擎写事件时传入按单位实时结算的快照回调，战斗中的储备与常驻修正（如内置「攻击提升」）不再等到追上实时视图才归位，只有不传回调的旧调用方才退回「基础值加状态修正」近似。星星、生命与抽牌演出带可选的来源标签（作品名或场地/格子事件名），弹窗据此标注变化原因；同一份标签也会随事件下发给右侧对局日志逐条显示（FB-033，日志不再自己拼一套措辞）。FB-032 给演出投影加了 `notice` 变体（作者用「弹窗提示」节点指定的一次性文字），仍是判别联合的新分支：旧客户端读到不认识的类型只是不弹这个窗。FB-030 明确了一条客户端口径：回放视图为了不把实时选择挂到排队演出上，中间步会把 `pending` 保留成上一条，因此棋盘上「分叉线 / 未来路线 / 走过的路常驻」这类**由待操作选择驱动的叠加层只认实时快照里仍然挂起的那条选择**（`Board` 收 `live` 属性做比对），否则答完分叉之后，没被选中的路线会跟着后面的每一步移动一直显示。混乱期间连自己的卡片定义也会遮蔽。

FB-074（真人 2026-11-13 22:06：「战斗中，CPU玩家卡住不做选择，导致游戏无法继续」）修的是服务端 `RoomManager.tick()` 那道门控的**没有上限**，不是引擎。那段「所有在看的客户端都追平演出才代打」（FB-009 为了不让 CPU 代打被客户端自己的弹窗卡死而加）的判据是「连接 `presenting` 为真且 ack 的 `gameId` / `revision` / `seq` 不是当前」就不动——它没有出口，于是任何一台浏览器**永远追不上**都能把整桌 CPU 永远钉住：手机切后台被系统冻住、掉线但那一次 `close` 没到服务端（`seat.connected` 仍为真、`presented` 停在旧一步）、演出卡在某个弹窗上。现在按 pending 记一次等待起点（`Room.presentationHold`），超过 `presentationHoldMs`（默认 12 秒，`FORGE_PRESENTATION_HOLD_MS` 可覆盖）就不再等、CPU 照常行动，并在对局日志里写一行原因（只在越过那一刻写一次）。12 秒这个上限是拿两个现成数字卡的：远高于一次正常演出的追平耗时（秒级），又低于最短的思考限时 15 秒（FB-009），所以既不误伤「客户端正在播战斗演出」，也不会让一台浏览器把整桌钉死。那台客户端缓过来之后按 FB-008 的补播口径自己追上，演出不会丢。**没做的**：没有给「半开连接」加超时（`server/index.ts` 的 ws ping 心跳仍然只认 TCP 层），也不改「谁是观看者」的判定；FB-009 那条门控用例一字未改仍然绿，`tests/rooms.test.ts` 新增那条用 `FORGE_PRESENTATION_HOLD_MS=0` 造「一直 presenting 但 ack 停在旧一步」的局面，并把 `server/rooms.ts` 单独 stash 掉反证过它会红。

FB-078（真人 2026-11-13 22:15：移动日志太碎）加了两处**可选**字段，都是加法而非改动，所以 `APP_VERSION` / `PROTOCOL_VERSION` / `CONTENT_VERSION` / `RULE_VERSION` 与存档格式、`.ojpack`、WS 消息面结构一字未动：`GameEvent.logHidden`（这条事件照旧随快照下发，只是不进对局日志——`components/MatchLog.tsx` 按它过滤，汇总条数也按过滤后的算）与 `GameState.movementRunSteps`（这一次移动实际走了几步，掷骰时清零、`helpers.moveUnit` 每走一格加一，`game.ts` 的 `land` 用它写一条汇总，`endTurn` 兜底补被击倒那类，取用即清零所以不重不漏）。为什么要留着这些事件而不是不发：`components/Board.tsx` 的镜头跟随（FB-006）、走过的轨迹常驻与分叉预览（FB-016）、路线叠加层（FB-030）都按步读它们——**「不进日志」和「不发事件」是两件事**，这一条也写在 FB-074 那条的同一处语境里。传送不参与汇总（它是一次突变、自己一条日志），所以中途被传走时那条汇总写的是传送之前的落点。

FB-079（真人 2026-11-13 22:17）「游戏节奏（无 / 快 / 慢）」整条留在客户端，服务端与引擎不参与：`src/client/presentationPace.ts` 是档位、倍数（`SLOW_PACE_MULTIPLIER = 1.5`）、站点数据读写（新键 `forge-presentation-pace`，并迁旧键 `forge-motion-preference` 的 reduced / full 与更早的布尔键 `forge-reduced-motion`）的唯一出处；`components/presentationQueue.ts` 的 `presentationDuration(event, reduced, paceScale)` 只把**弹窗停留**乘这个倍数，棋盘上走格子那段（`type === 'move'`）不乘——那是移动演出，放大它只会让人觉得棋盘变卡。没选过之前跟着系统 `prefers-reduced-motion` 落档，选过一次就固定，这与 FB-035 那套配色「手动档写站点数据、跟随系统才重新跟」是同一条口径。e2e 里 12 处按「减少动画」定位的旧写法（`role=switch` + `check()` / `toBeChecked()`）相应改成按可访问名点按钮（「游戏节奏：无 / 快 / 慢」，每颗的无障碍名带组名所以定位唯一）与断 `aria-pressed`。

## 效果事务

效果在复制的状态上执行。遇到玩家选择时，保存激活入口和已经给出的答案，原状态保持未提交。回答后从相同随机状态重放，完成后统一提交。这个表示可以直接 JSON 存档，不依赖不能序列化的 JavaScript generator。

事件触发、循环和表达式共享预算；连续引擎事件也累计步数。暂停等待不会重置实际执行路径的预算。运行故障回滚到激活前，再隔离出错作品，保留结构化来源和图、节点、端口与调用路径。

FB-056 定了这几条判定基准，写在这里防止将来又出现「一处判、一处显示、另一处再算一遍」：

- **出卡资格与实际扣星只有一个来源**。「使用卡片限制」与「使用费用修正」两条常驻规则由 `engine/helpers.ts` 的 `cardPassiveRules(s, playerId)` 收集，判定、合并与措辞全在 `src/shared/cardUseRules.ts`（`cardUseRestriction` / `effectiveCardCost` / `cardUseFilterSummary`）；`game.ts` 的出卡候选 `usableCards`、实际扣星 `activation.cost`、CPU 挑卡性价比、以及随 `PlayerView` 下发给界面的 `cardCosts` / `cardBlocked` 四者都调它。任何一处自己再读一遍 `def.cost` 或自己判一次条件，就会出现「列表里有这张、点下去才发现扣不起星」这种真人看得见的裂缝。
- **常驻来源的遍历只有一份**。`helpers.ts` 的 `passiveSources(s, recipient)`（角色 → 在场真人手里那张 GIFT → 参战野怪 / Boss → 横幅 → 储备效果层，顺序固定）同时服务「常驻属性修正」与 FB-056 这两条新规则；「以最后结算到的一个为准」这类顺序语义只此一处，加新常驻规则时扩 `effects.ts` 的收集通道（`passive.rules`）并复用这份遍历，别新开第二条。
- **空条件的语义钉在判定层，界面只转述**。`cardMatchesUseFilter` 对「一个条件都没填」一律答不命中，于是「只能」＋空条件＝命中集为空（一张都不能用）、「不能」＋空条件＝谁都没被排除（等于没这条），调用处不再各写一份 `if (empty)`；工坊属性页那句提示也调 `cardUseFilterIsEmpty`，保证作者看到的与引擎判的是同一个判据。
- **常驻查询仍是只读**。`evaluatePassiveCardRules` 与 `evaluatePassiveModifier` 同一套：跑图只是为了收集，任何一步出错都当「这份作品这次没贡献规则」，不把整局带崩；这类语句被放进事件图 / 子图由 `validateEffectPlacement` 在编译期拒掉（`engine.error_card_rule_only_passive`）。
- **常驻规则里的数值输入按作者写的原值参与，不在中途取整**（a86ee61 返工补，5a55536c22ec3f61）。引擎通用的 `numeric()` / `helpers.bounded()` 一律 `Math.trunc`，那是给星级、伤害、骰子这类**结算数值**定的口径；把它套到「费用修正的倍率」上就会把 0.33333 压成 0，任何倍率都成了「乘 0」、费用直接归 0。所以 `adjustCardCost` 自己读金额：只判有限、只限幅到 ±1000，取整交给判定层最后一步。
- 取整只在 `effectiveCardCost` 末尾做一次，之前先把 1e-9 内的浮点表示误差吸附到最近整数（先加 1、再乘 0.1、再乘 10 会得到 0.9999999999999999，照直取整白少一星）；吸附只吃表示误差，不吃真差额——0.33333 乘在费用 3 上是 0.99999，按口径仍是 0 星。要不要改成四舍五入或「倍率不为 0 时至少保留 1 星」是产品口径，仍由真人定（FB-056 台账 11-12 15:29 那条打回的处理记录里挂着）。
- 这类修正**不写对局日志**：它改的是「这张卡现在值几星」这个查询结果，本身不产生事件，规则每次被读都刷一行会把日志刷满。要让人看懂结果，靠手牌卡面上的费用数字、悬停里的原价与来源，以及工坊属性页那句合并说明（`graph.hint.card_cost_merge`）。

FB-057 定了「公开列表」的可见性与兼容口径，核心是一条：等待只有一个主人，看见的人多，但能改状态的只有那一个。

- **谁能提交只有一处判定**。`PendingChoice.publicView` 只决定「这份等待的选项要不要发给别人」（`getPlayerView` 里那一句），能不能提交仍然只有 `applyCommand` 开头那句 `choice.actor !== actor` 校验；不要为了观众再开第二条通道，否则「谁能改状态」就会散成两处。
- **观众那份窗口是 pending 的派生物**，不是独立状态：`Play.tsx` 在「有 pending、标了公开、actor 不是我」时渲染一份只读窗口，所以选择者一提交、pending 一消失，所有人的那份同时收掉——不需要「通知别人关窗」这种额外消息，也不会出现某一边的窗口关不掉。它是非模态浮层（不走 `showModal`），因为观众可能正在走自己的回合，等待不能挡住他的操作（`blocksChoice` 同一条思路）。
- **没指定选择者时不产生等待**（否则就是挂起一个没人提交的答案）：`choosePublic` 直接给「存入变量」写空值并继续执行，那份列表改由演出判别联合里的 `publicList` 变体全员弹一次，按公告级处理（优先级与 `notice` / `fieldEvent` 同一档、不进 `blocksChoice`、不参与思考限时与 CPU 代打）。停留时长是界面侧的纯显示口径（`presentationQueue.presentationDuration`），真人 2026-11-12 16:34 复验打回「自动关闭有点快」之后从「上限 4 秒」放大到「基准 4 秒、每多一项再加 1.2 秒、上限 12 秒」；它不进协议也不进存档，改的只有这一处算法。
- **兼容一律靠「可选面 + 未知即忽略」**：旧客户端读到带 `publicView` 的 pending 会当没这个字段，观众看不到选项、选择者照旧提交，行为等于今天；读到不认识的 `publicList` 只是不弹这个窗。四个版本号（RULE / PROTOCOL / CONTENT / APP）、`.ojpack`、房间快照与存档格式都不动，与 FB-032 / FB-053 同一条口径。

FB-058 定了常驻「属性固定」的结算位置，它和「常驻属性修正」只差这一步，写在这里防止将来又出现「两条都改了、读数却说不清是谁赢」：

- **固定只改写 `stat()` 里的那一笔修正，不新增第二条读数通道**。`helpers.stat()` 仍是攻防躲 / 恢复 / 移动 / 手牌上限 / 可用卡片次数这些读数的唯一出口：FB-058 把「这笔修正」换算成「固定值 − 基础值」，于是下面各条既有的上下限与写法（生命上限 / 恢复至少 1、手牌上限至少留一张、可用卡片次数 0..64、攻防躲 −100 万..9、旧作品缺字段按默认值）**一条都不用改**，固定不会绕过它们造出界外数值。当初先试的是「加一个提前 return 把合计顶掉」，那会把上下限复制成两份、还会漏掉 `move` 这种「合计本身就是结果」的属性——现在这个写法经实测在固定值写 0、写 500、写 999 这些边角上都落在既有边界内。
- **没钉这条属性时必须答 `undefined`，不能交回合计**。`shared/statFixes.ts` 的 `pinnedStatValue` 用 `undefined` 表达「没有固定」；第一版让它「没固定就返回传进来的合计」，结果每个属性都被当成钉住（手牌上限 3 被算成 `3 + (0 − 3)`＝1、恢复 5 变 1），单测 `tests/stat-fixes.test.ts` 第一条里那句 `pinnedStatValue({}, 'atk') === undefined` 就是钉这个区别的。
- **收集是第三条只读通道，遍历仍是 `passiveSources` 那一份**。`effects.ts` 的 `evaluatePassiveStatFixes` 与 `evaluatePassiveModifier` / `evaluatePassiveCardRules` 同一套（`stat: 'statFixes'`、累加器 `passive.fixes`），图里任何一步出错都只当「这份作品这次没贡献固定」，不把整局带崩；顺序语义「同一个属性以最晚结算到的为准」沿用 FB-021 骰子点数限定那条：同一条来源里后写的语句覆盖前写的，多个来源之间按 `passiveSources` 的固定遍历顺序（手牌顺序）后者覆盖前者。
- **可固定的属性只有那七项，骰子三项不参与**。清单只在 `shared/statFixes.ts` 的 `FIXABLE_STATS` 写一次，zod（`content.ts`）、编译期检查（`compiler.ts`）、属性页下拉（`graph/configuration.ts`）与引擎结算都读它。骰子的数量 / 倍率 / 点数各有 FB-021 定的合并口径（累加、相乘、点数限定以最后为准），不走进属性读数，硬套「固定」会和那套打架；要限定骰子点数仍用「限制骰子点数」。
- **只读查询与防递归同一条口径**：常驻修正与固定都只在 `includePassive` 时参与，常驻图里的属性查询走 `stat(..., false)`（`graphObjects.objectProperty`），所以作者可以在常驻图里读「固定之前」的攻击值来算固定数，不会自我递归——与 `aiEffects.ts` 说明书里那句「常驻查询读取的是修正前的属性」是同一件事。
- **兼容仍然只有「未知即忽略」**：新增一条语句 op 与一个 config 字段，四个版本号、存档格式、`.ojpack` 与房间快照不动；旧客户端读不懂 `fixStat` 就是这份作品不生效，新客户端读旧作品因为没有固定值而行为一字不变。界面侧不加新文案：侧栏与战斗窗口那份属性是服务端 `stat()` / `combatDisplay` 下发的，钉住之后显示的自然就是那个固定值。

2026-11-13 第三十波（FB-061 … FB-067，真人 11-12 22:49 – 11-13 01:26 连提七条）新定的几条基准：

- **手牌里的卡片订阅标准事件时，「在哪个区域」是判据的一部分**（FB-062）。`effects.ts` 的 `listeners()` 里，手牌那一条循环是唯一带 `cardInstanceId` 的调用点，于是「是不是从手上挂上来的」不用新加字段就能判。口径：手牌里的 BANNER 只允许 `onPlay`（出牌那一刻这张卡还在手里，所以使用照样生效），其余标准事件要等它进了 `s.banners` 才算——已放置那份本来就是同一函数里遍历 `s.banners` 的另一个调用点，「插上地图才开始响应」是同一条遍历天然达成。GIFT 保持在手全功率（FB-020 第六波定的既有口径，本波不动），普通卡片与陷阱在手仍是 `isRecordOnlyCard` 那套只读记录；BANNER 的**常驻**修正本来就只认已放置那份（`helpers.passiveSources` 只有 `s.banners` 那一条循环有 banner），所以这条只收紧了事件侧。
- **卡组刷新只有一个函数、只在卡组见底那一刻做**（FB-064），并且**洗回来的实例一律剥掉随行记录**（FB-063）。以前「卡组空了下次抽牌才洗回来」是写在 `helpers.drawCards` 循环里的一句内联判断，所以卡组会一直挂着 0 张；现在是 `helpers.refreshDeck(s)` 这一处，抽牌、「卡组 → 手牌」「卡组 → 弃牌堆」这些会让卡组见底的动作都在自己那一步之后调它一次（「加入卡组」自带补牌，所以不叫它）。抽牌路径把演出与日志攒到最后：状态上的卡组当场换好（后面的 `onDraw` / `onTake` 钩子读到的就是新卡组），但日志按「先获得 N 张卡片、再补一行『卡组被重新洗切』」的顺序写，读起来才对得上。重置的落点在同一个函数里：只删 `CardInstance.memory`（作者的「卡片记录」变量与界面要显示的 `__marker` 都在这一份里），身份字段 `uid` / `definitionId` / `blank` / `generated` / `originId` 保留，所以仍是同一张卡；进弃牌堆不清、用「加入卡组」把弃牌堆某张搬回去也不清（真人 11-13 拍的「只限刷新那一次」）。
- **引擎自带的合成内容按 ID 现合成，不进 catalog**（FB-066，与 FB-052 空白 Hyper 同一条口径）。`shared/statTuning.ts` 按 `__tune:<属性>:<up|down>:<单位>` 现合成一份 `ReserveDefinition`，`engine/reserves.ts` 的 `findReserve()` 第一个查它，于是面板那一行、明细弹窗、日志、到期递减、`consumeReserveInstance` 全都无需改动就能读到名字；它不在 `catalog` 任何一格里，所以作品库、`.ojpack` 导出、「查找作品 ID」与节点常量下拉都看不见，内容校验的 `id` 规则（禁 `__` 开头）也让作者钉不住引用。读数侧同样不复用第二条通道：合成定义的 `passive` 写该属性 ±1、储备实例的**层数**就是调整量，现成的 `passiveSources` + `passiveModifier` 的 `total + layers * value` 直接算进去，多条同类合并走 `grantReserve` 里 `stacking: 'stack'` 那段（层数相加、`remaining` 取最新一次）。要不要弹储备窗由 `skipsReservePopup(definitionId)` 这一处判（获得 / 结束 / 消耗 / 到期四条路径同一个开关），作者自制的储备照旧弹 FB-022 那种窗。
- **「限时属性调整」是执行语句，不进常驻白名单**（`effectRoots.passiveOps` 没列它），也不新开属性读数：可改的属性沿用 `FIXABLE_STATS` 那七项（`graph/configuration.ts` 的下拉、`compiler.ts` 的编译期检查与 zod 都读同一份），计时沿用 `DurationUnit` 三档，永久是持续时间那一路的 `Infinity`——与 `grantReserve` 完全同一种写法。
- **手牌上限从「调整属性」里删干净，不留兼容分支**（FB-061）：zod 枚举、类型联合、属性页下拉、编译期检查、引擎结算分支、生成文本那句「（上限）」措辞与 AI 说明书六处一起改。引擎那条 `change` 分支现在对认不出的属性**抛错**（`engine.plain_62`），不再落进「否则就算胜利数」的兜底——旧存档里真残留这一项时报错可见，不会悄悄加错属性。
- **文本拼接是算法表里又一个 operator，不是一档并行模式**（FB-067，真人 11-13 02:0x 当面改的口径）：`binary` 的 operator 枚举多一个 `'concat'`，两个输入端口沿用 `==` / `!=` / `contains` 那套 `t.any`，输出 `t.text`；求值走 `shared/effectValues.ts` 的 `displayValue()`（界面怎么显示就怎么拼，对象引用取 ID），所以拼出来的串与玩家在卡面、日志上看到的一致。`+` 的语义没动：仍只吃数值，文本进去照旧报「需要有限数值」——同一个符号在数值与文本之间摇摆会让作者从节点上看不出这次输出什么类型。数据面只加一个枚举值，不带新字段，四个版本号与存档格式不动。
- **演出时长是一处纯显示口径**（FB-065）：`components/presentationQueue.ts` 的 `presentationDuration()` 把 `draw` / `discard` / `reserve` 与 `resource` / `turn` 并成同一档 800ms，配套的牌背动画在 `game-presentation.css` 里同步压到 600ms + 180ms 延迟（`.cue-card-back` / `.cue-discard-back`，与 `.cue-resource` 同款），保证动画在这段生命周期内走完。优先级、`blocksChoice` 名单与 `notice` / `publicList` 那两档单独阅读时长都没动；`tests/presentation.test.ts` 有一条用例顺手读 CSS 源文比对这两处，防止以后一边改了另一边忘。
- **棋盘上的旗帜标记与格子明细那份清单同源**（FB-069，真人 11-13 10:30：「banner 卡只显示为一个旗帜图标且位于格子右下角外部，辨识度比较低且不能确认」）。画法与确认方式都由真人当面选定：画法甲＝格子外圈描席位色 + 小旗画进格子内部右下角一带；确认只做「长按格子 → 格子明细里那份清单」，旗子本身不做成可点控件、也不加侧栏「场上旗帜」总览。读数据的地方收敛成 `shared/bannerStatus.ts` 的 `bannersOnPanel(view, panelId)` 一处：`components/Board.tsx` 只取 `count` 与 `color`（外圈与旗面的颜色＝**第一面旗**那个人的席位色 `SEAT_COLORS[seat]`，查不到插旗人就退回原来那颗旗的绿），`components/Play.tsx` 把它给的 `works` 交给 `inspectPanel()`，明细里那节「插在这格上的旗帜」渲染的就是同一份 `works`——棋盘上的张数与明细里的条数不会各说一套。`BannerView` 是结构上最小的那份视角，按席位下发的 `PlayerView` 与逐帧回放的 `PresentationSnapshot` 都满足，所以排队演出没追平时标记也跟着那一帧走，不会提前透露后面的落点。这一节排在格子明细的基本信息之后、那张地图的「作者说明」之前（读这份明细的人是带着「这格上挂着什么」上来的），并且只在**进来那一格**显示：从清单跳到那张卡的明细之后就不再出现，「返回上一项」回来时照旧在。**仍是纯展示**：`PlayerView.banners` 本来就带着 `card` / `owner` / `panel`（`getPlayerView` 只把隐藏起来的陷阱收成只剩格子 ID，旗帜不是隐藏信息、迷雾也不遮蔽它），四个版本号、存档格式、WS 消息面与规则一字未动。颜色也不分主题（`theme-dark.css` 里没有这里的覆盖规则）：格子本体在两套主题下都填浅色（`PANEL_COLORS` 没被覆盖），所以「半透明白垫圆 + 深描边的席位色旗」两边都读得清，与 FB-051 那颗 ×2「与深色模式无关」同一条口味。同一格同时挂着 ×2（FB-051 钉死在右下角 x=10 / y=12）或有第二面旗要标数字时，旗子按 `bannerCompact` 收小一档并往上让一行，不与那颗 ×2 叠；FB-031 的橙色候选环、选中描边、warpNode 编号、陷阱 ▲、炸弹 ●、拾取 ◆ 与棋子（画在格子上方 y−26）都不动，外圈那一圈（38×38、rx=12）走在候选虚线环（r=23）里面一格。

## 文本拼装层

可见文本（除纯数字与作者内容）的目标是全部来自 `src/shared/text/` 的词条字典：`entries.ts` 把按域拆分的
字典文件合并成一份并拒绝重复 key，`core.ts` 的 `t()` 查表并填占位符，`textRaw()` 只取原文供按段
拼装。调用方向是单向的——界面组件、引擎运行时、服务端都只 import 词条层，词条层不依赖它们；
`shared/effectText.ts` 这类拼装器把词条与作品数据拼成界面要显示的整句，服务端事件
（`GameEvent.text` / `presentation` / `rooms.json` 的形状）因此一字不动。`check:text` 是这条边界的
守门人：逻辑侧不许残留未登记的写死中文，字典不许有死 key，代码不许引用不存在的 key。
`core.ts` 另外导出 `tp()`：JSX 把 `null` / `undefined` / 布尔渲染成空，而 `t()` 对它们是当场抛错，
所以从界面表达式搬进参数位的值一律先过 `tp()`，别让一句可选字段没值把整棵子树崩成空白页。
**当前达成范围**：2026-11-11 一天之内两层都结掉了——`check:text` 那套「引号字符串」口径清零
（残留全是已登记豁免：作者内容与两份喂给模型的 AI 提示词），它数不到的 **JSX 裸正文**也全部搬完
（共 362 处：先「纯文字」299 处，再「正文 + 表达式」61 处、`&nbsp;` 与徽标那 2 处手工；
`.cache/jsx-left.mjs` 现在粗测 0 处）。字典 2729 条 / 17 个域文件，其中 325 条是批量搬运留下的
序号名（`room.ui.jsx.N` / `*.jsxp.N`），等 `tools/texts/` 那张表按屏幕位置改成语义名。
同日给闸门补了三处它以前看不见的洞：别名 `tx(` / `textRaw(` 的引用不查（于是 `tx('room.ui.s311')`
这种从来没进过字典的 key 一路漏网，走到那条错误分支就抛「词条缺失或为空」）；统计引用时没剥掉字典
自己的定义行，导致「死 key」那一项永远是 0（剥掉后现出 3 条，已删）；以及 JSX 正文里的 `http://…`
会被当行注释起点。现扫与批注用的管理工具在 `tools/texts/`（与 `tools/feedback/` 同性质，
不进构建、不进包、不进 `build-id` 哈希）。
细则与命令见 [项目进度与交接](DEVELOPMENT.md) 的「文本词条层」。

FB-055 结的是这条链上最后一个没兜住的洞：图里「读取变量 / 写入变量」没选变量、或所选变量已被删时，`src/shared/graph/registry.ts` 的 `nodeDefinition` 是**用抛错表达**「还没配好」的（节点图那侧靠 `workshop/nodePresentation.ts` 与 `shared/graph/configuration.ts` 两层 try/catch 把它显示成节点上一行提示），而界面那行「节点生成的效果文本」走 `shared/effectText.ts` → `shared/graph/text.ts` → `nodeDefinition`，原先一处没兜——React 19 对渲染期未捕获的错误会卸载整棵树，于是「作品属性」标签页一点就整页空白，刷新后再点自动保存的 IndexedDB 草稿还是空白（草稿就是那份图）。现在 `graphEffectText` 统一走 `fallbackNodeDefinition`（取不到就用 `nodeDefinitions` 里同 `type` 的基线定义，名字退回类型名），变量没配好那一行直接写成新词条 `effect.text.variable_unselected`「（变量未选择）」。要分清两件事：**效果文本只是预览，不是校验**——`compileEffectGraph` 的诊断照旧报「请选择变量」，服务端保存照旧用 `requireCompiledGraph` 拒收，所以这种图进不了作品库、只能活在草稿里，本波没有放宽任何校验。另一条兜底是应用根的 `src/ErrorBoundary.tsx`（`main.tsx` 与 `guest.tsx` 各包一层）：它只兜显示，给一句人话、错误原文与「退回概览 / 重新载入本页」两个出口，控制台仍留完整堆栈；数据、存档与保存路径都不经过它。同一个道理也解释了词条层为什么对 `null` / `undefined` 当场抛错——一句没值的可选字段就足以把一屏变成空白页。

## 存档与测试

每次成功房间/游戏操作后，将房间与席位凭证写入临时文件，再原子替换存档。服务重启后标记所有真人离线，等待房主连接后恢复调度。WebSocket 每五秒检查心跳，失去连接后 CPU 执行相同合法命令。

本机「清空已保存房间」调用 `DELETE /api/rooms`（带本机管理凭证，不参与 WebSocket 协议版本），`RoomManager.clearRooms` 按浏览器记住的席位凭证找到并删除对应房间，未结束的对局一并中止。凭证只解析出它自己的房间，因此其他浏览器记住的房间保留；同房间的其他席位只失去房间归属并收到关闭提示，其凭证仍归各自浏览器使用。被清空的那份凭证随之从存档中删除，避免房间与席位只增不减。

Vitest 覆盖完整 CPU 对局、随机复现、规则边界、脚本故障、内容限制、房主权限、增量同步和重启恢复。Playwright 验证真实浏览器中的创作测试保存、双玩家同步开局重连、小屏地图编辑及无外部资源请求。测试和正式数据目录分离。

FB-070（真人 2026-11-13 12:12：「CPU 似乎总是选择同一个角色并且基本会将目标设为第一个玩家」）改的两处都在引擎，**随机一律走引擎自己的种子流，不开 `Math.random`**：① `createGame` 补位 CPU 的角色由新的 `cpuCharacterRoster()` 给出（按对局种子洗牌、优先避开真人席位已占用的玩家角色，不够用再洗一遍循环发，内置目录只有一个玩家角色时退化回原样），它用的是**独立的 rng 对象**（`{ rng: seed >>> 0 }`）而不是 `s.rng`，所以同一局面的洗牌、抽牌、落脚点与改动前逐点一致——`tests/engine.test.ts` 有一条专门钉这件事（三玩家角色的目录与单角色目录跑同一种子，牌堆顺序、落脚点、手牌都必须一字不差）；② `cpuCommand` 里「打谁」从写死候选第二项改成**在满足应战条件的对手里按血量加权随机**（权重 `1/(hp+1)`，一个都不满足仍 pass），分叉路线与虫洞目的地这类没有好坏信号的候选改成**均匀随机**（虫洞的第一项是「不传送」，所以以前 CPU 从来不钻虫洞），挑卡、弃牌、Norma、防御方式那几套判断一字未动（真人挑的是「更随机」，不是「纯随机」）。代价是 `cpuCommand` 从纯读变成会消耗一次 `s.rng`：服务端 tick 里它只在真要出招、且所有在看的客户端都追平演出之后才被调用（`server/rooms.ts` 那段 `pendingPresentation` 门控在前），所以随机流不会因代打轮空而漂移；「同一局面重放必得同一选择」仍成立，原来那条 `replays identical commands with identical random outcomes` 用例改成两边各自问一次策略、**先断言两份命令逐字相同**再各自应用，比只比最终局面更严。

## 节点语言

`src/shared/graph` 不依赖 React。`registry.ts` 定义对象属性、节点端口和编辑帮助；`compiler.ts` 检查类型、执行区域、支配关系、递归、输出路径、持久变量及常驻限制。`editing.ts` 负责提取子图、复制标识与连线时的类型适配器自动插入（可选输出接必填输入插入「取出可选值」，数值接有限数值输入插入「数值转换为有限数」），`migration.ts` 保留旧脚本顺序、随机求值位置、循环检查与共享变量。

`src/engine/graphRuntime.ts` 按结构化区域执行图。操作结果在本次执行中共享，纯计算在单个消费者的输入求值期间缓存；下一个操作重新查询状态。while 的条件执行区每次检查都执行。随机、选择、状态修改必须在执行路径中；纯子图与常驻图受只读限制。计算、集合访问和调用纳入 10,000 步预算。

对象保存为类型与稳定 ID，查询时重新解析。单位、玩家与野怪统合为一套端口兼容与属性目录：三种引用互相接入不再触发类型错误，不适用的属性读为空值，类型差异由 isPlayer / isWild / boss 属性标记；只接受玩家的游戏操作仍按 ID 找不到玩家而在运行时报错。事件数字是触发快照，对象属性来自当前状态。实例失效后返回可选值；事件与战斗引用禁止进入跨事件存储。结构采用值复制语义。作品存储按作品与拥有者隔离，储备内存按实例隔离。

迁移后的完整旧图编译回原有结构化语句，以保持随机序列、事件顺序、等待选择与旧预算一致。新图和混合图使用图执行器，仍复用原有规则操作和效果事务。已保存房间保留冻结目录，继续使用旧解释路径；另存到工坊才升级。

已废弃的旧语句（`activate` / `status` / `effectRemaining` / `clearEffects`）由 `src/shared/content.ts` 的 `stripLegacyEffects` 在载入时移除，只保留还能结算的部分——旧内置「攻击提升」（修订 2）唯一的 `status` 语句就此被清空，成了一张没有效果的卡。`server/rooms.ts` 用规范哈希识别未编辑过的内置作品副本（当年发布的原始写法与迁移过的图副本都记录在文件内哈希表与 `src/shared/legacySeedHashes.ts`），载入内容库以及已保存房间的冻结目录时都替换为当前内置版本；按哈希判定，用户编辑过的副本与导入的同名作品不会被覆盖。

首次持久化迁移结果前保存 `library.json.pre-nodes.bak`。转换失败作品保留原始数据，并通过 `migrationIssues` 提供修复信息。浏览器草稿存入单独 IndexedDB，不覆盖最后有效版本；草稿不能直接进入对局或导出。React Flow 的坐标、视口、注释与折叠变化不会触发语义重编译。ELK 只在用户请求时布局。

