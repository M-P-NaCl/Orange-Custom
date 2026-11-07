# 项目进度与交接

Orange Custom 是以玩家自制内容为核心的浏览器联机桌游。当前目标是让玩家在工坊制作内容、通过房间共享，并在对局中稳定运行。普通对战以 [本项目规则](RULES.md) 为验收依据，实时小游戏不在当前范围内。

## 当前基线

核验于 **2026-11-07**，环境为 Windows、PowerShell、Node.js 24.19.0。

| 层次 | 核验结果 |
| --- | --- |
| Git 基线 | 本地 `master`，HEAD 为本页交接批次（见里程碑）：最近实质提交 `3f0c409`「反馈表第三波」入库 FB-016 返工（中断时显示移动剩余可能轨迹）、FB-019 作品标签、FB-020 角色「可用卡片次数」，34 个文件；再前一轮复验回炉 `2ec972a`（FB-001…010 二次修复 + FB-015/016）与文档微调 `39d6e8b`/`9cd7187`。代码工作树干净，Windows 预览包未重打。反馈表现处「待验证 5」（前两轮未 close 的 FB-001/005 + 本轮 FB-016/017/019）「处理中 3」：FB-018（卡组效果节点）、FB-020（卡片触发系统）、FB-021（骰子常驻效果节点）已确认并给出实现方案但尚未编码，方案见当日交接记录与反馈表确认条目。 |
| 已提交里程碑 | `09109d7` 节点版初版 → `2a1a130` 节点图优化 → `cd111e2` AI 编写首版 → `aab62ab` AI 无 API 流程、旧内置作品兼容、原生节点示例与模板 → `f310ffc` 移除 API 直连模式、陷阱放置隐藏与棋盘存在标记 → `6b74d23` 闪避简称统一为 evd、角色手牌上限 `handKeep`、AI 生成文档规范重排与包内冒烟改造 → `a9c0454` 清空已保存房间、陷阱触发出卡演出、明细互链与 AI 编写文案调整 → `82fbdfa` 发布（文档与发布日期） → `1592234` 弃牌演出、等待文案、战斗窗口当前属性与内置副本修复（显示修正&打包） → `7235f16` 明细超链接扩展到四种作品（关联卡优化）→ `0aea74f` 反馈表工具 → `f109919` 按反馈表修复与优化（FB-001…FB-014）→ `2ec972a` 反馈表复验回炉（FB-001/002/004/008/009/010 二次修复 + 新增 FB-015/016）→ `3f0c409` 反馈表第三波（FB-016 返工 + FB-017 可用卡片次数 + FB-019 标签）。 |
| 工作树 | `git status --porcelain` 干净。本轮「反馈表第三波」34 个修改文件已随 `3f0c409` 入库：源码 `src/shared/types.ts` / `content.ts` / `legacyStats.ts` / `presentationState.ts` / `labels.ts` / `effectRoots.ts` / `sample.ts` / `aiEffects.ts`（tags 与 cardUses 字段、PassiveStat/Stat 扩展、默认值与迁移、AI 提示词）、`src/shared/graph/registry.ts` / `convenience.ts` / `configuration.ts` 与 `src/engine/graphConvenience.ts` / `graphObjects.ts`（标签属性、「包含」比较与筛选）、`src/engine/effects.ts`（binary contains）与 `game.ts` / `helpers.ts`（cardsPlayed 计数、cardUses 结算与门控）、`src/components/Board.tsx` + `game-presentation.css`（FB-016 剩余可能路线）、`src/components/Play.tsx` / `CharacterCard.tsx` / `ContentDetails.tsx`（出卡次数与标签展示）、`src/workshop/Workshop.tsx`（标签输入、角色属性、搜索纳入标签）与 `GameSandbox.tsx`；测试 `tests/content.test.ts` / `convenience.test.ts` / `engine.test.ts` / `advanced-rules.test.ts` 与 `tests/e2e/graph.spec.ts` / `presentation.spec.ts`；文档 `docs/RULES.md` / `CREATION.md` / `ARCHITECTURE.md` 与 `试玩说明.md`。上一轮「复验回炉」22 个文件随 `2ec972a` 入库：源码 `server/index.ts`（zod 白名单补 `presented`）、`server/rooms.ts`（接管席位不参与演出门控）、`src/components/useGamePresentation.ts` 与 `useSynchronizedPresentation.ts`（切标签页与断线分离、切回补播最近演出、被接管席位自动掷骰）、`src/components/Play.tsx`（断线横幅与侧栏断线状态改读实时快照）、`src/components/GamePresentation.tsx`（弃牌来源行、去掉「来源」前缀）、`src/components/playbackSteps.ts`（跨来源弃牌合并不硬贴来源）、`src/components/Board.tsx` 与 `game-presentation.css`（FB-016 中断期间轨迹常驻、分叉全部路线）、`src/engine/helpers.ts` / `effects.ts` / `game.ts`（弃牌来源）、`src/shared/types.ts`（discard 变体 source）、`src/theme-dark.css`（黑夜模式补漏：非对局页输入控件、灰字、小地图、控制条）、`src/workshop/GraphEditor.tsx`（节点测量自愈）；测试 `tests/presentation.test.ts`、`tests/rooms.test.ts` 与三份 e2e；文档本页与 `试玩说明.md`。上一轮 FB 批次已随 `f109919` 入库、反馈表工具随 `0aea74f` 入库，`tools/feedback/data/` 仍是本机数据、被忽略。更早轮次继续成立：「明细超链接」随 `7235f16`，再往前各轮随 `6b74d23`、`a9c0454`、`82fbdfa`、`1592234` 入库，逐轮细节见「交接记录」；无其他会话的遗留改动。本机 `data/ai-settings.json` 此前已按用户确认删除。`dist/`、`release/` 与 `tools/feedback/data/`（反馈记录只留本机）为忽略目录，发布包见「Windows 预览包」行。 |
| 版本标识 | `package.json` 的发行版本为 `0.1.1-preview.1`。`src/shared/types.ts` 的存档版本 `APP_VERSION` 为 `0.1.0`，协议为 `1`，内容格式为 `2`，规则为 `oj-normal-3.30.1-forge-1`，本轮均未上调。本轮新增的两个字段都只在视图与演出投影里出现：`PlayerView` 的玩家与野怪带服务端结算的 `combat`（生命上限与 ATK / DEF / EVD / REC），`PresentationData` 新增 `discard` 变体（`{ type: 'discard'; actor; count }`，与 `draw` 一样是暗牌，只公布张数）。引擎事件本体结构、存档与协议版本未变，旧客户端读新事件只是不认得 `discard` 演出，新客户端读旧房间存档时缺 `combat` 的快照与旧事件仍按卡面数值显示，因此旧存档可续局、旧对局可回放。本轮（明细超链接扩展）只在文本标记与展示层动手：说明里的 `[文字](kind:id)` 多出 `character` 与 `map` 两种 kind，内容 schema、引擎事件本体与 `APP_VERSION` / `PROTOCOL_VERSION` / `CONTENT_VERSION` / `RULE_VERSION` 都没变，旧作品的 `card` / `reserve` 标记照旧可用，未识别的标记仍按原文显示。本轮（反馈表 FB-001…FB-014）动的是消息与视图的可选面：`ClientMessage` 新增 `watch` / `kick` / `timer` 三种判别类型，`RoomView` 新增 `spectator`、`spectators`、`turnTimer`、`pendingTimer` 可选字段，`PresentationData` 的 `resource` 与 `draw` 变体新增可选 `source`。都是判别联合的新分支或可选字段，旧客户端遇到不认识的分支只会不发送、读到多余字段会忽略；而 `hello` 里的构建标识校验本来就要求同版本配对，因此 `PROTOCOL_VERSION` / `APP_VERSION` / `CONTENT_VERSION` / `RULE_VERSION` 均未上调，旧 `rooms.json` 缺这些字段照常加载、可继续续局。本轮复验回炉只再把 `discard` 变体加了可选 `source`（同 `draw`/`resource` 的处理，旧客户端读到只是不显示来源行）。引擎事件本体新增的来源标签只出现在事件 `presentation` 里，旧存档与旧回放读到它也不受影响。内容字段自 `6b74d23` 起为闪避简称 `evd` 与角色 `handKeep`（默认 3），旧作品、旧 `.ojpack`、`library.json`、旧房间存档与浏览器草稿在载入时由 `src/shared/legacyStats.ts` 自动升级，升级不会写回旧文件，保存时才落地新字段。 |
| 本地构建 | 当前源码构建标识为 `2c78118fda6143fc`（本轮「反馈表第三波」FB-016 返工 + FB-017 cardUses + FB-019 tags 改动后由 `npm.cmd run build` 重新计算），与本地 `dist/build-id.txt` 一致；上一批次 `3f0c409` 即此源码；再往前复验回炉终版为 `bffa9d545726938c`、`f109919` 那版为 `8f6813077c1bc952`。上一版发布包的构建标识为 `d6b84b534bbb13bf`（HEAD `1592234`，2026-11-07 03:10 打包）。此前几轮依次为 `1a555b46c796c9fa`（明细超链接）、`4e9ccb45cd6ec94c`（AI 编写文案与发布）、`1194510fc540de28`（「陷阱触发出卡演出」两轮改动）、`f72b5f226753db11`（清空已保存房间）、`ff93ab3383adcdf1`（改名与手牌上限）、`3f0d87d810d48323`（AI 文档重排）、`db12730297b19534`（转换节点）、`73c51f780686d1a1`（对象类型统合）、`76ba69cf6f5c7ddd`（明细互链）。、`f72b5f226753db11`（清空已保存房间）、`ff93ab3383adcdf1`（改名与手牌上限）、`3f0d87d810d48323`（AI 文档重排）、`db12730297b19534`（转换节点）、`73c51f780686d1a1`（对象类型统合）、`76ba69cf6f5c7ddd`（明细互链）。 |
| Windows 预览包 | 本地 `release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 仍是 2026-11-07 03:10 按 HEAD `1592234` 源码重打的版本，本轮未重打包（要含当前工作树源码按 DEV-03 以 `2c78118fda6143fc` 重做）：37,974,008 字节（36.2 MiB）、47 个条目、包内根目录 `OrangeCustom/`、不含 `data` 也不含 `停止游戏.cmd`，附 `runtime/node.exe` v24.19.0。包内 `VERSION.txt` 为 `0.1.1-preview.1` / Build `d6b84b534bbb13bf` / Node v24.19.0，与 `scripts/build-id.mjs` 按 `1592234` 源码重算的标识一致（当前工作树的 `dist/build-id.txt` 已是 `2c78118fda6143fc`，即发布包早于明细互链与三轮 FB 改动）；包内的 `试玩说明.md`、`docs/RULES.md`、`docs/ARCHITECTURE.md` 已含上一轮文案，随包的 `docs/DEVELOPMENT.md` 是打包当日版本、不含本页最后的交接条目。`node scripts/smoke-package.mjs` 通过；`.zip.sha256` 重算为 `295819e7d3eb3d1f85f06bdd7e0129987cfe5117f31cc9adc1f09daa183848e6`（沿用「哈希两空格文件名」格式）。真人解压双击新包的首次启动仍待验证。 |

## 已具备的能力与代码入口

| 模块 | 当前能力 | 修改入口与参考 |
| --- | --- | --- |
| 对局与演出 | 浏览器棋盘、掷骰移动、战斗、Norma、公共牌堆、场地事件和原创示例。支持棋盘缩放拖动、按事件播放演出、手动掷骰与减少动效。镜头全程跟随回合玩家的分步移动（FB-006）。骰子弹窗把修正后的「最终值」放主行、原始骰点缩小为副行（FB-014）。星星 / 生命 / 抽牌弹窗按引擎标注的来源显示「来源 · 卡片/场地事件/格子「X」」（FB-004），跨来源合并不硬贴单一来源。战斗窗口席位属性取服务端实时结算的 `combat`，演出快照同口径（FB-013）。事件密集时掷骰与战斗高潮演出不会被队列裁剪掉；切换标签页期间不做演出，切回前台会补播最近 8 条事件内的演出再追上实时（FB-002/FB-008）。思考超时或掉线被 CPU 接管的席位，其骰子弹窗不再停在「点击掷骰」等待手动，自动投出（FB-009）。星星、生命、抽牌与弃牌弹窗按引擎标注的来源直接显示原因标签（作品名或场地/格子事件名，不加「来源」字样），跨来源合并不硬贴单一来源（FB-004）。倒地到战斗结束的空窗不再显示「等待战斗选择…」，提示条写「战斗结算中…」（FB-012）。对局日志正文 13px、来源行 10px，保证可读（FB-003）。角色带手牌上限 `handKeep`（默认 3，指回合结束可保留的张数），常驻修正与「调整属性」都能改它，回合结束按上限逐张弃牌。弃牌有独立演出（`discard`：与抽牌一样按暗牌处理，只显示牌背与「弃掉 N 张卡片」，不公开是哪张卡）。角色另有「可用卡片次数」`cardUses`（默认 1，只被常驻修正，管自己回合移动前的待机出卡次数，战斗卡不受影响，FB-017）；侧栏显示每人「已用/可用」出卡次数。本回合走过的路在被「是否停留 / 分叉 / 虫洞」选择打断时以淡虚线常驻，并按剩余步数画出所有可能的继续路线与分叉候选（FB-016）。作品可选「标签」`tags` 用于效果判断（属性「标签」+「包含」）与作品库筛选（FB-019）。未就绪时的状态提示统一写「等待中…」。 | `src/engine/game.ts`、`src/engine/effects.ts`、`src/engine/helpers.ts`、`src/components/Play.tsx`、`src/components/GamePresentation.tsx`、`src/components/PresentationDice.tsx`、`src/components/GameHand.tsx`、`src/components/playbackSteps.ts`、`src/components/presentationQueue.ts`、`src/components/useBoardCamera.ts`；[规则](RULES.md) |
| 联机与续局 | 房主直连、1–8 名真人、手机或电脑网页访客、不足四席补 CPU、掉线接管与重连、房主存档续局。掉线席位在界面上直接标「已断线」，对局顶部有醒目横幅说明 CPU 代打与交还时机（FB-005）。房主可在等待室移出玩家席位、任意时刻移出观众，被移出一方收到明确提示并退回加入页（FB-007）。不占席位的「观战」以只读视图实时跟随对局，看不到手牌与私有选项，随时进出（FB-008）。房主可设 15–120 秒思考限时，超时席位本回合由 CPU 代打、回合结束交还，界面显示倒计时（FB-009）。 | `server/index.ts`、`server/rooms.ts`、`src/client/useRoom.ts`、`src/shared/types.ts`、`src/guest.tsx`；[架构与协议](ARCHITECTURE.md) |
| 工坊与分享 | 编辑卡片、角色、野怪、Boss、地图和储备效果；批量复制及删除校验；批量管理除复制、删除外还能把选中的作品导出成一个 `.ojpack`（FB-011）；固定种子调试、对局沙盒、独立草稿、手机只读节点图、`.ojpack` 导入导出与房间增量同步；四种作品（卡片、角色、地图、储备效果）的明细之间可互相跳转：说明里的 `[文字](kind:id)` 标记、「相关储备效果」「关联作品」区、只读节点图双击定义常量。 | `src/workshop/`、`src/shared/content.ts`、`src/client/graphDrafts.ts`；[创作指南](CREATION.md) |
| 界面主题 | 全局黑夜模式：侧栏与访客页的开关，默认跟随系统 `prefers-color-scheme`，手动切换后写入本站点数据并在刷新、重开后保留；覆盖外壳、对局、演出弹窗、工坊与节点图配色（FB-010）。 | `src/client/theme.ts`、`src/theme-dark.css`、`src/main.tsx`、`src/guest.tsx` |
| 节点语言 | 类型化端口、事件和常驻入口、结构化分支与循环、变量、结构、子图和模板。使用 React Flow 编辑，按需使用 ELK 布局。 | `src/shared/graph/`、`src/engine/graphRuntime.ts`、`src/engine/graphObjects.ts`；[节点语言架构](ARCHITECTURE.md#节点语言) |
| AI 辅助 | 手动导出提示文档、上传回复后的澄清对话、候选校验与预览、应用到草稿、整体撤销、拒绝过期候选。仅保留该离线流程，API 直连模式、侧栏「设置」页与 `ai-settings.json` 已移除。 | `server/ai.ts`、`src/shared/aiEffects.ts`、`src/workshop/AiComposer.tsx`；[AI 编写效果](CREATION.md#ai-编写效果) |
| Windows 发布 | 发行包附带 Node.js 运行时，由启动脚本打开本机网页。 | `scripts/package-win.mjs`、`scripts/smoke-package.mjs`；[试玩说明](../试玩说明.md) |
| 反馈与优化记录（不随包发布） | 独立的电子表格工具，记录试玩反馈与优化项并跟踪状态：本机网页表格（单元格直接编辑、按状态计数筛选、明细抽屉里追加处理记录、CSV 导入导出）＋ 命令行（列表、确认、状态更新、汇总、字段提醒）。数据只留本机：`tools/feedback/data/` 里的 `feedback.json` 与同名 CSV 镜像、`journal.jsonl` 处理流水。 | `tools/feedback/`（`lib.mjs` 字段与读写、`serve.mjs` 界面与接口、`cli.mjs` 命令行、`selftest.mjs` 自检、`web/` 界面）；[反馈表说明](../tools/feedback/README.md) |

维护时保留这些边界：

- v2 的 `effectGraph` 是创作来源。保存和接纳内容时由服务端重新校验和编译，`scripts` 与常驻缓存可重建。保留旧导入、旧效果的确定性和已保存房间的续局路径。
- 对局引擎的随机状态和事件顺序需可复现。暂停选择后从同一状态重放，完成才提交。房间开局冻结内容，按席位发送专属视图。
- 本地管理和工坊使用回环端口 24566，外部房间默认使用 24567。使用独立的 `FORGE_DATA_DIR` 做验证。交接只记录路径和行为，凭证、API 密钥及真实对局存档留在本机。

## 最近一次验证

下表针对当前工作树（本轮是「反馈表第三波」：FB-016 复验返工（中断时同时显示移动剩余可能轨迹）、FB-019 作品标签、FB-017 角色「可用卡片次数」已实现；FB-018 卡组效果节点、FB-021 骰子常驻效果节点、FB-020 卡片触发系统已确认并给出方案、尚未编码，见「待办」与当日交接记录；改动明细见「工作树」行），Windows 预览包仍是按 `1592234` 源码打的那份、本轮未重打，2026-11-08 复核。源码或环境变化后，按改动范围重新验证。

| 检查 | 结果与范围 |
| --- | --- |
| `npm.cmd run check` | 本轮改动后重跑，通过（exit 0）。 |
| `npm.cmd test` | 本轮改动后重跑，通过，9 个文件、184 项（本轮 +3）。本轮：`tests/content.test.ts`「keeps optional work tags on round trip…」（FB-019：tags 往返保留、旧作品无 tags 照常过校验）；`tests/convenience.test.ts`「filters lists by tag membership…」（FB-019：「包含/不包含」按标签筛选，无标签旧作品读空值时「不包含」成立）；`tests/engine.test.ts`「limits pre-movement card plays…」（FB-020：默认 1 次用完只剩掷骰、属性升到 2 可用两张、直接指令越界报错、常驻修正 −1 压到 0 不给出卡项）。上一轮复验回炉的弃牌来源断言、接管确认滞后、观战掉线标记，及更早各轮用例全部继续通过。此前各轮用例不变，逐轮细节见「交接记录」。含 AI、原生内置作品、旧库兼容、房间和完整 CPU 对局。 |
| `npm.cmd run build` | 本轮重跑，通过（桌面端网页、访客网页、房主服务），`dist/build-id.txt` 为 `2c78118fda6143fc`（复验回炉终版为 `bffa9d545726938c`；`f109919` 那版工作树为 `8f6813077c1bc952`；黑夜样式约 99 kB、gzip 22 kB 按 chunk 打进前端产物）。上一版发布包为 `d6b84b534bbb13bf`（HEAD `1592234`）。 |
| `npm.cmd run test:e2e` | 本轮改动后整套连续两轮重跑，63 项全通过、exit 0（每轮约 1.8–2.1 分钟，日志 `.cache/e2e-r5b.log`、`.cache/e2e-r5c.log`；两轮都跑在本轮最终构建 `2c78118fda6143fc` 上。中途 r5a 曾 1 项失败：FB-020 给常驻修正属性菜单新增「可用卡片次数」后，`graph.spec.ts:13` 的下拉选项计数断言 7→8，属合法变更、按实况更新）。用例 59 → 63（上一波新增，本轮继续全绿）：`presentation.spec.ts` 新增「the popup of the next action still appears after switching tabs away and back」（FB-002/008 复验：切走期间事件不演出、切回先补播切走时那一步弹窗、随后第一次行动的弹窗照常出现——旧 bug 是把切回后的第一份快照当断线追赶整份吞掉）与「a CPU-driven seat rolls its dice popup by itself even with manual dice on」（FB-009 复验：手动掷骰开着时，被接管席位的骰子也自动投出，不再停在「点击掷骰」）、「the walked route stays visible through an interrupting choice and forks show every option」（FB-016：被「是否停留」打断时走过轨迹淡一档常驻、path 分叉从落脚点画出每条可选路线）；`app.spec.ts` 新增「the live service accepts presentation reports instead of an invalid-format error」（FB-015：探针直连 `/room` 发 `presented` 回报，断言不再收「消息格式无效」）；既有「resource and draw popups name…」补弃牌来源行并把来源胶囊断言改为不带「来源 · 」前缀（FB-004 复验文案）；`app.spec.ts` 的 FB 组合用例补「CPU 回合里观战端持续刷新（`.turn-label` 换成非房主、日志出现「轮到」）」。FB-016 第一版把常驻做过头（无条件按本回合事件保留 `walkedPath`）会打断 4 条既有时序用例——它们在移动走完、standby 可再掷骰时断言 `.movement-trail` 计数 0（日志 `.cache/e2e-r3a.log`）；已收窄为「仅被 path/home/warpNode 这类中断性选择挡住时常驻、standby 照旧收起」，四条恢复通过、新用例也通过。第三波按复验返工意见（「已经移动的部分有显示轨迹，但移动剩余部分的轨迹仍未显示」）再扩展：产品侧 `Board.tsx` 按剩余步数（视图 `movement`，枚举深度上限 8）从落脚点 BFS 枚举所有可能的继续路线，去重成边并集画成更淡的虚线（`movement-trail-future`），该 e2e 用例同步断言 home 停留选择与 path 分叉两种中断下剩余路线均非空。FB-001（`tests/e2e/graph.spec.ts:41` 偶发超时）本轮借失败探针锁定真因：React Flow 12 偶发漏掉节点尺寸/端口测量，节点被留在 `visibility: hidden`——画布看似空白、点击全部落到背景、选中永远建立不起来；修复分两层：产品侧 `src/workshop/GraphEditor.tsx` 在图内容变化后延迟 250ms 对全部可见节点补一轮 `updateNodeInternals`（等价于用户拖动窗口触发的重新测量，真实用户同样受益），用例侧保留「关闭保存 toast → 点「适应画布」→ 必要时拨动节点盒唤醒测量 → 等 `selected` 才按键 → 检查器「删除选中节点」兜底，每步限时、预算 70 秒」。`tests/e2e/graph.spec.ts --repeat-each=4` 全绿（`.cache/graph-run7.log`；修复前同命令 4 轮 3 败，探针日志在 `.cache/graph-run5.log`），整套两轮也全绿，DEV-04 关闭。其余本轮新增与既有用例明细见当日交接记录与上一轮记录。e2e 请独占机器跑，取码问题见下方说明。使用 24666 / 24667 与隔离的 `.cache/e2e-data-*`。 |
| Windows 包 | 本轮未重打包，以下是 `1592234` 源码那版（2026-11-07 03:10 按 DEV-03 重打）的结果。`npm.cmd run package:win` 通过（内含 `tsc --noEmit` 与 Vite 构建）：ZIP 37,974,008 字节（36.2 MiB）、47 个条目、包内根目录 `OrangeCustom/`、不含 `data` 也不含 `停止游戏.cmd`，附 `runtime/node.exe` v24.19.0；包内 `VERSION.txt` 的 Build 为 `d6b84b534bbb13bf`，与 `scripts/build-id.mjs` 按 `1592234` 源码重算的标识一致；当前工作树重算与 `dist/build-id.txt` 已是 `1a555b46c796c9fa`，即这份包不含本轮的明细互链改动。`node scripts/smoke-package.mjs` 通过：空 PATH 下用包内 node.exe 启动 `启动游戏.cmd`，`/api/config` 的 build 与包内一致、首页与访客页可取、示例内容 10 个、无凭证 POST 被拒 403、改 `seed-rest` 原生节点图另存为 `smoke-graph-roundtrip` 后读回该节点且脚本由图重建、24767 的 `/health` 与 `/join` 正常且该端口无 `/api/config`、`/api/quit` 后进程退出码 0。`.zip.sha256` 已按原格式重算为 `295819e7d3eb3d1f85f06bdd7e0129987cfe5117f31cc9adc1f09daa183848e6` 并与 `Get-FileHash` 复核一致。真人解压双击新包的首次启动仍待验证。 |
| 反馈表工具 | 上一轮新增的 `tools/feedback/` 独立工具（已随 `0aea74f` 入库），当时的验证如下（都在隔离数据目录里跑，没动游戏源码）。`node tools/feedback/selftest.mjs` 通过，20 项：新建自动编号与默认值、状态变化写确认人与处理记录、只追加记录不改字段、CSV 导出再解析（长文本换行与处理记录一致）、按编号合并导入与整表替换、手写表头只写斜杠列名的一半也能认、界面外用 CLI 写不覆盖、手改 JSON 缺编号 / 重复编号自动补、损坏 JSON 报错带路径、未知状态与类别保留原值并提醒、删除留流水、按状态类别计数。HTTP 接口与界面另跑两轮：`GET /healthz`、`/api/meta`（18 列下发）、`POST /api/items`、`PATCH /api/items/:id`、`POST /api/items/:id/note`、`DELETE`、`GET /api/export.csv`、`POST /api/import` 均按预期，缺编号与未知地址返回 404、空 CSV 与坏 JSON 返回 400、`../../package.json` 这种越界静态读取返回 404、未知字段与试图改 `id` 被忽略。界面用本机 Chrome 走查 27 项全通过（标题与 19 列表头、默认只显示未处理完、状态计数条、新增行拿编号并即时落盘、状态下拉着色、明细抽屉 16 个字段与处理记录时间线、追加记录与署名、搜索与「只看未处理完」开关、按编号正反排序、界面外新增被轮询自动带入、界面导入 CSV、刷新按钮、CSV 镜像与处理流水同步、控制台无报错），日志在忽略目录：`.cache\feedback-ui-check-data\`。默认端口与默认数据目录实测过一次：`/healthz` 报的 `dataDir` 就是 `tools/feedback/data`，界面只读核对显示 FB-001、状态提示为「已同步 …」、控制台无报错；再起一个实例撞端口时不再甩崩溃栈，而是提示「多半是反馈表已经在跑了」并给出换端口与换数据目录的写法（退出码 1）。启动脚本按「`chcp 65001 >nul` + ASCII 正文 + CRLF」重写后用 `cmd /c "…\打开反馈表.cmd"` 实跑两遍：批处理自身无报错、stderr 为空、`/healthz` 与首页均正常（200）、数据目录仍是 `tools/feedback/data`；`taskkill /T /F` 收掉整棵进程树后 24570 无残留监听。走查中发现并修掉两处真问题：明细抽屉关闭时 `display:flex` 覆盖了 `hidden`，整块面板还在屏幕上挡住点击，已在样式里补 `[hidden] { display: none !important; }`；以及浏览器默认取 `/favicon.ico` 造成控制台 404（服务改为回一段 SVG）。`npm.cmd run check` 与 `npm.cmd test` 在加入工具后重跑仍通过（9 文件、176 项），`scripts/build-id.mjs` 重算仍为 `1a555b46c796c9fa`（工具不在哈希范围内），`git status --porcelain -uall` 确认 `tools/feedback/data/` 的三份数据文件被忽略、只有九个工具文件待入库。真人用网页界面记一条反馈的体验待并入 DEV-01。本轮（2026-11-08）用 CLI 完整跑了一遍处理流程：14 条记录先 `confirm`，修复后逐条 `resolve --by agent --fix-ref 8f6813077c1bc952 --verify …`，`check` 无提醒、`stats` 显示「待验证 14」；界面本体未再改动。 |
| 真人试玩与真实 AI 往返 | 待验证。自动化覆盖的测试场景见 `tests/e2e/` 和 `tests/ai.test.ts`。本机 `data/` 中真实工坊作品与旧对局在新版下的载入升级（`eva`→`evd`、补 `handKeep`）属人工验收范围，与 DEV-01 一并确认。内置「攻击提升」的修复同样要在本机实机确认一次：本机 `data/library.json` 与 `data/rooms.json` 里存着的仍是修订 2 的空效果副本，重启服务后内存里已换成当前内置版本（已用临时副本目录跑 `RoomManager` 验证：内容库与续局房间里的这张卡都恢复为「战斗中使用后战斗攻击 +1」），但 `library.json` 要等下一次工坊保存才写回磁盘，`rooms.json` 在房间有动作时就会重写。本轮还要在真机确认三处创作侧体验：工坊「查找作品 ID」是否列出全部作品（含角色与地图）并能对任意一种复制卡文链接、基本信息页的四种链接语法提示是否够用、只读节点图中双击角色或地图常量是否能跳到对应明细（含手机端）。本轮（2026-11-08）还要按反馈表的「验证方式与结果」逐条真人复验 14 条：移动时镜头一路跟随、掉线的醒目提示、事件密集时骰子弹窗不被吞、星星 / 生命 / 抽牌弹窗的来源、战斗中途属性不虚报、战斗分出结果后不再闪「等待」、踢出与观战与思考限时的联机体验、黑夜模式观感、导出所选作品、日志可读性与骰子「最终值」显示；通过后逐条 `close`。 |

受限 Windows 会话中，Vite 和 Vitest 曾在文件解析时遇到 Node.js `realpath` 的 `EPERM`。重跑时使用了有文件访问权限的会话。遇到同类错误时应分别记录环境失败与实际运行的检查结果。本轮首次以后台任务运行的 e2e 也是 50 项全部通过，但命令经管道后回传 exit 1；前台重跑确认 exit 0，属会话取码差异而非用例失败。

## 待办

状态使用「待开始」「进行中」「受阻」「已完成」。同一任务沿用编号，完成时在交接记录中附验证依据。顺序按本次核验给出，可随用户反馈调整。

| 编号 | 状态 | 工作 | 完成条件 |
| --- | --- | --- | --- |
| DEV-01 | 待开始 | 实际试玩工坊 → 分享 → 房主接纳 → 联机开局 → 断线重连。顺带确认本轮改动：回合结束整理与效果的「弃掉若干手牌 / 弃置指定手牌」是否都能弹出弃牌演出（只显示牌背与张数、不泄露弃掉了哪张卡，相邻弃牌并为一步）、战斗窗口两侧的卡图与 HP / ATK / DEF / EVD / REC 是否随状态与常驻修正变化、未就绪时是否只显示「等待中…」、旧存档里那张内置「攻击提升」在续局中是否已经恢复效果；以及本轮的明细互链：在真机工坊给角色、地图写 `[文字](card:…)` / `[文字](character:…)` / `[文字](map:…)` 说明并在明细里点击跳转、「查找作品 ID」能否为四种作品复制卡文链接、只读节点图双击角色或地图常量能否跳明细。顺带用一轮真实试玩验证反馈表够用不好用（见 DEV-05）。 | 用房主和实际访客设备走完流程；发现的问题逐条写进反馈表（网页表格或 `node tools/feedback/cli.mjs add`），带上设备、步骤、预期和实际结果，优先处理阻断存档、同步或对局的问题。 |
| DEV-02 | 待开始 | 用 AI 走一遍「下载生成文档 → 上传回复 JSON → 应用到草稿」的完整流程。API 直连模式已移除，不再需要实测模型提供方；本轮已把规范从压缩短句改为编号说明书，需在真实模型上确认返工率确实下降。 | 记录所用模型及复现条件，验证澄清对话、候选校验、草稿应用与对局实际效果；顺带记录一轮生成里 clarify 与校验失败的次数，与压缩版文档对比；结论作为一条「优化」类反馈写进反馈表。 |
| DEV-03 | 已完成 | 用当前源码重做 Windows x64 预览包。2026-11-07 先以 HEAD `a9c0454`（Build `4e9ccb45cd6ec94c`、Node v24.19.0）重打；同日又按含本轮改动的工作树源码（Build `d6b84b534bbb13bf`）重打一次，ZIP 与 `.sha256` 同步更新，`试玩说明.md` 补上弃牌弹窗、战斗面板当前属性与旧内置作品自动刷新三条说明；细节见该日交接记录。那份源码随后入库为 `1592234`；本轮「明细超链接扩展到每一种作品」（Build `1a555b46c796c9fa`）未重打包，下次发行需按该标识重做并复跑包内冒烟。 | 运行 `npm.cmd run package:win` 和 `node scripts/smoke-package.mjs`，确认包内运行时能启动、节点变更能保存并读回，核对 `VERSION.txt` 与源码构建标识，更新试玩说明及 ZIP 校验和。 |
| DEV-04 | 已完成 | 排查 `tests/e2e/graph.spec.ts:41`「inline content selectors and infinity controls persist…」的偶发 45 秒超时（反馈表 FB-001）。2026-11-08 上午按「保存 toast 遮挡 + 视口漂移」加固用例后，当日下午整套仍 61 项里复发 1 次；给用例加失败探针（视口 transform、节点 `visibility`、`elementFromPoint` 链）后连抓两次同态真因：React Flow 12 偶发漏掉节点尺寸/端口测量，节点被留在 inline `visibility: hidden`——画布看似空白、点击落到背景 pane、选中永远建立不起来，键盘与检查器按钮都无从生效（早先的 toast/漂移只是加重因素）。修复在产品侧：`src/workshop/GraphEditor.tsx` 于图内容变化后延迟 250ms 对全部可见节点补一轮 `useUpdateNodeInternals`（真实用户同样受益）；用例侧保留关 toast、「适应画布」复位、必要时拨动节点盒唤醒测量、等 `selected` 再按键、检查器按钮兜底、每步限时、预算 70 秒。实测 `--repeat-each=4` 全绿（修复前同命令 4 轮 3 败），整套连续两轮 61 项全绿。 | 连续两次整套 `npm.cmd run test:e2e` 全绿——已达成，见「最近一次验证」与当日交接记录；FB-001 探针与修复记录在 `.cache/graph-run4~7.log`，真人跑过一遍后 `cli.mjs close FB-001` 收尾。 |
| DEV-05 | 进行中 | 把反馈表真正用起来：试玩与自查中发现的优化项、Bug 一律进 `tools/feedback/`（网页表格或 `cli.mjs add`），接手时先 `node tools/feedback/cli.mjs list` 看待确认项，复现后 `confirm`（自动写确认人）、改完并跑过检查后 `resolve`（填提交号或构建标识与验证方式）、真人验收后 `close`、随发布包发出后 `publish`。本机 `tools/feedback/data/` 目前有 21 条记录（FB-001…FB-021）：三轮处理累计 13 条「已完成」（真人 close）、5 条「待验证」（FB-001/005/016/017/019，修复标识统一为构建 `2c78118fda6143fc`）、3 条「处理中」（FB-018/020/021，见 DEV-06）；`cli.mjs check` 无提醒。 | 至少一条记录走完「提出 → 确认 → 待验证 → 已完成」——已多轮达成；剩余待验证与处理中条目由真人复验与新功能实现推进。 |
| DEV-06 | 进行中 | 2026-11-08 第三波已确认、尚未编码的三条新功能（方案已写入各自反馈表确认条目）：**FB-018 卡组效果节点**——引擎新增卡组原语（查看顶 X 张、按条件筛选、移入手牌/弃掉/置顶/置底、洗牌、加卡入组），配套查询/操作节点与检查器配置，「特定条件」复用 FB-019 已落地的标签/类型/名称 + 「包含」比较；**FB-021 骰子常驻效果节点**——骰子数量（加或乘）与骰子点数限定（可投点数集合，多个同时生效取结算顺序最后一个），都要按场合勾选（格子/移动/攻击/防御/闪避/复活/卡片效果）：`roll(s,id,kind,…,method)` 目前无统一「场合」参数，需先加 purpose 派生（move/attack/defense/evade/recover/card/panel）再给常驻通道传 purpose；骰子点数是集合语义、现有 passive 求值只会累加，需 last-wins 特判；点数与场合在节点配置与检查器都用勾选框组（`GraphFields.NodeConfig` 需新增多值勾选控件或在 config 里以字符串数组渲染）；**FB-020 卡片触发系统**——CardInstance 内部记录 + 在手期间监听事件（只读记录、不改游戏）+ 使用时读取记录 + 手牌标记显示（节点加工显示文案），最大的一条，建议拆「记录内核」与「标记展示」两步做。 | 每条先 `confirm`（已做）→ 实现 + 单测/e2e → `resolve`（新构建标识）；全部验证沿用「check/单测/build/整套 e2e 连续两轮」口径。 |

原 DEV-03 冒烟覆盖缺口已关闭：`scripts/smoke-package.mjs` 现改为在 `seed-rest` 的 `effectGraph` 上追加节点后整包保存，再 GET 读回，断言服务端存储的图包含新节点、`scripts` 被重建为指向该图的 `graph` 语句，实际覆盖 `src/shared/content.ts` 从图重建脚本的分支。冒烟失败路径同时改用 `taskkill /T /F` 终止整棵进程树，避免残留的包内 node.exe 占用 24766/24767 干扰重跑。

## 跨 agent 更新方式

1. 接手时先读本页并运行 `git status --short --branch`、`git log -5 --oneline`。按当前任务查看对应代码与专题文档，核对已有未提交改动及未跟踪文件的归属。
2. 修改后按影响范围运行检查。涉及浏览器时先构建再跑 Playwright。涉及对局规则时补齐对应规则说明与可复现用例；涉及内容或存档格式时核查旧作品导入与续局。
3. 有实质进展时更新「当前基线」「最近一次验证」和相关待办，并在下方添加一条交接。区分源码已实现、检查通过、人工验收和已打包；未运行的检查记为待验证，受阻时写明原因和恢复条件。
4. 交接用仓库相对路径和提交号定位。多人并行时更新各自负责的条目，合并时保留其他改动。长期保留影响兼容和发布的决策，常规实现细节通过提交和专题文档追溯。

交接格式可直接复用：

```text
### YYYY-MM-DD · 任务编号或主题
- 基线：分支、提交号，是否包含未提交改动。
- 进展：实际行为、涉及路径和关键决定。
- 验证：命令或复现步骤、结果，以及仍待验证的范围。
- 下一步：剩余动作、完成条件，或解除阻塞所需的输入。
```

## 交接记录

### 2026-11-06 · 陷阱触发出卡演出的文案与费用合并

- 基线：本地 `master`，HEAD 为 `6b74d23`；工作树含前四轮（转换节点、对象类型统合、明细互链、清空已保存房间）与本轮改动，均未提交。
- 背景：按用户反馈，出卡演出有三处不对。其一，踩中陷阱触发的演出与从手牌出卡共用 `presentation.type === 'card'`，标题一律写「使用卡片」，看不出是陷阱被触发。其二，战斗中使用战斗卡时只见「星星 −N」的消耗演出、见不到「使用卡片」：引擎在 `src/engine/effects.ts` 里先扣费（`changeStars` 发 resource 事件）再发出卡事件，两者是各自独立的演出步；扣费演出播完（800ms）时出卡演出还排在等待队列里，战斗揭示批次里战斗/攻击/掷骰类演出的优先级都高于出卡（`presentationQueue.ts` 按优先级裁剪、正在播放的首项不受裁剪），消耗星星因此单独可见。其三（用户追加），陷阱触发演出原先以放置者为主角，应改为踩中陷阱的玩家。
- 进展：
  - `src/engine/effects.ts`：陷阱触发（`cardType === 'trap'` 且非放置激活）的 `card` 演出 actor 由 `context.self`（放置者）改为 `context.target`（踩中者，`land` 任务构造激活上下文时 target 即落格玩家）；日志文字仍是「X 放置的陷阱已触发」标注归属，棋盘棋子高亮与演出标题随 actor 变为踩中者。放置者视角、旧存档事件与触发公开规则不变。
  - `src/components/GamePresentation.tsx`：出卡演出按卡面定义区分标题——`cardType === 'trap'` 显示「X 触发陷阱」（X 即演出 actor，现为踩中者），其余仍显示「X 使用卡片」（陷阱放置本就不发出卡演出，只有触发才会，判定不会误伤）。出卡演增加成本徽章：卡名下方显示「消耗 N 星星」（`data.cost > 0` 时）。
  - `src/components/playbackSteps.ts`：新增「出卡费用并入出卡演出」的分步规则——与出卡事件相邻、同角色、星星扣减的 resource 事件并进同一步演出（沿用在演出层合并的既有做法，与攻击合并伤害、同向资源合并同类），日志里「星星 −N」与「使用了」两行文字保持不变，只是不再作为独立演出；合并后的演出带 `cost`。扣费与出卡在引擎里总是同一快照的相邻事件（费用先于卡事件，无中间日志），旧存档与旧房间事件因此也能正常合并；同角色同向的更早星星变动会被一并计入徽章数字，属演出层的近似，日志逐条仍准确。
  - `src/shared/types.ts`：`PresentationData` 的 card 变体加可选 `cost?: number`；只在演出投影里出现，引擎事件本体、存档与协议版本均未改，旧客户端读新事件、新客户端读旧事件都兼容。
  - `src/components/game-presentation.css`：新增 `.cue-card-cost` 徽章样式（卡名下方居中胶囊，窄屏战斗窗口内不破版）。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、170 项，本轮 +2：`tests/presentation.test.ts` 星星扣减与出卡事件合并为同一步演出并带 `cost`、日志逐条保留、无费用出卡与陷阱触发不加 `cost`；真实 `land` 落地触发陷阱时演出 actor 为踩中者而非放置者，日志仍写「埋设者 放置的陷阱已触发」）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `1194510fc540de28`；`npm.cmd run test:e2e` 本轮只跑受影响的 `tests/e2e/presentation.spec.ts` 全套 25 项（通过，含新增断言：陷阱触发显示「触发陷阱」、费用徽章与出卡同步出现在同一步且不再出现独立星星演出；本轮只加断言未加用例，整套仍为 52 项）。另用对局沙盒「开始战斗」局面（真引擎 + 真客户端）复现并确认：修复前揭示批次为「星星 −5」与「使用卡片」两个分离演出，修复后只剩一个合并演出，战斗窗口内卡面、卡名与「消耗 5 星星」徽章同屏。整套 e2e 与真人联机实玩（含陷阱触发时棋子高亮与标题为踩中者的实际观感）待并入 DEV-01 一并确认。
- 下一步：与前几轮一并提交；真人试玩时确认「陷阱触发=踩中者 触发陷阱」「战斗出卡=使用卡片+消耗徽章」的实际观感，若仍见不到出卡演出需收集对局快照复查队列裁剪；有发行需求时按 DEV-03 以 `1194510fc540de28` 源码重打 Windows 包。

### 2026-11-06 · 初始盘点

- 基线为 `master@cd111e2` 及已有工作树。无 API 流程由 `AiComposer.tsx` 与 `server/ai.ts` 接入，上传回复按最近一次导出的草稿和引用范围校验，候选经预览后应用到草稿。
- `src/shared/sample.ts` 和 `src/workshop/Workshop.tsx` 提供原生节点示例和新作品模板。`server/rooms.ts` 使用历史哈希识别未修改的旧内置作品，保留用户修改。交接时未跟踪的文件为 `src/shared/legacySeedHashes.ts`、`tests/fixtures/legacy-seeds.json`、`tests/native-seeds.test.ts`，提交相关改动前一并核对。
- 验证和发行状态见上表。后续可从 DEV-01 真人试玩与 DEV-02 模型实测开始，按发行需求推进 DEV-03。

### 2026-11-06 · 状态确认

- 基线：本地 `master`，HEAD 为 `aab62ab`（AI卡文&优化），工作树干净，`git status --porcelain` 无输出，无 stash。
- 进展：未改动源码。上一轮交接记录的三组改动已整体入库为 `aab62ab`，含此前未跟踪的 `src/shared/legacySeedHashes.ts`、`tests/fixtures/legacy-seeds.json`、`tests/native-seeds.test.ts`。按 `scripts/build-id.mjs` 重算源码构建标识为 `7d1b3c36e2ee89ec`，与 `dist/build-id.txt` 一致；`release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 的 SHA-256 与 `.sha256` 记录一致，包内 `VERSION.txt` 仍为 `599f3be5093dc1a9`，即发行包早于当前源码。本页据此更新「当前基线」和「最近一次验证」。
- 验证：本轮重跑 `npm.cmd run check`（通过）与 `npm.cmd test`（通过，9 文件、159 项）。未重跑 `npm.cmd run build`、`npm.cmd run test:e2e` 和包内冒烟，按上表标注为沿用或待验证。
- 下一步：DEV-01、DEV-02 仍是仅存的用户侧验收缺口，需要真人设备和真实 AI 提供方输入；有发行需求时按 DEV-03 用当前源码重打 Windows 包，并补上「修改原生图并读回节点」的冒烟分支。

