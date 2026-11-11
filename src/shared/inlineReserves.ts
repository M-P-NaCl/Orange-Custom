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

/** 两份清单里同一种判定：某个储备 ID 是不是这件作品自己的内层储备（只有所属作品能授予它）。 */
export function isOwnInlineReserve(definition: Definition | undefined, reserveId: string): boolean {
  return inlineReservesOf(definition).some(reserve => reserve.id === reserveId);
}
