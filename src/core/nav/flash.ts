import { nodeKey, pointTargets } from './dataflow';
import { type NavState, visibleNodes } from './navState';
import type { SsaGraph } from '../ssa/graph';

/**
 * The nodes an expansion draws attention to, by node key: the ones it brings
 * into view, and the ones its new points reach that were shown already. An
 * update that adds no expansion point draws attention to nothing.
 */
export function flashNodes(graph: SsaGraph, before: NavState, after: NavState): Set<string> {
  const added = [...after.points].filter(([key]) => !before.points.has(key));
  if (added.length === 0) return new Set();
  const was = visibleNodes(graph, before);
  const now = visibleNodes(graph, after);
  const keys = new Set([...now.keys()].filter((key) => !was.has(key)));
  for (const [, point] of added) {
    for (const node of pointTargets(graph, point)) {
      const key = nodeKey(node);
      if (now.has(key)) keys.add(key);
    }
  }
  return keys;
}
