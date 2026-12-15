import type { SsaGraph } from '../ssa/graph';
import { type Node, nodeKey } from './dataflow';
import type { Emphasis, LineTint } from './lineStyles';
import type { NavState } from './navState';
import { nodeTint } from './nodeTint';
import { selectedNodes } from './selectedNodes';
import type { Selection } from './selection';

/**
 * How a navigation view is coloured while a node is selected, as its graph
 * is: the node, and its direct producers and consumers. Undefined without a
 * selection: every node has its own tint.
 */
export function emphasisOf(
  graph: SsaGraph,
  state: NavState,
  selection: Selection | undefined,
): Emphasis | undefined {
  return selection?.id === undefined ? undefined : aroundSelected(graph, state, selection.id);
}

function aroundSelected(graph: SsaGraph, state: NavState, selected: string): Emphasis {
  const focus = state.focus && nodeKey(state.focus.node);
  const marked = selectedNodes(graph, state, selected);
  const tintOf = (node: Node): LineTint => {
    const key = nodeKey(node);
    const found = marked.get(key);
    // The focus selected itself keeps its badge.
    if (found?.mark.role === 'selected' && key !== focus)
      return { role: 'selected', level: undefined, ...(!found.shown && { beyond: true }) };
    const outlined = key === focus && key !== selected && { outlined: true };
    if (!found || found.mark.role === 'selected') {
      const tint = nodeTint(graph, state, node);
      return found ? tint : { ...tint, dull: true, ...outlined };
    }
    // One step from the selected node, all of them: a level would read as the focus's.
    const { role } = found.mark;
    return { role, level: undefined, ...outlined, ...(!found.shown && { beyond: true }) };
  };
  const beyond = [...marked.values()].filter((m) => !m.shown).map((m) => m.node);
  return { beyond, tintOf };
}