### 2026-11-06 · 移除 AI 的 API 直连模式

- 基线：本地 `master`，HEAD 为 `aab62ab`；工作树含本轮未提交的源码、测试与文档改动，以及上一轮的 `docs/DEVELOPMENT.md` 记录。
- 进展：实测中 API 直连在速度、精度和澄清确认上都不如手动流程，按用户决定只保留「下载生成文档 → 网页端 AI → 上传回复 JSON」这一种方式，界面上不再有模式选择。`server/ai.ts` 删除 API 配置读写、`ai-settings.json` 持久化、`/chat/completions` 请求、连接测试和候选自动修复重试，仅保留引用与规范准备、`manualDocument`、`importManual`、任务表与取消，构造函数不再需要数据目录。`server/index.ts` 移除 `GET/POST /api/ai/settings`、`POST /api/ai/test`、`POST /api/ai/jobs`，保留 `/api/ai/manual/document`、`/api/ai/manual/import` 和 `GET/DELETE /api/ai/jobs/:id`。`src/shared/aiEffects.ts` 删除 `AiProfile`、`AiSettings`，`aiRequestSchema` 去掉 `profileId`，`AiJob` 去掉尝试次数、超时与响应字节等进度字段。前端删除 `src/components/AiSettings.tsx` 及侧栏「设置」入口和页面，`src/workshop/AiComposer.tsx` 去掉模式下拉与 API 配置选择、精简等待提示，`src/components/ai.css` 移除配置页样式，`App.tsx` 帮助文案改为说明游戏只导出文档并校验上传内容、不会主动联系第三方服务。本机 `data/ai-settings.json` 按确认删除。生成文档内容、候选校验规则、草稿快照与整体撤销逻辑未变；旧导出文档的会话快照只少 `profileId`，仍可被当前校验接受。
- 验证：本轮重跑 `npm.cmd run check`（通过）、`npm.cmd test`（通过，9 文件、153 项）、`npm.cmd run build`（通过，构建标识 `5db6b29975b48068`）与 `npm.cmd run test:e2e`（通过，50 项），范围见「最近一次验证」。真人用网页端 AI 的完整往返仍待验证。
- 下一步：DEV-02 改用手动流程重做，DEV-01 不变；有发行需求时按 DEV-03 以构建标识 `5db6b29975b48068` 的源码重打 Windows 包。

