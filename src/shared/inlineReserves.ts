import type { CardDefinition, CharacterDefinition, Definition, ReserveDefinition } from './types';

/**
 * FB-054：卡内储备这个容器原本只有卡片有（`CardDefinition.inlineReserves`），现在角色也能带
 * （`CharacterDefinition.inlineReserves`，同名、同 16 项上限、同「作品 ID 全局唯一」判定）。
 * 「这件作品能不能有卡内储备」这条判定散在引擎、工坊、导入导出与 AI 那条通道的十几个文件里，
 * 以前各写各的 `kind === 'card' ? … : []`，加作品种类时必漏一处，所以集中到这里。
 */
export type InlineReserveOwner = CardDefinition | CharacterDefinition;

export function supportsInlineReserves(definition: Definition | undefined): definition is InlineReserveOwner {
  return definition?.kind === 'card' || definition?.kind === 'character';
}

/** 这件作品自己携带的卡内储备；地图与独立储备效果没有这个容器，返回空表。 */
export function inlineReservesOf(definition: Definition | undefined): ReserveDefinition[] {
  return supportsInlineReserves(definition) ? definition.inlineReserves ?? [] : [];
}

/** 内容目录里全部卡内储备（含卡片与角色的），按卡片在前、角色在后排列。 */
export function allInlineReserves(owners: readonly (CardDefinition | CharacterDefinition)[]): ReserveDefinition[] {
  return owners.flatMap(owner => owner.inlineReserves ?? []);
}

/** 两份清单里同一种判定：某个储备 ID 是不是这件作品名下的内层储备（只有这件作品那一圈能授予它）。 */
export function isOwnInlineReserve(definition: Definition | undefined, reserveId: string): boolean {
  return inlineReservesOf(definition).some(reserve => reserve.id === reserveId);
}

/** 反查一份内层储备的所属作品（那张卡片或那个角色）；独立储备效果与查不到的 ID 得到 undefined。 */
export function inlineReserveOwner(owners: readonly (CardDefinition | CharacterDefinition)[], reserveId: string): InlineReserveOwner | undefined {
  return owners.find(owner => isOwnInlineReserve(owner, reserveId));
}

/**
 * 「授予储备」那一圈范围：正在执行的这件作品能授予哪些内层储备。
 * FB-054 当初写的是「只有本体（那张卡片 / 那个角色）自己授予得了」，
 * 真人 2026-11-25 反馈：本体名下的内置储备互相引用会被拦下（「储备效果 X 不存在或不可引用」），
 * 现在把这一圈放开到**整件作品**——本体与它名下每一份内置储备共用同一圈，互相都能授予。
 * 圈外照旧：别的作品只能查询 / 消耗 / 结束，独立储备效果谁都能授予（调用方先查 `catalog.reserves`）。
 * @param definition 正在执行的那件作品，可以是本体，也可以是它名下的某一份内置储备（那时反查所属作品）。
 * @param owners 目录里能带内置储备的作品（卡片与角色）两份清单。
 */
export function inlineReserveScope(definition: Definition | undefined, owners: readonly (CardDefinition | CharacterDefinition)[]): ReserveDefinition[] {
  if (supportsInlineReserves(definition)) return definition.inlineReserves ?? [];
  // 内置储备自己也是一个执行源，手上只有那份储备定义，先反查所属作品再取整件作品的那一层。
  if ((definition?.kind !== 'reserve' && definition?.kind !== 'global')) return [];
  return inlineReservesOf(inlineReserveOwner(owners, definition.id));
}
