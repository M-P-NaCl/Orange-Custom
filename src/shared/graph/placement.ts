import type { Definition } from '../types';
import { isRecordOnlyEvent } from '../effectRoots';
import { tx } from '../text';
import type { EffectGraph, GraphNode, NodeDefinition } from './types';
import { convenienceNodes } from './convenience';

// DEV-141（FB-121）：showEffect 与 log／notice 一样只往外发布、不动游戏状态，
// 所以在「在手触发记录」与「仅记录的事件」这两处白名单里也放行（另两处同源：engine/effects.ts 的两条 op 判断）。
// DEV-228：customEffect 同档放行（只读记录图里也播得了一次自定义特效）。
const recordActions = new Set(['action:setMarker', 'action:log', 'action:notice', 'action:showEffect', 'action:customEffect']);
const recordBlocked = new Set(['random', 'rollDie', 'choose', 'chooseMany', 'choosePublic', 'choosePublicMany', 'displayList', 'selectArea',
  ...convenienceNodes.filter(node => !node.passive).map(node => node.type)]);

/** Used by record-only shared-call validation and the insertion library. */
export function recordNodeProblem(type: string): string | undefined {
  if (type.startsWith('action:') && !recordActions.has(type)) return tx('engine.plain_64');
  if (recordBlocked.has(type)) return tx('engine.plain_65');
}

/** Existing compiler placement checks, independent of node inputs or connectivity. */
export function nodePlacementProblems(node: GraphNode, spec: NodeDefinition, graph: EffectGraph, definition: Definition): string[] {
  const problems: string[] = [];
  if ((graph.kind === 'passive' || graph.kind === 'function') && !spec.passive) problems.push(tx('engine.plain_54'));
  if (graph.kind !== 'passive' && (node.type === 'action:passiveModifier' || node.type === 'action:fixStat')) problems.push(tx('engine.plain_55'));
  if (['function', 'procedure'].includes(graph.kind) && node.type === 'context') problems.push(tx('engine.plain_61'));
  if (graph.kind === 'event' && isRecordOnlyEvent(definition, graph.hook, graph)) {
    if (node.type.startsWith('action:') && !recordActions.has(node.type)) problems.push(tx('engine.plain_64'));
    // Retain the existing direct-graph diagnostics; insertion and shared-call checks also
    // exclude non-readonly convenience nodes without revalidating or rewriting old graphs.
    if (['random', 'rollDie', 'choose', 'chooseMany', 'choosePublic', 'choosePublicMany', 'displayList', 'selectArea', 'kit:randomInt', 'kit:rollDie'].includes(node.type)) problems.push(tx('engine.plain_65'));
  }
  return problems;
}
