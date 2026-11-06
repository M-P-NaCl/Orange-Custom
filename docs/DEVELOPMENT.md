# 项目进度与交接

Orange Custom 是以玩家自制内容为核心的浏览器联机桌游。当前目标是让玩家在工坊制作内容、通过房间共享，并在对局中稳定运行。普通对战以 [本项目规则](RULES.md) 为验收依据，实时小游戏不在当前范围内。

## 当前基线

核验于 **2026-11-06**，环境为 Windows、PowerShell、Node.js 24.19.0。

| 层次 | 核验结果 |
| --- | --- |
| Git 基线 | 本地 `master`，HEAD 为 `f310ffc`（AI优化、对局优化），已包含移除 AI API 直连模式与陷阱内容隐藏两轮改动。文案盘点与发布包的改动、闪避简称统一为 evd 与角色手牌上限的改动、以及本轮 AI 生成文档的规范重排均未提交。 |
| 已提交里程碑 | `09109d7` 节点版初版 → `2a1a130` 节点图优化 → `cd111e2` AI 编写首版 → `aab62ab` AI 无 API 流程、旧内置作品兼容、原生节点示例与模板 → `f310ffc` 移除 API 直连模式、陷阱放置隐藏与棋盘存在标记。 |
| 工作树 | 未提交改动分两批。上一轮：`src/App.tsx` 帮助页新增陷阱隐藏说明、`试玩说明.md` 体验重点同步、`scripts/smoke-package.mjs` 改为修改原生节点图并读回断言、失败路径改用进程树终止。本轮：新增 `src/shared/legacyStats.ts` 统一升级旧属性名与缺失字段，`src/shared/`、`src/engine/`、`src/shared/graph/`、`src/components/`、`src/workshop/`、`server/rooms.ts`、`src/client/graphDrafts.ts` 完成 eva→evd 改名与角色手牌上限 `handKeep`，`src/App.tsx` 帮助页补手牌整理说明，规则与创作文档同步，测试与本页交接记录更新。上一轮（API 模式移除、陷阱隐藏）的源码、测试与专题文档改动已入库为 `f310ffc`。本机 `data/ai-settings.json` 此前已按用户确认删除。本轮：`src/shared/aiEffects.ts` 把交给外部 AI 的规范正文重写为 `AUTHORING_GUIDE` 编号小节，并把事件目录、对象属性、节点目录改为逐行 JSON；`server/ai.ts` 的 `manualDocument` 文档头改成「任务说明 + 创作者用法」，不再重复响应契约；`tests/ai.test.ts` 同步断言，`docs/CREATION.md` 同步说明。候选校验规则、草稿快照与整体撤销逻辑未动。 |
| 版本标识 | `package.json` 的发行版本为 `0.1.1-preview.1`。`src/shared/types.ts` 的存档版本 `APP_VERSION` 为 `0.1.0`，协议为 `1`，内容格式为 `2`，规则为 `oj-normal-3.30.1-forge-1`，本轮均未上调。内容字段有两处变化：闪避属性名 `eva`→`evd`，角色新增 `handKeep`（回合结束可保留的手牌数，默认 3）。旧作品、旧 `.ojpack`、`library.json`、旧房间存档与浏览器草稿在载入时由 `src/shared/legacyStats.ts` 自动升级，因此旧存档仍可续局；升级不会写回旧文件，保存时才落地新字段。涉及兼容时分别核对。 |
| 本地构建 | 当前源码构建标识为 `3f0d87d810d48323`（AI 生成文档规范重排后由 `npm.cmd run build` 重新计算），与本地 `dist/build-id.txt` 一致；上一轮改名与手牌上限改动的标识为 `ff93ab3383adcdf1`。 |
| Windows 预览包 | 本地 `release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 仍是文案盘点那一轮重打的包，`VERSION.txt` 的构建标识为 `aa311c8799e0ddab`，早于当前源码 `3f0d87d810d48323`；包内启动冒烟（含原生节点图改后读回）通过，`.sha256` 校验文件随该包重算。有发行需求时按 DEV-03 用当前源码重打。 |

## 已具备的能力与代码入口

| 模块 | 当前能力 | 修改入口与参考 |
| --- | --- | --- |
| 对局与演出 | 浏览器棋盘、掷骰移动、战斗、Norma、公共牌堆、场地事件和原创示例。支持棋盘缩放拖动、按事件播放演出、手动掷骰与减少动效。角色带手牌上限 `handKeep`（默认 3，指回合结束可保留的张数），常驻修正与「调整属性」都能改它，回合结束按上限逐张弃牌。 | `src/engine/game.ts`、`src/engine/effects.ts`、`src/components/Play.tsx`、`src/components/GameHand.tsx`；[规则](RULES.md) |
| 联机与续局 | 房主直连、1–8 名真人、手机或电脑网页访客、不足四席补 CPU、掉线接管与重连、房主存档续局。 | `server/index.ts`、`server/rooms.ts`、`src/client/useRoom.ts`、`src/guest.tsx`；[架构与协议](ARCHITECTURE.md) |
| 工坊与分享 | 编辑卡片、角色、野怪、Boss、地图和储备效果；批量复制及删除校验；固定种子调试、对局沙盒、独立草稿、手机只读节点图、`.ojpack` 导入导出与房间增量同步。 | `src/workshop/`、`src/shared/content.ts`、`src/client/graphDrafts.ts`；[创作指南](CREATION.md) |
| 节点语言 | 类型化端口、事件和常驻入口、结构化分支与循环、变量、结构、子图和模板。使用 React Flow 编辑，按需使用 ELK 布局。 | `src/shared/graph/`、`src/engine/graphRuntime.ts`、`src/engine/graphObjects.ts`；[节点语言架构](ARCHITECTURE.md#节点语言) |
| AI 辅助 | 手动导出提示文档、上传回复后的澄清对话、候选校验与预览、应用到草稿、整体撤销、拒绝过期候选。仅保留该离线流程，API 直连模式、侧栏「设置」页与 `ai-settings.json` 已移除。 | `server/ai.ts`、`src/shared/aiEffects.ts`、`src/workshop/AiComposer.tsx`；[AI 编写效果](CREATION.md#ai-编写效果) |
| Windows 发布 | 发行包附带 Node.js 运行时，由启动脚本打开本机网页。 | `scripts/package-win.mjs`、`scripts/smoke-package.mjs`；[试玩说明](../试玩说明.md) |

维护时保留这些边界：

- v2 的 `effectGraph` 是创作来源。保存和接纳内容时由服务端重新校验和编译，`scripts` 与常驻缓存可重建。保留旧导入、旧效果的确定性和已保存房间的续局路径。
- 对局引擎的随机状态和事件顺序需可复现。暂停选择后从同一状态重放，完成才提交。房间开局冻结内容，按席位发送专属视图。
- 本地管理和工坊使用回环端口 24566，外部房间默认使用 24567。使用独立的 `FORGE_DATA_DIR` 做验证。交接只记录路径和行为，凭证、API 密钥及真实对局存档留在本机。

## 最近一次验证

下表针对当前工作树源码（移除 API 模式、陷阱隐藏、文案盘点、闪避简称统一为 evd 与角色手牌上限，以及本轮 AI 生成文档规范重排），2026-11-06 复核。源码或环境变化后，按改动范围重新验证。

| 检查 | 结果与范围 |
| --- | --- |
| `npm.cmd run check` | AI 生成文档规范重排后重跑，通过（exit 0）。 |
| `npm.cmd test` | AI 生成文档规范重排后重跑，通过，9 个文件、159 项（用例数不变）。本轮只改 `tests/ai.test.ts` 的规范断言：新增要求文档含「config 与 values 的分工」「返回前自查」两节，导出文档改判 `### 允许外部引用` 与「创作者用法」两个标记，规范总长上限从 40 000 放宽到 52 000（数据块才是大头）。上轮新增用例保持不变：手牌上限的回合结束整理与「调整属性」、常驻修正两种改法（`tests/engine.test.ts`）；节点图调整并读取手牌上限、`获取属性` 暴露该属性（`tests/graph.test.ts`）；旧 `eva` 字段、常驻数值、脚本、节点配置与「获取属性」连线端口升级到 `evd`，且作者的变量名与结构字段名不被误改（`tests/content.test.ts` 两项）；旧内置作品升级后与当前内置内容结算一致（`tests/native-seeds.test.ts`）；旧 `rooms.json` 续局时角色字段、状态修正与待答防御选项一起升级（`tests/rooms.test.ts`）。含 AI、原生内置作品、旧库兼容、房间和完整 CPU 对局。 |
| `npm.cmd run build` | AI 生成文档规范重排后重跑，通过（桌面端网页、访客网页、房主服务），`dist/build-id.txt` 为 `3f0d87d810d48323`。 |
| `npm.cmd run test:e2e` | AI 生成文档规范重排后重跑，通过，50 项（exit 0，用例数不变）。`tests/e2e/ai.spec.ts` 只断言导出文档含需求原文与 `sourcePort`，两处都仍在文档内，无需改。注意：本轮首次 e2e 与后台 `npm run build` 并发，13 项在 45 秒超时内未跑完；单独重跑两次均 50 项通过。e2e 请独占机器跑，取码问题见下方说明。使用 24666 / 24667 与隔离的 `.cache/e2e-data-*`。 |
| Windows 包 | 本轮未重打。`release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 的 `VERSION.txt` 构建标识为 `aa311c8799e0ddab`，早于当前源码 `3f0d87d810d48323`；该包的上轮冒烟（含原生节点图改后读回）与 `.sha256` 记录仍有效，发行前需按 DEV-03 用当前源码重打。 |
| 真人试玩与真实网页端 AI | 待验证。自动化覆盖的测试场景见 `tests/e2e/` 和 `tests/ai.test.ts`。本机 `data/` 中真实工坊作品与旧对局在新版下的载入升级（`eva`→`evd`、补 `handKeep`）属人工验收范围，与 DEV-01 一并确认。 |

受限 Windows 会话中，Vite 和 Vitest 曾在文件解析时遇到 Node.js `realpath` 的 `EPERM`。重跑时使用了有文件访问权限的会话。遇到同类错误时应分别记录环境失败与实际运行的检查结果。本轮首次以后台任务运行的 e2e 也是 50 项全部通过，但命令经管道后回传 exit 1；前台重跑确认 exit 0，属会话取码差异而非用例失败。

## 待办

状态使用「待开始」「进行中」「受阻」「已完成」。同一任务沿用编号，完成时在交接记录中附验证依据。顺序按本次核验给出，可随用户反馈调整。

| 编号 | 状态 | 工作 | 完成条件 |
| --- | --- | --- | --- |
| DEV-01 | 待开始 | 实际试玩工坊 → 分享 → 房主接纳 → 联机开局 → 断线重连。 | 用房主和实际访客设备走完流程；若有问题，记录设备、步骤、预期和实际结果，优先处理阻断存档、同步或对局的问题。 |
| DEV-02 | 待开始 | 用网页端 AI 走一遍「下载生成文档 → 上传回复 JSON → 应用到草稿」的完整流程。API 直连模式已移除，不再需要实测模型提供方；本轮已把规范从压缩短句改为编号说明书，需在真实模型上确认返工率确实下降。 | 记录所用模型及复现条件，验证澄清对话、候选校验、草稿应用与对局实际效果；顺带记录一轮生成里 clarify 与校验失败的次数，与压缩版文档对比。 |
| DEV-03 | 待开始 | 有发行需求时用当前源码重做 Windows x64 预览包。改名与手牌上限改动后，本机 `release/` 里的 ZIP 已落后于源码（包内 `aa311c8799e0ddab`，源码 `ff93ab3383adcdf1`）。 | 运行 `npm.cmd run package:win` 和 `node scripts/smoke-package.mjs`，确认包内运行时能启动、节点变更能保存并读回，核对 `VERSION.txt` 与源码构建标识，更新试玩说明及 ZIP 校验和。 |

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
