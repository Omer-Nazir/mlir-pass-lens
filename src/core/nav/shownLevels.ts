import type { SsaGraph } from '../ssa/graph';
import { computeLevels, computeRoles } from './dataflow';
import { type NavState, visibleNodes } from './navState';

/**
 * How many levels of producers and of consumers a view shows: the farthest
 * shown of each, so another view can expand as far.
 */
export function shownLevels(
  graph: SsaGraph,
  state: NavState,
): { producers: number; consumers: number } {
  const shown = { producers: 0, consumers: 0 };
  const focus = state.focus;
  if (!focus) return shown;
  const roles = computeRoles(graph, focus.node);
  const levels = computeLevels(graph, focus.node);
  for (const key of visibleNodes(graph, state).keys()) {
    const level = levels.get(key) ?? 0;
    const role = roles.get(key);
    if (role === 'producer') shown.producers = Math.max(shown.producers, level);
    else if (role === 'consumer') shown.consumers = Math.max(shown.consumers, level);
  }
  return shown;
}
