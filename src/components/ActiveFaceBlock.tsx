import type { ActiveDefinition } from '../shared/types';
import { t } from '../shared/text';

/**
 * DEV-243（B1）：卡面（手牌卡 / 角色卡）说明之后单开的一块——这件作品附加的独立主动效果一览。
 * 每颗一行：图标 + 名 + 类型徽章 + ✦费用·LV + 次数上限 + 冷却配置；左边框色认挂载来源
 * （角色橙黄 / 礼物粉，与对局里那颗 ActiveCard 同一套口径）。明细弹窗那侧另走 ContentDetails 的 A3 一节，
 * 不走这里（那边带跳转链接与行内摘要）。
 */
export function ActiveFaceBlock({ actives, source }: { actives: ActiveDefinition[]; source: 'character' | 'gift' }) {
  if (!actives.length) return null;
  return <span className="active-face-block">
    {actives.map(def => <span key={def.id} className="active-face-item" data-source={source}>
      <span className="active-face-icon" aria-hidden="true">{def.icon ?? '✦'}</span>
      <span className="active-face-name">{def.name}</span>
      <span className={`af-badge ${def.activeType === 'battle' ? 'battle' : 'normal'}`}>{def.activeType === 'battle' ? t('active.battle') : t('active.normal')}</span>
      <span className="af-cost">✦{def.cost} · LV.{def.level}</span>
      <span className="af-uses">{def.maxUses === 'infinite' ? '∞' : def.maxUses}次</span>
      <span className="af-cd">⏳ {def.cooldownAmount === 'infinite' ? '∞' : def.cooldownAmount} {def.cooldownUnit === 'round' ? t('active.round') : t('active.turn')}</span>
    </span>)}
  </span>;
}
