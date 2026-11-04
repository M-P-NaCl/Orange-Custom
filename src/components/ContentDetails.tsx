import { useEffect, useId, useRef, useState } from 'react';
import { Blockly, scriptsToWorkspace } from '../workshop/blocks';
import { effectText } from '../shared/effectText';
import { CARD_LABELS, PANEL_LABELS } from '../shared/labels';
import type { CardType, Definition, MapDefinition, Panel, PanelType, Script } from '../shared/types';

export interface Inspection { title: string; description: string; facts?: string; scripts: Script[]; scriptLabel?: string; cardType?: CardType }

export function inspectDefinition(definition: Definition): Inspection {
  let facts: string | undefined;
  if (definition.kind === 'card') facts = `${CARD_LABELS[definition.cardType]} · 等级 ${definition.level} · 费用 ${definition.cost} 星 · 携带上限 ${definition.maxCopies}`;
  if (definition.kind === 'character') facts = `HP ${definition.hp} · ATK ${definition.atk} · DEF ${definition.def} · EVA ${definition.eva} · REC ${definition.rec}`;
  return { title: definition.name, description: definition.description, facts, scripts: definition.scripts, cardType: definition.kind === 'card' ? definition.cardType : undefined };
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

export function ContentDetails({ item, close }: { item: Inspection; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [showBlocks, setShowBlocks] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog className="content-details" ref={dialog} aria-labelledby={heading} onClose={close}>
    <header><h2 id={heading}>{item.title}</h2><button className="button secondary" onClick={close}>关闭明细</button></header>
    {item.facts && <p>{item.facts}</p>}
    <h3>作者说明</h3><p className="description-text">{item.description || '无。'}</p>
    <h3>{item.scriptLabel ?? '积木生成的效果文本'}</h3>
    <pre className="generated-effect">{effectText(item.scripts, item.cardType)}</pre>
    {item.scripts.length > 0 && <>
      <button className="button secondary" aria-expanded={showBlocks} onClick={() => setShowBlocks(!showBlocks)}>{showBlocks ? '收起效果积木' : '查看效果积木'}</button>
      {showBlocks && <ReadOnlyBlocks scripts={item.scripts} />}
    </>}
  </dialog>;
}

function ReadOnlyBlocks({ scripts }: { scripts: Script[] }) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!element.current) return;
    const workspace = Blockly.inject(element.current, {
      readOnly: true, media: '/blockly-media/', renderer: 'zelos', sounds: false,
      move: { scrollbars: true, drag: true, wheel: true }, zoom: { controls: true, wheel: true, startScale: .8 },
    });
    Blockly.serialization.workspaces.load(scriptsToWorkspace(scripts), workspace);
    const observer = new ResizeObserver(() => Blockly.svgResize(workspace));
    observer.observe(element.current);
    return () => { observer.disconnect(); workspace.dispose(); };
  }, [scripts]);
  return <div ref={element} className="readonly-blocks" aria-label="只读效果积木" />;
}
