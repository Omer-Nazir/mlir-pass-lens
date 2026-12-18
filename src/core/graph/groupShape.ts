import { type Node, nodeKey, nodeLine } from '../nav/dataflow';
import { opsTakenBy, parentGroup } from '../nav/groupRules';
import type { OpGroup } from '../nav/groups';
import type { NavState } from '../nav/navState';
import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';

/** A group with something to show: at least one of the ops it takes along is a shown node. */
export interface ShownGroup {
  key: string;
  group: OpGroup;
  /** Ids of its ops and of everything in their regions. */
  covered: ReadonlySet<number>;
  /** Key of the smallest group holding it, if any. */
  parent: string | undefined;
  /** The shown nodes among what it takes along, in the order given. */
  members: Node[];
}

/** Which groups the graph draws as one node, which as a box, and which nodes they swallow. */
export interface GroupPlan {
  /** Closed groups no closed group holds: each is a node. */
  closed: ShownGroup[];
  /** Open groups no closed group holds: each is a box. */
  open: ShownGroup[];
  /** The key of the closed group standing for a node, for the nodes it stands for. */
  absorbed: ReadonlyMap<string, string>;
}

const NONE: GroupPlan = { closed: [], open: [], absorbed: new Map() };

/**
 * What the groups of a state turn into for the nodes shown. A group none of
 * whose ops are shown is left out. When only some are shown, a closed group
 * stands for those and an open one boxes them. Groups inside a closed group
 * vanish with it.
 */
export function planGroups(
  graph: SsaGraph,
  state: NavState,
  visible: ReadonlyMap<string, Node>,
): GroupPlan {
  if (state.groups.size === 0) return NONE;
  const shown: ShownGroup[] = [];
  for (const [key, group] of state.groups) {
    const covered = new Set(opsTakenBy(graph, group).map((op) => op.id));
    const members = [...visible.values()].filter((node) => {
      const id = ownerId(node);
      return id !== undefined && covered.has(id);
    });
    if (members.length > 0)
      shown.push({ key, group, covered, parent: parentGroup(graph, state, group), members });
  }
  const parents = new Map(shown.map((g) => [g.key, g.parent]));
  const insideClosed = (g: ShownGroup): boolean => {
    for (let up = g.parent; up !== undefined; up = parents.get(up))
      if (state.groups.get(up)?.open === false) return true;
    return false;
  };
  const standing = shown.filter((g) => !insideClosed(g));
  const closed = standing.filter((g) => !g.group.open);
  const absorbed = new Map<string, string>();
  for (const g of closed) for (const node of g.members) absorbed.set(nodeKey(node), g.key);
  return { closed, open: standing.filter((g) => g.group.open), absorbed };
}

/** The id of the op a node is, or of the op whose region an argument belongs to. */
function ownerId(node: Node): number | undefined {
  return node.kind === 'op' ? node.op.id : node.value.region.owner?.id;
}

/** The key of the closed group standing for a shown node, if one does. */
export function closedGroupOf(
  graph: SsaGraph,
  state: NavState,
  visible: ReadonlyMap<string, Node>,
  key: string,
): string | undefined {
  return planGroups(graph, state, visible).absorbed.get(key);
}

/**
 * What the graph draws for a node key or a group's key: the node, the closed
 * group standing for it, or the closed group itself. Undefined when it draws
 * neither, as for an open group, which is a box.
 */
export function drawnAs(
  graph: SsaGraph,
  state: NavState,
  visible: ReadonlyMap<string, Node>,
  key: string,
): string | undefined {
  const plan = planGroups(graph, state, visible);
  if (visible.has(key)) return plan.absorbed.get(key) ?? key;
  return plan.closed.some((g) => g.key === key) ? key : undefined;
}

/** The shown nodes a closed group stands for, in source order; none for any other key. */
export function closedMembers(
  graph: SsaGraph,
  state: NavState,
  visible: ReadonlyMap<string, Node>,
  key: string,
): Node[] {
  const group = planGroups(graph, state, visible).closed.find((g) => g.key === key);
  return [...(group?.members ?? [])].sort((a, b) => nodeLine(a) - nodeLine(b));
}

/**
 * The innermost box a node is drawn in: the nearest enclosing region op that is
 * a box (in `boxed`) or open group around it, going outwards from the node.
 * Groups no bigger than `floor` ops are not around it: for a group's own box.
 */
export function boxAround(
  boxed: ReadonlyMap<string, Node>,
  open: readonly ShownGroup[],
  node: Node,
  floor = 0,
): string | undefined {
  const groupAt = (op: Op): string | undefined =>
    open
      .filter(
        (g) =>
          g.covered.size > floor &&
          g.covered.has(op.id) &&
          g.group.ops[0]?.block.region === op.block.region,
      )
      .sort((a, b) => a.covered.size - b.covered.size)[0]?.key;
  let level: Op | undefined;
  if (node.kind === 'argument') {
    level = node.value.region.owner;
    if (level && boxed.has(nodeKey({ kind: 'op', op: level })))
      return nodeKey({ kind: 'op', op: level });
  } else level = node.op;
  while (level) {
    const group = groupAt(level);
    if (group !== undefined) return group;
    level = level.block.region.owner;
    const key = level && nodeKey({ kind: 'op', op: level });
    if (key !== undefined && boxed.has(key)) return key;
  }
  return undefined;
}
