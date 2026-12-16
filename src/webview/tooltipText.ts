import type { BadgeWay } from '../core/nav/actions';
import type { GraphNode } from '../core/graph/graphModel';
import { badgeText } from '../ui/nav/badgeText';
import type { BoundName } from './layout';

/**
 * A node's tooltip: where it stands to the focus, whether it is pinned, its full summary, then each
 * value's type on a line of its own.
 */
export function tooltipText(
  node: Pick<GraphNode, 'summary' | 'types' | 'tint' | 'loopLevels' | 'pinned'>,
): string {
  const types = node.types.flatMap((t) => (t.type ? [`${t.name} : ${t.type}`] : []));
  const first = [standing(node), node.pinned ? 'Pinned' : ''].filter(Boolean).join('\n');
  return [first, node.summary, types.join('\n')].filter(Boolean).join('\n\n');
}

/**
 * The navigation view's badge and what it says, as neighbouring shades are
 * hard to tell apart: `▲2  Producer, 2 steps before the focus`. Empty for a
 * node the view leaves unmarked.
 */
function standing({ tint, loopLevels }: Pick<GraphNode, 'tint' | 'loopLevels'>): string {
  const meaning = meaningOf(tint, loopLevels);
  return meaning && `${badgeText({ ...tint, chainEnd: false })}  ${meaning}`;
}

function meaningOf(tint: GraphNode['tint'], loopLevels: GraphNode['loopLevels']): string {
  switch (tint.role) {
    case 'focus':
      return 'Focus';
    case 'producer':
      return `Producer, ${place(tint, 'before')}`;
    case 'consumer':
      return `Consumer, ${place(tint, 'after')}`;
    case 'loop':
      // In a loop node's opened region only the nearer level is known.
      return loopLevels
        ? `On a loop through the focus: ${steps(loopLevels.producer)} before it, ${steps(loopLevels.consumer)} after it`
        : 'On a loop through the focus';
    case 'related':
      return 'Related: neither a producer nor a consumer of the focus';
    case 'plain':
      return '';
  }
}

/** How far from the focus; for a node numbered inside an opened region, how far the region's op is. */
function place(tint: GraphNode['tint'], side: 'before' | 'after'): string {
  const level = tint.level ?? 0;
  if (!tint.steps) return `${steps(level)} ${side} the focus`;
  if (level === 0) return "in the focus's own region";
  return `in the region of an op ${steps(level)} ${side} the focus`;
}

function steps(count: number): string {
  return count === 1 ? '1 step' : `${count} steps`;
}

/** A loop's start, step or end: the value it is set to, then that value's node. */
export function boundTooltip(
  { role, value }: Pick<BoundName, 'role' | 'value'>,
  node: Parameters<typeof tooltipText>[0],
): string {
  return `${role} = ${value}\n\n${tooltipText(node)}`;
}

/** What a click on a node's arrow does that way. */
export function wayTooltip(node: Pick<GraphNode, 'expanded'>, way: BadgeWay): string {
  const verb = node.expanded.includes(way) ? 'Collapse' : 'Expand';
  return `${verb} ${way === 'producers' ? 'Producers' : 'Consumers'}`;
}
