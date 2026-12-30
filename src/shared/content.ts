import { musicSchema, musicValueSchema } from './music';
import { z } from 'zod';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { CONTENT_VERSION, DEFAULT_HAND_KEEP, DEFAULT_CARD_USES, EVENT_FIELD_DEFAULTS, type Catalog, type ContentPack, type Definition, type EventField, type Expr, type Statement, type Value } from './types';
import { definitions, toCatalog } from './sample';
import { findReserve } from '../engine/reserves';
import { walkEffectNodes } from './effectNodes';
import { blockIdAtPath, EffectLocationError, type EffectPath, valueAtPath } from './effectErrors';
import { passiveStats, validateEffectRoots } from './effectRoots';
import { graphDocumentSchema, requireCompiledGraph } from './graph/compiler';
import { validateSharedSubgraphs } from './graph/sharedSubgraphs';
import { migrateLegacyEffects } from './graph/migration';
import { upgradeLegacyStats } from './legacyStats';
import { inlineReservesOf, supportsInlineReserves } from './inlineReserves';
// FB-058：「属性固定」可钉的属性清单只在 statFixes.ts 写一次，zod 校验与节点属性页共用它。
import { FIXABLE_STATS } from './statFixes';
// FB-131：「伤害调整」的范围勾选清单与 labels 那份同源（zod 的枚举候选）。
import { DAMAGE_SCOPES } from './labels';
// 2026-12-09：「常驻属性修正」的运算候选与 statRules 同源（zod 的枚举候选）。
import { STAT_OPERATORS } from './statRules';
// DEV-141（FB-121）：「展示特效」那四个档位代码的合法取值同样只写一处（shared/effectFlashes.ts），
// zod 校验、节点属性页与引擎那条退让梯子读的都是那一份。
import { EFFECT_FLASH_ANCHORS, EFFECT_FLASH_KINDS, EFFECT_FLASH_POWERS, EFFECT_FLASH_TONES } from './effectFlashes';
// DEV-228 重设计：「自定义特效」的参数数量上限与三段代码长度夹取只写一处（customEffectRuntime.ts），
// zod 校验、编译器诊断与引擎读的都是那一份。
import { CUSTOM_EFFECT_LIMITS } from './customEffectRuntime';
// FB-137（DEV-192）：场地特效那九件的合法取值同样只写一处（shared/fieldFx.ts），zod 校验与工坊下拉读的是那一份。
import { FIELD_FX_KINDS } from './fieldFx';
import type { EffectGraphDocument } from './graph/types';
import { t, tp } from './text';
import { MAP_COORDINATE_LIMITS, withinMapBounds } from './mapLayout';
// DEV-173：地图「背景图片」的链接口径与缩放区间只写一处（shared/mapBackground.ts），
// zod 校验与编辑器草稿的收口读的都是那一份。
import { BACKGROUND_SCALE_MAX, BACKGROUND_SCALE_MIN, isValidBackgroundUrl } from './mapBackground';

// FB-021：投骰场合在存档与协议里就是这七个中文名（字段值，不是句子），所以词条本身就是数据源。
const DICE_PURPOSE_LABELS = [t('common.dice_purpose.panel'), t('common.dice_purpose.move'), t('common.dice_purpose.attack'), t('common.dice_purpose.defend'), t('common.dice_purpose.evade'), t('common.dice_purpose.revive'), t('common.dice_purpose.card_effect')] as const;

