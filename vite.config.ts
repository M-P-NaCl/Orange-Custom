import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error Small build helper shared with esbuild.
import { buildId } from './scripts/build-id.mjs';

export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: { __BUILD_ID__: JSON.stringify(command === 'serve' ? 'development' : buildId()) },
  build: { outDir: 'dist/client', chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: 'index.html', guest: 'guest.html' } } },
  server: { host: '127.0.0.1' },
}));
