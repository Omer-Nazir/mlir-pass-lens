import type { SsaGraph, Value } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { computeTrace, type Trace, type TraceSpec } from './trace';
import {
  consumerPoints,
  isConsumerPoint,
  type Node,
  nodeKey,
  nodeOfValue,
  type Point,
  pointKey,
  pointOwner,
  pointTargets,
  producerPoints,
} from './dataflow';
import { regionBody } from './regions';

/** What the view is about: a value, or an op without results. */
export interface Focus {
  node: Node;
  /** The focused value; undefined when the focus is an op with no results. */
  value: Value | undefined;
}

/** The state of a navigation view. Treated as immutable. */
export interface NavState {
  /** Undefined until one is chosen: the view shows all IR with nothing marked (as a graph: `wholeGraph`). */
  focus: Focus | undefined;
  /** Producer and consumer expansion points, by point key. */
  points: ReadonlyMap<string, Point>;
  /** At most one trace; its ops are derived, not expansion points. */
  trace: TraceSpec | undefined;
  /** Nodes the user hid, by node key: not shown, and not walked through. Never the focus. */
  hidden: ReadonlyMap<string, Node>;
  /** Region ops the user opened, by node key: their bodies are shown while they are. */
  opened: ReadonlyMap<string, Op>;
  /**
   * Earlier foci, by node key: walks start from them too, so Focus Here on a
   * shown node keeps what they showed. Only those the focus's walk doesn't reach.
   * For the whole graph, the top-level ops.
   */
  anchors: ReadonlyMap<string, Node>;
  /** Nodes the user pinned, by node key: shown whatever else changes, and never hidden. */
  pinned: ReadonlyMap<string, Node>;
}

export function focusOnValue(value: Value): Focus {
  return { node: nodeOfValue(value), value };
}

/** Whether two states show the same thing; a change that keeps the state needs no undo entry. */
export function sameState(a: NavState, b: NavState): boolean {
  if (a === b) return true;
  if (!a.focus || !b.focus) {
    if (a.focus !== b.focus) return false;
  } else if (a.focus.value !== b.focus.value || nodeKey(a.focus.node) !== nodeKey(b.focus.node)) {
    return false;
  }
  if (!sameTrace(a.trace, b.trace)) return false;
  if (a.points.size !== b.points.size) return false;
  if (a.hidden.size !== b.hidden.size || [...a.hidden.keys()].some((k) => !b.hidden.has(k)))
    return false;
  if (a.opened.size !== b.opened.size || [...a.opened.keys()].some((k) => !b.opened.has(k)))
    return false;
  if (a.anchors.size !== b.anchors.size || [...a.anchors.keys()].some((k) => !b.anchors.has(k)))
    return false;
  if (a.pinned.size !== b.pinned.size || [...a.pinned.keys()].some((k) => !b.pinned.has(k)))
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

export function initialState(graph: SsaGraph, focus: Focus | undefined): NavState {
  return {
    focus,
    points: focus ? initialPoints(graph, focus.node) : new Map(),
    trace: undefined,
    hidden: new Map(),
    opened: new Map(),
    anchors: new Map(),
    pinned: new Map(),
  };
}

/** Whether the state has nothing to walk from: a view with no focus, before a graph of it is opened. */
export function isEmpty(state: NavState): boolean {
  return !state.focus && state.anchors.size === 0;
}

/**
 * The focus, the traced ops, the anchors, the pinned ops, what expanded points reach from them, and the
 * bodies of opened region ops; hidden nodes stop the walk.
 */
export function visibleNodes(graph: SsaGraph, state: NavState): Map<string, Node> {
  return reach(graph, state).nodes;
}

const traces = new WeakMap<NavState, Trace | undefined>();

/** The state's trace, derived once per state; undefined when there is none (or it no longer connects). */
export function traceOf(graph: SsaGraph, state: NavState): Trace | undefined {
  const { focus } = state;
  if (!state.trace || !focus) return undefined;
  if (!traces.has(state)) traces.set(state, computeTrace(graph, focus.node, state.trace));
  return traces.get(state);
}

function sameTrace(a: TraceSpec | undefined, b: TraceSpec | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind || nodeKey(a.target) !== nodeKey(b.target)) return false;
  if (a.kind === 'directed' || b.kind === 'directed') return true;
  return nodeKey(a.pick) === nodeKey(b.pick) && a.skipTrivialSources === b.skipTrivialSources;
}

/** A step on the way from the focus to a node: which way the edge went. */
interface Step {
  node: Node;
  /**
   * `trace`: the node is on the trace; `region`: in the body of an opened
   * region op; `anchor`: an earlier focus, kept by Focus Here; `pin`: pinned.
   */
  direction: 'producer' | 'consumer' | 'trace' | 'region' | 'anchor' | 'pin';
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
  const focus = state.focus?.node;
  if (isEmpty(state)) return { nodes: new Map(), via: new Map() };
  const byOwner = new Map<string, Point[]>();
  for (const point of state.points.values()) {
    const owner = nodeKey(pointOwner(point));
    const list = byOwner.get(owner);
    if (list) list.push(point);
    else byOwner.set(owner, [point]);
  }
  const visible = new Map<string, Node>(focus && [[nodeKey(focus), focus]]);
  const via = new Map<string, Step & { from: Node }>();
  // Breadth-first from the focus, so each node is reached by a shortest path.
  // Traced nodes, anchors and pinned nodes are starting points too, so expansion points on
  // them work; they join after the focus's own search, so the focus keeps credit.
  const queue = focus ? [focus] : [];
  const later: { node: Node; direction: 'trace' | 'anchor' | 'pin' }[] = [
    ...[...(traceOf(graph, state)?.nodes.values() ?? [])].map((node) => ({
      node,
      direction: 'trace' as const,
    })),
    ...[...state.anchors.values()].map((node) => ({ node, direction: 'anchor' as const })),
    ...[...state.pinned.values()].map((node) => ({ node, direction: 'pin' as const })),
  ];
  for (let i = 0; ; i++) {
    if (i === queue.length) {
      for (const { node, direction } of later.splice(0)) {
        const key = nodeKey(node);
        if (visible.has(key) || state.hidden.has(key)) continue;
        visible.set(key, node);
        if (focus) via.set(key, { node, direction, from: focus });
        queue.push(node);
      }
      if (i === queue.length) break;
    }
    const node = queue[i]!;
    const reached = (target: Node, direction: Step['direction']): void => {
      const key = nodeKey(target);
      if (visible.has(key) || state.hidden.has(key)) return;
      visible.set(key, target);
      via.set(key, { node: target, direction, from: node });
      queue.push(target);
    };
    for (const point of byOwner.get(nodeKey(node)) ?? []) {
      const direction = isConsumerPoint(point) ? 'consumer' : 'producer';
      for (const target of pointTargets(graph, point)) reached(target, direction);
    }
    if (node.kind === 'op' && state.opened.has(nodeKey(node))) {
      for (const inner of regionBody(graph, node.op)) reached(inner, 'region');
    }
  }
  return { nodes: visible, via };
}
