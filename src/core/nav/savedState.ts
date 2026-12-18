import type { SsaGraph, Value } from '../ssa/graph';
import { findOp, findValue, opKey, valueKey } from '../ssa/graphCache';
import type { Op } from '../ssa/structure';
import { isRecord } from '../typeGuards';
import { groupKey, makeGroup, type OpGroup } from './groups';
import { groupBlocker } from './groupRules';
import { type Node, nodeKey, type Point, pointKey } from './dataflow';
import type { Focus, NavState } from './navState';
import { otherOpsWithBody } from './regions';
import { cleanTags, type Tagged } from './tags';
import { computeTrace, type TraceSpec } from './trace';

/** A node by the identity key of its op or block argument. */
type SavedNode = { op: string } | { argument: string };

type SavedPoint =
  | { kind: Exclude<Point['kind'], 'link'>; key: string; slot?: number }
  | { kind: 'link'; from: SavedNode; to: SavedNode; way: 'producers' | 'consumers' };

/** A view's state as JSON: ops and values by identity key, so it outlives the graph it was made on. */
export interface SavedState {
  focus?: { node: SavedNode; value?: string };
  points: SavedPoint[];
  trace?: { kind: TraceSpec['kind']; target: SavedNode; pick?: SavedNode; skip?: boolean };
  hidden: SavedNode[];
  /** The open regions, or the closed ones when they are fewer: a large dump can have thousands open. */
  opened?: string[];
  closed?: string[];
  anchors: SavedNode[];
  whole: boolean;
  pinned: SavedNode[];
  group: SavedNode[];
  /** Left out while there are no groups, as in states saved before there were any. */
  groups?: { ops: string[]; name?: string; open?: boolean }[];
  /** Left out while no node has tags, as in states saved before there were any. */
  tags?: { node: SavedNode; tags: string[] }[];
}

export function saveState(graph: SsaGraph, state: NavState): SavedState {
  const node = (n: Node): SavedNode =>
    n.kind === 'op' ? { op: opKey(graph, n.op) } : { argument: valueKey(graph, n.value) };
  const { focus, trace } = state;
  const keys = (ops: Iterable<Op>): string[] => [...ops].map((op) => opKey(graph, op));
  const closed = otherOpsWithBody(graph, state.opened.values());
  return {
    ...(focus && {
      focus: {
        node: node(focus.node),
        ...(focus.value && { value: valueKey(graph, focus.value) }),
      },
    }),
    points: [...state.points.values()].map((p): SavedPoint =>
      p.kind === 'link'
        ? { kind: p.kind, from: node(p.from), to: node(p.to), way: p.way }
        : {
            kind: p.kind,
            key: 'op' in p ? opKey(graph, p.op) : valueKey(graph, p.value),
            ...(p.kind === 'operand' && { slot: p.slot }),
          },
    ),
    ...(trace && {
      trace: {
        kind: trace.kind,
        target: node(trace.target),
        ...(trace.kind !== 'directed' && {
          pick: node(trace.pick),
          skip: trace.skipTrivialSources,
        }),
      },
    }),
    hidden: [...state.hidden.values()].map(node),
    ...(closed.length < state.opened.size
      ? { closed: keys(closed) }
      : { opened: keys(state.opened.values()) }),
    anchors: [...state.anchors.values()].map(node),
    whole: state.whole,
    pinned: [...state.pinned.values()].map(node),
    group: [...state.group.values()].map(node),
    ...(state.groups.size > 0 && {
      groups: [...state.groups.values()].map((g) => ({
        ops: keys(g.ops),
        ...(g.name !== undefined && { name: g.name }),
        ...(g.open && { open: true }),
      })),
    }),
    ...(state.tags.size > 0 && {
      tags: [...state.tags.values()].map((t) => ({ node: node(t.node), tags: [...t.tags] })),
    }),
  };
}

/**
 * A saved state on a graph of the same IR, or of a later version of it: what
 * no longer resolves is dropped. Undefined when the focus itself is gone, or
 * `saved` isn't a state.
 */
