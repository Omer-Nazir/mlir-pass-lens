import type { SsaGraph, Value } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { computeTrace, type Trace, type TraceSpec } from './trace';
import {
  consumerPoints,
  isConsumerPoint,
  type Node,
  nodeKey,
  nodeOfValue,
  opNodeKey,
  type Point,
  pointKey,
  pointOwner,
  pointTargets,
  producerPoints,
} from './dataflow';
import { enclosingOps, regionBody, topLevel } from './regions';
import { sameTags, type Tagged } from './tags';

/** What the view is about: a value, or an op without results. */
export interface Focus {
  node: Node;
  /** The focused value; undefined when the focus is an op with no results. */
  value: Value | undefined;
}

/** The state of a navigation view. Treated as immutable. */
export interface NavState {
  /**
   * Undefined until one is chosen, when the view shows all IR with nothing marked (as a
   * graph: `wholeGraph`), and after Unfocus, when the view shows what it did.
   */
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
   * Other nodes walks start from, by node key: the last focus after Unfocus, and
   * shown nodes that no data flow connects to the rest (see `connect`).
   */
  anchors: ReadonlyMap<string, Node>;
  /** The whole graph: walks start from every top-level op too, and go into the open regions. */
  whole: boolean;
  /** Nodes the user pinned, by node key: shown whatever else changes, and never hidden. */
  pinned: ReadonlyMap<string, Node>;
  /**
   * Ops the focus was followed to from another pass, by node key, when one became
   * several (see `matchFocus`): shown, and marked, while the focus is among them.
   */
  coFocus: ReadonlyMap<string, Node>;
  /** The user's tags, by node key: on nodes shown or not; they change nothing that is shown. */
  tags: ReadonlyMap<string, Tagged>;
}

export function focusOnValue(value: Value): Focus {
  return { node: nodeOfValue(value), value };
}

/** Whether a node is one of the co-focus ops, or in one of their regions. */
export function inCoFocus(state: NavState, node: Node): boolean {
  return (
    state.coFocus.has(nodeKey(node)) ||
    enclosingOps(node).some((op) => state.coFocus.has(opNodeKey(op)))
  );
}

/** Whether two states show the same thing; a change that keeps the state needs no undo entry. */
export function sameState(a: NavState, b: NavState): boolean {
  return (
    a === b ||
    (sameFocus(a.focus, b.focus) &&
      sameTrace(a.trace, b.trace) &&
      a.whole === b.whole &&
      sameKeys(a.hidden, b.hidden) &&
      sameKeys(a.opened, b.opened) &&
      sameKeys(a.anchors, b.anchors) &&
      sameKeys(a.pinned, b.pinned) &&
      sameKeys(a.coFocus, b.coFocus) &&
      sameTags(a.tags, b.tags) &&
      sameKeys(a.points, b.points))
  );
}

/** Whether two maps have the same keys. */
export function sameKeys(
  a: ReadonlyMap<string, unknown>,
  b: ReadonlyMap<string, unknown>,
): boolean {
  return a.size === b.size && [...a.keys()].every((k) => b.has(k));
}

function sameFocus(a: Focus | undefined, b: Focus | undefined): boolean {
  if (!a || !b) return a === b;
  return a.value === b.value && nodeKey(a.node) === nodeKey(b.node);
}

/** The focus node expanded in both directions; nothing else. */
export function initialPoints(graph: SsaGraph, focus: Node): Map<string, Point> {
  const points = [...producerPoints(graph, focus), ...consumerPoints(graph, focus)];
  return new Map(points.map((p) => [pointKey(p), p]));
}

export function initialState(graph: SsaGraph, focus: Focus | undefined): NavState {
  return {
    focus,
    points: focus ? initialPoints(graph, focus.node) : new Map(),
    trace: undefined,
    hidden: new Map(),
    opened: new Map(),
    anchors: new Map(),
    whole: false,
    pinned: new Map(),
    coFocus: new Map(),
    tags: new Map(),
  };
}

/** Whether the state has nothing to walk from: a view with no focus, before a graph of it is opened. */
export function isEmpty(state: NavState): boolean {
  return !state.focus && !state.whole && state.anchors.size === 0;
}

/**
 * The focus, its co-focus, the traced ops, the anchors, the pinned ops, what expanded points
 * reach from them, and the bodies of opened region ops; hidden nodes stop the walk.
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
   * region op; `anchor`: one of the other starting points; `pin`: pinned;
   * `coFocus`: in the co-focus.
   */
  direction: 'producer' | 'consumer' | 'trace' | 'region' | 'anchor' | 'pin' | 'coFocus';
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

const ownersByPoints = new WeakMap<NavState['points'], Map<string, Point[]>>();

function pointsByOwner(points: NavState['points']): Map<string, Point[]> {
  let byOwner = ownersByPoints.get(points);
  if (byOwner) return byOwner;
  byOwner = new Map();
  for (const point of points.values()) {
    const owner = nodeKey(pointOwner(point));
    const list = byOwner.get(owner);
    if (list) list.push(point);
    else byOwner.set(owner, [point]);
  }
  ownersByPoints.set(points, byOwner);
  return byOwner;
}

/** One step of the walk: what a shown node's expansion points and open region show. */
export function reachedFrom(graph: SsaGraph, state: NavState, node: Node): Step[] {
  const steps: Step[] = [];
  for (const point of pointsByOwner(state.points).get(nodeKey(node)) ?? []) {
    const direction = isConsumerPoint(point) ? 'consumer' : 'producer';
    for (const target of pointTargets(graph, point)) steps.push({ node: target, direction });
  }
  if (node.kind === 'op' && state.opened.has(nodeKey(node)))
    for (const inner of regionBody(graph, node.op))
      steps.push({ node: inner, direction: 'region' });
  return steps;
}

function search(graph: SsaGraph, state: NavState): Reach {
  const focus = state.focus?.node;
  if (isEmpty(state)) return { nodes: new Map(), via: new Map() };
  const visible = new Map<string, Node>(focus && [[nodeKey(focus), focus]]);
  const via = new Map<string, Step & { from: Node }>();
  // Breadth-first from the focus, so each node is reached by a shortest path.
  // Traced nodes, the co-focus, anchors and pinned nodes are starting points too, so expansion points on
  // them work; they join after the focus's own search, so the focus keeps credit.
  const queue = focus ? [focus] : [];
  const startsAs = (nodes: Iterable<Node>, direction: 'trace' | 'coFocus' | 'anchor' | 'pin') =>
    [...nodes].map((node) => ({ node, direction }));
  const later = [
    ...startsAs(traceOf(graph, state)?.nodes.values() ?? [], 'trace'),
    ...startsAs(state.coFocus.values(), 'coFocus'),
    ...startsAs([...state.anchors.values(), ...(state.whole ? topLevel(graph) : [])], 'anchor'),
    ...startsAs(state.pinned.values(), 'pin'),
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
    for (const { node: target, direction } of reachedFrom(graph, state, node)) {
      const key = nodeKey(target);
      if (visible.has(key) || state.hidden.has(key)) continue;
      visible.set(key, target);
      via.set(key, { node: target, direction, from: node });
      queue.push(target);
    }
  }
  return { nodes: visible, via };
}