export const MAX_PACK_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_BYTES = 16 * 1024 * 1024;
const name = z.string().min(1).max(80);
/** FB-071：内容 ID 与地图格子 ID 共用的形状（英文字母 / 数字 / 下划线 / 减号，1–80 字）。地图编辑器就地判它也读这一份。 */
export const contentIdPattern = /^[a-zA-Z0-9_-]{1,80}$/;
/** 引擎保留、谁都别想占的 ID（与 `content.ts` 的 `id` 校验同一条）。 */
export const RESERVED_CONTENT_IDS = ['constructor', 'prototype'];
const id = z.string().regex(contentIdPattern).refine(v=>!v.startsWith('__')&&!RESERVED_CONTENT_IDS.includes(v),t('validate.id_engine_reserved'));
const number = z.number().finite().int().min(-1_000_000).max(1_000_000);
const nodeId = z.string().max(100).optional();
const stats = z.enum(['hp', 'maxHp', 'stars', 'wins', 'atk', 'def', 'evd', 'rec', 'handKeep', 'cardUses', 'level', 'position', 'handSize', 'move']);
export const panelTypes = ['neutral', 'bonus', 'drop', 'draw', 'warp', 'encounter', 'home', 'boss', 'move', 'moveBonus', 'moveDrop', 'slide', 'ice', 'warpMove', 'warpNode', 'goo', 'heal', 'damage'] as const;
export const fieldEvents = ['regeneration', 'charity', 'randomWarp', 'miracle', 'airRaid', 'battlefield', 'mineLayer', 'sprint', 'homeRoulette', 'freeze', 'goo', 'amplify', 'backtrack', 'bomber', 'confusion', 'mystery', 'treasure', 'spores'] as const;
// DEV-75：新增「获得此卡时」一条（`onAcquire`，排在 `onTake` 之前，与界面上的事件下拉同一个顺序）。
// DEV-133：再新增「获得此效果时」一条（`onReserveGain`，排在 `onPlay` 之后，同样是界面下拉的顺序）。
// 只在旧清单里**加**一项：旧作品、旧内容包里没有这一条，照常通过校验；只有用了这条的新作品，
// 旧版读到才会在 `scripts[].event` 上判无效——四个版本号与 `CONTENT_VERSION` 一律不动（口径同 DEV-72 / DEV-73 的新节点）。
// DEV-290（真人 2026-12-30）：末尾追加「玩家星星变化时」——与 `types.ts` 的 `Hook`、`labels.ts` 的
// `HOOK_LABELS` 同一顺序（词条表的书写顺序就是工坊「新建图…」下拉的顺序）。
export const hookNames = ['onPlay', 'onReserveGain', 'chapterStart', 'chapterEnd', 'turnStart', 'turnEnd', 'onDraw', 'onAcquire', 'onTake', 'onDiscard', 'beforeMove', 'afterMove', 'onLand', 'beforeBattle', 'afterBattle', 'onDamage', 'onKO', 'onRecover', 'onNorma', 'onCardPlayed', 'onTrap', 'onEffectRoll', 'onStarsChange'] as const;
const durationUnit = z.enum(['turn', 'chapter', 'battle', 'eachTurn']);
const safeVariable = z.string().min(1).max(80).refine(v => !['__proto__', 'prototype', 'constructor'].includes(v), t('validate.variable_name_invalid'));
const infinite = z.object({ infinity: z.union([z.literal(1), z.literal(-1)]) }).strict();
const combatAttribute = z.union([number, infinite]);
const value: z.ZodType<Value> = z.lazy(() => z.union([
  z.null(), musicValueSchema,
  z.object({ $ref: z.enum(['unit', 'player', 'npc', 'follower', 'character', 'card', 'cardDefinition', 'panel', 'map', 'reserve', 'reserveDefinition', 'game', 'event', 'battle', 'active', 'activeDefinition']), id: z.string().max(100) }),
  z.object({ $record: z.string().max(100), fields: z.record(value) }),
  number, z.string().max(300), z.boolean(),
  infinite,
  z.array(value).max(256),
]));
const expression: z.ZodType<Expr> = z.lazy(() => z.discriminatedUnion('op', [
  z.object({ op: z.literal('literal'), value, id: nodeId }),
  z.object({ op: z.literal('variable'), name: safeVariable, id: nodeId }),
  z.object({ op: z.literal('memory'), name: safeVariable, scope: z.literal('card').optional(), id: nodeId }),
  z.object({ op: z.literal('read'), target: expression, stat: stats, id: nodeId }),
  z.object({ op: z.literal('context'), key: z.enum(['self', 'amount', 'chapter', 'players', 'opponents', 'panel', 'panels', 'hand', 'battleOpponent', 'layers', ...Object.keys(EVENT_FIELD_DEFAULTS) as EventField[]]), id: nodeId }),
  // FB-067（真人 11-13 01:23，11-13 02:0x 改口径）：算法表里多一个 'concat'（文本拼接），不另开模式开关。
  z.object({ op: z.literal('binary'), operator: z.enum(['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or', 'contains', 'concat']), left: expression, right: expression, id: nodeId }),
  z.object({ op: z.literal('not'), value: expression, id: nodeId }),
  z.object({ op: z.literal('random'), min: expression, max: expression, id: nodeId }),
  z.object({ op: z.literal('rollDie'), target: expression, id: nodeId }),
  z.object({ op: z.literal('reserveLayers'), target: expression, reserveId: id, id: nodeId }),
  z.object({ op: z.literal('list'), items: z.array(expression).max(256), id: nodeId }),
  z.object({ op: z.literal('length'), list: expression, id: nodeId }),
  z.object({ op: z.literal('at'), list: expression, index: expression, id: nodeId }),
]));
const statements: z.ZodType<Statement[]> = z.lazy(() => z.array(statement).max(2048));
const statement: z.ZodType<Statement> = z.lazy(() => z.discriminatedUnion('op', [
  z.object({ op: z.literal('graph'), graphId: z.string().min(1).max(100), id: nodeId }),
  z.object({ op: z.literal('passiveModifier'), stat: z.enum(passiveStats), operator: z.enum(STAT_OPERATORS).optional(), amount: expression, target: z.union([expression, z.literal('all')]).optional(), id: nodeId, purposes: z.array(z.enum(DICE_PURPOSE_LABELS)).optional(), faces: z.array(z.enum(['1', '2', '3', '4', '5', '6'])).optional() }),
  z.object({ op: z.literal('restrictDiceFaces'), target: z.union([expression, z.literal('all')]).optional(), faces: z.array(z.enum(['1', '2', '3', '4', '5', '6'])).optional(), purposes: z.array(z.enum(DICE_PURPOSE_LABELS)).optional(), id: nodeId }),
  // FB-056：两个「使用卡片」常驻节点。条件都是写死的数值 / 选项（没有表达式端口），-1 表示不限。
  // 「卡片条件」那颗计算子图的 ID 也写在 config 上（`''`／缺省＝没有这一条；形状校验在编译器，运行兜底在 engine/cardConditions.ts）。
  z.object({ op: z.literal('restrictCardUse'), target: z.union([expression, z.literal('all')]).optional(), mode: z.enum(['cannot', 'canOnly']), cardType: z.enum(['all', 'boost', 'battle', 'trap', 'event', 'gift', 'banner', 'field']).optional(), hyper: z.enum(['all', 'yes', 'no']).optional(), costMin: z.number().finite().min(-1).max(1000000).optional(), costMax: z.number().finite().min(-1).max(1000000).optional(), levelMin: z.number().finite().min(-1).max(1000000).optional(), levelMax: z.number().finite().min(-1).max(1000000).optional(), tags: z.string().max(400).optional(), tagMode: z.enum(['any', 'all']).optional(), conditionGraphId: z.string().max(100).optional(), id: nodeId }),
  z.object({ op: z.literal('adjustCardCost'), target: z.union([expression, z.literal('all')]).optional(), mode: z.enum(['add', 'multiply']), amount: expression, conditionGraphId: z.string().max(100).optional(), id: nodeId }),
  // FB-131：常驻「伤害调整」。方向与运算写死在 config（两个下拉），范围勾选与上下限是可选字段
  //（空 scopes＝两类通用、min / max 缺省 -1＝不限，与「使用卡片限制」同一把哨兵）；「数值」走表达式端口。
  z.object({ op: z.literal('adjustDamage'), target: z.union([expression, z.literal('all')]).optional(), direction: z.enum(['dealt', 'received']), operator: z.enum(['+', '-', '*', '/', '%', 'min', 'max']), amount: expression, scopes: z.array(z.enum(DAMAGE_SCOPES)).max(2).optional(), min: z.number().finite().min(-1).max(1000000).optional(), max: z.number().finite().min(-1).max(1000000).optional(), id: nodeId }),
  // FB-058：常驻「属性固定」。属性写死在 config（七项之一，见 shared/statFixes.ts 的 FIXABLE_STATS），
  // 「固定数值」与「对象」走表达式端口；不引入骰子三项——它们另有 FB-021 的合并口径。
  z.object({ op: z.literal('fixStat'), stat: z.enum(FIXABLE_STATS), amount: expression, target: z.union([expression, z.literal('all')]).optional(), id: nodeId }),
  // FB-066（真人 11-13 01:19）：「限时属性调整」的四档计时沿用现成储备效果的单位（shared/statTuning.ts）。
  z.object({ op: z.literal('adjustStatTimed'), target: expression, stat: z.enum(FIXABLE_STATS), amount: expression, duration: expression, unit: z.enum(['turn', 'chapter', 'battle', 'eachTurn']), id: nodeId }),
  z.object({ op: z.literal('grantReserve'), target: expression, reserveId: id, duration: expression, layers: expression, id: nodeId }),
  z.object({ op: z.literal('endReserve'), target: expression, reserveId: id, id: nodeId }),
  z.object({ op: z.literal('consumeReserve'), target: expression, reserveId: id, mode: z.enum(['layers', 'duration']), amount: expression, id: nodeId }),
  z.object({ op: z.literal('set'), name: safeVariable, value: expression, id: nodeId }),
  z.object({ op: z.literal('remember'), name: safeVariable, value: expression, scope: z.literal('card').optional(), id: nodeId }),
  z.object({ op: z.literal('setMarker'), value: expression, id: nodeId }),
  z.object({ op: z.literal('revive'), target: expression, hp: expression, id: nodeId }),
  z.object({ op: z.literal('knockOut'), target: expression, id: nodeId }),
  z.object({ op: z.literal('battle'), target: expression, id: nodeId }),
  z.object({ op: z.literal('transferCard'), target: expression, card: expression, id: nodeId }),
  // FB-061：「调整属性」不再能手牌上限（真人 11-12 22:49：它已经是角色属性，走常驻效果修正；不用考虑兼容）。
  z.object({ op: z.literal('change'), target: expression, stat: z.enum(['hp', 'stars', 'wins', 'maxHp']), amount: expression, id: nodeId }),
  z.object({ op: z.literal('heal'), target: expression, amount: expression, id: nodeId }),
  z.object({ op: z.literal('damage'), target: expression, amount: expression, id: nodeId }),
  z.object({ op: z.literal('draw'), target: expression, count: expression, mode: z.enum(['draw', 'take']), id: nodeId }),
  z.object({ op: z.literal('giveCard'), target: expression, cardId: id, id: nodeId }),
  z.object({ op: z.literal('discard'), target: expression, count: expression, id: nodeId }),
  z.object({ op: z.literal('deckToHand'), target: expression, cards: expression, id: nodeId }),
  z.object({ op: z.literal('deckToDiscard'), target: expression, cards: expression, id: nodeId }),
  z.object({ op: z.literal('addToDeck'), cards: expression.optional(), cardId: id.optional(), position: z.enum(['top', 'bottom']).optional(), id: nodeId }),
  z.object({ op: z.literal('shuffleDeck'), id: nodeId }),
  z.object({ op: z.literal('move'), target: expression, panel: expression, id: nodeId }),
  z.object({ op: z.literal('panel'), panel: expression, panelType: z.enum(panelTypes), id: nodeId }),
  z.object({ op: z.literal('if'), condition: expression, then: statements, else: statements, id: nodeId }),
  z.object({ op: z.literal('repeat'), count: expression, body: statements, id: nodeId }),
  z.object({ op: z.literal('while'), condition: expression, body: statements, id: nodeId }),
  z.object({ op: z.literal('forEach'), list: expression, name: safeVariable, body: statements, id: nodeId }),
  // 「可选」的玩家选择多一个 optional 标记（玩家可以不选、语句收到跳过哨兵写空值）；旧语句没有它＝必须选一项。
  // 「操作者」（真人 2026-12-15）多一个可选的 operator（由这位玩家来选择；没接＝效果拥有者，旧语句没有它）。
  z.object({ op: z.literal('choose'), options: expression, name: safeVariable, label: z.string().max(160), optional: z.boolean().optional(), operator: expression.optional(), id: nodeId }),
  // FB-057：「公开列表」。target 是可选的「选择者」（不接＝纯展示、不阻塞流程），其余与 choose 同形。
  z.object({ op: z.literal('choosePublic'), options: expression, target: expression.optional(), name: safeVariable, label: z.string().max(160), id: nodeId }),
  // 「展示列表」（真人 2026-12-12）：只展示给 target 指定的那一个人，只确认不挑选；
  // DEV-212（真人 2026-12-16）：target 可选——没接＝效果拥有者（与 choose 的 operator 同一条口径；旧语句都带着这个字段）。
  z.object({ op: z.literal('displayList'), options: expression, target: expression.optional(), label: z.string().max(160), id: nodeId }),
  // FB-138（真人 2026-12-14）：「随从」三颗动作节点。代替战斗的三档与场合／共用／可交换／可复活都是
  // 节点属性（获得时复制进实例），语句这份收集用的记录与节点 config 同形。
  z.object({ op: z.literal('grantFollower'), target: expression, characterId: id, battleMode: z.enum(['none', 'optional', 'forced']).optional(), scopeDef: z.boolean().optional(), scopeAtk: z.boolean().optional(), share: z.boolean().optional(), swap: z.boolean().optional(), revive: z.boolean().optional(), id: nodeId }),
  z.object({ op: z.literal('swapFollower'), target: expression, id: nodeId }),
  z.object({ op: z.literal('loseFollower'), target: expression, id: nodeId }),
  z.object({ op: z.literal('log'), text: z.string().max(300), id: nodeId }),
  // FB-032：「弹窗提示」——同样只往外发布信息、不改游戏状态，区别是画面中央会弹一次这行字。
  z.object({ op: z.literal('playMusic'), music: expression, id: nodeId }),
  z.object({ op: z.literal('notice'), text: z.string().max(300), id: nodeId }),
  // DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」——只往棋盘上播一次特效，不改状态、也不产生等待。
  // 四个档位代码是节点属性（写死在 config，不是表达式，取值清单与退让全在 shared/effectFlashes.ts），
  // 「目标单位／格子／文字」三个端口才是表达式，全都可选：留空＝挂在触发者身上那条退让。
  z.object({ op: z.literal('showEffect'), effect: z.enum(EFFECT_FLASH_KINDS), power: z.enum(EFFECT_FLASH_POWERS).optional(), tone: z.enum(EFFECT_FLASH_TONES).optional(), anchor: z.enum(EFFECT_FLASH_ANCHORS).optional(), text: expression.optional(), target: expression.optional(), panel: expression.optional(), id: nodeId }),
  // DEV-228 重设计（真人 2026-12-22）：「自定义特效」——自足节点。`paramCount`（0–8）是节点属性里的
  // 代码（驱动任意值输入端口），三段代码（css／markup／script）也是节点属性里的字符串（长度夹取只在
  // customEffectRuntime.ts 写一份）。落点／颜色／范围全进脚本返回的 steps，节点上不再存这些档位。
  z.object({ op: z.literal('customEffect'), paramCount: z.number().int().min(0).max(CUSTOM_EFFECT_LIMITS.paramMax).optional(), css: z.string().max(CUSTOM_EFFECT_LIMITS.cssMax), markup: z.string().max(CUSTOM_EFFECT_LIMITS.markupMax), script: z.string().max(CUSTOM_EFFECT_LIMITS.scriptMax), id: nodeId }),
]));
function validImage(value: string) {
  if (!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(value)) return false;
  try {
    const data=Uint8Array.from(atob(value.split(',')[1]),c=>c.charCodeAt(0));
    const text=(offset:number,length:number)=>String.fromCharCode(...data.slice(offset,offset+length));
    if(data.length<30||text(0,4)!=='RIFF'||text(8,4)!=='WEBP')return false;
    const view=new DataView(data.buffer);let width=0,height=0;
    if(text(12,4)==='VP8X'){width=1+data[24]+(data[25]<<8)+(data[26]<<16);height=1+data[27]+(data[28]<<8)+(data[29]<<16);}
    else if(text(12,4)==='VP8L'&&data[20]===0x2f){const bits=view.getUint32(21,true);width=1+(bits&0x3fff);height=1+((bits>>>14)&0x3fff);}
    else if(text(12,4)==='VP8 '&&text(23,3)==='\x9d\x01\x2a'){width=view.getUint16(26,true)&0x3fff;height=view.getUint16(28,true)&0x3fff;}
    return width>0&&height>0&&width<=512&&height<=512;
  }catch{return false;}
}
const image = z.string().max(100_000).refine(validImage, t('validate.image_not_valid_webp')).optional();
const passive = z.object({ atk: number.optional(), def: number.optional(), evd: number.optional(), rec: number.optional(), move: number.optional(), handKeep: number.optional(), cardUses: number.optional(), diceCount: number.optional(), diceMultiply: number.optional(), diceFaces: number.min(0).max(63).optional() }).strict().optional();
const passiveTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('self') }),
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('seat'), seat: z.number().int().min(1).max(8) }),
]).optional();
const passiveEffect = z.object({ target: passiveTarget, body: statements, id: nodeId }).optional();
// 作品名注音：纯显示用（小字号排在作品名上方），不参与任何规则结算，所以与 flavorText 同类——
// 可选、旧作品没有这一条照常通过校验，四个版本号与 CONTENT_VERSION 一律不动（旧版读到只会把这条剥掉）。
const nameRuby = z.string().max(80).optional();
// FB-120（真人 2026-11-30，DEV-136）：作品被持有期间的常驻展示。与 nameRuby 同类——可选、旧作品与旧内容包
// 没有这一条照常通过校验，四个版本号与 CONTENT_VERSION 一律不动（旧版读到只会把这条剥掉，只是不显示）。
// 只有储备效果与 GIFT 卡读它（生效范围在界面那一侧，见 `shared/displayEffects.ts`），**缺省＝不显示**，
// 所以这一族没有 'none' 取值：工坊里的「不显示」就是把整条清掉。内容来源是二选一的单选：`source` 必填，
// `text` 只在选「自定义文本」时有意义（选「作品图像」时工坊会把那行清掉；真读到带 text 的图像档也照图像走）。
// 长度按**码点**数而不是 UTF-16 长度限，一个 emoji（一对代理）算一个字——与棋盘上那行怎么缩字号是同一把尺。
const displayText = z.string().refine(value => { const points = Array.from(value).length; return points >= 1 && points <= 24; }, t('validate.display_text_length'));
// FB-137（DEV-192）：场地特效那行文本同一把尺（码点数、1–24），报哪一节用哪句。
const fieldFxText = z.string().refine(value => { const points = Array.from(value).length; return points >= 1 && points <= 24; }, t('validate.field_fx_text_length'));
// FB-120 第二轮（真人 2026-11-30 14:0x）：形态拆成**载体 × 动作**两层。`style` 是载体，多出来的
// `orbit` 环绕／`drift` 飘落是「把图标本身当粒子」那两档。旧值 `float`（第一轮的漂浮）与 `sparkle`
// （第一轮的星点，真人 14:5x 要求把这一档去掉）仍留在枚举里——**旧包读到不判死**，由
// `shared/displayEffects.ts` 的 `displayCarrierOf` 分别读成「徽标＋上下漂浮」与「普通徽标」，不迁移存量数据。
// `motion` 可选、不写＝静止，所以旧作品一字不动也照旧。
const display = z.object({ style: z.enum(['badge', 'aura', 'orbit', 'drift', 'sparkle', 'float']), motion: z.enum(['float', 'sway', 'breathe', 'blink', 'tremble', 'wipe', 'spin']).optional(), source: z.enum(['image', 'text']), text: displayText.optional() }).strict().optional();
// FB-137（DEV-192）：全局效果的「场地特效」。与 display 同类的可选字段——只 `kind:'global'` 读它，
// 缺省＝没有（棋盘上一颗不画）；旧作品与旧内容包没有这一条照常通过校验，四个版本号与 CONTENT_VERSION 一律不动。
// 九件取值在 shared/fieldFx.ts 只写一处；配色七档照用「展示特效」那族（EFFECT_FLASH_TONES，席位色解析为
// 当前回合玩家的席位色）；内容来源二选一照 display 那套，文本同样按码点数上限 24（复用同一条校验）。
const fieldFx = z.object({ kind: z.enum(FIELD_FX_KINDS), tone: z.enum(EFFECT_FLASH_TONES), source: z.enum(['image', 'text']), text: fieldFxText.optional() }).strict().optional();
const base = { id, name, nameRuby, display, locked: z.boolean().optional(), passive, passiveTarget, passiveEffect, description: z.string().max(2000), flavorText: z.string().max(2000).optional(), author: z.string().max(80), revision: z.number().int().min(1).max(1_000_000), image, tags: z.array(z.string().min(1).max(24)).max(16).optional(), scripts: z.array(z.object({ event: z.enum(hookNames), body: statements, turnScope: z.enum(['all', 'others', 'self']).optional(), id: nodeId })).max(32).default([]), workspace: z.record(z.unknown()).optional(), effectGraph: graphDocumentSchema.optional() };
export const hasValidEffectScripts = (scripts: unknown) => base.scripts.safeParse(scripts).success;
const reserveSchema = z.object({ ...base, kind: z.literal('reserve'), music: musicSchema.optional(), fieldFx, stacking: z.enum(['cross', 'stack']), unit: durationUnit });
// FB-054：卡内储备这个容器卡片与角色共用同一份口径——同名、同 16 项上限、同一条内层储备校验。
const inlineReserveList = z.array(z.union([reserveSchema, reserveSchema.extend({ kind: z.literal('global') })])).max(16).optional();
const storedInlineReserveList = z.array(z.union([reserveSchema.extend({ scripts: z.unknown() }), reserveSchema.extend({ kind: z.literal('global'), scripts: z.unknown() })])).max(16).optional();
// 动态费用（真人 2026-11-19，复验后改成「一张自动生成、删不掉的专属费用子图」）：
// `dynamicCost` 是那颗勾选框，`costGraphId` 是那张图的 ID——关掉勾选只把图藏起来，ID 与图本体都留在作品里，
// 所以两条都是独立可选字段。图 ID 的形状照 subgraph 作品的 `entryGraphId`（由编辑器生成，不走作品 ID 那套字符限制）。
// 旧作品与旧内容包没有这两条 ＝ 固定费用，四个版本号与 CONTENT_VERSION 一律不动（旧版读到只会把这两条剥掉）。
// FB-148（真人 2026-12-21）：`costShowNumber` 是动态费用的「显示数字」子设置（只在动态费用勾上时读），同样是可选字段。
const costGraphRef = z.string().min(1).max(100);
const backgroundTintSchema = z.object({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  opacity: z.number().finite().min(0).max(1).default(0.5),
});
// FB-143：场地卡的「场地背景图片」只存一条链接与可选的颜色蒙版，复用地图背景的校验口径；旧作品与旧内容包没有照常通过。
const fieldBackgroundSchema = z.object({
  url: z.string().min(1).max(2000).refine(isValidBackgroundUrl, t('validate.background_url_invalid')),
  tint: backgroundTintSchema.optional(),
}).strict();
const infiniteOrNumber = z.union([z.number().int().min(1).max(1_000_000), z.literal('infinite')]);
const activeSchema = z.object({ ...base, kind: z.literal('active'), activeType: z.enum(['normal', 'battle']), icon: z.string().max(4).optional(), level: z.number().int().min(1).max(5), cost: number.min(0), maxUses: infiniteOrNumber, cooldownAmount: infiniteOrNumber, cooldownUnit: z.enum(['turn', 'round']) });
const cardSchema = z.object({ ...base, kind: z.literal('card'), music: musicSchema.optional(), cardType: z.enum(['boost', 'battle', 'trap', 'event', 'gift', 'banner', 'field']), cost: number.min(0), level: z.number().int().min(1).max(5), maxCopies: z.number().int().min(0).max(10), hyper: z.boolean(), starter: z.boolean().optional(), battleUsable: z.boolean().optional(), dynamicCost: z.boolean().optional(), costGraphId: costGraphRef.optional(), costShowNumber: z.boolean().optional(), fieldFx, background: fieldBackgroundSchema.optional(), inlineReserves: inlineReserveList, activeIds: z.array(id).max(3).optional(), });// FB-077（真人 2026-11-13 22:14）：`stars` 从「所有角色都有的开局星星」改成**只有野怪与 Boss 用的 });
// 「起始持有星星」**——玩家角色那一份在载入时被丢掉（见 validatePack 里的 prepare），真人席位开局几颗星
// 改由等待室的「对局设置」给（FB-076，src/shared/matchSettings.ts）。字段留着且可选，是为了旧包与旧作品库
// 里野怪 / Boss 那份照常读，不需要给三类作品各写一套 schema。
const characterSchema = z.object({ ...base, kind: z.literal('character'), music: musicSchema.optional(), role: z.enum(['player', 'wild', 'boss', 'follower']), hp: number.min(1), handKeep: number.min(0).max(256).default(DEFAULT_HAND_KEEP), cardUses: number.min(0).max(64).default(DEFAULT_CARD_USES), atk: combatAttribute, def: combatAttribute, evd: combatAttribute, rec: z.union([number.min(1), infinite]), hyperId: id.optional(), stars: number.min(0).optional(), inlineReserves: inlineReserveList, activeIds: z.array(id).max(3).optional(), });
const mapX = z.number().finite().min(MAP_COORDINATE_LIMITS.left).max(MAP_COORDINATE_LIMITS.right);;
const mapY = z.number().finite().min(MAP_COORDINATE_LIMITS.top).max(MAP_COORDINATE_LIMITS.bottom);
// DEV-173：地图「背景图片」。作品文件不保存图片本身，只存这条配置——图片是一条网络连接（`url`），
// 对局与编辑器运行时各自加载；缩放／平铺／位置的几何在 shared/mapBackground.ts 一处算。
// 缺省字段带默认值（scale＝1、tile＝false、偏移＝0），手写的包只给一条链接也收得下。
// DEV-174 追加两项可选的简单调整（整体透明度／颜色蒙版）——都不带默认值，缺省即「不动」，
// 渲染那一侧（components/MapBackground.tsx）按 normalizeBackground 补 1／无蒙版。
// （同一波加过的 `brightness` 亮度在 DEV-175 整条移除——真人复验「没有反应……必要性不大」。）
const backgroundSchema = z.object({
  url: z.string().min(1).max(2000).refine(isValidBackgroundUrl, t('validate.background_url_invalid')),
  scale: z.number().finite().min(BACKGROUND_SCALE_MIN).max(BACKGROUND_SCALE_MAX).default(1),
  tile: z.boolean().default(false),
  offsetX: z.number().finite().default(0),
  offsetY: z.number().finite().default(0),
  opacity: z.number().finite().min(0).max(1).optional(),
  tint: backgroundTintSchema.optional(),
});
export const definitionSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('subgraph'), music: musicSchema.optional(), entryGraphId: z.string().min(1).max(100), effectGraph: graphDocumentSchema }),
  reserveSchema,
  reserveSchema.extend({ kind: z.literal('global') }),
  activeSchema,
  cardSchema,
  characterSchema,
  z.object({ ...base, kind: z.literal('map'), music: musicSchema.optional(), panels: z.array(z.object({ id, x: mapX, y: mapY, type: z.enum(panelTypes), exits: z.array(id).min(1).max(8), label: z.string().max(40).optional(), warpGroup: z.number().int().min(0).max(3).optional(), multiplier: z.number().int().min(1).max(2).optional() })).min(4).max(256), spawns: z.record(z.array(id).min(4).max(8)), wildIds: z.array(id).min(1).max(16), bossId: id, events: z.array(z.enum(fieldEvents)).max(18), mineCardId: id.optional(), sporeCardIds: z.array(id).max(32).optional(),
    titlePosition: z.object({ x: mapX, y: mapY }).optional(),
    placementBounds: z.object({ left: mapX, right: mapX, top: mapY, bottom: mapY }).optional(),
    // DEV-173：背景图片只存链接与摆放参数（图片本身不进作品文件）。与 nameRuby／music 同类——可选，
    // 旧作品与旧内容包没有这一条照常通过校验；旧客户端读到整条会被 zod 剥掉（只是没有背景，不判死）。
    background: backgroundSchema.optional(),
  }),
]);
// FB-040：包上的口令校验值。旧包没有这个字段照常通过，新包被旧版读到会被 zod 剥掉，
// 也就是旧版导入后作品仍可编辑——只有新版才会按只读处理。
const packLockSchema = z.object({ salt: z.string().min(8).max(64), hash: z.string().regex(/^[0-9a-f]{64}$/) });
// FB-077：`CONTENT_VERSION` 从 2 升到 3（玩家角色不再带「开局星星」）。这里把 1 与 2 都继续认：
// 1 是 FB-046 之前那批旧包（`tests/fixtures/legacy-seeds.json`），2 是 `0.1.1-preview.1…8` 那几版
// 导出的包——它们照旧能导入，只是玩家角色里那条会在载入时被丢掉（见 validatePack 的 prepare）。
// FB-138：`CONTENT_VERSION` 升到 7（随从角色 role 与四颗随从节点），6 继续认——只是不认随从的作品。
// FB-143：`CONTENT_VERSION` 升到 8（新卡片种类 field、场地槽与场地背景/特效字段），1～7 继续认——只是不认场地卡的作品。
// DEV-228 重设计：`CONTENT_VERSION` 升到 10（「自定义特效」改形：参数化＋脚本决定时间线），1～9 继续认——
// 只是旧那颗节点按新形状读（缺参数＝无端口，视为需重配，不迁移）。
const packSchema = z.object({ format: z.literal('orange-forge'), version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(CONTENT_VERSION)]), name, definitions: z.array(definitionSchema).min(1).max(512), lock: packLockSchema.optional() });
const storedCardSchema = cardSchema.extend({
  scripts: z.unknown(),
  inlineReserves: storedInlineReserveList,
});
// FB-054：角色的卡内储备同样会随房间快照与提案包落盘，续局读回时内层那份的旧 scripts 也按 unknown 收下
// （与 storedCardSchema 同一口径：老存档里可能是已废弃的语句形状，不能在载入这一步判死）。
const storedCharacterSchema = characterSchema.extend({
  scripts: z.unknown(),
  inlineReserves: storedInlineReserveList,
});
const storedPackSchema = packSchema.extend({ definitions: z.array(z.union([definitionSchema, storedCardSchema, storedCharacterSchema])).min(1).max(512) });

