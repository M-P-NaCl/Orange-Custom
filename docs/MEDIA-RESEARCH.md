# 作品媒体链接接入调查

**当前开放范围（DEV-93）**：直链暂时隐藏且不加载，保留格式与播放器源码供以后恢复。来源选择开放 YouTube、SoundCloud、Bilibili、Spotify 和网易云音乐。下文包含直链的调查与冒烟属于历史记录；当前运行 `smoke-music.mjs` 时，直链会被功能开关直接阻止，不产生媒体请求。

核验日期：2026-11-20。下文保留 DEV-89 调查依据；DEV-90 已实现地图／角色“来源＋链接”、工坊试听、自动／节点切歌及两级开关，当前行为以 [创作指南](CREATION.md)、[规则](RULES.md)、[架构](ARCHITECTURE.md) 为准。个人音乐默认开启；只使用原生循环，不再采用下文调查中的 SoundCloud FINISH 重播或 Spotify 进度重播候选。

## DEV-90 外站冒烟

`node scripts/smoke-music.mjs` 使用实际适配器、全新浏览器上下文和临时本机 HTTP 页面（no-referrer），不登录外站、不读工坊或存档。结果与截图写入 `.cache/media-playback-*`；HTTP 页面和浏览器正常关闭。2026-11-20 本轮结果：

- Bilibili 样例实际播放：内部视频 paused=false、currentTime≈5.28 秒、duration=590 秒、loop=false；未验收全长播放。
- 直链样例请求 ERR_CONNECTION_CLOSED，适配器报告失败并移除播放器。
- YouTube SDK／播放器能够初始化，但随后报告播放错误；没有确认进度，不能据此认定实际播放通过或来源策略对所有环境均有效。
- SoundCloud 的部分播放器脚本 ERR_CONNECTION_CLOSED，观察窗口内未确认实际播放；Spotify 未确认 SDK 就绪或实际播放；网易只确认外链播放器外壳，未观察到媒体进度。

这次冒烟不代表六来源全部实际播放通过，也不验证任何来源完整播放／循环。常规浏览器用模拟外站验证生命周期、参数、开关与顺序，真实网络测试与其分开。待真人使用可达网络和自选曲目复验各平台登录／试听／完整播放；无需向游戏提供账号凭证。

## 结论与证据边界

| 来源 | 建议路线 | 循环能力 | 当前证据 |
| --- | --- | --- | --- |
| 文件直链 | 原生 HTML audio／video | 原生 loop | HTML 标准和 MDN；具体站点仍须验收 |
| YouTube | 官方 IFrame Player API | loop + 单视频 playlist | 官方文档明确支持；本项目来源策略待验证 |
| SoundCloud | 官方 Widget + Widget API | FINISH 后 seekTo(0)、play() | 官方接口支持这些操作；组合行为待有声验证 |
| Bilibili | 官方站外 iframe | 公开接口未确认 | 官方参数说明 + 样例播放器入口 HTTP 核验 |
| Spotify | 官方 Embed，按需加载 IFrame API | 无原生循环开关，事件重播只可试验 | 官方方法／事件文档；完整歌曲与循环待验证 |
| 网易云音乐 | 单曲 outchain iframe 候选 | 外部控制与内建循环均未确认 | 样例播放器入口 HTTP 核验；缺完整官方控制文档 |

HTTP 200、无禁止嵌入响应头、iframe load 都不代表歌曲可播放，更不代表完整播放或循环成功。本轮没有登录平台、没有实际收听或测量连续两轮播放；不要将待验证项标成正式支持。

## 通用实现边界

