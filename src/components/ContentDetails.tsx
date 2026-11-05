import { blockRenderer } from '../workshop/blockTypeHints';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Blockly, definitionToWorkspace, scriptsToWorkspace, setEffectWorkspaceDefinition } from '../workshop/blocks';
import { effectTextParts } from '../shared/effectText';
import { passiveProgram } from '../shared/effectRoots';
import { hasValidEffectScripts } from '../shared/content';
import { cardTypeLabel, DURATION_LABELS, PANEL_LABELS, passiveTargetLabel, STAT_LABELS } from '../shared/labels';
import type { CardType, Catalog, CharacterDefinition, Definition, MapDefinition, Panel, PanelType, ReserveDefinition, Script } from '../shared/types';
import { findReserve } from '../engine/reserves';
import { authoredReserveLinks, type ReserveTextPart } from '../shared/reserveLinks';
import { CharacterCard } from './CharacterCard';
import { BlockViewOptions, watchBlockView } from '../workshop/BlockViewOptions';

export interface Inspection { title: string; description: string; facts?: string; scripts: Script[]; scriptLabel?: string; cardType?: CardType; character?: CharacterDefinition; definition?: Definition }

export function inspectDefinition(definition: Definition): Inspection {
  let facts: string | undefined;
  if (definition.kind === 'card') facts = `${cardTypeLabel(definition)} · 等级 ${definition.level} · 费用 ${definition.cost} 星 · 携带上限 ${definition.maxCopies}`;
  if (definition.kind === 'reserve') facts = `${definition.stacking === 'cross' ? '交叉型' : '堆叠型'} · 按${DURATION_LABELS[definition.unit]}计时`;
  const passive = Object.entries(definition.passive ?? {}).filter(([, value]) => value !== 0);
  if (passive.length) facts = [facts, `${definition.kind === 'reserve' ? '每层常驻' : '常驻'} · 对象 ${passiveTargetLabel(definition.passiveTarget)} · ${passive.map(([key, value]) => `${STAT_LABELS[key]} ${value >= 0 ? '+' : ''}${value}`).join(' · ')}`].filter(Boolean).join(' · ');
  return { title: definition.name, description: definition.description, facts, scripts: definition.scripts, cardType: definition.kind === 'card' ? definition.cardType : undefined, character: definition.kind === 'character' ? definition : undefined, definition };
}

const panelRules: Record<PanelType, string> = {
  neutral: '没有格子效果。', bonus: '停下时掷骰，获得骰点乘以等级的星星。', drop: '停下时掷骰，失去骰点乘以等级的星星。',
  draw: '停下时抽牌。', warp: '停下时随机传送至另一普通传送格或传送移动格。', encounter: '停下时与随机野怪战斗。',
  home: '停下时恢复 1 HP 并检查 Norma。', boss: '停下时与仍存活的 Boss 战斗。', move: '停下时再次掷骰移动。',
  moveBonus: '停下时掷骰获得骰点乘以等级的星星，再掷骰移动。', moveDrop: '停下时掷骰失去骰点乘以等级的星星，再掷骰移动。',
  slide: '进入时返还本步的移动点。', ice: '进入时返还本步的移动点。', warpMove: '停下时尝试随机传送，再掷骰移动。',
  warpNode: '经过时可选择同组节点，保留剩余移动点。', goo: '进入时额外消耗一步移动点。',
  heal: '停下时恢复 HP。', damage: '停下时失去 HP。',
};

