/**
 * FB-052：公共牌堆里的「空白 Hyper 卡」是一个引擎保留的特殊卡片身份。
 *
 * 口径（详见反馈表 FB-052 的 confirm 全文）：
 * - 开局每席往公共牌堆塞两张空白 Hyper（`game.ts`），实例写成 `{uid, definitionId:'__hyper', blank:true}`；
 *   抽到或用效果加入手牌的那一刻换成所属角色的 `hyperId`，之后保留具体身份，直到弃牌洗回卡组刷新时才变回空白。
 * - `__hyper` 过去只是实例上的一个字符串，目录里查不到这件作品，于是卡名回落到实例 ID（界面上看到「h36」）、
 *   卡面退化成普通按钮、效果层读「定义 / 标签」全部落空。现在给它一份**内置合成定义**：
 *   数值跟随「读它的那个席位」角色的真 Hyper 卡，名称 / 种类标签 / 说明 / 徽标一律另写，好让界面一眼分辨空白与成品。
 * - 这份合成定义只存在于两处：服务端按席位下发的视图目录（`getPlayerView`）与效果结算时的现取（`resolveObject`
 *   与卡片属性读取），**不进对局状态目录、不进存档、不进作品库、不随导出导入**，因此四个版本号一律不动。
 * - 作者可筛不可钉：能读它的定义、类型、费用、等级、标签，也能用「是空白 Hyper」判断；
 *   但不能在节点常量里写死引用它——作品 ID 本来就禁止 `__` 开头（`content.ts` 的 `validate.id_engine_reserved`），
 *   硬写 `$ref:cardDefinition id:'__hyper'` 会被静态校验按「卡片定义不存在」拦下。
 */
import type { CardDefinition, Catalog } from './types';
import { t } from './text';

/** 引擎保留的空白 Hyper 卡片定义 ID；作品 ID 不许以 `__` 开头，所以不会与作者作品撞车。 */
export const BLANK_HYPER_ID = '__hyper';

/** 这个定义 ID 是不是空白 Hyper（实例上的 `definitionId` 与合成定义的 `id` 都用它）。 */
export function isBlankHyperId(id: string | null | undefined): boolean { return id === BLANK_HYPER_ID; }

/** 一份卡片定义是不是那张内置空白 Hyper（界面据此区分空白与成品 Hyper 卡）。 */
export function isBlankHyperDefinition(definition: { id?: string } | null | undefined): boolean { return isBlankHyperId(definition?.id); }

/** 某个角色的真 Hyper 卡定义；角色不存在、没配 Hyper 卡或那张卡已缺失时读不到。 */
export function hyperCardOf(catalog: Catalog, characterId: string | null | undefined): CardDefinition | undefined {
  const hyperId = characterId ? catalog.characters[characterId]?.hyperId : undefined;
  return hyperId ? catalog.cards[hyperId] : undefined;
}

/** 兜底用的视角角色：本局第一个带 Hyper 卡的玩家角色（野怪 / Boss 执行效果时按它读空白 Hyper 的数值）。 */
export function fallbackHyperCharacterId(catalog: Catalog): string | undefined {
  return Object.values(catalog.characters).find(character => character.role === 'player' && !!hyperCardOf(catalog, character.id))?.id;
}

/**
 * 按视角角色合成「空白 Hyper 卡」的定义：类型 / 费用 / 等级 / 标签 / 效果都跟那张真 Hyper 卡走，
 * 只把名称、种类标签与说明换成空白那一份，让界面与明细都能分辨它是还没进手的特殊卡片。
 */
export function blankHyperDefinition(catalog: Catalog, characterId: string | null | undefined): CardDefinition {
  const source = hyperCardOf(catalog, characterId) ?? hyperCardOf(catalog, fallbackHyperCharacterId(catalog));
  if (!source) {
    // 整局一张 Hyper 卡都没有（禁用或作品缺失）时仍要给一份中性定义，不能让界面又退回实例 ID。
    return {
      id: BLANK_HYPER_ID, kind: 'card', name: t('common.card_type.blank_hyper_unknown'),
      description: t('common.card_type.blank_hyper_description_unknown'),
      author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 0, hyper: true, scripts: [],
    };
  }
  return {
    ...source,
    id: BLANK_HYPER_ID, kind: 'card', hyper: true, maxCopies: 0, author: '', revision: 1,
    name: t('common.card_type.blank_hyper_name', { name: source.name }),
    description: t('common.card_type.blank_hyper_description', { name: source.name }),
    flavorText: undefined,
    // 名称换成「空白 · 某某」了，那张真 Hyper 卡的注音贴在空白名下会读不通，跟着一起去掉。
    nameRuby: undefined,
    // FB-120（DEV-136）：那张真 Hyper 卡如果是 GIFT 且配了「持有期间的展示」，这颗空白卡也不带——
    // 空白定义是视图里合成的、不进作品库也不进包，让作者的常驻徽标挂到它名下会凭空多一颗。
    display: undefined,
  };
}

/**
 * 取一份卡片定义：正常 ID 走目录，空白 Hyper 按视角角色现取合成定义。
 * 所有「按实例上的 `definitionId` 反查定义」的地方都应该走这里，不要再直接读 `catalog.cards[id]`。
 */
export function resolveCardDefinition(catalog: Catalog, definitionId: string | null | undefined, characterId?: string | null | undefined): CardDefinition | undefined {
  if (isBlankHyperId(definitionId)) return blankHyperDefinition(catalog, characterId);
  return definitionId ? catalog.cards[definitionId] : undefined;
}

/** 卡面上那枚「空白」徽标的文字。 */
export function blankHyperBadge() { return t('common.card_type.blank_hyper_badge'); }
