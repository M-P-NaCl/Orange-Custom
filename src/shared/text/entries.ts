import { regionTexts } from './regions';
import { mobileTexts } from './mobile';
import { relayTexts } from './relay';
/**
 * FB-046：中文词条的合流点（第 1 波）。
 * 一个域一个文件，这里合并成一份扁平字典；key 撞车直接抛错——静默覆盖会让某条文案凭空消失，
 * 而那正是这一轮要避免的事（词条化只改「文本从哪来」，句子必须一字不差）。
 */
import { commonTexts } from './common';
import { aiTexts } from './ai';
import { effectTexts } from './effect';
import { engineTexts } from './engine';
import { engineGeneratedTexts } from './engineGenerated';
import { engineGraphTexts } from './engineGraph';
import { engineConvenienceTexts } from './engineConvenience';
import { engineInputTexts } from './engineInput';
import { graphTexts } from './graph';
import { graphNodeTexts } from './graphNode';
import { nodeDocsTexts } from './nodeDocs';
import { lobbyTexts } from './lobby';
import { roomTexts } from './room';
import { serverTexts } from './server';
import { uiRoomTexts } from './uiRoom';
import { validateTexts } from './validate';
import { workshopTexts } from './workshop';
import { subgraphTexts } from './subgraph';
import { musicTexts } from './music';
import { soundTexts } from './sound';
import { workPickerTexts } from './workPicker';

const domains = [regionTexts, aiTexts, commonTexts, effectTexts, engineTexts, engineGeneratedTexts, engineGraphTexts, engineConvenienceTexts, engineInputTexts, graphTexts, graphNodeTexts, nodeDocsTexts, lobbyTexts, roomTexts, serverTexts, uiRoomTexts, validateTexts, workshopTexts, subgraphTexts, workPickerTexts];

function merge(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const domain of [...domains, musicTexts, soundTexts, mobileTexts, relayTexts]) {
    for (const [key, value] of Object.entries(domain)) {
      if (key in out) throw new Error(`词条 key 重复：${key}（同一句话请归到一个域里，别在两个域各写一份）`);
      if (typeof value !== 'string' || !value.trim()) throw new Error(`词条值为空：${key}`);
      out[key] = value;
    }
  }
  return out;
}

/** 全部中文词条（合并后）。换语言时再加一份同 key 结构的字典即可。 */
export const texts: Record<string, string> = merge();
