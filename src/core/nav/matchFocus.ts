import { OpLocations } from '../dump/opLocation';
import type { SsaGraph } from '../ssa/graph';
import { regionExit } from '../ssa/regionExit';
import type { Op } from '../ssa/structure';
import { consumerNeighbours, type Node, nodeKey } from './dataflow';
import { type Focus, focusOnValue, type NavState } from './navState';
import { enclosingOps } from './regions';

/** A focus found in another dump, and how. */
export interface FocusMatch {
  focus: Focus;
  /** `location`: the same `loc(...)`; `position`: the same op name, by order or place. */
  by: 'location' | 'position';
  /**
   * The ops the focus turned into, the new focus's own among them, when there
   * are several; empty when it is one op.
   */
  group: NavState['group'];
  /** How many ops have the location: those of the group, and those the pass left alone. */
  atLocation: number;
}

const locationsByGraph = new WeakMap<SsaGraph, OpLocations>();

function locations(graph: SsaGraph): OpLocations {
  let locs = locationsByGraph.get(graph);
  if (!locs) locationsByGraph.set(graph, (locs = new OpLocations(graph.structure.scanned.lines)));
  return locs;
}

/**
 * The focus of one dump in another (the next or previous pass's): what is at
 * its location, else the op of the same name in the same order among its kind,
 * else the one nearest in the text. A value maps to the same result, or the
 * same argument of the matched op's region. `group` is the view's own, which
 * is followed with its focus. Undefined when no op has its location or name.
 */
export function matchFocus(
  from: SsaGraph,
  focus: Focus,
  to: SsaGraph,
  group: NavState['group'] = new Map(),
): FocusMatch | undefined {
  const node = focus.node;
  const op = node.kind === 'op' ? node.op : node.value.region.owner;
  if (!op) return undefined;
  const there = matchLocation(from, op, to, group);
  if (there) {
    const several = there.ops.length > 1 ? there.ops : [];
    return {
      focus: mapFocus(to, focus, there.op),
      by: 'location',
      group: new Map(several.map((o) => [keyOf(o), { kind: 'op', op: o }])),
      atLocation: there.atLocation,
    };
  }
  const found = matchPosition(from, op, to);
  return (
    found && {
      focus: mapFocus(to, focus, found),
      by: 'position',
      group: new Map(),
      atLocation: 0,
    }
  );
}

/**
 * What an op, or the group it is in, became at its location. The kinds of op
 * there are as many of before and after are ones the pass left alone: a
 * convolution's padding stays out of what the convolution itself turned into.
 */
function matchLocation(
  from: SsaGraph,
  op: Op,
  to: SsaGraph,
  group: NavState['group'],
): { op: Op; ops: Op[]; atLocation: number } | undefined {
  const loc = locations(from).of(op.endLine);
  if (loc === undefined) return undefined;
  const ours = opsAt(from, loc);
  const depth = ours.get(op) ?? 0;
  const before = byName(atDepth(ours, depth));
  const all = opsAt(to, loc);
  let there: Op[] = [];
  // Nothing as deep: the op around it stands for what was in it.
  for (let d = depth; d >= 0 && there.length === 0; d--) there = atDepth(all, d);
  if (there.length === 0) return undefined;

  const after = byName(there);
  const leftAlone = (name: string) => before.get(name)?.length === after.get(name)?.length;
  /** The op of the other dump in the same place among its kind. */
  const twin = (o: Op, among: Map<string, Op[]>, others: Map<string, Op[]>) =>
    others.get(o.name)?.[among.get(o.name)!.indexOf(o)];
  const wasInGroup = (o: Op) => {
    const old = leftAlone(o.name) ? twin(o, after, before) : undefined;
    return old !== undefined && group.has(keyOf(old));
  };
  const atLocation = there.length;

  const own = leftAlone(op.name) ? twin(op, before, after) : undefined;
  const grouped = group.has(keyOf(op));
  if (own && (!grouped || (there.every((o) => leftAlone(o.name)) && before.size === after.size)))
    return { op: own, ops: grouped ? there.filter(wasInGroup) : [], atLocation };

  const became = there.filter((o) => !leftAlone(o.name) || wasInGroup(o));
  // It is gone, and the rest is as it was: they are all there is to show for it.
  const ops = became.length > 0 ? became : there;
  return { op: standsFor(to, ops), ops, atLocation };
}

