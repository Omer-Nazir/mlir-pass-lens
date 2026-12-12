import { OpLocations } from '../dump/opLocation';
import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { type Focus, focusOnValue } from './navState';

/** A focus found in another dump, and how. */
export interface FocusMatch {
  focus: Focus;
  /** `location`: the same `loc(...)`; `position`: the same op name, by order or place. */
  by: 'location' | 'position';
  /** How many ops matched as well as the one picked. */
  candidates: number;
}

const locationsByGraph = new WeakMap<SsaGraph, OpLocations>();

function locations(graph: SsaGraph): OpLocations {
  let locs = locationsByGraph.get(graph);
  if (!locs) locationsByGraph.set(graph, (locs = new OpLocations(graph.structure.scanned.lines)));
  return locs;
}

/**
 * The focus of one dump in another (the next or previous pass's): the op
 * with the same location, preferring the same name, else the op of the same
 * name in the same order among its kind, else the one nearest in the text.
 * A value maps to the same result, or the same argument of the matched op's
 * region. Undefined when no op has its location or name.
 */
export function matchFocus(from: SsaGraph, focus: Focus, to: SsaGraph): FocusMatch | undefined {
  const node = focus.node;
  const op = node.kind === 'op' ? node.op : node.value.region.owner;
  if (!op) return undefined;
  const found = matchOp(from, op, to);
  if (!found) return undefined;
  return { ...found, focus: mapFocus(to, focus, found.op) };
}

function matchOp(
  from: SsaGraph,
  op: Op,
  to: SsaGraph,
): { op: Op; by: FocusMatch['by']; candidates: number } | undefined {
  const place = (o: Op, g: SsaGraph) => o.startLine / Math.max(1, g.structure.scanned.lines.length);
  const nearest = (ops: Op[]): Op =>
    ops.reduce((best, o) =>
      Math.abs(place(o, to) - place(op, from)) < Math.abs(place(best, to) - place(op, from))
        ? o
        : best,
    );
  const loc = locations(from).of(op.endLine);
  if (loc !== undefined) {
    const toLocs = locations(to);
    const same = to.structure.ops.filter((o) => toLocs.of(o.endLine) === loc);
    const named = same.filter((o) => o.name === op.name);
    const pool = named.length > 0 ? named : same;
    if (pool.length > 0) return { op: nearest(pool), by: 'location', candidates: pool.length };
  }
  const mine = from.structure.ops.filter((o) => o.name === op.name);
  const theirs = to.structure.ops.filter((o) => o.name === op.name);
  if (theirs.length === 0) return undefined;
  // As many of its kind as before: most passes keep their order.
  const picked =
    mine.length === theirs.length ? (theirs[mine.indexOf(op)] ?? nearest(theirs)) : nearest(theirs);
  return { op: picked, by: 'position', candidates: 1 };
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
