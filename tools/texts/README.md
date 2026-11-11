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

## 同句分组与同步修改（FB-048）

表里多一列**相关词条（同句 / 手工）**，筛选里多一项「有相关词条」。相关关系有两种：

- **同句**——字典里值完全相同的几条，每次现算、不落盘。现在 2729 条里有 130 组、涉及 337 条
  （最大一组是「星星」，跨 common / engine / node / room / workshop 六个文件）。
- **手工**——字面不同但你认为是一个意思，`link` 或详情面板里输入别的 key 加进去，
  落在 `data/links.json`。**改了文案也不会散**（这是要的效果：关系不跟着值走）。

详情面板里「当前中文」可以改了，但**写字典要两步**：

1. 改文本框 → 勾选要一起改的相关词条 → 点**预览改动**。预览列出每条的改前 / 改后与所在行号，
   一个字都不写。新值丢了或多了占位符会被**拦下**（调用点还照旧传参，`t()` 会当场抛错），
   确信要那么写就勾上「我知道后果」。
2. 点**确认写入字典**才真的写。写入前会重新读文件、逐行核对那一行仍是预览时看到的原文——
   预览期间有人手工改过字典就整批不写，并说清哪一行变了；写之前整份文件备份到
   `data/backups/<时间戳>/`；写完立刻跑 `scripts/check-text.mjs`，不过就从备份回滚。
   工具只动字典那一个文件的对应那一行：不重排、不碰注释、不动别的 key、不改 key 名。

界面上那条「这组本来就该各留一条」是把当前的同句组标成**故意分开**（引擎的展示回退表与界面标签
同词就是这种情况），之后不再提示；`keep-together <key>` 取消。命令：

```powershell
node tools/texts/cli.mjs groups --min 3      # 看分组
node tools/texts/cli.mjs links <key>         # 某条的相关词条（同句 / 手工都标出来）
node tools/texts/cli.mjs link <k1> <k2> --note 理由     # 手工归组（key 不在字典里会被拒）
node tools/texts/cli.mjs unlink <k1> / drop-group <id>
node tools/texts/cli.mjs keep-apart <key> / keep-together <key>
node tools/texts/cli.mjs edit <key> <新文案> [--sync k1 k2 | --all] [--allow-risk] [--yes]
```

`edit` 默认**只打印预览**，加 `--yes` 才写入——和界面一样的两步。

## 正式应用文本（FB-049）

**写进字典 ≠ 界面上已经生效。**真人第一次撞上的就是这个：改动确实写进并提交了，可他看的界面读的是
`dist/` 里那次旧构建，产物里还是老字样。所以工具里补了一个**「应用文本（重新构建）」**按钮
（命令行 `node tools/texts/cli.mjs apply --build` 等价），它就是跑一次 `npm.cmd run build`
（内含 `tsc --noEmit` → `vite build` → `scripts/build-server.mjs`，实测约 15–20 秒）。

- 按钮上会标**「待应用 N 条」**：拿 `dist/build-id.txt` 的时间与写入流水（`data/journal.jsonl` 里的
  `edit` 记录）比，比那次构建更晚的写入就是还没进产物的改动，按 key 归并（同一条写几遍只数一条）。
  构建完归零。**边界说清**：手工在编辑器里改的字典不走流水，那种情况数字会是 0，但不影响你直接点构建。
- 构建失败**不回滚字典**——编译不过多半是别处的问题，你的文案改动还在源码里，工具把日志尾部打出来给你看。
- **不碰 git**：不 stage、不 commit，提交时机与说明由你定；也不动正在跑的游戏进程。

跑完还是要知道这三条生效边界（构建结果里也印这几句）：

| 你改的是 | 怎么生效 |
| --- | --- |
| 浏览器端的文字（按钮、标题、说明、面板文案） | 读 dist 的方式（启动游戏.cmd / `npm start`）：构建完刷新页面；用 `npm run dev`：本来就热更新 |
| 服务端与引擎产的文字（对局日志、演出、选牌提示、校验错误） | 还要**重启本机游戏服务进程**——`npm run dev` 里的 tsx 服务端只在启动时读一次词条，不会自动重启 |
| 已经打出来的旧句子 | 事件文本是成品句子、写进 `rooms.json` 存档，**不回溯**；重开一局才用新文案 |

改完文案记得跑一遍 `npm.cmd test` 与 `npm.cmd run test:e2e`：界面用例大量按中文文本定位控件，
改了被用例引用的那句会当场红——这是措辞改动真正的闸门。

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
