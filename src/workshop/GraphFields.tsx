import { RegionReferenceField } from './RegionReferenceField';
import { RegionConfig } from './RegionConfig';
import { WorkPicker } from '../components/WorkPicker';
import { nodeConfigFields } from '../shared/graph/configuration';
// DEV-228（真人 2026-12-21）：「自定义特效」节点属性页上的三块代码框（css／markup／script）
// 与实时预览、AI 编写两件工具。代码框走等宽多行档；工具在 customEffectTools 那一份里。
import { CustomEffectTools } from './CustomEffectTools';
const CUSTOM_CODE_KEYS = new Set(['css', 'markup', 'script']);
// FB-056：属性页里那句「空条件」提示要与引擎判定用同一个判据，别在这儿重写一遍「什么算填了」。
import { cardUseFilterIsEmpty, type CardUseFilter } from '../shared/cardUseRules';
// 动态费用（真人 2026-11-19）：那三个入参端口的 ID、显示名与类型只在 shared/cardCost.ts 写一份，这里照它补端口。
import { COST_PARAMETERS, createCostParameter } from '../shared/cardCost';
import { tx, tp } from '../shared/text';
import { HelpTip } from '../components/HelpTip';
export { nodeConfigFields } from '../shared/graph/configuration';
import { useEffect, useRef, useState } from 'react';
import { NodeHelp } from './NodeHelp';
import { nodePresentation } from './nodePresentation';
import { objectProperties } from '../shared/graph/registry';
import { objectLabels, t, typeLabel, graphId, isReference, constantDefault, type TypeDescriptor, type EffectGraphDocument, type EffectGraph, type GraphNode, type ObjectKind, type GraphTriggerLocation } from '../shared/graph/types';
import type { CardType, Catalog, ReserveDefinition, Value } from '../shared/types';
import { displayValue, isInfinite } from '../shared/effectValues';
import { HOOK_LABELS, PANEL_LABELS, STAT_LABELS, DICE_PURPOSES, DAMAGE_SCOPE_LABELS } from '../shared/labels';
import type { Hook } from '../shared/types';

