import type { SsaGraph } from '../ssa/graph';
import { type Node, nodeKey } from './dataflow';
import type { Emphasis, LineTint } from './lineStyles';
import { inCoFocus, type NavState, traceOf } from './navState';
import { nodeTint } from './nodeTint';
import { selectedNodes } from './selectedNodes';
import type { Selection } from './selection';

/**
 * How a navigation view is coloured while a node is selected, there is a trace
 * or a co-focus, as its graph is: the node and its direct producers and consumers,
 * which win over the trace; the trace's nodes in their own tints, which win over
 * the co-focus; or the co-focus's in theirs. Undefined with none of them: every node
 * has its own tint.
 */
export function emphasisOf(
  graph: SsaGraph,
  state: NavState,
  selection: Selection | undefined,
): Emphasis | undefined {
  if (selection?.id !== undefined) return aroundSelected(graph, state, selection.id);
  const traced = traceOf(graph, state)?.nodes;
  if (!traced && state.coFocus.size === 0) return undefined;
  const stands = (node: Node) => (traced ? traced.has(nodeKey(node)) : inCoFocus(state, node));
  return {
    beyond: [],
    fades: traced !== undefined,
    tintOf: (node) => {
      const tint = nodeTint(graph, state, node);
      return stands(node) ? tint : { ...tint, dull: true };
    },
  };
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
  return { beyond, fades: false, tintOf };
}