function checkDepth(input: unknown, depth = 0, count = { n: 0 }): void {
  if (++count.n > 150_000 || depth > 64) throw new Error(t('validate.content_too_deep'));
  if (input && typeof input === 'object') for (const [key, child] of Object.entries(input)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error(t('validate.content_invalid_field'));
    checkDepth(child, depth + 1, count);
  }
}
const removedOps = new Set(['activate', 'status', 'effectRemaining', 'clearEffects']);
const statementBodies = new Set(['body', 'then', 'else']);
export function stripLegacyEffects(input: unknown): unknown {
  if (!input || typeof input !== 'object') return input;
  const definition = input as Record<string, unknown>;
  let changed = false;
  function containsRemoved(node: unknown): boolean {
    if (!node || typeof node !== 'object') return false;
    return Object.entries(node).some(([key, value]) => key === 'op' && typeof value === 'string' && removedOps.has(value)
      || !statementBodies.has(key) && containsRemoved(value));
  }
  function cleanBody(body: unknown): unknown {
    if (!Array.isArray(body)) return body;
    return body.filter(node => {
      if (!containsRemoved(node)) return true;
      changed = true;
      return false;
    }).map(node => node && typeof node === 'object'
      ? Object.fromEntries(Object.entries(node).map(([key, value]) => [key, statementBodies.has(key) ? cleanBody(value) : value])) : node);
  }
  const scripts = Array.isArray(definition.scripts) ? definition.scripts.map(script => script && typeof script === 'object' && 'body' in script
    ? { ...script, body: cleanBody(script.body) } : script) : definition.scripts;
  const inlineReserves = Array.isArray(definition.inlineReserves) ? definition.inlineReserves.map(stripLegacyEffects) : undefined;
  if (inlineReserves?.some((reserve, index) => reserve !== (definition.inlineReserves as unknown[])[index])) changed = true;
  if (!changed) return definition;
  const { workspace: _discarded, ...clean } = definition;
  return { ...clean, scripts, ...(inlineReserves ? { inlineReserves } : {}) };
}

