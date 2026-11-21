# 原作同源音效与替代候选

2026-11-21 核验。状态：待用户试听，未接入游戏、未打包、未提交。旧 Kenney 候选保留为历史资料，本清单优先。

## 本轮结果

- 从作者官网下载 The Matchmakers 旧包（26,666,021 字节、ZIP CRC 全部通过），TAM 游戏／菜单／短乐句素材取得 168 文件；On-Jin 原始 8 候选及扩展 60 文件。
- 成功解码并比对作者文件 1,867 个，包含部分 WAV／MP3 同素材双版本，不是 1,867 种独立声音。与本机原作 115 个参考音效进行 PCM 比对。
- 找到 7 条高可信同源关系；这是波形证据推断，不是文件字节相同或作者签发的逐文件对应表。原作有转码、声道与片头片尾差异。
- 未匹配的原作常用音：DECISION、CANCEL、CARDGET、CARDUSE、DICE_SPIN1／2、TRAPSET、TRAPTRIGGER、ENCOUNTER、HIT、SHIELD、EVASION、KO、HEALING、POWERUP、BATTLEWIN、NORMACLEAR、WARP、STAR、TURNSTART、STOCKEFFECT、DISCARD 等。结论仅限本次下载与比对范围，不能证明其它来源或加工版不存在。

## 高可信同源文件