export function InlineValue({ value, type, change, document, depth = 0 }: { value: Value; type: TypeDescriptor; change: (value: Value) => void; document?: EffectGraphDocument; depth?: number }) {
  if (depth > 8) return <span>{tx('workshop.text_0.3')}</span>;
  if (type.kind === 'music') return <span className="subtle">{tx('music.only_property')}</span>;
  if (type.kind === 'optional') return <div><label><input type="checkbox" checked={value !== null} onChange={e => change(e.target.checked ? defaultValue(type.item, document) : null)} />{tx('workshop.jsx.65')}</label>{value !== null && <InlineValue value={value} type={type.item} change={change} document={document} depth={depth + 1} />}</div>;
  if (type.kind === 'list') return <div>{(Array.isArray(value) ? value : []).map((v, i, values) => <div key={i}><InlineValue value={v} type={type.item} document={document} depth={depth + 1} change={next => change(values.map((old, index) => index === i ? next : old))} /><button onClick={() => change(values.filter((_, index) => index !== i))}>{tx('workshop.jsx.66')}</button></div>)}<button onClick={() => change([...(Array.isArray(value) ? value : []), defaultValue(type.item, document)].slice(0, 256))}>{tx('workshop.jsx.67')}</button></div>;
  if (type.kind === 'record') { const record = document?.records.find(r => r.id === type.id); return <div>{record?.fields.map(field => <label key={field.id}>{field.label}<InlineValue value={value && typeof value === 'object' && '$record' in value ? value.fields[field.id] : field.default} type={field.type} document={document} depth={depth + 1} change={next => change({ $record: type.id, fields: { ...Object.fromEntries(record.fields.map(f => [f.id, f.default])), ...(value && typeof value === 'object' && '$record' in value ? value.fields : {}), [field.id]: next } })} /></label>)}</div>; }
  if (type.kind === 'object') return <input aria-label={tx('workshop.arialabel.14')} placeholder={tx('workshop.placeholder.6')} value={isReference(value) ? value.id : ''} onChange={e => change({ $ref: type.object, id: e.target.value })} />;
  if (type.kind === 'enum') return <select value={String(value)} onChange={e => change(e.target.value)}>{type.values.map(v => <option key={v}>{v}</option>)}</select>;
  if (type.kind === 'boolean' || typeof value === 'boolean') return <input className="nodrag nowheel" aria-label={tx('workshop.arialabel.15')} type="checkbox" checked={!!value} onChange={e => change(e.target.checked)} />;
  if (type.kind === 'number' || type.kind === 'finite' || type.kind === 'any' && (typeof value === 'number' || isInfinite(value))) return <NumericValue value={value} allowInfinity={type.kind !== 'finite'} change={change} />;
  return <input className="nodrag nowheel inline-value" aria-label={tx('workshop.arialabel.16')} value={displayValue(value)} onChange={e => {
    const text = e.target.value;
    if (type.kind === 'number' && ['∞', '+∞', '-∞', '−∞'].includes(text)) change({ infinity: text.startsWith('-') || text.startsWith('−') ? -1 : 1 });
    else if (type.kind === 'finite' || type.kind === 'number' || type.kind === 'any' && typeof value === 'number') { if (text === '' || Number.isFinite(Number(text))) change(Number(text)); }
    else change(text);
  }} />;
}
function NumericValue({ value, allowInfinity, change }: { value: Value; allowInfinity: boolean; change: (value: Value) => void }) {
  const [draft, setDraft] = useState(displayValue(value));
  const lastFinite = useRef(typeof value === 'number' ? value : 0);
  const displayed = displayValue(value), infinite = isInfinite(value) ? value.infinity : undefined;
  useEffect(() => { setDraft(displayed); if (typeof value === 'number') lastFinite.current = value; }, [displayed, value]);
  return <div className="numeric-value nodrag nowheel nopan"><input className="inline-value" aria-label={tx('workshop.arialabel.16')} value={draft} disabled={infinite !== undefined} onBlur={() => setDraft(displayed)} onChange={e => {
    const text = e.target.value; setDraft(text);
    if (allowInfinity && ['∞', '+∞', '-∞', '−∞'].includes(text)) change({ infinity: text.startsWith('-') || text.startsWith('−') ? -1 : 1 });
    else if (text.trim() !== '' && Number.isFinite(Number(text))) change(Number(text));
  }} />{allowInfinity && <span className="infinity-options">{([1, -1] as const).map(sign => <label key={sign} title={sign === 1 ? tx('workshop.value_0.3') : tx('workshop.value_1.2')}><input type="checkbox" aria-label={sign === 1 ? tx('workshop.value_0.3') : tx('workshop.value_1.2')} checked={infinite === sign} onChange={e => change(e.target.checked ? { infinity: sign } : lastFinite.current)} />{sign === 1 ? '+∞' : '−∞'}</label>)}</span>}</div>;
}
const typeChoices = [
  { label: tx('workshop.value_4.2'), type: t.number }, { label: tx('workshop.value_5.2'), type: t.finite }, { label: tx('workshop.value_6.2'), type: t.boolean }, { label: tx('workshop.value_7.2'), type: t.text }, { label: tx('music.label'), type: t.music },
  ...Object.entries(objectLabels).map(([kind, label]) => ({ label, type: t.object(kind as ObjectKind) })),
];
export function TypePicker({ value, document, change }: { value: TypeDescriptor; document: EffectGraphDocument; change: (t: TypeDescriptor) => void }) {
  const wrapped = value.kind === 'list' || value.kind === 'optional', inner = wrapped ? value.item : value;
  const choices = [...typeChoices, ...document.records.map(r => ({ label: r.name, type: { kind: 'record', id: r.id } as TypeDescriptor }))];
  return <div className="type-picker"><select aria-label={tx('workshop.arialabel.17')} value={wrapped ? value.kind : 'value'} onChange={e => change(e.target.value === 'value' ? inner : { kind: e.target.value as 'list' | 'optional', item: inner })}><option value="value">{tx('workshop.text_1.3')}</option><option value="list">{tx('workshop.text_2.2')}</option><option value="optional">{tx('workshop.text_3.2')}</option></select><select aria-label={tx('workshop.arialabel.18')} value={JSON.stringify(inner)} onChange={e => { const type = JSON.parse(e.target.value) as TypeDescriptor; change(wrapped ? { kind: value.kind, item: type } : type); }}>{choices.map(choice => <option key={choice.label} value={JSON.stringify(choice.type)}>{choice.label}</option>)}</select></div>;
}
export function defaultValue(type: TypeDescriptor, document?: EffectGraphDocument): Value { return type.kind === 'record' ? { $record: type.id, fields: structuredClone(Object.fromEntries(document?.records.find(r => r.id === type.id)?.fields.map(f => [f.id, f.default]) ?? [])) } : type.kind === 'text' ? '' : type.kind === 'enum' ? type.values[0] ?? '' : type.kind === 'boolean' ? false : type.kind === 'list' ? [] : type.kind === 'optional' || type.kind === 'object' || type.kind === 'music' ? null : 0; }

