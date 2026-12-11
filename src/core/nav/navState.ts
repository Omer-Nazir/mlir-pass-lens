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

/** What the view is about: a value, or an op without results. */
export interface Focus {
  node: Node;
  /** The focused value; undefined when the focus is an op with no results. */
  value: Value | undefined;
}

/** The state of a navigation view. Treated as immutable. */
export interface NavState {
  focus: Focus;
  /** Producer and consumer expansion points, by point key. */
  points: ReadonlyMap<string, Point>;
  /** At most one trace; its ops are derived, not expansion points. */
  trace: TraceSpec | undefined;
  /** Nodes the user hid, by node key: not shown, and not walked through. Never the focus. */
  hidden: ReadonlyMap<string, Node>;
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
  if (a.hidden.size !== b.hidden.size || [...a.hidden.keys()].some((k) => !b.hidden.has(k)))
    return false;
  return [...a.points.keys()].every((k) => b.points.has(k));
}

/** The focus node expanded in both directions; nothing else. */
export function initialPoints(graph: SsaGraph, focus: Node): Map<string, Point> {
  const points = new Map<string, Point>();
  for (const p of [...producerPoints(graph, focus), ...consumerPoints(graph, focus)]) {
    points.set(pointKey(p), p);
  }
  return points;
}

export function initialState(graph: SsaGraph, focus: Focus, remaining: RemainingIr): NavState {
  return {
    focus,
    points: initialPoints(graph, focus.node),
    trace: undefined,
    hidden: new Map(),
    remaining,
  };
}

// States are immutable, so one search per state serves the render and every hover.
const visibleByState = new WeakMap<NavState, Map<string, Node>>();

/** The focus, the traced ops, and what expanded points reach from them; hidden nodes stop the walk. */
export function visibleNodes(graph: SsaGraph, state: NavState): Map<string, Node> {
  let visible = visibleByState.get(state);
  if (!visible) visibleByState.set(state, (visible = search(graph, state)));
  return visible;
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
  if (a.kind !== b.kind || nodeKey(a.target) !== nodeKey(b.target)) return false;
  if (a.kind === 'directed' || b.kind === 'directed') return true;
  return nodeKey(a.pick) === nodeKey(b.pick) && a.skipTrivialSources === b.skipTrivialSources;
}

function search(graph: SsaGraph, state: NavState): Map<string, Node> {
  const byOwner = new Map<string, Point[]>();
  for (const point of state.points.values()) {
    const owner = nodeKey(pointOwner(point));
    const list = byOwner.get(owner);
    if (list) list.push(point);
    else byOwner.set(owner, [point]);
  }
  const visible = new Map<string, Node>([[nodeKey(state.focus.node), state.focus.node]]);
  // Traced nodes are starting points too, so expansion points on them work.
  const queue = [state.focus.node];
  const traced = [...(traceOf(graph, state)?.nodes.values() ?? [])];
  for (let i = 0; ; i++) {
    if (i === queue.length) {
      for (const node of traced.splice(0)) {
        const key = nodeKey(node);
        if (visible.has(key) || state.hidden.has(key)) continue;
        visible.set(key, node);
        queue.push(node);
      }
      if (i === queue.length) break;
    }
    const node = queue[i]!;
    for (const point of byOwner.get(nodeKey(node)) ?? []) {
      for (const target of pointTargets(graph, point)) {
        const key = nodeKey(target);
        if (visible.has(key) || state.hidden.has(key)) continue;
        visible.set(key, target);
        queue.push(target);
      }
    }
  }
  return visible;
}
