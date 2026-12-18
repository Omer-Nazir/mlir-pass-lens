import type { GraphNode } from '../core/graph/graphModel';

/** What decides how a node's or box's line reads: its label, and the group it is, if any. */
export type LineSource = Pick<GraphNode, 'label'> & Partial<Pick<GraphNode, 'region' | 'group'>>;

/**
 * The text of a line: a closed group's name with how many ops it holds, so it
 * is not read as one op; anything else's label.
 */
export function lineText(node: LineSource): string {
  const { group } = node;
  if (!group || group.open) return node.label;
  return `${node.label} · ${group.count} ${group.count === 1 ? 'op' : 'ops'}`;
}

/**
 * The chevron before a line: a region op's, or a group's, which opens and
 * closes as a region op's does; none for anything else.
 */
export function toggleOf(node: LineSource): 'closed' | 'open' | undefined {
  if (node.group) return node.group.open ? 'open' : 'closed';
  return node.region;
}
