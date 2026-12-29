# 联机指南与维护索引

本文是 Orange Custom 联机的统一入口，供玩家、维护者和接手项目的 agent 查阅。记录当前源码行为；已发行的旧包可能尚未包含公网中转。部署操作细节见 [Cloudflare 中转说明](../cloudflare/README.md)，项目进度见 [交接文档](DEVELOPMENT.md)。

## 快速查找

| 目的 | 入口 |
| --- | --- |
| 朋友如何加入 | [玩家操作](#玩家操作) |
| 判断数据在哪、谁负责结算 | [运行方式](#运行方式) |
| 排查连接、版本或重连问题 | [常见问题](#常见问题) |
| 修改联机代码 | [代码索引](#代码索引)、[接口与生命周期](#接口与生命周期) |
| 本地复验或检查正式服务 | [验证与部署](#验证与部署) |
| 了解尚未验证的事项 | [当前状态](#当前状态) |

## 玩家操作

| 方式 | 房主 | 玩家 | 条件 |
| --- | --- | --- | --- |
| 局域网 | 创建房间，提供房主地址和六位房间码 | 在游戏客户端选择局域网，输入地址与房间码 | 能访问房主的联机端口，默认 TCP 24567 |
| 网页邀请 | 在等待室的「网页邀请」填写朋友可访问的房主地址并复制链接 | 用浏览器打开链接，填写昵称加入或观战 | 浏览器可访问房主的联机端口；网页访客使用房内作品 |
| Cloudflare 公网 | 创建房间，在等待室开启公网联机，复制 16 位房间码 | 使用同版游戏客户端选择公网联机，输入房间码加入或观战 | 双方能访问 Cloudflare；房主保持游戏服务运行 |

- 公网模式由开发配置服务地址，玩家无需填写地址或配置端口转发。首版公网模式仅支持游戏客户端；网页邀请仍走原有 LAN 地址。
- 房主可以关闭公网联机，保留本地房间。重新开启会产生新码。房间内选择角色、卡组、准备、开局和聊天沿用现有界面。
- 房主在本机保存并恢复房间。公网服务不接管房主退出后的对局。旧公网码不用于恢复已结束的中转会话。
- Windows 本机页面默认使用 24566。Android 的 LAN 邀请使用手机可达的 Wi-Fi 地址和联机端口。完整原生说明见 [Android 文档](ANDROID.md)。

## 运行方式

```text
局域网游戏客户端 / 网页访客 ── WebSocket ── 房主本机服务

公网游戏客户端 ── WebSocket ── Cloudflare Worker / Durable Object
                                      │
                           房主主动建立的 WebSocket
                                      │
                              房主本机 RoomManager
                                      │
                              游戏引擎与本地存档
```

| 数据或职责 | 所在位置 |
| --- | --- |
| 规则结算、CPU、玩家权限、私有视图、作品合并 | 房主的 `RoomManager` 与游戏引擎 |
| 房间进度与工坊 | 房主本地数据目录，分别使用 `rooms.json`、`library.json` 等文件 |
| 公网连接协调与消息转发 | 每个公网码对应一个 Durable Object |
| 中转恢复所需信息 | Durable Object 保存路由会话所需信息，使用 WebSocket 休眠附件；不持久化完整对局或手牌 |
| 席位恢复凭证、内容缓存 | 客户端本地浏览器／应用数据；完整备份可能包含身份与隐藏信息，应妥善保管 |

所有客户端收到的手牌、卡组与选择信息由房主按席位投影。公网适配层为每个连接创建独立 `Connection`，将消息限制在对应房间，复用本地校验与广播。

## 接口与生命周期

| 接口 | 用途 |
| --- | --- |
| `/relay/host/:code` | 房主连接 Worker 的 WebSocket |
| `/relay/client/:code` | 公网玩家连接同一码的 WebSocket |
| `POST /api/relay/start` | 本机开启中转，请求体含 `roomId` |
| `POST /api/relay/stop` | 本机关闭中转，请求体含 `roomId` |
| `GET /api/relay/status?roomId=...` | 查询配置状态、连接阶段和公网码 |
| `GET /api/config` | 本机配置与版本信息，包括可选 `relayUrl` |

本机写操作沿用现有本机请求凭证。中转协议版本为 `RELAY_VERSION`，游戏握手另行比较构建标识、协议版本和规则版本。公网码为 16 位大写十六进制；LAN 房间码为六位，两者分别使用。

1. 房主手动开启公网联机，本机生成码并连接 Worker。成功后状态为 `online`，界面显示复制入口。
2. 玩家连接相同码并发送原有游戏消息。中转以连接编号区分玩家，房主适配层交给对应的 `Connection`。
3. 连接中断后客户端尝试重新连接并恢复席位。房主中转连续断开超过 120 秒，本机结束该次公网会话；主动关闭也会结束中转。
4. 房主可继续使用本地房间。重新开启公网会生成新码；房主进程退出后没有云端接管。

## 代码索引

| 文件 | 负责内容 |
| --- | --- |
| [server/rooms.ts](../server/rooms.ts) | 房间、席位、存档、规则调用、广播与断线处理 |
| [server/service.ts](../server/service.ts) | 本机 HTTP、LAN WebSocket、网页访客入口和中转 API |
| [server/incoming.ts](../server/incoming.ts) | 入站游戏消息解析 |
| [server/relayHost.ts](../server/relayHost.ts) | 房主中转连接、重试、连接映射与房间范围 |
| [server/relayConfig.ts](../server/relayConfig.ts) | 发行默认地址及开发环境变量覆盖 |
| [src/shared/relay.ts](../src/shared/relay.ts) | 中转版本、房间码、地址和帧定义 |
| [cloudflare/worker.ts](../cloudflare/worker.ts) | Worker 路由与 Durable Object 的 WebSocket 转发 |
| [src/client/useRoom.ts](../src/client/useRoom.ts) | 客户端握手、内容缓存、重连和席位恢复 |
| [src/components/Play.tsx](../src/components/Play.tsx) | 创建、加入、观战及等待室入口 |
| [src/components/RelayPanel.tsx](../src/components/RelayPanel.tsx) | 公网开启、关闭、状态与复制房间码 |
| [src/components/WebInvite.tsx](../src/components/WebInvite.tsx) | LAN 网页邀请 |
| [tests/relay.integration.ts](../tests/relay.integration.ts) | 经本地或正式 Worker 的隔离联调 |

## 常见问题

| 现象 | 先检查 |
| --- | --- |
| 公网入口提示未配置 | 检查 `server/relayConfig.ts` 默认地址及 `FORGE_CLOUDFLARE_RELAY_URL` 是否覆盖为空或无效 |
| 公网码不可用 | 确认房主已开启公网且状态为已连接，码属于当前会话，双方使用相同服务与构建 |
| 房主显示重连中 | 检查房主网络、Worker 是否可访问；连续断开超过 120 秒需重新开启 |
| 加入后提示版本不匹配 | 双方使用同一构建；检查客户端与本地服务的构建标识、协议和规则版本 |
| 断线后未恢复席位 | 使用原客户端数据与同一房间码；房主仍在线且中转未关闭。清除站点／应用数据可能丢失凭证 |
| LAN 能用、公网不能用 | 检查公网服务配置、网络可达性和 Worker 使用量；可运行正式服务联调 |
| 网页邀请无法打开 | 确认链接指向朋友能访问的房主联机端口。网页邀请不经 Cloudflare 中转 |
| Android 切后台后掉线 | 检查应用是否仍在后台运行；系统回收、强制停止或关机都会结束连接 |

## 验证与部署

本地运行 Worker 和隔离联调需要两个终端，在仓库根目录执行。

```powershell
# 终端一
npm.cmd run relay:dev
# 终端二
npm.cmd run relay:verify
```

测试默认连接 `http://127.0.0.1:8787`，使用独立临时数据目录，覆盖加入、观战、游戏指令、聊天、重连与房间隔离。测试正式 Worker 时设置 `FORGE_TEST_RELAY_URL` 为其 HTTPS 根地址，执行后清除该环境变量。测试会在目标服务创建临时房间。

游戏源码联调可设置 `FORGE_CLOUDFLARE_RELAY_URL` 覆盖默认服务。联机改动使用隔离数据目录，按 [测试维护](TESTING.md) 运行 `npm.cmd run verify:quick` 和 `npm.cmd run verify -- --e2e=app-network,app-lobby`。开发期间无需执行全套发版验证。

Worker 配置在 `cloudflare/wrangler.jsonc`。项目运营方使用已登录的 Wrangler 执行 `npm.cmd run relay:deploy`，部署后核对正式地址与游戏默认配置。部署涉及公开服务变更，须经项目负责人授权。使用量在 Cloudflare 控制台查看，关注 Workers 与 Durable Objects 请求、运行时长和存储额度。免费额度与计费以 [Cloudflare 官方文档](https://developers.cloudflare.com/durable-objects/platform/pricing/) 为准。

## 当前状态

- 正式 Worker 为 [orange-custom-relay](https://orange-custom-relay.mapignonnacl.workers.dev)，已写入源码发行默认配置。部署版本记录在 [DEV-283](DEVELOPMENT.md)。
- 正式服务的隔离联调已通过。该测试在同一台机器发起多个客户端连接，不能代替不同网络的真机验收。
- Windows／Android 跨网络双向创建、加入、重连及长期使用量仍待验收。源码改动需要随下一次发行重新构建客户端。
