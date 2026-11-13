import { lazy, Suspense } from 'react';
import { t } from '../shared/text';
const GraphEditor = lazy(() => import('../workshop/GraphEditor').then(module => ({ default: module.GraphEditor })));
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { effectTextParts } from '../shared/effectText';
import { passiveProgram } from '../shared/effectRoots';
import { hasValidEffectScripts } from '../shared/content';
import { cardTypeLabel, contentWorkLabel, DURATION_LABELS, PANEL_LABELS, passiveTargetLabel, STAT_LABELS } from '../shared/labels';
import type { CardType, Catalog, CharacterDefinition, Definition, MapDefinition, Panel, PanelType, Script } from '../shared/types';
import type { PlacedBannerWork } from '../shared/bannerStatus';
import { authoredContentLinks, collectDefinitionReferences, emptyContentReferences, isContentLinkPart, type ContentLinkKind, type ContentLinkPart } from '../shared/contentLinks';
import { supportsInlineReserves } from '../shared/inlineReserves';
import { CharacterCard } from './CharacterCard';

/** FB-069（真人 11-13 10:30）：格子上插着的旗帜那份清单的类型与算法都在 `shared/bannerStatus.ts`，棋盘与这里同源。 */
export interface Inspection { title: string; description: string; facts?: string; scripts: Script[]; scriptLabel?: string; cardType?: CardType; character?: CharacterDefinition; definition?: Definition; /** FB-069：只有对局里的「格子明细」带这一份；从明细跳到别的作品之后不再显示（它属于最初点开的那一格）。 */ banners?: PlacedBannerWork[] }

