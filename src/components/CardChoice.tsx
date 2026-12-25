import { useEffect, useRef, useState } from 'react';
import { CardText } from './CardText';
import { X } from 'lucide-react';
import type { Catalog, CardDefinition, Definition, PendingChoice } from '../shared/types';
import { CHOICE_SKIP_VALUE } from '../shared/types';
import { CARD_ZONE_LABELS } from '../shared/labels';
import { activeDefsFor } from '../shared/active';
import { HandCard } from './HandCard';
import { useInspectPress } from './useInspectPress';
import { t } from '../shared/text';

/**
 * FB-025：「玩家选择」的选项全部是卡片时使用的卡片专用弹窗。
 * 卡片可能来自手牌、牌堆顶、弃牌堆、陷阱或别的玩家的区域，因此不能要求从手牌栏挑；
 * 这里按选项里的卡片定义直接渲染卡面，长按卡面查看明细，选中后按「确认选择」提交。
 * FB-027：每个卡面下面标注这张卡的来源区域（引擎下发区域代码，文案在 `CARD_ZONE_LABELS`），
 * 玩家确认时才知道自己在挑卡组顶的那张还是别人手里的那张。
 * DEV-211（真人 2026-12-16）：卡面与手牌「展开」档同一份完整卡面——卡图正下方那颗标签列
 * （`showTags`）在这里也排上；注音与风味文本照旧不进弹窗（口径见 CardTags）。
 */
/**
 * FB-057：`peek` 是「只能看」那一份窗口——公开列表里不是选择者的那些席位（以及没指定选择者时的全员）
 * 看到的同样是这份列表与卡面，长按照样能开明细，但点卡面不会选中、也没有「确认选择」，
 * 而且它**不是模态**：观众席位自己正在走回合时不会被它挡住操作（真人 2026-11-12 05:1x 第四条）。
 * 选择者提交后 pending 消失，这份窗口自然收起；期间想关掉可以按「知道了」。
 */
/**
 * FB-149：多选版（「玩家选择（多选）」／「公开列表（多选）」）——传了 `multi` 就改为**切换式**多选：
 * 点卡面／按钮把该项加入或移出已选组，页面上那行「已选 N 项，需选 M–K 项」实时跟着走；
 * 「确认选择」只在个数落进 [下限, 上限] 时点得动；下限为 0 时另给一枚「不选择」（空结果）。
 * 多选统一走这份弹窗（选项不是卡片也走，按钮档同款切换），不再用操作坞右下角那个小窗口。
 */
