import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { buildId } from './build-id.mjs';
const id = buildId();
await build({ entryPoints: ['server/index.ts'], outfile: 'dist/server.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['vite', 'ws', '@photonengine/realtime-core'], sourcemap: true, define: { __BUILD_ID__: JSON.stringify(id) }, banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } });
writeFileSync('dist/build-id.txt', id + '\n');
