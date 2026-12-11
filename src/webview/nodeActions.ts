import type { FromWebview, LevelsChoice } from '../core/graph/graphMessages';
import type { GraphNode } from '../core/graph/graphModel';
import type { BadgeWay } from '../core/nav/actions';

/** The way a node's badge expands or collapses, as in the text view; none on a chain end. */
export function badgeWay(node: GraphNode): BadgeWay | undefined {
  if (node.chainEnd) return undefined;
  return node.role === 'producer'
    ? 'producers'
    : node.role === 'consumer'
      ? 'consumers'
      : undefined;
}

/** A menu entry: one action, or a row of level choices for one way. */
export type MenuEntry =
  | { kind: 'action'; label: string; message: FromWebview }
  | { kind: 'levels'; label: string; choices: { label: string; message: FromWebview }[] };

const LEVELS: [string, LevelsChoice][] = [
  ['1', 1],
  ['3', 3],
  ['5', 5],
  ['All', 'all'],
  ['Custom…', 'custom'],
];

/**
 * A node's menu: Focus Here, Trace to Focus and Hide on any node but the
 * focus; Levels each way on the focus; Open or Close Region on a region op.
 */
export function menuEntries(node: GraphNode): MenuEntry[] {
  const id = node.id;
  const entries: MenuEntry[] = [];
  if (node.focus) {
    for (const way of node.ways) {
      entries.push({
        kind: 'levels',
        label: `${way === 'producers' ? '▲' : '▼'} Levels`,
        choices: LEVELS.map(([label, levels]) => ({
          label,
          message: { type: 'levels', id, way, levels },
        })),
      });
    }
  } else {
    entries.push(
      { kind: 'action', label: 'Focus Here', message: { type: 'act', id, action: 'focusHere' } },
      {
        kind: 'action',
        label: 'Trace to Focus',
        message: { type: 'act', id, action: 'traceToFocus' },
      },
      { kind: 'action', label: 'Hide', message: { type: 'act', id, action: 'hide' } },
    );
  }
  if (node.region === 'closed')
    entries.push({
      kind: 'action',
      label: 'Open Region',
      message: { type: 'act', id, action: 'openRegion' },
    });
  if (node.region === 'open')
    entries.push({
      kind: 'action',
      label: 'Close Region',
      message: { type: 'act', id, action: 'closeRegion' },
    });
  return entries;
}
