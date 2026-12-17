import type { GraphEdge, GraphNode } from '../graph/graphModel';

// Only types are imported: the graph webview uses this too, without the SSA graph behind it.

/**
 * How a coloured node stands to the selected one: it, or a producer,
 * consumer or loop node of it, so many steps away.
 */
export type Mark =
  | { role: 'selected' }
  | {
      role: 'producer' | 'consumer' | 'loop';
      level: number | undefined;
      /** Inside an opened region, as a tint's: steps along the data's path through it. */
      steps?: readonly number[];
    };

export interface Neighbourhood {
  marks: Map<string, Mark>;
  /** Indices of the edges between the selected node and its neighbours. */
  edges: Set<number>;
  /** The focus while another node is selected: it is outlined, so it can still be found. */
  focus: string | undefined;
  /** The trace's nodes while the colours are about it: everything else is faded. */
  path: ReadonlySet<string> | undefined;
}

/** What the colours of a navigation view and its graph are about. */
export interface Selection {
  /** The selected node, by node key: the focus until another is selected. */
  id: string | undefined;
  /** For the focus: only its direct producers and consumers, as for any other node. */
  direct: boolean;
}

/**
 * The selection after a click on a node in the graph (or on empty space, which
 * selects the focus). On the focus while it is selected, it switches between
 * all its producers and consumers and only the direct ones.
 */
export function clicked(
  selection: Selection,
  id: string | undefined,
  focus: string | undefined,
): Selection {
  if (id === undefined) return { id: focus, direct: false };
  return { id, direct: id === focus && id === selection.id && !selection.direct };
}

/**
 * Select in the navigation view: the node, or the focus's direct producers and
 * consumers; on what is selected already, nothing but the focus again.
 */
export function toggled(
  selection: Selection | undefined,
  id: string,
  focus: string | undefined,
): Selection | undefined {
  return selection?.id === id ? undefined : { id, direct: id === focus };
}

/** What the colours need of an edge. */
type EdgeEnds = Pick<GraphEdge, 'source' | 'target'> & Partial<Pick<GraphEdge, 'bound'>>;

/**
 * The nodes the selected node's edges come from and go to. One that is both
 * (a loop) stays a producer, as the way into the selection reads first. A loop's
 * start, step and end go to the loop and to its variable, which they are drawn into.
 */
export function directMarks(
  edges: readonly EdgeEnds[],
  selected: string,
): Pick<Neighbourhood, 'marks' | 'edges'> {
  const marks = new Map<string, Mark>();
  const linked = new Set<number>();
  edges.forEach((edge, index) => {
    const into = edge.target === selected || edge.bound?.variable === selected;
    if (into && edge.source !== selected) {
      marks.set(edge.source, { role: 'producer', level: 1 });
      linked.add(index);
    }
  });
  edges.forEach((edge, index) => {
    if (edge.source === selected && edge.target !== selected) {
      if (!marks.has(edge.target)) marks.set(edge.target, { role: 'consumer', level: 1 });
      linked.add(index);
    }
  });
  marks.set(selected, { role: 'selected' });
  return { marks, edges: linked };
}

/**
 * What the selection colours in the graph. With the focus selected, every
 * node as the navigation view tints it: its producers, consumers and loop
 * nodes at their levels, or only those on the trace while there is one, else only
 * those in the group the focus is in, if it is in one. With any
 * other, or the focus's direct ones asked for, only the nodes its drawn edges
 * come from and go to. The edges are the selected node's own either way.
 */
export function neighbourhood(
  nodes: readonly Pick<GraphNode, 'id' | 'focus' | 'tint' | 'traced' | 'grouped' | 'parent'>[],
  edges: readonly EdgeEnds[],
  { id: selected, direct }: Selection,
): Neighbourhood {
  const focus = nodes.find((n) => n.focus)?.id;
  if (selected === undefined) return { marks: new Map(), edges: new Set(), focus, path: undefined };
  const own = directMarks(edges, selected);
  if (selected !== focus) return { ...own, focus, path: undefined };
  if (direct) return { ...own, focus: undefined, path: undefined };
  const traced = new Set(nodes.filter((n) => n.traced).map((n) => n.id));
  const path = traced.size > 0 ? traced : undefined;
  const group = path ? undefined : groupOf(nodes);
  const marks = new Map<string, Mark>();
  for (const { id, tint } of nodes) {
    if ((path && !path.has(id)) || (group && !group.has(id))) continue;
    const { role, level, steps } = tint;
    if (role === 'producer' || role === 'consumer' || role === 'loop')
      marks.set(id, { role, level, ...(steps && { steps }) });
  }
  marks.set(selected, { role: 'selected' });
  return { marks, edges: own.edges, focus: undefined, path };
}

/** The nodes in the group, and those shown in their regions; undefined without a group. */
function groupOf(
  nodes: readonly Pick<GraphNode, 'id' | 'grouped' | 'parent'>[],
): Set<string> | undefined {
  const group = new Set(nodes.filter((n) => n.grouped).map((n) => n.id));
  if (group.size === 0) return undefined;
  // Nodes come in source order, so a region op before what is in it.
  for (const { id, parent } of nodes) if (parent !== undefined && group.has(parent)) group.add(id);
  return group;
}
