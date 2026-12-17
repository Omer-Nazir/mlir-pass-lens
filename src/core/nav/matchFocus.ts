import { locationParts, OpLocations } from '../dump/opLocation';
import type { SsaGraph } from '../ssa/graph';
import { regionExit } from '../ssa/regionExit';
import type { Op } from '../ssa/structure';
import { consumerNeighbours, type Node, nodeKey } from './dataflow';
import { type Focus, focusOnValue, type NavState } from './navState';
import { enclosingOps } from './regions';

/** A focus found in another dump, and how. */
export interface FocusMatch {
  focus: Focus;
  /**
   * `location`: the same `loc(...)`; `fused`: one a pass made of several, its
   * own among them, or the other way round; `position`: the same op name, by
   * order or place.
   */
  by: 'location' | 'fused' | 'position';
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
 * its location, or at one fused with it, else the op of the same name in the
 * same order among its kind, else the one nearest in the text. A value maps to
 * the same result, or the same argument of the matched op's region. `group` is
 * the view's own, which is followed with its focus. Undefined when no op has
 * its location or name.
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
      by: there.by,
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
): { op: Op; ops: Op[]; by: 'location' | 'fused'; atLocation: number } | undefined {
  const loc = locations(from).of(op.endLine);
  if (loc === undefined) return undefined;
  const grouped = group.has(keyOf(op));
  const exact = (l: string) => l === loc;
  const oursHere = [...opsAt(from, exact).keys()];
  const theirsHere = [...opsAt(to, exact).keys()];
  const around = enclosingOps({ kind: 'op', op });
  if (!grouped && around.some((o) => isMergedWith(locations(from).of(o.endLine), loc))) {
    // Merging and splitting the op around it leaves it as it is, but not as deep.
    const same = oursHere.filter((o) => o.name === op.name);
    const others = theirsHere.filter((o) => o.name === op.name);
    if (same.length === others.length)
      return { op: others[same.indexOf(op)]!, ops: [], by: 'location', atLocation: others.length };
  }

  // A group's ops can have other locations: those fused in an op they came from.
  const locs = new Set([loc]);
  if (grouped) {
    for (const node of group.values()) {
      const at = node.kind === 'op' ? locations(from).of(node.op.endLine) : undefined;
      if (at !== undefined) locs.add(at);
    }
  }
  // What was in the op can outlive it, in the op it was merged into.
  const inside = new Set(
    oursHere.filter((o) => enclosingOps({ kind: 'op', op: o }).includes(op)).map((o) => o.name),
  );
  const merged = (l: string) => [...locs].some((ours) => sameOrPart(ours, l));
  const isGone = theirsHere.every((o) => inside.has(o.name)) && !hasSymbolOf(from, op, to);
  const mergedInto = isGone ? inSameFunction(from, op, to, opsAt(to, merged)) : undefined;
  const fused =
    mergedInto !== undefined &&
    [...mergedInto.keys()].some((o) => !locs.has(locations(to).of(o.endLine)!));

  const isHere = fused ? merged : (l: string) => locs.has(l);
  const ours = opsAt(from, isHere);
  let all = fused ? mergedInto : opsAt(to, isHere);
  if (grouped && !fused) {
    // Functions outlined from this one have its locations too.
    const near = inSameFunction(from, op, to, all);
    if (near.size > 0) all = near;
  }
  const depth = ours.get(op) ?? 0;
  // Nothing as deep: the op around it stands for what was in it.
  let level = depth;
  while (level > 0 && atDepth(all, level).length === 0) level--;
  const there = atDepth(all, level);
  if (there.length === 0) return undefined;

  const before = byKind(from, atDepth(ours, fused ? level : depth));
  const after = byKind(to, there);
  const leftAlone = (kind: string) => before.get(kind)?.length === after.get(kind)?.length;
  /** The op of the other dump in the same place among its kind. */
  const twin = (kind: string, o: Op, among: Map<string, Op[]>, others: Map<string, Op[]>) =>
    others.get(kind)?.[among.get(kind)!.indexOf(o)];
  const wasInGroup = (o: Op) => {
    const kind = kindOf(to, o);
    const old = leftAlone(kind) ? twin(kind, o, after, before) : undefined;
    return old !== undefined && group.has(keyOf(old));
  };
  const found = (one: Op, ops: Op[]) => ({
    op: one,
    ops,
    by: [one, ...ops].some((o) => locs.has(locations(to).of(o.endLine)!))
      ? ('location' as const)
      : ('fused' as const),
    atLocation: there.length,
  });

  const kind = kindOf(from, op);
  const own = leftAlone(kind) ? twin(kind, op, before, after) : undefined;
  const groupStays = () =>
    there.every((o) => leftAlone(kindOf(to, o))) &&
    [...group.values()].every((n) => n.kind !== 'op' || leftAlone(kindOf(from, n.op)));
  if (own && (!grouped || groupStays())) return found(own, there.filter(wasInGroup));

  const became = there.filter((o) => !leftAlone(kindOf(to, o)) || wasInGroup(o));
  // It is gone, and the rest is as it was: they are all there is to show for it.
  const ops = became.length > 0 ? became : there;
  return found(standsFor(to, ops), ops);
}

