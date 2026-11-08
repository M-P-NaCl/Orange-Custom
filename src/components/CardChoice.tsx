import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CardDefinition, PendingChoice } from '../shared/types';
import { HandCard } from './HandCard';
import { useInspectPress } from './useInspectPress';

/**
 * FB-025：「玩家选择」的选项全部是卡片时使用的卡片专用弹窗。
 * 卡片可能来自手牌、牌堆顶、弃牌堆、陷阱或别的玩家的区域，因此不能要求从手牌栏挑；
 * 这里按选项里的卡片定义直接渲染卡面，长按卡面查看明细，选中后按「确认选择」提交。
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
    <header><h2>{choice.label}</h2><button type="button" className="icon-button" onClick={onClose} aria-label="稍后再选"><X size={17} /></button></header>
    <p className="card-choice-hint">点选一张卡片，长按卡面查看明细；选好后按「确认选择」提交。</p>
    <div className="card-choice-cards">
      {choice.options.map(option => {
        const card = option.cardId ? cards[option.cardId] : undefined;
        if (!card) return <button key={option.value} type="button" className={`button ${selected === option.value ? 'primary' : 'secondary'}`}
          disabled={!enabled} onClick={() => setSelected(option.value)}>{option.label}</button>;
        return <HandCard key={option.value} card={card} selected={selected === option.value}
          aria-pressed={selected === option.value} aria-disabled={!enabled} title="长按查看卡片明细"
          {...press(() => onInspect(card))} onClick={() => { if (enabled) setSelected(option.value); }} />;
      })}
    </div>
    <footer className="card-choice-actions">
      <button type="button" className="button primary" disabled={!selected || !enabled}
        onClick={() => { if (selected) onConfirm(selected); }}>确认选择</button>
    </footer>
  </dialog>;
}
