import { boundValue } from '../ssa/carried';
import type { SsaGraph, Value } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { connect } from './connect';
import {
  consumerPoints,
  definedValues,
  directionLevels,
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
import { nameAt, opAtLine } from './focusAt';
import { bodyOpCount, enclosingOps, opsWithBody, overviewOps, topLevel } from './regions';
import {
  type Focus,
  focusOnValue,
  initialPoints,
  inCoFocus,
  initialState,
  isEmpty,
  type NavState,
  sameKeys,
  sameState,
  traceOf,
  visibleNodes,
} from './navState';
import { nodeTint, type TintRole } from './nodeTint';
import { candidatesOf, computeTrace, type Question, type TraceSpec } from './trace';

/** What the cursor is on, for the view actions. */
export interface Target {
  node: Node;
  /** The value named under the cursor (a definition or a use), if any. */
  value: Value | undefined;
  /** Set when the cursor is on an operand: the op and the slot. */
  operand: { op: Node & { kind: 'op' }; slot: number } | undefined;
}

export function targetAt(graph: SsaGraph, line: number, column: number): Target | undefined {
  const name = nameAt(graph, line, column);
  if (name?.use) {
    const site = name.use.use.site;
    return {
      node: { kind: 'op', op: site },
      value: name.value,
      operand: { op: { kind: 'op', op: site }, slot: name.use.operand },
    };
  }
  if (name) return { node: nodeOfValue(name.value), value: name.value, operand: undefined };
  const op = opAtLine(graph, line);
  return op && { node: { kind: 'op', op }, value: undefined, operand: undefined };
}

function withPoints(
  state: NavState,
  add: Point[],
  remove: (p: Point) => boolean = () => false,
): NavState {
  const points = new Map([...state.points].filter(([, p]) => !remove(p)));
  for (const p of add) points.set(pointKey(p), p);
  return { ...state, points };
}

/** Adds expansion points; what they reach is shown again, also nodes the user hid. */
function expand(graph: SsaGraph, state: NavState, add: Point[]): NavState {
  // Without a focus, there may be nothing to reach it from, or nothing left to show.
  if (!state.focus && (isEmpty(state) || state.whole)) return state;
  const next = withPoints(state, add);
  const reached = new Set(add.flatMap((p) => pointTargets(graph, p)).map(nodeKey));
  if (![...state.hidden.keys()].some((k) => reached.has(k))) return next;
  return { ...next, hidden: new Map([...state.hidden].filter(([k]) => !reached.has(k))) };
}

/** Expand Producers; on an operand, Expand This Operand. */
export function expandProducers(graph: SsaGraph, state: NavState, target: Target): NavState {
  if (target.operand)
    return expand(graph, state, [
      { kind: 'operand', op: target.operand.op.op, slot: target.operand.slot },
    ]);
  return expand(graph, state, producerPoints(graph, target.node));
}

/**
 * Expand Consumers: users of the result under the cursor, or of all the
 * op's results; for an op whose values leave its region, the region's owner.
 */
export function expandConsumers(graph: SsaGraph, state: NavState, target: Target): NavState {
  return expand(graph, state, [
    ...consumerValues(graph, target).map((value): Point => ({ kind: 'consumers', value })),
    ...exitPoints(graph, target.node),
  ]);
}

/** The node's own consumer points: its way out of its region, and the readers of its writes. */
function exitPoints(graph: SsaGraph, node: Node): Point[] {
  return consumerPoints(graph, node).filter((p) => p.kind === 'exit' || p.kind === 'memory');
}

/**
 * Hide: the node goes to a gap, with what is reached only through it. Without a
 * focus to reach things from, only with what is in it. The focus can't be hidden.
 */
export function hideNode(graph: SsaGraph, state: NavState, target: Target): NavState {
  return hideNodes(graph, state, [target.node]);
}

/** Hide, on several nodes in one change. The focus among them is skipped. */
export function hideNodes(graph: SsaGraph, state: NavState, nodes: readonly Node[]): NavState {
  const focus = state.focus && nodeKey(state.focus.node);
  const hiding = new Map(
    nodes
      .map((node) => [nodeKey(node), node] as const)
      .filter(([key]) => key !== focus && !state.hidden.has(key)),
  );
  const [first] = hiding.values();
  if (isEmpty(state) || !first) return state;
  const from = rooted(graph, state, first);
  const hidden: NavState = {
    ...from,
    hidden: new Map([...from.hidden, ...hiding]),
    pinned: new Map([...from.pinned].filter(([key]) => !hiding.has(key))),
  };
  if (state.focus) return hidden;
  const within = insideOf(hiding);
  return connect(
    graph,
    hidden,
    shownBut(graph, state, (node) => !within(node)),
  );
}

/**
 * Unhide: the nodes come back as they were before Hide, with what was reached
 * only through them.
 */
export function unhideNodes(state: NavState, nodes: readonly Node[]): NavState {
  const unhiding = new Set(nodes.map(nodeKey));
  const hidden = new Map([...state.hidden].filter(([key]) => !unhiding.has(key)));
  return hidden.size === state.hidden.size ? state : { ...state, hidden };
}

export function unhideAll(state: NavState): NavState {
  return state.hidden.size === 0 ? state : { ...state, hidden: new Map() };
}

/** The nodes a view shows, other than by a pin alone, that `keep` asks for. */
function shownBut(
  graph: SsaGraph,
  state: NavState,
  keep: (node: Node) => boolean = () => true,
): Map<string, Node> {
  return new Map([...visibleNodes(graph, unpinAll(state))].filter(([, node]) => keep(node)));
}

/** Whether a node is in a region of an op with one of these keys. */
function insideOf(keys: { has(key: string): boolean }): (node: Node) => boolean {
  return (node) => enclosingOps(node).some((op) => keys.has(opNodeKey(op)));
}

/**
 * The same view with everything hung from the focus, or without one from `node`,
 * so that collapsing or hiding there takes what depends on it. The whole
 * graph is shown by its open regions instead.
 */
function rooted(graph: SsaGraph, state: NavState, node: Node): NavState {
  if (state.anchors.size === 0 || state.whole) return state;
  const key = nodeKey(node);
  const anchors = new Map<string, Node>(state.focus ? [] : [[key, node]]);
  return connect(graph, { ...state, anchors }, shownBut(graph, state));
}

/** Pin: the node stays shown, whatever happens to the focus, levels, regions and expansions. */
export function pinNode(graph: SsaGraph, state: NavState, target: Target): NavState {
  return pinNodes(graph, state, [target.node]);
}

/** Pin, on several nodes in one change. */
export function pinNodes(graph: SsaGraph, state: NavState, nodes: readonly Node[]): NavState {
  const shown = visibleNodes(graph, state);
  const pinning = nodes
    .map((node) => [nodeKey(node), node] as const)
    .filter(([key]) => !state.pinned.has(key) && shown.has(key));
  if (pinning.length === 0) return state;
  return { ...state, pinned: new Map([...state.pinned, ...pinning]) };
}

/** Unpin: the node goes, unless something else shows it. */
export function unpinNode(state: NavState, target: Target): NavState {
  return unpinNodes(state, [target.node]);
}

/** Unpin, on several nodes in one change. */
export function unpinNodes(state: NavState, nodes: readonly Node[]): NavState {
  const unpinning = new Set(nodes.map(nodeKey));
  const pinned = new Map([...state.pinned].filter(([key]) => !unpinning.has(key)));
  return pinned.size === state.pinned.size ? state : { ...state, pinned };
}

export function unpinAll(state: NavState): NavState {
  return { ...state, pinned: new Map() };
}

/**
 * `after`, a change to `before`, with only the op itself kept by a pin. A pinned
 * node the change took away but for its pin loses its expansions and its open
 * region: what they showed goes, as it would have without the pin.
 */
export function pinsAlone(graph: SsaGraph, before: NavState, after: NavState): NavState {
  if (after.pinned.size === 0) return after;
  const was = visibleNodes(graph, unpinAll(before));
  const now = visibleNodes(graph, unpinAll(after));
  const left = new Set([...after.pinned.keys()].filter((key) => was.has(key) && !now.has(key)));
  if (left.size === 0) return after;
  return {
    ...after,
    points: new Map([...after.points].filter(([, p]) => !left.has(nodeKey(pointOwner(p))))),
    opened: new Map([...after.opened].filter(([key]) => !left.has(key))),
  };
}

/** Unfocus: the view shows what it did, with nothing marked. A trace, which leads to the focus, goes. */
export function unfocus(graph: SsaGraph, state: NavState): NavState {
  if (!state.focus) return state;
  const { node } = state.focus;
  const anchors = new Map([[nodeKey(node), node]]);
  return connect(
    graph,
    { ...state, focus: undefined, trace: undefined, anchors, coFocus: new Map() },
    shownBut(graph, state),
  );
}

/** Whether Open Region applies: a shown region op with a body, not open yet. */
export function canOpenRegion(graph: SsaGraph, state: NavState, node: Node): boolean {
  if (node.kind !== 'op' || bodyOpCount(node.op) === 0) return false;
  const key = nodeKey(node);
  return !state.opened.has(key) && visibleNodes(graph, state).has(key);
}

/** Open Region: the op's body is shown, the way expanded points are. */
export function openRegion(graph: SsaGraph, state: NavState, target: Target): NavState {
  const node = target.node;
  if (node.kind !== 'op' || !canOpenRegion(graph, state, node)) return state;
  return { ...state, opened: new Map([...state.opened, [nodeKey(node), node.op]]) };
}

/** How far Expand and Collapse Sub-Regions go: the regions directly in the op, or nested ones too. */
export type Depth = 'one' | 'all';

/**
 * Expand Sub-Regions: an op's region opens, with those directly in it, or all at
 * any depth. Without an op, Expand Regions: those of the outermost ops shown, or
 * of every op.
 */
export function expandRegions(
  graph: SsaGraph,
  state: NavState,
  depth: Depth,
  within?: Node,
): NavState {
  const starts = within
    ? new Set([nodeKey(within)])
    : new Set(outermost(visibleNodes(graph, state)).map(nodeKey));
  const opened = new Map(state.opened);
  const inside = new Set<Op>();
  // In text order, so an op comes after the one around it.
  for (const op of opsWithBody(graph)) {
    const key = opNodeKey(op);
    const { owner } = op.block.region;
    const start = starts.has(key);
    if (!start && !(owner && inside.has(owner))) continue;
    if (depth === 'all' || (start && within)) inside.add(op);
    opened.set(key, op);
  }
  return opened.size === state.opened.size ? state : { ...state, opened };
}

/**
 * Collapse Sub-Regions: the regions directly in an op close, or all at any
 * depth, and its own stays open. Without an op, Collapse Regions: those of the
 * outermost ops shown, or every region. One level leaves the nested regions as
 * they are, for when the ones around them open again.
 */
export function collapseRegions(
  graph: SsaGraph,
  state: NavState,
  depth: Depth,
  within?: Node,
): NavState {
  let closing: (op: Op) => boolean;
  if (within) {
    const inside = insideOf(new Set([nodeKey(within)]));
    closing = (op) =>
      depth === 'all'
        ? inside({ kind: 'op', op })
        : within.kind === 'op' && op.block.region.owner === within.op;
  } else if (depth === 'all') closing = () => true;
  else {
    const outer = new Set(outermost(visibleNodes(graph, state)).map(nodeKey));
    closing = (op) => outer.has(opNodeKey(op));
  }
  return closeRegions(
    graph,
    state,
    [...state.opened].filter(([, op]) => closing(op)).map(([key]) => key),
  );
}

/** The shown nodes that are in no other shown op. */
function outermost(shown: ReadonlyMap<string, Node>): Node[] {
  return [...shown.values()].filter(
    (node) => !enclosingOps(node).some((op) => shown.has(opNodeKey(op))),
  );
}

/**
 * All of the IR as a graph, with no region open that isn't needed: only those
 * already open, and those around what was shown. With nothing open at the top,
 * which would be no more than a closed box, the overview opens. It is a state
 * like any other, so regions open and close and ops hide in it. A focus and
 * its expansions stay.
 */
export function wholeGraph(graph: SsaGraph, state: NavState): NavState {
  const bare: NavState = { ...state, hidden: new Map() };
  const opened = openAround(state.opened, visibleNodes(graph, bare).values());
  if (!topLevel(graph).some((node) => opened.has(nodeKey(node))))
    for (const op of overviewOps(graph)) opened.set(opNodeKey(op), op);
  return { ...bare, opened, anchors: new Map(), whole: true };
}

/** The open regions with those around some nodes. */
function openAround(opened: ReadonlyMap<string, Op>, nodes: Iterable<Node>): Map<string, Op> {
  const all = new Map(opened);
  for (const node of nodes) for (const op of enclosingOps(node)) all.set(opNodeKey(op), op);
  return all;
}

/** The whole graph with a node it doesn't show: the regions around it open, and come out of hiding. */
function revealed(state: NavState, node: Node): NavState {
  const around = openAround(new Map(), [node]);
  return {
    ...state,
    opened: new Map([...state.opened, ...around]),
    hidden: new Map([...state.hidden].filter(([k]) => k !== nodeKey(node) && !around.has(k))),
  };
}

/**
 * Close Region: everything in the region goes, also what an earlier focus or a
 * trace in it kept shown; what they showed outside it stays. Around the focus,
 * whose own walk is in the region, only the rest of the body goes.
 */
export function closeRegion(graph: SsaGraph, state: NavState, target: Target): NavState {
  return closeRegions(graph, state, [nodeKey(target.node)]);
}

function closeRegions(graph: SsaGraph, state: NavState, regions: readonly string[]): NavState {
  const closing = new Set(regions.filter((key) => state.opened.has(key)));
  if (closing.size === 0) return state;
  const without = (keys: ReadonlySet<string>): NavState => ({
    ...state,
    opened: new Map([...state.opened].filter(([k]) => !keys.has(k))),
  });
  const aroundFocus = new Set(
    (state.focus ? enclosingOps(state.focus.node) : []).map((op) => opNodeKey(op)),
  );
  // Those around the focus first: what only they showed is then not kept.
  const around = without(new Set([...closing].filter((key) => aroundFocus.has(key))));
  for (const key of aroundFocus) closing.delete(key);
  if (closing.size === 0) return around;
  const inside = (node: Node): boolean =>
    enclosingOps(node).some((op) => closing.has(opNodeKey(op)));
  const traced = traceOf(graph, state);
  return connect(
    graph,
    {
      ...around,
      opened: new Map([...around.opened].filter(([k]) => !closing.has(k))),
      trace: traced && [...traced.nodes.values()].some(inside) ? undefined : state.trace,
      anchors: new Map([...state.anchors].filter(([, node]) => !inside(node))),
      coFocus: new Map([...state.coFocus].filter(([, node]) => !inside(node))),
    },
    shownBut(graph, around, (node) => !inside(node)),
  );
}

/**
 * Without the expansion points `remove` asks for, and what only they showed,
 * also when an earlier focus had shown it. The same state if there are none.
 */
function collapse(
  graph: SsaGraph,
  state: NavState,
  node: Node,
  remove: (p: Point) => boolean,
): NavState {
  const key = nodeKey(node);
  const from = rooted(graph, state, node);
  const after = withPoints(from, [], (p) => nodeKey(pointOwner(p)) === key && remove(p));
  return after.points.size === from.points.size ? state : after;
}

export function collapseProducers(graph: SsaGraph, state: NavState, target: Target): NavState {
  return collapse(graph, state, target.node, (p) => !isConsumerPoint(p));
}

export function collapseOperand(graph: SsaGraph, state: NavState, target: Target): NavState {
  if (!target.operand) return state;
  const { op, slot } = target.operand;
  const point: Point = { kind: 'operand', op: op.op, slot };
  const key = pointKey(point);
  const shown = new Set(pointTargets(graph, point).map(nodeKey));
  return collapse(
    graph,
    state,
    op,
    (p) =>
      pointKey(p) === key ||
      (p.kind === 'link' && p.way === 'producers' && shown.has(nodeKey(p.to))),
  );
}

export function collapseConsumers(graph: SsaGraph, state: NavState, target: Target): NavState {
  const values = new Set(consumerValues(graph, target));
  // On one of several results, the others' consumers stay.
  const others = new Set(
    definedValues(graph, target.node)
      .filter((value) => value.uses.length > 0 && !values.has(value))
      .flatMap((value) => pointTargets(graph, { kind: 'consumers', value }).map(nodeKey)),
  );
  return collapse(graph, state, target.node, (p) =>
    p.kind === 'consumers'
      ? values.has(p.value)
      : p.kind === 'link'
        ? p.way === 'consumers' && !others.has(nodeKey(p.to))
        : isConsumerPoint(p),
  );
}

/** The ways an op badge points: up to its producers, down to its consumers. */
export type BadgeWay = 'producers' | 'consumers';

const expandedOwners = new WeakMap<NavState, Record<BadgeWay, Set<string>>>();

/**
 * Whether the node's producers (or consumers) are expanded: an expansion
 * point that way is on it, so collapsing them would change the view.
 */
export function isExpanded(state: NavState, node: Node, way: BadgeWay): boolean {
  let owners = expandedOwners.get(state);
  if (!owners) {
    owners = { producers: new Set(), consumers: new Set() };
    for (const point of state.points.values()) {
      owners[isConsumerPoint(point) ? 'consumers' : 'producers'].add(nodeKey(pointOwner(point)));
    }
    expandedOwners.set(state, owners);
  }
  return owners[way].has(nodeKey(node));
}

/** A click on an op's badge: collapses that way if it is expanded, else expands it. */
export function toggleWay(graph: SsaGraph, state: NavState, node: Node, way: BadgeWay): NavState {
  const whole: Target = { node, value: undefined, operand: undefined };
  const [expandWay, collapseWay] =
    way === 'producers'
      ? [expandProducers, collapseProducers]
      : [expandConsumers, collapseConsumers];
  return (isExpanded(state, node, way) ? collapseWay : expandWay)(graph, state, whole);
}

/**
 * A click on a loop node's badge: a loop node is a producer and a consumer,
 * so the click collapses both ways when both are expanded, else expands both.
 */
export function toggleLoop(graph: SsaGraph, state: NavState, node: Node): NavState {
  const whole: Target = { node, value: undefined, operand: undefined };
  if (isExpanded(state, node, 'producers') && isExpanded(state, node, 'consumers')) {
    return collapseConsumers(graph, collapseProducers(graph, state, whole), whole);
  }
  return expandConsumers(graph, expandProducers(graph, state, whole), whole);
}

/** How deep Expand Levels goes: a number of steps, or until nothing new is reached. */
export type Levels = number | 'all';

/**
 * Expand Levels: the node's producers (or consumers), then theirs, `levels`
 * steps deep. Each node is expanded once, so cycles end the walk.
 */
export function expandLevels(
  graph: SsaGraph,
  state: NavState,
  node: Node,
  way: BadgeWay,
  levels: Levels,
): NavState {
  const pointsOf = way === 'producers' ? producerPoints : consumerPoints;
  const seen = new Set([nodeKey(node)]);
  const add: Point[] = [];
  let frontier = [node];
  for (let level = 0; frontier.length > 0 && (levels === 'all' || level < levels); level++) {
    const next: Node[] = [];
    for (const from of frontier) {
      for (const point of pointsOf(graph, from)) {
        add.push(point);
        for (const target of pointTargets(graph, point)) {
          const key = nodeKey(target);
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(target);
        }
      }
    }
    frontier = next;
  }
  return expand(graph, state, add);
}

/**
 * A Levels choice on the focus: that way shows exactly the producers (or
 * consumers) up to `levels` steps away. Farther ones go, and so does what is
 * neither a producer nor a consumer, shown from an expansion or an earlier
 * focus; a trace that reaches a farther one goes too. The other way stays, so
 * a loop node near enough on that side does. `all` only expands.
 */
export function showLevels(
  graph: SsaGraph,
  state: NavState,
  node: Node,
  way: BadgeWay,
  levels: Levels,
): NavState {
  const key = nodeKey(node);
  if (levels === 'all' || !state.focus || key !== nodeKey(state.focus.node))
    return expandLevels(graph, state, node, way, levels);
  const each = directionLevels(graph, node);
  const own = each[way];
  const other = each[way === 'producers' ? 'consumers' : 'producers'];
  const tooFar = (k: string): boolean => (own.get(k) ?? 0) > levels && !other.has(k);
  // The other way's walk stays: from the focus, and from nodes that way. This way's is made anew.
  const keeps = (point: Point): boolean => {
    const owner = nodeKey(pointOwner(point));
    return isConsumerPoint(point) !== (way === 'consumers') && (owner === key || other.has(owner));
  };
  const traced = traceOf(graph, state);
  const near: NavState = {
    ...state,
    points: new Map([...state.points].filter(([, point]) => keeps(point))),
    trace: traced && [...traced.nodes.keys()].some(tooFar) ? undefined : state.trace,
    anchors: new Map(),
    whole: false,
  };
  const chosen = expandLevels(graph, near, node, way, levels);
  return onlyReached(
    graph,
    connect(
      graph,
      chosen,
      shownBut(graph, state, (shown) => other.has(nodeKey(shown))),
    ),
  );
}

/** Without the expansion points and opened regions nothing shown reaches: they would come back later. */
function onlyReached(graph: SsaGraph, state: NavState): NavState {
  const shown = visibleNodes(graph, state);
  return {
    ...state,
    points: new Map([...state.points].filter(([, p]) => shown.has(nodeKey(pointOwner(p))))),
    opened: new Map([...state.opened].filter(([key]) => shown.has(key))),
  };
}

/** On an operand the target is the op using it; otherwise a named result counts alone. */
function consumerValues(graph: SsaGraph, target: Target): Value[] {
  const values =
    !target.operand && target.value ? [target.value] : definedValues(graph, target.node);
  // A value without uses has no consumers to show.
  return values.filter((v) => v.uses.length > 0);
}

/** The focus for Focus Here / Open in New View: the value under the cursor, else the op's first result. */
export function focusOfTarget(graph: SsaGraph, target: Target): Focus {
  if (target.value) return focusOnValue(target.value);
  const first = definedValues(graph, target.node)[0];
  return first ? focusOnValue(first) : { node: target.node, value: undefined };
}

/**
 * Focus Here: the new focus is expanded both ways. On a shown node the view
 * keeps everything it showed, hung from the new focus as if it had been
 * expanded from there. The whole graph stays whole: the regions around a node
 * not shown open. In any other view, only expansion points reachable from such
 * a node stay. Either way, points no longer reached are dropped. The co-focus of
 * ops the focus came from stays one while the focus is in it.
 */
export function focusHere(graph: SsaGraph, before: NavState, focus: Focus): NavState {
  const focusKey = nodeKey(focus.node);
  const shown = visibleNodes(graph, before).has(focusKey);
  const state = before.whole && !shown ? revealed(before, focus.node) : before;
  const keeps = shown || before.whole;
  const next: NavState = {
    ...state,
    focus,
    // Reachability counts the new focus's own expansion in both directions.
    points: new Map([...state.points, ...initialPoints(graph, focus.node)]),
    // The new focus is always shown.
    hidden: new Map([...state.hidden].filter(([k]) => k !== focusKey)),
    trace: undefined,
    anchors: new Map(),
    coFocus: inCoFocus(state, focus.node) ? state.coFocus : new Map(),
  };
  return onlyReached(graph, connect(graph, next, keeps ? shownBut(graph, state) : new Map()));
}

/** Show Only Focus: everything else goes, but pins. The focus's arrows bring its neighbours back. */
export function focusOnly(state: NavState): NavState {
  if (!state.focus) return state;
  return {
    ...state,
    points: new Map(),
    trace: undefined,
    opened: new Map(),
    anchors: new Map(),
    whole: false,
    coFocus: new Map(),
  };
}

/**
 * Show Only This Node: the node becomes the focus and everything else goes but
 * pins, in one change. On the focus itself, Show Only Focus.
 */
export function nodeOnly(graph: SsaGraph, state: NavState, target: Target): NavState {
  if (state.focus && nodeKey(state.focus.node) === nodeKey(target.node)) return focusOnly(state);
  return focusOnly(focusHere(graph, state, focusOfTarget(graph, target)));
}

/** The roles Show Only Producers and Consumers keeps. */
const KEPT_ROLES: ReadonlySet<TintRole> = new Set(['focus', 'producer', 'consumer', 'loop']);

/**
 * Show Only Producers and Consumers: the focus and the producers, consumers
 * and loop nodes shown stay, with pins; related nodes go, and the whole graph
 * is whole no more. What is kept hangs from the focus as if it had been
 * expanded from there. A region stays open while a node on the data's path
 * through it is kept, as only the open region shows that node; other kept
 * nodes show in the boxes of the ops around them. The same state when nothing
 * would go.
 */
export function producersAndConsumersOnly(graph: SsaGraph, state: NavState): NavState {
  if (!state.focus) return state;
  const shown = visibleNodes(graph, state);
  const kept = new Map(
    [...shown].filter(
      ([, node]) => inCoFocus(state, node) || KEPT_ROLES.has(nodeTint(graph, state, node).role),
    ),
  );
  const keeps = (node: Node): boolean => kept.has(nodeKey(node)) || state.hidden.has(nodeKey(node));
  // Points that show only kept nodes are the user's own expansions: they stay, to collapse as before.
  const points = new Map(
    [...state.points].filter(
      ([, p]) => p.kind !== 'link' && keeps(pointOwner(p)) && pointTargets(graph, p).every(keeps),
    ),
  );
  const onPath = new Set(
    [...kept.values()].flatMap((node) =>
      nodeTint(graph, state, node).steps ? enclosingOps(node).slice(0, 1) : [],
    ),
  );
  const opened = new Map([...state.opened].filter(([key, op]) => kept.has(key) && onPath.has(op)));
  const traced = traceOf(graph, state);
  const base: NavState = {
    ...state,
    points,
    opened,
    trace: traced && [...traced.nodes.keys()].every((k) => kept.has(k)) ? state.trace : undefined,
    anchors: new Map(),
    whole: false,
  };
  const next = onlyReached(graph, connect(graph, base, kept));
  if (!state.whole && sameKeys(visibleNodes(graph, next), shown)) return state;
  return next;
}

/**
 * Reset View: the current focus, and its co-focus, back in the initial state, without pins. Without
 * a focus only the whole graph has one to go back to: the overview.
 */
export function resetView(graph: SsaGraph, state: NavState): NavState {
  if (!state.focus) return state.whole ? wholeGraph(graph, initialState(graph, undefined)) : state;
  return {
    ...state,
    points: initialPoints(graph, state.focus.node),
    trace: undefined,
    hidden: new Map(),
    opened: new Map(),
    anchors: new Map(),
    whole: false,
    pinned: new Map(),
  };
}

/**
 * The operand a labelled region argument stands for (`%in` → `%3`), if it
 * has an `ins`/`outs` binding; `iter_args`-style bindings show theirs in the text.
 */
export function argumentOperand(
  graph: SsaGraph,
  value: Value,
): { value: Value; target: Target } | undefined {
  const binding = value.def.kind === 'argument' ? value.def.binding : undefined;
  if (!binding || binding.kind === 'binding') return undefined;
  const operand = boundValue(graph, value);
  if (!operand) return undefined;
  const op: Node & { kind: 'op' } = { kind: 'op', op: binding.op };
  return {
    value: operand,
    target: { node: op, value: operand, operand: { op, slot: binding.operand } },
  };
}

/**
 * Go to Definition inside the view: the definition of the value
 * under the cursor, or for a labelled region argument, of its operand. When
 * `isShown` says the definition is hidden, `state` reveals it as a producer of
 * the op, so undo hides it again.
 */
export function definitionAt(
  graph: SsaGraph,
  state: NavState,
  line: number,
  column: number,
  isShown: (line: number) => boolean,
): { value: Value; state: NavState | undefined } | undefined {
  const name = nameAt(graph, line, column);
  if (!name) return undefined;
  const labelled = name.use ? undefined : argumentOperand(graph, name.value);
  const value = labelled?.value ?? name.value;
  if (isShown(value.span.line)) return { value, state: undefined };
  const from = (labelled?.target ?? (name.use ? targetAt(graph, line, column) : undefined))
    ?.operand;
  // Only the definition: expanding the operand also shows what last modified a memref.
  const to = nodeOfValue(value);
  const next =
    from && expand(graph, state, [{ kind: 'link', from: from.op, to, way: 'producers' }]);
  // A point on an op that isn't visible lies dormant and reveals nothing.
  const reveals = next && visibleNodes(graph, next).has(nodeKey(to));
  return { value, state: reveals ? next : undefined };
}

/** What Trace to Focus can show for a target. */
export type TraceOptions =
  | { kind: 'directed'; state: NavState }
  /** No directed path: one state per question that has an answer. */
  | { kind: 'ask'; options: { question: Question; state: NavState }[] }
  | { kind: 'none' };

/**
 * A directed trace when data flows between the target and the focus, also out
 * of or into a region around one of them; otherwise the common-source and
 * meeting-point questions that have an answer; or nothing.
 */
export function traceOptions(
  graph: SsaGraph,
  state: NavState,
  target: Node,
  skipTrivialSources: boolean,
): TraceOptions {
  const focus = state.focus?.node;
  if (!focus) return { kind: 'none' };
  if (nodeKey(target) === nodeKey(focus)) return { kind: 'none' };
  const directed: TraceSpec = { kind: 'directed', target };
  if (computeTrace(graph, focus, directed))
    return { kind: 'directed', state: { ...state, trace: directed } };
  const options = (['source', 'meeting'] as const).flatMap((question) => {
    const pick = candidatesOf(graph, focus, target, question, skipTrivialSources)[0];
    if (!pick) return [];
    const trace: TraceSpec = { kind: question, target, pick, skipTrivialSources };
    return [{ question, state: { ...state, trace } }];
  });
  return options.length > 0 ? { kind: 'ask', options } : { kind: 'none' };
}

/** Whether Next Connection has somewhere to go. */
export function canNextConnection(graph: SsaGraph, state: NavState): boolean {
  return state.trace?.kind !== 'directed' && (traceOf(graph, state)?.candidates.length ?? 0) > 1;
}

/** Next Connection: the next candidate in order of distance, wrapping around. */
export function nextConnection(graph: SsaGraph, state: NavState): NavState | undefined {
  const trace = traceOf(graph, state);
  const spec = state.trace;
  if (!spec || spec.kind === 'directed' || !trace || !canNextConnection(graph, state)) {
    return undefined;
  }
  const at = trace.candidates.findIndex((n) => nodeKey(n) === nodeKey(spec.pick));
  const pick = trace.candidates[(at + 1) % trace.candidates.length]!;
  return { ...state, trace: { ...spec, pick } };
}

export function clearTrace(state: NavState): NavState {
  return { ...state, trace: undefined };
}

/** Which actions apply to what the cursor is on, by the actions' own rules. */
export interface ApplicableActions {
  expandProducers: boolean;
  expandOperand: boolean;
  expandConsumers: boolean;
  collapseProducers: boolean;
  collapseOperand: boolean;
  collapseConsumers: boolean;
  /** Focus Here and Trace to Focus: not on the focus itself. */
  notFocus: boolean;
  onOperand: boolean;
  openRegion: boolean;
  closeRegion: boolean;
}

export function applicableActions(
  graph: SsaGraph,
  state: NavState,
  target: Target,
): ApplicableActions {
  const changes = (next: NavState) => !sameState(next, state);
  const onNode = { ...target, operand: undefined };
  // The command expands only the operand when the cursor is on one.
  const expands = changes(expandProducers(graph, state, target));
  return {
    expandProducers: expands,
    expandOperand: target.operand !== undefined && expands,
    expandConsumers: changes(expandConsumers(graph, state, target)),
    collapseProducers: changes(collapseProducers(graph, state, onNode)),
    collapseOperand: changes(collapseOperand(graph, state, target)),
    collapseConsumers: changes(collapseConsumers(graph, state, target)),
    notFocus: !state.focus || nodeKey(target.node) !== nodeKey(state.focus.node),
    onOperand: target.operand !== undefined,
    openRegion: canOpenRegion(graph, state, target.node),
    closeRegion: state.opened.has(nodeKey(target.node)),
  };
}
