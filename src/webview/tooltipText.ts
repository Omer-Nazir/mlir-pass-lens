import type { GraphNode } from '../core/graph/graphModel';

/** A node's tooltip: its full summary, then each value's type on a line of its own. */
export function tooltipText(node: Pick<GraphNode, 'summary' | 'types'>): string {
  const types = node.types.flatMap((t) => (t.type ? [`${t.name} : ${t.type}`] : []));
  return types.length > 0 ? `${node.summary}\n\n${types.join('\n')}` : node.summary;
}
