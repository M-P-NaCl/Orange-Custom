import { lazy, Suspense } from 'react';
import { t, tp } from '../shared/text';
const GraphEditor = lazy(() => import('../workshop/GraphEditor').then(module => ({ default: module.GraphEditor })));
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { effectTextParts } from '../shared/effectText';
import { passiveProgram } from '../shared/effectRoots';
import { hasValidEffectScripts } from '../shared/content';
import { cardTypeLabel, contentWorkLabel, DURATION_LABELS, PANEL_LABELS, passiveTargetLabel, STAT_LABELS } from '../shared/labels';
import type { ActiveDefinition, CardType, Catalog, CharacterDefinition, Definition, MapDefinition, Panel, PanelType, Script } from '../shared/types';
import type { PlacedBannerWork } from '../shared/bannerStatus';
// FB-080（真人 2026-11-14 02:14）：格子明细里那份「这格上的标记」清单的类型与算法都在这一份里。
import type { TileMarkerDetailGroup } from '../shared/tileMarkers';
import { authoredContentLinks, collectDefinitionReferences, emptyContentReferences, isContentLinkPart, type ContentLinkKind, type ContentLinkPart } from '../shared/contentLinks';
import { graphEffectText } from '../shared/graph/text';
// FB-104（真人 2026-11-25 01:09）：明细里那串标签胶囊与作品库、卡面、导入清单同一个色相。
import { tagChipStyle } from '../shared/tagPalette';
import { supportsInlineReserves } from '../shared/inlineReserves';
// 动态费用（真人 2026-11-19）：明细里没有对局状态，费用读不到现算值就写「不定」（口径集中在 shared/cardCost.ts）。
import { cardCostText } from '../shared/cardCost';
import { CharacterCard } from './CharacterCard';
import { FlavorText } from './FlavorText';
import { CardText } from './CardText';
import { NameRuby } from './NameRuby';

/** FB-069（真人 11-13 10:30）：格子上插着的旗帜那份清单的类型与算法都在 `shared/bannerStatus.ts`，棋盘与这里同源。 */
/** FB-069：只有对局里的「格子明细」带这一份；从明细跳到别的作品之后不再显示（它属于最初点开的那一格）。
 *  FB-080 收尾（真人 2026-11-14 02:14）之后，这份旗帜清单是 `markers` 里的第一组；`markers` 没传时才退回
 *  单独显示旗帜那一节（工坊那侧的格子明细只有地图数据、没有对局标记，两者都不传）。 */
export interface Inspection { blockId?: string; title: string; /** 作品名「注音」，小字号排在标题上方；纯显示用，格子明细那类合成标题没有这一条。 */ titleRuby?: string; description: string; facts?: string; scriptLabel?: string; cardType?: CardType; character?: CharacterDefinition; definition?: Definition; banners?: PlacedBannerWork[]; /** FB-080：这一格上那些标记（旗帜 / 陷阱 / 地雷 / 拾取）按类型分组那份，算法在 `shared/tileMarkers.ts`。 */ markers?: TileMarkerDetailGroup[]; scripts: Script[] }

export function inspectDefinition(definition: Definition): Inspection {
  let facts: string | undefined;
  // 「可以在战斗中使用」只在**非战斗卡**上多说一句（明细里那一段的类型标签仍写它自己的类型）：
  // 战斗卡本来就只能在那个窗口里打出，再写一遍只是噪音。判定口径在 shared/cardUseRules.ts。
  if (definition.kind === 'card') facts = [
    // 动态费用（真人 2026-11-19）：明细这里没有对局状态可读，接了费用计算子图的卡写「不定」，
    // 不拿「卡面费用」那格冒充此刻的费用（判定与文案都在 shared/cardCost.ts）。
    t('roomx.5274', { p0: cardTypeLabel(definition), p1: definition.level, p2: tp(cardCostText(definition)), p3: definition.maxCopies }),
    definition.battleUsable && definition.cardType !== 'battle' ? t('room.card.battle_usable') : '',
  ].filter(Boolean).join(' · ');
  if ((definition.kind === 'reserve' || definition.kind === 'global')) facts = t('roomx.5284', { p0: definition.stacking === 'cross' ? t('roomx.5282') : t('roomx.5283'), p1: DURATION_LABELS[definition.unit] });
  if (definition.kind === 'subgraph') facts = contentWorkLabel(definition);
  if (definition.kind === 'active') facts = `${definition.icon ?? '✦'} ${definition.activeType === 'battle' ? t('active.battle') : t('active.normal')} · LV.${definition.level} · ✦ ${definition.cost} · ${t('active.max_uses')} ${definition.maxUses === 'infinite' ? '∞' : definition.maxUses} · ${t('active.cooldown')} ${definition.cooldownAmount === 'infinite' ? '∞' : definition.cooldownAmount} ${definition.cooldownUnit === 'round' ? t('active.round') : t('active.turn')}`;
  const passive = Object.entries(definition.passive ?? {}).filter(([, value]) => value !== 0);
  if (passive.length) facts = [facts, t('roomx.5288', { p0: (definition.kind === 'reserve' || definition.kind === 'global') ? t('room.ui.detail_layered') : t('roomx.5289'), p1: passiveTargetLabel(definition.passiveTarget), p2: passive.map(([key, value]) => `${STAT_LABELS[key]} ${value >= 0 ? '+' : ''}${value}`).join(' · ') })].filter(Boolean).join(' · ');
  return { title: definition.name, titleRuby: definition.nameRuby, description: definition.description, facts, scripts: definition.scripts, cardType: definition.kind === 'card' ? definition.cardType : undefined, character: definition.kind === 'character' ? definition : undefined, definition };
}