### 2026-11-06 · 陷阱内容隐藏

- 基线：本地 `master`，HEAD 为 `aab62ab`；工作树含本轮与上一轮（移除 API 模式）的未提交改动。
- 进展：按用户要求，放置陷阱对其他玩家只广播「有人放置了陷阱」，内容直到被踩中才公开；地图上的陷阱对所有人只显示存在，连放置者也不能在触发前查看卡名。实测确认对局日志和事件本就不含放置的卡名（`src/engine/effects.ts` 放置分支只记录放置动作与格子，触发时才在 `onPlay` 结算里带 `card` 信息），泄漏点在视图与棋盘：`src/engine/game.ts` 的 `getPlayerView` 原先把自家陷阱的完整卡片实例发给放置者本人，改为按 `Trap.hidden` 投影——所有隐藏陷阱一律只输出 `{panel}`；`src/components/Board.tsx` 原先完全不渲染陷阱，新增与旗帜、炸弹、宝藏同级的 `▲` 标记，仅显示格子上有陷阱。地雷场地事件本就写入 `hidden: true`，随之同样只露存在。触发时的公开路径与旧存档、旧内容格式均未改动。补强 `tests/presentation.test.ts` 陷阱用例（放置者视图也只剩 `{panel}`，放置事件无卡名）。
- 验证：本轮重跑 `npm.cmd run check`（通过）、`npm.cmd test`（通过，9 文件、153 项）、`npm.cmd run build`（通过，构建标识 `5a1440224942d8f2`）与 `npm.cmd run test:e2e`（通过，50 项）。真人联机中对「放置者不能确认自家陷阱」的实际体验仍待 DEV-01 一并确认。
- 下一步：如需发行，按 DEV-03 以构建标识 `5a1440224942d8f2` 的源码重打 Windows 包。

