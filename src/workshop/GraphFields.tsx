import { useEffect, useRef, useState } from 'react';
import { NodeHelp } from './NodeHelp';
import { nodePresentation } from './nodePresentation';
import { objectProperties } from '../shared/graph/registry';
import { objectLabels, t, typeLabel, graphId, isReference, type TypeDescriptor, type EffectGraphDocument, type EffectGraph, type GraphNode, type ObjectKind } from '../shared/graph/types';
import type { Catalog, Value } from '../shared/types';
import { displayValue, isInfinite } from '../shared/effectValues';
import { HOOK_LABELS, PANEL_LABELS, STAT_LABELS } from '../shared/labels';
import type { Hook } from '../shared/types';

export function InlineValue({ value, type, change, document, depth = 0 }: { value: Value; type: TypeDescriptor; change: (value: Value) => void; document?: EffectGraphDocument; depth?: number }) {
  if (depth > 8) return <span>结构层级过深</span>;
  if (type.kind === 'optional') return <div><label><input type="checkbox" checked={value !== null} onChange={e => change(e.target.checked ? defaultValue(type.item, document) : null)} />存在</label>{value !== null && <InlineValue value={value} type={type.item} change={change} document={document} depth={depth + 1} />}</div>;
  if (type.kind === 'list') return <div>{(Array.isArray(value) ? value : []).map((v, i, values) => <div key={i}><InlineValue value={v} type={type.item} document={document} depth={depth + 1} change={next => change(values.map((old, index) => index === i ? next : old))} /><button onClick={() => change(values.filter((_, index) => index !== i))}>移除项</button></div>)}<button onClick={() => change([...(Array.isArray(value) ? value : []), defaultValue(type.item, document)].slice(0, 256))}>＋ 项</button></div>;
  if (type.kind === 'record') { const record = document?.records.find(r => r.id === type.id); return <div>{record?.fields.map(field => <label key={field.id}>{field.label}<InlineValue value={value && typeof value === 'object' && '$record' in value ? value.fields[field.id] : field.default} type={field.type} document={document} depth={depth + 1} change={next => change({ $record: type.id, fields: { ...Object.fromEntries(record.fields.map(f => [f.id, f.default])), ...(value && typeof value === 'object' && '$record' in value ? value.fields : {}), [field.id]: next } })} /></label>)}</div>; }
  if (type.kind === 'object') return <input aria-label="默认对象 ID" placeholder="对象 ID；不存在时使用可选类型" value={isReference(value) ? value.id : ''} onChange={e => change({ $ref: type.object, id: e.target.value })} />;
  if (type.kind === 'enum') return <select value={String(value)} onChange={e => change(e.target.value)}>{type.values.map(v => <option key={v}>{v}</option>)}</select>;
  if (type.kind === 'boolean' || typeof value === 'boolean') return <input className="nodrag nowheel" aria-label="布尔值" type="checkbox" checked={!!value} onChange={e => change(e.target.checked)} />;
  if (type.kind === 'number' || type.kind === 'finite' || type.kind === 'any' && (typeof value === 'number' || isInfinite(value))) return <NumericValue value={value} allowInfinity={type.kind !== 'finite'} change={change} />;
  return <input className="nodrag nowheel inline-value" aria-label="输入值" value={displayValue(value)} onChange={e => {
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
  return <div className="numeric-value nodrag nowheel nopan"><input className="inline-value" aria-label="输入值" value={draft} disabled={infinite !== undefined} onBlur={() => setDraft(displayed)} onChange={e => {
    const text = e.target.value; setDraft(text);
    if (allowInfinity && ['∞', '+∞', '-∞', '−∞'].includes(text)) change({ infinity: text.startsWith('-') || text.startsWith('−') ? -1 : 1 });
    else if (text.trim() !== '' && Number.isFinite(Number(text))) change(Number(text));
  }} />{allowInfinity && <span className="infinity-options">{([1, -1] as const).map(sign => <label key={sign} title={sign === 1 ? '正无穷' : '负无穷'}><input type="checkbox" aria-label={sign === 1 ? '正无穷' : '负无穷'} checked={infinite === sign} onChange={e => change(e.target.checked ? { infinity: sign } : lastFinite.current)} />{sign === 1 ? '+∞' : '−∞'}</label>)}</span>}</div>;
}
const typeChoices = [
  { label: '数值', type: t.number }, { label: '有限数值', type: t.finite }, { label: '布尔', type: t.boolean }, { label: '文本', type: t.text },
  ...Object.entries(objectLabels).map(([kind, label]) => ({ label, type: t.object(kind as ObjectKind) })),
];
export function TypePicker({ value, document, change }: { value: TypeDescriptor; document: EffectGraphDocument; change: (t: TypeDescriptor) => void }) {
  const wrapped = value.kind === 'list' || value.kind === 'optional', inner = wrapped ? value.item : value;
  const choices = [...typeChoices, ...document.records.map(r => ({ label: r.name, type: { kind: 'record', id: r.id } as TypeDescriptor }))];
  return <div className="type-picker"><select aria-label="容器类型" value={wrapped ? value.kind : 'value'} onChange={e => change(e.target.value === 'value' ? inner : { kind: e.target.value as 'list' | 'optional', item: inner })}><option value="value">值</option><option value="list">列表</option><option value="optional">可选</option></select><select aria-label="数据类型" value={JSON.stringify(inner)} onChange={e => { const type = JSON.parse(e.target.value) as TypeDescriptor; change(wrapped ? { kind: value.kind, item: type } : type); }}>{choices.map(choice => <option key={choice.label} value={JSON.stringify(choice.type)}>{choice.label}</option>)}</select></div>;
}
export function defaultValue(type: TypeDescriptor, document?: EffectGraphDocument): Value { return type.kind === 'record' ? { $record: type.id, fields: structuredClone(Object.fromEntries(document?.records.find(r => r.id === type.id)?.fields.map(f => [f.id, f.default]) ?? [])) } : type.kind === 'text' ? '' : type.kind === 'enum' ? type.values[0] ?? '' : type.kind === 'boolean' ? false : type.kind === 'list' ? [] : type.kind === 'optional' || type.kind === 'object' ? null : 0; }

export function nodeConfigFields(node: GraphNode, graph: EffectGraph, document: EffectGraphDocument) {
  const options: Record<string, [string, string][]> = {
    panelType: Object.entries(PANEL_LABELS),
    object: Object.entries(objectLabels), operator: ['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>=', 'and', 'or'].map(v => [v, v]),
    key: node.type === 'context' ? [['self', '效果拥有者'], ['game', '对局'], ['event', '本次事件'], ['reserve', '当前储备实例'], ['battle', '当前战斗']] : [],
    valueType: [['number', '数值（支持 ∞）'], ['finite', '有限数值'], ['boolean', '布尔'], ['text', '文本']],
    variableId: document.variables.map(v => [v.id, v.name]), recordId: document.records.map(r => [r.id, r.name]),
    graphId: document.graphs.filter(g => ['function', 'procedure'].includes(g.kind) && g.id !== graph.id).map(g => [g.id, g.name]), functionId: document.graphs.filter(g => g.kind === 'function' && g.id !== graph.id).map(g => [g.id, g.name]),
    operation: [['length', '长度'], ['at', '索引项'], ['contains', '包含'], ['unique', '去重'], ['filter', '筛选'], ['map', '映射'], ['find', '查找'], ['count', '条件计数'], ['sum', '求和'], ['sort', '稳定排序']],
    stat: (node.type.endsWith(':passiveModifier') ? ['atk', 'def', 'eva', 'rec', 'move'] : node.type.endsWith(':change') ? ['hp', 'maxHp', 'stars', 'wins'] : ['hp', 'maxHp', 'stars', 'wins', 'atk', 'def', 'eva', 'rec', 'move']).map(v => [v, STAT_LABELS[v as keyof typeof STAT_LABELS] ?? v]),
    mode: node.type.includes('draw') ? [['draw', '抽牌'], ['take', '取牌']] : [['layers', '层数'], ['duration', '时间']],
    property: (objectProperties[String(node.config.object ?? 'unit') as ObjectKind] ?? []).map(p => [p.id, p.label]),
    field: document.records.find(r => r.id === node.config.recordId)?.fields.map(f => [f.id, f.label]) ?? [],
  };
  const labels: Record<string, string> = { cardType: '卡片类型', hyper: 'Hyper 条件', excludeKO: '排除倒地玩家', excludeSelf: '排除自身', descending: '降序', highest: '取最大值', reset: '达到阈值后', end: '从末尾取', includeMin: '包含下限', includeMax: '包含上限', rounding: '取整方式', ranges: '数值区间', cases: '枚举分支', object: '对象类型', property: '属性', key: '上下文', valueType: '常量类型', operator: '运算', variableId: '变量', recordId: '结构', graphId: '子图', functionId: '计算子图', operation: '查询方式', field: '字段', count: '项数', stat: '属性', mode: '方式', label: '选择提示', text: '注释内容', name: '变量名', reserveId: '储备定义 ID', cardId: '卡片定义 ID', panelType: '格子类型', turnScope: '回合范围' };
  const { spec, issue } = nodePresentation(node, graph, document);
  Object.assign(options, spec.configOptions);
  const config = { ...spec.config, ...node.config };
  return { options, labels, spec, issue, config };
}

export function NodeConfig({ node, graph, document, catalog, change, changeValue }: { node: GraphNode; graph: EffectGraph; document: EffectGraphDocument; catalog?: Catalog; change: (key: string, value: unknown) => void; changeValue: (key: string, value: Value) => void }) {
  const { options, labels, spec, issue, config } = nodeConfigFields(node, graph, document);
  return <><NodeHelp spec={spec} />{issue && <p role="status">{issue}</p>}{(node.type === 'variable' || node.type === 'setVariable') && !document.variables.length && <p>尚无变量，请先在左侧「变量」面板点击「＋ 新建变量」。</p>}{Object.entries(config).map(([key, value]) => <label key={key}>{labels[key] ?? key}{(key === 'ranges' || key === 'cases') && Array.isArray(value) ? <BranchFields kind={key} value={value} change={next => change(key, next)} /> : Object.hasOwn(options, key) ? <ConfigSelect label={labels[key] ?? key} value={value} options={options[key]} change={value => change(key, value)} /> : typeof value === 'boolean' ? <input type="checkbox" checked={value} onChange={e => change(key, e.target.checked)} /> : <input value={typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')} onChange={e => { if (typeof value === 'number') change(key, Number(e.target.value)); else if (typeof value === 'object') { try { change(key, JSON.parse(e.target.value)); } catch { /* preserve last valid input */ } } else change(key, e.target.value); }} />}</label>)}{spec?.inputs.filter(p => p.type.kind !== 'exec').map(p => <div className="inspector-input" key={p.id}><strong>{p.label}</strong><small>{typeLabel(p.type)}</small>{graph.edges.some(e => e.target === node.id && e.targetPort === p.id) ? <span>已连接</span> : (p.type.kind === 'object' || p.type.kind === 'optional' && p.type.item.kind === 'object') && catalog ? <ObjectConstant type={p.type} catalog={catalog} label={p.label} value={node.values[p.id] ?? p.default ?? null} change={value => changeValue(p.id, value)} /> : node.type !== 'properties' && ['number', 'finite', 'text', 'boolean', 'any', 'optional', 'list', 'enum'].includes(p.type.kind) ? <InlineValue type={p.type} value={node.values[p.id] ?? p.default ?? defaultValue(p.type)} change={value => changeValue(p.id, value)} /> : <span>通过数据线提供</span>}</div>)}</>;
}

function ConfigSelect({ label, value, options, change, readOnly }: { label: string; value: unknown; options: [string, string][]; change: (value: string) => void; readOnly?: boolean }) {
  return <select className="nodrag nowheel nopan" aria-label={label} disabled={readOnly} value={String(value ?? '')} onChange={e => change(e.target.value)}><option value="">{options.length ? '请选择' : '暂无可选项'}</option>{!!value && !options.some(([id]) => id === String(value)) && <option value={String(value)} disabled>原选择已失效</option>}{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>;
}
export function NodeConfigSelects({ node, graph, document, change, readOnly }: { node: GraphNode; graph: EffectGraph; document: EffectGraphDocument; change: (key: string, value: unknown) => void; readOnly?: boolean }) {
  const { options, labels, config } = nodeConfigFields(node, graph, document);
  const fields = Object.entries(config).filter(([key]) => Object.hasOwn(options, key));
  return fields.length ? <div className="node-config-selects nodrag nopan">{fields.map(([key, value]) => <label key={key}><span>{labels[key] ?? key}</span><ConfigSelect label={labels[key] ?? key} value={value} options={options[key]} change={value => change(key, value)} readOnly={readOnly} /></label>)}</div> : null;
}

export function isContentType(type: TypeDescriptor): boolean {
  const inner = type.kind === 'optional' ? type.item : type;
  return inner.kind === 'object' && ['cardDefinition', 'character', 'map', 'reserveDefinition'].includes(inner.object);
}
export function ObjectConstant({ type, catalog, label, value, change }: { type: TypeDescriptor; catalog: Catalog; label: string; value: Value; change: (value: Value) => void }) {
  const inner = type.kind === 'optional' ? type.item : type;
  if (inner.kind !== 'object') return null;
  const definitions = inner.object === 'cardDefinition' ? Object.values(catalog.cards) : inner.object === 'character' ? Object.values(catalog.characters) : inner.object === 'map' ? Object.values(catalog.maps) : inner.object === 'reserveDefinition' ? [...Object.values(catalog.reserves ?? {}), ...Object.values(catalog.cards).flatMap(c => c.inlineReserves ?? [])] : null;
  if (!definitions) return <span>通过数据线提供{type.kind === 'optional' ? '，未连接时为空' : ''}</span>;
  return <select className="content-value nodrag nowheel nopan" aria-label={label} value={isReference(value) ? value.id : ''} onChange={e => change(e.target.value ? { $ref: inner.object, id: e.target.value } : null)}><option value="">{type.kind === 'optional' ? '不限 / 空值' : '选择作品…'}</option>{isReference(value) && !definitions.some(d => d.id === value.id) && <option value={value.id} disabled>作品已缺失：{value.id}</option>}{definitions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>;
}

function BranchFields({ kind, value, change }: { kind: 'ranges' | 'cases'; value: unknown[]; change: (value: unknown[]) => void }) {
  return <div>{value.map((item, i) => <div className="branch-field" key={i}>{kind === 'cases' ? <input aria-label={`分支 ${i + 1} 值`} value={String(item)} onChange={e => change(value.map((v, j) => j === i ? e.target.value : v))} /> : (['label', 'min', 'max'] as const).map(key => <label key={key}>{key === 'label' ? '分支名称' : key === 'min' ? '下限（含）' : '上限（含）'}<input aria-label={`区间 ${i + 1} ${key === 'label' ? '名称' : key === 'min' ? '下限' : '上限'}`} type={key === 'label' ? 'text' : 'number'} value={String((item as Record<string, unknown>)[key] ?? '')} onChange={e => change(value.map((v, j) => j === i ? { ...(v as object), [key]: key === 'label' ? e.target.value : Number(e.target.value) } : v))} /></label>)}<button onClick={() => change(value.filter((_, j) => j !== i))}>删除分支</button></div>)}<button disabled={value.length >= 16} onClick={() => change([...value, kind === 'cases' ? `分支${value.length + 1}` : { label: '新区间', min: 0, max: 0 }])}>＋ 分支</button></div>;
}

export type GraphMutation = (edit: (document: EffectGraphDocument, graph: EffectGraph | undefined) => void, semantic?: boolean, remember?: boolean) => void;
export function SchemaPanel({ panel, graph, document, mutate, add, reserve }: { panel: 'variables' | 'records' | 'signature'; graph?: EffectGraph; document: EffectGraphDocument; mutate: GraphMutation; add: (type: string, config?: Record<string, unknown>) => void; reserve: boolean }) {
  if (panel === 'signature') return graph ? <>{graph.kind === 'event' && <label>触发事件<select value={graph.hook} onChange={e => mutate((_, g) => { if (g) { g.hook = e.target.value as Hook; g.name = HOOK_LABELS[g.hook]; } })}>{Object.entries(HOOK_LABELS).map(([hook, label]) => <option key={hook} value={hook}>{label}</option>)}</select></label>}<label>图名称<input value={graph.name} onChange={e => mutate((_, g) => { if (g) g.name = e.target.value; }, false)} /></label>{['function', 'procedure'].includes(graph.kind) && <>{(['inputs', 'outputs'] as const).map(key => <div key={key}><h4>{key === 'inputs' ? '输入参数' : '返回值'}</h4>{graph[key].map(p => <div className="schema-field" key={p.id}><input aria-label="参数名称" value={p.label} onChange={e => mutate((_, g) => { g![key].find(v => v.id === p.id)!.label = e.target.value; })} /><TypePicker value={p.type} document={document} change={type => mutate((_, g) => { g![key].find(v => v.id === p.id)!.type = type; })} /><button onClick={() => mutate((_, g) => { g![key] = g![key].filter(v => v.id !== p.id); })}>删除参数</button></div>)}<button onClick={() => mutate((_, g) => { g![key].push({ id: graphId('p'), label: '新参数', type: t.number }); })}>＋ 参数</button></div>)}</>}<button className="danger" onClick={() => { if (confirm('删除此图及其中节点？')) mutate(doc => { doc.graphs = doc.graphs.filter(g => g.id !== graph.id); }); }}>删除此图</button></> : null;
  if (panel === 'variables') return <><button onClick={() => mutate(doc => doc.variables.push({ id: graphId('v'), name: '新变量', type: t.number, scope: 'local', default: 0 }))}>＋ 新建变量</button>{document.variables.map(v => <div className="schema-field" key={v.id}><input aria-label="变量名称" value={v.name} onChange={e => mutate(doc => { doc.variables.find(x => x.id === v.id)!.name = e.target.value; })} /><TypePicker value={v.type} document={document} change={type => mutate(doc => { const item = doc.variables.find(x => x.id === v.id)!; item.type = type; item.default = defaultValue(type, document); })} /><select aria-label="变量作用域" value={v.scope} onChange={e => mutate(doc => { doc.variables.find(x => x.id === v.id)!.scope = e.target.value as typeof v.scope; })}><option value="local">本次执行</option><option value="memory">作品与拥有者存储</option>{reserve && <option value="reserve">当前储备实例存储</option>}</select><InlineValue document={document} value={v.default} type={v.type} change={value => mutate(doc => { doc.variables.find(x => x.id === v.id)!.default = value; })} /><div><button onClick={() => add('variable', { variableId: v.id })}>读取</button><button onClick={() => add('setVariable', { variableId: v.id })}>写入</button><button onClick={() => mutate(doc => { doc.variables = doc.variables.filter(x => x.id !== v.id); })}>删除</button></div></div>)}</>;
  return <><button onClick={() => mutate(doc => doc.records.push({ id: graphId('r'), name: '新结构', fields: [] }))}>＋ 新建结构</button>{document.records.map(r => <div className="schema-field" key={r.id}><input aria-label="结构名称" value={r.name} onChange={e => mutate(doc => { doc.records.find(x => x.id === r.id)!.name = e.target.value; })} />{r.fields.map(f => <div className="schema-field" key={f.id}><input aria-label="字段名称" value={f.label} onChange={e => mutate(doc => { doc.records.find(x => x.id === r.id)!.fields.find(x => x.id === f.id)!.label = e.target.value; })} /><TypePicker value={f.type} document={document} change={type => mutate(doc => { const item = doc.records.find(x => x.id === r.id)!.fields.find(x => x.id === f.id)!; item.type = type; item.default = defaultValue(type, document); })} /><InlineValue document={document} value={f.default} type={f.type} change={value => mutate(doc => { doc.records.find(x => x.id === r.id)!.fields.find(x => x.id === f.id)!.default = value; })} /><button onClick={() => add('field', { recordId: r.id, field: f.id })}>读取字段</button><button onClick={() => add('updateField', { recordId: r.id, field: f.id })}>更新字段</button><button onClick={() => mutate(doc => { const record = doc.records.find(x => x.id === r.id)!; record.fields = record.fields.filter(x => x.id !== f.id); })}>删除字段</button></div>)}<button onClick={() => mutate(doc => { doc.records.find(x => x.id === r.id)!.fields.push({ id: graphId('f'), label: '新字段', type: t.number, default: 0 }); })}>＋ 字段</button><button onClick={() => add('record', { recordId: r.id })}>构造</button><button onClick={() => mutate(doc => { doc.records = doc.records.filter(x => x.id !== r.id); })}>删除结构</button></div>)}</>;
}