/** 旧房间与旧提案里冻结的作品：先升级属性名与手牌上限，再移除已废弃的旧操作。 */
export function upgradeStoredDefinition(input: unknown): unknown {
  return stripLegacyEffects(upgradeLegacyStats(input));
}

export function validatePack(input: unknown, allowStoredCardScripts = false): ContentPack {
  // 旧作品的 eva 属性名与缺失的手牌上限在检查前升级，旧导出与旧内容库因此仍可载入。
  const upgraded = upgradeLegacyStats(input);
  const json = JSON.stringify(upgraded);
  if (new TextEncoder().encode(json).length > MAX_JSON_BYTES) throw new Error(t('validate.pack_too_large_expanded'));
  checkDepth(upgraded);
  const packInput = upgraded as { definitions?: unknown[] } | undefined;
  const prepare = (raw: unknown): unknown => {
    if (!raw || typeof raw !== 'object') return raw;
    const item = raw as Definition;
    // FB-077（真人 2026-11-13 22:14：「去掉角色的『开局星星』的属性，对应功能要由房间设置以及角色效果来实现」）：
    // 玩家角色带的这份在**载入时就丢掉**（导入旧包、编辑旧作品再保存、房间提案、续局读档都走这条路），
    // 不是留着不结算——留着会让「作品库里写着 5 星、开局却 0 星」变成一条没人解释得清的差异。
    // 野怪与 Boss 那份照旧留着（那一栏在它们身上改名叫「起始持有星星」）。
    let normalized: unknown = raw;
    if (item.kind === 'character' && item.role === 'player' && 'stars' in item) {
      const copy: Record<string, unknown> = { ...item };
      delete copy.stars;
      normalized = copy;
    }
    const prepared = normalized as Definition;
    if (!prepared.effectGraph) return normalized;
    const compiled = requireCompiledGraph(prepared.effectGraph, prepared);
    return { ...prepared, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect, passive: undefined, passiveTarget: undefined, workspace: undefined,
      ...(supportsInlineReserves(prepared) ? { inlineReserves: prepared.inlineReserves?.map(prepare) } : {}) };
  };
  const cleaned = Array.isArray(packInput?.definitions) ? { ...packInput, definitions: packInput.definitions.map(prepare) } : input;
  const result = (allowStoredCardScripts ? storedPackSchema : packSchema).safeParse(cleaned);
  if (!result.success) {
    // FB-097（玩家 2026-11-23）：出生点那一格是空串时，zod 抢在语义校验之前抛「definitions.0.spawns.5.0：Invalid」
    // 这种字段路径，玩家看不出是「5 人局那一档还差几席出生点没点」。这一类路径换成人话（见 spawnFriendlyMessages），
    // 剩下的照旧报路径——那种是给开发者定位用的。
    const spawnIssues = result.error.issues.filter(issue => isSpawnSeatPath(issue.path));
    const otherIssues = result.error.issues.filter(issue => !isSpawnSeatPath(issue.path));
    const friendly = spawnFriendlyMessages(cleaned, spawnIssues);
    const issues = otherIssues.slice(0, 3);
    const message = [...friendly.messages, ...issues.map(issue => `${issue.path.join('.')}：${issue.message}`)].join('；');
    for (const issue of issues) {
      if (issue.path[0] !== 'definitions') continue;
      const ownerLength = issue.path[2] === 'inlineReserves' ? 4 : 2;
      const path = issue.path.slice(ownerLength);
      if (!['scripts', 'passive', 'passiveTarget', 'passiveEffect'].includes(String(path[0]))) continue;
      const owner = valueAtPath(cleaned, issue.path.slice(0, ownerLength));
      const definitionId = valueAtPath(owner, ['id']);
      if (typeof definitionId === 'string') throw new EffectLocationError(message, { definitionId, path, blockId: blockIdAtPath(owner, path) });
    }
    // FB-097 追加（dev 18:24）：出生点那几类的修法不塞进这一句，跟着错误另给一条（界面分两条提示显示）。
    if (friendly.fixes.length) throw new ValidationNoticeError(message, friendly.fixes.join(''));
    throw new Error(message);
  }
  const pack = result.data as ContentPack;
  pack.version = CONTENT_VERSION;
  const ids = pack.definitions.flatMap(d => [d.id, ...inlineReservesOf(d).map(reserve => reserve.id)]);
  if (new Set(ids).size !== ids.length) throw new Error(t('validate.definition_id_duplicated'));
  // DEV-241：activeIds 只许角色与礼物卡带、不许重复（上限 3 个由 activeIds 的 zod .max(3) 兜住）。
  // 「引用的主动效果不存在」是跨作品引用——工坊保存只送当前这一件、被引的主动效果在作品库里，
  // 所以这条收在 validateReferences 按目录判（见下），这里不再拿单包里的 actives 当全集。
  for (const d of pack.definitions) {
    const owner = d as { kind: string; cardType?: string; activeIds?: string[] };
    if (!('activeIds' in d) || !d.activeIds?.length) continue;
    if (owner.kind !== 'character' && !(owner.kind === 'card' && owner.cardType === 'gift')) throw new Error(t('validate.active_attach_host', { name: d.name }));
    if (new Set(owner.activeIds ?? []).size !== (owner.activeIds ?? []).length) throw new Error(t('validate.active_duplicate', { name: d.name }));
  }
  for (const definition of pack.definitions) {
    if (!allowStoredCardScripts) validateEffectRoots(definition);
    if (definition.kind === 'map') validateMap(definition);
    // DEV-205：起步卡与 Hyper 卡互斥（工坊那两颗勾选框也是联动清掉的，这里兜住手写的包）。
    if (definition.kind === 'card' && definition.starter && definition.hyper) throw new Error(t('validate.card_starter_hyper_conflict', { name: definition.name }));
  }
  return pack;
}
/**
 * FB-077：旧作品包 / 旧作品库里的**玩家角色**可能写着「开局星星」，载入时那一条会被丢掉
 * （见上面 validatePack 里的 prepare）。这份只做只读检查，给导入与保存那侧回显一句「这几件玩家角色的
 * 开局星星已去掉，本局开局星星数量改由房间设置给」，免得数据被静默改掉而没人说得清。
 */
