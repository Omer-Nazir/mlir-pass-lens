import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { memoryReaders, type Node } from './dataflow';
import { groupKey, type OpGroup } from './groups';
import type { NavState } from './navState';

/**
 * The ops among some nodes that can be grouped: ops only (block arguments
 * can't be, and aren't counted), each once, in source order.
 */
export function groupableOps(nodes: readonly Node[]): Op[] {
  const ops = new Set<Op>();
  for (const node of nodes) if (node.kind === 'op') ops.add(node.op);
  return [...ops].sort((a, b) => a.id - b.id);
}

/** Why some ops can't be grouped; undefined when they can. */
export type GroupBlocker =
  /** Fewer than two ops. */
  | 'few'
  /** Not all directly in one region. */
  | 'regions'
  /** Overlaps a group in part only, or has the very ops of one. */
  | 'overlap';

/**
 * Whether ops can become a group: at least two, all directly in the same
 * region, and no partial overlap with a group. A group can lie wholly inside
 * another, or hold others wholly. Cycles through ops outside are another
 * matter (see `opsBetween`).
 */
export function groupBlocker(
  graph: SsaGraph,
  groups: NavState['groups'],
  ops: readonly Op[],
): GroupBlocker | undefined {
  if (ops.length < 2) return 'few';
  const region = ops[0]!.block.region;
  if (ops.some((op) => op.block.region !== region)) return 'regions';
  const covered = coveredOps(graph, ops);
  for (const group of groups.values()) {
    const other = coveredOps(graph, group.ops);
    const common = [...covered].filter((id) => other.has(id)).length;
    if (common === 0) continue;
    const inside = common === covered.size;
    const around = common === other.size;
    // Equal ones too: a second group of the same ops would add nothing.
    if ((inside && around) || !(inside || around)) return 'overlap';
  }
  return undefined;
}

/** Whether `groupBlocker` finds nothing against grouping these nodes. */
export function canGroup(graph: SsaGraph, state: NavState, nodes: readonly Node[]): boolean {
  return groupBlocker(graph, state.groups, groupableOps(nodes)) === undefined;
}

/**
 * The ops outside some ops of one region that lie between them: data leaves
 * the ops, goes through such an op, and comes back. Grouping without them
 * would make the group feed the op and be fed by it, a cycle that is not in
 * the IR. Worked out from the IR, so what is shown makes no difference, and
 * from the values ops use and the memory they change, so what a loop carries
 * to its next iteration is not a way back. In source order; an op around some
 * of the ops is not one of them, and none are in different regions.
 */
export function opsBetween(graph: SsaGraph, ops: readonly Op[]): Op[] {
  const first = ops[0];
  if (!first || ops.some((op) => op.block.region !== first.block.region)) return [];
  const { forward, backward } = flow(
    graph,
    first.block.region.blocks.flatMap((b) => b.ops),
  );
  const inGroup = new Set(ops);
  const after = reached(forward, ops);
  const before = reached(backward, ops);
  return [...after].filter((op) => before.has(op) && !inGroup.has(op)).sort((a, b) => a.id - b.id);
}

/** The ops of a group, with those nested in its region ops: what it takes along. */
export function opsTakenBy(graph: SsaGraph, group: OpGroup): Op[] {
  return [...coveredOps(graph, group.ops)].map((id) => graph.structure.ops[id]!);
}

/** The key of the smallest group that holds all of this one, if any. */
export function parentGroup(graph: SsaGraph, state: NavState, group: OpGroup): string | undefined {
  const own = coveredOps(graph, group.ops);
  const key = groupKey(group.ops);
  let best: { key: string; size: number } | undefined;
  for (const [otherKey, other] of state.groups) {
    if (otherKey === key) continue;
    const covered = coveredOps(graph, other.ops);
    if (covered.size > own.size && [...own].every((id) => covered.has(id))) {
      if (!best || covered.size < best.size) best = { key: otherKey, size: covered.size };
    }
  }
  return best?.key;
}

/** The ids of ops and of everything in their regions. Text order puts a body right after its op. */
function coveredOps(graph: SsaGraph, ops: readonly Op[]): Set<number> {
  const all = graph.structure.ops;
  const ids = new Set<number>();
  for (const op of ops) {
    ids.add(op.id);
    for (let i = op.id + 1; i < all.length && all[i]!.startLine <= op.endLine; i++) ids.add(i);
  }
  return ids;
}

interface Flow {
  forward: Map<Op, Op[]>;
  backward: Map<Op, Op[]>;
}

/** Which ops of a region use the results of which, or read the memory they changed. */
function flow(graph: SsaGraph, ops: readonly Op[]): Flow {
  const forward = new Map<Op, Op[]>();
  const backward = new Map<Op, Op[]>();
  const link = (from: Op, user: Op): void => {
    const to = within(user, from.block.region);
    if (!to || from === to) return;
    forward.set(from, [...(forward.get(from) ?? []), to]);
    backward.set(to, [...(backward.get(to) ?? []), from]);
  };
  for (const op of ops) {
    for (const result of graph.info[op.id]!.results)
      for (const use of result.uses) link(op, use.op);
    for (const reader of memoryReaders(graph, op)) link(op, reader.op);
  }
  return { forward, backward };
}

/** The op that is `op` or holds it, directly in `region`; none when `region` doesn't hold it. */
function within(op: Op, region: Op['block']['region']): Op | undefined {
  for (let o: Op | undefined = op; o; o = o.block.region.owner)
    if (o.block.region === region) return o;
  return undefined;
}

/** What can be reached in one or more steps from the ops, the ops themselves only if on a cycle. */
function reached(edges: ReadonlyMap<Op, readonly Op[]>, from: readonly Op[]): Set<Op> {
  const seen = new Set<Op>();
  const queue = [...from];
  for (let op = queue.pop(); op; op = queue.pop()) {
    for (const next of edges.get(op) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}
