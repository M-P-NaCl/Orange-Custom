import { z } from 'zod';
import { defaultActiveGraph } from './active';
import { samplePack } from './sample';
import { t } from './text';
import type { EffectGraphDocument } from './graph/types';
import type { Definition } from './types';

/** FB-150 / DEV-255：批量 AI 只开放这些已经有完整工坊编辑入口的作品种类。 */
export const BATCH_AI_KINDS = ['card', 'character', 'reserve', 'global', 'active'] as const;
export type BatchAiKind = typeof BATCH_AI_KINDS[number];
export const BATCH_AI_MAX_WORKS = 16;
export const BATCH_AI_TEXT_MAX = 100_000;
export const BATCH_AI_RESPONSE_MAX = 16 * 1024 * 1024;
export const BATCH_AI_TEXT_HEADING = '## 批量需求文本';
export const BATCH_AI_DOCUMENT_GUIDE = `# 批量效果生成文档

## 写前确认（先整理再编写）
AI 应先把下面的批量需求文本整理成“作品清单＋关键设定”，并向创作者提出一次确认。只有创作者确认后，AI 才编写并返回最终 JSON。若需求有歧义，先提问，不直接猜测写完。

## 批量回复格式
创作者确认后，只返回一个 JSON 对象，不要在 JSON 前后加说明文字：
{"version":1,"works":[{"definition":"作品草稿"}]}
works 最多 16 件。每件 definition 至少提供 kind，以及玩家要设置的名称、说明、各种类型／等级等游戏属性和效果；AI 也可以直接提供工坊可触及的其他基本属性。唯一 id、revision 等较深层次字段，以及有 Defaults 的字段，可以不直接提供，服务端按新建作品 Defaults 补齐；AI 主动指定的值优先保留。作品种类只允许 card、character、reserve、global、active，最终 ID 必须唯一且不得与已有作品冲突。各节“响应格式”用于说明节点快照，整批最终只返回上面的 works 数组。
`;
/** 保留公共规范、引用清单、事件／属性和节点目录，去掉单作品模板的主作品与当前效果。
 *  批量是**新建**作品、没有「当前效果」可改，也不存在「第 13 节那张快照」——把单件说明书开头那几句
 *  「改当前效果／第 1 节那一个 JSON 对象／先读主作品与当前效果」换成新建口径，免得 AI 去找不存在的章节。 */
export function batchSystemPrompt(system: string) {
  const withoutMain = system.replace(/### 主作品[\s\S]*?(?=### 允许外部引用)/, '');
  let text = withoutMain.replace(/### 当前效果[\s\S]*$/, '');
  text = text.replace('修改第 13 节「当前效果」的完整快照，交付可上传的效果快照 JSON。', '为每件作品编写效果快照，交付可上传的作品草稿 JSON。');
  text = text.replace('先读文末的主作品、当前效果、「需求」一节', '先读文末的「需求」一节与上面的批量回复格式');
  return text;
}

const referenceIds = z.array(z.string().max(100)).max(128);
export const batchDocumentRequestSchema = z.object({
  text: z.string().min(1).max(BATCH_AI_TEXT_MAX),
  referenceIds,
  author: z.string().max(80).optional(),
});
export const batchImportRequestSchema = batchDocumentRequestSchema.extend({
  text: z.string().max(BATCH_AI_TEXT_MAX).optional(),
  response: z.string().max(BATCH_AI_RESPONSE_MAX),
});
export const batchResponseSchema = z.object({
  version: z.literal(1),
  works: z.array(z.object({ definition: z.unknown() })).min(1).max(BATCH_AI_MAX_WORKS),
});

/** AI 回复仍然是纯 JSON；代码围栏沿用单作品通道的兼容写法。 */
export function parseBatchAiResponse(text: string) {
  if (text.length > BATCH_AI_RESPONSE_MAX) throw new Error(t('ai.response_too_large'));
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(trimmed);
  return batchResponseSchema.parse(JSON.parse(fenced ? fenced[1] : trimmed));
}

function emptyGraph(): EffectGraphDocument {
  return { version: 2, graphs: [], variables: [], records: [] };
}

/** 新建作品 Defaults：AI 只需提供工坊可触及的游戏属性与效果，服务端用这些 Defaults 补齐其余字段。 */
export function batchStarterDefinition(kind: BatchAiKind, id: string, name: string, description: string, author: string): Definition {
  const base = { id, name, description, author, revision: 1, scripts: [], effectGraph: emptyGraph() };
  if (kind === 'card') return { ...base, kind: 'card', cardType: 'boost', cost: 0, level: 1, maxCopies: 3, hyper: false } as Definition;
  if (kind === 'character') {
    const hyper = samplePack().definitions.find(d => d.kind === 'card' && d.hyper);
    return { ...base, kind: 'character', role: 'player', hp: 5, handKeep: 3, cardUses: 1, atk: 0, def: 0, evd: 0, rec: 5, hyperId: hyper?.id } as Definition;
  }
  if (kind === 'reserve') return { ...base, kind: 'reserve', stacking: 'cross', unit: 'turn' } as Definition;
  if (kind === 'global') return { ...base, kind: 'global', stacking: 'cross', unit: 'chapter' } as Definition;
  return { ...base, kind: 'active', activeType: 'normal', icon: '✦', level: 1, cost: 0, maxUses: 1, cooldownAmount: 1, cooldownUnit: 'round', effectGraph: defaultActiveGraph(id) } as Definition;
}
export function batchDefaultName(kind: BatchAiKind) {
  const labels = {
    card: t('workshop.value_0.6'), character: t('workshop.value_1.5'), reserve: t('workshop.value_3.4'),
    global: t('global.kind'), active: t('active.kind'),
  } as const;
  return t('workshopx.9285', { p0: labels[kind] });
}
