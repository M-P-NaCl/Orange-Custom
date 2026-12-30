# Android 应用与联合发行

Android 版运行完整游戏端：离线单机与 CPU、全部工坊与节点／地图创作、沙盒与诊断、LAN 房主及加入、观战与作品交换、AI 创作文件流程和原有演出设置。规则与业务代码与 Windows 共用，作品只读与密码保护规则也相同。

## 安装与操作

- 发行文件：`release/OrangeCustom-<版本>-android-arm64-v8a.apk`；Android 8+，64 位 ARM，Android System WebView / Chrome 120+。应用标识为 `io.orangecustom.game`。
- 首次安装允许系统从所用文件管理器安装 APK。后续使用同一签名且版本号递增的 APK 覆盖安装，作品、房间与 WebView 草稿／设置留在原处。
- 返回键先关闭当前对话框，再提供「保存并退出」「后台运行」。后台服务显示常驻通知，通知也可保存退出。强制停止、系统回收或设备关机后网络连接会结束，重新进入可使用已保存房间恢复。厂商的后台限制可能还需设备设置配合。
- 节点图可点按端口连线；窄屏工具栏提供多选、全选／清选、复制、粘贴、删除及属性面板。原有节点库、撤销重做、模板、子图与布局入口保留；说明问号可点按或用键盘打开。
- 导入使用系统文件选择器；导出可选保存文件或分享。`.ojpack`／`.ojgraph` 与 Windows 相同，AI 文档和图片导入也使用现有流程。
- 手机做 LAN 房主时，邀请地址填写电脑／其他手机可达的本机 Wi-Fi 地址，端口仍是 24567；24566 只在回环提供工坊管理。

## 完整备份

「设置 → 完整备份与恢复」导出 `.ojbackup`，包含作品、房间与续局记录、浏览器设置／席位凭证、内容缓存及独立节点草稿。它包含完整暗牌与身份凭证，应作为个人存档保管。卸载前先导出到应用外的位置。

恢复会校验格式、协议、规则、内容与路径，确认后保存并结束当前连接，再重启服务。原生恢复先在私有目录准备新数据，通过恢复日志切换目录，并保留旧目录供故障排查；不会覆盖仍在运行的 RoomManager。浏览器数据同步恢复。旧备份中的退役联机身份与房间文件会被校验后丢弃，不会进入恢复的数据目录。`.ojbackup` 用于 Android 完整恢复，跨平台作品流转使用 `.ojpack`／`.ojgraph`；它不自动迁移 Windows 的浏览器配置文件。

## 开发环境

Windows x64、Node.js 24、JDK 21（设置 `JAVA_HOME`）、可用网络与启用虚拟化的 Android 模拟器。SDK / NDK / Gradle 固定版本见 `android/runtime.lock.json`，默认缓存在 `.cache/android/`；也可通过 `ANDROID_SDK_ROOT` 指定已有 SDK。首次下载量较大。

```powershell
npm.cmd ci
npm.cmd run android:setup
npm.cmd run android:emulator
npm.cmd run android:build -- --debug
npm.cmd run verify:android -- --apk .cache/android/tests/OrangeCustom-<版本>-android-x86_64-debug.apk --serial emulator-5580
```

开发 APK 标识为 `io.orangecustom.game.test`，与正式应用隔离。验证器只允许 `OrangeCustomTest`／`OrangeCustomPortTest` 专用 AVD，只清理 `.test` 包；不操作用户的 MuMu 或正式包。默认 AVD 使用 5580 端口，避免常用 5555 冲突。相关日志与截图在 `.cache/android/`。

`android:build` 在共享资源过期时先执行 `app-shell` 定向验证，再构建；它不替代发行 full 闸门。日常仍按 `docs/TESTING.md` 用 quick 和受影响分组，原生更改则补对应 APK 走查。

## 双平台发行与签名

```powershell
npm.cmd run package:all
```

这是后续预览和正式发行的默认入口。先准备工具、签名和专用模拟器，再运行一次 `verify:full -- --keep-going`；同一个工作树与构建号产出 Windows ZIP 和签名 arm64 APK。随后检查 Windows 包体、APK 签名与 16 KB 对齐，再用 x86_64 调试包走查原生功能与双向 LAN。全部通过才从缓存发布至 `release/`，同时写版本、构建号与 SHA-256 的联合清单。已有同版本发行文件会阻止覆盖，应先递增 `package.json` 与锁文件版本。`package:android` 仅用于明确要求 Android 单独发行；它也执行完整闸门。

首次发行在 `%USERPROFILE%/.orange-custom/signing/` 生成长期密钥 `release.jks`、`credentials.json` 与 `identity.json`；可通过 `ORANGE_SIGNING_DIR` 指定另一处私有目录。**备份整个签名目录**，以后打包继续使用同一份，不能只备份 APK。私钥与密码不进入仓库或发行包；仓库的 `android/signing-identity.json` 只保存公钥证书指纹。密钥缺失或证书不一致时脚本停止，避免生成无法覆盖升级的另一套签名。

共享客户端构建后写 `dist/build-manifest.json`，Android 分阶段校验文件哈希并内嵌相同资源。原生游戏资源按构建号部署，持久数据与资源分离；APK 包内没有开发者 `data/`。版本号转成单调 Android `versionCode`，正式版高于同号所有 preview。

## 运行库与验证边界

服务运行在独立 `:game` 进程中的 Node 24。当前采用固定的 [fogtape/nodejs-mobile v24.22.1-0](https://github.com/fogtape/nodejs-mobile/releases/tag/v24.22.1-0) 完整构建及许可证；它是第三方预发布运行库，下载、许可证与工具哈希锁在 `android/runtime.lock.json`。升级运行库时需重验存储、双向 LAN 和原生库对齐。

1.5.0-preview.2 预览版联合包已在 Android 36 x86_64 模拟器验证独立服务、触摸工具栏、系统文件保存与导入、完整备份恢复、离线开局、双向 LAN 开房／加入与私有状态、后台切换、同签名覆盖安装与续局。arm64 发行 APK 检查签名与所有原生库的 16 KB ZIP／ELF 对齐。联机方式为房主直连（LAN）与 Cloudflare 公网中转；联合打包入口已完成 x86_64 模拟器原生走查，包含双向 LAN 与私有状态。共享功能另走全套浏览器与单测。

尚无物理 Android 设备：Android 8 最低版本、arm64 实机、真实多指操作、声音／外部视频播放、长时间锁屏以及各厂商后台策略仍需真机验收；模拟器通过不能作为这些项目已验的依据。目标 SDK 为 36，后续提高目标 SDK 时应重新核对 Android 局域网与后台服务要求。
