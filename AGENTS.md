# Orange Custom 项目交接

- 接手时先读 [项目进度与交接](docs/DEVELOPMENT.md)，核对当前分支、提交和工作树，保留其他会话已有的改动。
- 有实质进展时，按该文档的格式更新项目基线、相关待办和验证结果。规则、架构、创作用法分别维护在对应的专题文档。
- 用隔离数据目录验证联机、存档和内容迁移。交接文档只记录可复现步骤和仓库路径。
- 编写中用 `npm.cmd run verify:quick`；每次功能或修复完成跑 `npm.cmd run verify`，按影响选择并复用可信结果，不再额外叠加 check/test/build/test:e2e。功能批次收尾用 `npm.cmd run verify:area -- --areas=<区域>`，发版前跑 `npm.cmd run verify:full`，另加真实 Photon 云联机双人房走查。区域、缓存、并行、覆盖登记与耗时预算见 [测试维护](docs/TESTING.md)；新增 spec 必须登记在 `scripts/verify/registry.mjs`，不能通过缩小覆盖来满足耗时预算。
- 普通功能验证关闭无关演出、动画和手动掷骰等待；真实演出／动画／音乐／音效仅在对应改动或显式专项中跑，不因引擎夹具导入而自动扩入普通验证。演出改动可单独用 `npm.cmd run verify:presentation`，发版 full 仍包含全部专项。
