import type { SsaGraph } from '../ssa/graph';
import { consumerNeighbours, type Node, nodeKey, nodeLine, producerNeighbours } from './dataflow';

/** A connection question: common source or meeting point. */
export type Question = 'source' | 'meeting';

/**
 * The trace as stored in the state: only its identity; its ops are derived.
 * A question trace names the chosen source or join point, so it survives
 * rebuilds and history.
 */
export type TraceSpec =
  | { kind: 'directed'; target: Node }
  | { kind: Question; target: Node; pick: Node; skipTrivialSources: boolean };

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
  /** Question traces: all candidates in order of distance (Next Connection cycles them). */
  candidates: Node[];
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
function pathTo(s: Pick<Search, 'parent'>, to: Node): Node[] {
  const path = [to];
  for (let p = s.parent.get(nodeKey(to)); p; p = s.parent.get(nodeKey(p))) path.push(p);
  return path.reverse();
}

function chainOf(path: Node[], direction: 'producer' | 'consumer', first = true): ChainStep[] {
  return path.map((node, i) => ({ node, direction: first && i === 0 ? undefined : direction }));
}

interface Candidates {
  /** Parents from each end, enough to build any candidate's chain. */
  fromFocus: Pick<Search, 'parent'>;
  fromTarget: Pick<Search, 'parent'>;
  nodes: Node[];
}

/** Traces and candidate lists per graph; kept small, since each holds whole-graph search results. */
const candidateCache = new WeakMap<SsaGraph, Map<string, Candidates>>();
const directedCache = new WeakMap<SsaGraph, Map<string, Trace | undefined>>();
const CACHE_LIMIT = 16;

function memo<T>(
  store: WeakMap<SsaGraph, Map<string, T>>,
  graph: SsaGraph,
  key: string,
  make: () => T,
): T {
  let cache = store.get(graph);
  if (!cache) store.set(graph, (cache = new Map()));
  if (cache.has(key)) return cache.get(key)!;
  const value = make();
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}

/**
 * Common sources (what both depend on) or meeting points (what depends on
 * both), nearest first by total edge count; built once per question.
 */
function questionCandidates(
  graph: SsaGraph,
  focus: Node,
  target: Node,
  kind: Question,
  skipTrivialSources: boolean,
): Candidates {
  const key = `${kind}:${skipTrivialSources}:${nodeKey(focus)}:${nodeKey(target)}`;
  return memo(candidateCache, graph, key, () =>
    findCandidates(graph, focus, target, kind, skipTrivialSources),
  );
}

function findCandidates(
  graph: SsaGraph,
  focus: Node,
  target: Node,
  kind: Question,
  skipTrivialSources: boolean,
): Candidates {
  const up: Neighbours =
    kind === 'source' ? (n) => producerNeighbours(graph, n) : (n) => consumerNeighbours(graph, n);
  const fromFocus = search(focus, up);
  const fromTarget = search(target, up);
  const ends = new Set([nodeKey(focus), nodeKey(target)]);
  const skip = kind === 'source' && skipTrivialSources;
  const distance = (n: Node) =>
    fromFocus.distance.get(nodeKey(n))! + fromTarget.distance.get(nodeKey(n))!;
  const nodes = [...fromFocus.nodes.values()]
    .filter(
      (n) =>
        fromTarget.distance.has(nodeKey(n)) &&
        !ends.has(nodeKey(n)) &&
        !(skip && isTrivialSource(graph, n)),
    )
    .sort((a, b) => distance(a) - distance(b) || nodeLine(a) - nodeLine(b));
  return {
    fromFocus: { parent: fromFocus.parent },
    fromTarget: { parent: fromTarget.parent },
    nodes,
  };
}

/** The candidates of a question, nearest first (empty when there is no such connection). */
export function candidatesOf(
  graph: SsaGraph,
  focus: Node,
  target: Node,
  kind: Question,
  skipTrivialSources: boolean,
): Node[] {
  return questionCandidates(graph, focus, target, kind, skipTrivialSources).nodes;
}

/**
 * Derives a trace's ops and chain. Undefined when the target
 * isn't connected that way, or the picked candidate no longer is one.
 */
export function computeTrace(graph: SsaGraph, focus: Node, spec: TraceSpec): Trace | undefined {
  if (spec.kind === 'directed') {
    const key = `directed:${nodeKey(focus)}:${nodeKey(spec.target)}`;
    return memo(directedCache, graph, key, () => directed(graph, focus, spec.target));
  }
  const found = questionCandidates(graph, focus, spec.target, spec.kind, spec.skipTrivialSources);
  if (!found.nodes.some((n) => nodeKey(n) === nodeKey(spec.pick))) return undefined;
  // fv ◀ … ◀ src ▶ … ▶ tv, or fv ▶ … ▶ join ◀ … ◀ tv for a meeting point.
  const [toPick, back] =
    spec.kind === 'source'
      ? (['producer', 'consumer'] as const)
      : (['consumer', 'producer'] as const);
  const chain = [
    ...chainOf(pathTo(found.fromFocus, spec.pick), toPick),
    ...chainOf(pathTo(found.fromTarget, spec.pick).reverse().slice(1), back, false),
  ];
  return {
    nodes: new Map(chain.map((s) => [nodeKey(s.node), s.node])),
    chain,
    more: 0,
    candidates: found.nodes,
  };
}

/**
 * Every op on every path between the focus and the target, along the data
 * one way. Walked from the focus first, then from the target: a producer walk
 * stays out of regions that a consumer walk leaves (an inner loop's result to
 * the outer loop's), and a consumer walk does not enter those a producer walk
 * leaves (`%acc` to `%init`), so a path can show from one end only.
 */
function directed(graph: SsaGraph, focus: Node, target: Node): Trace | undefined {
  const producers: Neighbours = (n) => producerNeighbours(graph, n);
  const consumers: Neighbours = (n) => consumerNeighbours(graph, n);
  for (const [from, to] of [
    [focus, target],
    [target, focus],
  ] as const) {
    for (const neighbours of [producers, consumers]) {
      const found = search(from, neighbours);
      if (!found.distance.has(nodeKey(to))) continue;
      const path = pathTo(found, to);
      // Up from the focus, or down from the target: the target is the producer.
      const direction = (neighbours === producers) === (from === focus) ? 'producer' : 'consumer';
      const chain = chainOf(from === focus ? path : path.reverse(), direction);
      const nodes = leadingTo(found, to, neighbours);
      return { nodes, chain, more: nodes.size - chain.length, candidates: [] };
    }
  }
  return undefined;
}

/** The nodes of a search with a way on to `to`, by the edges the search took. No path enumeration. */
function leadingTo(found: Search, to: Node, neighbours: Neighbours): Map<string, Node> {
  const before = new Map<string, Node[]>();
  for (const node of found.nodes.values()) {
    for (const next of neighbours(node)) {
      const list = before.get(nodeKey(next));
      if (list) list.push(node);
      else before.set(nodeKey(next), [node]);
    }
  }
  return search(to, (n) => before.get(nodeKey(n)) ?? []).nodes;
}

/** Constants (ops with no operands) and function or entry-block arguments. */
function isTrivialSource(graph: SsaGraph, node: Node): boolean {
  if (node.kind === 'op') {
    const info = graph.info[node.op.id]!;
    return info.operands.length === 0 && info.captures.length === 0;
  }
  return (
    node.value.def.kind === 'argument' &&
    node.value.def.block.index === 0 &&
    !node.value.def.binding
  );
}
