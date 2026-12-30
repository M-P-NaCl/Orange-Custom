import type { CardDefinition, CardType, CharacterDefinition, ContentKind, EffectFlashAnchor, EffectFlashKind, EffectFlashPower, EffectFlashScope, EffectFlashTone, EventField, FieldEvent, FieldFxKind, Hook, PanelType, PassiveTarget, WorkDisplayCarrier, WorkDisplayMotion } from './types';
import { isBlankHyperId } from './blankHyper';
import { t } from './text';

/**
 * FB-046：这里只剩「代码 → 词条 key」的映射，中文全部在 `src/shared/text/common.ts`。
 * 表本身按 key 顺序拼装，编译期仍能保证每一种代码都有对应词条（少一条就编译报错，而不是界面上出现 undefined）。
 */
export const EVENT_FIELD_LABELS = {
  eventActor: t('common.event_field.event_actor'), eventTarget: t('common.event_field.event_target'),
  eventCard: t('common.event_field.event_card'), eventCardUid: t('common.event_field.event_card_uid'),
  eventFromPanel: t('common.event_field.event_from_panel'), eventWinner: t('common.event_field.event_winner'),
  eventTrapOwner: t('common.event_field.event_trap_owner'), eventMethod: t('common.event_field.event_method'),
  eventHp: t('common.event_field.event_hp'),
  eventLevel: t('common.event_field.event_level'), eventRollTotal: t('common.event_field.event_roll_total'), eventDiceCount: t('common.event_field.event_dice_count'),
  // DEV-133（真人 2026-11-30）：「获得此效果时」用来区分新获得与叠层刷新的那一条参数。
  eventStacked: t('common.event_field.event_stacked'),
  // DEV-290（真人 2026-12-30）：「玩家星星变化时」变化后的星星数（变化量走既有的「数量」）。
  eventStars: t('common.event_field.event_stars'),
} satisfies Record<EventField, string>;
export const CARD_LABELS = {
  boost: t('common.card_type.boost'), battle: t('common.card_type.battle'), trap: t('common.card_type.trap'),
  event: t('common.card_type.event'), gift: t('common.card_type.gift'), banner: t('common.card_type.banner'),
  field: t('common.card_type.field'),
} satisfies Record<CardType, string>;
/** FB-027：卡片选择弹窗里每个卡面下方的来源标签（引擎只下发区域代码，文案集中在这里）。 */
export const CARD_ZONE_LABELS = {
  ownHand: t('common.card_zone.own_hand'), otherHand: t('common.card_zone.other_hand'), deck: t('common.card_zone.deck'), discard: t('common.card_zone.discard'),
  trap: t('common.card_zone.trap'), banner: t('common.card_zone.banner'), playing: t('common.card_zone.playing'), definition: t('common.card_zone.definition'),
  field: t('common.card_zone.field'),
} satisfies Record<import('./types').CardZone, string>;
/**
 * FB-052：卡片种类标签。带 `id` 时先认那张内置空白 Hyper 卡——它的数值跟着角色的真 Hyper 走，
 * 但标签必须写成「空白 Hyper · 增益」这种另起一句的样子，免得在卡组里看着跟成品卡一模一样。
 * DEV-205：起步卡同样另起一句（「起步 · 增益」），与 Hyper 卡互斥（内容校验挡着，这里按 starter 优先读）。
 */