/** Whether a location is one made of several, all of `loc` among them. */
function isMergedWith(location: string | undefined, loc: string): boolean {
  if (location === undefined) return false;
  return locationParts(location).length > locationParts(loc).length && sameOrPart(location, loc);
}

/**
 * Whether one location is all in the other: what a merged op was made of, or
 * the other way round. Sharing only some is no sign of that, as late in a
 * compilation most fused locations do.
 */
function sameOrPart(a: string, b: string): boolean {
  const [few, many] = [locationParts(a), locationParts(b)].sort((x, y) => x.length - y.length);
  return few!.length > 0 && few!.every((part) => many!.includes(part));
}

/**
 * The ops with a location, and how many ops around each have one too: an op's
 * body is often printed with the op's own location.
 */
function opsAt(graph: SsaGraph, isHere: (location: string) => boolean): Map<Op, number> {
  const locs = locations(graph);
  const depths = new Map<Op, number>();
  // In text order, so an op comes after those around it.
  for (const op of graph.structure.ops) {
    const loc = locs.of(op.endLine);
    if (loc === undefined || !isHere(loc)) continue;
    const around = enclosingOps({ kind: 'op', op }).find((owner) => depths.has(owner));
    depths.set(op, around ? depths.get(around)! + 1 : 0);
  }
  return depths;
}

/** An op's own symbol, right after its name and visibility; a later `@` is a reference. */
const OWN_SYMBOL = /^\s*[\w$.-]+\s+(?:[a-z]+\s+)*@("(?:[^"\\]|\\.)*"|[\w$.-]+)/;

function symbolOf(graph: SsaGraph, op: Op): string | undefined {
  return OWN_SYMBOL.exec(graph.structure.scanned.lines[op.startLine] ?? '')?.[1];
}

/** Whether the op is a function or the like that the other dump has too: it was not merged. */
function hasSymbolOf(from: SsaGraph, op: Op, to: SsaGraph): boolean {
  const symbol = symbolOf(from, op);
  return symbol !== undefined && to.structure.ops.some((o) => symbolOf(to, o) === symbol);
}

/** Those of `ops` in the function the op is in. */
function inSameFunction(
  from: SsaGraph,
  op: Op,
  to: SsaGraph,
  ops: Map<Op, number>,
): Map<Op, number> {
  const functionOf = (graph: SsaGraph, o: Op) => {
    for (const owner of enclosingOps({ kind: 'op', op: o })) {
      const symbol = symbolOf(graph, owner);
      if (symbol !== undefined) return symbol;
    }
    return undefined;
  };
  const here = functionOf(from, op);
  return new Map([...ops].filter(([o]) => functionOf(to, o) === here));
}

function atDepth(depths: ReadonlyMap<Op, number>, depth: number): Op[] {
  return [...depths].filter(([, d]) => d === depth).map(([op]) => op);
}

/** An op's name and location: a step tells apart ops that differ in either. */
function kindOf(graph: SsaGraph, op: Op): string {
  return `${op.name} ${locations(graph).of(op.endLine)}`;
}

function byKind(graph: SsaGraph, ops: readonly Op[]): Map<string, Op[]> {
  const kinds = new Map<string, Op[]>();
  for (const op of ops) {
    const kind = kindOf(graph, op);
    const list = kinds.get(kind);
    if (list) list.push(op);
    else kinds.set(kind, [op]);
  }
  return kinds;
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
