import { build } from 'esbuild';
import { writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildId } from './build-id.mjs';
const id = buildId();
for (const [entry, outfile] of [['server/index.ts', 'dist/server.mjs'], ['server/android.ts', 'dist/android.mjs']]) await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['vite', 'ws', '@photonengine/realtime-core'], sourcemap: true, define: { __BUILD_ID__: JSON.stringify(id) }, banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } });
writeFileSync('dist/build-id.txt', id + '\n');
const assets = {};
function record(dir, prefix = '') { for (const entry of readdirSync(dir,{withFileTypes:true})) { const name=prefix+entry.name; if(entry.isDirectory())record(join(dir,entry.name),name+'/'); else assets[name]=createHash('sha256').update(readFileSync(join(dir,entry.name))).digest('hex'); } }
record('dist/client');
writeFileSync('dist/build-manifest.json', JSON.stringify({build:id,assets},null,2)+'\n');
