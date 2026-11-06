import { typeLabel, type EffectGraph, type NodeDefinition } from '../shared/graph/types';
import { displayValue } from '../shared/effectValues';
import { portHelp } from './portHelp';

export function NodeHelp({ spec, config, graph }: { spec: NodeDefinition; config: Record<string, unknown>; graph: EffectGraph }) {
  return <section className="node-help-panel" aria-label="节点说明">
    <strong>节点说明</strong>
    <p>{spec.description}</p>
    <small>{spec.category.replaceAll('/', ' › ')}</small>
    <p>{spec.mode === 'pure' ? '按需读取：同一操作内复用，下一操作重新计算。' : spec.mode === 'control' ? '执行流程：先执行选中的分支或循环体，再从完成出口继续。' : spec.mode === 'entry' ? '执行入口：提供本次事件或调用参数。' : '顺序执行：结果由下游共享，再次执行才重新产生。'}{spec.passive ? ' 可用于只读计算（仍受所在图的节点规则限制）。' : ' 不能用于只读计算。'}</p>
    {spec.help && <><p><b>示例：</b>{spec.help.example}</p><ul>{spec.help.notes.map(note => <li key={note}>{note}</li>)}</ul></>}
    <details>
      <summary>端口与默认值</summary>
      {(['inputs', 'outputs'] as const).map(direction => <div key={direction}>
        <b>{direction === 'inputs' ? '输入' : '输出'}</b>
        {spec[direction].length ? spec[direction].map(port => <p key={port.id}>
          <strong>{port.label}</strong> · {typeLabel(port.type)}
          {port.default !== undefined && ` · 默认 ${displayValue(port.default)}`}
          {spec.outputRegions?.[port.id] && ' · 仅对应有值分支内可用'}
          <br />{portHelp(spec.type, direction, port, config, graph)}
        </p>) : <p>无</p>}
      </div>)}
    </details>
  </section>;
}
