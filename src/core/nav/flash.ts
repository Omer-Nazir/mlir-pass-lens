import { nodeKey, pointTargets } from './dataflow';
import { type NavState, visibleNodes } from './navState';
import type { SsaGraph } from '../ssa/graph';

/**
 * The nodes an expansion draws attention to, by node key: the ones it brings
 * into view, and the ones its new points reach that were shown already. An
 * update that adds no expansion point draws attention to nothing.
 */
export function flashNodes(graph: SsaGraph, before: NavState, after: NavState): Set<string> {
  // A link keeps what was shown: it is no expansion.
  const added = [...after.points].filter(
    ([key, point]) => !before.points.has(key) && point.kind !== 'link',
  );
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

/**
 * Opacities of `count` layers of one colour that stack to `peak`, chosen so
 * that taking them off from the last one down lowers the total evenly: with
 * `m` layers left it is `peak · m / count`. A fade that only removes layers
 * never has a moment with none, or with more, as swapping one for the next can.
 */
export function fadeLayers(peak: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    // The layer that takes the total from i layers' worth to i + 1.
    const below = (peak * i) / count;
    const total = (peak * (i + 1)) / count;
    return 1 - (1 - total) / (1 - below);
  });
}
