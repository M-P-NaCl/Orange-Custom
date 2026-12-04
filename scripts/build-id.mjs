import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
export function buildId() {
  const hash = createHash('sha256');
  function visit(dir) { if (!existsSync(dir)) return; for (const e of readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) { const p = join(dir,e.name); if (e.isDirectory()) visit(p); else if (/\.(ts|tsx|css)$/.test(e.name)) hash.update(p).update(readFileSync(p)); } }
  visit('src'); visit('server');
  function native(dir) { if (!existsSync(dir)) return; for (const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) { if (['build','.gradle','.cxx','local.properties','signing-identity.json'].includes(entry.name)) continue; const path=join(dir,entry.name); if(entry.isDirectory())native(path); else hash.update(path).update(readFileSync(path)); } }
  native('android');
  for (const p of ['package.json','package-lock.json']) if (existsSync(p)) hash.update(readFileSync(p));
  return hash.digest('hex').slice(0,16);
}
