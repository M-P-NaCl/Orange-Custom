# 对局音效候选与试听

核验日期：2026-11-21。状态：等待用户逐条确认，未接入游戏、未发布。

用户已接受全部 16 类操作，要求声音可以抽象，但不同操作之间要有区分度，并控制包体。以下按来源分类、长度与大小拟定用途；尚未进行主观听感验收。

来源为 Kenney 官方 CC0 音效包；具体试听文件使用公开社区镜像。官方 ZIP 下载本次返回 HTML，因此没有声称文件已与官方压缩包逐字节比对。30 个镜像文件均已下载成功，大小、SHA-256 与镜像索引一致，并通过 ffprobe 验证为 Vorbis 音频。

来源与授权：

- [casino-audio](https://kenney.nl/assets/casino-audio)
- [digital-audio](https://kenney.nl/assets/digital-audio)
- [impact-sounds](https://kenney.nl/assets/impact-sounds)
- [interface-sounds](https://kenney.nl/assets/interface-sounds)
- [music-jingles](https://kenney.nl/assets/music-jingles)
- [CC0 说明](https://creativecommons.org/publicdomain/zero/1.0/)
- [试听镜像与索引](https://github.com/Mcamento8/open-game-sfx-index)

## 逐条候选

试听均为原文件，尚未裁剪、压低音量或更改音高。时长、大小取自已验证文件；KiB = 1024 字节。非战斗受伤复用 06a；骰子 02 使用一条完整短声涵盖滚动与落定。

| 编号 | 拟用操作 | 文件与试听 | 时长（秒） | 大小（KiB） |
|---|---|---|---:|---:|
| 01 | 轮到自己操作 | [question_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/question_001.ogg) | 0.491 | 11.4 |
| 02 | 掷骰（含滚动与落定） | [dice-throw-2.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/casino-audio/dice-throw-2.ogg) | 0.402 | 7.4 |
| 03 | 使用卡片 | [card-place-2.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/casino-audio/card-place-2.ogg) | 0.459 | 7.9 |
| 04a | 布置陷阱 | [drop_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/drop_001.ogg) | 0.110 | 5.7 |
| 04b | 触发陷阱 | [zap1.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/zap1.ogg) | 1.019 | 7.9 |
| 05 | 战斗开始 | [lowThreeTone.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/lowThreeTone.ogg) | 1.019 | 6.9 |
| 06a | 战斗受伤／非战斗受伤 | [impactPunch_medium_000.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/impact-sounds/impactPunch_medium_000.ogg) | 0.431 | 8.6 |
| 06b | 成功格挡 | [impactMetal_light_002.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/impact-sounds/impactMetal_light_002.ogg) | 0.236 | 6.6 |
| 06c | 成功闪避 | [phaseJump1.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/phaseJump1.ogg) | 0.470 | 6.6 |
| 07a | 倒地 | [lowDown.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/lowDown.ogg) | 0.784 | 5.8 |
| 07b | 复活 | [powerUp1.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/powerUp1.ogg) | 1.202 | 8.8 |
| 08a | 升级 | [jingles_NES09.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/music-jingles/jingles_NES09.ogg) | 0.444 | 11.7 |
| 08b | 自己获胜 | [jingles_NES03.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/music-jingles/jingles_NES03.ogg) | 0.604 | 16.2 |
| 08c | 其他玩家获胜 | [jingles_NES00.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/music-jingles/jingles_NES00.ogg) | 1.758 | 39.0 |
| 09a | 走格落子 | [impactSoft_medium_000.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/impact-sounds/impactSoft_medium_000.ogg) | 0.118 | 5.2 |
| 09b | 传送 | [phaseJump2.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/phaseJump2.ogg) | 0.392 | 6.2 |
| 10a | 抽牌 | [card-slide-1.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/casino-audio/card-slide-1.ogg) | 0.601 | 8.6 |
| 10b | 弃牌 | [card-shove-1.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/casino-audio/card-shove-1.ogg) | 0.766 | 10.4 |
| 11a | 星星增加 | [highUp.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/highUp.ogg) | 0.549 | 6.0 |
| 11b | 星星减少 | [highDown.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/highDown.ogg) | 0.522 | 5.7 |
| 12 | HP 恢复 | [powerUp7.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/powerUp7.ogg) | 0.522 | 5.7 |
| 13a | 获得储备效果 | [confirmation_002.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/confirmation_002.ogg) | 0.539 | 13.8 |
| 13b | 消耗储备效果 | [pluck_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/pluck_001.ogg) | 0.102 | 6.2 |
| 13c | 储备结束／到期 | [minimize_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/minimize_001.ogg) | 0.258 | 11.6 |
| 14a | 场地事件 | [open_003.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/open_003.ogg) | 0.314 | 14.7 |
| 14b | Boss 登场 | [threeTone2.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/digital-audio/threeTone2.ogg) | 0.866 | 7.9 |
| 15 | 思考时间提醒 | [error_003.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/error_003.ogg) | 0.533 | 12.0 |
| 16a | 选中卡片／路径／选项 | [select_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/select_001.ogg) | 0.043 | 5.3 |
| 16b | 确认提交 | [confirmation_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/confirmation_001.ogg) | 0.290 | 8.8 |
| 16c | 取消／返回 | [back_001.ogg](https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/main/audio/interface-sounds/back_001.ogg) | 0.064 | 6.8 |

## 体积与采用约定

- 30 个独立 OGG 文件合计 292,319 字节（285.5 KiB / 0.279 MiB）。最长实际时长 1.758 秒。
- 仅候选音效文件以 ZIP Deflate 压缩实测 250,309 字节；这不是重打游戏包的结果，不含后续播放器代码和许可清单。
- 以 DEV-98 的 39,517,328 字节预览 ZIP 作参照，原音效总字节约为其 0.74%。
- 首轮正式音效资源预算不超过 512 KiB；目前原文件已低于预算，不需要为了体积先有损重压缩。
- 只打包确认采用的音效及必要授权说明；整包素材、试听工具、缓存、WAV 与多格式副本不进入发布包。
- 同一用途重复播放只引用同一文件；合并多张抽弃牌的音效，控制走格播放频率，避免叠音。
- 确认后再做响度统一、必要的静音裁剪与游戏内试听，并记录最终资源字节数与发布 ZIP 实际增量。

## 复核入口

- 固定候选、字节数、SHA-256、来源与试听 URL：`docs/SFX-CANDIDATES.json`。
- 本次缓存与 ffprobe 核验结果：`.cache/sfx-review/audio/`、`.cache/sfx-review/verified.json`。
- 本次复核脚本：`python .cache/sfx-review/verify.py`（需网络，仅缺失文件下载；使用 ffprobe）。
- 所有编号均待用户确认。未改游戏执行代码，未运行游戏回归，未打包、未提交。

## 原作同源音效的权利核查（2026-11-21）

用户认为上一轮候选听感不理想，要求核实原作使用免费素材及是否可直接流用。Kenney 清单保留为历史候选，未获采用确认。本节仅核查公开授权，不提取或移植原作资源。

### 已确认的原作来源和游戏文件限制

[发行商官方说明书](https://fruitbatfactory.com/100orange/userguide2.html)的 Credits / Sound Effects 列出七项：The Matchmakers、On-Jin、Oto no Happa、WEB WAVE LIB、TAM Music Factory、ULTIMATE Game Project Department、Oto Jiten。该页没有逐文件来源对应表，也不能证明现行 Steam 版全部新增音效都出自这些来源，不能把“使用多家第三方素材”扩大成“全部音效免费且均可任意再用”。

同页 Conclusion 禁止未经许可转用游戏或其组成数据、向第三方分发。[官方 MOD 文档 Legal Notice](https://steamcommunity.com/sharedfiles/filedetails/?id=2189405817)对所述资源的提取许可限于为原作制作图像 MOD；[官方日文 MOD 手册](https://steamcommunity.com/sharedfiles/filedetails/?id=2203957374)同样限制为原作 MOD 用途。因此现有公开许可不能作为将原作文件搬入本独立游戏的授权依据。社区拆包站点能下载，也不能补足授权。

素材作者保留的权利及其直接授予使用者的许可，与原作整体及加工资源的使用条款应分别核对。从素材作者正规渠道独立取得并按其许可嵌入游戏，是目前可行路径；并非所有原素材都必须再向橙汁申请，但未识别的文件和原作加工版不能自动沿用这一判断。

### 原素材来源核查表

| 来源 | 本次核查结论 | 对本项目的适用判断 |
|---|---|---|
| [The Matchmakers / ザ・マッチメイカァズ](https://osabisi.sakura.ne.jp/m2/material3.html) | 作者保留著作权；允许有偿无偿作品使用、加工、改名，不要求联系或一般署名；禁止作为素材单独再分发、禁止文件直链，比赛另需说明引用。 | 可从作者处独立取得并作为游戏固定反馈声使用；不能把音效当公共素材库重新提供。尚未匹配原作具体文件。 |
| [On-Jin ～音人～](https://on-jin.com/kiyaku.php) | 个人／社团等可按规则免费嵌入作品；营利事业（含个体事业）等须联系并取得许可邮件；禁止素材形式再分发、禁止文件直链。文件因系统限制裸露时，须署名及注明禁止二次分发、擅自利用。 | 本项目若按个人／社团方式制作分发，可按条款使用；不能仅凭“免费游戏”判断是否免联系。需从其普通素材站取得，Niconico 专用高音质素材另有用途限制。 |
| [TAM Music Factory](https://www.tam-music.com/interface) | 作者保留著作权；允许游戏使用，非商用免费且不强制署名；商用以著作权标示换取免费使用；允许剪切、循环、音高及品质调整；禁止素材单独二次分发等。 | 可从作者处独立取得并嵌入；统一保留来源署名适合后续发行。尚未匹配原作具体文件。 |
| Oto no Happa / 音の葉っぱ | 找到历史原站 `http://otonohappa.web.fc2.com/`，本次访问重定向循环，未取得可核验的完整作者条款。 | 待核实；不据二手“免费”介绍认定可用。 |
| WEB WAVE LIB | 历史原站 `https://trans-art.jp/wwl.html` 本次返回 404；未取得完整作者条款。 | 待核实。 |
| ULTIMATE Game Project Department / ULTIMATEゲーム事業部 | 找到历史地址 `http://utm-game-web.hp.infoseek.co.jp/index.html`，本次不可访问；未取得作者原始条款。 | 待核实。 |
| Oto Jiten / 音辞典 | 原作仅列名称，尚未确认到产品卷号和具体文件。查到相近名称的[音・辞典下载版官方使用许可](https://www.sozaijiten.com/license/aj-dl-license/)，是购买者适用的许可，不转移版权、不授予再许可权限，另有软件捆绑、可供第三者下载等限制。 | 该产品是否正是原作此项来源仍须匹配，不能把它当无条件免费素材；若匹配，需自己取得相应许可并核实本项目分发方式。 |

### 本轮结论及后续取证

- 已确认存在原素材同源使用的可行路线：优先 The Matchmakers、TAM，其次按活动性质核查 On-Jin。
- 未确认原作任意一条具体声音的源站文件对应关系；目前不能列出“已确认可流用的原作文件”。
- 下一步若继续选音：以原作常用反馈声为参照，建立“用途 → 原作名称 → 作者源站文件 → 授权 → 时长／字节数”的对应表，匹配不上的单独标注。不得用声音相似直接当作权属证据。
- 素材只固定用于游戏反馈，不默认授予工坊导出、素材分发或统一开源再许可；发布时与源码许可分开说明。
- 上一轮 512 KiB 正式资源预算仍适用；尚未取得或压缩这一轮同源候选，不声称其具体体积。
- 本轮未修改游戏执行代码，未运行游戏回归，未打包，未提交，也没有向任何权利人发送消息。

## 同源检索已执行

2026-11-21 后续检索结果以 [原作同源与替代候选](SFX-SAME-SOURCE.md) 为准：115 条参考与 1,867 个成功解码的作者文件比对，得到 7 条高可信同源，30 个操作候选加 1 个同源备选已制作本机审听页。未接入游戏，仍待用户确认。