export function droppedPlayerStartStars(input: unknown): string[] {
  const items = (input as { definitions?: unknown } | undefined)?.definitions;
  if (!Array.isArray(items)) return [];
  return items
    .filter(item => !!item && typeof item === 'object'
      && (item as Definition).kind === 'character'
      && (item as { role?: unknown }).role === 'player'
      && 'stars' in (item as object))
    .map(item => {
      const definition = item as Definition;
      return definition.name || definition.id;
    });
}
/**
 * FB-097（玩家 2026-11-23：「制作地图过程中无法保存并弹出 definitions.0.spawns.5.0: Invalid」）：
 * 某一档出生点现在坏在哪**三类**。分开算是因为三者的修法完全不同，混成一句「无效」玩家无从下手：
 * - `empty` 这一席还没点过。地图编辑器里没填的席位存的就是空串（删掉当出生点的那一格也会把它清回空串，
 *   见 `mapEditing.removePanels`），而空串过不了 `contentIdPattern` → zod 抢在语义校验之前抛出一串字段路径，
 *   那正是这位玩家看到的画面（逻辑是对的：那一档人数的局确实开不了）。
 * - `stale` 这一席指着一张已经不在图里的格子（导入的旧作品、或改过格子 ID 之后）。
 * - `duplicated` 同一格在这一档里占了不止一席。
 * `panelIds` 让调用方复用已经算好的格子集合（`mapTopologyIssues` 那边本来就有这一份）。
 */
