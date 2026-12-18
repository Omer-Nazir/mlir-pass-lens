import type { BadgeWay } from '../core/nav/actions';
import type { ContextBox, GraphNode } from '../core/graph/graphModel';
import { badgeText } from '../ui/nav/badgeText';
import type { BoundName } from './layout';

const GROUPED = 'One of the ops the focus became in this pass';

/**
 * A node's tooltip: where it stands to the focus, whether it is in the focus's group or pinned,
 * every one of its tags in full (its tag line may cut some, or leave them out), its full
 * summary (for a closed group, its ops), its `ins` and `outs`, then each value's type on a
 * line of its own.
 */
export function tooltipText(
  node: Pick<
    GraphNode,
    'summary' | 'types' | 'operandGroups' | 'tint' | 'loopLevels' | 'pinned' | 'grouped' | 'tags'
  > &
    Partial<Pick<GraphNode, 'group'>>,
): string {
  const first = [
    standing(node),
    node.grouped ? GROUPED : '',
    node.pinned ? 'Pinned' : '',
    node.tags.length > 0 ? `Tags: ${node.tags.join(' · ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return [first, aboutOp(node)].filter(Boolean).join('\n\n');
}

const CONTEXT = 'Not shown itself: this box says which op the arguments in it belong to';

/** The tooltip of a box that is no node: an op not shown itself, or an open group, by its ops. */
export function contextTooltip(
  box: Pick<ContextBox, 'summary' | 'types' | 'operandGroups'> & Partial<Pick<ContextBox, 'group'>>,
): string {
  return box.group ? aboutOp(box) : `${CONTEXT}\n\n${aboutOp(box)}`;
}

function aboutOp({
  summary,
  types,
  operandGroups,
  group,
}: Pick<GraphNode, 'summary' | 'types' | 'operandGroups'> &
  Partial<Pick<GraphNode, 'group'>>): string {
  const typed = types.flatMap((t) => (t.type ? [`${t.name} : ${t.type}`] : []));
  // The ticks on the op's edge say only where each group starts: this names them.
  const groups =
    operandGroups &&
    (['ins', 'outs'] as const)
      .map((g) => `${g}: ${operandGroups[g].join(', ') || 'none'}`)
      .join('\n');
  // A group's summary lists its ops, which its line only counts.
  const about = group ? `Group of ${group.count} ops:\n${summary}` : summary;
  return [about, groups, typed.join('\n')].filter(Boolean).join('\n\n');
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
