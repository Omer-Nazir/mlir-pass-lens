import type { SsaGraph, Value } from '../ssa/graph';
import {
  boundValue,
  computeRoles,
  definedValues,
  type Node,
  nodeKey,
  nodeOfValue,
  type Point,
  pointKey,
  pointOwner,
  producerPoints,
} from './dataflow';
import { nameAt, opAtLine } from './focusAt';
import {
  type Focus,
  focusOnValue,
  initialPoints,
  type NavState,
  sameState,
  traceOf,
  visibleNodes,
} from './navState';
import { candidatesOf, type Question, type TraceSpec } from './trace';

/** What the cursor is on, for the actions of SPEC §5.6. */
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

/** Expand Producers; on an operand, Expand This Operand. */
export function expandProducers(graph: SsaGraph, state: NavState, target: Target): NavState {
  if (target.operand)
    return withPoints(state, [
      { kind: 'operand', op: target.operand.op.op, slot: target.operand.slot },
    ]);
  return withPoints(state, producerPoints(graph, target.node));
}

/** Expand Consumers: users of the result under the cursor, or of all the op's results. */
export function expandConsumers(graph: SsaGraph, state: NavState, target: Target): NavState {
  return withPoints(
    state,
    consumerValues(graph, target).map((value) => ({ kind: 'consumers', value })),
  );
}

export function collapseProducers(state: NavState, target: Target): NavState {
  const key = nodeKey(target.node);
  return withPoints(state, [], (p) => p.kind !== 'consumers' && nodeKey(pointOwner(p)) === key);
}

export function collapseOperand(state: NavState, target: Target): NavState {
  if (!target.operand) return state;
  const key = pointKey({ kind: 'operand', op: target.operand.op.op, slot: target.operand.slot });
  return withPoints(state, [], (p) => pointKey(p) === key);
}

export function collapseConsumers(graph: SsaGraph, state: NavState, target: Target): NavState {
  const values = new Set(consumerValues(graph, target));
  return withPoints(state, [], (p) => p.kind === 'consumers' && values.has(p.value));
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
 * Focus Here (SPEC §5.6): expansion points still reachable from the new
 * focus stay, the rest are dropped, and the new focus is expanded both ways.
 */
export function focusHere(graph: SsaGraph, state: NavState, focus: Focus): NavState {
  // Reachability counts the new focus's own expansion in both directions.
  const points = new Map([...state.points, ...initialPoints(graph, focus.node)]);
  const reachable = visibleNodes(graph, { ...state, focus, points, trace: undefined });
  for (const [key, p] of points) if (!reachable.has(nodeKey(pointOwner(p)))) points.delete(key);
  return { ...state, focus, points, trace: undefined };
}

/** Reset View: the current focus back in its initial state; the remaining-IR mode stays. */
export function resetView(graph: SsaGraph, state: NavState): NavState {
  return { ...state, points: initialPoints(graph, state.focus.node), trace: undefined };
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
 * Go to Definition inside the view (SPEC §5.2): the definition of the value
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

/** What Trace to Focus can show for a target (SPEC §5.7). */
export type TraceOptions =
  | { kind: 'directed'; state: NavState }
  /** No directed path: one state per question that has an answer. */
  | { kind: 'ask'; options: { question: Question; state: NavState }[] }
  | { kind: 'none' };

/**
 * A directed trace when the target is a producer or consumer of the focus;
 * otherwise the common-source and meeting-point questions that have an
 * answer; or nothing.
 */
export function traceOptions(
  graph: SsaGraph,
  state: NavState,
  target: Node,
  skipTrivialSources: boolean,
): TraceOptions {
  const role = computeRoles(graph, state.focus.node).get(nodeKey(target));
  if (role === 'focus') return { kind: 'none' };
  if (role === 'producer' || role === 'consumer') {
    return { kind: 'directed', state: { ...state, trace: { kind: 'directed', target } } };
  }
  const options = (['source', 'meeting'] as const).flatMap((question) => {
    const pick = candidatesOf(graph, state.focus.node, target, question, skipTrivialSources)[0];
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

/** Which actions apply to what the cursor is on (SPEC §7.2, §7.5), by the actions' own rules. */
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
    notFocus: nodeKey(target.node) !== nodeKey(state.focus.node),
    onOperand: target.operand !== undefined,
  };
}