| 原作参考名 | 作者原文件 | 作者 | 32 kHz 波形相关 | 取得方式 |
|---|---|---|---:|---|
| MISSILEHIT | bom06.wav | The Matchmakers | 0.9896 | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| LAUNCH | burst00.wav | The Matchmakers | 0.9834 | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| STATUS1 | status1.wav | TAM Music Factory | 0.9644 | [作者页面](https://www.tam-music.com/se/game) |
| STATUS2 | status4.wav | TAM Music Factory | 0.9458 | [作者页面](https://www.tam-music.com/se/game) |
| MIRACLE | pattern03.wav | TAM Music Factory | 0.9709 | [作者页面](https://www.tam-music.com/se/game) |
| ALERT | alarm01.wav | The Matchmakers | 0.9960 | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| QPS_DAMAGE | puu46.wav | The Matchmakers | 0.9857 | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |

TMM 的四条除警报之外属于原作特殊效果。将它们拟用为本项目战斗开始／陷阱触发等，是重新分配用途，不应写成“原作同一操作音效”。M7（puu46）仅为额外同源备选，不默认作为普通伤害声。

## 全部操作的候选与试听

本机私有审听页：`.cache/sfx-same-source/review.html`。仅使用作者官网下载文件的处理版，不嵌入原作参考音效；不作为网站、素材包或公开试听库发布。提供原文件名及作者页面，方便按原站条款独立取得。

试听版处理：仅去掉开头静音，转单声道 22,050 Hz OGG Vorbis q3；未改速度或音高，也未统一响度。表中时长与大小均为实际处理版。未试听评定主观听感。所有候选待用户逐条确认。

| 编号 | 本项目拟用操作 | 作者文件 | 身份 | 时长 | OGG 大小 | 原站入口 |
|---|---|---|---|---:|---:|---|
| 01 | 轮到自己操作 | botan_b01.mp3 | 替代候选 | 0.57 s | 3.9 KiB | [作者页面](https://on-jin.com/sound/listshow.php?pagename=muci&title=%E3%83%9C%E3%82%BF%E3%83%B3%E9%9F%B301&janl=%E6%9B%B2%E7%B3%BB%E9%9F%B3&bunr=%E3%82%AF%E3%83%AA%E3%83%83%E3%82%AF%E3%83%BB%E9%81%B8%E6%8A%9E%E3%83%BB%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%AB&kate=%E3%83%9C%E3%82%BF%E3%83%B3%E9%9F%B3) |
| 02 | 掷骰（滚动与落定） | spo_ge_saikoro_single01.mp3 | 替代候选 | 1.48 s | 6.4 KiB | [作者页面](https://on-jin.com/sound/listshow.php?pagename=spo&title=%E3%82%B5%E3%82%A4%E3%82%B3%E3%83%AD%E3%83%BB1%E3%81%A4%E8%BB%A2%E3%81%8C%E3%81%9901&janl=%E9%81%8B%E5%8B%95%E3%83%BB%E9%81%8A%E6%88%AF%E7%B3%BB%E9%9F%B3&bunr=%E3%82%B5%E3%82%A4%E3%82%B3%E3%83%AD&kate=%E7%8E%A9%E5%85%B7) |
| 03 | 使用卡片 | power08.wav | 替代候选 | 0.53 s | 6.3 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 04a | 布置陷阱 | kachi00.wav | 替代候选 | 0.25 s | 4.4 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 04b | 陷阱触发 | bom06.wav | 高可信同源：MISSILEHIT | 0.62 s | 7.0 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 05 | 战斗开始 | burst00.wav | 高可信同源：LAUNCH | 0.70 s | 7.0 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 06a | 战斗／非战斗受伤 | hit23.wav | 替代候选 | 0.27 s | 5.0 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 06b | 成功格挡 | kan00.wav | 替代候选 | 0.51 s | 6.4 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 06c | 成功闪避 | sword2.wav | 替代候选 | 0.21 s | 4.6 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 07a | 倒地 | se06.wav | 替代候选 | 0.77 s | 7.4 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 07b | 复活 | status3.wav | 替代候选 | 1.98 s | 13.0 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 08a | 升级 | decide16.wav | 替代候选 | 2.69 s | 14.0 KiB | [作者页面](https://www.tam-music.com/se/menu) |
| 08b | 自己获胜 | clear1.mp3 | 替代候选 | 4.28 s | 22.4 KiB | [作者页面](https://www.tam-music.com/se/phrase) |
| 08c | 其他玩家获胜 | error3.wav | 替代候选 | 1.06 s | 6.8 KiB | [作者页面](https://www.tam-music.com/se/menu) |
| 09a | 走格落子 | spo_ge_osero01.mp3 | 替代候选 | 0.87 s | 5.6 KiB | [作者页面](https://on-jin.com/sound/listshow.php?pagename=spo&title=%E3%82%AA%E3%82%BB%E3%83%AD%E3%83%BB%E3%82%B3%E3%83%9E01&janl=%E9%81%8B%E5%8B%95%E3%83%BB%E9%81%8A%E6%88%AF%E7%B3%BB%E9%9F%B3&bunr=%E3%82%AA%E3%82%BB%E3%83%AD&kate=%E7%8E%A9%E5%85%B7) |
| 09b | 传送 | warp00.wav | 替代候选 | 2.12 s | 11.6 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 10a | 抽牌 | sei_ge_albam_page_hajiku01.mp3 | 替代候选 | 1.06 s | 5.6 KiB | [作者页面](https://on-jin.com/sound/listshow.php?pagename=sei&title=%E6%9C%AC%E3%83%BB%E3%82%A2%E3%83%AB%E3%83%90%E3%83%A0%E3%83%BB%E3%83%9A%E3%83%BC%E3%82%B8%E5%BC%BE%E3%81%8F&janl=%E7%94%9F%E6%B4%BB%E7%B3%BB%E9%9F%B3&bunr=%E6%9C%AC%E3%83%BB%E9%9B%91%E8%AA%8C&kate=%E6%9B%B8%E7%89%A9) |
| 10b | 弃牌 | sword1.wav | 替代候选 | 0.24 s | 4.7 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 11a | 星星增加 | coin00.wav | 替代候选 | 0.41 s | 6.8 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 11b | 星星减少 | status2.wav | 替代候选 | 0.62 s | 6.6 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 12 | HP 恢复 | get1.wav | 替代候选 | 0.98 s | 8.3 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 13a | 获得储备效果 | status1.wav | 高可信同源：STATUS1 | 1.00 s | 8.4 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 13b | 消耗储备效果 | se05.wav | 替代候选 | 0.11 s | 4.3 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 13c | 储备结束／到期 | status4.wav | 高可信同源：STATUS2 | 1.97 s | 13.2 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 14a | 场地事件 | pattern03.wav | 高可信同源：MIRACLE | 2.30 s | 16.4 KiB | [作者页面](https://www.tam-music.com/se/game) |
| 14b | Boss 登场 | alarm01.wav | 高可信同源：ALERT | 3.08 s | 20.2 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |
| 15 | 思考时间提醒 | botan_b03.mp3 | 替代候选 | 0.57 s | 6.0 KiB | [作者页面](https://on-jin.com/sound/listshow.php?pagename=muci&title=%E3%83%9C%E3%82%BF%E3%83%B3%E9%9F%B303&janl=%E6%9B%B2%E7%B3%BB%E9%9F%B3&bunr=%E3%82%AF%E3%83%AA%E3%83%83%E3%82%AF%E3%83%BB%E9%81%B8%E6%8A%9E%E3%83%BB%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%AB&kate=%E3%83%9C%E3%82%BF%E3%83%B3%E9%9F%B3) |
| 16a | 选中卡片／路径／选项 | cursor1.wav | 替代候选 | 0.16 s | 4.7 KiB | [作者页面](https://www.tam-music.com/se/menu) |
| 16b | 确认提交 | decide7.wav | 替代候选 | 0.93 s | 8.0 KiB | [作者页面](https://www.tam-music.com/se/menu) |
| 16c | 取消／返回 | cancel1.wav | 替代候选 | 0.20 s | 4.5 KiB | [作者页面](https://www.tam-music.com/se/menu) |
| M7 | 同源备选：原作 QPS_DAMAGE | puu46.wav | 高可信同源：QPS_DAMAGE | 1.26 s | 10.0 KiB | [作者页面](https://osabisi.sakura.ne.jp/m2/archive00.html) |

## 体积、授权及验证

- 30 个操作候选原素材合计 1,511,711 字节；试听 OGG 合计 **255,670 字节（249.7 KiB）**。包含 M7 共 31 条为 **265,903 字节（259.7 KiB）**，均小于 512 KiB 预算。
- 当前仅审听处理版的实测大小，最终响度／裁剪／压缩仍待用户确认；未重打游戏包，不能将此数字称为最终 ZIP 增量。最大单条时长约 4.295 秒（结算乐句）。
- 所有试听 OGG 经 ffprobe 核对；无界面 Chrome 打开本机 review.html，31 条音频均能加载解码取得时长。
- The Matchmakers 和 TAM 按各自作品嵌入许可使用；On-Jin 仍有个人／社团与事业用途的区别，裸露文件须附来源及禁止二次分发说明。详细条款见 `docs/SFX-RESEARCH.md`。素材不改标 CC0，不自动适用源码开源许可，不供工坊导出为素材。
- 原素材取得 URL、版权条款、原始 SHA-256、原始及处理版大小、同源依据：`docs/SFX-SAME-SOURCE.json`。源站禁止直链的素材在本页只给原站页面，不提供公网文件热链。

## 对应关系与复核限制

- 原作包本地静态清单由 REA 核验，manifest `agm_91311c6bc215300e51e742dd4c1eae5cd31e7b7af87dd1c1c643178831050870`；库存 Evidence `ev_5038a9c60d94fbd407049cfb42323baee1f57df17d31ca92839495cac4efa857`。包 SHA-256 及七条作者文件身份固定在 `docs/SFX-SOURCE-MATCHES.json`。REA 会话已关闭。
- 初筛为 8 kHz 单声道去静音后的滑动归一化互相关；长度比例筛选 0.45～2.2。对八个较高候选以 32 kHz、±0.3% 速度微调复核。不是变调、剪辑、混音版本的穷尽识别。
- MIRACLE／pattern03 在 8 kHz 时约 0.897，但 32 kHz 复核约 0.971、主体长度相近，升为高可信；LASER／gun11_r 复核仅约 0.829，不列已对应。
- BATTLEWIN／On-Jin botan_b25 初筛约 0.766，±2% 速度复核无提升，分段波形大部分不一致，仅包络相似；没有判为同源。
- 数值匹配初版在全零窗口遇到浮点能量抵消，出现超过 1 的无效分数；已修正为忽略低能量窗口，最终仅采用 `.cache/sfx-same-source/full-matches.json` 及 refined-matches.json，旧 matches.json 不作证据。

## 复现入口

1. 按 `docs/SFX-SAME-SOURCE.json` 的作者页面与 acquisition_url 取得原文件，保留清单所列相对缓存路径。TMM 从官方旧 ZIP 取 source_file，先核对 `docs/SFX-SOURCE-MATCHES.json` 中 ZIP 哈希。
2. 仅在本机将自己拥有的原作 audio.pak 内 se/*.oga 作为比较输入放入 `.cache/sfx-same-source/reference/se/`；不把原作参考文件加入发布目录、源码提交或试听页。
3. 本机 Python（NumPy）及 ffmpeg 可用时执行 `python tools/sfx-research/match_audio.py`，再执行 `python tools/sfx-research/refine_matches.py`；结果落在隔离缓存 full-matches.json 与 refined-matches.json。
4. 本次官网目录快照、下载脚本、续传脚本、31条私有审听页构建脚本及浏览器解码检查在 `.cache/sfx-same-source/`，均不进入发行包。
