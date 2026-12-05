# Orange Custom 项目交接

- 接手时先读 [项目进度与交接](docs/DEVELOPMENT.md)，核对当前分支、提交和工作树，保留其他会话已有的改动。
- 有实质进展时，按该文档的格式更新项目基线、相关待办和验证结果。规则、架构、创作用法分别维护在对应的专题文档。
- 用隔离数据目录验证联机、存档和内容迁移。交接文档只记录可复现步骤和仓库路径。
- 开发与修复只测功能涉及的部分：编写中用 `npm.cmd run verify:quick` 打底；每波新功能、bug 修复或优化完成，只跑改动涉及的单测与对应的浏览器分组——`npm.cmd run verify -- --e2e=<分组>`、`--grep=<编号>`、`--files=<路径>`，需要整区回归时 `npm.cmd run verify:area -- --areas=<区域>`，演出改动单独 `npm.cmd run verify:presentation`。开发过程中不跑默认 `npm.cmd run verify`（按影响扩面加固定五项冒烟），也不跑 `verify:full`。
- 全套验证只有两个触发点：真人明确给出测试需求，以及打预览包或正式版。默认发行入口为 `npm.cmd run package:all`，内部执行一次 `npm.cmd run verify:full -- --keep-going`，再用同一构建打 Windows 与签名 Android 包并完成原生验收，不在外面重复跑 full。只有真人明确要求单独 Windows 包时才用 `npm.cmd run package:win`，此前仍须执行 full。真实 Photon 云联机双人房走查按当次是否触及联机判定、协议或数据面决定，省掉的要在交接里写明；联合打包的 Android 原生验收已包含真实双向 Photon。`--areas`／`--e2e`／`--grep`／`--files` 不推进自动基线、也不保存通过记录，full 那次仍按当前工作树全量重跑。
- 不变的口径：不在这些入口前后叠加 check/test/build/test:e2e；区域、缓存、并行、覆盖登记与耗时预算见 [测试维护](docs/TESTING.md)；新增 spec 必须登记在 `scripts/verify/registry.mjs`，不能通过缩小覆盖来满足耗时预算。
- `release/` 只并排放**最新三个版本**的产物（ZIP／APK 与它们的 `.sha256`、`.apk.json`、`-release.json`），更旧的那些由打包入口自动搬进 `release/previous/`（`scripts/release-archive.mjs`，`package:all` 与 `package:win` 收尾各跑一次，也可单独 `npm.cmd run release:archive`）。**已经解压的交付目录一律不动**，留在 `release/` 原处；搬动只改文件位置，不改字节。
- 普通功能验证关闭无关演出、动画和手动掷骰等待；真实演出／动画／音乐／音效仅在对应改动或显式专项中跑，不因引擎夹具导入而自动扩入普通验证。演出改动可单独用 `npm.cmd run verify:presentation`，发版 full 仍包含全部专项。