export function inspectDefinition(definition: Definition): Inspection {
  let facts: string | undefined;
  if (definition.kind === 'card') facts = t('roomx.5274', { p0: cardTypeLabel(definition), p1: definition.level, p2: definition.cost, p3: definition.maxCopies });
  if (definition.kind === 'reserve') facts = t('roomx.5284', { p0: definition.stacking === 'cross' ? t('roomx.5282') : t('roomx.5283'), p1: DURATION_LABELS[definition.unit] });
  const passive = Object.entries(definition.passive ?? {}).filter(([, value]) => value !== 0);
  if (passive.length) facts = [facts, t('roomx.5288', { p0: definition.kind === 'reserve' ? t('room.ui.detail_layered') : t('roomx.5289'), p1: passiveTargetLabel(definition.passiveTarget), p2: passive.map(([key, value]) => `${STAT_LABELS[key]} ${value >= 0 ? '+' : ''}${value}`).join(' · ') })].filter(Boolean).join(' · ');
  return { title: definition.name, description: definition.description, facts, scripts: definition.scripts, cardType: definition.kind === 'card' ? definition.cardType : undefined, character: definition.kind === 'character' ? definition : undefined, definition };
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

export function inspectPanel(map: MapDefinition, panel: Panel, type: PanelType, doubled = panel.multiplier === 2, banners?: PlacedBannerWork[]): Inspection {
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
  const [showBlocks, setShowBlocks] = useState(false);
  // FB-068（真人 11-13 02:47）：「节点生成的效果文本」太长、重要性低于下面的相关作品，改成默认折叠。
  const [showGenerated, setShowGenerated] = useState(false);
  const [history, setHistory] = useState<Definition[]>([]);
  const view = history.at(-1);
  const current = view ? inspectDefinition(view) : item;
  const currentDefinition = current.definition;
  const rootDefinition = item.definition;
  const resolve = useCallback((kind: ContentLinkKind, id: string): Definition | undefined => {
    // Card-internal reserves only exist inside the work being inspected（FB-054：卡片与角色都有这一层）。
    if (kind === 'reserve' && supportsInlineReserves(rootDefinition) && id !== rootDefinition.id) {
      const inline = rootDefinition.inlineReserves?.find(effect => effect.id === id);
      if (inline) return inline;
    }
    if (!catalog) return undefined;
    if (kind === 'reserve') {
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
  const generatedParts = scriptsValid ? effectTextParts(current.scripts, current.cardType, passive, current.definition?.effectGraph) : [t('room.ui.value_20')];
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
    ...resolveList('character', references.character), ...resolveList('map', references.map)];
  const relatedWorks = [...new Map<string, Definition>(
    relatedEntries.map((definition): [string, Definition] => [`${definition.kind}:${definition.id}`, definition])).values()];
  function renderParts(parts: ContentLinkPart[], useDefinitionName = false) {
    return parts.map((part, index) => {
      if (typeof part === 'string') return part;
      const target = resolve(part.kind, part.id);
      if (!target) return part.label;
      return <a key={index} className="reserve-link" href={`#${target.kind}-${target.id}`} onClick={event => { event.preventDefault(); open(target); }}>
        {useDefinitionName ? target.name : part.label}
      </a>;
    });
  }
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { dialog.current?.scrollTo(0, 0); }, [view]);
  return <dialog className={`content-details ${closing ? 'is-closing' : ''}`} ref={dialog} aria-labelledby={heading} onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === 'details-leave') closeRef.current(); }} onClose={close} onCancel={event => { event.preventDefault(); requestClose(); }}>
    <header><h2 id={heading}>{current.title}</h2><button className="button secondary" onClick={requestClose} disabled={closing}>{t('room.ui.jsx.6')}</button></header>
    {view && <button className="button secondary" onClick={() => { setHistory(previous => previous.slice(0, -1)); setShowBlocks(false); setShowGenerated(false); }}>{t('room.ui.jsx.7')}</button>}
    {current.facts && <p>{current.facts}</p>}
    {/* FB-019：明细里展示作品标签（仅信息展示，规则无额外含义）。 */}
    {!!(currentDefinition && 'tags' in currentDefinition && (currentDefinition.tags as string[] | undefined)?.length) && <p className="tag-chips">{(currentDefinition.tags as string[]).map(tag => <em key={tag}>#{tag}</em>)}</p>}
    {current.character && <CharacterCard character={current.character} withDescription={false} />}
    {/* FB-069（真人 11-13 10:30）：格子上插着的旗帜——真人选的「只在格子明细里列清单」那条确认方式。
        排在作者说明（这一项是那张地图的说明）之前：读这份明细的人是站在「这格上到底挂着什么」这个疑问上来的。
        作品名走现成的 `reserve-link` + `open()` 通道跳到那张卡的明细（与 FB-020 / FB-054 的明细互链同一套）；
        明细里跳到别的作品之后这一节就不再显示（它讲的是最初那格，不是现在看着的这件作品）。 */}
    {!view && !!item.banners?.length && <section aria-label={t('room.ui.detail_banner_section')}><h3>{t('room.ui.detail_banner_section')}</h3><ul>{item.banners.map((banner, index) => {
      const target = banner.definition;
      return <li key={`${banner.name}:${index}`}>{target
        ? <a className="reserve-link" href={`#card-${target.id}`} onClick={event => { event.preventDefault(); open(target); }}>{banner.name}</a>
        : <span>{banner.name}</span>}{target && <small>　{contentWorkLabel(target)}</small>}<small>　{t('room.ui.detail_banner_by', { name: banner.by })}</small></li>;
    })}</ul></section>}
    <h3>{t('room.ui.text_0.3')}</h3><p className="description-text">{renderParts(authorParts)}</p>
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
    {scriptsValid && (current.scripts.length > 0 || passive) && <>
      <button className="button secondary" aria-expanded={showBlocks} onClick={() => setShowBlocks(!showBlocks)}>{showBlocks ? t('room.ui.value_22') : t('room.ui.value_23')}</button>
      {showBlocks && <Suspense fallback={<p>{t('room.ui.text_3.2')}</p>}><GraphEditor key={current.definition?.id ?? current.title} readOnly definition={current.definition ?? { id: "inspection", kind: "card", cardType: current.cardType ?? "boost", name: current.title, description: current.description, author: "", revision: 1, scripts: current.scripts, cost: 0, level: 1, maxCopies: 1, hyper: false }} catalog={catalog} onReference={(kind, id) => { const found = resolve(kind, id); if (found) open(found); }} /></Suspense>}
    </>}
  </dialog>;
}
