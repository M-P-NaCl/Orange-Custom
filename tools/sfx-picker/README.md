# 对局音效选择工具

仅在本机试听作者素材、记录决定；不修改游戏，也不公开发布素材。30 个音效细项各有 4 个备选，共 120 个候选位、97 个独立音频。没有预选项，不提供原作音效对应判定。

## 打开

双击本目录的 `启动工具.cmd`，或在项目根目录执行：

```powershell
node tools/sfx-picker/server.mjs
```

双击启动脚本会在服务就绪后自动打开浏览器；若工具已运行，会直接打开已有工具。手动启动时打开 <http://127.0.0.1:24780>。仅监听本机，关闭最初启动服务的命令行窗口或按 Ctrl+C 即退出后台，保存的决定保留；仅关闭浏览器页不会退出后台。重复打开时出现的临时窗口退出不影响原服务。Windows 额外监测启动进程，即使命令行被直接终止也会自动退出并释放端口。启动失败会停留显示报错。可设置 `SFX_PICKER_PORT` 换端口。

Windows 启动脚本使用纯 ASCII 与 CRLF 换行，`.gitattributes` 固定该目录 CMD 文件的换行格式；编辑后不要另存为只有 LF 的批处理文件。

## 选择与保存

- 左侧选择操作，每项有 A～D 四个候选，显示作者、原文件名、时长、大小和作者页面。
- “试听”单独播放；“连续比较”依次播放当前来源筛选后的备选。同一时间只播放一条，切换操作或点“停止”即停止。
- “采用此音效”确定选择；还可标记“本项静音”或“需要更多备选”，填写修改意见。
- 决定和试听音量自动保存，右上角显示状态。真实决定在 `.cache/sfx-picker/selection.json`；浏览器另留未保存决定的本机备份。它们不进入版本库或游戏包。
- “导出决定”下载含逐项选择、备注、来源信息及所选资源总大小的 JSON，可交给开发者实施。“导入决定”恢复同一版清单的决定；无效文件不会覆盖当前选择。
- 多窗口修改会提示冲突；先导出当前页，再刷新读取最新决定。
- 快捷键：1～4 试听，Shift+1～4 采用，左右方向键切换操作，Esc 停止。编辑备注时不会触发快捷键。

## 素材与体积

只采用 TAM、The Matchmakers、On-Jin 作者来源。原件在 `.cache/sfx-library/originals/`，试听版在 `.cache/sfx-library/audio/`。来源 URL、原始 SHA-256 与大小、处理版时长与大小均记录在 `catalog.json`。

试听版去片头静音，转单声道 22,050 Hz OGG Vorbis q3，按原件峰值统一到约 −6 dB，不改速度或音高。峰值对齐不表示主观响度完全相同。

全库 804,256 字节（785.4 KiB）仅供决策。每项选一个，未计复用时共 167,273～319,573 字节（163.4～312.1 KiB），复用去重后更低。工具实时按独立文件计大小，预算 512 KiB。最终只将确认文件及必要授权说明纳入游戏，完整备选库和工具不进入发行包。

## 将决定应用到游戏

工具继续用于试听和修改；页面保存或导入决定不会自动改游戏。当前已采用的快照为 `tools/sfx-picker/applied-selection.json`。后续在工具中调整、导出后，在项目根目录执行：

```powershell
node tools/sfx-picker/apply.mjs "导出的决定.json"
npm.cmd run check
npm.cmd run build
```

应用脚本要求全部 30 项已采用或静音，并核对候选、清单标识、音频大小和 512 KiB 预算。只复制确认的独立文件，生成 `src/client/selectedSounds.ts`、`public/sfx/` 及授权说明，保存新的采用快照；不修改工具正在使用的 `.cache/sfx-picker/selection.json`。当前结果为 24 项采用、6 项静音、22 个文件共 186,938 字节。卡片使用备注只保留为后续更清脆素材的待办，当前文件原样采用。

## 准备与验证素材

需要 Python、ffmpeg、ffprobe；无需 Python 第三方包。

```powershell
# 不写文件，仅检查当前素材
python tools/sfx-picker/prepare.py --verify-only
# 从本机原件重新生成，不访问网络
python tools/sfx-picker/prepare.py
# 仅在缺少原件时，从作者处取得
python tools/sfx-picker/prepare.py --fetch
# 使用隔离决定目录检查工具
node tools/sfx-picker/check.mjs
# Windows 真实 CMD 启动、重复打开及错误停留检查
node tools/sfx-picker/check-launcher.mjs
```

获取时核对原件 SHA-256。TMM 从官网 ZIP 获取并核验 CRC，只写已知候选文件；On-Jin 从作者页面重新解析会变动的音频目录。源站文件变化会停止并报告。不同 ffmpeg 版本可能改变编码大小和清单标识；重建前先导出决定。

检查使用项目现有 Playwright 和 Chrome，数据及截图在 `.cache/sfx-picker-check-*`，不修改真实决定。可通过 `SFX_PICKER_BROWSER` 指向其它 Chromium 浏览器。

## 使用条件

- [TAM](https://www.tam-music.com/interface)：保留版权，非商用免费，商用按条款署名可免费使用，禁止素材单独再分发。
- [The Matchmakers](https://osabisi.sakura.ne.jp/m2/material3.html)：保留版权，允许有偿／无偿作品嵌入、加工、改名；禁止单独作为素材再分发和文件热链。
- [On-Jin](https://on-jin.com/kiyaku.php)：个人／社团等按条款可使用，事业用途须联系许可；裸露文件须署名及禁止二次分发说明。

音效不适用源码开源许可。本机审听目录不得作为素材包或公开音效库转发；导出的决定只包含元数据，不包含音频。
