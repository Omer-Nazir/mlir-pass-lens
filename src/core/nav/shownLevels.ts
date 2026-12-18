import type { SsaGraph } from '../ssa/graph';
import { directionLevels } from './dataflow';
import { type NavState, visibleNodes } from './navState';

/**
 * How many levels of producers and of consumers a view shows: the farthest
 * shown of each, so another view can expand as far. Ops only its co-focus shows
 * don't count: they are there however few levels are.
 */
export function shownLevels(
  graph: SsaGraph,
  state: NavState,
): { producers: number; consumers: number } {
  const shown = { producers: 0, consumers: 0 };
  const focus = state.focus;
  if (!focus) return shown;
  // A loop node counts both ways, each at its own level.
  const { producers, consumers } = directionLevels(graph, focus.node);
  for (const key of visibleNodes(graph, { ...state, coFocus: new Map() }).keys()) {
    shown.producers = Math.max(shown.producers, producers.get(key) ?? 0);
    shown.consumers = Math.max(shown.consumers, consumers.get(key) ?? 0);
  }
  return shown;
}
