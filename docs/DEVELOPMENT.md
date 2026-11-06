# 项目进度与交接

Orange Custom 是以玩家自制内容为核心的浏览器联机桌游。当前目标是让玩家在工坊制作内容、通过房间共享，并在对局中稳定运行。普通对战以 [本项目规则](RULES.md) 为验收依据，实时小游戏不在当前范围内。

## 当前基线

核验于 **2026-11-06**，环境为 Windows、PowerShell、Node.js 24.19.0。

| 层次 | 核验结果 |
| --- | --- |
| Git 基线 | 本地 `master`，HEAD 为 `aab62ab`（AI卡文&优化）。本轮移除 AI API 模式的改动尚未提交。 |
| 已提交里程碑 | `09109d7` 节点版初版 → `2a1a130` 节点图优化 → `cd111e2` AI 编写首版 → `aab62ab` AI 无 API 流程、旧内置作品兼容、原生节点示例与模板。 |
| 工作树 | 未提交改动集中在移除 API 模式：删除 `src/components/AiSettings.tsx`，改写 `server/ai.ts`、`server/index.ts`、`src/shared/aiEffects.ts`、`src/workshop/AiComposer.tsx`、`src/App.tsx`、`src/components/ai.css`、`tests/ai.test.ts`、`tests/e2e/ai.spec.ts` 和 `docs/CREATION.md`。本机 `data/ai-settings.json` 已按用户确认删除。另含上一轮 `docs/DEVELOPMENT.md` 交接记录，以及本轮陷阱隐藏改动：`src/engine/game.ts`、`src/components/Board.tsx`、`tests/presentation.test.ts`、`docs/RULES.md`。 |
| 版本标识 | `package.json` 的发行版本为 `0.1.1-preview.1`。`src/shared/types.ts` 的存档版本 `APP_VERSION` 为 `0.1.0`，协议为 `1`，内容格式为 `2`，规则为 `oj-normal-3.30.1-forge-1`。涉及兼容时分别核对。 |
| 本地构建 | 当前源码构建标识为 `5a1440224942d8f2`（本轮陷阱改动后按 `scripts/build-id.mjs` 重新计算），与本地 `dist/build-id.txt` 一致。 |
| Windows 预览包 | 本地 `release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 存在，SHA-256 与旁边的校验文件一致。ZIP 内 `VERSION.txt` 的构建标识为 `599f3be5093dc1a9`，与当前源码不同。 |

## 已具备的能力与代码入口

| 模块 | 当前能力 | 修改入口与参考 |
| --- | --- | --- |
| 对局与演出 | 浏览器棋盘、掷骰移动、战斗、Norma、公共牌堆、场地事件和原创示例。支持棋盘缩放拖动、按事件播放演出、手动掷骰与减少动效。 | `src/engine/game.ts`、`src/engine/effects.ts`、`src/components/Play.tsx`；[规则](RULES.md) |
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

下表针对当前工作树源码（移除 API 模式与陷阱隐藏两轮改动），2026-11-06 复核。源码或环境变化后，按改动范围重新验证。

| 检查 | 结果与范围 |
| --- | --- |
| `npm.cmd run check` | 本轮陷阱改动后重跑，通过（exit 0）。 |
| `npm.cmd test` | 本轮陷阱改动后重跑，通过，9 个文件、153 项。较上轮少 6 项：删除 API 直连的用例（密钥存取、自动修复、鉴权限流、超时与进度、输出截断），保留共享编解码与手动导出导入用例并新增 1 项手动导入取消。含 AI、原生内置作品、旧库兼容、房间和完整 CPU 对局。`tests/presentation.test.ts` 的陷阱用例扩充为放置者与旁观者的席位视图都只含 `{panel}`、放置事件不带卡名。 |
| `npm.cmd run build` | 本轮重跑，通过（桌面端网页、访客网页、房主服务），`dist/build-id.txt` 为 `5a1440224942d8f2`。 |
| `npm.cmd run test:e2e` | 本轮陷阱改动后重跑，通过，50 项（上轮 51 项：移除 API 设置与直连生成用例；手动导出导入用例补上「设置」入口消失、`/api/ai/settings` 与 `POST /api/ai/jobs` 返回 404、面板无模式下拉和 API 配置项的断言）。使用 24666 / 24667 与隔离的 `.cache/e2e-data-*`。 |
| Windows 包 | 现有 ZIP 的 SHA-256 与校验文件匹配（上一轮重算）。包内 `VERSION.txt` 构建标识 `599f3be5093dc1a9` 早于当前源码，当前源码的新包及其启动冒烟待发布时验证。 |
| 真人试玩与真实网页端 AI | 待验证。自动化覆盖的测试场景见 `tests/e2e/` 和 `tests/ai.test.ts`。 |

受限 Windows 会话中，Vite 和 Vitest 曾在文件解析时遇到 Node.js `realpath` 的 `EPERM`。重跑时使用了有文件访问权限的会话。遇到同类错误时应分别记录环境失败与实际运行的检查结果。本轮首次以后台任务运行的 e2e 也是 50 项全部通过，但命令经管道后回传 exit 1；前台重跑确认 exit 0，属会话取码差异而非用例失败。

## 待办

状态使用「待开始」「进行中」「受阻」「已完成」。同一任务沿用编号，完成时在交接记录中附验证依据。顺序按本次核验给出，可随用户反馈调整。

| 编号 | 状态 | 工作 | 完成条件 |
| --- | --- | --- | --- |
| DEV-01 | 待开始 | 实际试玩工坊 → 分享 → 房主接纳 → 联机开局 → 断线重连。 | 用房主和实际访客设备走完流程；若有问题，记录设备、步骤、预期和实际结果，优先处理阻断存档、同步或对局的问题。 |
| DEV-02 | 待开始 | 用网页端 AI 走一遍「下载生成文档 → 上传回复 JSON → 应用到草稿」的完整流程。API 直连模式已移除，不再需要实测模型提供方。 | 记录所用模型及复现条件，验证澄清对话、候选校验、草稿应用与对局实际效果。 |
| DEV-03 | 待开始 | 有发行需求时制作当前源码对应的 Windows x64 预览包。 | 运行 `npm.cmd run package:win` 和 `node scripts/smoke-package.mjs`，确认包内运行时能启动、节点变更能保存并读回，核对 `VERSION.txt` 与源码构建标识，更新试玩说明及 ZIP 校验和。 |

DEV-03 的冒烟覆盖缺口可由源码确认。`scripts/smoke-package.mjs` 复制带 `effectGraph` 的内置卡片，只向 `scripts` 添加嵌套储备消耗并断言保存返回 200。`src/shared/content.ts` 会从图重建脚本。发布前应让冒烟用例修改原生图并读回所保存的节点，实际验证该分支。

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
