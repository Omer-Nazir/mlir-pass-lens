import type { SsaGraph, Value } from '../ssa/graph';
import { regionExit } from '../ssa/regionExit';
import type { Op } from '../ssa/structure';
import {
  boundValue,
  carrierLevel,
  carrierOf,
  computeLevels,
  computeRoles,
  consumerNeighbours,
  type Node,
  nodeKey,
  nodeOfValue,
  pointOwner,
  pointTargets,
  producerNeighbours,
  type Role,
  roleOf,
} from './dataflow';
import { type NavState, visibleNodes } from './navState';
import { enclosingOps } from './regions';

/** A role, or `plain`: shown in an opened region but off the data's path through it, so unmarked. */
export type TintRole = Role | 'plain';

/** A role and, for producers and consumers, its level (steps from the focus), which shades its colour. */
export interface Tint {
  role: TintRole;
  level: number | undefined;
  /**
   * Inside an opened region: steps along the data's path through each
   * region from the owner's level inwards, `▼1.2.1` for `[2, 1]`.
   */
  steps?: readonly number[];
}

const PLAIN: Tint = { role: 'plain', level: undefined };

/**
 * A node's tint: its role relative to the focus and its level. A node
 * shown because its region was opened carries its owner's role and level
 * plus its steps along the data's path through the region, or no tint
 * off that path.
 */
export function nodeTint(graph: SsaGraph, state: NavState, node: Node): Tint {
  const focus = state.focus?.node;
  // Without a focus nothing is marked.
  if (!focus) return PLAIN;
  const walked = walkTint(graph, focus, node);
  if (walked) return walked;
  const role = 'related';
  const key = nodeKey(node);
  const inBody = regionTints(graph, state).get(key);
  if (inBody) return inBody;
  // Expanding a body node's producers or consumers asks to see them marked.
  if (expandedTargets(graph, state).has(key)) return { role, level: undefined };
  return enclosingOps(node).some((op) => state.opened.has(nodeKey({ kind: 'op', op })))
    ? PLAIN
    : { role, level: undefined };
}

/** The tint of a node the walks from the focus reach, or pass by as a loop's terminator. */
function walkTint(graph: SsaGraph, focus: Node, node: Node): Tint | undefined {
  const role = roleOf(computeRoles(graph, focus), node);
  if (role !== 'related') {
    return { role, level: computeLevels(graph, focus).get(nodeKey(node)) };
  }
  const level = carrierLevel(graph, focus, node);
  return level === undefined ? undefined : { role: 'producer', level };
}

const targetsByState = new WeakMap<NavState, Set<string>>();

/** Keys of the nodes the state's expansion points reach from visible owners. */
function expandedTargets(graph: SsaGraph, state: NavState): Set<string> {
  const cached = targetsByState.get(state);
  if (cached) return cached;
  const visible = visibleNodes(graph, state);
  const targets = new Set<string>();
  for (const point of state.points.values()) {
    if (!visible.has(nodeKey(pointOwner(point)))) continue;
    for (const target of pointTargets(graph, point)) targets.add(nodeKey(target));
  }
  targetsByState.set(state, targets);
  return targets;
}

const cache = new WeakMap<SsaGraph, WeakMap<NavState, Map<string, Tint>>>();

