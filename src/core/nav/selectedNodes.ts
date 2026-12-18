import { dataFlowEdges } from '../graph/graphModel';
import { closedMembers, drawnAs } from '../graph/groupShape';
import type { SsaGraph } from '../ssa/graph';
import { consumerNeighbours, type Node, nodeKey, producerNeighbours } from './dataflow';
import { type NavState, visibleNodes } from './navState';
import { directMarks, type Mark, type Selection } from './selection';

/**
 * The selection a change of the view leaves: none once the focus changes, a
 * trace is made (its colours are what was asked for), or the selected node
 * is no longer shown. One that wasn't shown before either stays, but for a
 * closed group: opened or gone, it is no node to colour around.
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
  const { id } = selection;
  const drawn = (state: NavState) =>
    drawnAs(graph, state, visibleNodes(graph, state), id) !== undefined;
  if (after.groups.has(id) || before.groups.has(id)) return drawn(after) ? selection : undefined;
  const gone = drawn(before) && !drawn(after);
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
 * whose lines are on screen too while all IR is. A closed group selected (by
 * its key) marks the ops it stands for as selected, and what lines lead
 * into and out of it as its graph node's.
 */
export function selectedNodes(
  graph: SsaGraph,
  state: NavState,
  selected: string,
): Map<string, MarkedNode> {
  const visible = visibleNodes(graph, state);
  const marked = new Map<string, MarkedNode>();
  const members = closedMembers(graph, state, visible, selected);
  if (members.length > 0) {
    const inGroup = new Set(members.map(nodeKey));
    const onGroup = (key: string) => (inGroup.has(key) ? selected : key);
    const edges = dataFlowEdges(graph, visible).map((e) => ({
      source: onGroup(e.source),
      target: onGroup(e.target),
      bound: e.bound && { ...e.bound, variable: onGroup(e.bound.variable) },
    }));
    for (const [key, mark] of directMarks(edges, selected).marks)
      if (key !== selected) marked.set(key, { node: visible.get(key)!, mark, shown: true });
    for (const member of members)
      marked.set(nodeKey(member), { node: member, mark: { role: 'selected' }, shown: true });
    for (const member of members) addHidden(graph, visible, member, marked);
    return marked;
  }
  const node = visible.get(selected) ?? nodeOfKey(graph, selected);
  if (!node) return marked;
  if (visible.has(selected)) {
    for (const [key, mark] of directMarks(dataFlowEdges(graph, visible), selected).marks)
      marked.set(key, { node: visible.get(key)!, mark, shown: true });
  } else marked.set(selected, { node, mark: { role: 'selected' }, shown: false });
  addHidden(graph, visible, node, marked, !visible.has(selected));
  return marked;
}

/**
 * Marks a selected node's direct producers and consumers in `marked`: those
 * the view doesn't show, and, for a node it doesn't show either (`all`), those
 * it does. Between two nodes of the view, the graph's edges have decided.
 */
function addHidden(
  graph: SsaGraph,
  visible: ReadonlyMap<string, Node>,
  node: Node,
  marked: Map<string, MarkedNode>,
  all = false,
): void {
  const add = (others: Node[], role: 'producer' | 'consumer'): void => {
    for (const other of others) {
      const key = nodeKey(other);
      const shown = visible.has(key);
      if (marked.has(key) || (shown && !all)) continue;
      marked.set(key, { node: other, mark: { role, level: 1 }, shown });
    }
  };
  add(producerNeighbours(graph, node), 'producer');
  add(consumerNeighbours(graph, node), 'consumer');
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
