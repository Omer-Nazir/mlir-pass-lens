import type { SsaGraph, Value } from '../ssa/graph';
import { computeTrace, type Trace, type TraceSpec } from './trace';
import {
  consumerPoints,
  type Node,
  nodeKey,
  nodeOfValue,
  type Point,
  pointKey,
  pointOwner,
  pointTargets,
  producerPoints,
} from './dataflow';

export type RemainingIr = 'gaps' | 'hidden';

/** What the view is about: a value, or an op without results (SPEC §5.1). */
export interface Focus {
  node: Node;
  /** The focused value; undefined when the focus is an op with no results. */
  value: Value | undefined;
}

/** The state of a navigation view (SPEC §5.4). Treated as immutable. */
export interface NavState {
  focus: Focus;
  /** Producer and consumer expansion points, by point key. */
  points: ReadonlyMap<string, Point>;
  /** At most one trace (SPEC §5.7); its ops are derived, not expansion points. */
  trace: TraceSpec | undefined;
  remaining: RemainingIr;
}

export function focusOnValue(value: Value): Focus {
  return { node: nodeOfValue(value), value };
}

/** Whether two states show the same thing; a change that keeps the state needs no undo entry. */
export function sameState(a: NavState, b: NavState): boolean {
  if (a === b) return true;
  if (a.remaining !== b.remaining || a.focus.value !== b.focus.value) return false;
  if (!sameTrace(a.trace, b.trace)) return false;
  if (nodeKey(a.focus.node) !== nodeKey(b.focus.node) || a.points.size !== b.points.size)
    return false;
  return [...a.points.keys()].every((k) => b.points.has(k));
}

/** The focus node expanded in both directions; nothing else (SPEC §5.4). */
export function initialPoints(graph: SsaGraph, focus: Node): Map<string, Point> {
  const points = new Map<string, Point>();
  for (const p of [...producerPoints(graph, focus), ...consumerPoints(graph, focus)]) {
    points.set(pointKey(p), p);
  }
  return points;
}

export function initialState(graph: SsaGraph, focus: Focus, remaining: RemainingIr): NavState {
  return { focus, points: initialPoints(graph, focus.node), trace: undefined, remaining };
}

/**
 * Visible nodes, recomputed from scratch: the focus and every node reachable
 * from it by following edges out of expanded points. A point on a node that
 * is no longer reachable lies dormant, so collapsing one path keeps whatever
 * another path still reaches.
 */
/** Expansion reach plus the traced ops. */
export function visibleNodes(graph: SsaGraph, state: NavState): Map<string, Node> {
  const reached = reach(graph, state).nodes;
  const trace = traceOf(graph, state);
  return trace ? new Map([...reached, ...trace.nodes]) : reached;
}

const traces = new WeakMap<NavState, Trace | undefined>();

/** The state's trace, derived once per state; undefined when there is none (or it no longer connects). */
export function traceOf(graph: SsaGraph, state: NavState): Trace | undefined {
  if (!state.trace) return undefined;
  if (!traces.has(state)) traces.set(state, computeTrace(graph, state.focus.node, state.trace));
  return traces.get(state);
}

function sameTrace(a: TraceSpec | undefined, b: TraceSpec | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.kind === b.kind && a.candidate === b.candidate && nodeKey(a.target) === nodeKey(b.target)
  );
}

/** A step on the way from the focus to a node: which way the edge went. */
interface Step {
  node: Node;
  direction: 'producer' | 'consumer';
}

/** How a visible node was reached from the focus (for the hover); empty for the focus. */
export function reachedPath(graph: SsaGraph, state: NavState, node: Node): Step[] {
  const { via } = reach(graph, state);
  const path: Step[] = [];
  for (let key = nodeKey(node), step = via.get(key); step; step = via.get(key)) {
    path.unshift({ node: step.node, direction: step.direction });
    key = nodeKey(step.from);
  }
  return path;
}

interface Reach {
  nodes: Map<string, Node>;
  via: Map<string, Step & { from: Node }>;
}

// States are immutable, so one search per state serves the render and every hover.
const reachByState = new WeakMap<NavState, Reach>();

function reach(graph: SsaGraph, state: NavState): Reach {
  const cached = reachByState.get(state);
  if (cached) return cached;
  const result = search(graph, state);
  reachByState.set(state, result);
  return result;
}

function search(graph: SsaGraph, state: NavState): Reach {
  const byOwner = new Map<string, Point[]>();
  for (const point of state.points.values()) {
    const owner = nodeKey(pointOwner(point));
    const list = byOwner.get(owner);
    if (list) list.push(point);
    else byOwner.set(owner, [point]);
  }
  const visible = new Map<string, Node>([[nodeKey(state.focus.node), state.focus.node]]);
  const via = new Map<string, Step & { from: Node }>();
  // Breadth-first, so each node is reached by a shortest path.
  const queue = [state.focus.node];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]!;
    for (const point of byOwner.get(nodeKey(node)) ?? []) {
      const direction = point.kind === 'consumers' ? 'consumer' : 'producer';
      for (const target of pointTargets(graph, point)) {
        const key = nodeKey(target);
        if (visible.has(key)) continue;
        visible.set(key, target);
        via.set(key, { node: target, direction, from: node });
        queue.push(target);
      }
    }
  }
  return { nodes: visible, via };
}
