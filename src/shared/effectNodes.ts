import type { Expr, Statement } from './types';
import type { EffectPath } from './effectErrors';

export function walkEffectNodes(nodes: readonly (Statement | Expr)[], visit: (node: Statement | Expr, path: EffectPath) => void) {
  function walk(value: unknown, path: EffectPath) {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => walk(entry, [...path, index]));
    } else if (value && typeof value === 'object' && 'op' in value) {
      const node = value as Statement | Expr;
      visit(node, path);
      if (node.op !== 'literal') for (const [key, child] of Object.entries(node)) walk(child, [...path, key]);
    }
  }
  walk(nodes, []);
}