export function spawnSeatProblems(map: import('./types').MapDefinition, profile: string, panelIds?: ReadonlySet<string>) {
  const panels = Array.isArray(map.panels) ? map.panels : [];
  const known = panelIds ?? new Set(panels.map(panel => panel.id));
  const raw = map.spawns && typeof map.spawns === 'object' ? map.spawns[profile] as ArrayLike<string> | undefined : undefined;
  const list = Array.from({ length: Math.max(0, Number(profile) || 0) }, (_, seat) => (Array.isArray(raw) || typeof raw === 'string' ? raw[seat] : undefined) ?? '');
  const empty: number[] = []; const stale: number[] = []; const duplicated: number[] = [];
  list.forEach((id, seat) => {
    if (typeof id !== 'string' || !id) empty.push(seat);
    else if (!known.has(id)) stale.push(seat);
    else if (list.indexOf(id) !== seat) duplicated.push(seat);
  });
  return { profile, empty, stale, duplicated };
}
/**
 * 某一档坏在哪几类，每一类各两句。`message` 只说**错在哪**、`fix` 只说**怎么修**（dev 2026-11-23 18:24：
 * 「弹出的提示过于冗长，推荐错误提示里仅弹错误信息，另外弹一条提示显示修复操作」）——保存拦下时弹的是前者，
 * 后者跟着一起给（见 `ValidationNoticeError`）。「检查地图」那一页与「出生点」那一栏读的都是这两句，不会说两套话。
 */
