import { ArrowLeft, ArrowRight, Copy, Crown, Flag, Heart, Shield, Sparkles, Star, Swords, Trash2, Wind } from 'lucide-react';
import { t, tp } from '../shared/text';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { displayValue, asNumber } from '../shared/effectValues';
import { useInspectPress } from './useInspectPress';
import type { GameEvent, PlayerView } from '../shared/types';
import { SEAT_COLORS } from '../shared/labels';
import { PresentationDice } from './PresentationDice';
import { CardArt } from './CardArt';
// FB-109（真人 2026-11-25 01:21）：出卡那块卡面四周的背景也按种类上色（比卡图再浅一档）。
import { cardHueStyle } from '../shared/cardTypePalette';
import { presentationBattleSides, PRESENTATION_ENTER_MS, PRESENTATION_EXIT_MS, isBannerCue } from './presentationQueue';
import type { BannerCue } from './useGamePresentation';

// 横幅栈直接挂在 `.board-stage` 下（Play 渲染），`top:8px` 才是棋盘顶——
// 挂在 `.game-presentation`（第 2 行）里时，首行镜头区约 90px 永远把「贴顶」顶回去。
export function BannerStack({ game, banners = [] }: { game: PlayerView; banners?: BannerCue[] }) {
  const bannerEls = useRef(new Map<number, HTMLDivElement>());
  const bannerTops = useRef(new Map<number, number>());
  useLayoutEffect(() => {
    for (const banner of banners) {
      const el = bannerEls.current.get(banner.seq);
      if (!el) continue;
      const top = el.getBoundingClientRect().top;
      const oldTop = bannerTops.current.get(banner.seq);
      if (oldTop !== undefined && oldTop !== top) el.animate([{ transform: `translateY(${oldTop - top}px)` }, { transform: 'translateY(0)' }], { duration: 240, easing: 'ease-out' });
      bannerTops.current.set(banner.seq, top);
    }
    for (const seq of [...bannerTops.current.keys()]) if (!banners.some(banner => banner.seq === seq)) bannerTops.current.delete(seq);
  }, [banners]);
  const unit = (id: string) => game.players.find(p => p.id === id) ?? game.npcs.find(p => p.id === id) ?? game.players.find(p => p.follower?.id === id)?.follower;
  const name = (id: string) => { if (id === '__global') return t('global.owner'); const p = unit(id); return p && ('name' in p ? p.name : game.catalog.characters[p.characterId]?.name) || t('room.ui.value_0'); };
  const bannerContent = (event: GameEvent) => {
    const d = event.presentation!;
    switch (d.type) {
      case 'resource': return { Icon: d.resource === 'hp' ? Heart : Star, title: `${name(d.actor)} · ${d.delta > 0 ? '+' : ''}${d.delta} ${d.resource === 'hp' ? 'HP' : t('room.ui.value_5')}`, source: d.source };
      case 'draw': return { Icon: Copy, title: t('room.ui.jsxp.4', { p0: tp(name(d.actor)), p1: tp(d.count) }), source: d.source };
      case 'discard': return { Icon: Trash2, title: t('room.ui.jsxp.5', { p0: tp(name(d.actor)), p1: tp(d.count) }), source: d.source };
      case 'cardTransfer': return { Icon: ArrowRight, title: t('room.ui.card_transfer_cue', { p0: tp(name(d.actor)), p1: tp(name(d.from)) }), source: d.source };
      case 'cardGenerated': return { Icon: Sparkles, title: t('room.ui.card_generate_cue', { p0: tp(d.count) }), source: d.source };
      case 'reserve': return { Icon: Flag, title: t('room.ui.jsxp.6', { p0: tp(name(d.actor)), p1: tp(d.name), p2: tp(d.action === 'gain' ? d.amount ? t('roomx.5292', { p0: d.amount }) : t('roomx.5291') : d.action === 'consume' ? d.amount ? t('roomx.5294', { p0: d.amount, p1: d.detail ?? t('room.ui.s195') }) : t('roomx.5293') : d.action === 'expire' ? t('room.ui.s196') : t('room.ui.s197')) }), source: d.source };
      case 'fieldEvent': return { Icon: Wind, title: d.text, source: d.source };
      case 'activeUse': return { Icon: Sparkles, title: t('active.use_cue', { actor: name(d.actor), name: d.name }), source: d.source };
      default: return { Icon: Swords, title: event.text, source: undefined };
    }
  };
  return banners.length > 0 && <div className="presentation-banner-stack" aria-live="polite">{banners.map(banner => { const content = bannerContent(banner.event); const Icon = content.Icon; return <div key={banner.seq} ref={el => { if (el) bannerEls.current.set(banner.seq, el); else bannerEls.current.delete(banner.seq); }} className={`presentation-banner presentation-banner--${banner.event.presentation?.type}${banner.exiting ? ' is-exiting' : ''}${banner.event.presentation?.type === 'resource' && banner.event.presentation.delta <= 0 ? ' resource-loss' : banner.event.presentation?.type === 'resource' ? ' resource-gain' : ''}`} role="status" data-seq={banner.seq}><span className="presentation-banner-icon"><Icon size={16} /></span><span className="presentation-banner-main"><strong className="presentation-banner-title">{content.title}</strong>{content.source && <small className="presentation-banner-source">{content.source}</small>}<span className="presentation-banner-bar"><i /></span></span></div>; })}</div>;
}

