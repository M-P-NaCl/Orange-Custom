import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error Small build helper shared with esbuild.
import { buildId } from './scripts/build-id.mjs';
// @ts-expect-error Build-time text marker for the UI tool (ui mode only).
import { textKeys } from './tools/ui/text-keys-plugin.mjs';

export default defineConfig(({ command, mode }) => {
  // FB-146：`--mode ui` 是界面管理工具专用构建——挂上文本标记插件、产物进 .cache/ui-client。
  // 主构建（dist/client）、测试、e2e、打包都走原来这一支，一字未动。
  const ui = mode === 'ui';
  return {
    plugins: ui ? [textKeys(), react()] : [react()],
    define: { __BUILD_ID__: JSON.stringify(command === 'serve' ? 'development' : buildId()) },
    build: ui
      ? { outDir: '.cache/ui-client', emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: 'index.html', guest: 'guest.html' } } }
      : { outDir: 'dist/client', chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: 'index.html', guest: 'guest.html' } } },
    server: { host: '127.0.0.1' },
  };
});