export function NodeConfig({ node, graph, document, catalog, ownInlineReserves, change, changeValue }: { node: GraphNode; graph: EffectGraph; document: EffectGraphDocument; catalog?: Catalog; ownInlineReserves: readonly ReserveDefinition[]; change: (key: string, value: unknown) => void; changeValue: (key: string, value: Value) => void }) {
  const { options, labels, spec, issue, config } = nodeConfigFields(node, graph, document);
  return <><NodeHelp spec={spec} config={config} graph={graph} />{issue && <p role="status">{issue}</p>}{(node.type === 'variable' || node.type === 'setVariable') && !document.variables.length && <p>{tx('workshop.text_4.2')}</p>}{node.type === 'selectArea' && <RegionConfig config={node.config} save={value => change('regionConfiguration', value)} />}{Object.entries(node.type === 'selectArea' ? {} : node.type === 'action:adjustDamage' ? Object.fromEntries(Object.entries(config).filter(([key]) => key !== 'scopes')) : config).map(([key, value]) => <label key={key}>{labels[key] ?? key}{(key === 'ranges' || key === 'cases') && Array.isArray(value) ? <BranchFields kind={key} value={value} change={next => change(key, next)} /> : Object.hasOwn(options, key) ? <ConfigSelect label={labels[key] ?? key} value={value} options={options[key]} change={value => change(key, value)} emptyLabel={EMPTY_LABELS[key]} /> : CUSTOM_CODE_KEYS.has(key) ? <textarea className="custom-code nodrag nowheel nopan" aria-label={labels[key] ?? key} rows={6} value={String(value ?? '')} onChange={e => change(key, e.target.value)} /> : typeof value === 'boolean' ? <input type="checkbox" checked={value} onChange={e => change(key, e.target.checked)} /> : <input value={typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')} onChange={e => { if (typeof value === 'number') change(key, Number(e.target.value)); else if (typeof value === 'object') { try { change(key, JSON.parse(e.target.value)); } catch { /* preserve last valid input */ } } else change(key, e.target.value); }} />}</label>)}{node.type === 'action:customEffect' && <HelpTip text={tx('graph.hint.custom_effect')} />}{node.type === 'action:customEffect' && <CustomEffectTools config={config} change={change} />}{/* 真人 2026-11-28：那颗「项目类型」下拉的口径就地写明（任意＝按第 1 项推、选定类型后每项都得填），与 FB-036 那一类就地提示同一种做法。 */}{node.type === 'list' && <HelpTip text={tx('graph.hint.list_item_type')} />}{node.type === 'action:restrictCardUse' && cardUseFilterIsEmpty(config as CardUseFilter) && <HelpTip text={config.mode === 'canOnly' ? tx('graph.hint.card_can_only_empty') : tx('graph.hint.card_cannot_empty')} />}{node.type === 'action:adjustCardCost' && <HelpTip text={tx('graph.hint.card_cost_merge')} />}{(node.type === 'action:restrictCardUse' || node.type === 'action:adjustCardCost') && <HelpTip text={tx('graph.hint.card_condition')} />}{/* 「可选」的玩家选择：勾上之后节点多出「已选择 / 未选择 / 然后」三个出口，这条口径就地写明（与 FB-036 那一类就地提示同一做法）。 */}{node.type === 'choose' && config.optional === true && <HelpTip text={tx('graph.hint.choose_optional')} />}{/* DEV-295（真人 2026-12-31）：「目标检测/升级」的「无视目标」口径就地写明（与「可选」那颗同一种就地提示做法）。 */}{node.type === 'action:normaCheck' && config.ignoreGoal === true && <HelpTip text={tx('graph.hint.norma_ignore_goal')} />}{/* FB-058（真人 11-12 18:16）：这颗节点与「常驻属性修正」只差在结算位置——不写清「固定」不是加法，作者连上两条就会发现读数和想的不是一回事。就地写明，与 FB-036 那两条提示同一类做法。 */}{node.type === 'action:fixStat' && <HelpTip text={tx('graph.hint.stat_fix_rule')} />}{(node.type === 'action:passiveModifier' && String(config.stat ?? '').startsWith('dice') || node.type === 'action:restrictDiceFaces') && <DiceChecks config={config} change={change} faces={node.type === 'action:restrictDiceFaces'} />}{/* FB-131（真人 2026-12-05）：「伤害调整」的范围勾选与那条合并顺序提示——与 DiceChecks / card_cost_merge 同一类就地做法；范围那一行不进上面的通用 map（勾选框就是它的控件，JSON 文本框只会碍事）。 */}{node.type === 'action:adjustDamage' && <ScopeChecks config={config} change={change} />}{node.type === 'action:adjustDamage' && <HelpTip text={tx('graph.hint.damage_merge')} />}{node.type === 'action:passiveModifier' && <HelpTip text={tx('graph.hint.stat_merge')} />}{spec?.inputs.filter(p => p.type.kind !== 'exec').map(p => <div className="inspector-input" key={p.id}><strong>{p.label}</strong><small>{typeLabel(p.type)}</small>{graph.edges.some(e => e.target === node.id && e.targetPort === p.id) ? <span>{tx('workshop.text_5.2')}</span> : node.type === 'selectArea' && ['origin','end'].includes(p.id) ? <RegionReferenceField key={node.id + p.id} label={p.label} value={node.values[p.id] ?? null} change={value => changeValue(p.id,value)} /> : (p.type.kind === 'object' || p.type.kind === 'optional' && p.type.item.kind === 'object') && catalog ? <ObjectConstant type={p.type} catalog={catalog} ownInlineReserves={ownInlineReserves} label={p.label} value={node.values[p.id] ?? p.default ?? null} change={value => changeValue(p.id, value)} /> : node.type !== 'properties' && ['number', 'finite', 'text', 'boolean', 'any', 'optional', 'list', 'enum'].includes(p.type.kind) ? <InlineValue type={p.type} value={node.values[p.id] ?? p.default ?? defaultValue(p.type)} change={value => changeValue(p.id, value)} /> : <span>{tx('workshop.text_6.2')}</span>}</div>)}{node.type === 'literal' && (() => { const type = spec.outputs[0]?.type ?? t.any; return <div className="inspector-input"><strong>{tx('node.exec_in_value')}</strong><small>{typeLabel(type)}</small>{isContentType(type) && catalog
  // 真人 2026-11-28：常量钉的是作品时，属性页与节点里给同一份「选择作品…」下拉（与别的作品定义端口一致）。
  ? <ObjectConstant type={type} catalog={catalog} ownInlineReserves={ownInlineReserves} label={tx('node.exec_in_value')} value={node.values.value ?? null} change={value => changeValue('value', value)} />
  : <InlineValue type={type} value={node.values.value ?? constantDefault(type)} change={value => changeValue('value', value)} />}</div>; })()}</>;
}

