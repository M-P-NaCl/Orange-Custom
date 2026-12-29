# 公网联机中转

Worker 将房主与游戏客户端连接到同一个 Durable Object。游戏规则、作品和存档留在房主设备。首版不提供网页访客或房主退出后的云端接管。

## 本地联调

在仓库根目录运行以下命令。首次安装依赖后，打开两个终端。

```powershell
npm.cmd install
npm.cmd run relay:dev
```

第二个终端运行集成测试。测试使用独立的临时游戏数据目录。

```powershell
npm.cmd run relay:verify
```

如需手动体验，在另一个终端启动游戏。房主和玩家的本地服务都需使用相同的中转地址与构建版本。

```powershell
$env:FORGE_CLOUDFLARE_RELAY_URL = 'http://127.0.0.1:8787'
npm.cmd run dev
```

房主创建房间，在等待室开启公网联机并复制 16 位房间码。另一客户端选择公网联机，输入该码后加入或观战。本机多实例联调时为每个实例设置不同的 `FORGE_PORT`、`FORGE_ROOM_PORT` 和 `FORGE_DATA_DIR`。开发模式的浏览器与服务须使用匹配的构建标识。

## 项目部署

项目运营方在自己的 Cloudflare 账户中执行部署。此仓库不会自动部署。

```powershell
npx.cmd wrangler login
npm.cmd run relay:deploy
```

部署后把 Worker 的 HTTPS 根地址填入 `server/relayConfig.ts` 的 `DISTRIBUTION_RELAY_ORIGIN`，再按项目发行流程构建 Windows 与 Android 客户端。桌面开发时可通过 `FORGE_CLOUDFLARE_RELAY_URL` 覆盖。未配置时公网入口提示不可用，LAN 和离线功能照常使用。房主和玩家无需填写服务地址。

当前部署地址为 `https://orange-custom-relay.mapignonnacl.workers.dev`，已写入发行配置。通过正式服务运行隔离联调时，可执行以下命令。

```powershell
$env:FORGE_TEST_RELAY_URL = 'https://orange-custom-relay.mapignonnacl.workers.dev'
npm.cmd run relay:verify
Remove-Item Env:FORGE_TEST_RELAY_URL
```

上线后用两台处于不同网络的设备验证双向创建、加入、观战、出牌、聊天及断线重连。观察 Workers 和 Durable Objects 的请求、运行时长与存储用量。免费额度耗尽时服务可能暂时不可用，复杂内容与实际容量需通过真实负载确认。

## 生命周期

每个公网码对应一个中转对象。房主连接中断时客户端会尝试重连；房主本机连续无法连接中转超过 120 秒后结束该次公网会话。主动关闭公网联机保留本地房间。房主重新开启时生成新码。云端只保留中转路由所需信息，不保存对局快照。
