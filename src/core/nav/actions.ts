import type { SsaGraph, Value } from '../ssa/graph';
import {
  boundValue,
  consumerPoints,
  definedValues,
  directionLevels,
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
import { nameAt, opAtLine } from './focusAt';
import { bodyOpCount, enclosingOps, opsWithBody, topLevel } from './regions';
import {
  type Focus,
  focusOnValue,
  initialPoints,
  initialState,
  isEmpty,
  type NavState,
  sameState,
  traceOf,
  visibleNodes,
} from './navState';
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
  // Nothing is reached before there is a focus to reach it from.
  if (!state.focus) return state;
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

/** Hide: the node goes to a gap, with what is reached only through it. The focus can't be hidden. */
export function hideNode(state: NavState, target: Target): NavState {
  const key = nodeKey(target.node);
  const isFocus = state.focus !== undefined && key === nodeKey(state.focus.node);
  if (isEmpty(state) || isFocus || state.hidden.has(key)) return state;
  return {
    ...state,
    hidden: new Map([...state.hidden, [key, target.node]]),
    pinned: new Map([...state.pinned].filter(([k]) => k !== key)),
  };
}

/** Pin: the node stays shown, whatever happens to the focus, levels, regions and expansions. */
export function pinNode(graph: SsaGraph, state: NavState, target: Target): NavState {
  const key = nodeKey(target.node);
  if (state.pinned.has(key) || !visibleNodes(graph, state).has(key)) return state;
  return { ...state, pinned: new Map([...state.pinned, [key, target.node]]) };
}

/** Unpin: the node goes, unless something else shows it. */
export function unpinNode(state: NavState, target: Target): NavState {
  const key = nodeKey(target.node);
  if (!state.pinned.has(key)) return state;
  return { ...state, pinned: new Map([...state.pinned].filter(([k]) => k !== key)) };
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

/** Unfocus: all of the IR, with nothing marked, as before there was a focus. Pins stay. */
export function unfocus(graph: SsaGraph, state: NavState): NavState {
  if (!state.focus) return state;
  return wholeGraph(graph, { ...initialState(graph, undefined), pinned: state.pinned });
}

/**
 * Whether Open Region applies: a region op with a body, not open yet, and
 * not around the focus, whose region a walk from the focus is already in.
 */
export function canOpenRegion(state: NavState, node: Node): boolean {
  if (node.kind !== 'op' || bodyOpCount(node.op) === 0) return false;
  const key = nodeKey(node);
  const { focus } = state;
  if (isEmpty(state) || state.opened.has(key)) return false;
  return !focus || !enclosingOps(focus.node).some((op) => nodeKey({ kind: 'op', op }) === key);
}

/** Open Region: the op's body is shown, the way expanded points are. */
export function openRegion(state: NavState, target: Target): NavState {
  const node = target.node;
  if (node.kind !== 'op' || !canOpenRegion(state, node)) return state;
  return { ...state, opened: new Map([...state.opened, [nodeKey(node), node.op]]) };
}

/**
 * All of the IR as a graph: every op, with every region open. It is a state
 * like any other, so regions close and ops hide in it. A focus and its
 * expansions stay.
 */
export function wholeGraph(graph: SsaGraph, state: NavState): NavState {
  return {
    ...state,
    hidden: new Map(),
    opened: new Map(opsWithBody(graph).map((op) => [nodeKey({ kind: 'op', op }), op])),
    anchors: new Map(topLevel(graph).map((node) => [nodeKey(node), node])),
  };
}

/**
 * Close Region: everything in the region goes, also what an earlier focus or a
 * trace in it kept shown; what they showed outside it stays. Around the focus,
 * whose own walk is in the region, only the rest of the body goes.
 */
export function closeRegion(graph: SsaGraph, state: NavState, target: Target): NavState {
  const key = nodeKey(target.node);
  if (!state.opened.has(key)) return state;
  const closed = {
    ...state,
    opened: new Map([...state.opened].filter(([k]) => k !== key)),
  };
  const inside = (node: Node): boolean =>
    enclosingOps(node).some((op) => nodeKey({ kind: 'op', op }) === key);
  // Without a focus, the whole graph: only open regions show what is in them.
  if (!state.focus || inside(state.focus.node)) return closed;
  const traced = traceOf(graph, state);
  return keepShown(
    graph,
    state,
    {
      ...closed,
      trace: traced && [...traced.nodes.values()].some(inside) ? undefined : state.trace,
      anchors: new Map([...state.anchors].filter(([, node]) => !inside(node))),
    },
    (node) => !inside(node),
  );
}

/**
 * `after`, with the nodes `before` showed that `keep` asks for shown still: those nothing
 * reaches any more become anchors. Nearest the focus first, as one can reach the next.
 */
function keepShown(
  graph: SsaGraph,
  before: NavState,
  after: NavState,
  keep: (node: Node) => boolean,
): NavState {
  let state = after;
  for (const [key, node] of visibleNodes(graph, before)) {
    if (!keep(node) || visibleNodes(graph, state).has(key)) continue;
    state = { ...state, anchors: new Map([...state.anchors, [key, node]]) };
  }
  return state;
}

export function collapseProducers(state: NavState, target: Target): NavState {
  const key = nodeKey(target.node);
  return withPoints(state, [], (p) => !isConsumerPoint(p) && nodeKey(pointOwner(p)) === key);
}

export function collapseOperand(state: NavState, target: Target): NavState {
  if (!target.operand) return state;
  const key = pointKey({ kind: 'operand', op: target.operand.op.op, slot: target.operand.slot });
  return withPoints(state, [], (p) => pointKey(p) === key);
}

export function collapseConsumers(graph: SsaGraph, state: NavState, target: Target): NavState {
  const values = new Set(consumerValues(graph, target));
  const key = nodeKey(target.node);
  return withPoints(
    state,
    [],
    (p) =>
      (p.kind === 'consumers' && values.has(p.value)) ||
      ((p.kind === 'exit' || p.kind === 'memory') && nodeKey(pointOwner(p)) === key),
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
  if (isExpanded(state, node, way)) {
    return way === 'producers'
      ? collapseProducers(state, whole)
      : collapseConsumers(graph, state, whole);
  }
  return way === 'producers'
    ? expandProducers(graph, state, whole)
    : expandConsumers(graph, state, whole);
}

/**
 * A click on a loop node's badge: a loop node is a producer and a consumer,
 * so the click collapses both ways when both are expanded, else expands both.
 */
export function toggleLoop(graph: SsaGraph, state: NavState, node: Node): NavState {
  const whole: Target = { node, value: undefined, operand: undefined };
  if (isExpanded(state, node, 'producers') && isExpanded(state, node, 'consumers')) {
    return collapseConsumers(graph, collapseProducers(state, whole), whole);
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
    anchors: new Map([...state.anchors].filter(([k]) => other.has(k))),
  };
  const chosen = expandLevels(graph, near, node, way, levels);
  return onlyReached(
    graph,
    keepShown(graph, state, chosen, (shown) => other.has(nodeKey(shown))),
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
 * keeps everything it showed: the old focus and the traced nodes become
 * anchors, which walks start from too. On a node not shown, only expansion
 * points reachable from it stay. Either way, points no longer reached are dropped.
 * The first focus starts over: not with the regions of the whole graph open.
 */
export function focusHere(graph: SsaGraph, state: NavState, focus: Focus): NavState {
  const focusKey = nodeKey(focus.node);
  // Reachability counts the new focus's own expansion in both directions.
  const points = new Map([...state.points, ...initialPoints(graph, focus.node)]);
  // The new focus is always shown.
  const hidden = new Map([...state.hidden].filter(([k]) => k !== focusKey));
  const next: NavState = {
    ...state,
    focus,
    points,
    hidden,
    opened: state.focus ? state.opened : new Map(),
    trace: undefined,
    anchors: new Map(),
  };
  const anchors = new Map<string, Node>();
  if (state.focus && visibleNodes(graph, state).has(focusKey)) {
    const kept = [
      ...state.anchors.values(),
      state.focus.node,
      ...(traceOf(graph, state)?.nodes.values() ?? []),
    ];
    // An anchor the new focus's own walk reaches adds nothing.
    const own = visibleNodes(graph, next);
    for (const node of kept) if (!own.has(nodeKey(node))) anchors.set(nodeKey(node), node);
  }
  return onlyReached(graph, { ...next, anchors });
}

/**
 * Reset View: the current focus back in its initial state; without one, the whole
 * graph if one is drawn. Pins go too.
 */
export function resetView(graph: SsaGraph, state: NavState): NavState {
  if (!state.focus) return isEmpty(state) ? state : wholeGraph(graph, unpinAll(state));
  return {
    ...state,
    points: initialPoints(graph, state.focus.node),
    trace: undefined,
    hidden: new Map(),
    opened: new Map(),
    anchors: new Map(),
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
 * `isShown` says the definition is hidden, `state` reveals it by expanding
 * that operand, so undo hides it again.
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
  const target = labelled?.target ?? (name.use ? targetAt(graph, line, column) : undefined);
  const next = target && expandProducers(graph, state, target);
  // A point on an op that isn't visible lies dormant and reveals nothing.
  const reveals = next && visibleNodes(graph, next).has(nodeKey(nodeOfValue(value)));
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
  return {
    // The command expands only the operand when the cursor is on one.
    expandProducers: changes(expandProducers(graph, state, target)),
    expandOperand: target.operand !== undefined && changes(expandProducers(graph, state, target)),
    expandConsumers: changes(expandConsumers(graph, state, target)),
    collapseProducers: changes(collapseProducers(state, onNode)),
    collapseOperand: changes(collapseOperand(state, target)),
    collapseConsumers: changes(collapseConsumers(graph, state, target)),
    notFocus: !state.focus || nodeKey(target.node) !== nodeKey(state.focus.node),
    onOperand: target.operand !== undefined,
    openRegion: canOpenRegion(state, target.node),
    closeRegion: state.opened.has(nodeKey(target.node)),
  };
}
