import type { ActiveDefinition } from '../shared/types';
import { t } from '../shared/text';
import { useInspectPress } from './useInspectPress';

/**
 * DEV-243（B1）：卡面（手牌卡 / 角色卡）说明之后单开的一块——这件作品附加的独立主动效果一览。
 * 每颗一行：图标 + 名 + 类型徽章 + ✦费用·LV + 次数上限 + 冷却配置；左边框色认挂载来源
 * （角色橙黄 / 礼物粉，与对局里那颗 ActiveCard 同一套口径）。明细弹窗那侧另走 ContentDetails 的 A3 一节，
 * 不走这里（那边带跳转链接与行内摘要）。
 *
 * DEV-247（真人 2026-12-25）：每一行也支持长按（右键／键盘 ContextMenu 同一档）打开这颗的明细——
 * `onInspect` 由调用方送（手牌栏、等待室角色卡那几处）；不送就仍是纯展示。这些行嵌在卡面那颗
 * 长按载体（HandCard／CharacterCard 的按钮）里，所以走 `useInspectPress` 的 stopPropagation 档：
 * 指针按下与右键都拦住冒泡，卡面那层的定时器／明细不会跟着一颗行一起开。
 */
export function ActiveFaceBlock({ actives, source, onInspect }: { actives: ActiveDefinition[]; source: 'character' | 'gift'; onInspect?: (def: ActiveDefinition) => void }) {
  const press = useInspectPress<HTMLSpanElement>({ stopPropagation: true });
  if (!actives.length) return null;
  return <span className="active-face-block">
    {actives.map(def => <span key={def.id} className="active-face-item" data-source={source}
      title={onInspect ? t('room.ui.title_active_inspect') : undefined}
      {...press(onInspect ? () => onInspect(def) : undefined)}>
      <span className="active-face-icon" aria-hidden="true">{def.icon ?? '✦'}</span>
      <span className="active-face-name">{def.name}</span>
      <span className={`af-badge ${def.activeType === 'battle' ? 'battle' : 'normal'}`}>{def.activeType === 'battle' ? t('active.battle') : t('active.normal')}</span>
      <span className="af-cost">✦{def.cost} · LV.{def.level}</span>
      <span className="af-uses">{def.maxUses === 'infinite' ? '∞' : def.maxUses}次</span>
      <span className="af-cd">⏳ {def.cooldownAmount === 'infinite' ? '∞' : def.cooldownAmount} {def.cooldownUnit === 'round' ? t('active.round') : t('active.turn')}</span>
    </span>)}
  </span>;
}