/**
 * The ops with a location, and how many ops around each have it too: an op's
 * body is often printed with the op's own location.
 */
function opsAt(graph: SsaGraph, loc: string): Map<Op, number> {
  const locs = locations(graph);
  const depths = new Map<Op, number>();
  // In text order, so an op comes after those around it.
  for (const op of graph.structure.ops) {
    if (locs.of(op.endLine) !== loc) continue;
    const around = enclosingOps({ kind: 'op', op }).find((owner) => depths.has(owner));
    depths.set(op, around ? depths.get(around)! + 1 : 0);
  }
  return depths;
}

function atDepth(depths: ReadonlyMap<Op, number>, depth: number): Op[] {
  return [...depths].filter(([, d]) => d === depth).map(([op]) => op);
}

function byName(ops: readonly Op[]): Map<string, Op[]> {
  const named = new Map<string, Op[]>();
  for (const op of ops) {
    const list = named.get(op.name);
    if (list) list.push(op);
    else named.set(op.name, [op]);
  }
  return named;
}

/**
 * The op of a group that stands for the one it came from: the last whose
 * result (or write to memory) is used outside the group. Later ones use
 * earlier ones, never the other way round.
 */
function standsFor(graph: SsaGraph, ops: readonly Op[]): Op {
  const inner = ops.filter((op) => !handsOut(graph, op));
  const members = new Set(inner);
  const within = (node: Node) =>
    (node.kind === 'op' && members.has(node.op)) || enclosingOps(node).some((o) => members.has(o));
  const used = inner.filter((op) =>
    consumerNeighbours(graph, { kind: 'op', op }).some((node) => !within(node)),
  );
  return used.at(-1) ?? inner.at(-1) ?? ops.at(-1)!;
}

/** A `yield` or `return`: it passes values on, and computes none. */
function handsOut(graph: SsaGraph, op: Op): boolean {
  if (graph.info[op.id]!.results.length > 0) return false;
  return regionExit(graph, op) !== undefined || /(^|\.)(return|yield)$/.test(op.name);
}

/** The op of the same name in the same order among its kind, else the nearest in the text. */
function matchPosition(from: SsaGraph, op: Op, to: SsaGraph): Op | undefined {
  const place = (o: Op, g: SsaGraph) => o.startLine / Math.max(1, g.structure.scanned.lines.length);
  const away = (o: Op) => Math.abs(place(o, to) - place(op, from));
  const mine = from.structure.ops.filter((o) => o.name === op.name);
  const theirs = to.structure.ops.filter((o) => o.name === op.name);
  if (theirs.length === 0) return undefined;
  // As many of its kind as before: most passes keep their order.
  const same = mine.length === theirs.length ? theirs[mine.indexOf(op)] : undefined;
  return same ?? theirs.reduce((best, o) => (away(o) < away(best) ? o : best));
}

function keyOf(op: Op): string {
  return nodeKey({ kind: 'op', op });
}

function mapFocus(to: SsaGraph, focus: Focus, op: Op): Focus {
  const results = to.info[op.id]!.results;
  const first = results[0];
  const opFocus: Focus = first
    ? focusOnValue(first)
    : { node: { kind: 'op', op }, value: undefined };
  const value = focus.value;
  if (!value) return opFocus;
  if (value.def.kind === 'result') {
    const result = results[value.def.index];
    return result ? focusOnValue(result) : opFocus;
  }
  // An argument: the same one of the matched op's region and block.
  const { block, index } = value.def;
  const region = op.regions[block.region.index];
  const twin = region?.blocks[block.region.blocks.indexOf(block)];
  const argument = twin && to.blockArguments.get(twin)?.[index];
  return argument ? focusOnValue(argument) : opFocus;
}