### 2026-11-06 · Windows 预览包与文案盘点

- 基线：本地 `master`；本轮开始时 HEAD 为 `aab62ab`，此前两轮改动在盘点过程中被入库为 `f310ffc`（AI优化、对局优化），工作树只剩本轮文案与发布改动。
- 进展：按用户要求重打发布包并盘点说明文本。逐项核对 README.md、试玩说明.md、guest.html、启动游戏.cmd、游戏内「规则与指南」帮助页与工坊/AI 面板文案：无 API 直连、旧「设置」页等已移除功能的遗留描述；帮助页的星星 10/30/70/120/200、胜利数 2/5/9/14、执行预算 10,000 步、最多八席等数字与 `src/engine/game.ts`、`src/shared/types.ts` 常量一致。补齐两处与新规则相关的空白：`src/App.tsx` 帮助页「移动与胜利条件」新增陷阱隐藏说明、`试玩说明.md` 本版体验重点新增陷阱隐藏条目（随包发布）。版本保持 `0.1.1-preview.1`，重打后 ZIP 内 `VERSION.txt` 构建标识 `aa311c8799e0ddab`。`scripts/smoke-package.mjs` 按交接缺口记录改为修改 `seed-rest` 原生节点图并读回断言，失败路径改用 `taskkill /T /F` 终止进程树（此前 `child.kill()` 只杀外层 cmd，残留的包内 node.exe 曾占用 24766 造成下一轮冒烟误报「定义数 11≠10」）。
- 验证：文案改动后重跑 `npm.cmd run check`（通过）、`npm.cmd test`（9 文件、153 项）、`npm.cmd run build`（构建标识 `aa311c8799e0ddab`）、`npm.cmd run test:e2e`（50 项）与 `npm.cmd run package:win` + `node scripts/smoke-package.mjs`（通过，含原生图保存读回）。`release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 与重算的 `.sha256` 一致。真人双击新包的启动与试玩仍属 DEV-01、DEV-02 范围。
- 下一步：分发新 ZIP 后按 DEV-01、DEV-02 收集真人试玩与网页端 AI 往返反馈；提交本轮源码与文档改动。

### 2026-11-06 · 闪避简称统一为 evd 与角色手牌上限

- 基线：本地 `master`，HEAD 为 `f310ffc`；工作树含上一轮文案与发布改动，以及本轮源码、测试与文档改动，均未提交。
- 进展：按用户要求把闪避的简称统一到 `evd`，并给角色加手牌上限属性。
  - 简称：角色字段、`passive` 数值、`PassiveStat`/`Stat` 联合、状态修正属性名、脚本 `read`/`passiveModifier` 的 `stat`、节点配置 `stat`/`property`、「获取属性」输出端口、「调整属性」与常驻修正菜单、对象属性目录、标签表、CPU 战斗策略和防御选项值全部改用 `evd`；界面文案仍是「闪避」，卡面缩写本就是 `EVD`。战斗演出的事件名保持 `attack / defend / evade`（完整单词，不属于简称混用），对应 CSS 类与已存事件语义未动。
  - 兼容：新增 `src/shared/legacyStats.ts`，`validatePack` 入口统一升级旧内容（角色字段、`passive`、旧脚本、节点图配置与「获取属性」连线端口），只改这些固定位置，作者的变量名、结构字段名与作品 ID 保持原样；结构实例的「获取属性」端口跳过。旧房间走 `src/shared/content.ts` 的 `upgradeStoredDefinition`（升级 + 原有 `stripLegacyEffects`），并升级对局状态里的状态修正属性名与等待中的防御选项值；浏览器草稿在 `src/client/graphDrafts.ts` 读取时升级。`APP_VERSION`、`PROTOCOL_VERSION`、`CONTENT_VERSION`、`RULE_VERSION` 均未上调，旧存档因此仍能续局；升级只在保存时落地，不写回旧文件。
  - 手牌上限：角色新增 `handKeep`，默认 `DEFAULT_HAND_KEEP = 3`，语义是回合结束时可保留的手牌数，不是同时持有的容量——抽牌、生成与转交仍只受 256 张安全上限约束。`endTurn` 的弃牌改为按 `stat(s, id, 'handKeep')` 逐张询问，原先写死三张。可用常驻修正（礼物、旗帜、储备）改，也可用「调整属性」节点改；后者与生命上限同类，写入长期状态并随来源作品失效清除。`PlayerView.players[].handKeep` 由服务端给出结算值，手牌面板显示「N 张 · 回合结束保留 M 张」，侧栏显示 `▤ 手牌数/上限`，演出快照按角色属性加状态近似。`docs/RULES.md`、`docs/CREATION.md` 与游戏内帮助页同步。
  - 测试：单测 +6（见「最近一次验证」）；e2e 同步 3 处断言（常驻修正属性菜单 7 项、新角色手牌上限默认 3、防御选项与节点配置值用 `evd`）。
- 验证：`npm.cmd run check` 通过；`npm.cmd test` 通过（9 文件、159 项）；`npm.cmd run build` 通过（构建标识 `ff93ab3383adcdf1`）；`npm.cmd run test:e2e` 通过（50 项，exit 0）。本轮未跑 `package:win` 与包内冒烟，DEV-03 已改回待开始；本机 `data/` 里真实旧作品与旧对局的实机升级仍待人工确认。
- 下一步：需要发行时按 DEV-03 用 `ff93ab3383adcdf1` 源码重打包并重跑冒烟；提交本轮改动；DEV-01 试玩时专门走一遍「旧 `data` 目录 → 新版」的作品与存档升级。

### 2026-11-06 · AI 生成文档的规范重排

- 基线：本地 `master`，HEAD 为 `f310ffc`；工作树含前几轮未提交改动，本轮只动 `src/shared/aiEffects.ts`、`server/ai.ts`、`tests/ai.test.ts`、`docs/CREATION.md` 与本页。
- 背景：`cd111e2` 起交付给外部 AI 的规范一直是压缩写法——十余行密排短句塞进响应格式、快照结构、执行语义、类型与引用、动态配置等全部规则，节点目录又压成一行巨型 JSON。实测中模型在端口 ID、`config` 与 `values` 分工、执行线接线上更容易出错，上传被拒后要多跑一轮。按用户要求重新组织输出规范与各节点说明的叙述，不再以省 token 为优先。
- 进展：
  - `src/shared/aiEffects.ts` 新增模块级 `AUTHORING_GUIDE`，把正文按「1 响应契约 → 2 effects 快照结构 → 3 节点 config 与 values → 4 边 → 5 变量结构与类型 → 6 常量合法写法 → 7 端口随 config 变化 → 8 执行语义 → 9 只读图与子图 → 10 编写风格 → 11 返回前自查 → 12 示例」编号分节。规则改成照校验器写：第 11 节的 12 条自查逐条对应 `src/shared/graph/compiler.ts` 的 issue 文案；第 6、7 节补上原先缺失的约束（结构常量必须给全字段、null 只对 optional/any 合法、文本 ≤10000、嵌套 ≤16、执行出口只能单目标、数据输入单来源、`config` 里的 variableId / recordId / graphId / functionId 在 options 为空时取当前快照的素材 id 等）。
  - 资料块（原「## 13 本作品的资料」）由单行 JSON 改为逐行一条的 JSON 代码围栏：事件目录、对象属性（改成 `{"object":…,"properties":[…]}` 数组）、节点目录每行一个节点，并把便捷节点的 `help.example` 一并导出（此前只有 notes）。事件目录恢复列全全部 hook——卡片本体的事件图只允许 onPlay，但卡内储备是按独立储备效果校验的，按主作品过滤会把储备要用的事件参数说明删掉。
  - `server/ai.ts` 的 `manualDocument` 文档头不再复述响应契约（旧版与规范各写一遍、措辞不同），改为「任务说明」加「创作者用法」两段，明确交付方式、2 MB 上限与草稿变更后需重新下载；对话节标题不变。
  - 长度：测试夹具下 `aiSystemPrompt` 从 37 393 字符增至 46 497 字符（+24%），其中规范正文从 1 979 增至约 8 900，节点目录因补 example 与换行从 26 760 增至 28 220，其余是事件目录与对象属性的分块呈现；下载的文档再多加约 400 字符的文档头。文档是手动下载上传、回复上限 2 MB，这点增幅换一轮更少的返工。
  - `tests/ai.test.ts`：规范总长上限 40 000 → 52 000（防的是数据块膨胀，不是正文），新增断言要求出现「config 与 values 的分工」「返回前自查」两节，导出文档改判 `### 允许外部引用` 与「创作者用法」。`tests/e2e/ai.spec.ts` 无需改动。
  - 未改动：`aiRequestSchema`、`exchangeSchema` 等校验结构，`decodeAiEffects` 的 ID 映射与引用检查，候选校验、草稿快照、整体撤销，以及 `compactAiMessages` 的历史压缩。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、159 项）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `3f0d87d810d48323`；`npm.cmd run test:e2e` 通过（50 项，exit 0）。首轮 e2e 与后台构建并发导致 13 项 45 秒超时，单独重跑两次均全通过。真实模型上的效果未测，见 DEV-02。
- 下一步：DEV-02 用真实网页端 AI 跑一轮，记录 clarify 与校验失败次数并与压缩版对比；若仍偏高，优先补第 11 节自查清单和第 7 节的动态端口说明，而不是再加压缩短句。本轮改动与前几轮一起提交。

### 2026-11-06 · 数值与有限数值的转换节点

- 基线：本地 `master`，HEAD 为 `6b74d23`（前几轮改动已全部入库）；工作树只有本轮源码、测试与文档改动，均未提交。
- 背景：端口类型 `number`（数值，可为 ±∞）与 `finite`（有限数值）只有能否取无穷的差别，`assignable` 只允许 finite→number 单向兼容。数值结果接不进「重复次数」「抽牌数量」「常驻修正」等有限输入，创作时大量连线被「端口类型不兼容」挡住，只能靠绕路。按用户要求补一个显式转换节点，并在连线时自动接上。
- 进展：
  - 新节点 `kit:toFinite`「数值转换为有限数」（`src/shared/graph/convenience.ts`，分类「数值与逻辑/数值」，pure 且只读图可用）：输入 `value`（数值，可含 ∞）与 `posInf` / `negInf` 两个有限替代值（默认 ±1,000,000，与结算边界一致），输出有限数值。运行时在 `src/engine/graphConvenience.ts`：有限值原样透传，+∞ 取 `posInf`、−∞ 取 `negInf`，替代值本身不有限时报错回滚。端口说明补进 `src/workshop/portHelp.ts`。
  - 自动接线：`src/shared/graph/editing.ts` 的 `connectGraphPorts` 在数据连线中检测到「来源类型（去掉 optional 后）为 number、目标输入为 finite」时不再报「端口类型不兼容」，改为按「取出可选值」同样的方式在两点之间插入转换器节点；可选数值接有限输入会自动串「取出可选值」＋转换器两个节点。插入与两段新线在同一次编辑事务内，撤销一次整体回退。旧作 `legacy:` 连线不参与。
  - 校验：编译端仍拒绝未转换的 number→finite 直连（AI 候选、导入模板与手改 JSON 走这条路），`src/shared/graph/compiler.ts` 对这一组合给出带节点名的定向提示「端口类型不兼容：数值接入有限数值输入请使用『数值转换为有限数』节点」，其余类型对保持原文案。
  - 文档与 AI 规范：`docs/CREATION.md` 的两处无穷说明改为「自动插入转换器、替代值可改可连线」；`docs/ARCHITECTURE.md` 节点语言一节记录 editing.ts 的两类自动适配器；`src/shared/aiEffects.ts` 第 6 节补 kit:toFinite 的写法、第 11 节自查第 5 条改为「number 输出不得直连 finite 输入，自动插入不代替这一步」。
  - 未改动：`assignable` 矩阵、变量与结构类型、存档与内容版本、旧内容升级路径；节点库计数 40→41。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、161 项，+2）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `db12730297b19534`；`npm.cmd run test:e2e` 通过（51 项，+1）。首轮整套 e2e 有 1 项（与本轮无关的「inline content selectors…」）失败一次，单独重跑与整套第二次均通过，判为并发偶发；经管道命令回传 exit 1 属既有取码差异，以「51 passed」为准。手工在画布拖线验证的体验（含手机端只读图）仍并入 DEV-01 确认。
- 下一步：提交本轮改动；有发行需求时按 DEV-03 以 `db12730297b19534` 源码重打 Windows 包。

### 2026-11-06 · 单位与玩家对象类型统合