export function GamePresentation({ game, cue, reduced, onFinish, exiting = false, waitingForRoll = false, rolling = false, onRoll, onExitComplete, battleWindow, battleActions, battleVisibility, onInspectCharacter }: {
  battleVisibility?: { collapsed: boolean; toggle: () => void };
  battleActions?: ReactNode;
  onInspectCharacter?: (characterId: string) => void;
  battleWindow?: { id: string; attacker: string; defender: string };
  game: PlayerView; exiting?: boolean; cue?: GameEvent; reduced: boolean; waitingForRoll?: boolean; rolling?: boolean; onRoll: () => void; onExitComplete: (seq: number) => void; onFinish?: () => void;
}) {
  const data = cue?.presentation;
  const type = data?.type ?? 'legacy';
  const isolatedKO = data?.type === 'ko';
  // DEV-289：「0 点伤害」按伤害一侧处理——delta 0（落在 0 上的那笔）与负数一样走 resource-loss／战斗窗口伤害，
  // 不归到治疗（gain）；治疗与星星增量照旧是 delta > 0。
  const bannerCue = !!cue && isBannerCue(cue) && !(data?.type === 'resource' && data.resource === 'hp' && data.delta <= 0 && battleWindow);
  const damage = !waitingForRoll && !rolling && data && 'damage' in data ? data.damage
    : data?.type === 'resource' && data.resource === 'hp' && data.delta <= 0 && battleWindow ? { target: data.actor, amount: -data.delta } : undefined;
  const press = useInspectPress<HTMLButtonElement>();
  // FB-138：随从替战的那几场，参战方是随从实例——第三种单位同样查得到（生命 / 实时属性都随视图下发）。
  const unit = (id: string) => game.players.find(p => p.id === id) ?? game.npcs.find(p => p.id === id) ?? game.players.find(p => p.follower?.id === id)?.follower;
  const name = (id: string) => { if (id === '__global') return t('global.owner'); const p = unit(id); return p && ('name' in p ? p.name : game.catalog.characters[p.characterId]?.name) || t('room.ui.value_0'); };
  const portrait = (id: string, side?: 'left' | 'right') => {
    const p = unit(id); const character = p && game.catalog.characters[p.characterId];
    // 战斗窗口显示的是当前属性，不是卡面原始数值：数值由服务端随视图下发，旧演出快照缺省时才退回卡面数值。
    const live = p?.combat ?? (character ? { maxHp: character.hp, atk: character.atk, def: character.def, evd: character.evd, rec: character.rec } : undefined);
    return <div key={id} data-unit={id} data-side={side} className={`cue-participant ${side && data?.actor === id ? 'is-acting' : ''}`} style={{ '--seat-color': p && 'seat' in p ? SEAT_COLORS[p.seat] : '#a76554' } as React.CSSProperties}>
      <button type="button" className="cue-character" aria-label={name(id)} disabled={!character || !onInspectCharacter}
        {...press(character && onInspectCharacter ? () => onInspectCharacter(character.id) : undefined)}
        onClick={() => { if (character) onInspectCharacter?.(character.id); }}>
        {side && character ? <><span className="battle-card-seat">{side === 'left' ? t('room.ui.value_1') : t('room.ui.value_2')} · {name(id)}</span><span className="battle-character"><CardArt item={character} /><strong>{character.name}</strong><span className="battle-live-hp">HP {p ? displayValue(p.hp) : '—'} / {live?.maxHp ?? '—'}</span><span className="battle-character-stats"><i>ATK {displayValue(live?.atk ?? character.atk)}</i><i>DEF {displayValue(live?.def ?? character.def)}</i><i>EVD {displayValue(live?.evd ?? character.evd)}</i><i>REC {displayValue(live?.rec ?? character.rec)}</i></span></span></> : <><span className="cue-portrait">{character?.image ? <img src={character.image} alt="" /> : <span>{p && 'seat' in p ? p.seat + 1 : '♛'}</span>}</span><strong>{name(id)}</strong></>}
        {side && damage?.target === id && <span key={cue?.seq} className="battle-damage" role="status">{t('room.ui.body1.2', { p0: damage.amount })}</span>}
      </button>
    </div>;
  };
  const battle = data && ['battle', 'attack', 'defend', 'evade'].includes(data.type) && 'target' in data;
  const sides = battleWindow ?? presentationBattleSides(game, cue);
  // FB-012：一方已倒地时，「战斗结束」演出到达前的空窗不再回落成「等待战斗选择…」。
  const battleSettled = !!battleWindow && [battleWindow.attacker, battleWindow.defender].some(id => {
    const participant = unit(id); return !!participant && asNumber(participant.hp) <= 0;
  });
  const card = data?.type === 'card' ? game.catalog.cards[data.cardId] : undefined;
  const roll = data?.type === 'roll' ? data : undefined;

  // The portraits keep their original positions. During an evade, the cue's target is the current attacker.
  const strikeAttacker = data?.type === 'attack' ? data.actor : data?.type === 'evade' ? data.target : undefined;
  const Icon = strikeAttacker ? (strikeAttacker === sides?.defender ? ArrowLeft : ArrowRight)
    : type === 'defend' ? Shield : type === 'norma' ? Flag : type === 'victory' ? Crown : Swords;
  const diceData = roll ? { raw: roll.raw, total: roll.total, dice: roll.dice }
    : battle && data && 'raw' in data && data.raw !== undefined ? { raw: data.raw, total: data.total!, dice: 1 } : undefined;
  const winner = game.winner && game.ended;
  return <div className={`game-presentation ${reduced ? 'motion-reduced' : ''}`} style={{ '--cue-enter': `${PRESENTATION_ENTER_MS}ms`, '--cue-exit': `${PRESENTATION_EXIT_MS}ms` } as React.CSSProperties}>
    {battleWindow && battleVisibility && <button type="button" className="button secondary battle-visibility-toggle" aria-expanded={!battleVisibility.collapsed} onClick={battleVisibility.toggle}>{t(battleVisibility.collapsed ? 'room.ui.battle_expand' : 'room.ui.battle_collapse')}</button>}
    {/* DEV-228 重设计：「自定义特效」的 cue 与 move／area 同一档——队列占位、压住待选择、到点放行，
        但演出台里不画任何东西（画面在棋盘那层逐段画的绘制段上；move 与 area 也是这条口径）。 */}
    {/* 横幅（DEV-234）只抑制中央内容、不收起战斗窗口：有 battleWindow 时整窗留着（外壳＋操作），
        中央内容由横幅栈接管；没有 battleWindow 时横幅仍只走右上角。自定义特效例外：它整窗收起
        （下面 data?.type !== 'customEffect' 那条），画面由棋盘那层逐段画。 */}
    {!battleVisibility?.collapsed && (battleWindow || (cue && !bannerCue)) && (!isolatedKO || battleWindow) && data?.type !== 'move' && data?.type !== 'area' && data?.type !== 'customEffect' && <div key={battleWindow?.id ?? cue!.seq} className={`presentation-cue presentation-${isolatedKO ? 'battle' : type} ${battleWindow ? 'battle-window' : ''} ${exiting && !isolatedKO ? 'is-exiting' : ''} ${waitingForRoll || rolling ? 'awaiting-roll' : ''} ${sides && data?.actor === sides.defender ? 'actor-on-right' : ''} ${data?.type === 'resource' ? data.delta <= 0 ? 'resource-loss' : 'resource-gain' : ''}`} onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === 'presentation-leave') onExitComplete(cue!.seq); }} role="status" aria-live="polite" data-phase={exiting ? 'exit' : waitingForRoll ? 'waiting' : rolling ? 'rolling' : 'playing'}>
      {battleWindow && <div key="battle-header" className="cue-versus">{portrait(battleWindow.attacker, 'left')}<Icon key={`${cue?.seq}:${rolling ? 'rolling' : 'result'}`} className={`cue-impact ${waitingForRoll || rolling ? 'roll-pending' : ''}`} size={38} />{portrait(battleWindow.defender, 'right')}</div>}
      <div key={cue?.seq ?? 'idle'} className="cue-stage">{bannerCue ? null : isolatedKO ? null : roll ? <><span className="cue-eyebrow">{t('room.ui.jsxp.3', { p0: tp(name(roll.actor)), p1: tp(roll.purpose) })}</span></>
        : card && data?.type === 'card' ? <><span className="cue-eyebrow">{name(data.actor)} {card.cardType === 'trap' ? t('room.ui.value_3') : card.cardType === 'field' ? t('room.ui.value_4_field') : t('room.ui.value_4')}</span><div className="cue-card-face" style={cardHueStyle(card)}><CardArt item={card} /><strong>{card.name}{data.cost ? <span className="cue-card-cost"><Star size={12} />{t('room.ui.body1.3', { p0: data.cost })}</span> : null}</strong></div></>
        : battle && data && 'target' in data ? <><span className="cue-eyebrow">{type === 'battle' ? t('room.ui.s193') : waitingForRoll || rolling ? t('room.ui.s194') : `${name(data.actor)} · ${type === 'attack' ? data.actor === sides?.defender ? t('room.ui.impact_counter') : t('common.dice_purpose.attack') : type === 'defend' ? t('common.dice_purpose.defend') : t('common.dice_purpose.evade')}`}</span>{!battleWindow && <div className="cue-versus">{portrait(sides!.attacker, 'left')}<Icon className="cue-impact" size={38} />{portrait(sides!.defender, 'right')}</div>}</>
        : data?.type === 'resource' && damage ? <span className="battle-impact-label">{t('room.ui.impact_damage')}{data.source ? ` · ${data.source}` : ''}</span>
        : data?.type === 'resource' ? <><span className="cue-eyebrow">{name(data.actor)}</span><strong className="cue-resource">{data.resource === 'hp' ? <Heart /> : <Star />}{data.delta > 0 ? '+' : ''}{data.delta}<small>{data.resource === 'hp' ? 'HP' : t('room.ui.value_5')}</small></strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        : data?.type === 'draw' ? <><div className="cue-card-back"><Copy size={40} /><Sparkles size={20} /></div><strong>{t('room.ui.jsxp.4', { p0: tp(name(data.actor)), p1: tp(data.count) })}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        : data?.type === 'discard' ? <><div className="cue-card-back cue-discard-back"><Copy size={40} /><Trash2 size={20} /></div><strong>{t('room.ui.jsxp.5', { p0: tp(name(data.actor)), p1: tp(data.count) })}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        // FB-144：移交卡片与生成卡片各弹一条（正文照真人给的反馈原文：移交带双方名字、生成只报张数，都不带卡名）。
        : data?.type === 'cardTransfer' ? <><div className="cue-card-back"><Copy size={40} /><ArrowRight size={20} /></div><strong>{t('room.ui.card_transfer_cue', { p0: tp(name(data.actor)), p1: tp(name(data.from)) })}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        : data?.type === 'cardGenerated' ? <><div className="cue-card-back"><Copy size={40} /><Sparkles size={20} /></div><strong>{t('room.ui.card_generate_cue', { p0: tp(data.count) })}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        : data?.type === 'reserve' ? <><div className="cue-card-back cue-reserve-back"><Sparkles size={40} /><Flag size={20} /></div><strong>{t('room.ui.jsxp.6', { p0: tp(name(data.actor)), p1: tp(data.name), p2: tp(data.action === 'gain' ? data.amount ? t('roomx.5292', { p0: data.amount }) : t('roomx.5291') : data.action === 'consume' ? data.amount ? t('roomx.5294', { p0: data.amount, p1: data.detail ?? t('room.ui.s195') }) : t('roomx.5293') : data.action === 'expire' ? t('room.ui.s196') : t('room.ui.s197')) })}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        // FB-032：「弹窗提示」节点——作者写的文字原样弹一次，署名与被标注的来源与其他弹窗同一口径。
        : data?.type === 'notice' ? <><span className="cue-eyebrow">{t('room.ui.bodytail.4', { p0: name(data.actor) })}</span><strong className="cue-notice">{data.text}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        : data?.type === 'trapPlaced' ? <strong className="cue-notice">{data.text}</strong>
        // FB-053：场地事件发动——一轮开始把发动的项目一项弹一次，正文由引擎拼好（含「神秘」抽中的句式）。
        : data?.type === 'fieldEvent' ? <><span className="cue-eyebrow">{t('room.ui.field_event_eyebrow')}</span><strong className="cue-field-event"><Wind size={34} />{data.text}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        // FB-057：没指定选择者的公开列表由 Play 另开一份只能看的窗口（要放卡面、要能长按开明细），
        // 演出台这里不再重复弹一个空壳。
        : data?.type === 'publicList' ? null
        : data?.type === 'battleEnd' ? <strong>{t('room.ui.text_0')}</strong>
        // FB-138：随从的获得 / 失去 / 交换三档各弹一条（「可复活」那一档走通用的 'revive' 演出）。
        : data?.type === 'follower' ? <><span className="cue-eyebrow">{t('room.ui.follower_cue_eyebrow')}</span><strong className="cue-notice">{t(data.action === 'gain' ? 'room.ui.follower_cue_gain' : data.action === 'lose' ? 'room.ui.follower_cue_lose' : 'room.ui.follower_cue_swap', { name: data.name ?? '' })}</strong>{data.source && <small className="cue-resource-source">{data.source}</small>}</>
        : data ? <>{portrait(data.actor)}<strong className="cue-title">{data.type === 'turn' ? t('room.ui.s198') : data.type === 'ko' ? t('room.ui.s199') : data.type === 'revive' ? t('room.ui.s200') : data.type === 'boss' ? t('room.ui.s201') : data.type === 'norma' ? t('roomx.5276', { p0: data.level }) : t('room.ui.text_1')}</strong>{['norma', 'victory'].includes(type) && <><Icon size={40} /><div className="cue-confetti" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</div></>}</>
        : battleWindow ? battleActions ? null : battleSettled ? null : <span className="battle-waiting">{t('room.ui.jsx.18')}</span> : <><Icon size={32} /><strong>{cue?.text}{cue?.card && ` ${cue.card.name}`}</strong></>}</div>
      <div key="dice-slot" className="dice-slot">{diceData && <PresentationDice rollId={cue?.seq} waiting={waitingForRoll} rolling={rolling} raw={diceData.raw} total={diceData.total} dice={diceData.dice} onRoll={onRoll} />}</div>
      {battleActions && <div key="battle-actions" className="battle-actions">
        {game.battle?.attackRoll !== undefined && <strong className="battle-attack-value">{t('room.ui.jsxp.7', { p0: tp(displayValue(game.battle.attackRoll)) })}</strong>}
        {battleActions}
      </div>}
    </div>}

    {isolatedKO && cue && <div className="ko-overlay"><div key={cue.seq} className={`presentation-cue presentation-ko ${exiting ? 'is-exiting' : ''}`} role="status" onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === 'presentation-leave') onExitComplete(cue.seq); }}>{portrait(data.actor)}<strong className="cue-title">{t('room.ui.s199')}</strong></div></div>}
    {winner && !cue && <div className="victory-result" role="status"><Crown size={38} />{portrait(game.winner!)}<h2>{t('room.ui.text_1')}</h2><button className="button primary" onClick={onFinish}>{onFinish ? t('room.ui.s202') : t('room.ui.value_11.3')}</button></div>}
  </div>;
}