export function inspectPanel(map: MapDefinition, panel: Panel, type: PanelType, doubled = panel.multiplier === 2): Inspection {
  const count = doubled ? 2 : 1;
  const quantity = type === 'draw' ? `抽 ${count} 张牌。`
    : type === 'heal' || type === 'damage' ? `数值为 ${count} HP。`
    : type === 'bonus' || type === 'drop' ? `骰子数量为 ${count}。` : '';
  const group = type === 'warpNode' ? ` · 组别 ${(panel.warpGroup ?? 0) + 1}` : '';
  return {
    title: `${panel.label || panel.id} · ${PANEL_LABELS[type]}`, description: map.description,
    facts: `${panelRules[type]}${quantity} 出口 ${panel.exits.join('、')}${group}`,
    scripts: map.scripts, scriptLabel: '地图积木生成的效果文本（地图级事件）',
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
  const [history, setHistory] = useState<ReserveDefinition[]>([]);
  const reserve = history.at(-1);
  const current = reserve ? inspectDefinition(reserve) : item;
  const rootDefinition = item.definition;
  const resolve = useCallback((id: string) => (
    rootDefinition?.kind === 'card' ? rootDefinition.inlineReserves?.find(effect => effect.id === id) : undefined
  ) ?? (catalog ? findReserve(catalog, id) : undefined), [catalog, rootDefinition]);
  const openReserve = useCallback((effect: ReserveDefinition) => {
    setHistory(previous => previous.at(-1)?.id === effect.id ? previous : [...previous, effect]);
    setShowBlocks(false);
  }, []);
  const authorParts = authoredReserveLinks(current.description || '无。');
  const scriptsValid = hasValidEffectScripts(current.scripts);
  const passive = current.definition && passiveProgram(current.definition);
  const generatedParts = scriptsValid ? effectTextParts(current.scripts, current.cardType, passive) : ['效果脚本含失效参数或节点。'];
  const references = new Set<string>();
  if (current.definition?.kind === 'card') for (const effect of current.definition.inlineReserves ?? []) references.add(effect.id);
  for (const part of [...authorParts, ...generatedParts]) if (typeof part !== 'string') references.add(part.reserveId);
  const related = [...references].map(resolve).filter((effect): effect is ReserveDefinition => !!effect && effect.id !== reserve?.id);
  function renderParts(parts: ReserveTextPart[], useReserveName = false) {
    return parts.map((part, index) => {
      if (typeof part === 'string') return part;
      const effect = resolve(part.reserveId);
      if (!effect) return part.label;
      return <a key={index} className="reserve-link" href={`#reserve-${effect.id}`} onClick={event => { event.preventDefault(); openReserve(effect); }}>
        {useReserveName ? effect.name : part.label}
      </a>;
    });
  }
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { dialog.current?.scrollTo(0, 0); }, [reserve]);
  return <dialog className={`content-details ${closing ? 'is-closing' : ''}`} ref={dialog} aria-labelledby={heading} onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === 'details-leave') closeRef.current(); }} onClose={close} onCancel={event => { event.preventDefault(); requestClose(); }}>
    <header><h2 id={heading}>{current.title}</h2><button className="button secondary" onClick={requestClose} disabled={closing}>关闭明细</button></header>
    {reserve && <button className="button secondary" onClick={() => { setHistory(previous => previous.slice(0, -1)); setShowBlocks(false); }}>返回上一项</button>}
    {current.facts && <p>{current.facts}</p>}
    {current.character ? <CharacterCard character={current.character} /> : <><h3>作者说明</h3><p className="description-text">{renderParts(authorParts)}</p></>}
    <h3>{current.scriptLabel ?? '积木生成的效果文本'}</h3>
    <pre className="generated-effect">{renderParts(generatedParts, true)}</pre>
    {related.length > 0 && <section aria-label="相关储备效果"><h3>相关储备效果</h3><ul>{related.map(effect =>
      <li key={effect.id}><a className="reserve-link" href={`#reserve-${effect.id}`} onClick={event => { event.preventDefault(); openReserve(effect); }}>{effect.name}</a></li>)}</ul></section>}
    {scriptsValid && (current.scripts.length > 0 || passive) && <>
      <button className="button secondary" aria-expanded={showBlocks} onClick={() => setShowBlocks(!showBlocks)}>{showBlocks ? '收起效果积木' : '查看效果积木'}</button>
      {showBlocks && <ReadOnlyBlocks scripts={current.scripts} definition={current.definition} resolve={resolve} openReserve={openReserve} />}
    </>}
  </dialog>;
}

function ReadOnlyBlocks({ scripts, definition, resolve, openReserve }: {
  scripts: Script[]; definition?: Definition; resolve: (id: string) => ReserveDefinition | undefined; openReserve: (effect: ReserveDefinition) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!element.current) return;
    const workspace = Blockly.inject(element.current, {
      readOnly: true, media: '/blockly-media/', renderer: blockRenderer, sounds: false,
      move: { scrollbars: true, drag: true, wheel: true }, zoom: { controls: true, wheel: true, startScale: .8 },
    });
    if (definition) setEffectWorkspaceDefinition(workspace, definition);
    Blockly.serialization.workspaces.load(definition ? definitionToWorkspace(definition) : scriptsToWorkspace(scripts), workspace);
    for (const block of workspace.getAllBlocks(false)) {
      if (!['f_grant_reserve', 'f_end_reserve', 'f_reserve_layers', 'f_consume_reserve'].includes(block.type)) continue;
      const reserve = resolve(String(block.getFieldValue('RESERVE')));
      if (!reserve) continue;
      block.setFieldValue(reserve.name, 'RESERVE');
      const root = block.getSvgRoot();
      root.classList.add('reserve-block-link');
      root.setAttribute('role', 'link');
      root.setAttribute('tabindex', '0');
      root.setAttribute('aria-label', `查看储备效果 ${reserve.name}`);
      root.addEventListener('click', event => { event.stopPropagation(); openReserve(reserve); });
      root.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); openReserve(reserve); }
      });
    }
    const observer = new ResizeObserver(() => Blockly.svgResize(workspace));
    observer.observe(element.current);
    const unwatchView = watchBlockView(workspace);
    return () => { unwatchView(); observer.disconnect(); workspace.dispose(); };
  }, [scripts, definition, resolve, openReserve]);
  return <><BlockViewOptions /><div ref={element} className="readonly-blocks" aria-label="只读效果积木" /></>;
}
