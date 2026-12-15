import type { GraphNode } from '../core/graph/graphModel';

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
}

/**
 * What the selection colours. With the focus selected, every node as the
 * navigation view tints it: its producers, consumers and loop nodes at their
 * levels. With any other, only the nodes its drawn edges come from and go
 * to: one that is both (a loop) stays a producer, as the way into the
 * selection reads first. The edges are the selected node's own either way.
 */
export function neighbourhood(
  nodes: readonly Pick<GraphNode, 'id' | 'focus' | 'tint'>[],
  edges: readonly { source: string; target: string }[],
  selected: string | undefined,
): Neighbourhood {
  const marks = new Map<string, Mark>();
  const linked = new Set<number>();
  const focus = nodes.find((n) => n.focus)?.id;
  if (selected === undefined) return { marks, edges: linked, focus };
  edges.forEach((edge, index) => {
    if (edge.target === selected && edge.source !== selected) {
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
  if (selected === focus) {
    marks.clear();
    for (const { id, tint } of nodes) {
      const { role, level, steps } = tint;
      if (role === 'producer' || role === 'consumer' || role === 'loop')
        marks.set(id, { role, level, ...(steps && { steps }) });
    }
  }
  marks.set(selected, { role: 'selected' });
  return { marks, edges: linked, focus: selected === focus ? undefined : focus };
}