- 基线：本地 `master`，HEAD 为 `6b74d23`；工作树含上一轮（转换节点）与本轮改动，均未提交。
- 背景：`unit` / `player`（以及 `npc`）三种对象端口类型只有微小结合差异（旧 `assignable` 仅允许 player / npc → unit 单向），而属性目录九成重合，创作时事件单位接玩家操作、玩家列表接单位端口都要先摆一个「判断 / 转换对象类型」。按用户要求统合，类型区分改用属性标记。
- 进展：
  - 兼容矩阵：`src/shared/graph/types.ts` 导出 `creatureKinds`，`assignable` 对 unit / player / npc 之间任意方向放行；其余对象种类仍要求一致。`validValue`、连线检查、子图参数与变量赋值全部经由 `assignable`，一并放宽。
  - 属性目录：`src/shared/graph/registry.ts` 把 unit / player / npc 三份目录合并成同一份 `creatureProperties`（原 unit 列表 + 玩家专属 level / wins / norma / ko / recovery / position / home / hand / seat / turns / usedCard + 野怪专属 boss / defeats），并新增「是玩家 `isPlayer`」「是野怪 `isWild`（不含 Boss）」两个布尔标记；「是 Boss」沿用既有 `boss` 属性，避免重复端口。
  - 运行时：`src/engine/graphObjects.ts` 对三种引用按 ID 实际归属判定 isPlayer / isWild / boss；野怪读 `hand` 返回空值而不是崩溃；不适用的玩家字段（level / wins 等）走原有 `object[key] ?? null` 回退为空值。此前对不含该字段的引用读取会报「对象没有属性」，现在统一为端口存在、值可为空。
  - 语义边界：端口上仍显示「玩家 / 野怪」标签、引用 `$ref` 与存档里的类型不变，只是不再拦连线；只属于玩家的操作（抽牌、弃牌、移动、复活等）接到非玩家引用时结算仍按 `找不到玩家` 报错回滚（`src/engine/helpers.ts` 的 `player()`），需要作者自行用标记属性分支。`cast` 与 `kit:unitKind` 保留，用于精确收窄与分支。
  - 说明文档：`src/shared/graph/nodeHelp.ts`（cast）、registry 的「获取属性」描述、`docs/CREATION.md`「从对象开始」段、`docs/ARCHITECTURE.md` 节点语言段与 `src/shared/aiEffects.ts` 自查第 5 条同步；对象属性目录导出随 registry 自动更新。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、163 项，本轮 +2：类型互认与目录一致、标记与空值回退＋玩家操作运行时兜底）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `73c51f780686d1a1`；`npm.cmd run test:e2e` 通过（51 项，本轮未新增用例，既有「获取属性」用例在合并目录后行为不变）。旧作品、旧房间与浏览器草稿未做迁移：兼容只放宽不收紧，历史连线全部仍可编译。
- 下一步：两轮改动一并提交；DEV-01 人工试玩时顺带确认「事件单位直连玩家端口、用属性标记分支」的实际创作体验。

### 2026-11-06 · 卡片与角色明细互链、关联卡片区

- 基线：本地 `master`，HEAD 为 `6b74d23`；工作树含前两轮（转换节点、对象类型统合）与本轮改动，均未提交。
- 背景：按用户要求，角色明细要能跳到其 Hyper 卡、Hyper 卡明细跳回角色；效果中引用的其他卡片也要像「相关储备效果」那样汇总成「关联卡片」区并支持点击跳明细。
- 进展：
  - 统一链接层：`src/shared/contentLinks.ts` 新增 `authoredContentLinks` / `contentLinkMarkup`，同时解析 `[文字](reserve:id)` 与 `[文字](card:id)`（旧标记格式不变）；`collectContentReferences` 递归收集任意结构里的固定引用（`$ref: cardDefinition` / `reserveDefinition` 常量、`config.cardId` / `reserveId`、lookup 固定 ID），`collectDefinitionReferences` 汇总一个作品的说明、脚本与整份节点图文档。`src/shared/reserveLinks.ts` 保留旧导出名改为转发，调用方不受影响。
  - 文本生成：`src/shared/graph/text.ts` 的 `value()` 对卡片定义常量输出 `[id](card:id)`（储备常量沿用 reserve 标记）；`src/shared/effectText.ts` 里 giveCard 的「生成一张卡片「ID」」改成带 cardId 的链接片段，`ReserveTextPart` 类型改用 `ContentLinkPart`。手牌卡面（`HandCard`）仍只取 label 纯文本，不受影响。
  - 明细弹窗：`src/components/ContentDetails.tsx` 的浏览栈从 `ReserveDefinition[]` 泛化为 `Definition[]`，可在卡片、角色、储备之间多级跳转并「返回上一项」；链接渲染按 kind 解析（含跨作品引用他卡卡内储备）；生成的「相关储备效果」之外新增「关联卡片」区，收录效果引用的其他卡片，并在角色明细里列出其 Hyper 卡、在 Hyper 卡明细里列回所有绑定该卡的角色（带小标签）。跳转排除当前展示作品自身。
  - 只读节点图：`src/workshop/GraphEditor.tsx` `onReference` 签名改为 `(kind, id)`，双击写死卡片定义常量的节点（含 `config.cardId`）也能跳对应卡片明细；工坊编辑器不传该回调，行为不变。
  - 创作侧：复制作品时 `copyDefinitions` 现在同时重映射 card 链接与 reserve 链接；「查找作品 ID」对卡片也提供「复制卡文链接」；基本信息页在作者说明下补一行链接语法提示。
  - 文档：`docs/CREATION.md` 的子图/详情一段改写为同时说明 reserve 与 card 标记、关联卡片与角色↔Hyper 互链、只读图双击跳转；`docs/ARCHITECTURE.md` 内容接口一节新增互链机制段落。`src/shared/aiEffects.ts` 未动。
  - 兼容：不改内容 schema、版本与升级路径；旧作品没有 card 标记时明细展示与原来一致（此前未匹配的 `[x](card:y)` 文本本来就原样显示）。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、167 项，本轮 +4）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `76ba69cf6f5c7ddd`；`npm.cmd run test:e2e` 通过（52 项，本轮 +1，前台 exit 0）。e2e 新增用例覆盖「发放卡明细→关联卡片区跳目标卡」「角色↔Hyper 卡双向互跳」「作者说明 card 标记跳卡片」。真人界面体验（含手机端只读图双击）仍并入 DEV-01 确认。
- 下一步：与前两轮一并提交；有发行需求时按 DEV-03 以 `76ba69cf6f5c7ddd` 源码重打 Windows 包。

### 2026-11-06 · 清空已保存房间

- 基线：本地 `master`，HEAD 为 `6b74d23`；工作树含前三轮（转换节点、对象类型统合、明细互链）与本轮改动，均未提交。
- 背景：房主「开始游戏」页只有「继续房间」，没有清空入口。浏览器记住的凭证一旦失效（换浏览器、清站点数据、房间已被房主离开），`data/rooms.json` 里的房间就再也无人认领：房间码仍可能被别人加入、最多 16 间的额度被占、对局仍在被 CPU 代打。
- 进展：
  - `src/components/Play.tsx`：「已保存房间」区在「继续房间」下加一行「清空已保存房间（N）」文字按钮，点击先 `confirm` 再执行。房间列表从每次渲染直接读 localStorage 改为 `hostRooms` state，仅在未进房时随 `config`/`room`/连接状态重新读取（凭证失效那条路径会翻转 `connected`，因此列表也会刷新），清空成功后本地立即置空、下拉与「继续房间」一并隐藏。
  - `src/client/storage.ts`：导出 `SavedHostRoom`，新增 `hostRoomTokens(url)`（列出本机记住的全部席位凭证，含旧版 `forge-token:<url>` 单房间记录）与 `clearHostRooms(url)`（只删 `forge-host-rooms:<url>` 与 `forge-token:<url>` 两个键；访客按房间码存的 `forge-token:<url>:<roomId>` 不受影响）。
  - `server/rooms.ts` 新增 `clearRooms(tokens)`：按凭证解析出其归属房间并删除，未结束的对局一并中止；同房间其他席位只解除 `roomId` 并收到「房主已清空该房间，本房间已关闭」提示，其凭证仍归各自浏览器；本次交回的凭证对应会话一并丢弃，避免房间与席位只增不减；最后落盘并返回删除数。凭证只映射自己的房间，所以同一服务上其他浏览器记住的房间保留。
  - `server/index.ts` 新增 `DELETE /api/rooms`（body `{ tokens: string[] }`，zod 限 64 项、8–128 字符），沿用非 GET 请求需 `X-Forge-Key` 的本机鉴权。走本机 HTTP 而非 WebSocket，因此 `ClientMessage`/`ServerMessage`、`PROTOCOL_VERSION`、`APP_VERSION`、`CONTENT_VERSION`、`RULE_VERSION` 均未上调，旧存档、旧客户端与已保存房间续局路径不变。
  - 文案与文档：`README.md` 与 `试玩说明.md` 补清空说明和 localStorage 条目；`docs/ARCHITECTURE.md` 存档一节记录该接口、删除范围与对局中止语义。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、168 项，本轮 +1：`tests/rooms.test.ts` 覆盖只删凭证对应房间、保留其他房间、解除同房间席位归属与关闭提示、重复清空返回 0、重启后房间不再出现）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `f72b5f226753db11`；`npm.cmd run test:e2e` 共跑 4 次整套（52 项）：最后一次 52 项全通过，前三次各有 1 项 `tests/e2e/graph.spec.ts:41` 既有时序失败（见 DEV-04）；本轮扩展的用例四次都通过（清空后列表与入口消失、提示「已保存房间已清空」，另开浏览器用旧房间码加入被拒「房间不存在，请检查房间码」）。真机双击发布包后的清空体验仍并入 DEV-01。
- 下一步：与前几轮一并提交；DEV-01 试玩时走一遍「继续房间 → 清空 → 旧房间码失效」并确认多浏览器场景下只有本浏览器的列表被清；有发行需求时按 DEV-03 以 `f72b5f226753db11` 源码重打 Windows 包。

### 2026-11-07 · AI 编写说明去掉「网页端」限定

- 基线：本地 `master`，HEAD 为 `6b74d23`（AI优化&新属性）；工作树含其他会话的未提交改动，本轮只改文案。
- 进展：AI 编写只剩手动导出与上传一条路径，文案不再限定模型形态。`src/workshop/AiComposer.tsx` 面板开头改为「下载生成文档，手动交给 AI，再上传它返回的 JSON 文件……」；`server/ai.ts` 的 `manualDocument`「创作者用法」第 1 步改为「……全部内容交给 AI。」；`docs/CREATION.md`「AI 编写效果」改为「把整段内容交给 AI 即可。」；本页「最近一次验证」的一行标题与 DEV-02 同步去掉「网页端」。历史交接记录保留当时措辞。接口、生成文档结构、候选校验与撤销逻辑未变，测试用例未改。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、170 项）；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `4e9ccb45cd6ec94c`；按改动范围只重跑 `npx.cmd playwright test tests/e2e/ai.spec.ts`（1 项通过，该用例断言不依赖改动的句子）。整套 e2e 未重跑，按 DEV-04 的偶发项约定留给独占机器。
- 下一步：与其他未提交改动一并提交；DEV-02 实跑一轮时顺带确认新文案在真人手上无歧义。

### 2026-11-07 · 按当前源码重打 Windows 预览包

- 基线：本地 `master`，HEAD 为 `a9c0454`（AI优化&制卡优化），打包时工作树干净；打包后仅 `试玩说明.md`（发布日期）与本页未提交。`dist/` 与 `release/` 为忽略目录。
- 进展：按 DEV-03 用当前源码重打 `release/OrangeCustom-0.1.1-preview.1-win-x64/` 与同名 ZIP；版本号沿用 `0.1.1-preview.1` 未 bump，旧包被同名覆盖。ZIP 为 37,963,878 字节（36.2 MiB）、47 个条目：`dist/`（`client/index.html`、`guest.html`、资源、`server.mjs`）、`runtime/node.exe` v24.19.0、`node_modules/ws`、`docs/`、`licenses/`、`README.md`、`试玩说明.md`、`启动游戏.cmd`、`VERSION.txt`、`THIRD-PARTY-NOTICES.txt`；不含 `data`，也不含 `停止游戏.cmd`。`VERSION.txt` 的 Build 为 `4e9ccb45cd6ec94c`，与 `scripts/build-id.mjs` 按该提交源码重算的标识及 `dist/build-id.txt` 一致（该脚本只哈希 `src/`、`server/` 与两个 package 文件，`试玩说明.md` 的日期改动不进标识）。`试玩说明.md` 发布日期同步为 2026-11-07；随包复制的 `docs/DEVELOPMENT.md` 是打包当日的版本，不含本条记录。`release/OrangeCustom-0.1.1-preview.1-win-x64.zip.sha256` 按原「哈希两空格文件名」格式重写为 `688428d547a9838f9d9784d490e881ea9ea0ff0e95c68f7914a60b04a2da62dd`。
- 验证：`npm.cmd run package:win` 通过（内含 `tsc --noEmit` 与 Vite 构建）；`node scripts/smoke-package.mjs` 通过——空 PATH 下用包内 node.exe 启动 `启动游戏.cmd`，`/api/config` 的 build 与包内 `dist/build-id.txt` 一致、首页与访客页可取、示例内容 10 个、无凭证 POST 被拒 403、修改 `seed-rest` 原生节点图另存为 `smoke-graph-roundtrip` 后读回新增节点且 `scripts` 由图重建、房主端口 24767 提供 `/health` 与 `/join` 且不含 `/api/config`、`/api/quit` 后进程退出码 0。另从 ZIP 内解出 `VERSION.txt` 与 `试玩说明.md` 复核版本与日期一致，`Get-FileHash` 与 `.sha256` 一致。真人解压双击新包的首次启动与旧 `data` 迁移仍并入 DEV-01。
- 下一步：分发该 ZIP；DEV-01、DEV-02 按新包验收，DEV-04 的整套 e2e 仍留给独占机器。

### 2026-11-07 · 弃牌暗牌演出、「等待中…」文案、战斗窗口当前属性与内置「攻击提升」修复