const panelRules: Record<PanelType, string> = {
  neutral: t('room.ui.value_0.2'), bonus: t('room.ui.value_1.2'), drop: t('room.ui.value_2.2'),
  draw: t('room.ui.value_3.2'), warp: t('room.ui.value_4.2'), encounter: t('room.ui.value_5.2'),
  home: t('room.ui.value_6'), boss: t('room.ui.value_7'), move: t('room.ui.value_8'),
  moveBonus: t('room.ui.value_9'), moveDrop: t('room.ui.value_10'),
  slide: t('room.ui.value_11'), ice: t('room.ui.value_11'), warpMove: t('room.ui.value_13'),
  warpNode: t('room.ui.value_14'), goo: t('room.ui.value_15'),
  heal: t('room.ui.value_16'), damage: t('room.ui.value_17'),
};

export function inspectPanel(map: MapDefinition, panel: Panel, type: PanelType, doubled = panel.multiplier === 2, banners?: PlacedBannerWork[], markers?: TileMarkerDetailGroup[]): Inspection {
  const count = doubled ? 2 : 1;
  const quantity = type === 'draw' ? t('roomx.5256', { p0: count })
    : type === 'heal' || type === 'damage' ? t('roomx.5257', { p0: count })
    : type === 'bonus' || type === 'drop' ? t('roomx.5258', { p0: count }) : '';
  const group = type === 'warpNode' ? t('roomx.5275', { p0: (panel.warpGroup ?? 0) + 1 }) : '';
  return {
    title: `${panel.label || panel.id} · ${PANEL_LABELS[type]}`, description: map.description,
    facts: t('roomx.5285', { p0: panelRules[type], p1: quantity, p2: panel.exits.join('、'), p3: group }),
    scripts: map.scripts, scriptLabel: t('room.ui.value_18'),
    // FB-069：工坊的地图编辑器不传这份（棋盘上没有对局状态），所以对局与沙盒里才有「插在这格上的旗帜」那节。
    banners,
    // FB-080：同上，工坊那边也不传这份，所以只有对局与沙盒的格子里有「这格上的标记」那一节。
    markers,
  };
}

