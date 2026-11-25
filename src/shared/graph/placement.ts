import type { Definition } from '../types';
import { isRecordOnlyEvent } from '../effectRoots';
import { tx } from '../text';
import type { EffectGraph, GraphNode, NodeDefinition } from './types';
import { convenienceNodes } from './convenience';

const recordActions = new Set(['action:setMarker', 'action:log', 'action:notice']);
const recordBlocked = new Set(['random', 'rollDie', 'choose', 'choosePublic', 'selectArea',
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
  if (graph.kind === 'event' && isRecordOnlyEvent(definition, graph.hook)) {
    if (node.type.startsWith('action:') && !recordActions.has(node.type)) problems.push(tx('engine.plain_64'));
    // Retain the existing direct-graph diagnostics; insertion and shared-call checks also
    // exclude non-readonly convenience nodes without revalidating or rewriting old graphs.
    if (['random', 'rollDie', 'choose', 'choosePublic', 'selectArea', 'kit:randomInt', 'kit:rollDie'].includes(node.type)) problems.push(tx('engine.plain_65'));
  }
  return problems;
}
