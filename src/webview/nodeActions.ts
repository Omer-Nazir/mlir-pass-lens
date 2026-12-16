import type { FromWebview, LevelsChoice, ViewAction } from '../core/graph/graphMessages';
import type { GraphNode } from '../core/graph/graphModel';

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
 * A node's menu: Focus Here, Trace to Focus (if there is a focus) and Hide on any
 * node but the focus; Levels each way on the focus; Pin or Unpin; Clear Trace on a traced node; Open
 * or Close Region on a region op, and all the regions in it; Unfocus on the focus.
 */
export function menuEntries(node: GraphNode, hasFocus: boolean): MenuEntry[] {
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
    entries.push({
      kind: 'action',
      label: 'Focus Here',
      message: { type: 'act', id, action: 'focusHere' },
    });
    if (hasFocus)
      entries.push({
        kind: 'action',
        label: 'Trace to Focus',
        message: { type: 'act', id, action: 'traceToFocus' },
      });
    entries.push({ kind: 'action', label: 'Hide', message: { type: 'act', id, action: 'hide' } });
  }
  entries.push({
    kind: 'action',
    label: node.pinned ? 'Unpin' : 'Pin',
    message: { type: 'act', id, action: node.pinned ? 'unpin' : 'pin' },
  });
  if (node.traced)
    entries.push({
      kind: 'action',
      label: 'Clear Trace',
      message: { type: 'act', id, action: 'clearTrace' },
    });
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
  entries.push(...subRegionEntries(node));
  if (node.focus) entries.push(viewEntry('Unfocus', 'unfocus'));
  return entries;
}

function subRegionEntries({ id, subRegions }: GraphNode): MenuEntry[] {
  const entries: MenuEntry[] = [];
  if (subRegions.includes('collapse'))
    entries.push({
      kind: 'action',
      label: 'Collapse All Sub-Regions',
      message: { type: 'act', id, action: 'collapseSubRegions' },
    });
  if (subRegions.includes('expand'))
    entries.push({
      kind: 'action',
      label: 'Expand All Sub-Regions',
      message: { type: 'act', id, action: 'expandSubRegions' },
    });
  return entries;
}

/**
 * The menu of the empty space around the nodes: what applies to all the regions
 * of the op whose box it is in, or outside every box to all of the graph's, and
 * then to the view.
 */
export function viewEntries(nodes: readonly GraphNode[], box?: string): MenuEntry[] {
  const inBox = nodes.find((n) => n.id === box);
  const entries = inBox ? subRegionEntries(inBox) : [];
  if (!inBox && nodes.some((n) => n.region === 'open'))
    entries.push(viewEntry('Collapse All Regions', 'collapseRegions'));
  if (!inBox && nodes.some((n) => n.region === 'closed' || n.subRegions.includes('expand')))
    entries.push(viewEntry('Expand All Regions', 'expandRegions'));
  entries.push(viewEntry('Show Whole Graph', 'showWholeGraph'));
  if (nodes.some((n) => n.focus))
    entries.push(viewEntry('Show Only Focus', 'showOnlyFocus'), viewEntry('Unfocus', 'unfocus'));
  if (nodes.some((n) => n.pinned)) entries.push(viewEntry('Unpin All', 'unpinAll'));
  return entries;
}

function viewEntry(label: string, action: ViewAction): MenuEntry {
  return { kind: 'action', label, message: { type: 'view', action } };
}