export function cardTypeLabel({ cardType, hyper, starter, id }: Pick<CardDefinition, 'cardType' | 'hyper'> & Partial<Pick<CardDefinition, 'starter' | 'id'>>) {
  if (isBlankHyperId(id)) return t('common.card_type.blank_hyper_prefix', { label: CARD_LABELS[cardType] });
  if (starter) return t('common.card_type.starter_prefix', { label: CARD_LABELS[cardType] });
  return hyper ? t('common.card_type.hyper_prefix', { label: CARD_LABELS[cardType] }) : CARD_LABELS[cardType];
}
export const CONTENT_KIND_LABELS = {
  card: t('common.content_kind.card'), character: t('common.content_kind.character'), map: t('common.content_kind.map'), reserve: t('common.content_kind.reserve'), global: t('global.kind'), subgraph: t('subgraph.kind'), active: t('active.kind'),
} satisfies Record<ContentKind, string>;
export const CHARACTER_ROLE_LABELS = {
  player: t('common.character_role.player'), wild: t('common.character_role.wild'), boss: t('common.character_role.boss'), follower: t('common.character_role.follower'),
} satisfies Record<CharacterDefinition['role'], string>;
/** Label used when a link or list entry names another work. */
export function contentWorkLabel(definition: { kind: ContentKind; role?: CharacterDefinition['role']; entryGraphId?: string; effectGraph?: import('./graph/types').EffectGraphDocument }) {
  if (definition.kind === 'subgraph') {
    const kind = definition.effectGraph?.graphs.find(graph => graph.id === definition.entryGraphId)?.kind;
    if (kind === 'function' || kind === 'procedure') return kind === 'function' ? t('subgraph.function') : t('subgraph.procedure');
  }
  return definition.kind === 'character' && definition.role ? CHARACTER_ROLE_LABELS[definition.role] : CONTENT_KIND_LABELS[definition.kind];
}
export const PANEL_LABELS = {
  neutral: t('common.panel.neutral'), bonus: t('common.panel.bonus'), drop: t('common.panel.drop'), draw: t('common.panel.draw'),
  warp: t('common.panel.warp'), encounter: t('common.panel.encounter'), home: t('common.panel.home'), boss: t('common.panel.boss'),
  move: t('common.panel.move'), moveBonus: t('common.panel.move_bonus'), moveDrop: t('common.panel.move_drop'), slide: t('common.panel.slide'),
  ice: t('common.panel.ice'), warpMove: t('common.panel.warp_move'), warpNode: t('common.panel.warp_node'), goo: t('common.panel.goo'),
  heal: t('common.panel.heal'), damage: t('common.panel.damage'),
} satisfies Record<PanelType, string>;
export const HOOK_LABELS = {
  onPlay: t('common.hook.on_play'),
  // DEV-133（真人 2026-11-30）：储备效果自己的那一条——只有刚被授予的那一份实例响应，叠层刷新也算。
  // 排在最前，于是储备效果「新建图…」的下拉里它就是第一条（别的作品种类不认这条，见 effectRoots.acceptsEffectHook）。
  onReserveGain: t('common.hook.on_reserve_gain'),
  chapterStart: t('common.hook.chapter_start'), chapterEnd: t('common.hook.chapter_end'),
  turnStart: t('common.hook.turn_start'), turnEnd: t('common.hook.turn_end'),
  onDraw: t('common.hook.on_draw'), onAcquire: t('common.hook.on_acquire'), onTake: t('common.hook.on_take'), onDiscard: t('common.hook.on_discard'),
  beforeMove: t('common.hook.before_move'), afterMove: t('common.hook.after_move'), onLand: t('common.hook.on_land'),
  beforeBattle: t('common.hook.before_battle'), afterBattle: t('common.hook.after_battle'),
  onDamage: t('common.hook.on_damage'), onKO: t('common.hook.on_ko'), onRecover: t('common.hook.on_recover'),
  onNorma: t('common.hook.on_norma'), onCardPlayed: t('common.hook.on_card_played'),
  onTrap: t('common.hook.on_trap'), onEffectRoll: t('common.hook.on_effect_roll'),
  // DEV-290（真人 2026-12-30）：「玩家星星变化时」排在最末——资源变化那一条，登记点只有 changeStars 一个漏斗。
  onStarsChange: t('common.hook.on_stars_change'),
} satisfies Record<Hook, string>;
export const FIELD_LABELS = {
  regeneration: t('common.field_event.regeneration'), charity: t('common.field_event.charity'), randomWarp: t('common.field_event.random_warp'),
  miracle: t('common.field_event.miracle'), airRaid: t('common.field_event.air_raid'), battlefield: t('common.field_event.battlefield'),
  mineLayer: t('common.field_event.mine_layer'), sprint: t('common.field_event.sprint'), homeRoulette: t('common.field_event.home_roulette'),
  freeze: t('common.field_event.freeze'), goo: t('common.field_event.goo'), amplify: t('common.field_event.amplify'),
  backtrack: t('common.field_event.backtrack'), bomber: t('common.field_event.bomber'), confusion: t('common.field_event.confusion'),
  mystery: t('common.field_event.mystery'), treasure: t('common.field_event.treasure'), spores: t('common.field_event.spores'),
} satisfies Record<FieldEvent, string>;
export const STAT_LABELS: Record<string, string> = {
  hp: t('common.stat.hp'), maxHp: t('common.stat.max_hp'), stars: t('common.stat.stars'), wins: t('common.stat.wins'),
  atk: t('common.stat.atk'), def: t('common.stat.def'), evd: t('common.stat.evd'), rec: t('common.stat.rec'),
  handKeep: t('common.stat.hand_keep'), cardUses: t('common.stat.card_uses'), diceCount: t('common.stat.dice_count'),
  diceMultiply: t('common.stat.dice_multiply'), diceFaces: t('common.stat.dice_faces'), level: t('common.stat.level'),
  position: t('common.stat.position'), handSize: t('common.stat.hand_size'), move: t('common.stat.move'),
};
// FB-021：骰子常驻修正可勾选的投骰场合；不勾选任何一项＝所有场合通用。
export const DICE_PURPOSES = [
  t('common.dice_purpose.panel'), t('common.dice_purpose.move'), t('common.dice_purpose.attack'), t('common.dice_purpose.defend'),
  t('common.dice_purpose.evade'), t('common.dice_purpose.revive'), t('common.dice_purpose.card_effect'),
] as const;
// FB-131：常驻「伤害调整」的适用范围勾选——范围存代码（'attack' / 'effect'，进作品与存档），
// 显示名走上面那两条词条；全不勾＝两类通用（与 DICE_PURPOSES「全不勾＝通用」同一条口径）。
export const DAMAGE_SCOPES = ['attack', 'effect'] as const;
export const DAMAGE_DIRECTION_LABELS = {
  dealt: t('common.damage_direction_dealt'), received: t('common.damage_direction_received'),
} satisfies Record<'dealt' | 'received', string>;
export const DAMAGE_SCOPE_LABELS = {
  attack: t('common.damage_scope_attack'), effect: t('common.damage_scope_effect'),
} satisfies Record<'attack' | 'effect', string>;
export const SEAT_COLORS = ['#e98349', '#608db1', '#6e9c78', '#bb85aa', '#ccab4c', '#7d83bd', '#52a9a1', '#b37965'];
export const TURN_SCOPE_LABELS = {
  all: t('common.turn_scope.all'), others: t('common.turn_scope.others'), self: t('common.turn_scope.self'),
} satisfies Record<'all' | 'others' | 'self', string>;
// 下面是「同一批词条的另一个视图」（过滤掉 onPlay），不新增文案，所以不算逻辑里写死的文本。
export const RESPONSE_EVENT_LABELS = Object.fromEntries(
  Object.entries(HOOK_LABELS).filter(([hook]) => hook !== 'onPlay'),
) as Record<Exclude<Hook, 'onPlay'>, string>;
export const DURATION_LABELS = {
  turn: t('common.duration.turn'), chapter: t('common.duration.chapter'), battle: t('common.duration.battle'), eachTurn: t('common.duration.each_turn'),
} satisfies Record<'turn' | 'chapter' | 'battle' | 'eachTurn', string>;
// FB-120（真人 2026-11-30，DEV-136；第二轮拆层 DEV-137）：作品「持有期间的展示」的两层显示名。
// 工坊那两个下拉的候选与顺序就是这两张表的书写顺序（与 HOOK_LABELS 同一条口径），棋盘上那颗徽标的
// `data-display-style`（载体）与 `data-display-motion`（动作）也写这几个代码。
// 「不显示」不在载体表里——那是把整条 display 清掉；「静止」不在动作表里——那是不写 motion 字段。
// 「星点」（徽标外围三颗同色小点）真人 2026-11-30 14:5x 要求去掉，也不再出现在这张表里：
// 工坊下拉没有它，存量作品里那条旧值由 `displayCarrierOf` 读成普通徽标（下拉不会显示成一个不存在的选项）。
// 第一轮的 `float` 已从载体挪进动作：存量作品里的旧值由 `shared/displayEffects.ts` 的 `displayCarrierOf`
// 读成「角标＋上下漂浮」，工坊里也照这个回显，所以这张载体表里不再有 float。
export const DISPLAY_STYLE_LABELS = {
  badge: t('common.display_style.badge'), aura: t('common.display_style.aura'),
  orbit: t('common.display_style.orbit'), drift: t('common.display_style.drift'),
} satisfies Record<WorkDisplayCarrier, string>;
export const DISPLAY_MOTION_LABELS = {
  float: t('common.display_motion.float'), sway: t('common.display_motion.sway'),
  breathe: t('common.display_motion.breathe'), blink: t('common.display_motion.blink'),
  tremble: t('common.display_motion.tremble'), wipe: t('common.display_motion.wipe'),
  spin: t('common.display_motion.spin'),
} satisfies Record<WorkDisplayMotion, string>;
// FB-137（真人 2026-12-14「给全局效果增加场地特效」，DEV-192）：全局作品「场地特效」那颗下拉的八个候选名
//（追记拍板同日删「落叶」）。与上面两张表同一口径：书写顺序＝下拉顺序＝`shared/fieldFx.ts` 的 FIELD_FX_KINDS（先五件矢量、再三件图文），
// 场地图层上每帧的 `data-field-fx-kind` 也写这几个代码。配色那颗下拉复用 `FLASH_TONE_LABELS`（七档全留）。
export const FIELD_FX_KIND_LABELS = {
  rain: t('common.field_fx_kind.rain'), snow: t('common.field_fx_kind.snow'), fog: t('common.field_fx_kind.fog'),
  stars: t('common.field_fx_kind.stars'), firefly: t('common.field_fx_kind.firefly'),
  iconFall: t('common.field_fx_kind.icon_fall'), iconRise: t('common.field_fx_kind.icon_rise'), iconBanner: t('common.field_fx_kind.icon_banner'),
} satisfies Record<FieldFxKind, string>;
// DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」节点那五个下拉的候选名。
// 与上面两张表同一口径：书写顺序就是工坊下拉的顺序，棋盘上那颗特效的 `data-fx-*` 也写这几个代码。
// 取值清单本身在 `shared/effectFlashes.ts`（那边是几何与档位的一份来源），这里只出中文名。
export const FLASH_KIND_LABELS = {
  burst: t('common.fx_kind.burst'), ring: t('common.fx_kind.ring'),
  rise: t('common.fx_kind.rise'), text: t('common.fx_kind.text'),
  // DEV-152：追加的六种（书写顺序＝下拉顺序＝EFFECT_FLASH_KINDS_BY_SCOPE.board）。
  doubleRing: t('common.fx_kind.double_ring'), tileGlow: t('common.fx_kind.tile_glow'),
  starRain: t('common.fx_kind.star_rain'), starBurst: t('common.fx_kind.star_burst'),
  vortex: t('common.fx_kind.vortex'), beam: t('common.fx_kind.beam'),
  // DEV-153：全屏八件（书写顺序＝下拉顺序＝EFFECT_FLASH_KINDS_BY_SCOPE.fullscreen）。
  screenFlash: t('common.fx_kind.screen_flash'), shockwave: t('common.fx_kind.shockwave'),
  sweep: t('common.fx_kind.sweep'), starStorm: t('common.fx_kind.star_storm'),
  edgeGlow: t('common.fx_kind.edge_glow'), vignette: t('common.fx_kind.vignette'),
  impactLines: t('common.fx_kind.impact_lines'), banner: t('common.fx_kind.banner'),
  // DEV-153：镜头四件（书写顺序＝下拉顺序＝EFFECT_FLASH_KINDS_BY_SCOPE.camera）。
  shake: t('common.fx_kind.shake'), punchIn: t('common.fx_kind.punch_in'),
  zoomOut: t('common.fx_kind.zoom_out'), panTo: t('common.fx_kind.pan_to'),
} satisfies Record<EffectFlashKind, string>;
/** DEV-153：「特效范围」那颗下拉的候选名（结构 A2：范围由种类派生，这颗下拉只是种类的分组读法）。 */
export const FLASH_SCOPE_LABELS = {
  board: t('common.fx_scope.board'), fullscreen: t('common.fx_scope.fullscreen'), camera: t('common.fx_scope.camera'),
} satisfies Record<EffectFlashScope, string>;
export const FLASH_POWER_LABELS = {
  small: t('common.fx_power.small'), normal: t('common.fx_power.normal'), large: t('common.fx_power.large'),
} satisfies Record<EffectFlashPower, string>;
export const FLASH_TONE_LABELS = {
  seat: t('common.fx_tone.seat'), gold: t('common.fx_tone.gold'), white: t('common.fx_tone.white'),
  // DEV-152：追加的四种配色。
  red: t('common.fx_tone.red'), blue: t('common.fx_tone.blue'), green: t('common.fx_tone.green'), purple: t('common.fx_tone.purple'),
} satisfies Record<EffectFlashTone, string>;
export const FLASH_ANCHOR_LABELS = {
  unit: t('common.fx_anchor.unit'), panel: t('common.fx_anchor.panel'), center: t('common.fx_anchor.center'),
} satisfies Record<EffectFlashAnchor, string>;
export const PASSIVE_TARGET_LABELS = {
  self: t('common.passive_target.self'), all: t('common.passive_target.all'), seat: t('common.passive_target.seat'),
} satisfies Record<'self' | 'all' | 'seat', string>;
export function passiveTargetLabel(target?: PassiveTarget) {
  return target?.kind === 'seat' ? t('common.passive_target.seat_numbered', { seat: target.seat }) : PASSIVE_TARGET_LABELS[target?.kind ?? 'self'];
}