export function spawnProblemMessages(map: import('./types').MapDefinition, problem: { profile: string; empty: number[]; stale: number[]; duplicated: number[] }) {
  const seatText = (seats: number[]) => seats.map(seat => tp(seat + 1)).join(t('validate.list_separator'));
  const name = map.name || map.id;
  const out: { message: string; fix: string; seat: number }[] = [];
  if (problem.empty.length) out.push({ message: t('validate.map_spawn_missing', { name, count: tp(problem.profile), n: tp(problem.empty.length), seats: seatText(problem.empty) }), fix: t('validate.map_spawn_missing_fix'), seat: problem.empty[0] });
  if (problem.stale.length) out.push({ message: t('validate.map_spawn_stale', { name, count: tp(problem.profile), seats: seatText(problem.stale) }), fix: t('validate.map_spawn_stale_fix'), seat: problem.stale[0] });
  if (problem.duplicated.length) out.push({ message: t('validate.map_spawn_duplicated', { name, count: tp(problem.profile), seats: seatText(problem.duplicated) }), fix: t('validate.map_spawn_duplicated_fix'), seat: problem.duplicated[0] });
  return out;
}
/** 每一档各坏在哪，只列有问题的档（保存与「检查地图」都不是只看当前选中的那一档）。 */
export function spawnProblems(map: import('./types').MapDefinition) {
  const panels = Array.isArray(map.panels) ? map.panels : [];
  const known = new Set(panels.map(panel => panel.id));
  const profiles = map.spawns && typeof map.spawns === 'object' ? Object.keys(map.spawns) : [];
  return profiles.sort().map(profile => spawnSeatProblems(map, profile, known)).filter(problem => problem.empty.length || problem.stale.length || problem.duplicated.length);
}
/** 出生点那一格的 ID 是不是空串（zod 的 `contentIdPattern` 不收空串，所以这类失败一定来自编辑器里没点满／被删空的席位）。 */
const isSpawnSeatPath = (path: readonly (string | number)[]) => path.length === 5 && path[0] === 'definitions' && path[2] === 'spawns' && typeof path[4] === 'number';
/**
 * FB-097 追加（dev 2026-11-23 23:34：「虽然分开了，但是相同的操作提示显示了复数次。需要合并相同的提示」）：
 * 同一句话只留一遍，顺序按第一次出现的那一份。出生点的修法句子是按**类别**给的（句子里不带人数档），
 * 而删掉一张正当出生点的格子会把那一席在**每一档**里都清成空串——不合并的话保存那条提示的第二行
 * 会把同一句「去哪儿补」连着念五遍（错误那几句各自标着不同档位，仍然都要列）。
 */
const uniqueTexts = (items: string[]) => [...new Set(items.filter(Boolean))];
/**
 * FB-097 追加（dev 2026-11-23 18:24：「弹出的提示过于冗长。推荐错误提示里仅弹错误信息，另外弹一条提示显示修复操作」）：
 * 拦下保存时抛的这种错带两句——`message` 是**错在哪**（那条短提示），`fix` 是**怎么修**（另起一条提示）。
 * 原来这两件挤在一条里，窄栏里换三四行，玩家只记得住开头那半句。别的校验失败照旧只有一句 `message`，
 * 界面读不到 `fix` 就还是原来那样，不用一处一处判类型。
 */
export class ValidationNoticeError extends Error {
  constructor(message: string, public fix: string) { super(message); this.name = 'ValidationNoticeError'; }
}
/**
 * FB-097：把 zod 那串 `definitions.0.spawns.5.0：Invalid` 换成玩家看得懂的那句（同一件作品合并成一句）。
 * 只有「形状不对的是出生点那一格」时才换——别的字段照旧报路径，那种路径是给开发者定位用的。
 * 交回的是两句：`messages` 说错在哪（进保存那句），`fixes` 说怎么修（进另一条提示）。
 */
function spawnFriendlyMessages(cleaned: unknown, issues: { path: readonly (string | number)[] }[]) {
  const packDefinitions = (cleaned as { definitions?: unknown[] } | undefined)?.definitions;
  if (!Array.isArray(packDefinitions)) return { messages: [] as string[], fixes: [] as string[] };
  const messages: string[] = []; const fixes: string[] = [];
  for (const index of [...new Set(issues.map(issue => Number(issue.path[1])))].sort((a, b) => a - b)) {
    const definition = packDefinitions[index] as import('./types').MapDefinition | undefined;
    if (!definition || typeof definition !== 'object' || (definition as { kind?: string }).kind !== 'map') continue;
    const found = spawnProblems(definition).flatMap(problem => spawnProblemMessages(definition, problem));
    // 万一这三类都没命中（比如那一档的行数跟人数不符，zod 是别的约束拦的），退回原来那句笼统的，不至于没话说。
    if (!found.length) {
      messages.push(t('validate.map_spawn_invalid', { count: tp(issues.find(issue => Number(issue.path[1]) === index)?.path[2] ?? '') }));
      continue;
    }
    messages.push(uniqueTexts(found.map(issue => issue.message)).join(t('validate.list_separator')));
    fixes.push(uniqueTexts(found.map(issue => issue.fix)).join(''));
  }
  return { messages: uniqueTexts(messages), fixes: uniqueTexts(fixes) };
}
export function* mapTopologyIssues(map: import('./types').MapDefinition): Generator<{
  message: string; fix?: string; panelId?: string; profile?: string; seat?: number;
}> {
  const bounds = map.placementBounds;
  if (bounds && (bounds.left >= bounds.right || bounds.top >= bounds.bottom)) {
    yield { message: t('workshop.map.bounds_order') };
  } else if (bounds) {
    for (const panel of map.panels) if (!withinMapBounds(panel, bounds)) {
      yield { message: t('workshop.map.bounds_excludes', { id: panel.id }), panelId: panel.id };
    }
  }
  const graph = new Map(map.panels.map(panel => [panel.id, panel.exits]));
  if (graph.size !== map.panels.length) yield { message: t('validate.map_duplicated_panel_id') };
  for (const panel of map.panels) {
    if (panel.exits.some(exit => !graph.has(exit))) yield { message: t('validate.map_exit_missing', { id: panel.id }), panelId: panel.id };
  }
  if (!Object.keys(map.spawns).length) yield { message: t('validate.map_needs_spawn'), profile: '4' };
  for (const [count, spawns] of Object.entries(map.spawns)) {
    // 档位本身不对（人数不认识、或那一档的行数跟人数不符）：这种多半是手工改过 json 或很旧的包，只能笼统报一句。
    if (!['4', '5', '6', '7', '8'].includes(count) || Number(count) !== spawns.length) {
      yield { message: t('validate.map_spawn_invalid', { count }), profile: count, seat: 0 };
      continue;
    }
    // FB-097：坏的位置分三类各说一句（原来一律「{count} 人出生点无效」，玩家对着那串 zod 路径猜不出差哪一席）。
    // 18:24 那条追加之后每类带两句：`message` 错在哪（保存拦下时弹的就是它）、`fix` 怎么修（界面另起一条提示）。
    const problem = spawnSeatProblems(map, count, new Set(graph.keys()));
    for (const issue of spawnProblemMessages(map, problem)) yield { message: issue.message, fix: issue.fix, profile: count, seat: issue.seat };
    // 坏着的档不跑连通性检查：那一席连格子都没有，BFS 只会再报一句更莫名其妙的「无法到达」。
    if (problem.empty.length || problem.stale.length || problem.duplicated.length) continue;
    for (const [seat, start] of spawns.entries()) {
      const reached = new Set([start]);
      const queue = [start];
      for (const current of queue) {
        for (const exit of graph.get(current) ?? []) if (graph.has(exit) && !reached.has(exit)) { reached.add(exit); queue.push(exit); }
      }
      if (spawns.some(id => !reached.has(id))) yield { message: t('validate.map_spawn_unreachable', { start }), panelId: start, profile: count, seat };
    }
  }
}

