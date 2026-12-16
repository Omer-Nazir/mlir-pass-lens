import type { SsaGraph } from '../ssa/graph';
import {
  consumerNeighbours,
  type Node,
  nodeKey,
  type Point,
  pointKey,
  producerNeighbours,
} from './dataflow';
import { type NavState, reachedFrom, visibleNodes } from './navState';
import { topLevel } from './regions';

type Way = 'producers' | 'consumers';
interface Edge {
  to: Node;
  way: Way;
}

/**
 * `state` with the nodes in `want` shown too, each hung from its focus (or,
 * without one, its anchors) along the data flow between them. So they go when
 * what they hang from collapses or hides, as if they had been expanded from
 * there: what was in focus before makes no difference. A node nothing shown
 * connects becomes an anchor.
 *
 * Producers are followed first, then consumers, then any way there is, so a
 * producer of the focus hangs from its producers' side where it can.
 */
export function connect(
  graph: SsaGraph,
  state: NavState,
  want: ReadonlyMap<string, Node>,
): NavState {
  // Links are made anew: old ones lead from an earlier focus.
  const points = new Map([...state.points].filter(([, p]) => p.kind !== 'link'));
  const anchors = new Map(state.anchors);
  const base: NavState = { ...state, points, anchors, pinned: new Map() };
  const shown = new Map(visibleNodes(graph, base));
  const missing = new Map([...want].filter(([key]) => !shown.has(key) && !state.hidden.has(key)));
  if (missing.size === 0) return { ...state, points };

  const edges = edgesAmong(graph, new Map([...shown, ...missing]));
  const links = new Map<string, Point>();
  /** Shows a node, and what its expansion points and open region show. */
  const show = (node: Node): void => {
    const queue = [node];
    for (let next = queue.pop(); next; next = queue.pop()) {
      const key = nodeKey(next);
      if (shown.has(key) || state.hidden.has(key)) continue;
      shown.set(key, next);
      missing.delete(key);
      queue.push(...reachedFrom(graph, base, next).map((r) => r.node));
    }
  };
  const hang = (roots: readonly Node[], ways: readonly Way[]): void => {
    const queue = [...roots];
    const seen = new Set(queue.map(nodeKey));
    for (let i = 0; i < queue.length && missing.size > 0; i++) {
      const from = queue[i]!;
      for (const { to, way } of edges.get(nodeKey(from)) ?? []) {
        const key = nodeKey(to);
        if (!ways.includes(way) || seen.has(key)) continue;
        seen.add(key);
        if (missing.has(key)) {
          const link: Point = { kind: 'link', from, to, way };
          links.set(pointKey(link), link);
          show(to);
        }
        queue.push(to);
      }
    }
  };

  const roots = state.focus
    ? [state.focus.node]
    : [...anchors.values(), ...(state.whole ? topLevel(graph) : [])];
  hang(roots, ['producers']);
  hang(roots, ['consumers']);
  hang(roots, ['producers', 'consumers']);
  for (let [rest] = missing.values(); rest; [rest] = missing.values()) {
    anchors.set(nodeKey(rest), rest);
    show(rest);
    hang([rest], ['producers', 'consumers']);
  }
  return { ...state, points: new Map([...points, ...links]), anchors };
}

/**
 * The data flow among some nodes, from both its ends: walks come out of a
 * region but don't go in, so a node's producers don't name all it is a
 * consumer of. A region op is also joined to its body, as where that leads.
 */
function edgesAmong(graph: SsaGraph, nodes: ReadonlyMap<string, Node>): Map<string, Edge[]> {
  const edges = new Map<string, Edge[]>([...nodes.keys()].map((key) => [key, []]));
  const add = (source: Node, target: Node): void => {
    const [from, to] = [edges.get(nodeKey(source)), edges.get(nodeKey(target))];
    if (!from || !to || from === to) return;
    from.push({ to: target, way: 'consumers' });
    to.push({ to: source, way: 'producers' });
  };
  for (const node of nodes.values()) {
    for (const producer of producerNeighbours(graph, node)) add(producer, node);
    for (const consumer of consumerNeighbours(graph, node)) add(node, consumer);
  }
  // After the data flow, which is followed first.
  for (const node of nodes.values()) {
    const { owner } = node.kind === 'op' ? node.op.block.region : node.value.region;
    if (owner) add(node, { kind: 'op', op: owner });
  }
  return edges;
}