export function ContentDetails({ item, catalog, close }: { item: Inspection; catalog?: Catalog; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [closing, setClosing] = useState(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  const requestClose = () => {
    if ((matchMedia('(prefers-reduced-motion: reduce)').matches && !dialog.current?.closest('.full-motion')) || dialog.current?.closest('.motion-reduced')) close();
    else setClosing(true);
  };
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => closeRef.current(), 450);
    return () => clearTimeout(timer);
  }, [closing]);
  const [showBlocks, setShowBlocks] = useState(!!item.blockId);
  // FB-068（真人 11-13 02:47）：「节点生成的效果文本」太长、重要性低于下面的相关作品，改成默认折叠。
  const [showGenerated, setShowGenerated] = useState(false);
  const [history, setHistory] = useState<Definition[]>([]);
  const view = history.at(-1);
  const current = view ? inspectDefinition(view) : item;
  const currentDefinition = current.definition;
  const rootDefinition = item.definition;
  const resolve = useCallback((kind: ContentLinkKind, id: string): Definition | undefined => {
    // Card-internal reserves only exist inside the work being inspected（FB-054：卡片与角色都有这一层）。
    if ((kind === 'reserve' || kind === 'global') && supportsInlineReserves(rootDefinition) && id !== rootDefinition.id) {
      const inline = rootDefinition.inlineReserves?.find(effect => effect.id === id);
      if (inline) return inline;
    }
    if (!catalog) return undefined;
    if (kind === 'subgraph') return catalog.subgraphs?.[id];
    if ((kind === 'reserve' || kind === 'global')) {
      const stored = catalog.reserves?.[id];
      if (stored) return stored;
      // Cross-work references to another card's inline reserve resolve through that owning card.
      // FB-054：角色同样可能成为「所属作品」，两边都要查到，否则明细里那条链接点了没反应。
      for (const owner of [...Object.values(catalog.cards), ...Object.values(catalog.characters)]) {
        const inline = owner.inlineReserves?.find(effect => effect.id === id);
        if (inline) return inline;
      }
      return undefined;
    }
    // Any other kind of work — card, character or map — resolves straight from the room or library catalog.
    return (kind === 'card' ? catalog.cards[id] : kind === 'character' ? catalog.characters[id] : catalog.maps[id]) ?? undefined;
  }, [catalog, rootDefinition]);
  const open = useCallback((definition: Definition) => {
    setHistory(previous => previous.at(-1)?.id === definition.id ? previous : [...previous, definition]);
    // 跳到另一件作品时两段都收回折叠状态（与「查看效果节点」同一处理，免得翻过去还替这边张着）。
    setShowBlocks(false);
    setShowGenerated(false);
  }, []);
  const openReserve = useCallback((effect: Definition) => { open(effect); }, [open]);
  const authorParts = authoredContentLinks(current.description || t('room.ui.value_19'));
  const scriptsValid = hasValidEffectScripts(current.scripts);
  const passive = current.definition && passiveProgram(current.definition);
  const generatedParts = currentDefinition?.kind === 'subgraph'
    ? authoredContentLinks(graphEffectText(currentDefinition.effectGraph, currentDefinition.entryGraphId))
    : scriptsValid ? effectTextParts(current.scripts, current.cardType, passive, current.definition?.effectGraph) : [t('room.ui.value_20')];
  const references = emptyContentReferences();
  if (current.definition) collectDefinitionReferences(current.definition, references);
  for (const part of [...authorParts, ...generatedParts]) if (isContentLinkPart(part)) references[part.kind].add(part.id);
  // Only the work being displayed is hidden from its own related lists; the dialog's entry item may differ once you navigate.
  const exclude = new Set([currentDefinition?.id ?? rootDefinition?.id].filter((id): id is string => !!id));
  const resolveList = (kind: ContentLinkKind, ids: Iterable<string>) => [...new Set(ids)].map(id => resolve(kind, id)).filter((definition): definition is Definition => !!definition && !exclude.has(definition.id));
  const relatedReserves = resolveList('reserve', references.reserve);
  // Characters and their Hyper cards link to each other both ways.
  const hyperCards: Definition[] = [];
  if (currentDefinition?.kind === 'character' && currentDefinition.hyperId) {
    const card = resolve('card', currentDefinition.hyperId);
    if (card && !exclude.has(card.id)) hyperCards.push(card);
  }
  const hyperUsers: Definition[] = currentDefinition?.kind === 'card' && currentDefinition.hyper
    ? Object.values(catalog?.characters ?? {}).filter(character => character.hyperId === currentDefinition.id && !exclude.has(character.id)) : [];
  // Every other kind of work shares one list, each entry labelled with the kind its link opens.
  const relatedEntries = [...resolveList('card', references.card), ...hyperCards, ...hyperUsers,
    ...resolveList('character', references.character), ...resolveList('map', references.map), ...resolveList('subgraph', references.subgraph), ...resolveList('global', references.global)];
  const relatedWorks = [...new Map<string, Definition>(
    relatedEntries.map((definition): [string, Definition] => [`${definition.kind}:${definition.id}`, definition])).values()];
  // DEV-243（A3）：这件作品附加的独立主动效果——明细里单开一节（紧跟卡文之后），按关联作品的行式 + 行内状态摘要。
  const attachedActives = currentDefinition && 'activeIds' in currentDefinition
    ? (currentDefinition.activeIds ?? []).map(id => catalog?.actives?.[id]).filter((d): d is ActiveDefinition => !!d)
    : [];
  function renderParts(parts: ContentLinkPart[], useDefinitionName = false) {
    return parts.map((part, index) => {
      if (typeof part === 'string') return part;
      const target = resolve(part.kind, part.id);
      if (!target) return <u key={index} className="card-annotation-label">{part.label}</u>;
      return <a key={index} className="reserve-link" href={`#${target.kind}-${target.id}`} onClick={event => { event.preventDefault(); open(target); }}>
        {useDefinitionName ? target.name : part.label}
      </a>;
    });
  }
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { dialog.current?.scrollTo(0, 0); }, [view]);
  return <dialog className={`content-details ${closing ? 'is-closing' : ''}`} ref={dialog} aria-labelledby={heading} onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === 'details-leave') closeRef.current(); }} onClose={close} onCancel={event => { event.preventDefault(); requestClose(); }}>
    <header><h2 id={heading}><NameRuby text={current.titleRuby} />{current.title}</h2><button className="button secondary" onClick={requestClose} disabled={closing}>{t('room.ui.jsx.6')}</button></header>
    {view && <button className="button secondary" onClick={() => { setHistory(previous => previous.slice(0, -1)); setShowBlocks(false); setShowGenerated(false); }}>{t('room.ui.jsx.7')}</button>}
    {current.facts && <p>{current.facts}</p>}
    {/* FB-019：明细里展示作品标签（仅信息展示，规则无额外含义）。 */}
    {!!(currentDefinition && 'tags' in currentDefinition && (currentDefinition.tags as string[] | undefined)?.length) && <p className="tag-chips">{(currentDefinition.tags as string[]).map(tag => <em key={tag} style={tagChipStyle(tag)}>#{tag}</em>)}</p>}
    {current.character && <CharacterCard character={current.character} withDescription={false} />}
    {/* FB-080 收尾（真人 2026-11-14 02:14：「在格子明细（长按）里显示目前格子所包含的标记的信息。显示有必要的
        信息量即可」，当面问过三条都选了推荐项）：把棋盘上那些标记在明细里逐条写清楚——类型 + 数量 +
        能跳的卡片链接，只到「是哪张卡」这一层（不写谁埋的雷，数据里也没有）；还没探明的陷阱仍然不揭晓是哪张卡，
        跟棋盘上那颗标记一个口径；地雷写埋于第几轮（那是场地事件「布雷」发动的结果，不是某个人放的）；
        这一格什么标记都没有时整节不出现。按类型分组＝每行行首是类型名（与棋盘那套标记同名）。
        旗帜那一组并到这一节里顶替 FB-069 单独那节（所以下面那条多了 `!item.markers` 这个条件）。
        数据与分组算法在 `shared/tileMarkers.ts` 的 `tileMarkerDetails()`，这里只拼句子。 */}
    {!view && !!item.markers?.length && <section aria-label={t('room.ui.detail_marker_section')}><h3>{t('room.ui.detail_marker_section')}</h3><ul>{item.markers.flatMap(group => group.rows.map((row, index) => {
      const target = row.cardId ? catalog?.cards[row.cardId] : undefined;
      return <li key={`${group.kind}-${row.cardId ?? row.labelKey ?? 'count'}-${index}`}>
        <strong>{t(group.labelKey)}</strong>{row.count > 1 && <span> ×{row.count}</span>}
        {target ? <>：<a className="reserve-link" href={`#card-${target.id}`} onClick={event => { event.preventDefault(); open(target); }}>{row.name ?? target.name}</a>{/* 作品种类名照旧带着——FB-069 那节本来就有这份，并进来不能把它弄丢。 */}<small>　{contentWorkLabel(target)}</small></>
          : row.name ? <>：{row.name}</> : row.labelKey ? <>：{t(row.labelKey)}</> : null}
        {row.hintKey && <small>　{t(row.hintKey, row.hintParams)}</small>}
        {row.by && <small>　{t('room.ui.detail_banner_by', { name: row.by })}</small>}
      </li>;
    }))}</ul></section>}
    {/* FB-069（真人 11-13 10:30）：格子上插着的旗帜——真人选的「只在格子明细里列清单」那条确认方式。
        排在作者说明（这一项是那张地图的说明）之前：读这份明细的人是站在「这格上到底挂着什么」这个疑问上来的。
        作品名走现成的 `reserve-link` + `open()` 通道跳到那张卡的明细（与 FB-020 / FB-054 的明细互链同一套）；
        明细里跳到别的作品之后这一节就不再显示（它讲的是最初那格，不是现在看着的这件作品）。
        FB-080 之后这份已经在上面那节「这格上的标记」里按类型分组列出，所以只有没传那份聚合时才走这里。 */}
    {!view && !item.markers?.length && !!item.banners?.length && <section aria-label={t('room.ui.detail_banner_section')}><h3>{t('room.ui.detail_banner_section')}</h3><ul>{item.banners.map((banner, index) => {
      const target = banner.definition;
      return <li key={`${banner.name}:${index}`}>{target
        ? <a className="reserve-link" href={`#card-${target.id}`} onClick={event => { event.preventDefault(); open(target); }}>{banner.name}</a>
        : <span>{banner.name}</span>}{target && <small>　{contentWorkLabel(target)}</small>}<small>　{t('room.ui.detail_banner_by', { name: banner.by })}</small></li>;
    })}</ul></section>}
    <h3>{t('room.ui.text_0.3')}</h3><p className="description-text"><CardText text={current.description || t('room.ui.value_19')} interactive plain={text => renderParts(authoredContentLinks(text))} /></p>
    <FlavorText text={currentDefinition?.flavorText} />
    {attachedActives.length > 0 && <section aria-label={t('active.kind')}><h3>{t('active.kind')}</h3><ul>{attachedActives.map(def =>
      <li key={def.id}><a className="reserve-link" href={`#active-${def.id}`} onClick={event => { event.preventDefault(); open(def); }}>{def.name}</a><small>　{contentWorkLabel(def)}</small><span className="active-sum"><span className={`af-badge ${def.activeType === 'battle' ? 'battle' : 'normal'}`}>{def.activeType === 'battle' ? t('active.battle') : t('active.normal')}</span><span className="af-cost">✦{def.cost} · LV.{def.level}</span><span className="af-uses">{def.maxUses === 'infinite' ? '∞' : def.maxUses}次</span><span className="af-cd">⏳ {def.cooldownAmount === 'infinite' ? '∞' : def.cooldownAmount} {def.cooldownUnit === 'round' ? t('active.round') : t('active.turn')}</span></span></li>)}</ul></section>}
    {relatedReserves.length > 0 && <section aria-label={t('room.arialabel.2')}><h3>{t('room.arialabel.2')}</h3><ul>{relatedReserves.map(effect =>
      <li key={effect.id}><a className="reserve-link" href={`#reserve-${effect.id}`} onClick={event => { event.preventDefault(); openReserve(effect); }}>{effect.name}</a></li>)}</ul></section>}
    {relatedWorks.length > 0 && <section aria-label={t('room.arialabel.3')}><h3>{t('room.arialabel.3')}</h3><ul>{relatedWorks.map(work =>
      <li key={`${work.kind}:${work.id}`}><a className="reserve-link" href={`#${work.kind}-${work.id}`} onClick={event => { event.preventDefault(); open(work); }}>{work.name}</a><small>　{contentWorkLabel(work)}</small>{hyperCards.includes(work) && <small>{t('room.ui.jsx.8')}</small>}{hyperUsers.includes(work) && <small>{t('room.ui.jsx.9')}</small>}</li>)}</ul></section>}
    {/* FB-068（真人 11-13 02:47）：这段「节点生成的效果文本」太长、重要性低于上面的相关作品，
        所以从「作者说明」下面挪到「关联作品」之后、「查看效果节点」之前，并默认折叠（按钮沿用现成的 secondary + aria-expanded 写法，不加新样式）。
        文本本身一字不改：FB-055 那两条（变量没选时写「（变量未选择）」、作品坏了不白屏）仍然在这一段里，只是默认看不见。 */}
    <h3>{current.scriptLabel ?? t('room.ui.value_21')}</h3>
    <button className="button secondary" aria-expanded={showGenerated} onClick={() => setShowGenerated(previous => !previous)}>{showGenerated ? t('room.ui.detail_generated_collapse') : t('room.ui.detail_generated_expand')}</button>
    {showGenerated && <pre className="generated-effect">{renderParts(generatedParts, true)}</pre>}
    {scriptsValid && (current.scripts.length > 0 || passive || currentDefinition?.kind === 'subgraph') && <>
      <button className="button secondary" aria-expanded={showBlocks} onClick={() => setShowBlocks(!showBlocks)}>{showBlocks ? t('room.ui.value_22') : t('room.ui.value_23')}</button>
      {showBlocks && <Suspense fallback={<p>{t('room.ui.text_3.2')}</p>}><GraphEditor key={current.definition?.id ?? current.title} readOnly definition={current.definition ?? { id: "inspection", kind: "card", cardType: current.cardType ?? "boost", name: current.title, description: current.description, author: "", revision: 1, scripts: current.scripts, cost: 0, level: 1, maxCopies: 1, hyper: false }} catalog={catalog} saveLocation={current.definition && current.blockId ? { definitionId: current.definition.id, blockId: current.blockId } : undefined} onReference={(kind, id) => { const found = resolve(kind, id); if (found) open(found); }} /></Suspense>}
    </>}
  </dialog>;
}
