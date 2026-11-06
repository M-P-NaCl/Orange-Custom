# 项目进度与交接

Orange Custom 是以玩家自制内容为核心的浏览器联机桌游。当前目标是让玩家在工坊制作内容、通过房间共享，并在对局中稳定运行。普通对战以 [本项目规则](RULES.md) 为验收依据，实时小游戏不在当前范围内。

## 当前基线

核验于 **2026-11-06**，环境为 Windows、PowerShell、Node.js 24.19.0。

| 层次 | 核验结果 |
| --- | --- |
| Git 基线 | 本地 `master`，HEAD 为 `cd111e2`（AI 编写卡文首版）。核验覆盖该提交及当时的未提交源码。 |
| 已提交里程碑 | `09109d7` 节点版初版 → `2a1a130` 节点图优化 → `cd111e2` AI 编写首版。 |
| 工作树 | 交接开始时已有 AI 无 API 模式、内置作品和新模板原生节点化两组改动，含对应测试与旧内置作品样本。见下方交接记录。 |
| 版本标识 | `package.json` 的发行版本为 `0.1.1-preview.1`。`src/shared/types.ts` 的存档版本 `APP_VERSION` 为 `0.1.0`，协议为 `1`，内容格式为 `2`，规则为 `oj-normal-3.30.1-forge-1`。涉及兼容时分别核对。 |
| 本地构建 | 当前源码构建标识为 `7d1b3c36e2ee89ec`，与本地 `dist/build-id.txt` 一致。 |
| Windows 预览包 | 本地 `release/OrangeCustom-0.1.1-preview.1-win-x64.zip` 存在，SHA-256 与旁边的校验文件一致。ZIP 内 `VERSION.txt` 的构建标识为 `599f3be5093dc1a9`，与当前源码不同。 |

## 已具备的能力与代码入口

| 模块 | 当前能力 | 修改入口与参考 |
| --- | --- | --- |
| 对局与演出 | 浏览器棋盘、掷骰移动、战斗、Norma、公共牌堆、场地事件和原创示例。支持棋盘缩放拖动、按事件播放演出、手动掷骰与减少动效。 | `src/engine/game.ts`、`src/engine/effects.ts`、`src/components/Play.tsx`；[规则](RULES.md) |
| 联机与续局 | 房主直连、1–8 名真人、手机或电脑网页访客、不足四席补 CPU、掉线接管与重连、房主存档续局。 | `server/index.ts`、`server/rooms.ts`、`src/client/useRoom.ts`、`src/guest.tsx`；[架构与协议](ARCHITECTURE.md) |
| 工坊与分享 | 编辑卡片、角色、野怪、Boss、地图和储备效果；批量复制及删除校验；固定种子调试、对局沙盒、独立草稿、手机只读节点图、`.ojpack` 导入导出与房间增量同步。 | `src/workshop/`、`src/shared/content.ts`、`src/client/graphDrafts.ts`；[创作指南](CREATION.md) |
| 节点语言 | 类型化端口、事件和常驻入口、结构化分支与循环、变量、结构、子图和模板。使用 React Flow 编辑，按需使用 ELK 布局。 | `src/shared/graph/`、`src/engine/graphRuntime.ts`、`src/engine/graphObjects.ts`；[节点语言架构](ARCHITECTURE.md#节点语言) |
| AI 辅助 | 本地 API 配置、澄清对话、候选校验与预览、应用到草稿、整体撤销、拒绝过期候选。当前工作树增加手动导出提示文档及导入回复。 | `server/ai.ts`、`src/shared/aiEffects.ts`、`src/workshop/AiComposer.tsx`；[AI 编写效果](CREATION.md#ai-编写效果) |
| Windows 发布 | 发行包附带 Node.js 运行时，由启动脚本打开本机网页。 | `scripts/package-win.mjs`、`scripts/smoke-package.mjs`；[试玩说明](../试玩说明.md) |

维护时保留这些边界：

- v2 的 `effectGraph` 是创作来源。保存和接纳内容时由服务端重新校验和编译，`scripts` 与常驻缓存可重建。保留旧导入、旧效果的确定性和已保存房间的续局路径。
- 对局引擎的随机状态和事件顺序需可复现。暂停选择后从同一状态重放，完成才提交。房间开局冻结内容，按席位发送专属视图。
- 本地管理和工坊使用回环端口 24566，外部房间默认使用 24567。使用独立的 `FORGE_DATA_DIR` 做验证。交接只记录路径和行为，凭证、API 密钥及真实对局存档留在本机。

## 最近一次验证

下表针对 **2026-11-06 工作树**。源码或环境变化后，按改动范围重新验证。

| 检查 | 结果与范围 |
| --- | --- |
| `npm.cmd run check` | 通过。 |
| `npm.cmd test` | 通过，9 个文件、159 项。含 AI、原生内置作品、旧库兼容、房间和完整 CPU 对局。 |
| `npm.cmd run build` | 通过，已构建桌面端网页、访客网页和房主服务。 |
| `npm.cmd run test:e2e` | 通过，51 项。覆盖 AI 双模式、节点编辑与保存、双玩家同步与重连、移动视口和对局演出。使用 24666 / 24667 与隔离的 `.cache/e2e-data-*`。 |
| Windows 包 | 现有 ZIP 校验和匹配。当前源码的新包及其启动冒烟待发布时验证。 |
| 真人试玩与真实 AI 服务 | 待验证。自动化覆盖的测试场景见 `tests/e2e/` 和 `tests/ai.test.ts`。 |

受限 Windows 会话中，Vite 和 Vitest 曾在文件解析时遇到 Node.js `realpath` 的 `EPERM`。重跑时使用了有文件访问权限的会话。遇到同类错误时应分别记录环境失败与实际运行的检查结果。

## 待办

状态使用「待开始」「进行中」「受阻」「已完成」。同一任务沿用编号，完成时在交接记录中附验证依据。顺序按本次核验给出，可随用户反馈调整。

| 编号 | 状态 | 工作 | 完成条件 |
| --- | --- | --- | --- |
| DEV-01 | 待开始 | 实际试玩工坊 → 分享 → 房主接纳 → 联机开局 → 断线重连。 | 用房主和实际访客设备走完流程；若有问题，记录设备、步骤、预期和实际结果，优先处理阻断存档、同步或对局的问题。 |
| DEV-02 | 待开始 | 用真实提供方试用 AI API 模式，以及用网页端 AI 走一遍手动导出和导入。 | 记录模型或提供方及复现条件，验证澄清、候选、草稿应用与对局实际效果。 |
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