- 内容层建议只存可选 `mediaUrl` 字符串；平台类型／ID 由客户端解析。不要将第三方 iframe HTML、脚本或授权令牌写入作品。内容校验、房间共享／差异说明、导入导出、草稿、AI 交换与存档路径需一起核查，不能只加输入框。
- “无特殊参数”指作者不配置播放器；歌曲 ID、YouTube 的 v 等可能原本就在查询串里，不能把所有查询参数删掉。文件直链的签名参数也须保留；带有效期的签名链接不适合长期作品。
- 首期接受完整单曲／视频链接；拒绝直播、歌单、专辑、频道和任意网页嵌入。短链另列能力：浏览器 fetch 跟随重定向仍受 CORS 限制，不能假设可直接解析 b23.tv、spotify.link、网易分享短链。初期提示粘贴完整链接，避免引入房主代理。
- 玩家点击启用前不设置媒体 src、不创建第三方 iframe、不加载 SDK；仅 preload=none 不是完全不联网的保证。播放器被浏览器阻止时，保留其播放按钮。
- 同一客户端保持一个当前媒体播放器，切换时停止并销毁旧实例；原生媒体 pause 后移除 src 并 load，SoundCloud 先解绑事件，YouTube／Spotify 调用 destroy。对于无控制 API 的 iframe，移除实例停止播放，不伪造统一音量控制。
- 加载、循环、失败处理全部在客户端，不等待全员播放，不加入 useSynchronizedPresentation 的演出完成确认；不回传播放进度、不补播历史音频、不向房主发媒体心跳。相同媒体不能因普通状态快照反复从头加载。
- iframe 的父页面不能直接修改内部 audio／video。只能采用该平台公开支持的 SDK／消息协议；不能靠定时刷新 iframe 模拟循环，这会干扰暂停、缓冲与登录，也无法准确识别结束。
- 视频平台显示真实可见的官方播放器；占位图只能用于尚未启用时，不能覆盖正在播放的画面、控制栏或广告。不提取平台音频流、不增加解析代理。视频的客户端流量／解码负担不能按纯音频估算。
- 文件入口只接受 HTTPS，排除带用户名密码的 URL 和明显本机／私网目标；服务端只做字符串与 URL 结构校验，不代下载。远程重定向的最终地址仍是残余边界，不能声称仅凭初始 URL 已完全排除私网访问。

## 文件直链

接收真正的媒体文件 URL，而非网盘分享 HTML 页面。首期建议 MP3 音频、MP4 视频；无后缀或格式不明的地址可在本地试听时尝试原生媒体并给出明确失败状态，不能仅凭后缀判断可播放性。HLS／DASH 不纳入原生文件路线的跨浏览器保证。

在玩家授权后设置 src，原生 audio／video 使用 controls、loop、preload=none；视频加 playsInline。显式 play() 的 Promise 拒绝需显示手动播放入口。处理 error、stalled／waiting 和超时；超时不应无限自动重试。

直接播放通常不要求目标提供可供 JavaScript 读取的 CORS 响应；不要无理由设置 crossOrigin=anonymous。若以后增加 fetch 下载、Web Audio 分析／处理，则另需 CORS。拖动与循环效率还取决于文件容器、缓存和服务器 Range 支持；原生 loop 不保证音乐级无缝衔接。

来源：[audio](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/audio)、[crossOrigin](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/crossOrigin)、[自动播放](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)。

## YouTube

解析 `youtube.com/watch?v=ID`、`youtu.be/ID`、`youtube.com/shorts/ID`、`youtube.com/embed/ID`，严格验证主机和 11 位 ID。只保留当前视频，忽略原链接的列表与起播时间。

候选嵌入地址：

```text
https://www.youtube.com/embed/VIDEO_ID?enablejsapi=1&playsinline=1&controls=1&loop=1&playlist=VIDEO_ID
```

推荐加载官方 `https://www.youtube.com/iframe_api` 后使用 YT.Player；origin 设置为实际页面的 location.origin。不需要为普通公开视频嵌入引入 Data API key 或房主 OAuth。loop=1 必须配同一视频的 playlist，不能只设置 loop。

用 onReady／onStateChange／onError／onAutoplayBlocked 更新本地界面；playVideo、pauseVideo、setVolume、destroy 支持统一控制。不可嵌入／私有／删除内容显示原站入口。播放器至少 200×200，建议 480×270；保持画面和控制栏可见。折叠面板时暂停，不设计后台隐藏播放。

本项目特有问题：`server/index.ts` 对外访客 `/join` 设置 `Referrer-Policy: no-referrer`。官方错误 153 表示缺 HTTP Referer 或等价客户端标识；不能把 origin 参数当作通用补救。实现时优先验证仅在 YouTube iframe 上设置 referrerPolicy=strict-origin 的最小调整，并保留访客页整体策略；分别测试本机 HTTP、LAN 访客 HTTP 和 Photon 的本机浏览器页面。不得通过发送完整邀请 URL 解决，以免把 room 查询参数带给第三方。

