# 优化项与 Bug 反馈表

记录试玩反馈、Bug 与想做的优化，并跟踪它们从「有人提出」到「随包发布」的全过程。
这是一个**独立的小工具**：不属于游戏本体，不参与 `npm.cmd run build` / `npm.cmd run package:win`，
也不计入 `scripts/build-id.mjs` 的源码哈希（它只看 `src/`、`server/` 与两个 `package.json`），
所以加记录、改这个工具都不会让构建标识漂移或让发布包变大。

## 打开方式

```powershell
# 在项目目录（需要本机 Node.js 24+，不需要 npm ci）
node tools/feedback/serve.mjs --open
```

浏览器会打开 `http://127.0.0.1:24570/`（端口可用 `--port` 或 `FORGE_FEEDBACK_PORT` 改，与游戏的
24566 / 24567 不冲突）。也可以双击 `tools/feedback/打开反馈表.cmd`，效果一样，关掉那个命令行窗口即停止。
端口已经被占用时不会甩崩溃栈，而是提示「多半是反馈表已经在跑了」并给出原地址（退出码 1）。
想同时管两份记录（例如一份给试玩者）就换个端口与数据目录：
`node tools/feedback/serve.mjs --port 24571 --data .cache/feedback-player`（换的数据目录记得也放在忽略位置）。
停止服务不影响数据，命令行 `cli.mjs` 在服务没开时也能用。

> 启动脚本的写法要注意：`.cmd` 必须用 **CRLF** 换行，且批处理正文要么纯 ASCII、要么在开头 `chcp 65001 >nul`。
> 先前写成 LF 换行 + UTF-8 中文正文时，cmd 会拆错行（`cd /d` 被拆成两条，报 `'/d' 不是内部或外部命令`、
> `系统找不到指定的路径。`），GBK 代码页还会把中文那行当命令执行（报 `'鍙嶉…' 不是内部或外部命令`）。
> 现在与游戏本体的 `启动游戏.cmd` 一致：`chcp 65001 >nul` + ASCII 正文 + CRLF，脚本自身的回显不依赖代码页。

## 文件

| 路径 | 作用 |
| --- | --- |
| `lib.mjs` | 字段定义、读写（跨进程文件锁 + 原子替换）、CSV 互转、处理记录与流水 |
| `serve.mjs` | 本机表格界面与读写接口（`/api/items`、`/api/import`、`/api/export.csv` 等） |
| `web/` | 电子表格式界面（纯 HTML/CSS/JS，无框架、无构建） |
| `cli.mjs` | 命令行，开发者速记与 agent 批量更新状态用 |
| `selftest.mjs` | 自检：`node tools/feedback/selftest.mjs`，20 项，跑在系统临时目录里 |
| `data/` | 本机数据，已在 `.gitignore` 里，不入库：`feedback.json`（本体）、`feedback.csv`（每次保存自动同步的镜像，可用 Excel/WPS 直接看）、`journal.jsonl`（只追加的处理流水，删掉的行也能在这里查到） |

数据目录可用 `FORGE_FEEDBACK_DATA` 指到别处，便于隔离验证或多套记录并行。

## 表格里的列

| 列 | 填法 |
| --- | --- |
| 编号 | `FB-001` 起自动给，不改 |
| 状态 | 见下面的状态流转 |
| 类别 | `Bug` / `优化` / `其他` |
| 严重度/优先级 | Bug 看严重度、优化项看优先级：`阻断` / `严重` / `一般` / `轻微` |
| 标题 | 一句话说清现象或想做的改动 |
| 涉及模块 | 沿用交接文档的能力表：对局与演出、联机与续局、工坊与分享、节点语言、AI辅助、Windows发布、测试与自动化、文档、其他 |
| 来源 | 真人试玩 / 玩家反馈 / 开发自查 / agent复查 / 其他 |
| 报告人、环境/设备 | 谁提的、在什么环境下提的（手机端、游戏包、源码等） |
| 现象与需求、复现步骤 / 期望 | 实际行为 + 期望行为，能照着复现为准 |
| 对应待办 | 关联 `docs/DEVELOPMENT.md` 里的 `DEV-0x`，没有就留空 |
| 修复标识 | 提交号（如 `1592234`）或构建标识（如 `1a555b46c796c9fa`）或版本号 |
| 验证方式与结果 | 跑过什么命令、走过什么步骤、结果如何 |
| 处理记录 | 每条改动的时间、署名与说明；点行首「详」在抽屉里看完整时间线并追加 |

「涉及模块」「来源」「环境/设备」是自由填写带候选的列：CSV 导入自己写的取值也保留得下来。

## 状态流转

```
待确认 → 已确认 → 处理中 → 待验证 → 已完成 → 已发布
                ↘ 暂不处理 / 重复
```

口径与 `docs/DEVELOPMENT.md` 里「源码已实现 / 检查通过 / 人工验收 / 已打包」一致：