- 基线：本地 `master`，HEAD 为 `82fbdfa`（发布：上一轮的 `docs/DEVELOPMENT.md` 与 `试玩说明.md` 发布日期已入库）；本轮改动全部在工作树，未提交。
- 背景：按用户反馈，对局里有四处不对。其一，弃牌没有弹窗：引擎在 `src/engine/game.ts` 的 `applyCommand` 弃牌分支与 `src/engine/effects.ts` 的 `discard` / 节点「弃置指定手牌」处只把卡送进弃牌堆，既不写日志也不带 `presentation`，而 `src/components/presentationQueue.ts` 的 `isPresentationEvent` 要求事件有 `presentation` 或掷骰/战斗类 `kind`，因此这些弃牌根本进不了演出队列。其二，未就绪时玩家状态写「演出中…」（`src/components/Play.tsx` 的动作面板标题与回合提示），站在玩家视角只是「还不能操作」，用演出术语描述很出戏。其三，战斗窗口两侧席位渲染整张 `CharacterCard`，其中的 ATK / DEF / EVD / REC 与生命上限取自角色定义的基础值，状态修正和常驻修正都不体现，只有单独的 `.battle-live-hp` 一行是当前 HP。其四（追加反馈），内置卡「攻击提升」在实机上完全没有效果、节点图是空的。
- 排查「攻击提升」：代码里的当前内置版本（修订 4）本身没问题——`src/shared/sample.ts` 用它发放一个战斗期储备，储备的常驻节点 `action:passiveModifier` 给 `atk +1`。坏的是本机 `data/library.json` 与 `data/rooms.json` 里存的副本：`seed-brave` 停在修订 2，`scripts` 只剩 `{ event: 'onPlay', body: [] }`，节点图只有一个入口节点，也没有 `inlineReserves`。成因是语句词表变化叠加旧操作清理：修订 2 的唯一语句是 `{ op: 'status', stat: 'atk', … }`，而 `op: 'status'` 与 `activate` / `effectRemaining` / `clearEffects` 一同被列进 `src/shared/content.ts` 的 `removedOps`，载入时 `stripLegacyEffects` 会把它整条删掉，于是效果被清空，再由 `upgradePackGraphs` 编译成只剩入口的图。「未编辑的内置副本应刷新为当前内置版本」的机制本来覆盖这种情况，但判定用的是副本的规范哈希，而这正是它当年发布后没被记录过的形态：实测其哈希 `de714e35…` 不在 `server/rooms.ts` 的 `legacySeedHashes`，也不在 `src/shared/legacySeedHashes.ts` 的 `preNativeSeedHashes`（同一库里的其他内置作品都已因哈希命中被刷新到修订 4），结果这一张一直是空的。另：同库里的 `seed-wanderer` 也停在修订 2，但角色数值与当前版本一致、只是说明文字旧，不影响对局，没有为它加哈希。
- 进展：
  - 弃牌演出（与抽牌同为暗牌）：`src/shared/types.ts` 的 `PresentationData` 新增 `{ type: 'discard'; actor; count }`。`src/engine/helpers.ts` 新增 `logDiscard(s, id, count)`，写「X 弃掉了 N 张卡片」并带 `discard` 演出，不带 `card` 字段、文本里不出现卡名。三个调用点：回合结束手牌整理（`src/engine/game.ts`）、效果「弃掉若干手牌」（`src/engine/effects.ts` 的 `case 'discard'`，整批弃完只发一条）与节点「弃置指定手牌」（同文件 `operation` 分支）。使用卡片和陷阱触发时的那次弃牌不补这条，仍由「使用卡片 / 触发陷阱」演出呈现；旗帜移除、陷阱放置与 `trapDiscard` 保持原样。视图里本来也只有弃牌堆张数（`discardCount`），没有堆内容，因此隐藏与实际信息一致。
  - 演出合并与呈现：`src/components/playbackSteps.ts` 把同一角色的相邻弃牌事件并进同一步演出（`count` 相加），日志逐条保留，与攻击合并伤害、同向资源合并、出卡合并费用同一做法；`src/components/GamePresentation.tsx` 沿用抽牌的牌背样式显示「X · 弃掉 N 张卡片」（`.cue-card-back.cue-discard-back`），`src/components/game-presentation.css` 用 `discard-flight` 让牌背向弃牌堆方向飞走。`presentationQueue.ts` 未改：弃牌演出取默认优先级 1 参与等待队列裁剪，仍阻塞选择，单步 1350ms。
  - 文案：`src/components/Play.tsx` 的动作面板标题与当前回合提示在未就绪（含战斗选择尚未与当前战斗窗口配对）时统一写「等待中…」；全仓库已无「演出中」措辞。
  - 战斗窗口当前属性：`src/shared/types.ts` 新增 `UnitCombat`（生命上限与 ATK / DEF / EVD / REC），`PlayerView` 的玩家与野怪各带可选 `combat`。实时视图由 `src/engine/game.ts` 的 `getPlayerView` 经 `src/engine/helpers.ts` 新增的 `combatDisplay`（走 `stat()`）结算，含状态修正与常驻修正；演出快照由 `src/shared/presentationState.ts` 新增的 `snapshotCombat()` 按角色基础值加状态修正近似，与快照里 `handKeep` 同一做法，既不把 `shared → engine` 的依赖环引进来，也不在每个事件的快照里重算常驻效果。`src/components/GamePresentation.tsx` 的战斗席位改为 `.battle-character`：`CardArt` 卡图 + 角色名 + `HP 当前 / 上限` + ATK/DEF/EVD/REC 胶囊，数值取 `combat`，缺字段时回退卡面数值；侧栏玩家明细的 ATK/DEF/EVD/REC 与生命上限同样改用 `combat`。`game-presentation.css` 里 `.battle-window .character-card*` 换成 `.battle-character*`，闪避残像与防御光晕动画的选择器一并改到新类名。
  - 内置副本刷新：`src/shared/legacySeedHashes.ts` 记录修订 2 被清空后的那个哈希；`server/rooms.ts` 把原先只覆盖 `seed-rest` / `seed-trip` / `seed-hyper` 三张卡的房间修复，改为按同一哈希判定遍历房间与对局冻结目录的卡片、角色、地图与储备四组，命中即替换为当前内置版本。判定仍是哈希精确匹配，用户编辑过的副本（修订号会被工坊 +1）与导入的同名作品不受影响。内容库这条路径原本就有，本轮补的是已保存房间这条。
  - 兼容：引擎事件本体、存档与 `APP_VERSION` / `PROTOCOL_VERSION` / `CONTENT_VERSION` / `RULE_VERSION` 均未上调。旧客户端读到 `discard` 事件时没有对应演出分支，只是不显示弹窗；新客户端读旧房间存档时，缺 `combat` 的玩家、野怪与旧快照按卡面数值显示，其余回放行为不变。副本刷新只发生在载入时：`library.json` 要等下一次工坊保存才写回磁盘，`rooms.json` 在房间有动作时就会重写。
  - 文档：`docs/RULES.md` 日志一段写明弃牌按暗牌处理、只公布张数，以及哪些弃牌由出卡记录体现；`docs/ARCHITECTURE.md` 视图一段写明 `handKeep` 与 `combat` 都由服务端结算、快照只做近似，另加一段写明旧语句被移除与未编辑内置副本的哈希刷新机制；本页能力表、验证表与待办同步。`试玩说明.md` 的本版体验重点补上弃牌弹窗与战斗面板当前属性两条，「从旧版升级」加一段说明没有改过的自带示例会在启动时自动更新、并举「攻击提升」为例；发布日期沿用 2026-11-07，随包发布。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、175 项，相对 `82fbdfa` +5）：`tests/presentation.test.ts` 新增一次批量弃牌只发一条暗牌演出且带实际张数、事件文本与 `card` 字段都不含卡名、同角色相邻弃牌并为一步且日志逐条、实时视图 `combat` 含状态与常驻修正而快照只做近似；`tests/rooms.test.ts` 新增旧「攻击提升」副本在内容库与已保存房间里都刷新为当前内置版本，并断言战斗中使用它让战斗攻击 +1。另用本机 `data/` 的副本目录实测 `RoomManager`：修订 2 副本的哈希 `de714e35…` 现已被识别，内容库里的 `seed-brave` 升到修订 4（2 个节点 + 卡内储备），续局房间 2DE580 的 `room.catalog` 与 `room.game.catalog` 同样刷新，战斗中使用后 `reserves` 出现 `seed-brave-reserve`、`stat(atk)` 从 1 变 2（排查用的临时用例已在提交前删除）。`npm.cmd run build` 通过，`dist/build-id.txt` 为 `d6b84b534bbb13bf`；`npm.cmd run test:e2e` 当前源码整套 52 项全绿、exit 0（含 `tests/e2e/presentation.spec.ts` 的 25 项，日志 `.cache/e2e-full3.log`；改前的连续两次整套也全绿，`.cache/e2e-full.log`、`.cache/e2e-full2.log`，见 DEV-04）。e2e 本轮新增/改写断言：弃牌弹窗只显示牌背与「弃掉 2 张卡片」且不含卡名、战斗席位显示 `ATK 4` / `EVD 1` 这类当前属性而非卡面数值、席位与动画选择器改指 `.battle-character`（用例数未变）。真人实玩的观感（弃牌弹窗节奏、390px 竖屏下战斗席位可读性、本机旧存档的「攻击提升」实际恢复）仍并入 DEV-01。Windows 预览包已按本轮源码重打（DEV-03）：`npm.cmd run package:win` 通过，ZIP 37,974,008 字节（36.2 MiB）、47 个条目、包内根目录 `OrangeCustom/`、不含 `data`，包内 `VERSION.txt` 的 Build 为 `d6b84b534bbb13bf` 并与 `dist/build-id.txt` 一致；`node scripts/smoke-package.mjs` 通过；`.zip.sha256` 重算为 `295819e7d3eb3d1f85f06bdd7e0129987cfe5117f31cc9adc1f09daa183848e6` 并与 `Get-FileHash` 复核一致；解包核对包内 `试玩说明.md`、`docs/RULES.md`、`docs/ARCHITECTURE.md` 都已含本轮文案（随包的 `docs/DEVELOPMENT.md` 是打包当日版本，不含本条记录）。真人解压双击新包的首次启动仍待验证。
- 下一步：分发这份 ZIP，DEV-01 用新包验收（含本机旧 `data` 下「攻击提升」是否恢复效果、弃牌弹窗与战斗窗口的实际观感）；提交本轮改动。

### 2026-11-07 · 明细超链接扩展到每一种作品

- 基线：本地 `master`，HEAD 为 `1592234`（显示修正&打包，上一轮的弃牌演出、等待文案、战斗窗口当前属性与内置副本修复已入库）；本轮源码、测试与文档改动全部在工作树，未提交。
- 背景：按用户反馈，只有卡片的作者说明能靠 `[文字](card:…)` / `[文字](reserve:…)` 跳明细，角色没有这套能力。实际有两处缺口：其一，明细弹窗遇到角色时只渲染 `CharacterCard`，角色自己的作者说明根本不显示，卡图段落里那段说明还是纯文本（`src/components/CharacterCard.tsx` 第 14 行），写了标记也只看见原文；其二，链接层 `src/shared/contentLinks.ts` 的 kind 只有 `card` 与 `reserve`，角色和地图既不能当链接目标、也不参与「关联作品」汇总，节点图里写死的角色 / 地图常量既不出链接标记也不能双击跳转。
- 进展：
  - 统一链接层：`src/shared/contentLinks.ts` 的 `ContentLinkKind` 改为直接等于 `ContentKind`（`card` / `character` / `map` / `reserve`），链接片段统一成 `{ label, kind, id }`（原来是两个各带 `cardId` / `reserveId` 的对象），新增 `isContentLinkPart`、`emptyContentReferences` 与 `definitionReferenceKind`（节点对象种类 `cardDefinition` / `reserveDefinition` / `character` / `map` → 链接 kind），删掉只有内部用到的 `isCardLinkPart` / `isReserveLinkPart`。`collectContentReferences` 按这张表收集 `$ref` 常量与 lookup 固定 ID，`collectDefinitionReferences` 另加作品字段钉住的关系：角色 `hyperId` → 卡片，地图 `wildIds` / `bossId` → 角色、`mineCardId` / `sporeCardIds` → 卡片。旧标记文本格式不变，未识别的 kind 仍原样显示。
  - 文本生成：`src/shared/graph/text.ts` 的 `value()` 对四种定义常量都输出对应 kind 的标记（原先只有卡片与储备），运行时实例引用（`$ref: player` 等）仍是纯文本；`src/shared/effectText.ts` 新增 `workLink(kind, id)`，旧脚本里 `giveCard` / `grantReserve` 等语句的 ID 片段改为统一结构。
  - 明细弹窗：`src/components/ContentDetails.tsx` 的 `resolve(kind, id)` 从 `catalog` 解析四种作品（储备仍保留卡内储备与跨作品卡内储备两条回退），作者说明对角色也渲染——`src/components/CharacterCard.tsx` 加 `withDescription` 开关，明细里传 `false`，卡图下不再重复一遍纯文本，改由带链接的「作者说明」段落呈现；「关联卡片」区改名「关联作品」，把卡片、角色、地图合并在一个区里、每条按 `contentWorkLabel` 标注是卡片 / 玩家角色 / 野怪 / Boss / 地图（`src/shared/labels.ts` 新增 `CONTENT_KIND_LABELS`、`CHARACTER_ROLE_LABELS`、`contentWorkLabel`），Hyper 互链的两个小标签保留，去重键从 `id` 改为 `kind:id`；原先那段只处理卡片与储备的 `renderParts` / 死代码 `definitionName` 一并简化。
  - 创作侧：`src/workshop/ReferenceBrowser.tsx`「查找作品 ID」现在列出卡片、角色（按玩家角色 / 野怪 / Boss 标注）、地图、储备效果与卡内储备，「复制卡文链接」对每种作品都可用（按 `item.kind` 生成标记），空结果文案改为「没有匹配的作品。」；`src/workshop/Workshop.tsx` 基本信息页的语法提示列出四种 kind，复制作品时 `copyDefinitions` 改为按 `part.kind` 重映射链接，四种标记都不会在副本里失效；`src/workshop/GraphEditor.tsx` 的 `referenceTarget` 与 `onReference` 放宽到 `ContentLinkKind`，只读图里双击写死角色或地图常量的节点也跳对应明细。
  - 兼容：不动内容 schema、`APP_VERSION` / `PROTOCOL_VERSION` / `CONTENT_VERSION` / `RULE_VERSION` 与升级路径。标记只是文本字段里的展示层写法，旧作品的 `card:` / `reserve:` 行为不变，旧 `.ojpack`、`library.json`、旧房间存档与浏览器草稿无需迁移；不含本轮字段的旧客户端读到新说明文本时，`character:` / `map:` 标记按原文显示，不会报错。
  - 文档：`docs/CREATION.md`「子图、模板和整理」一段改写为四种 kind 的链接语法、角色明细显示带链接的作者说明、「关联作品」合并三类作品并标注类型、地图按字段汇总野怪 / Boss / 布雷 / 孢子卡；`docs/ARCHITECTURE.md` 互链一段同步为新语法与收集范围，并写明不改版本、未识别标记原样显示。本页基线、验证表与 DEV-01 / DEV-03 / DEV-04 条目同步。`src/shared/aiEffects.ts` 未动（导出文档不含说明文本标记）。
- 验证：`npm.cmd run check` 通过（exit 0）；`npm.cmd test` 通过（9 文件、176 项，相对 `1592234` +1）——`tests/content.test.ts` 四种 kind 的解析、`character` / `map` 常量与 lookup 的收集、地图字段与角色 `hyperId` 的汇总（新用例）、节点文本对四种常量的标记输出，以及片段断言改为 `part.kind` / `part.id`；`npm.cmd run build` 通过，`dist/build-id.txt` 为 `1a555b46c796c9fa`；`npm.cmd run test:e2e` 整套 53 项全通过、exit 0（1.7 分钟，日志 `.cache/e2e-full-links.log`，`tests/e2e/graph.spec.ts:41` 本轮也通过）：新增用例断言角色明细的作者说明里 `card:` / `character:` / `map:` 三个链接分别跳到卡片、野怪与地图明细，以及地图明细的「关联作品」列出它按字段钉住的野怪与 Boss；既有互链用例改用「关联作品」区名并确认角色明细出现带链接的作者说明段。本轮未跑 `package:win` 与包内冒烟（源码改动只在展示层与工坊，仍按 DEV-03 下次发行时重打）。真人体验项并入 DEV-01：工坊面板复制四种作品的链接、只读图双击角色 / 地图常量（含手机端）。
- 下一步：提交本轮改动；有发行需求时按 DEV-03 以 `1a555b46c796c9fa` 源码重打 Windows 包；DEV-01 顺带验收本轮三处创作侧体验。

### 2026-11-08 · 优化项与 Bug 反馈表（独立工具，不随包发布）