function ConfigSelect({ label, value, options, change, readOnly, emptyLabel }: { label: string; value: unknown; options: [string, string][]; change: (value: string) => void; readOnly?: boolean; emptyLabel?: string }) {
  return <select className="nodrag nowheel nopan" aria-label={label} disabled={readOnly} value={String(value ?? '')} onChange={e => change(e.target.value)}><option value="">{emptyLabel ?? (options.length ? tx('workshop.s183') : tx('workshop.s184'))}</option>{!!value && !options.some(([id]) => id === String(value)) && <option value={String(value)} disabled>{tx('workshop.text_7.2')}</option>}{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>;
}
// 「卡片条件」那颗下拉的空档要写「不筛选」（真人 2026-12-09 追加：默认情况显示成「不筛选」），
// 不是别的下拉共用的「请选择」——这颗字段的空档本身就是一个有意义的取值。
const EMPTY_LABELS: Record<string, string> = { conditionGraphId: tx('graph.option.card_condition_none') };
export function NodeConfigSelects({ node, graph, document, change, readOnly }: { node: GraphNode; graph: EffectGraph; document: EffectGraphDocument; change: (key: string, value: unknown) => void; readOnly?: boolean }) {
  const { options, labels, config } = nodeConfigFields(node, graph, document);
  const fields = Object.entries(config).filter(([key]) => Object.hasOwn(options, key));
  const diceChecks = node.type === 'action:passiveModifier' && String(config.stat ?? '').startsWith('dice') || node.type === 'action:restrictDiceFaces';
  // FB-131：「伤害调整」的范围勾选也同时出现在节点内（与骰子那两组同一位置）；方向与运算两颗下拉
  // 本来就在 config 下拉那一列里（nodeDefinition 的 configOptions 供候选）。
  const scopeChecks = node.type === 'action:adjustDamage';
  return fields.length || diceChecks || scopeChecks ? <div className="node-config-selects nodrag nopan">{fields.map(([key, value]) => <label key={key}><span>{labels[key] ?? key}</span><ConfigSelect label={labels[key] ?? key} value={value} options={options[key]} change={value => change(key, value)} readOnly={readOnly} emptyLabel={EMPTY_LABELS[key]} /></label>)}{diceChecks && <DiceChecks config={config} change={change} compact faces={node.type === 'action:restrictDiceFaces'} />}{scopeChecks && <ScopeChecks config={config} change={change} compact />}</div> : null;
}

// FB-021：骰子类常驻修正的「投掷场合 / 可投点数」勾选框，节点内与右侧属性面板同时提供。
function DiceChecks({ config, change, compact, faces }: { config: Record<string, unknown>; change: (key: string, value: unknown) => void; compact?: boolean; faces?: boolean }) {
  const toggle = (key: string, item: string, on: boolean) => { const next = new Set(Array.isArray(config[key]) ? (config[key] as unknown[]).map(String) : []); if (on) next.add(item); else next.delete(item); change(key, [...next].sort()); };
  const checked = (key: string) => Array.isArray(config[key]) ? (config[key] as unknown[]).map(String) : [];
  return <fieldset className={`dice-checks ${compact ? 'compact' : ''} nodrag nowheel nopan`} onClick={e => e.stopPropagation()}>
    <div className="dice-check-group"><span>{tx('workshop.text_8.2')}</span>{DICE_PURPOSES.map(purpose => <label key={purpose} title={purpose}><input type="checkbox" checked={checked('purposes').includes(purpose)} onChange={e => toggle('purposes', purpose, e.target.checked)} />{purpose}</label>)}</div>
    {(faces || config.stat === 'diceFaces') && <div className="dice-check-group"><span>{tx('workshop.text_9.2')}</span>{['1', '2', '3', '4', '5', '6'].map(face => <label key={face}><input type="checkbox" checked={checked('faces').includes(face)} onChange={e => toggle('faces', face, e.target.checked)} />{tx('room.ui.bodytail.5', { p0: face })}</label>)}</div>}
  </fieldset>;
}

// FB-131：「伤害调整」的适用范围勾选（攻击伤害 / 效果伤害），节点内与右侧属性面板同时提供，
// 与 DiceChecks 同一形状、同一套样式（复用 .dice-checks）。范围存代码（'attack' / 'effect'），
// 显示名走 DAMAGE_SCOPE_LABELS；全不勾＝两类通用，那句口径写在字段名里。
function ScopeChecks({ config, change, compact }: { config: Record<string, unknown>; change: (key: string, value: unknown) => void; compact?: boolean }) {
  const checked = Array.isArray(config.scopes) ? (config.scopes as unknown[]).map(String) : [];
  const toggle = (item: string, on: boolean) => { const next = new Set(checked); if (on) next.add(item); else next.delete(item); change('scopes', [...next].sort()); };
  return <fieldset className={`dice-checks scope-checks ${compact ? 'compact' : ''} nodrag nowheel nopan`} onClick={e => e.stopPropagation()}>
    <div className="dice-check-group"><span>{tx('graph.field_label.damage_scopes')}</span>{Object.entries(DAMAGE_SCOPE_LABELS).map(([id, label]) => <label key={id} title={label}><input type="checkbox" checked={checked.includes(id)} onChange={e => toggle(id, e.target.checked)} />{label}</label>)}</div>
  </fieldset>;
}

export function isContentType(type: TypeDescriptor): boolean {
  const inner = type.kind === 'optional' ? type.item : type;
  return inner.kind === 'object' && ['cardDefinition', 'character', 'map', 'reserveDefinition'].includes(inner.object);
}
export function ObjectConstant({ type, catalog, ownInlineReserves, label, value, change }: { type: TypeDescriptor; catalog: Catalog; ownInlineReserves: readonly ReserveDefinition[]; label: string; value: Value; change: (value: Value) => void }) {
  // DEV-188：原先那颗「选择作品…」原生下拉换成触发按钮＋通用作品选择窗口（单选模式）。
  // 候选池的构造一字不动（作品定义四种 kind；储备定义＝目录储备＋本作品卡内储备）；
  // 当前值不在池里时，旧版是那颗禁用 option，新版由窗口钉一行禁用项保住它，触发按钮上写「作品已缺失」。
  const [picking, setPicking] = useState(false);
  const inner = type.kind === 'optional' ? type.item : type;
  if (inner.kind !== 'object') return null;
  const definitions = inner.object === 'cardDefinition' ? Object.values(catalog.cards) : inner.object === 'character' ? Object.values(catalog.characters) : inner.object === 'map' ? Object.values(catalog.maps) : inner.object === 'reserveDefinition' ? [...Object.values(catalog.reserves ?? {}), ...ownInlineReserves] : null;
  if (!definitions) return <span>{tx('workshop.jsxp.6', { p0: tp(type.kind === 'optional' ? tx('workshop.value_8.2') : '') })}</span>;
  const currentId = isReference(value) ? value.id : null;
  const current = currentId ? definitions.find(definition => definition.id === currentId) : undefined;
  const display = !currentId ? (type.kind === 'optional' ? tx('workshop.value_9.2') : tx('workshop.value_10.2'))
    : current ? current.name
    : tx(inner.object === 'reserveDefinition' ? 'workshop.reserve_unavailable' : 'workshop.jsxp.7', { p0: tp(currentId) });
  return <>
    <button type="button" className={`content-value work-picker-trigger nodrag nowheel nopan ${currentId && !current ? 'is-missing' : current ? 'is-filled' : ''}`} aria-haspopup="dialog" aria-label={label} disabled={!definitions.length && !currentId} onClick={() => setPicking(true)}>{display}</button>
    {picking && <WorkPicker mode="single" title={label} entries={definitions.map(definition => ({ definition }))} catalog={catalog} initialSelection={currentId} allowClear onConfirm={next => change(next.length ? { $ref: inner.object, id: next[0].id } : null)} onClose={() => setPicking(false)} />}
  </>;
}

function BranchFields({ kind, value, change }: { kind: 'ranges' | 'cases'; value: unknown[]; change: (value: unknown[]) => void }) {
  return <div>{value.map((item, i) => <div className="branch-field" key={i}>{kind === 'cases' ? <input aria-label={tx('workshopx.9281', { p0: i + 1 })} value={String(item)} onChange={e => change(value.map((v, j) => j === i ? e.target.value : v))} /> : (['label', 'min', 'max'] as const).map(key => <label key={key}>{key === 'label' ? tx('workshop.s185') : key === 'min' ? tx('workshop.s186') : tx('workshop.s187')}<input aria-label={tx('workshopx.9309', { p0: i + 1, p1: key === 'label' ? tx('workshopx.9306') : key === 'min' ? tx('workshopx.9307') : tx('workshopx.9308') })} type={key === 'label' ? 'text' : 'number'} value={String((item as Record<string, unknown>)[key] ?? '')} onChange={e => change(value.map((v, j) => j === i ? { ...(v as object), [key]: key === 'label' ? e.target.value : Number(e.target.value) } : v))} /></label>)}<button onClick={() => change(value.filter((_, j) => j !== i))}>{tx('workshop.jsx.68')}</button></div>)}<button disabled={value.length >= 16} onClick={() => change([...value, kind === 'cases' ? tx('workshopx.9294', { p0: value.length + 1 }) : { label: tx('workshop.s188'), min: 0, max: 0 }])}>{tx('workshop.jsx.69')}</button></div>;
}

export type GraphMutation = (edit: (document: EffectGraphDocument, graph: EffectGraph | undefined) => void, semantic?: boolean, remember?: boolean) => void;
function graphKindLabel(kind: EffectGraph['kind']) {
  if (kind === 'passive') return tx('workshop.graph.kind.passive');
  if (kind === 'procedure') return tx('workshop.graph.kind.procedure');
  if (kind === 'function') return tx('workshop.graph.kind.function');
  return '';
}
/**
 * 动态费用（真人 2026-11-19 提的这条，复验又改成「这张图与功能绑死、自动生成、不能删除」）。
 * 这张「费用计算」子图是这张卡**专属**的：第一次勾上「费用来自动态计算」时由工坊自动生成，
 * 三个入参端口与那个数值输出都预先备好（默认还把「卡面费用」接到了输出上）。
 * 端口绑的是 **ID**（写死在 `shared/cardCost.ts`，引擎按 ID 喂值），所以作者改显示名不会断线；
 * 那颗「补回费用参数」是留给作者不小心删掉某个端口用的。删除按钮对这张图是禁的，原因写在上面一句里。
 */
function CostGraphPanel({ graph, mutate }: { graph: EffectGraph; mutate: GraphMutation }) {
  const missing = COST_PARAMETERS.filter(parameter => !graph.inputs.some(port => port.id === parameter.id));
  return <>
    <p className="subtle" role="status">{tx('workshop.cost.is_cost_graph')}<HelpTip text={tx('workshop.cost.delete_locked')} /></p>
    {COST_PARAMETERS.map(parameter => <p key={parameter.id} className="subtle"><code>{parameter.id}</code> · {parameter.label}：{parameter.description}</p>)}
    <p className="subtle">{missing.length ? tx('workshop.cost.params_missing') : tx('workshop.cost.params_ready')}</p>
    {!!missing.length && <button onClick={() => mutate((_, g) => { if (!g) return; for (const parameter of missing) g.inputs.push(createCostParameter(parameter.id)); })}>{tx('workshop.cost.add_params')}</button>}
  </>;
}
export function SchemaPanel({ panel, graph, document, mutate, add, reserve, card, cardType, publicEntryId, costGraphId }: { publicEntryId?: string; costGraphId?: string; panel: 'variables' | 'records' | 'signature'; graph?: EffectGraph; document: EffectGraphDocument; mutate: GraphMutation; add: (type: string, config?: Record<string, unknown>) => void; reserve: boolean; card: boolean; cardType?: CardType }) {
  if (panel === 'signature') return graph ? <>{graph.kind !== 'event' && <p className="subtle" role="status">{graphKindLabel(graph.kind)}</p>}{graph.kind === 'event' && <label>{tx('workshop.text_10.2')}<select value={graph.hook} onChange={e => mutate((_, g) => { if (g) { g.hook = e.target.value as Hook; g.name = HOOK_LABELS[g.hook]; } })}>{Object.entries(HOOK_LABELS).map(([hook, label]) => <option key={hook} value={hook}>{label}</option>)}</select></label>}<label>{tx('workshop.text_11.2')}<input value={graph.name} onChange={e => mutate((_, g) => { if (g) g.name = e.target.value; }, false)} /></label>{graph.kind === 'event' && (cardType === 'banner' || cardType === 'field') && graph.hook !== 'onPlay' && graph.hook !== 'onAcquire' && <label>{tx('workshop.graph_trigger_location')}<select value={graph.triggerLocation ?? 'field'} onChange={e => mutate((_, g) => { if (g) g.triggerLocation = e.target.value as GraphTriggerLocation; })}><option value="field">{tx('workshop.graph_trigger_location_field')}</option><option value="hand">{tx('workshop.graph_trigger_location_hand')}</option></select></label>}{['function', 'procedure'].includes(graph.kind) && <>{(['inputs', 'outputs'] as const).map(key => <div key={key}><h4>{key === 'inputs' ? tx('workshop.s189') : tx('workshop.s190')}</h4>{graph[key].map(p => <div className="schema-field" key={p.id}><input aria-label={tx('workshop.arialabel.19')} value={p.label} onChange={e => mutate((_, g) => { g![key].find(v => v.id === p.id)!.label = e.target.value; })} /><TypePicker value={p.type} document={document} change={type => mutate((_, g) => { g![key].find(v => v.id === p.id)!.type = type; })} /><button onClick={() => mutate((_, g) => { g![key] = g![key].filter(v => v.id !== p.id); })}>{tx('workshop.jsx.70')}</button></div>)}<button onClick={() => mutate((_, g) => { g![key].push({ id: graphId('p'), label: tx('workshop.s191'), type: t.number }); })}>{tx('workshop.jsx.71')}</button></div>)}</>}{graph.kind === 'function' && graph.id === costGraphId && <CostGraphPanel graph={graph} mutate={mutate} />}<button className="danger" disabled={graph.id === publicEntryId || graph.id === costGraphId} onClick={() => { if (confirm(tx('workshop.s192'))) mutate(doc => { doc.graphs = doc.graphs.filter(g => g.id !== graph.id); }); }}>{tx('workshop.jsx.72')}</button></> : null;
  if (panel === 'variables') return <><button onClick={() => mutate(doc => doc.variables.push({ id: graphId('v'), name: tx('workshop.s193'), type: t.number, scope: 'local', default: 0 }))}>{tx('workshop.jsx.73')}</button>{document.variables.map(v => <div className="schema-field" key={v.id}><input aria-label={tx('workshop.arialabel.20')} value={v.name} onChange={e => mutate(doc => { doc.variables.find(x => x.id === v.id)!.name = e.target.value; })} /><TypePicker value={v.type} document={document} change={type => mutate(doc => { const item = doc.variables.find(x => x.id === v.id)!; item.type = type; item.default = defaultValue(type, document); })} /><select aria-label={tx('workshop.arialabel.21')} value={v.scope} onChange={e => mutate(doc => { doc.variables.find(x => x.id === v.id)!.scope = e.target.value as typeof v.scope; })}><option value="local">{tx('workshop.text_12.2')}</option>{!publicEntryId && <option value="memory">{tx('workshop.text_13.2')}</option>}{reserve && <option value="reserve">{tx('workshop.text_14.2')}</option>}{card && <option value="card">{tx('workshop.text_15.2')}</option>}</select><InlineValue document={document} value={v.default} type={v.type} change={value => mutate(doc => { doc.variables.find(x => x.id === v.id)!.default = value; })} /><div><button onClick={() => add('variable', { variableId: v.id })}>{tx('workshop.jsx.74')}</button><button onClick={() => add('setVariable', { variableId: v.id })}>{tx('workshop.jsx.75')}</button><button onClick={() => mutate(doc => { doc.variables = doc.variables.filter(x => x.id !== v.id); })}>{tx('workshopx.9299')}</button></div></div>)}</>;
  return <><button onClick={() => mutate(doc => doc.records.push({ id: graphId('r'), name: tx('workshop.s194'), fields: [] }))}>{tx('workshop.jsx.76')}</button>{document.records.map(r => <div className="schema-field" key={r.id}><input aria-label={tx('workshop.arialabel.22')} value={r.name} onChange={e => mutate(doc => { doc.records.find(x => x.id === r.id)!.name = e.target.value; })} />{r.fields.map(f => <div className="schema-field" key={f.id}><input aria-label={tx('workshop.arialabel.23')} value={f.label} onChange={e => mutate(doc => { doc.records.find(x => x.id === r.id)!.fields.find(x => x.id === f.id)!.label = e.target.value; })} /><TypePicker value={f.type} document={document} change={type => mutate(doc => { const item = doc.records.find(x => x.id === r.id)!.fields.find(x => x.id === f.id)!; item.type = type; item.default = defaultValue(type, document); })} /><InlineValue document={document} value={f.default} type={f.type} change={value => mutate(doc => { doc.records.find(x => x.id === r.id)!.fields.find(x => x.id === f.id)!.default = value; })} /><button onClick={() => add('field', { recordId: r.id, field: f.id })}>{tx('workshop.jsx.77')}</button><button onClick={() => add('updateField', { recordId: r.id, field: f.id })}>{tx('workshop.jsx.78')}</button><button onClick={() => mutate(doc => { const record = doc.records.find(x => x.id === r.id)!; record.fields = record.fields.filter(x => x.id !== f.id); })}>{tx('workshop.jsx.79')}</button></div>)}<button onClick={() => mutate(doc => { doc.records.find(x => x.id === r.id)!.fields.push({ id: graphId('f'), label: tx('workshop.s195'), type: t.number, default: 0 }); })}>{tx('workshop.jsx.80')}</button><button onClick={() => add('record', { recordId: r.id })}>{tx('workshop.jsx.81')}</button><button onClick={() => mutate(doc => { doc.records = doc.records.filter(x => x.id !== r.id); })}>{tx('workshop.jsx.82')}</button></div>)}</>;
}
