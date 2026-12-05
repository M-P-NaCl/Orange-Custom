import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { archiveOldReleases } from './release-archive.mjs';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请在 Windows x64 上使用 Node.js 24+ 制作 Windows 包');
if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('发布包需要 Node.js 24 或更高版本');
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) throw new Error('无效的发布版本号');
const releaseName = `OrangeCustom-${version}-win-x64`;
const outputDir = resolve(process.env.ORANGE_RELEASE_DIR ?? 'release');
if (![resolve('release'), resolve('.cache')].some(base => outputDir === base || outputDir.startsWith(base + sep))) throw new Error('Invalid release output directory');
const root = resolve(outputDir, releaseName);
if(!root.startsWith(outputDir+sep))throw new Error('发布路径不在 release 内');
const oldBuild=resolve(root,'dist');
if(!oldBuild.startsWith(root+sep))throw new Error('构建路径越界');
rmSync(oldBuild,{recursive:true,force:true});
mkdirSync(join(root,'runtime'),{recursive:true});mkdirSync(join(root,'node_modules'),{recursive:true});
cpSync('dist',join(root,'dist'),{recursive:true});cpSync('node_modules/ws',join(root,'node_modules/ws'),{recursive:true});
cpSync('node_modules/@photonengine/realtime-core',join(root,'node_modules/@photonengine/realtime-core'),{recursive:true});
cpSync(process.execPath,join(root,'runtime/node.exe'));
const nodeLicense = join(dirname(process.execPath),'LICENSE');if(existsSync(nodeLicense))cpSync(nodeLicense,join(root,'runtime/NODE-LICENSE.txt'));
else if(existsSync('licenses/NODE-LICENSE.txt'))cpSync('licenses/NODE-LICENSE.txt',join(root,'runtime/NODE-LICENSE.txt'));
else throw new Error('缺少 Node.js 许可证，请先将该运行时版本的官方 LICENSE 保存为 licenses/NODE-LICENSE.txt');
if(existsSync('licenses'))cpSync('licenses',join(root,'licenses'),{recursive:true});
for(const name of ['停止游戏.cmd','scripts/start-game.ps1'])rmSync(join(root,name),{force:true});
for(const name of ['启动游戏.cmd','README.md','试玩说明.md'])cpSync(name,join(root,name));
writeFileSync(join(root,'VERSION.txt'), `${version}\nBuild: ${readFileSync('dist/build-id.txt','utf8').trim()}\nNode: ${process.version}\n`);
if(existsSync('docs'))cpSync('docs',join(root,'docs'),{recursive:true});
const notices=[];
if(existsSync('licenses/SFX-NOTICE.txt'))notices.push(readFileSync('licenses/SFX-NOTICE.txt','utf8'));
function notice(path){if(!existsSync(path))return;for(const entry of readdirSync(path,{withFileTypes:true})){if(!entry.isDirectory()||entry.name.startsWith('.'))continue;const pkg=join(path,entry.name);if(entry.name.startsWith('@')){notice(pkg);continue;}const file=join(pkg,'package.json');if(!existsSync(file))continue;const meta=JSON.parse(readFileSync(file,'utf8'));const license=readdirSync(pkg).find(n=>/^licen[sc]e(\.|$)/i.test(n));notices.push(`${meta.name} ${meta.version}\n${meta.license??'See package license'}\n${license?readFileSync(join(pkg,license),'utf8'):''}`);}}
notice('node_modules');writeFileSync(join(root,'THIRD-PARTY-NOTICES.txt'),notices.join('\n\n================================\n\n'));
const entries={};
function visit(dir,prefix=''){for(const item of readdirSync(dir,{withFileTypes:true})){if(item.name==='data')continue;const file=join(dir,item.name);const name=prefix+item.name;if(item.isDirectory())visit(file,name+'/');else entries['OrangeCustom/'+name]=new Uint8Array(readFileSync(file));}}
visit(root);const bytes=zipSync(entries,{level:6});writeFileSync(join(outputDir,releaseName+'.zip'),bytes);
const checksum=createHash('sha256').update(bytes).digest('hex');
writeFileSync(join(outputDir,releaseName+'.zip.sha256'),`${checksum}  ${releaseName}.zip\n`);
console.log(`Windows 游戏包：${root}\nZIP ${(bytes.length/1024/1024).toFixed(1)} MiB；包含独立 Node.js 运行时。`);
// Only the real release folder keeps the "newest three, older ones in previous/" rule; the joint
// entry archives once, after both platforms land in release/.
if (outputDir === resolve('release')) archiveOldReleases();
