import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
export function dependencyNotices(directory='node_modules') {
  const notices=[];
  function visit(path){if(!existsSync(path))return;for(const entry of readdirSync(path,{withFileTypes:true})){if(!entry.isDirectory()||entry.name.startsWith('.'))continue;const pkg=join(path,entry.name);if(entry.name.startsWith('@')){visit(pkg);continue;}if(!existsSync(join(pkg,'package.json')))continue;const meta=JSON.parse(readFileSync(join(pkg,'package.json'),'utf8'));const license=readdirSync(pkg).find(name=>/^licen[sc]e(\.|$)/i.test(name)&&statSync(join(pkg,name)).isFile());notices.push(`${meta.name} ${meta.version}\n${meta.license??'See package license'}\n${license?readFileSync(join(pkg,license),'utf8'):''}`);}}
  visit(directory);return notices.join('\n\n================================\n\n');
}