export function validateMap(map: import('./types').MapDefinition) {
  const issue = mapTopologyIssues(map).next();
  if (issue.done) return;
  // FB-097 追加（dev 2026-11-23 18:24）：被删的格子、同格占两席这两类过得了 zod（那格 ID 本来就是合法 ID 串），
  // 拦下来走的是这一条路，所以这里也要把「错在哪」与「怎么修」分两条交出去，与 validatePack 那一侧同一种错。
  const { message, fix } = issue.value;
  throw fix ? new ValidationNoticeError(message, fix) : new Error(message);
}
export function validateReferences(catalog: Catalog, unavailable: readonly string[] = []): void {
  validateSharedSubgraphs(definitions(catalog), catalog);
  for (const character of Object.values(catalog.characters)) {
    if (character.role === 'player' && (!character.hyperId || !catalog.cards[character.hyperId]?.hyper)) throw new Error(t('validate.character_needs_hyper_card', { name: character.name }));
  }
  for (const map of Object.values(catalog.maps)) {
    validateMap(map);
    if (!catalog.characters[map.bossId] || catalog.characters[map.bossId].role !== 'boss') throw new Error(t('validate.map_boss_invalid', { name: map.name }));
    if (map.wildIds.some(i => catalog.characters[i]?.role !== 'wild')) throw new Error(t('validate.map_wild_invalid', { name: map.name }));
    if (map.events.includes('mineLayer') && catalog.cards[map.mineCardId ?? '']?.cardType !== 'trap') throw new Error(t('validate.map_mine_needs_trap_card'));
    if (map.events.includes('spores') && (!map.sporeCardIds?.length || map.sporeCardIds.some(id => !catalog.cards[id]))) throw new Error(t('validate.map_spores_needs_custom_cards'));
  }
  for (const definition of definitions(catalog)) {
    // DEV-241：activeIds 引用的独立主动效果要在目录里找得到——工坊保存只送当前这一件，
    // 被引的主动效果是作品库里的另一件，得按目录判而不是按单包判。
    const owner = definition as { activeIds?: string[] };
    if (owner.activeIds?.some(id => !catalog.actives?.[id])) throw new Error(t('validate.active_missing_ref', { name: definition.name }));
    if (!unavailable.includes(definition.id)) validateScriptReferences(catalog, definition);
  }
}
function validateScriptReferences(catalog: Catalog, definition: Definition) {
  // 「谁能授予一件作品的内置储备」这一圈：真人 2026-11-25 从「只有本体自己」放开到**整件作品**——
  // 本体（那张卡片 / 那个角色）与它名下每一份内置储备互相都能授予，换一件作品照样不行。
  // 运行时 engine/effects.ts 的 grantableReservesOf 走的是同一个口径，判定都在 shared/inlineReserves.ts，
  // 两边一起改才不会一边存得下来、另一边跑起来报「不存在或不可引用」。
  const grantable = new Set(inlineReservesOf(definition).map(reserve => reserve.id));
  const visit = (nodes: Statement[], owner: Definition, parentPath: EffectPath) => walkEffectNodes(nodes, (node, relativePath) => {
    const path: EffectPath = [...parentPath, ...relativePath];
    const fail = (message: string) => { throw new EffectLocationError(message, { definitionId: owner.id, blockId: node.id, path }); };
    if (node.op === 'grantReserve' && !catalog.reserves?.[node.reserveId] && !grantable.has(node.reserveId)) fail(t('validate.reference_reserve_missing', { owner: owner.name, reserveId: node.reserveId }));
    if ((node.op === 'endReserve' || node.op === 'reserveLayers' || node.op === 'consumeReserve') && !findReserve(catalog, node.reserveId)) fail(t('validate.reference_reserve_missing', { owner: owner.name, reserveId: node.reserveId }));
    if (node.op === 'giveCard' && !catalog.cards[node.cardId]) fail(t('validate.reference_card_missing', { owner: owner.name, cardId: node.cardId }));
  });
  for (const owner of [definition, ...inlineReservesOf(definition)]) {
    if (owner.effectGraph) for (const graph of owner.effectGraph.graphs) for (const node of graph.nodes) {
      const fail = (message: string) => { throw new EffectLocationError(message, { definitionId: owner.id, graphId: graph.id, nodeId: node.id, blockId: node.id }); };
      const refs: { kind: string; id: string }[] = [];
      const walk = (value: unknown) => { if (!value || typeof value !== 'object') return; const v = value as Record<string, unknown>; if (typeof v.$ref === 'string' && typeof v.id === 'string') refs.push({ kind: v.$ref, id: v.id }); for (const child of Object.values(v)) walk(child); };
      walk(node.values);
      if (node.config.reserveId) refs.push({ kind: 'reserveDefinition', id: String(node.config.reserveId) });
      if (node.config.cardId) refs.push({ kind: 'cardDefinition', id: String(node.config.cardId) });
      for (const ref of refs) {
        if (ref.kind === 'reserveDefinition' && !findReserve(catalog, ref.id)) fail(t('validate.reference_reserve_definition_missing', { id: ref.id }));
        if (ref.kind === 'cardDefinition' && !catalog.cards[ref.id]) fail(t('validate.reference_card_definition_missing', { id: ref.id }));
        if (ref.kind === 'character' && !catalog.characters[ref.id]) fail(t('validate.reference_character_missing', { id: ref.id }));
        if (ref.kind === 'map' && !catalog.maps[ref.id]) fail(t('validate.reference_map_missing', { id: ref.id }));
      }
    }
    owner.scripts.forEach((script, index) => visit(script.body, owner, ['scripts', index, 'body']));
    if (owner.passiveEffect) visit(owner.passiveEffect.body, owner, ['passiveEffect', 'body']);
  }
}
export function unavailableCardIds(catalog: Catalog): string[] {
  return Object.values(catalog.cards).filter(card => {
    if (!cardSchema.safeParse(card).success) return true;
    try { validateEffectRoots(card); validateScriptReferences(catalog, card); return false; }
    catch (error) { if (error instanceof EffectLocationError) return true; throw error; }
  }).map(card => card.id);
}
export function mergePack(catalog: Catalog, pack: ContentPack, allowStoredCardScripts = false): Catalog {
  const merged = toCatalog(validatePack({ ...pack, definitions: [...definitions(catalog).filter(d => !pack.definitions.some(n => n.id === d.id)), ...pack.definitions] }, allowStoredCardScripts));
  if (allowStoredCardScripts) for (const definition of pack.definitions) validateScriptReferences(merged, definition);
  validateReferences(merged, allowStoredCardScripts ? unavailableCardIds(merged) : []); return merged;
}
export function encodePack(pack: ContentPack): Uint8Array {
  const validated = validatePack(upgradePackGraphs(pack));
  return zipSync({ 'content.json': strToU8(JSON.stringify(validated)) }, { level: 9 });
}
export function upgradePackGraphs(pack: ContentPack): ContentPack {
  const upgrade = (definition: Definition): Definition => {
    const graph: EffectGraphDocument = migrateLegacyEffects(definition).document;
    const compiled = requireCompiledGraph(graph, definition);
    return { ...definition, effectGraph: graph, scripts: compiled.scripts, passiveEffect: compiled.passiveEffect, passive: undefined, passiveTarget: undefined, workspace: undefined,
      ...(supportsInlineReserves(definition) ? { inlineReserves: definition.inlineReserves?.map(upgrade) } : {}) } as Definition;
  };
  return { ...pack, version: CONTENT_VERSION, definitions: pack.definitions.map(upgrade) };
}
export function decodePack(bytes: Uint8Array): ContentPack {
  if (bytes.length > MAX_PACK_BYTES) throw new Error(t('validate.pack_too_large_compressed'));
  if (bytes[0] === 123) return validatePack(upgradePackGraphs(validatePack(JSON.parse(strFromU8(bytes)))));
  let expanded = 0;
  const files = unzipSync(bytes, { filter: file => {
    expanded += file.originalSize;
    if (expanded > MAX_JSON_BYTES || file.originalSize > MAX_JSON_BYTES) throw new Error(t('validate.pack_expanded_over_limit'));
    return file.name === 'content.json';
  } });
  if (!files['content.json']) throw new Error(t('validate.pack_missing_content_json'));
  return validatePack(upgradePackGraphs(validatePack(JSON.parse(strFromU8(files['content.json'])))));
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().filter(k => (value as Record<string, unknown>)[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export async function contentHash(definition: Definition): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(definition));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
