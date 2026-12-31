import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
// @ts-expect-error Small build helper shared with esbuild.
import { buildId } from './scripts/build-id.mjs';
// @ts-expect-error Build-time text marker for the UI tool (ui mode only).
import { textKeys } from './tools/ui/text-keys-plugin.mjs';

// DEV-296（真人 2026-12-31）：侧栏左下角那颗版本号跟包体走——构建时读 package.json 的发行版本号
// 注入成 __PACKAGE_VERSION__（与 __BUILD_ID__ 同一套机制），dev serve、验证构建、正式构建与
// Android stage（同一份 vite 产物）因此每次构建／打包都自动同步，不必再手动改。
const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig(({ command, mode }) => {
  // FB-146：`--mode ui` 是界面管理工具专用构建——挂上文本标记插件、产物进 .cache/ui-client。
  // 主构建（dist/client）、测试、e2e、打包都走原来这一支，一字未动。
  const ui = mode === 'ui';
  return {
    plugins: ui ? [textKeys(), react()] : [react()],
    define: { __BUILD_ID__: JSON.stringify(command === 'serve' ? 'development' : buildId()), __PACKAGE_VERSION__: JSON.stringify(packageVersion) },
    build: ui
      ? { outDir: '.cache/ui-client', emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: 'index.html', guest: 'guest.html' } } }
      : { outDir: 'dist/client', chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: 'index.html', guest: 'guest.html' } } },
    server: { host: '127.0.0.1' },
  };
});
