import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cache } from './common.mjs';
export function nativeUI(device){device(['shell','uiautomator','dump','/sdcard/orange-window.xml']);const xml=device(['shell','cat','/sdcard/orange-window.xml']);writeFileSync(join(cache,'native-ui.xml'),xml);return xml;}
export async function tapNative(device,match,label){const deadline=Date.now()+25000;while(Date.now()<deadline){const xml=nativeUI(device);const node=[...xml.matchAll(/<node\b[^>]*>/g)].map(value=>value[0]).find(match);if(node){const bounds=/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);if(bounds){device(['shell','input','tap',String(Math.floor((+bounds[1]+ +bounds[3])/2)),String(Math.floor((+bounds[2]+ +bounds[4])/2))]);return xml;}}await new Promise(done=>setTimeout(done,400));}throw new Error('Native control missing: '+label);}
