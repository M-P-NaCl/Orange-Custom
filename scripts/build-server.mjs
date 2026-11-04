import { build } from 'esbuild';
import { buildId } from './build-id.mjs';
await build({ entryPoints: ['server/index.ts'], outfile: 'dist/server.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['vite', 'ws'], sourcemap: true, define: { __BUILD_ID__: JSON.stringify(buildId()) }, banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } });
