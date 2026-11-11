# 文本词条管理工具（tools/texts）

FB-046 第 4 波。给「界面文案全部走 `src/shared/text/` 词条」这套东西配一张能筛、能批注、能导的表。

与 `tools/feedback/` 同性质：**只用 Node.js 内置模块**，不需要 `npm ci`；
不参与 `npm.cmd run build`、不进 `scripts/package-win.mjs` 的发布包、也不在
`scripts/build-id.mjs` 的哈希范围内（那两个只碰 `src/` 与 `server/`）。
本机数据在 `tools/texts/data/`，已加进 `.gitignore`，所以备注不会跟别人的机器打架。

## 启动

**双击 `tools/texts/打开文本表.cmd`** —— 与 `tools/feedback/打开反馈表.cmd` 同一个用法：起服务 + 自动开浏览器。
命令行等价：

```powershell
node tools/texts/serve.mjs --open         # 网页表格，默认 http://127.0.0.1:24571
node tools/texts/cli.mjs stats            # 命令行汇总
node tools/texts/cli.mjs check --soft     # 只报问题（闸门口径）
node tools/texts/selftest.mjs             # 自检（24 项，不碰游戏测试）
```

端口：24566 / 24567 是游戏，24570 是反馈表，这里用 **24571**（`--port` 或 `FORGE_TEXTS_PORT` 可改）。
`.cmd` 会把多余参数原样转给 `serve.mjs`，所以 `打开文本表.cmd --port 24581 --data D:\tmp\texts-data` 也管用；
不想弹浏览器（agent 或后台跑）就先设 `$env:FORGE_TEXTS_NO_OPEN = '1'`，那样只起服务。
服务与命令行都从**仓库根**现扫（按脚本位置往上两级算，不看当前目录）——`.cmd` 会先 `cd` 进 `tools/texts`，
早先按 `process.cwd()` 找字典的话，双击打开的就是一张空表，这条已经改掉并实测过。

## 这张表跟别的清单有什么不一样

**没有中间清单**。每一次请求都从源码现扫：

- 「当前中文」= `src/shared/text/<域>.ts` 里那一行的值（唯一的真相源）；
- 「引用位置」= `src/` `server/` `tests/` `scripts/` 里对这个 key 的调用，file:line 只读；
- 「占位符」= 值里的 `{name}`；另外还去调用点把实际传出的参数名取回来对一遍；
- 「备注 / 忽略的标记」= 本机批注，`data/notes.json`。

所以源码改了、词条加了，刷新就能看到，不存在清单与代码脱节。工具**不改源码**：
改文案仍然是在字典那一个文件里改一行，然后 `npm.cmd run check` 把关。

## 列与标记

| 列 | 来源 | 能不能改 |
| --- | --- | --- |
| key、分组、字典文件、key 前缀 | 字典文件里那一行 | 只读 |
| 当前中文 | 同上 | 只读（要改就改字典） |
| 占位符 | 值里的 `{name}` | 只读 |
| 引用数、引用位置 | 现扫全仓库 | 只读 |
| 标记 | 见下 | 可勾「故意如此」忽略某一项 |
| 备注 | `data/notes.json` | 可写 |

标记分两级，跟 `scripts/check-text.mjs` 对齐：

- **硬伤**（红色，闸门会判失败）：值为空、key 不合规范、没人引用的死 key、
  调用点多传了值里用不上的参数、占位符写法可疑、值里出现 `undefined` 这类字样；
- **提醒**（橙色，不拦门）：同一句话登记了两条可以合并、只在字典里互引界面上没用到、
  占位符在调用点没取到（多半是跨行写的 `t('key', {` ——行级扫描取不到，去看详情别急着改）。

## 命令

```
list [--all] [--domain 名] [--group 名] [--search 文字] [--limit N]
search <文字> / show <key> / stats / check [--soft]
export [--json|--csv 路径]        # 默认写 data/texts.csv（带 BOM，Excel / WPS 直接开）
import <路径> [--replace]         # 按 key 合并，只落备注与忽略标记
note <key> <文字> [--by 名字] / ignore <key> <标记…> / unignore <key> / forget <key>
```

## 这工具上线当天挖出来的东西

1. **`tx()` 别名不在核对闸门的口径里**：`scripts/text-audit.mjs` 以前只匹配 `t(`，
   于是 `src/shared/graph/editing.ts` 里的 `tx('room.ui.s311')` 一路漏过——那个 key **从来没进过字典**，
   走到「选中节点有多条未收尾执行线」这条错误分支就会当场抛「词条缺失或为空」。
   现在闸门查 `t(`、`tx(`、`textRaw(` 三种入口，这条改成 `engine.edit_extract_single_tail`。
2. **闸门的「死 key」那一项以前永远是 0**：统计引用时把字典文件也扫了一遍，而字典每行的开头就是
   `'key':`，等于每个 key 都被自己那行「引用」了一次。剥掉定义行之后立刻现出 3 条真死 key
   （`engine.log.purpose_forward`、`engine.log.reserve_instance_ended`、`engine.error_random_range_inverted`），已删。
3. **JSX 正文里的 `http://…` 会被当行注释**：`WebInvite.tsx` 那行同时有 `http://192.168.1.8:{port}`
   和 `{t('room.ui.jsx.76')}`，斜杠前是冒号时不能当注释起点（搬文案的尺子先踩过，这里跟着修）。

## 已知边界

- 参数名是按**行**从 `t('key', { … })` 取的：跨行写的调用取不到，只报「提醒」不报硬伤；
  `show <key>` 里能看到引用行号，去核对一眼即可。
- 动态拼 key（`t(\`engine.log.purpose_${x}\`)`）目前源码里没有；真出现的话这条会显示成没引用，
  用 `ignore <key> 死 key` 标成故意如此，并写条备注说明是谁在拼。
- 「同句两条」只是提醒：跨域重复往往是有意的（引擎的展示回退表、工坊的枚举名都靠同词不同 key），
  合并前先看引用位置。
