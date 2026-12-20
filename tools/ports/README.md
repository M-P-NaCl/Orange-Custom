# 端口检测与关闭工具（tools/ports）

真人 2026-12-21 的要求：做一个**检测并关闭该项目涉及到的端口（包括各类工具）**的工具。
游戏本体、反馈表、文本表、界面管理工具、音效选择器各占着端口；这个工具一把看清谁占着、一键关掉。

与 `tools/feedback/` 等同性质：**只用 Node.js 内置模块**，不需要 `npm ci`；不参与 `npm.cmd run build`、
不进发布包、也不在 `scripts/build-id.mjs` 的哈希范围内。无本机数据（不像反馈表/文本表要存批注）。

## 用法

```powershell
node tools/ports/cli.mjs                 # 看全部端口：占没占、谁占的（默认 list）
node tools/ports/cli.mjs list 界面工具    # 只看某一组（family）
node tools/ports/cli.mjs list 24572      # 只看某个端口
node tools/ports/cli.mjs close           # 关掉所有占用中的项目端口
node tools/ports/cli.mjs close 界面工具   # 只关某一组
node tools/ports/cli.mjs close 24572 24580
node tools/ports/cli.mjs close --dry     # 只预览会关什么，不动手
node tools/ports/selftest.mjs            # 自检（9 项）
```

**双击 `tools/ports/打开端口工具.cmd`** ＝ 关掉所有占用中的项目端口（多余参数原样转给 cli，
例如 `打开端口工具.cmd 界面工具` 或 `打开端口工具.cmd --dry`）。

## 端口登记表

| 端口 | 组 | 用途 |
| --- | --- | --- |
| 24566 | 游戏 | 本机网页 · 工坊/管理（`FORGE_PORT`） |
| 24567 | 游戏 | 联机 · LAN 房间（`FORGE_ROOM_PORT`） |
| 24570 | 反馈表 | 反馈表服务（`FORGE_FEEDBACK_PORT`） |
| 24571 | 文本表 | 文本词条表服务（`FORGE_TEXTS_PORT`） |
| 24572 | 界面工具 | 界面管理工具服务（`FORGE_UI_PORT`） |
| 24580 / 24581 | 界面工具 | 界面工具的隔离实例（本机 / 房间；房间那个常不监听） |
| 24780 | 音效工具 | 音效选择器（`SFX_PICKER_PORT`） |
| 24766 / 24767 | 冒烟 | 包体冒烟的本机 / 房间端口 |
| 24586 / 24587 / 9223 | 安卓验收 | Android 验收转发与 WebView 调试（CDP） |

登记的是**默认端口**；用 `--port` / `FORGE_*_PORT` 改过端口的实例不在表里，用 `close <端口号>` 直接点。

## 怎么检测、怎么关

- **检测**：`netstat -ano` 反查监听端口的进程号，再 `Get-CimInstance Win32_Process` 读进程名与命令行；
  命令行认得出是哪个工具就点名（界面管理工具/反馈表/文本表/音效选择器/游戏服务），各工具的 `.cmd`
  会先 `cd` 进自己目录再 `node serve.mjs`、命令行只剩裸文件名时，用端口所属的组兜底。
- **关闭**：`taskkill /PID <pid> /T /F`（Windows 连子进程一起强制结束；界面工具的隔离实例是子进程，
  树杀会顺带走）或 `process.kill`（别的平台）。**以「进程还在不在」为准**，不信 taskkill 的退出码——
  子进程可能已被上一刀的树杀带走，那时退出码非零但其实已经关了。关完回扫一遍确认端口真释放。

## 边界

- 关闭是**硬结束**（不存档）。游戏要优雅保存走它自己的退出（`/api/quit` 或窗口关闭）；这里只求腾端口。
- 只动登记表里的端口；占着这些端口的若是第三方程序，也会一并关掉并报告是谁（默认全关时留意 24566）。
- 验证用的临时端口（verify/e2e 的随机口、`FORGE_PORT=24666` 那类多开）不在登记表里——它们是过性的。