来源：[参数与循环](https://developers.google.com/youtube/player_parameters)、[IFrame API／错误码](https://developers.google.com/youtube/iframe_api_reference)、[客户端标识与显示要求](https://developers.google.com/youtube/terms/required-minimum-functionality)。

## SoundCloud

接收公开单曲 `https://soundcloud.com/作者/曲目`。排除 sets 和个人主页；短链／私有 secret 链接先不承诺支持。

```text
https://w.soundcloud.com/player/?url=ENCODED_TRACK_URL&auto_play=false
SDK: https://w.soundcloud.com/player/api.js
```

用 URLSearchParams 编码完整单曲地址；不需要先通过 REST API 查曲目 ID，不引入 OAuth／REST client secret。显示官方 Widget（166px 高的单曲播放器可作起点）。SDK 懒加载一次，READY 后可操作。

循环实现草案：

```js
widget.bind(SC.Widget.Events.FINISH, () => {
  if (!enabled || !loopRequested || !isCurrentGeneration()) return;
  widget.seekTo(0);
  widget.play();
});
```

FINISH、seekTo、play 均有官方定义；上面是组合方案，不是已验收代码。需验证连续两轮、手动暂停不会复起、切换作品后旧事件不会再播、浏览器拒播与曲目下架。可用 pause、setVolume、ERROR 与 PLAY 更新控制状态；不承诺无缝循环或任意曲目均可用。

来源：[Widget API](https://developers.soundcloud.com/docs/api/html5-widget)、[oEmbed](https://developers.soundcloud.com/docs/oembed)。

## Bilibili

首期仅接普通 UGC `https://www.bilibili.com/video/BV...`；avID 可选兼容，不接番剧／直播。无分 P 参数默认第一 P；若后续接受 p，需作为内容身份保留，不能把它当纯跟踪参数删除。

```text
https://player.bilibili.com/player.html?bvid=BV_ID&p=1&autoplay=0&danmaku=0
```

显示官方 iframe；玩家可直接点击内置播放按钮。官方文档列出 bvid／aid／cid、autoplay、muted、t、danmaku、p 等，但没有 loop 或父页面结束事件 API。本轮未确认可用的官方自动循环路线，不把 loop=1 或自编 postMessage 当作已支持参数。可以加入手动“重新加载播放器”按钮，但不能称其为自动循环。

下一步专门验收外链播放器自身是否提供单视频循环选项、是否记住偏好、是否能由公开接口默认启用。若只有手动选项，标明“在播放器内选择循环”；若没有，则本来源只能以“可播放、自动循环暂不可用”交付。占位视频区域不会消除这项接口缺口。

来源：[官方站外播放器参数](https://player.bilibili.com/)。本轮样例入口返回 HTML 200，未观察实际视频播放。

## Spotify

首期接受 `https://open.spotify.com/track/ID`，可规范化 `/intl-xx/track/ID`；不接歌单／专辑。直接构造官方 Embed，或懒加载 `https://open.spotify.com/embed/iframe-api/v1` 创建 controller，传 `spotify:track:ID`。

```text
https://open.spotify.com/embed/track/TRACK_ID
```

保留官方 allow 中的 encrypted-media、autoplay 等必要授权，显示至少 280px 宽、建议 152px 高的紧凑播放器。不把不透明 sandbox 限制硬套给所有平台：它可能破坏登录、DRM 或 SDK 握手。嵌入路线无需本项目保存 Spotify OAuth token，但能否完整播放由平台、用户状态、浏览器 DRM 和地区等共同决定；可能只有试听。

IFrame API 有 restart、pause、playback_update、playback_started，没有文档化的 loop 开关或专用 ended 事件。技术试验路线是在已实际开始、未被用户暂停、未缓冲、同一 playingURI、duration>0 且观察到真实终点时调用 restart，并使用一次性锁防止多次触发。不能只凭 isPaused 或接近尾部的阈值重播，避免把用户暂停当结束或提前切掉尾音。若终点事件不可靠，退回播放器手动重播；不要不断重载 iframe。

文档中的 seek 描述仍针对播客，不能直接据此保证歌曲 seek 可用。Web Playback SDK + REST repeat 是另一套授权／Premium 方案，不属于本次单链接轻量嵌入；还涉及用途政策，不建议用它补齐本轮循环。

来源：[IFrame API](https://developer.spotify.com/documentation/embeds/references/iframe-api)、[尺寸／嵌入](https://developer.spotify.com/documentation/embeds/tutorials/creating-an-embed)、[试听／DRM](https://developer.spotify.com/documentation/embeds/tutorials/troubleshooting)、[Widget 条款](https://developer.spotify.com/documentation/embeds/terms)。

## 网易云音乐

候选输入：`https://music.163.com/song?id=数字` 和 `https://music.163.com/#/song?id=数字`。后者必须单独解析 fragment 中的路由和查询，不能只读取 URL.searchParams。m/song 形式可列为补充解析用例。拒绝歌单／电台／分享短链作为首期输入。

```text
https://music.163.com/outchain/player?type=2&id=SONG_ID&auto=0&height=66
```

这是一条待浏览器验证的单曲 iframe 路线，不是本轮查到的版本化官方 SDK 契约。播放器尺寸先采用约 330×86，再以实际显示验收。公开的结束消息／控制 SDK、单曲是否默认循环均未确认；不能虚构 loop 参数。若播放器自身能循环，可用其内建行为；否则只提供播放器手动操作和原站入口。

不推荐 `https://music.163.com/song/media/outer/url?id=ID.mp3` 作为自动提取直链方案：本轮样例最终跳转 `/404`，状态仍是 HTTP 200、Content-Type 为 HTML。这说明只检查响应码会误判成功，不证明所有曲目均失效。也不接入私有 weapi 解密、用户 Cookie 或第三方解析代理来补齐。

第一方入口：[外链播放器样例](https://music.163.com/outchain/player?type=2&id=347230&auto=0&height=66)。本轮该地址返回 HTML 200、无 X-Frame-Options，CSP 为 upgrade-insecure-requests；这只确认外壳可取，未确认内部曲目与循环。

## 可复现入口核验

以下 Node.js 24 代码可保存到 `.cache/media-endpoint-probe.mjs`，从仓库根运行 `node .cache/media-endpoint-probe.mjs`。只读三个公开入口，不读工坊、存档、账号或房间数据；媒体响应只取响应头后取消正文，不将音乐存入仓库。

```js
const urls = [
  'https://music.163.com/outchain/player?type=2&id=347230&auto=0&height=66',
  'https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&autoplay=0',
  'https://music.163.com/song/media/outer/url?id=347230.mp3',
];
await Promise.all(urls.map(async url => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    console.log({ url, status: response.status, finalUrl: response.url,
      contentType: response.headers.get('content-type'),
      frameOptions: response.headers.get('x-frame-options'),
      csp: response.headers.get('content-security-policy') });
    await response.body?.cancel();
  } catch (error) { console.log({ url, error: String(error) }); }
}));
```

## 后续验收与接入位置

建议新建独立 `src/client/media/` 适配层与常驻播放器组件；作品属性入口在 `src/workshop/Workshop.tsx`，共用字段／校验在 `src/shared/types.ts`、`src/shared/content.ts`，偏好在客户端设置。播放器置于稳定的对局／工坊预览容器，不放进会按事件频繁挂载销毁的 `GamePresentation` 弹窗。

实现前仍需确定“作品链接何时成为当前媒体”：手动点击作品、角色选择、地图开局、出牌等是不同触发语义。本轮只确定来源与播放候选路线，不自行加入自动抢占／优先级规则。暗牌链接不得因预加载或网络请求提前暴露。

后续用 `.cache/media-playback-*` 浏览器 profile 和隔离服务数据目录验收；不复用真人账号／存档。每个平台记录：首次点击、实际开始、完整结束、第二轮开始、暂停不复起、切换停止、离房停止、断网、私有／下架／会员内容，以及主机与访客两条入口。Spotify 再区分试听与完整播放；B 站／网易再确认播放器内循环。业务自动化使用模拟适配器，真实外站冒烟单独运行，避免让 CI 依赖外网或曲目永久可用。
