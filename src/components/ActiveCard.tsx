import type { ComponentPropsWithoutRef } from 'react';
import type { ActiveDefinition, ActiveInstance } from '../shared/types';
import { t } from '../shared/text';
// DEV-248（真人 2026-12-25）：卡面说明走 CardText——作品说明里的引用链接（[名](card:id) 那六档）
// 与注释（[名](note:…)）照手牌卡／角色卡卡面同一档渲染成下划线标签；原先裸印 description，
// 明文引用格式（`(note:`／`(card:` 那截）会直接漏在卡面上。
import { CardText } from './CardText';

export function ActiveCard({ def, inst, selected, className, ...props }: ComponentPropsWithoutRef<'button'> & {
  def: ActiveDefinition; inst: ActiveInstance; selected?: boolean;
}) {
  const max = def.maxUses;
  const usesText = inst.usesInfinite ? '∞' : `${inst.uses}/${max === 'infinite' ? '∞' : max}`;
  const full = max !== 'infinite' && !inst.usesInfinite && inst.uses >= max;
  // DEV-241：次数用尽或节点设成不可用——照 B4 版式在第三行补一枚「不可用」（与展示页一致）。
  const exhausted = !inst.usable || (!inst.usesInfinite && inst.uses <= 0);
  const source = inst.source.kind === 'character' ? 'character' : 'gift';
  return <button type="button" data-source={source}
    className={`active-card ${className ?? ''} ${selected ? 'selected' : ''}`} {...props}>
    <span className="active-row1"><span className="active-icon" aria-hidden="true">{def.icon ?? '✦'}</span>{def.name}
      <span className={`badge ${def.activeType === 'battle' ? 'battle' : 'normal'}`}>{def.activeType === 'battle' ? t('active.battle') : t('active.normal')}</span></span>
    <span className="active-row2"><span className="cost">✦ {def.cost} · LV.{def.level}</span></span>
    <span className="active-row3"><span className="uses-num">{usesText}</span>
      {!full && <span className="cd">⏳ {def.cooldownAmount === 'infinite' ? '∞' : inst.cooldownRemaining} {def.cooldownUnit === 'round' ? t('active.round') : t('active.turn')}</span>}
      {exhausted && <span className="unusable">{t('active.unusable')}</span>}</span>
    <span className="active-desc"><CardText text={def.description} /></span>
  </button>;
}
