import type { SsaGraph } from '../ssa/graph';
import { type Node, nodeKey } from './dataflow';
import { isEmpty, type NavState, reachedFrom, traceOf, visibleNodes } from './navState';
import { topLevel } from './regions';

// States are immutable, so one search per state serves the view, its graph and every hover.
const byState = new WeakMap<NavState, Map<string, Node>>();

/**
 * The hidden nodes a view would show if they weren't hidden: those its shown
 * nodes' expansion points and open regions reach, and the walk's starting
 * points. Not what lies beyond them, which a hidden node still keeps out of view.
 */
export function shownHidden(graph: SsaGraph, state: NavState): Map<string, Node> {
  if (state.hidden.size === 0 || isEmpty(state)) return new Map();
  const cached = byState.get(state);
  if (cached) return cached;
  const found = new Map<string, Node>();
  const add = (node: Node): void => {
    const key = nodeKey(node);
    if (state.hidden.has(key)) found.set(key, node);
  };
  for (const node of traceOf(graph, state)?.nodes.values() ?? []) add(node);
  for (const node of [...state.coFocus.values(), ...state.anchors.values()]) add(node);
  if (state.whole) for (const node of topLevel(graph)) add(node);
  for (const node of visibleNodes(graph, state).values())
    for (const step of reachedFrom(graph, state, node)) add(step.node);
  byState.set(state, found);
  return found;
}