- 基线：本地 `master`，HEAD 为 `7235f16`（关联卡优化），工作树为新增的 `tools/feedback/` 九个文件、`.gitignore` 一行忽略、`README.md` 开发段一句与本页改动，均未提交；未重打 Windows 预览包。
- 背景：按用户要求加一套记录优化项与 Bug 反馈的电子表格系统，要求与游戏本体独立、不参与打包：开发者用视觉界面记录，agent 确认条目并在有更新 / 优化时更新状态。此前试玩发现只散在「待办」表里，缺一个能记现象、复现步骤、验证凭据并跟踪状态流转的地方。
- 进展：
  - 位置与隔离边界：新增 `tools/feedback/`（`lib.mjs` 字段定义与读写、`serve.mjs` 本机服务与接口、`cli.mjs` 命令行、`selftest.mjs` 自检、`web/` 三份前端、`打开反馈表.cmd` 启动脚本、`README.md` 说明）。只用 Node.js 内置模块，零第三方依赖、无构建、不需要 `npm ci`。检查过四条边界确认它不进游戏：`tsconfig.json` 的 `include` 只有 `src`/`server`/`tests`，`vitest.config.ts` 只收 `tests/**/*.test.ts`，`playwright.config.ts` 的 `testDir` 是 `tests/e2e`，Vite 入口是根目录两份 HTML——`tools/` 不进类型检查、单元与 e2e、也不进前端产物；`scripts/build-id.mjs` 只哈希 `src`、`server` 与两个 `package.json`，`scripts/package-win.mjs` 按白名单复制 `dist`、`node_modules/ws`、包内运行时、`licenses`、根目录三份文件与 `docs/`（工具说明放在 `tools/feedback/README.md` 而不是 `docs/` 正是为了不随包发），都不含 `tools/`。没有改 `package.json`（它参与构建标识哈希，加一条 script 会让标识漂移并要求重打包），命令一律直接 `node tools/feedback/…`。
  - 数据（只留本机，已忽略）：`tools/feedback/data/` 下 `feedback.json` 本体（`{ version, rev, updatedAt, items[] }`）、`feedback.csv` 每次保存自动重写的镜像（带 BOM，Excel/WPS 可直接开）、`journal.jsonl` 只追加的处理流水（删掉的条目也可回溯）。所有写入走 `mutateStore`：`.lock` 以 `O_EXCL` 抢跨进程排他锁（超过 15 秒视为残留自动清理）、临时文件加 `renameSync` 原子替换、写前先读最新，所以界面、命令行与 agent 手改 JSON 三方不会互相覆盖；每次写 `rev` 自增，界面据此判断磁盘上是否有更新的版本。
  - 字段与状态：18 列（编号、状态、类别、严重度/优先级、标题、涉及模块、来源、报告人、环境/设备、现象与需求、复现步骤 / 期望、对应待办、修复标识、验证方式与结果、提出日期、确认人、最近更新、处理记录），列定义只维护在 `lib.mjs`，界面表头与下拉候选由 `GET /api/meta` 下发。「涉及模块」沿用本页能力表并补了「测试与自动化」，与 `docs/DEVELOPMENT.md` 的 `DEV-0x` 用「对应待办」列挂钩。状态为 待确认 → 已确认 → 处理中 → 待验证 → 已完成 → 已发布（另有 暂不处理 / 重复），口径对齐本页「源码已实现 / 检查通过 / 人工验收 / 已打包」：改完没真人复验用「待验证」，验收过才「已完成」，随包发出才「已发布」。首次离开「待确认」自动写确认人，状态变化与补充说明都会追加处理记录，`cli.mjs check` 与界面行内 ⚠ 会提醒「已解决但缺修复标识 / 验证方式」这类信息缺口。
  - 视觉界面：`node tools/feedback/serve.mjs --open` 打开 `http://127.0.0.1:24570/`（`--port` / `FORGE_FEEDBACK_PORT` 可改，与游戏的 24566 / 24567 不冲突），或双击 `tools/feedback/打开反馈表.cmd`。网格界面：单元格直接编辑（回车 / 移出即存、Esc 取消、Tab 跨列）、状态下拉带颜色、多行格子自动增高、行首「详」开右侧抽屉看完整字段与处理记录时间线并追加记录、「＋ 新增记录」或 Ctrl+Enter、状态计数条 + 类别 / 严重度 / 模块 / 报告人筛选 + 关键词搜索 + 点表头排序 + 默认「只看未处理完」、右上角署名、导入 / 导出 CSV、5 秒轮询自动带入界面外的改动（正在编辑时只提示不重绘）。
  - 命令行（agent 用的那套）：`cli.mjs list / show / add / update / confirm / progress / resolve / close / publish / wontfix / duplicate / note / delete / stats / check / export / import`；`--by` 署名、`--note` 追加处理记录、`--data` 或 `FORGE_FEEDBACK_DATA` 指数据目录，多行内容里写 `\n` 即换行，服务在不在都能用。导入按编号合并（编号为空视为新记录），`--replace` 才是整表替换。
  - 文档与待办：`tools/feedback/README.md` 写开发者的记录流程与 agent 的状态更新序列；根 `README.md` 开发段加一行入口；本页新增「反馈表工具」能力行与验证行，DEV-01 / DEV-02 的完成条件改为发现逐条进反馈表，新增 DEV-05 跟踪这套流程第一次跑通。
  - 启动脚本踩坑并修好：`tools/feedback/打开反馈表.cmd` 最初写成 UTF-8 + LF 换行，用户双击实测报 `'/d' 不是内部或外部命令`、`系统找不到指定的路径。` 与 `'鍙嶉…' 不是内部或外部命令`——cmd 批处理要按 CRLF 解析，否则 `cd /d "…"` 会被拆成两条；GBK（936）代码页下正文里的 UTF-8 中文还会被当成命令名。现改为与游戏本体 `启动游戏.cmd` 同一套写法：`chcp 65001 >nul` + 正文纯 ASCII + CRLF、无 BOM，`node "%~dp0serve.mjs" --open` 用绝对路径定位脚本、不再依赖 `cd`。
  - 首条记录：本机 `tools/feedback/data/` 用 `cli.mjs add` 写入 FB-001（`tests/e2e/graph.spec.ts:41`「inline content selectors and infinity controls persist…」的偶发 45 秒超时，状态待确认、类别 Bug、严重度一般、涉及模块「测试与自动化」、对应待办 DEV-04，现象与复现步骤取自本页 DEV-04 条目），不是示例数据；界面走查用的记录都在 `.cache/feedback-ui-check-data/` 隔离目录里。
- 验证：`node tools/feedback/selftest.mjs` 通过（20 项：新建编号与默认值、CSV 镜像与处理流水、状态变化写确认人与记录、只追加记录不改字段、CSV 往返保换行与处理记录、按编号合并与整表替换导入、宽松表头、界面外手改不覆盖、缺编号 / 重复编号补全、损坏 JSON 报错带路径、未知状态保留并提醒、删除留流水、按状态类别计数）。接口实测通过：`/healthz`、`/api/meta`、`POST /api/items`、`PATCH /api/items/:id`、`POST /api/items/:id/note`、`DELETE`、`/api/export.csv`、`POST /api/import`，缺编号与未知地址 404、空 CSV 与坏 JSON 400、`../../package.json` 越界读取 404、未知字段与试图改 `id` 被忽略；服务运行中用 `cli.mjs` 加一条后接口能立刻读到（跨进程读写互通）。界面用本机 Chrome 走查 27 项全通过、控制台无报错（隔离数据目录 `.cache/feedback-ui-check-data/`，验证脚本 `.cache/feedback-ui-check.mjs`，两者都在忽略目录）：渲染 19 列表头、默认只显示未处理完、新增行即时落盘、状态下拉着色、抽屉 16 个字段与追加记录、搜索与开关、按编号正反排序、界面外新增被轮询带入、界面导入 CSV、CSV 镜像与流水同步。走查中发现并修掉两处真问题：关闭的抽屉因 `display:flex` 覆盖 `hidden` 仍在屏幕上挡住点击（补 `[hidden] { display: none !important; }`），以及浏览器默认取 `/favicon.ico` 造成控制台 404（服务改为回一段 SVG）。加入工具后 `npm.cmd run check` 与 `npm.cmd test` 重跑均通过（9 文件、176 项，与上一轮一致），`scripts/build-id.mjs` 重算仍为 `1a555b46c796c9fa` 且与 `dist/build-id.txt` 一致（证明工具不影响构建标识）；`git status --porcelain -uall` 与 `git check-ignore -v` 确认只有 9 个工具文件待入库、`tools/feedback/data/` 三份数据文件被忽略。默认端口 24570 与默认数据目录单独验过一次：`/healthz` 报的 `dataDir` 就是 `tools/feedback/data`，空表读回 `rev 0`、写一条后 `feedback.json`、CSV 镜像与流水三个文件都生成且都被忽略。写入 FB-001 之后 `cli.mjs list` / `check` / `stats` 输出正常（1 条待确认、无提醒）。未跑：`npm.cmd run build`、`npm.cmd run test:e2e`、`package:win` 与包内冒烟（本轮未改游戏源码与打包清单）；真人用界面记一条反馈的体验待并入 DEV-01、DEV-05。
- 下一步：提交本轮改动（`tools/feedback/`、`.gitignore`、`README.md`、本页）；按 DEV-05 把 FB-001 与试玩中新发现走完「确认 → 待验证 → 已完成」，交接里引用编号（如 FB-001 已完成）。若以后要把反馈表随包发布，需要同时改 `scripts/package-win.mjs` 的复制白名单（当前不含 `tools/`），并注意它的打包遍历会跳过任何名为 `data` 的目录。

### 2026-11-08 · 按反馈表修复与优化（FB-001…FB-014）

- 基线：本地 `master`，HEAD `0aea74f`（反馈表工具），本轮 29 个修改文件与 2 个新增文件在工作树，未提交，未重打 Windows 预览包。
- 背景：用户要求「按照反馈表格中的内容进行修复与优化」。本机反馈表共 14 条（4 Bug、10 优化，含运行中新记的 FB-014），按严重度 FB-002/005/006 → FB-013/009/011/004/003/008 → FB-012/010/007/001/014 逐条 confirm → 修复 → resolve；close 留待 DEV-01 真人复验。
- 进展：
  - FB-002（弹窗被吞）：`src/components/presentationQueue.ts` 把 `roll` 演出优先级提到 2，新增 `unprioritized()` 把掷骰、norma、boss、battleEnd、victory 排除出裁剪候选，无候选时停止裁剪——事件密集时骰子弹窗不再被裁掉后「状态直接结算」。
  - FB-013（战斗属性显示）：`src/engine/helpers.ts` 的 `log()` 统一以 `capturePresentation(s, id => combatDisplay(s, id))` 写快照（`src/shared/presentationState.ts` 增加第二个参数，缺省仍回退旧近似），战斗中的储备（如内置「攻击提升」）与常驻修正直接进入演出快照，席位不再先显示虚值再归位。
  - FB-004（效果来源）：`helpers.ts` 的 changeStars / healHp / changeHp / damageHp / adjustHp / drawCards 增加来源参数并写入 `presentation.source`；`presentationOrigin(s, sourceId)` 把作品 ID 格式化为「卡片/玩家角色/地图「X」」，`effects.ts` 按 currentSource 传入，`fields.ts` 的轮次收入/空袭/再生/慈善/炸弹与 `game.ts` 的宝藏、六种格子任务各自带标签。`PresentationData` 的 `resource`/`draw` 变体新增可选 `source`，`GamePresentation.tsx` 在星星、生命、抽牌弹窗与伤害结算行显示「来源 · X」，跨来源合并不硬贴单一来源（`presentationQueue.ts`、`playbackSteps.ts`）。
  - FB-014（骰子显示）：`PresentationDice.tsx` 结果行改为主行「最终值 N」大字号（`.cue-result-final`）、副行「骰点 N / 骰子合计 N」小字号（`.cue-result-raw`），样式在 `game-presentation.css` 含移动端覆盖；文本兼容既有断言。
  - FB-012（战斗空窗等待）：`GamePresentation.tsx` 计算 `battleSettled`（战斗窗口任一方 HP ≤0），空窗不再渲染「等待战斗选择…」；`Play.tsx` 提示条同条件写「战斗结算中…」。
  - FB-006（视角跟随）：`src/components/useBoardCamera.ts` 新增 `followKey`（回合 + 当前落脚点），回合玩家移动期间每个落脚重新居中视野、只平移保留缩放、定时器驱动短缓动（可在假时钟下推进）；`Board.tsx` 传入 `followKey` 与 `movementStepMs(movement)`。
  - FB-005（断网提示）：等待室席位行标「已断线」；对局顶部 `role="status"` 横幅「X 已断线 · CPU 正替其操作，重连后交还」；席位进出经 `notify` 提示。样式在 `styles.css` 本轮批次块。
  - FB-007（踢出）：`ClientMessage` 新增 `kick`，`server/rooms.ts` 仅房主可移出等待室席位与任意时刻观众（对局中玩家席位锁定、房主不能移自己），被移方收 `KICKED_MESSAGE` 并清房间归属；`src/client/useRoom.ts` 收到该消息退回加入页。UI：席位行与观众条「移出」按钮。
  - FB-008（观战）：`ClientMessage` 新增 `watch`，房间 `spectators` 名单（≤16）、`RoomView.spectator/spectators`；非席位连接按只读 `PlayerView` 下发（无人手牌、无私有选项、无席位卡组），不参与 CPU 等待判定；主应用与访客加入页均有「观战」入口，对局页「观战中」徽标、隐藏手牌与操作坞、显示观众条；观战 token 与席位 token 分开存（`forge-watch:` 前缀）。
  - FB-009（思考限时）：`ClientMessage` 新增 `timer`（房主，15–120 秒或 0 关闭），`Room` 带 `turnTimer/pendingTimer/takeover`，`rooms.tick()` 对超时的人类待操作记「超过思考时间，本回合剩余操作由 CPU 接管」事件并接管、回合指针移走或改设置即交还；`RoomView.turnTimer/pendingTimer.deadline` 下发，UI 有房主限时下拉、房间信息 chip、待操作端倒计时（≤10 秒红色告警）。
  - FB-010（黑夜模式）：新增 `src/client/theme.ts`（默认跟随 `prefers-color-scheme`，手选写 localStorage `forge-theme`）与 `src/theme-dark.css`（`html[data-theme="dark"]` 覆盖外壳、对局、演出弹窗、工坊与节点图），`main.tsx`/`guest.tsx` 在既有样式后引入；App 侧栏底部与访客顶栏各一个切换开关。
  - FB-011（导出所选）：`Workshop.tsx` 批量管理条新增「导出所选」，`encodePack` 只打包所选作品为「作品导出（N 项）.ojpack」。
  - FB-003（日志可读性）：`styles.css` 日志正文 13px/1.55、时间与来源行 10px、条目 padding 加大；观战横幅、限时倒计时、来源胶囊、席位离线标签等新样式统一放在文件尾「2026-11-08 反馈表批次」块。
  - 协议与兼容：三个新消息类型与四个新可选字段都是判别联合新分支 / 可选字段，`hello` 的构建标识校验本就要求同版本配对，`PROTOCOL_VERSION` / `APP_VERSION` / `CONTENT_VERSION` / `RULE_VERSION` 未上调；旧 `rooms.json` 缺新字段照常加载。