| 状态 | 什么时候用 | 需要补的信息 |
| --- | --- | --- |
| 待确认 | 刚提出来，还没人复现或判断 | 标题、现象 |
| 已确认 | 有人复现过、确认这是要做的事（自动写下确认人） | 复现步骤 |
| 处理中 | 已经有人动手 | — |
| 待验证 | 源码改完、自动化检查过了，但还没有真人复验 | 修复标识、验证方式 |
| 已完成 | 真人验收通过 | 修复标识、验证方式 |
| 已发布 | 已随 Windows 预览包发给试玩者 | 修复标识、验证方式 |
| 暂不处理 / 重复 | 不做或与别条重复 | 在处理记录里写原因 |

## 开发者怎么记录

1. 打开表格点「＋ 新增记录」（或按 Ctrl+Enter），先填标题，用 Tab 继续填别的列；单元格改动即时写盘。
2. 右上角填「署名」，之后所有改动都会带上这个名字。
3. 现场来不及打字就用命令行：

   ```powershell
   node tools/feedback/cli.mjs add --kind Bug --title "掉线后用同一浏览器点加入取不回席位" `
     --detail "实际：提示席位已被占用\n期望：CPU 接管后可取回" --reporter 小明 --area 联机与续局
   ```

4. 想在 Excel/WPS 里看：直接开 `tools/feedback/data/feedback.csv`（每次保存自动更新），或点「导出 CSV」。
   改完 CSV 用「导入 CSV」或 `cli.mjs import 文件名.csv` 写回来——按编号合并，编号空着的行当作新记录。
   `--replace` 才是整表替换。命令行里的 `\n` 会写成换行。

## agent 怎么确认与更新状态

`cli.mjs` 就是给 agent 用的接口（服务开不开都行，写盘走同一把锁，不会覆盖界面上的改动）：

```powershell
node tools/feedback/cli.mjs list                      # 只看未处理完的，按严重度排序
node tools/feedback/cli.mjs list --all --grep 陷阱     # 全部 + 关键词（也搜处理记录）
node tools/feedback/cli.mjs show FB-001               # 完整字段 + 处理记录时间线
node tools/feedback/cli.mjs confirm FB-001 --by agent --note "本机两浏览器复现成功"
node tools/feedback/cli.mjs update FB-001 --severity 严重 --dev-task DEV-01 --by agent
node tools/feedback/cli.mjs resolve FB-001 --fix-ref 1592234 --verify "npm.cmd test 通过" --by agent
node tools/feedback/cli.mjs close  FB-001 --verify "真人联机复验：访客取回席位" --by 试玩者
node tools/feedback/cli.mjs publish FB-001 --fix-ref 0.1.1-preview.1
node tools/feedback/cli.mjs note FB-002 "等 DEV-01 真人试玩时顺带看观感" --by agent
node tools/feedback/cli.mjs stats                     # 按状态与类别汇总
node tools/feedback/cli.mjs check                     # 提醒：已解决却缺修复标识 / 验证方式等
```

接手项目时的用法：先 `list` 看有没有待确认的反馈，`confirm` 掉的条目同时把「对应待办」写成 `docs/DEVELOPMENT.md`
里的 `DEV-0x`；改完源码并按改动范围跑过检查后用 `resolve` 标成待验证（带上提交号或构建标识）；
真人验收过了 `close`；重打发布包并发出去之后 `publish`。状态变化都会自动追加一条处理记录，
方便回看「什么时候、谁、依据什么改的状态」，交接文档里只需引用编号（如「FB-001 已完成」）。

## 验证

```powershell
node tools/feedback/selftest.mjs      # 20 项自检（新建、状态更新、CSV 往返、导入合并、并发与损坏恢复）
node tools/feedback/cli.mjs --help    # 命令表
```

自检与隔离验证都指向临时或 `.cache` 下的数据目录，不会动本机 `data/feedback.json`。
2026-11-08 的实测：自检 20 项全通过；HTTP 接口逐个走过（新建 / 改字段 / 追加记录 / 删除 / 导入 / 导出，缺编号与未知地址 404、空 CSV 与坏 JSON 400、`../../` 越界读取被拒）；界面用本机 Chrome 走过 27 项（渲染 18 列、新增即落盘、状态下拉、抽屉追加记录与署名、搜索与开关、表头排序、界面外改动自动带入、界面导入 CSV、CSV 镜像与流水同步、控制台无报错）。
走过一遍时发现并修掉一处问题：关闭的明细抽屉因为 `display:flex` 覆盖了 `hidden`，面板还在屏幕上挡住点击，已在样式里用 `[hidden] { display: none !important; }` 修掉。

本机数据已经装了一整轮真实记录：**FB-001…FB-035**（35 条，来自十一次试玩与自查的累积）。`node tools/feedback/cli.mjs list` 看未处理完的，`stats` 看按状态与类别的汇总，`check` 看「已解决却缺修复标识 / 验证方式」这类提醒。
到 2026-11-09 第十一波为止，走满「提出 → 确认 → 待验证 → 已完成 → 已发布」全流程的记录有 24 条（随 `0.1.1-preview.2` 预览包发出），另有真人当场 close 的一条与 10 条待真人复验 / 复验中新提的条目。
两条从实践里得出的口径：涉及界面落点的条目，`confirm` 时必须写清「控件出现在哪、能覆盖哪些区域」（FB-025 因此被打回三次）；与现有能力口径一致的改动，也在 `confirm` 阶段就把口径写进方案（FB-020 因此返工四轮）。
