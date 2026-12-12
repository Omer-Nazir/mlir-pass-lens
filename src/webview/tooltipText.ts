import type { BadgeWay } from '../core/nav/actions';
import type { GraphNode } from '../core/graph/graphModel';

/** A node's tooltip: its full summary, then each value's type on a line of its own. */
export function tooltipText(node: Pick<GraphNode, 'summary' | 'types'>): string {
  const types = node.types.flatMap((t) => (t.type ? [`${t.name} : ${t.type}`] : []));
  return types.length > 0 ? `${node.summary}\n\n${types.join('\n')}` : node.summary;
}

/** What a click on a node's arrow does that way. */
export function wayTooltip(node: Pick<GraphNode, 'expanded'>, way: BadgeWay): string {
  const verb = node.expanded.includes(way) ? 'Collapse' : 'Expand';
  return `${verb} ${way === 'producers' ? 'Producers' : 'Consumers'}`;
}