export function loadState(graph: SsaGraph, saved: unknown): NavState | undefined {
  if (!isRecord(saved)) return undefined;
  const op = (key: unknown): Op | undefined =>
    typeof key === 'string' ? findOp(graph, key) : undefined;
  const value = (key: unknown): Value | undefined =>
    typeof key === 'string' ? findValue(graph, key) : undefined;
  const node = (n: unknown): Node | undefined => {
    if (!isRecord(n)) return undefined;
    const foundOp = op(n['op']);
    if (foundOp) return { kind: 'op', op: foundOp };
    const argument = value(n['argument']);
    return argument && { kind: 'argument', value: argument };
  };

  let focus: Focus | undefined;
  const savedFocus = saved['focus'];
  if (savedFocus !== undefined) {
    const focusNode = isRecord(savedFocus) ? node(savedFocus['node']) : undefined;
    if (!isRecord(savedFocus) || !focusNode) return undefined;
    const focusValue = value(savedFocus['value']);
    if (savedFocus['value'] !== undefined && !focusValue) return undefined;
    focus = { node: focusNode, value: focusValue };
  }
  const point = (p: unknown): Point | undefined => {
    if (!isRecord(p)) return undefined;
    const { kind, key, slot } = p;
    switch (kind) {
      case 'producers':
      case 'exit':
      case 'memory': {
        const found = op(key);
        return found && { kind, op: found };
      }
      case 'operand': {
        const found = op(key);
        if (!found || typeof slot !== 'number') return undefined;
        return slot < graph.info[found.id]!.operands.length ? { kind, op: found, slot } : undefined;
      }
      case 'argumentProducer':
      case 'consumers': {
        const found = value(key);
        return found && { kind, value: found };
      }
      case 'link': {
        const [from, to] = [node(p['from']), node(p['to'])];
        const way = p['way'];
        if (!from || !to || (way !== 'producers' && way !== 'consumers')) return undefined;
        return { kind, from, to, way };
      }
      default:
        return undefined;
    }
  };
  const regionKey = (o: Op): string => nodeKey({ kind: 'op', op: o });
  const tagged = (t: unknown): Tagged | undefined => {
    if (!isRecord(t) || !Array.isArray(t['tags'])) return undefined;
    const [found, tags] = [node(t['node']), cleanTags(t['tags'])];
    return found && tags.length > 0 ? { node: found, tags } : undefined;
  };
  return {
    focus,
    pinned: collect(saved['pinned'], node, nodeKey),
    group: collect(saved['group'], node, nodeKey),
    groups: loadGroups(graph, saved['groups'], op),
    tags: collect(saved['tags'], tagged, (t) => nodeKey(t.node)),
    points: collect(saved['points'], point, pointKey),
    trace: focus && loadTrace(graph, focus, saved['trace'], node),
    hidden: collect(saved['hidden'], node, nodeKey),
    opened:
      saved['closed'] === undefined
        ? collect(saved['opened'], op, regionKey)
        : new Map(
            otherOpsWithBody(graph, collect(saved['closed'], op, regionKey).values()).map((o) => [
              regionKey(o),
              o,
            ]),
          ),
    anchors: collect(saved['anchors'], node, nodeKey),
    whole: saved['whole'] === true,
  };
}

/** The trace, dropped when it no longer connects, so a set trace is always live. */
function loadTrace(
  graph: SsaGraph,
  focus: Focus,
  saved: unknown,
  node: (n: unknown) => Node | undefined,
): TraceSpec | undefined {
  if (!isRecord(saved)) return undefined;
  const target = node(saved['target']);
  if (!target) return undefined;
  const kind = saved['kind'];
  let trace: TraceSpec;
  if (kind === 'directed') trace = { kind, target };
  else if (kind === 'source' || kind === 'meeting') {
    const pick = node(saved['pick']);
    if (!pick) return undefined;
    trace = { kind, target, pick, skipTrivialSources: saved['skip'] === true };
  } else return undefined;
  return computeTrace(graph, focus.node, trace) ? trace : undefined;
}

function collect<T>(
  saved: unknown,
  find: (item: unknown) => T | undefined,
  key: (found: T) => string,
): Map<string, T> {
  const found = new Map<string, T>();
  for (const item of Array.isArray(saved) ? saved : []) {
    const it = find(item);
    if (it) found.set(key(it), it);
  }
  return found;
}

/** The saved groups whose ops still resolve to a group the rules allow; the others are dropped. */
function loadGroups(
  graph: SsaGraph,
  saved: unknown,
  op: (key: unknown) => Op | undefined,
): NavState['groups'] {
  const groups = new Map<string, OpGroup>();
  for (const item of Array.isArray(saved) ? saved : []) {
    if (!isRecord(item) || !Array.isArray(item['ops'])) continue;
    const name = item['name'];
    const group = makeGroup(
      item['ops'].flatMap((key) => op(key) ?? []),
      typeof name === 'string' ? name : undefined,
      item['open'] === true,
    );
    if (groupBlocker(graph, groups, group.ops) === undefined)
      groups.set(groupKey(group.ops), group);
  }
  return groups;
}
