# 界面管理工具（tools/ui）

FB-146。给「界面」配一件和反馈表、文本表同性质的管理工具：**启动一个隔离的游戏实例**，
在真实界面上点选元素——记反馈、改文案，都不碰玩家数据，也不走主反馈表。

与 `tools/feedback/`、`tools/texts/` 同性质：**只用 Node.js 内置模块**，不需要 `npm ci`；
不参与 `npm.cmd run build`、不进 `scripts/package-win.mjs` 的发布包、也不在 `scripts/build-id.mjs`
的哈希范围内。本机数据在 `tools/ui/data/`，已加进 `.gitignore`。

## 启动

**双击 `tools/ui/打开界面工具.cmd`** —— 起服务 + 自动开浏览器。命令行等价：

```powershell
node tools/ui/serve.mjs --open          # 网页工具，默认 http://127.0.0.1:24572
node tools/ui/cli.mjs list              # 命令行看反馈（agent 用）
node tools/ui/cli.mjs instance status   # 看隔离实例
node tools/ui/selftest.mjs              # 自检（23 项，不碰游戏测试）
```

端口：24566/24567 是游戏，24570 反馈表，24571 文本表，这里用 **24572**（`--port` / `FORGE_UI_PORT` 可改）。
不想弹浏览器（agent 或后台跑）就先设 `$env:FORGE_UI_NO_OPEN = '1'`。
服务从**仓库根**现算（按脚本位置往上两级），双击 `.cmd` 也不会扫空。

## 它是什么

工具服务起来时会做三件事：

1. **补齐构建产物**：`dist/server.mjs` 缺了就跑 `npm run build`；`.cache/ui-client` 陈旧或缺失就跑
   `npm run build:ui`（`vite build --mode ui`，工具专用构建，见下）。
2. **起一个隔离实例**：`node dist/server.mjs`，数据目录 `.cache/ui-data`（首次用 samplePack 播种）、
   客户端 `.cache/ui-client`、端口 24580/24581（被占自动回退随机空闲口）。玩家的 `data/` 一个字不动。
3. **当游戏页的源**：工具服务（24572）就是浏览器地址栏那个源——`/` 转发实例并注入拾取器、
   `/api/config` 改写 localPort（游戏才会把 WS 连回代理）、WS `/room` 升级转发。
   所以拾取器跑在游戏页文档里，天然同源，点谁都能拿到。

## 三种模式

抽屉右上角切换（模式记在浏览器 localStorage，工具源独立、不与真游戏冲突）：

| 模式 | 行为 |
| --- | --- |
| **操作** | 点击照常操作游戏，工具只挂一个抽屉 |
| **反馈** | 点一个界面元素 → 反查 key → 填表记一条反馈（编号 `UI-xxx`，单独维护） |
| **文本** | 点一段带词条的文字 → 定位 key → 改文案（同句联动）→ 预览 → 写字典 → 重建 |

反馈/文本模式会**拦截点击**（不触发游戏操作）；翻页走抽屉里的导航按钮（概览/对局/工坊/设置）。

## 文本定位的精度（档位 4，真人拍板）

点一段文字定到词典 key，四档依次：

1. **构建期 DOM 标记**：`build:ui` 用一个 Vite 插件（`tools/ui/text-keys-plugin.mjs`）把 JSX 子节点里
   完整的 `{t('key')}` / `{tx('key')}` 包进 `<span data-text-key="key">`，点击直接读属性——最准。
   只包「完整表达式容器」：`=` 开头的 prop 位、三元/`&&`、`.ts` 文件都跳过。
2. **已学映射**（`data/mapping.json`）：人定过一次「这段文字→这个 key」就记住，之后自动命中。
3. **精确反查**：值逐字相等。
4. **占位符反查**：`{name}` 当通配、捕获参数值供核对；歧义时候选列表让人挑（挑完落映射）。

服务端/引擎拼好的成品句子（对局日志、事件文本）客户端只收到字符串，落第 2–4 档兜底。

## 命令（cli.mjs）

```
list [--all] [--status/--kind/--area/--severity] [--grep 词]   看反馈（默认只看未处理完的）
show UI-001 / add --title … / update UI-001 --status … --by agent
confirm / resolve --fix-ref <构建号> / close / note / delete --yes
stats / mapping                                                汇总 / 看已学映射
instance status|stop|reset                                     实例状态 / 停掉 / 清空 .cache/ui-data
```

反馈字段与状态流转复用主反馈表的口径（`待确认 → 已确认 → 处理中 → 待验证 → 已完成 → 已发布`），
只是编号走 `UI-` 前缀、数据在 `tools/ui/data/`，与 `FB-xxx` 分开维护。

## 改文案怎么生效

工具写字典走 `tools/texts/edit.mjs` 那套（预览→确认→逐行复核→备份→`check-text`→不过回滚），
备份与流水共用 `tools/texts/data/`，所以文本表的「待应用 N 条」数得到工具写的改动。
生效边界与文本表一致：

| 改的是 | 怎么生效 |
| --- | --- |
| 浏览器端文字 | 抽屉里点「**重建并重启**」（跑 `npm run build` + `build:ui` + 重启实例，约 30 秒），刷新即见 |
| 服务端/引擎产的文案 | 同上一并重启实例才换 |
| 已写进存档的旧句子 | 不回溯，重开一局才用新文案 |

## 已知边界

- ui 构建只进 `.cache/ui-client`（工具自用），主 `dist/client`、测试、e2e、打包都走原来那一支，零影响。
- 包出来的 `<span>` 是默认 inline；个别 `父>span` 直接子元素选择器会多命中一层包裹，属工具预览里的观感差异。
- 实例不开 LAN/guest（24581 不监听）；实例数据持久在 `.cache/ui-data`，`instance reset` 清空回 samplePack。
- `package.json` 加了 `build:ui` 脚本——它在 build-id 哈希范围内，构建号会因此漂移一次（无功能影响）。