- 验证：`npm.cmd run check` 通过。`npm.cmd test` 9 文件 181 项全绿（本轮 +5：presentation 2 条、rooms 3 条，presentation 的旧「快照只做近似」断言按 FB-013 口径改写）。`npm.cmd run build` 通过，`dist/build-id.txt` 为 `8f6813077c1bc952`。`npm.cmd run test:e2e` 整套 59 项连续三轮全绿、exit 0（`.cache/e2e-full1.log`、`.cache/e2e-full2.log`、`.cache/e2e-full3.log`，后两轮跑在最终构建上）；本轮新增 6 条 e2e（app.spec 3 条 + presentation.spec 3 条）并扩展 1 条战斗断言，FB-001 加固后 `graph.spec.ts --repeat-each=2/3` 与整套均绿。`node tools/feedback/cli.mjs resolve` 已把 14 条写入「待验证」，`check` 无提醒。未跑：`package:win` 与包内冒烟（本轮未重打包）；真人复验在 DEV-01。
- 踩坑记录：e2e 的 `graph.spec.ts:41` 三轮排查确认根因是保存 toast 遮挡 + 视口漂移，修复在用例侧（关 toast → 点「适应画布」复位 → 等 `selected` 再按键 → 检查器按钮兜底，每步限时），未动引擎与节点编辑器，DEV-04 关闭。Playwright 假时钟只按虚拟时间触发 `setInterval`，镜头动画因此从 rAF 改为 25ms 定时器驱动；FB-006 的 e2e 也相应分两段 `clock.runFor`（先触发落点定时、再推进动画）。受限会话里 `pwsh -File` 不在 PATH、无 BOM 的 UTF-8 脚本会被 GBK 误读——脚本改由当前会话 `Get-Content -Encoding UTF8` + `Invoke-Expression` 执行。
- 下一步：提交本轮 31 个文件与本页 / `试玩说明.md` / `docs/ARCHITECTURE.md` 改动；DEV-01 真人按每条「验证方式与结果」复验后逐条 `cli.mjs close`；下次按 DEV-03 以 `8f6813077c1bc952` 重打 Windows 预览包时，这 14 条才算真正走到「已发布」。
- 更正（同日复验后）：本条目把 FB-001 根因记为「保存 toast 遮挡 + 视口漂移」并不准确——当晚整套 61 项里它仍复发，失败探针显示真因是 React Flow 12 偶发漏测节点尺寸、节点被留在 `visibility: hidden`（画布看似空白、点击落到背景）；toast 与漂移只是加重因素。产品侧修复见下一条交接记录。另外 FB-002/004/008/009/010 五条被真人复验打回，二次修复同样见下一条。

### 2026-11-08 · 反馈表复验回炉（FB-001/002/004/008/009/010 二次修复 + 新增 FB-015/016）

- 基线：开工时本地 `master`，HEAD `f109919`（第一轮 FB 批次已入库）；本轮 22 个修改文件已随 `2ec972a` 入库，未重打 Windows 预览包。
- 背景：真人复验后反馈表更新为「已完成 6、处理中 5、待验证 3」（新提 FB-015/016 前）：FB-003/006/007/012/013/014 通过关闭；FB-002/004/008/009/010 打回并写明现象（弹窗仍会被吞且「切过标签页后下一次行为失去弹窗」、弃牌没有来源且不必显示「来源」二字、观战端直到轮到主视角才刷新、超时接管后骰子仍等手动甚至再开倒计时、黑夜模式一部分元素仍浅色/文本过淡）。本轮逐条二次修复，另在整套 e2e 里抓住 FB-001 的复发并用探针锁定真因；复验时真人还新提两条——FB-015「经常在屏幕下方出现『消息格式无效』但不影响对局」与 FB-016「移动被选择打断时希望轨迹继续显示、分叉口显示全部可能路线」，本轮一并处理。
- 进展：
  - FB-001（真因修复，产品侧）：给用例加失败探针（视口 transform、节点 inline `visibility`、`elementFromPoint` 链、toast 状态）后连抓两次同态——节点被 React Flow 留在 inline `visibility: hidden`（未初始化/未测量态），画布看似空白、点击全部落到 `react-flow__pane`、选中永远建立不起来，键盘与检查器按钮都无从生效；`--repeat-each=4` 3 败复现。`src/workshop/GraphEditor.tsx` 新增：图内容变化后延迟 250ms 对全部可见节点补一轮 `useUpdateNodeInternals`（React Flow 官方的重新测量入口，真实用户同样受益）；用例侧保留关 toast、「适应画布」复位、必要时把节点盒撑动 1px 唤醒 ResizeObserver、等 `selected` 再按键、检查器「删除选中节点」兜底、每步限时与 70 秒预算，并在报错信息里保留探针 JSON。修复后 `--repeat-each=4` 全绿。
  - FB-002（切标签页吞弹窗 + 随机丢）：`useGamePresentation` 的「等待重连快照」此前被 `online && !hidden` 的合并参数污染——切走标签页也会被标记成断线，切回后的第一份快照被当断线追赶整个跳过（演出被吞）。现在签名拆成 `online` 与 `hidden` 两个参数，只有真断线置 `awaitingSnapshot`；`useSynchronizedPresentation` 相应传参。
  - FB-008（观战端不刷新）：同一条根的另一面——切回前台后旧逻辑完全静默，看起来就是「一直到下一次有人行动才跳变」。`useSynchronizedPresentation` 新增：切回前台时补播切走期间最近 8 条事件的演出（以切回时的实时快照为基础重放，随后照常追平），观战与本机视角一致受益；`Play.tsx` 的断线横幅与侧栏「已断线 · CPU 代打 / CPU 控制」改读实时 `incoming` 快照，不再被演出队列滞后拖住。
  - FB-009（接管后仍手动掷骰）：两头修——`rooms.ts` 的演出确认门控跳过被接管席位（`room.takeover.playerId`），其浏览器停在自己的手动掷骰弹窗不再卡死 CPU 代打；`useGamePresentation.ownRoll` 排除 `cpu`/`disconnected` 的出手者，被接管席位的骰子弹窗即使手动掷骰开着也自动投出。
  - FB-004（来源）：`logDiscard` 增加来源参数，`types.PresentationData` 的 `discard` 变体加可选 `source`；回合结束整理标「回合结束弃牌」、效果弃牌/指定弃卡标作品来源；`GamePresentation` 弃牌弹窗显示来源行，星星/生命/抽牌来源胶囊去掉「来源 · 」前缀直接显示来源名；`playbackSteps` 跨来源合并弃牌不硬贴单一来源。
  - FB-010（黑夜模式）：根因是 `minimal.css` 在非对局页用高权重选择器（0,3,1）把输入控件刷成白底、灰字 `#626a75`，盖过了 `theme-dark.css` 的通用覆盖——联机表单、工坊编辑页、节点图内输入框全部中招。`theme-dark.css` 追加同结构高权重覆盖（深色输入/边框/占位符、灰字转 `#9ba596` 系），并补 React Flow 小地图与控制条的深色变量（`--xy-minimap-*`、`.react-flow__minimap/__controls`）。用隔离数据目录（`.cache/dark-check-data`）起 24788/24789 实例、Playwright 以 `forge-theme=dark` 实拍概览/表单/规则/编辑/节点图/对局/工坊列表七页巡检（`.cache/screenshots/dark/`，脚本 `.cache/dark-visual.mjs`），修复后逐页核对无残留浅色面与低对比文本。
  - FB-015（「消息格式无效」）：`server/index.ts` 的 zod 判别联合此前漏了 `presented`——但 `src/client/useRoom.ts` 每前进一步都发 `presented` 回报、`server/rooms.ts` 消费它做 CPU 演出门控，正式服务上一条回报即被 zod 拒成「消息格式无效」toast（屏幕下方、不影响对局），门控也形同虚设；隔离单测直接调 `manager.handle` 绕过 zod，所以一直没暴露。白名单补上 `presented`（gameId/revision/seq/watching）后 e2e 探针（直连 `/room` 发 `presented` 断言不再收该错误）通过。
  - FB-016（轨迹常驻/分叉全路线）：`Board.tsx` 原来只在 cue 播放移动的几帧画 `movement-trail`，演出结束或被选择打断进等待即消失。新增：被「是否停留 home / 分叉 path / 虫洞 warpNode」这类中断性选择挡住时，用本回合 `move` 事件重建 `walkedPath`、以淡一档虚线（`movement-trail-held`）常驻；遇 `path` 分叉从落脚点把每条可选路线画成更淡虚线（`movement-trail-fork`）。`game-presentation.css` 加两类样式。standby 回到掷骰等待时收起，避免与「移动结束轨迹消失」的既有时序冲突。
- 验证：`npm.cmd run check` 通过。`npm.cmd test` 9 文件 181 项全绿（两条旧弃牌断言改为带来源、FB-009 用例补滞后的确认不阻塞、FB-008 用例补掉线标记下发）。`npm.cmd run build` 通过，`dist/build-id.txt` 为 `bffa9d545726938c`。`npm.cmd run test:e2e` 整套 63 项连续两轮全绿、exit 0（`.cache/e2e-r4a.log`、`.cache/e2e-r4b.log`，都跑在最终构建 `bffa9d545726938c` 上；本轮 presentation.spec 新增「切标签页往返后下一次弹窗仍出现」「CPU 接管席位自动掷骰」「中断选择期间轨迹常驻与分叉全路线」三条、app.spec 新增「服务端接受 presented 回报」一条，FB 组合用例补观战端 CPU 回合刷新断言、来源文案断言更新）；`graph.spec.ts --repeat-each=4` 全绿（`.cache/graph-run7.log`，修复前 4 轮 3 败、探针日志 `.cache/graph-run5/6.log`）。反馈表：5 条打回项重新 `resolve`、FB-001 追加探针真因与产品侧修复、新提的 FB-015/016 走「确认→处理中→resolve」，全部标到「待验证」（修复标识统一追平为 `bffa9d545726938c`）；`check` 无提醒。未跑：`package:win` 与包内冒烟（未重打包）；真人复验仍在 DEV-01。
- 踩坑记录：第一轮把 FB-001 归因于 toast 遮挡属于误判——force 点击对被 `visibility: hidden` 的节点同样落空，三轮兜底都救不回来；教训是偶发用例先给断言失败路径加状态探针再下结论。`npm.cmd run check` 失败时后续 `&&` 链里的 build 不会产出新 dist，Playwright 会静默跑旧包（本轮一度因此以为产品修复无效），取码时要分开确认。React Flow 的节点测量走 ResizeObserver，`visibility` 翻转不产生尺寸变化，一旦错过不会自行恢复，必须 `updateNodeInternals` 或真实 resize 唤醒。FB-016 首版常驻过头（无条件保留 `walkedPath`）连带打断 4 条既有动画用例——它们断言 standby 可再掷骰时 `.movement-trail` 计数 0；收窄为「仅中断性选择挡住时常驻」后既满足需求又不破坏既有时序，是「新增表现层行为要顺带核对既有用例的隐含假设」的又一例。`presented` 这类「客户端发、服务端消费、但被入口 zod 漏掉」的缺口，单测绕过入口校验就抓不到，务必配一条走真实 socket 的 e2e（本轮 FB-015 已补）。
- 下一步：真人按反馈表「验证方式与结果」复验现处「待验证」的 10 条（本轮二次修复的 FB-001/002/004/008/009/010/015/016 加上一轮未 close 的 FB-005/011）后逐条 `cli.mjs close`，连同已完成的 6 条一起随下一版发布包 `publish`；按 DEV-03 以 `bffa9d545726938c` 重打包。

### 2026-11-08 · 反馈表第三波（FB-016 返工 + FB-019 标签 + FB-017 可用卡片次数；FB-018/020/021 确认排期）

- 基线：开工时 HEAD `9cd7187`（上一波文档微调）；本波实质改动 34 个文件已入库 `3f0c409`，本页随后的基线/验证/交接更新随文档提交入库；Windows 预览包仍未重打。
- 背景：真人复验后反馈表出现新一波：6 条 close（累计已完成 13）；FB-016（移动轨迹）再次打回——「已经移动的部分有显示轨迹，但移动剩余部分的轨迹仍未显示」；并新提五条需求：FB-017 角色属性「可用卡片次数」（轻微）、FB-018 卡组效果节点（一般）、FB-019 作品标签（一般）、FB-020 卡片触发系统（轻微）、FB-021 骰子常驻效果节点（一般）。
- 进展：
  - FB-016 返工：中断选择时除走过的路（淡一档）外，`Board.tsx` 按剩余步数（视图 `movement`，BFS 深度上限 8）从落脚点枚举所有可能的继续路线、去重成边并集画成更淡虚线（`movement-trail-future` + CSS）；e2e 扩展断言停留选择与分叉两种中断下剩余路线均非空。
  - FB-019 标签：`ContentBase.tags?: string[]`（schema ≤16 个、每项 ≤24 字，不上调 CONTENT_VERSION，旧作品缺省无标签）；对象属性表给角色定义/卡片定义/卡片实例暴露「标签」（卡片实例回落到定义）；「计算/比较」新增 `contains` 运算（列表含值/文本含子串，effects 与图编译端口类型同步）、「按属性筛选对象」新增包含/不包含比较（`graphConvenience.matches` + registry 校验与 compare 端口类型放宽）；工坊基本信息加标签输入（顿号/逗号/空格分隔、onBlur 提交）、作品库搜索纳入标签、列表卡片与明细弹层显示标签胶囊（`.tag-chips` 浅色 + 无需黑夜覆盖即可读的深字）。
  - FB-017 可用卡片次数：`CharacterDefinition.cardUses`（默认 1，进 PassiveStat/Stat 族与 `stat()` 实时结算 0～64，只允许常驻修正）；Player `usedCard: boolean` → `cardsPlayed: number`（turnStart 清零、出卡自增、standby 按「已用 < 上限」给出卡项、直接指令越界报「本回合移动前可用卡片次数已用完」、战斗卡每窗口一张不受影响）；旧存档在 `normalizeSavedResources` 换算、旧作品经 `legacyStats`/zod 默认补字段；视图与演出快照按 handKeep 同口径下发 `cardUses`，侧栏新增「已用/可用 🎴」指示、角色卡与明细显示；registry 属性新增当前上限/已用次数、旧「本回合已用卡」保留为派生布尔；AI 生成提示词同步。
  - FB-018/020/021：已复现评估、`confirm` 写入实现方案并转「处理中」，本轮未编码（详见 DEV-06；FB-021 需给 `roll()` 引入统一 purpose 并为集合语义的点数限定开 last-wins 常驻通道、检查器需多值勾选控件；FB-020 最大，建议拆记录内核与标记展示两步）。
- 验证：`npm.cmd run check` 通过。`npm.cmd test` 9 文件 184 项全绿（新增标签往返、标签包含筛选、出卡次数门控三组用例）。`npm.cmd run build` 通过，`dist/build-id.txt` 为 `2c78118fda6143fc`。`npm.cmd run test:e2e` 整套 63 项连续两轮全绿、exit 0（`.cache/e2e-r5b.log`、`.cache/e2e-r5c.log`；中途 `.cache/e2e-r5a.log` 1 项失败为 graph.spec 常驻修正属性下拉计数 7→8 的合法变更，已按实况更新）。文档：RULES.md（待机出卡次数口径、cardUses 属性）、CREATION.md（标签字段与判断/筛选用法、cardUses 与常驻修正菜单）、ARCHITECTURE.md（迁移段与视图下发段）、试玩说明.md（四条玩家说明）。反馈表：FB-016/019/017 `resolve` 到「待验证」（修复标识 `2c78118fda6143fc`），FB-001/005 fix-ref 追平同标识；FB-018/020/021 保持「处理中」。未跑：`package:win` 与包内冒烟。
- 踩坑记录：批量 resolve 时把 FB-017（可用卡片次数）与 FB-020（触发系统）的内容贴串了门——反馈表标题与正文对不上，纠正用「note 说明 + update --status 回处理中 + 重新 resolve 正确编号」；教训是多条批量走 CLI 前先对照 `show` 的标题逐条核对编号。FB-020 的旧字段兼容点：`usedCard` 更名 `cardsPlayed` 属引擎状态形状变化，凡是读旧 `rooms.json`/存档的路径都要过 `normalizeSavedResources`（本仓只有 rooms 续局一处，已覆盖）；给既有 enum 类下拉加项要先同步 e2e 的计数断言（本轮 r5a 即栽在这里）。
- 下一步：按 DEV-06 实现 FB-018 → FB-021 → FB-020（由小到大），每条完成后 `resolve`；真人复验现「待验证」5 条后 `close`；三条新功能落地后按 DEV-03 以当时构建标识重打包，把四轮反馈一并 `publish`。