/** The tints of nodes on the data's path through opened regions, by node key. */
function regionTints(graph: SsaGraph, state: NavState): Map<string, Tint> {
  let byState = cache.get(graph);
  if (!byState) cache.set(graph, (byState = new WeakMap()));
  const cached = byState.get(state);
  if (cached) return cached;
  const tints = new Map<string, Tint>();
  byState.set(state, tints);
  const focus = state.focus?.node;
  if (!focus) return tints;
  const tintOf = (node: Node): Tint =>
    walkTint(graph, focus, node) ?? tints.get(nodeKey(node)) ?? PLAIN;
  // Outer regions first: an inner region's owner takes its steps from them.
  const opened = [...state.opened.values()].sort(
    (a, b) =>
      enclosingOps({ kind: 'op', op: a }).length - enclosingOps({ kind: 'op', op: b }).length,
  );
  for (const op of opened) {
    const owner = tintOf({ kind: 'op', op });
    // The focus's own body computes it: numbered like its producers, from level 0.
    const along: Tint | undefined = owner.role === 'focus' ? { role: 'producer', level: 0 } : owner;
    const role = along.role;
    if (role !== 'producer' && role !== 'consumer' && role !== 'loop') continue;
    // Consumers follow the data in from where it enters, producers back from
    // where it leaves; a loop node's region is on both paths, so both.
    const walks: [Node[], typeof producerNeighbours][] = [];
    if (role !== 'producer') walks.push([entries(graph, op, tintOf), consumerNeighbours]);
    if (role !== 'consumer') walks.push([exits(graph, op, tintOf), producerNeighbours]);
    const marked = new Set<string>();
    const mark = (key: string, step: number): void => {
      // Reached by both walks, a node keeps the steps of the first.
      if (marked.has(key)) return;
      marked.add(key);
      tints.set(key, { role, level: along.level, steps: [...(along.steps ?? []), step] });
    };
    // Terminators carrying a value into a producer argument, at the step of the nearest.
    const carriers = new Map<string, number>();
    for (const [starts, neighbours] of walks) {
      const seen = new Set(starts.map(nodeKey));
      let frontier = starts;
      for (let step = 1; frontier.length > 0; step++) {
        const next: Node[] = [];
        for (const node of frontier) {
          mark(nodeKey(node), step);
          const carrier = neighbours === producerNeighbours && carrierOf(graph, node);
          if (carrier && directlyIn(carrier, op) && !carriers.has(nodeKey(carrier)))
            carriers.set(nodeKey(carrier), step);
          for (const neighbour of neighbours(graph, node)) {
            const key = nodeKey(neighbour);
            if (seen.has(key) || !directlyIn(neighbour, op)) continue;
            seen.add(key);
            next.push(neighbour);
          }
        }
        frontier = next;
      }
    }
    // Only those no walk reached.
    for (const [key, step] of carriers) mark(key, step);
  }
  return tints;
}

function directlyIn(node: Node, op: Op): boolean {
  return enclosingOps(node)[0] === op;
}

/** The op directly in `owner`'s regions that holds `site` (itself, or an op around it). */
function directChild(site: Op, owner: Op): Op | undefined {
  for (let op: Op | undefined = site; op; op = op.block.region.owner) {
    if (op.block.region.owner === owner) return op;
  }
  return undefined;
}

/**
 * Where a consumer (or loop) region receives the data: the arguments bound
 * to values coming from the focus's side, and the body ops naming such
 * values captured.
 */
function entries(graph: SsaGraph, op: Op, tintOf: (node: Node) => Tint): Node[] {
  const info = graph.info[op.id]!;
  const incoming = new Set<Value>(
    [...info.operands, ...info.captures].filter((value): value is Value => {
      if (!value) return false;
      const { role } = tintOf(nodeOfValue(value));
      return role === 'focus' || role === 'consumer' || role === 'loop';
    }),
  );
  const starts: Node[] = [];
  for (const region of op.regions) {
    for (const block of region.blocks) {
      for (const value of graph.blockArguments.get(block) ?? []) {
        const bound = boundValue(graph, value);
        if (bound && incoming.has(bound)) starts.push({ kind: 'argument', value });
      }
    }
  }
  for (const value of incoming) {
    for (const use of value.uses) {
      if (use.op !== op || !use.captured) continue;
      const child = directChild(use.site, op);
      if (child) starts.push({ kind: 'op', op: child });
    }
  }
  return unique(starts);
}

/**
 * Where a producer (or loop) region's result leaves: the body ops leading to the
 * results its consumers toward the focus use, or to any result when none
 * of them does.
 */
function exits(graph: SsaGraph, op: Op, tintOf: (node: Node) => Tint): Node[] {
  const all = op.regions.flatMap((region) =>
    region.blocks.flatMap((block) =>
      block.ops.flatMap((inner) => {
        const exit = regionExit(graph, inner);
        return exit?.owner === op ? [{ inner, results: exit.results }] : [];
      }),
    ),
  );
  const towardFocus = (value: Value) =>
    value.uses.some((use) => {
      const { role } = tintOf({ kind: 'op', op: use.op });
      return role === 'focus' || role === 'producer' || role === 'loop';
    });
  const used = all.filter((exit) => exit.results.some(towardFocus));
  return (used.length > 0 ? used : all).map(({ inner }): Node => ({ kind: 'op', op: inner }));
}

function unique(nodes: Node[]): Node[] {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    const key = nodeKey(node);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
