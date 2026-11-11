import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CardDefinition, PendingChoice } from '../shared/types';
import { CARD_ZONE_LABELS } from '../shared/labels';
import { HandCard } from './HandCard';
import { useInspectPress } from './useInspectPress';
import { t } from '../shared/text';

/**
 * FB-025：「玩家选择」的选项全部是卡片时使用的卡片专用弹窗。
 * 卡片可能来自手牌、牌堆顶、弃牌堆、陷阱或别的玩家的区域，因此不能要求从手牌栏挑；
 * 这里按选项里的卡片定义直接渲染卡面，长按卡面查看明细，选中后按「确认选择」提交。
 * FB-027：每个卡面下面标注这张卡的来源区域（引擎下发区域代码，文案在 `CARD_ZONE_LABELS`），
 * 玩家确认时才知道自己在挑卡组顶的那张还是别人手里的那张。
 */
export function CardChoice({ choice, cards, enabled, onInspect, onConfirm, onClose }: {
  choice: PendingChoice;
  cards: Record<string, CardDefinition>;
  enabled: boolean;
  onInspect: (card: CardDefinition) => void;
  onConfirm: (value: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const press = useInspectPress<HTMLButtonElement>();
  const [selected, setSelected] = useState<string>();
  useEffect(() => { setSelected(undefined); }, [choice.id]);
  // 挂载即弹出，卸载即收起；Esc / 「稍后再选」只关弹窗，操作坞里的「选择卡片」可以再开。
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    return () => { if (node.open) node.close(); };
  }, []);
  return <dialog className="card-choice" ref={dialog} aria-label={choice.label} aria-modal="true"
    onClose={onClose} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2>{choice.label}</h2><button type="button" className="icon-button" onClick={onClose} aria-label={t('room.ui.s233')}><X size={17} /></button></header>
    {/* 真人追加（不入库）：这里显示的是触发这次选择的作品描述（卡片 / 储备效果等的说明），
        作者没写描述就没有这段文字，不再放通用的操作说明。 */}
    {choice.description ? <p className="card-choice-hint">{choice.description}</p> : null}
    <div className="card-choice-cards">
      {choice.options.map(option => {
        const card = option.cardId ? cards[option.cardId] : undefined;
        // 来源只在下发时显示；隐藏信息（混乱）或旧客户端发的选项都没有这两个字段。
        const zone = option.cardZone ? CARD_ZONE_LABELS[option.cardZone] : undefined;
        const source = zone && <span className="card-choice-source">{t('roomx.5279', { p0: zone })}</span>;
        if (!card) return <div key={option.value} className="card-choice-item">
          <button type="button" className={`button ${selected === option.value ? 'primary' : 'secondary'}`}
            disabled={!enabled} onClick={() => setSelected(option.value)}>{option.label}</button>
          {source}
        </div>;
        return <div key={option.value} className="card-choice-item">
          <HandCard card={card} selected={selected === option.value}
            aria-pressed={selected === option.value} aria-disabled={!enabled} title={t('room.ui.s226')}
            {...press(() => onInspect(card))} onClick={() => { if (enabled) setSelected(option.value); }} />
          {source}
        </div>;
      })}
    </div>
    <footer className="card-choice-actions">
      <button type="button" className="button primary" disabled={!selected || !enabled}
        onClick={() => { if (selected) onConfirm(selected); }}>{t('room.ui.jsx.5')}</button>
    </footer>
  </dialog>;
}
