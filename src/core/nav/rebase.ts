import type { SsaGraph, Value } from '../ssa/graph';
import { findOp, findValue, opKey, valueKey } from '../ssa/graphCache';
import type { Op } from '../ssa/structure';
import { type Node, nodeKey, type Point, pointKey } from './dataflow';
import type { Focus, NavState } from './navState';
import { otherOpsWithBody, overviewOps } from './regions';
import { groupKey, makeGroup, type OpGroup } from './groups';
import { groupBlocker } from './groupRules';
import type { Tagged } from './tags';
import { computeTrace, type TraceSpec } from './trace';

/**
 * Carries a view's state to a rebuilt graph: the focus and
 * each expansion point are found again by their identity keys; points that
 * no longer resolve are dropped. Undefined when the focus itself is gone.
 */
export function rebaseState(from: SsaGraph, to: SsaGraph, state: NavState): NavState | undefined {
  const op = (o: Op): Op | undefined => findOp(to, opKey(from, o));
  const value = (v: Value): Value | undefined => findValue(to, valueKey(from, v));
  const node = (n: Node): Node | undefined => {
    if (n.kind === 'op') {
      const found = op(n.op);
      return found && { kind: 'op', op: found };
    }
    const found = value(n.value);
    return found && { kind: 'argument', value: found };
  };

  let focus: Focus | undefined;
  if (state.focus) {
    const focusNode = node(state.focus.node);
    if (!focusNode) return undefined;
    const focusValue = state.focus.value && value(state.focus.value);
    if (state.focus.value && !focusValue) return undefined;
    focus = { node: focusNode, value: focusValue };
  }

  const points = new Map<string, Point>();
  for (const point of state.points.values()) {
    const moved = rebasePoint(point, op, value, node, to);
    if (moved) points.set(pointKey(moved), moved);
  }
  const hidden = new Map<string, Node>();
  for (const n of state.hidden.values()) {
    const moved = node(n);
    if (moved) hidden.set(nodeKey(moved), moved);
  }
  const opened = new Map<string, Op>();
  const openOps = [...state.opened.values()].map(op);
  if (state.whole) {
    // New functions open, as they do in the overview.
    const closed = new Set(otherOpsWithBody(from, state.opened.values()).map(op));
    openOps.push(...overviewOps(to).filter((o) => !closed.has(o)));
  }
  for (const moved of openOps) if (moved) opened.set(nodeKey({ kind: 'op', op: moved }), moved);
  const anchors = new Map<string, Node>();
  for (const n of state.anchors.values()) {
    const moved = node(n);
    if (moved) anchors.set(nodeKey(moved), moved);
  }
  const pinned = new Map<string, Node>();
  for (const n of state.pinned.values()) {
    const moved = node(n);
    if (moved) pinned.set(nodeKey(moved), moved);
  }
  const group = new Map<string, Node>();
  for (const n of state.group.values()) {
    const moved = node(n);
    if (moved) group.set(nodeKey(moved), moved);
  }
  const tags = new Map<string, Tagged>();
  for (const tagged of state.tags.values()) {
    const moved = node(tagged.node);
    if (moved) tags.set(nodeKey(moved), { node: moved, tags: tagged.tags });
  }
  return {
    ...state,
    focus,
    points,
    hidden,
    opened,
    anchors,
    pinned,
    group,
    groups: rebaseGroups(to, state.groups, op),
    tags,
    trace: focus && rebaseTrace(to, focus, state.trace, node),
  };
}

/** The trace with its nodes found again; dropped when it no longer connects, so a set trace is always live. */
function rebaseTrace(
  to: SsaGraph,
  focus: Focus,
  trace: TraceSpec | undefined,
  node: (n: Node) => Node | undefined,
): TraceSpec | undefined {
  const target = trace && node(trace.target);
  if (!trace || !target) return undefined;
  let moved: TraceSpec;
  if (trace.kind === 'directed') {
    moved = { kind: 'directed', target };
  } else {
    const pick = node(trace.pick);
    if (!pick) return undefined;
    moved = { ...trace, target, pick };
  }
  return computeTrace(to, focus.node, moved) ? moved : undefined;
}

function rebasePoint(
  point: Point,
  op: (o: Op) => Op | undefined,
  value: (v: Value) => Value | undefined,
  node: (n: Node) => Node | undefined,
  to: SsaGraph,
): Point | undefined {
  switch (point.kind) {
    case 'producers': {
      const found = op(point.op);
      return found && { kind: 'producers', op: found };
    }
    case 'operand': {
      const found = op(point.op);
      if (!found || point.slot >= to.info[found.id]!.operands.length) return undefined;
      return { kind: 'operand', op: found, slot: point.slot };
    }
    case 'argumentProducer': {
      const found = value(point.value);
      return found && { kind: 'argumentProducer', value: found };
    }
    case 'consumers': {
      const found = value(point.value);
      return found && { kind: 'consumers', value: found };
    }
    case 'exit': {
      const found = op(point.op);
      return found && { kind: 'exit', op: found };
    }
    case 'memory': {
      const found = op(point.op);
      return found && { kind: 'memory', op: found };
    }
    case 'link': {
      const [start, end] = [node(point.from), node(point.to)];
      return start && end && { ...point, from: start, to: end };
    }
  }
}

/** The same focus in another graph built from the same text (Open in New View). */
export function rebaseFocus(from: SsaGraph, to: SsaGraph, focus: Focus): Focus {
  const bare: NavState = {
    focus,
    points: new Map(),
    trace: undefined,
    hidden: new Map(),
    opened: new Map(),
    anchors: new Map(),
    whole: false,
    pinned: new Map(),
    group: new Map(),
    groups: new Map(),
    tags: new Map(),
  };
  return rebaseState(from, to, bare)?.focus ?? focus;
}

/**
 * The groups with the ops that match in the other graph, as pins are carried
 * over; one with fewer than two left is dropped. Name and openness are kept.
 */
export function rebaseGroups(
  to: SsaGraph,
  groups: NavState['groups'],
  op: (o: Op) => Op | undefined,
): NavState['groups'] {
  const moved = new Map<string, OpGroup>();
  for (const group of groups.values()) {
    const ops = group.ops.flatMap((o) => op(o) ?? []);
    const next = makeGroup(ops, group.name, group.open);
    // The text may have moved ops apart, or made groups overlap in part.
    if (groupBlocker(to, moved, next.ops) === undefined) moved.set(groupKey(next.ops), next);
  }
  return moved;
}
