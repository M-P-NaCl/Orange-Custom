import type { NodeDefinition } from './types';
import { t } from '../text';

// Shared by the inspector and guide; folders never affect saved node identifiers.
const descriptions: Record<string, string> = {
  entry: t('node.help.descriptions_entry'),
  return: t('node.help.descriptions_return'),
  if: t('node.help.descriptions_if'),
  repeat: t('node.help.descriptions_repeat'),
  while: t('node.help.descriptions_while'),
  forEach: t('node.help.descriptions_for_each'),
  literal: t('node.help.descriptions_literal'),
  context: t('node.help.descriptions_context'),
  property: t('node.help.descriptions_property'),
  lookup: t('node.help.descriptions_lookup'),
  cast: t('node.help.descriptions_cast'),
  // FB-138（真人 2026-12-14）：「随从」四颗节点。措辞照同一条教训压到最短——这份目录要整份塞进 AI 提示词，有体积上限。
  getFollower: t('node.help.desc_get_follower'),
  'action:grantFollower': t('node.help.desc_grant_follower'),
  'action:swapFollower': t('node.help.desc_swap_follower'),
  'action:loseFollower': t('node.help.desc_lose_follower'),
  exists: t('node.help.descriptions_exists'),
  coalesce: t('node.help.descriptions_coalesce'),
  binary: t('node.help.descriptions_binary'),
  not: t('node.help.descriptions_not'),
  capture: t('node.help.descriptions_capture'),
  random: t('node.help.descriptions_random'),
  rollDie: t('node.help.descriptions_roll_die'),
  choose: t('node.help.descriptions_choose'),
  // FB-149：「玩家选择（多选）」——返回值是列表，下限 / 上限决定挑几项；下限 0＝可以不选（替代旧「可选」）。
  chooseMany: t('node.help.desc_choose_many'),
  // FB-057：「公开列表」——列表全员可见、由指定的那个人选；不接选择者就是纯展示。
  choosePublic: t('node.help.desc_choose_public'),
  // FB-149：「公开列表（多选）」——同上那档的多选版。
  choosePublicMany: t('node.help.desc_choose_public_many'),
  // 「展示列表」（真人 2026-12-12）：只给指定玩家看、只确认不挑选。措辞同样压到最短。
  displayList: t('node.help.desc_display_list'),
  record: t('node.help.descriptions_record'),
  field: t('node.help.descriptions_field'),
  updateField: t('node.help.descriptions_update_field'),
  list: t('node.help.descriptions_list'),
  collection: t('node.help.descriptions_collection'),
  call: t('node.help.descriptions_call'),
  reroute: t('node.help.descriptions_reroute'),
  comment: t('node.help.descriptions_comment'),
  'action:damage': t('node.help.descriptions_'),
  'action:heal': t('node.help.descriptions_.2'),
  'action:change': t('node.help.descriptions_.3'),
  'action:draw': t('node.help.descriptions_.4'),
  'action:discard': t('node.help.descriptions_.5'),
  'action:giveCard': t('node.help.descriptions_.6'),
  'action:transferCard': t('node.help.descriptions_.7'),
  'action:discardCard': t('node.help.descriptions_.8'),
  'action:move': t('node.help.descriptions_.9'),
  'action:battle': t('node.help.descriptions_.10'),
  'action:knockOut': t('node.help.descriptions_.11'),
  'action:revive': t('node.help.descriptions_.12'),
  'action:panel': t('node.help.descriptions_.13'),
  'action:grantReserve': t('node.help.descriptions_.14'),
  'action:endReserve': t('node.help.descriptions_.15'),
  'action:consumeReserve': t('node.help.descriptions_.16'),
  'action:endReserveInstance': t('node.help.descriptions_.17'),
  'action:consumeReserveInstance': t('node.help.descriptions_.18'),
  'action:passiveModifier': t('node.help.descriptions_.19'),
  // FB-056：两条「使用卡片」常驻节点。措辞按 FB-024 的教训压到最短——这份目录要整份塞进 AI 提示词，有体积上限。
  'action:restrictCardUse': t('node.help.desc_restrict_card_use'),
  'action:adjustCardCost': t('node.help.desc_adjust_card_cost'),
  // FB-058：常驻「属性固定」——只在常驻图里把一项属性钉死，结算排在属性修正之后。
  'action:fixStat': t('node.help.desc_fix_stat'),
  // FB-131（真人 2026-12-05）：常驻「伤害调整」——调造成 / 受到的伤害，合并顺序与上下限见 shared/damageRules.ts。
  'action:adjustDamage': t('node.help.desc_adjust_damage'),
  'action:log': t('node.help.descriptions_.20'),
  // FB-032：纯演出节点。措辞保持短句——AI 生成文档的目录要装进提示词，有体积上限。
  'action:playMusic': t('music.action_help'),
  // DEV-141（真人 2026-11-30 的 FB-121）：「展示特效」——一次性纯展示节点。措辞同样压到最短
  // （这份目录整份塞进 AI 提示词，有体积上限），落点与那三条退让写在 shared/effectFlashes.ts。
  'action:showEffect': t('node.help.desc_show_effect'),
  // DEV-228（真人 2026-12-21）：「自定义特效」——CSS＋SVG＋受限 JS 三段代码精细设计的特效节点。
  // 措辞同样压到最短（AI 目录整份塞进提示词，有体积上限），契约细节在 shared/customEffectRuntime.ts。
  'action:customEffect': t('node.help.desc_custom_effect'),
  'action:notice': t('node.help.descriptions_.21'),
  // FB-066（真人 11-13 01:19）：泛用的限时属性调整（内部走引擎自带的储备，见 shared/statTuning.ts）。
  'action:adjustStatTimed': t('node.help.descriptions_adjust_stat_timed'),
  // DEV-73（真人 11-19）：两条「中止当前流程」的节点。都不当场生效，正在处理的效果先结算完。
  'action:endBattle': t('node.help.desc_end_battle'),
  'action:endTurn': t('node.help.desc_end_turn'),
  'action:extraTurn': t('node.help.desc_extra_turn'),
  // FB-143（真人 2026-12-16）：「清除场地」——废弃当前展开的场地。
  'action:clearField': t('node.help.desc_clear_field'),
  // DEV-295（真人 2026-12-31）：「目标检测/升级」——让指定玩家进行一次 Norma 检测，与停在家园格那次一样。
  'action:normaCheck': t('node.help.desc_norma_check'),
};
export function enrichNodeDefinition(spec: NodeDefinition): void {
  spec.description = descriptions[spec.type] ?? spec.description;
}
