import { useEffect, useId, useState } from 'react';
import type { CardDefinition, Definition, PlayerView } from '../shared/types';
import { HandCard } from './HandCard';
import { ActiveCard } from './ActiveCard';
import { useInspectPress } from './useInspectPress';
import { t, tp } from '../shared/text';
import { HIDDEN_CARD_DEFINITION_ID } from '../shared/hiddenCard';
import { findActiveDefinition, activeDefsFor } from '../shared/active';

type HandMode = 'collapsed' | 'compact' | 'expanded';
// FB-025：只有这三类系统选择是「从手牌里挑」；「玩家选择」节点的卡片选项走卡片专用弹窗（CardChoice），
// 因为要选的卡片可能在牌堆顶 / 弃牌堆 / 陷阱 / 其它玩家的区域，不在手牌栏里。
const HAND_PICK_KINDS: readonly string[] = ['standby', 'battleCard', 'discard'];
// FB-073（真人 2026-11-13 21:55）：混乱期间目录里查不到这张卡，就用这张占位卡面顶上；
// 它的 id 就是引擎遮手牌用的那个保留 ID，`HandCard` 认这个 ID 把「类型 · 等级 · 费用」整行去掉。
const hiddenCard: CardDefinition = {
  id: HIDDEN_CARD_DEFINITION_ID, kind: 'card', name: t('room.ui.s219'), description: t('room.ui.s220'),
  author: '', revision: 1, cardType: 'boost', cost: 0, level: 1, maxCopies: 1, hyper: false, scripts: [],
};

