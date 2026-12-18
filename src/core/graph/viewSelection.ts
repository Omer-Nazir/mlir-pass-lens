import { nodeKey } from '../nav/dataflow';
import { type NavState, visibleNodes } from '../nav/navState';
import type { Selection } from '../nav/selection';
import type { SsaGraph } from '../ssa/graph';
import { drawnAs } from './groupShape';

/**
 * A selection as a navigation view keeps it: none for the focus with
 * everything, which the closed group holding the focus stands for in the
 * graph too, nor for a group the graph doesn't draw as one node (open, or
 * gone): there is nothing to colour around.
 */
export function viewSelection(
  graph: SsaGraph,
  state: NavState,
  selection: Selection | undefined,
): Selection | undefined {
  const id = selection?.id;
  if (id === undefined) return undefined;
  const visible = visibleNodes(graph, state);
  const focus = state.focus && nodeKey(state.focus.node);
  const isFocus =
    id === focus || (focus !== undefined && drawnAs(graph, state, visible, focus) === id);
  if (isFocus && !selection?.direct) return undefined;
  if (state.groups.has(id) && drawnAs(graph, state, visible, id) === undefined) return undefined;
  return selection;
}
