import { dataFlowEdges } from '../graph/graphModel';
import type { SsaGraph } from '../ssa/graph';
import { consumerNeighbours, type Node, nodeKey, producerNeighbours } from './dataflow';
import { type NavState, visibleNodes } from './navState';
import { directMarks, type Mark, type Selection } from './selection';

/**
 * The selection a change of the view leaves: none once the focus changes, a
 * trace is made (its colours are what was asked for), or the selected node
 * is no longer shown. One that wasn't shown before either stays.
 */
export function keptSelection(
  graph: SsaGraph,
  before: NavState,
  after: NavState,
  selection: Selection | undefined,
): Selection | undefined {
  if (selection?.id === undefined) return undefined;
  const focusKey = (state: NavState) => state.focus && nodeKey(state.focus.node);
  if (focusKey(before) !== focusKey(after)) return undefined;
  if (after.trace && after.trace !== before.trace) return undefined;
  const gone =
    visibleNodes(graph, before).has(selection.id) && !visibleNodes(graph, after).has(selection.id);
  return gone ? undefined : selection;
}

/** A node a selection marks in the navigation view. */
export interface MarkedNode {
  node: Node;
  mark: Mark;
  /** Whether it is one of the view's nodes, or only a line of the IR around them. */
  shown: boolean;
}

/**
 * What a selection marks in the navigation view, by node key: what it marks
 * in the graph, and the direct producers and consumers the view doesn't show,
 * whose lines are on screen too while all IR is.
 */
export function selectedNodes(
  graph: SsaGraph,
  state: NavState,
  selected: string,
): Map<string, MarkedNode> {
  const visible = visibleNodes(graph, state);
  const marked = new Map<string, MarkedNode>();
  const node = visible.get(selected) ?? nodeOfKey(graph, selected);
  if (!node) return marked;
  if (visible.has(selected)) {
    for (const [key, mark] of directMarks(dataFlowEdges(graph, visible), selected).marks)
      marked.set(key, { node: visible.get(key)!, mark, shown: true });
  } else marked.set(selected, { node, mark: { role: 'selected' }, shown: false });
  const add = (others: Node[], role: 'producer' | 'consumer'): void => {
    for (const other of others) {
      const key = nodeKey(other);
      const shown = visible.has(key);
      // Between two nodes of the view, the graph's edges have decided.
      if (marked.has(key) || (shown && visible.has(selected))) continue;
      marked.set(key, { node: other, mark: { role, level: 1 }, shown });
    }
  };
  add(producerNeighbours(graph, node), 'producer');
  add(consumerNeighbours(graph, node), 'consumer');
  return marked;
}

function nodeOfKey(graph: SsaGraph, key: string): Node | undefined {
  const [kind, id] = key.split(':');
  if (kind === 'op') {
    const op = graph.structure.ops[Number(id)];
    return op && { kind: 'op', op };
  }
  const value = graph.values[Number(id)];
  return value && { kind: 'argument', value };
}
