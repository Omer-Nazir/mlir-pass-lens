import type { SsaGraph } from '../ssa/graph';
import { consumerNeighbours, type Node, nodeKey, producerNeighbours } from './dataflow';

/** How the traced value relates to the focus (SPEC §5.7). */
export type TraceKind = 'directed' | 'source' | 'meeting';

/** The trace as stored in the state: only its identity; its ops are derived. */
export interface TraceSpec {
  kind: TraceKind;
  target: Node;
  /** Which common source or meeting point, in order of distance (Next Connection). */
  candidate: number;
  /** Leave constants and function or entry-block arguments out as common sources. */
  skipTrivialSources: boolean;
}

/** One step of the breadcrumb: `◀` goes to a producer, `▶` to a consumer. */
export interface ChainStep {
  node: Node;
  /** How this node was reached from the previous one; undefined for the first. */
  direction: 'producer' | 'consumer' | undefined;
}

export interface Trace {
  /** Every traced node, focus and target included. */
  nodes: Map<string, Node>;
  /** One shortest chain from the focus to the target, for the breadcrumb. */
  chain: ChainStep[];
  /** Directed traces: traced ops not on the chain (`+N more ops on other paths`). */
  more: number;
  /** Common source / meeting point: how many candidates there are. */
  candidates: number;
}

type Neighbours = (n: Node) => Node[];

interface Search {
  distance: Map<string, number>;
  parent: Map<string, Node>;
  nodes: Map<string, Node>;
}

/** Breadth-first search, so distances are edge counts and parents give shortest paths. */
function search(from: Node, neighbours: Neighbours): Search {
  const start = nodeKey(from);
  const distance = new Map([[start, 0]]);
  const parent = new Map<string, Node>();
  const nodes = new Map([[start, from]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]!;
    const d = distance.get(nodeKey(node))!;
    for (const next of neighbours(node)) {
      const key = nodeKey(next);
      if (distance.has(key)) continue;
      distance.set(key, d + 1);
      parent.set(key, node);
      nodes.set(key, next);
      queue.push(next);
    }
  }
  return { distance, parent, nodes };
}

/** The path from the search's start to `to`, start first. */
function pathTo(s: Search, to: Node): Node[] {
  const path = [to];
  for (let p = s.parent.get(nodeKey(to)); p; p = s.parent.get(nodeKey(p))) path.unshift(p);
  return path;
}

/** Whether `target` is a producer or a consumer of `focus` (a directed trace applies). */
export function isDirectlyConnected(graph: SsaGraph, focus: Node, target: Node): boolean {
  return (
    computeTrace(graph, focus, {
      kind: 'directed',
      target,
      candidate: 0,
      skipTrivialSources: false,
    }) !== undefined
  );
}

/**
 * Derives a trace's ops and chain (SPEC §5.7). Undefined when the target
 * isn't connected that way (or the candidate no longer exists).
 */
export function computeTrace(graph: SsaGraph, focus: Node, spec: TraceSpec): Trace | undefined {
  const producers: Neighbours = (n) => producerNeighbours(graph, n);
  const consumers: Neighbours = (n) => consumerNeighbours(graph, n);
  if (spec.kind === 'directed') return directed(focus, spec.target, producers, consumers);
  const up = spec.kind === 'source' ? producers : consumers;
  const fromFocus = search(focus, up);
  const fromTarget = search(spec.target, up);
  const candidates = [...fromFocus.nodes.values()]
    .filter((n) => fromTarget.distance.has(nodeKey(n)))
    .filter((n) => nodeKey(n) !== nodeKey(focus) && nodeKey(n) !== nodeKey(spec.target))
    .filter((n) => spec.kind !== 'source' || !spec.skipTrivialSources || !isTrivialSource(graph, n))
    .map((n) => ({
      n,
      d: fromFocus.distance.get(nodeKey(n))! + fromTarget.distance.get(nodeKey(n))!,
    }))
    .sort((a, b) => a.d - b.d || nodeOrder(a.n) - nodeOrder(b.n));
  const pick = candidates[spec.candidate];
  if (!pick) return undefined;
  // fv ◀ … ◀ src ▶ … ▶ tv (or fv ▶ … ▶ join ◀ … ◀ tv for a meeting point).
  const toPick = pathTo(fromFocus, pick.n);
  const fromPickToTarget = pathTo(fromTarget, pick.n).reverse().slice(1);
  const [first, second] =
    spec.kind === 'source'
      ? (['producer', 'consumer'] as const)
      : (['consumer', 'producer'] as const);
  const chain: ChainStep[] = [
    ...toPick.map((node, i) => ({ node, direction: i === 0 ? undefined : first })),
    ...fromPickToTarget.map((node) => ({ node, direction: second })),
  ];
  return { nodes: keyed(chain.map((s) => s.node)), chain, more: 0, candidates: candidates.length };
}

/**
 * Every op on every path between the focus and a producer or consumer of
 * it: reachable forward from the upstream end and backward from the
 * downstream end. No path enumeration.
 */
function directed(
  focus: Node,
  target: Node,
  producers: Neighbours,
  consumers: Neighbours,
): Trace | undefined {
  const back = search(focus, producers);
  const forward = search(focus, consumers);
  const key = nodeKey(target);
  let nodes: Map<string, Node>;
  let chain: ChainStep[];
  if (back.distance.has(key)) {
    const fromTarget = search(target, consumers);
    nodes = intersect(fromTarget.nodes, back.nodes);
    chain = pathTo(back, target).map((node, i) => ({
      node,
      direction: i === 0 ? undefined : 'producer',
    }));
  } else if (forward.distance.has(key)) {
    const fromTarget = search(target, producers);
    nodes = intersect(forward.nodes, fromTarget.nodes);
    chain = pathTo(forward, target).map((node, i) => ({
      node,
      direction: i === 0 ? undefined : 'consumer',
    }));
  } else {
    return undefined;
  }
  return { nodes, chain, more: nodes.size - chain.length, candidates: 1 };
}

/** Constants (ops with no operands) and function or entry-block arguments. */
function isTrivialSource(graph: SsaGraph, node: Node): boolean {
  if (node.kind === 'op')
    return (
      graph.info[node.op.id]!.operands.length === 0 && graph.info[node.op.id]!.captures.length === 0
    );
  return (
    node.value.def.kind === 'argument' &&
    node.value.def.block.index === 0 &&
    !node.value.def.binding
  );
}

function nodeOrder(node: Node): number {
  return node.kind === 'op' ? node.op.startLine : node.value.span.line;
}

function intersect(a: Map<string, Node>, b: Map<string, Node>): Map<string, Node> {
  return new Map([...a].filter(([key]) => b.has(key)));
}

function keyed(nodes: Node[]): Map<string, Node> {
  return new Map(nodes.map((n) => [nodeKey(n), n]));
}
