/** How a node stands to the selected one: it, or one step up or down an edge from it. */
export type Mark = 'selected' | 'producer' | 'consumer';

export interface Neighbourhood {
  marks: Map<string, Mark>;
  /** Indices of the edges between the selected node and its neighbours. */
  edges: Set<number>;
}

/**
 * The selected node and the nodes its drawn edges come from and go to. A
 * node that is both (a loop) stays a producer: the way into the selection
 * reads first.
 */
export function neighbourhood(
  edges: readonly { source: string; target: string }[],
  selected: string | undefined,
): Neighbourhood {
  const marks = new Map<string, Mark>();
  const linked = new Set<number>();
  if (selected === undefined) return { marks, edges: linked };
  edges.forEach((edge, index) => {
    if (edge.target === selected && edge.source !== selected) {
      marks.set(edge.source, 'producer');
      linked.add(index);
    }
  });
  edges.forEach((edge, index) => {
    if (edge.source === selected && edge.target !== selected) {
      if (!marks.has(edge.target)) marks.set(edge.target, 'consumer');
      linked.add(index);
    }
  });
  marks.set(selected, 'selected');
  return { marks, edges: linked };
}