export function GameHand({ game, enabled, selectedCard, onSelect, onInspect, compact }: {
  game: PlayerView; enabled: boolean; selectedCard?: string;
  onSelect: (uid: string) => void; onInspect: (definition: Definition) => void;
  compact?: boolean;
}) {
  const me = game.players.find(player => player.id === game.you)!;
  const choice = game.pending;
  // FB-138：随从替战时 pending 的 actor 是随从实例 ID，主人仍是这份手牌栏的操作者。
  const own = !!choice && (choice.actor === me.id || choice.actor === me.follower?.id);
  const handPick = !!own && !!choice && HAND_PICK_KINDS.includes(choice.kind);
  const needsHand = !!handPick && !!choice && choice.options.some(option => me.hand.some(card => card.uid === option.value));
  const [mode, setMode] = useState<HandMode>('compact');
  const cardsId = useId();
  const press = useInspectPress<HTMLButtonElement>();
  useEffect(() => {
    if (needsHand) setMode(previous => previous === 'collapsed' ? 'compact' : previous);
  }, [choice?.id, needsHand]);
  // DEV-280：精简模式没有「收起」档；切进精简时若还收着，自动展开。
  useEffect(() => {
    if (compact) setMode(previous => previous === 'collapsed' ? 'expanded' : previous);
  }, [compact]);

  return <section className={`hand-section hand-${mode}`} aria-label={t('room.ui.s221')}>
    <div className="hand-heading"><h3>{t('room.ui.jsx.15')}<span>{t('room.ui.jsxp.2', { p0: tp(me.handCount), p1: tp(me.handKeep) })}</span></h3>
      <div className="hand-actions" role="group" aria-label={t('room.ui.s222')}>
        {([['collapsed', t('room.ui.s223')], ['compact', t('room.ui.s224')], ['expanded', t('room.ui.s225')]] as const)
          .filter(([value]) => !(compact && value === 'collapsed'))
          .map(([value, label]) =>
          <button key={value} type="button" className="button secondary" aria-pressed={mode === value}
            aria-controls={cardsId} onClick={() => setMode(value)}>{label}</button>)}
      </div>
    </div>
    {own && choice.kind === 'discard' && <p className="hand-hint">{t('room.ui.jsx.16')}</p>}
    <div id={cardsId} className="hand-cards" hidden={mode === 'collapsed'}>
      {/* DEV-244：主动效果与手牌放在同一行、优先排在前面（不再单开一栏）。 */}
      {me.actives?.map(inst => {
        const def = findActiveDefinition(game.catalog, inst.definitionId);
        if (!def) return null;
        const usable = !!handPick && choice!.options.some(o => o.value === `active:${inst.id}`);
        // DEV-247：这颗也走长按／右键开明细那条通道（与手牌卡同一份 press）——点选照旧是点选，
        // 长按只开明细、吞掉那一下点击。明细里是它的定义（种类／LV／费用／次数／冷却＋说明与效果节点）。
        return <ActiveCard key={inst.id} def={def} inst={inst} selected={selectedCard === `active:${inst.id}`}
          className={usable ? 'usable' : ''} aria-disabled={!usable || !enabled} title={t('room.ui.title_active_inspect')}
          onClick={() => { if (usable && enabled) onSelect(`active:${inst.id}`); }}
          {...press(() => onInspect(def))} />;
      })}
      {me.hand.map(item => {
        const known = game.catalog.cards[item.definitionId];
        // FB-056：卡面上的费用数字、以及「这张卡被谁限制、现在不能用」都由引擎随视图下发
        // （cardCosts / cardBlocked），界面只负责显示，不重复一遍规则。
        // 动态费用（真人 2026-11-19）：这一份多带两条标记——`dynamic` 说这个数是这张卡自己的计算子图
        // 现算的，`adjusted` 说它另外被常驻的「使用费用修正」改过。悬停说明因此分三句，界面仍然只搬数字。
        const priced = known ? me.cardCosts?.[item.definitionId] : undefined;
        const blockedBy = known ? me.cardBlocked?.[item.definitionId] : undefined;
        const card = known ? priced ? { ...known, cost: priced.cost } : known : hiddenCard;
        const usable = !!handPick && choice!.options.some(option => option.value === item.uid);
        return <HandCard key={item.uid} card={card} selected={selectedCard === item.uid}
          // DEV-243（B1）：完整卡面（展开档）才单开这块主动效果一览——紧凑档那张太窄，与风味文本／注音／标签同一档口径。
          actives={mode === 'expanded' ? activeDefsFor(game.catalog, card) : undefined}
          // DEV-247：那一块里每一行长按（右键同一档）打开这颗主动效果的明细——行嵌在整张卡面
          // 这颗长按载体里，press 走 stopPropagation 档，卡面那层不会跟着一起开（见 ActiveFaceBlock）。
          onInspectActive={onInspect}
          // 引擎这一刻算出来的费用：动态卡必须用它，卡面才不会在一局里退回那格静态数字。
          resolvedCost={priced?.cost}
          // FB-147：这份卡片实例是被生成的——卡面最外层边框改虚线（只改边框，透明度与插图照旧）。
          generated={item.generated}
          showFlavor={mode === 'expanded'}
          // 注音、风味文本与卡图下方的标签同一档：只有「展开」这份是完整卡面，紧凑档那张是缩略卡面。
          showRuby={mode === 'expanded'}
          showTags={mode === 'expanded'}
          marker={known && typeof item.memory?.__marker === 'string' && item.memory.__marker ? item.memory.__marker : undefined}
          className={`${usable ? 'usable' : ''}${blockedBy ? ' restricted' : ''}`.trim()} aria-disabled={!usable || !enabled}
          aria-pressed={!!handPick && ['standby', 'battleCard'].includes(choice!.kind) && usable ? selectedCard === item.uid : undefined}
          title={known ? blockedBy ? t('room.ui.title_card_blocked', { source: blockedBy })
            : priced?.dynamic ? priced.adjusted
              ? t('room.ui.title_cost_dynamic_adjusted', { cost: String(priced.cost), source: priced.from })
              : t('room.ui.title_cost_dynamic', { cost: String(priced.cost) })
            : priced ? t('room.ui.title_cost_adjusted', { cost: String(priced.cost), base: String(known.cost), source: priced.from }) : t('room.ui.s226') : undefined}
          {...press(known ? () => onInspect(card) : undefined)}
          onClick={() => { if (usable && enabled) onSelect(item.uid); }} />;
      })}
      {!me.hand.length && !me.actives?.length && <div className="empty-hand">{t('room.ui.jsx.17')}</div>}
    </div>
  </section>;
}