export function CardChoice({ choice, cards, catalog, enabled, onInspect, onConfirm, onClose, onSkip, peek, watchHint, displayOnly, multi }: {
  choice: PendingChoice;
  cards: Record<string, CardDefinition>;
  /** DEV-243（B1）：解析选项卡面上附加的主动效果用；不传就不显示那一块。 */
  catalog?: Catalog;
  enabled: boolean;
  onInspect: (definition: Definition) => void;
  /** 单选提交选中那一项；多选提交整组已选（空数组＝「不选择」）。 */
  onConfirm: (values: string[]) => void;
  onClose: () => void;
  /** 「玩家选择」设为「可选」、或多选下限为 0 时给出一枚「不选择」。 */
  onSkip?: () => void;
  peek?: boolean;
  /** FB-057：只能看那份窗口顶上那句说明（「只有 X 能选」/「没人需要选，看完就行」），由调用方拼好下发。 */
  watchHint?: string;
  /** 「展示列表」：只展示不挑选——卡面点不动、也没有「确认选择」，只留一枚「确认」提交跳过哨兵。 */
  displayOnly?: boolean;
  /** FB-149：多选（夹好后的下限 / 上限）。给了它，点选改为切换、并显示个数提示。 */
  multi?: { min: number; max: number };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const press = useInspectPress<HTMLButtonElement>();
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => { setSelected([]); }, [choice.id]);
  // 挂载即弹出，卸载即收起；Esc / 「稍后再选」只关弹窗，操作坞里的「选择卡片」可以再开。
  useEffect(() => {
    if (peek) return;   // 只能看的那一份不走 showModal，免得模态层挡住观众自己的操作。
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    return () => { if (node.open) node.close(); };
  }, [peek]);
  const isSelected = (value: string) => selected.includes(value);
  // 单选照旧「点一下就选中那一项」；多选是切换（再点一次移出）。只能看 / 展示 / 没轮到都不响应。
  const toggle = (value: string) => {
    if (peek || displayOnly || !enabled) return;
    setSelected(current => multi
      ? current.includes(value) ? current.filter(item => item !== value) : [...current, value]
      : [value]);
  };
  const canConfirm = multi ? enabled && selected.length >= multi.min && selected.length <= multi.max : enabled && selected.length > 0;
  return <dialog className={`card-choice ${peek ? 'is-peek' : ''}`} ref={dialog} aria-label={choice.label} aria-modal={peek ? undefined : 'true'}
    open={peek || undefined}
    onClose={onClose} onCancel={event => { if (!peek) { event.preventDefault(); onClose(); } }}>
    <header><h2>{choice.label}</h2><button type="button" className="icon-button" onClick={onClose} aria-label={peek ? t('room.ui.close_public_list') : t('room.ui.s233')}><X size={17} /></button></header>
    {peek && watchHint && <p className="card-choice-peek-hint">{watchHint}</p>}
    {/* 真人追加（不入库）：这里显示的是触发这次选择的作品描述（卡片 / 储备效果等的说明），
        作者没写描述就没有这段文字，不再放通用的操作说明。 */}
    {choice.description ? <p className="card-choice-hint"><CardText text={choice.description} /></p> : null}
    {/* FB-149：多选那行个数提示——「已选几项、需要选几项」，随点选实时走（只能看 / 展示那两份没有）。 */}
    {multi && !peek && !displayOnly ? <p className="card-choice-count-hint" role="status">{t('room.ui.multi_choice_count', { count: selected.length, min: multi.min, max: multi.max })}</p> : null}
    <div className="card-choice-cards">
      {choice.options.map(option => {
        const card = option.cardId ? cards[option.cardId] : undefined;
        // 来源只在下发时显示；隐藏信息（混乱）或旧客户端发的选项都没有这两个字段。
        const zone = option.cardZone ? CARD_ZONE_LABELS[option.cardZone] : undefined;
        const source = zone && <span className="card-choice-source">{t('roomx.5279', { p0: zone })}</span>;
        if (!card) return <div key={option.value} className="card-choice-item">
          <button type="button" className={`button ${isSelected(option.value) ? 'primary' : 'secondary'}`}
            aria-pressed={peek || displayOnly ? undefined : isSelected(option.value)}
            disabled={!enabled || displayOnly} onClick={() => toggle(option.value)}>{option.label}</button>
          {source}
        </div>;
        return <div key={option.value} className="card-choice-item">
          <HandCard card={card} selected={isSelected(option.value)} showTags
            actives={catalog ? activeDefsFor(catalog, card) : undefined}
            // DEV-247：卡面那块主动效果一览的每一行长按（右键同一档）打开它的明细——行嵌在整张卡面
            // 这颗长按载体里，press 走 stopPropagation 档，卡面那层不会跟着一起开（见 ActiveFaceBlock）。
            onInspectActive={onInspect}
            aria-pressed={peek || displayOnly ? undefined : isSelected(option.value)}
            // FB-057：只能看那份不给 aria-disabled——它不是「 disabled 的选项」而是一份说明过的展示，
            // 挂了 aria-disabled 会让整张卡变成点不动（长按明细也就跟着点不到了）。「展示列表」同理。
            aria-disabled={peek || displayOnly ? undefined : !enabled} title={t('room.ui.s226')}
            {...press(() => onInspect(card))} onClick={() => toggle(option.value)} />
          {source}
        </div>;
      })}
    </div>
    <footer className="card-choice-actions">
      {peek
        // 只能看的那一份没有「确认选择」，只留「知道了」；选择者提交后这份窗口也会自己收掉。
        ? <button type="button" className="button secondary" onClick={onClose}>{t('room.ui.button_got_it')}</button>
        : displayOnly
          // 「展示列表」：没有「确认选择」也没有「不选择」，只留一枚「确认」——提交跳过哨兵，引擎据此继续。
          ? <button type="button" className="button primary" disabled={!enabled} onClick={() => onConfirm([CHOICE_SKIP_VALUE])}>{t('room.ui.choice_confirm')}</button>
          : <><button type="button" className="button primary" disabled={!canConfirm}
            onClick={() => { if (canConfirm) onConfirm(selected); }}>{t('room.ui.jsx.5')}</button>
            {/* 「可选」的玩家选择、或下限为 0 的多选：不挑任何项也能完成这次选择。 */}
            {onSkip && <button type="button" className="button secondary choice-skip" disabled={!enabled} onClick={onSkip}>{t('room.ui.choice_skip')}</button>}</>}
    </footer>
  </dialog>;
}
