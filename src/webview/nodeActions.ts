import type {
  FromWebview,
  LevelsChoice,
  NodeAction,
  NodesAction,
  ViewAction,
} from '../core/graph/graphMessages';
import type { GraphModel, GraphNode } from '../core/graph/graphModel';
import type { SubRegionWay } from '../core/nav/regions';

/** Moves only the drawing in the window, so the page does it itself: no change to the view, nothing to undo. */
export interface CenterOn {
  type: 'center';
  on: 'focus' | 'graph';
}

/** A menu entry: one action, or a row of level choices for one way. */
export type MenuEntry =
  | { kind: 'action'; label: string; message: FromWebview | CenterOn }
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
 * node but the focus; Levels each way on the focus; Pin or Unpin; Add Tag, and Edit Tags on a
 * tagged node (the extension asks for the text); Clear Trace on a traced node; Open
 * or Close Region on a region op, and all the regions in it; Unfocus on the focus.
 * A hidden node shown faded has only Unhide.
 */
export function menuEntries(node: GraphNode, hasFocus: boolean): MenuEntry[] {
  const id = node.id;
  if (node.hidden)
    return [{ kind: 'action', label: 'Unhide', message: { type: 'act', id, action: 'unhide' } }];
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
  entries.push({
    kind: 'action',
    label: 'Add Tag…',
    message: { type: 'act', id, action: 'addTag' },
  });
  if (node.tags.length > 0)
    entries.push({
      kind: 'action',
      label: 'Edit Tags…',
      message: { type: 'act', id, action: 'editTags' },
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

/**
 * The menu of several marked nodes: what applies to all of them, each with the
 * number of nodes it would change. The focus can't be hidden.
 */
export function markedEntries(marked: readonly GraphNode[]): MenuEntry[] {
  const entry = (verb: string, action: NodesAction, nodes: readonly GraphNode[]): MenuEntry[] =>
    nodes.length === 0
      ? []
      : [
          {
            kind: 'action',
            label: `${verb} ${nodes.length} ${nodes.length === 1 ? 'Node' : 'Nodes'}`,
            message: { type: 'actOnAll', ids: nodes.map((n) => n.id), action },
          },
        ];
  return [
    ...entry(
      'Hide',
      'hide',
      marked.filter((n) => !n.focus),
    ),
    ...entry(
      'Pin',
      'pin',
      marked.filter((n) => !n.pinned),
    ),
    ...entry(
      'Unpin',
      'unpin',
      marked.filter((n) => n.pinned),
    ),
  ];
}

const SUB_REGIONS: [SubRegionWay, string, NodeAction][] = [
  ['collapse', 'Collapse Sub-Regions', 'collapseSubRegions'],
  ['collapseAll', 'Collapse All Sub-Regions', 'collapseAllSubRegions'],
  ['expand', 'Expand Sub-Regions', 'expandSubRegions'],
  ['expandAll', 'Expand All Sub-Regions', 'expandAllSubRegions'],
];

function subRegionEntries({ id, subRegions }: GraphNode): MenuEntry[] {
  return SUB_REGIONS.filter(([way]) => subRegions.includes(way)).map(([, label, action]) => ({
    kind: 'action',
    label,
    message: { type: 'act', id, action },
  }));
}

/** For the whole graph: one level is the ops in no box. */
function regionEntries(nodes: readonly GraphNode[]): MenuEntry[] {
  const outer = nodes.filter((n) => n.parent === undefined);
  const entries: MenuEntry[] = [];
  if (outer.some((n) => n.region === 'open'))
    entries.push(viewEntry('Collapse Regions', 'collapseRegions'));
  if (nodes.some((n) => n.region === 'open'))
    entries.push(viewEntry('Collapse All Regions', 'collapseAllRegions'));
  if (outer.some((n) => n.region === 'closed'))
    entries.push(viewEntry('Expand Regions', 'expandRegions'));
  if (nodes.some((n) => n.region === 'closed' || n.subRegions.includes('expandAll')))
    entries.push(viewEntry('Expand All Regions', 'expandAllRegions'));
  return entries;
}

/**
 * The menu of the empty space around the nodes: what applies to all the regions
 * of the op whose box it is in, or outside every box to all of the graph's,
 * then to the view, and where to move the drawing.
 */
export function viewEntries(
  nodes: readonly GraphNode[],
  box?: string,
  hidden: GraphModel['hidden'] = { shown: false, count: 0 },
): MenuEntry[] {
  const inBox = nodes.find((n) => n.id === box);
  const entries = inBox ? subRegionEntries(inBox) : regionEntries(nodes);
  entries.push(viewEntry('Show Whole Graph', 'showWholeGraph'));
  if (nodes.some((n) => n.focus))
    entries.push(viewEntry('Show Only Focus', 'showOnlyFocus'), viewEntry('Unfocus', 'unfocus'));
  if (nodes.some((n) => n.pinned)) entries.push(viewEntry('Unpin All', 'unpinAll'));
  if (hidden.shown) entries.push(viewEntry('Hide Hidden Nodes', 'hideHiddenNodes'));
  else if (hidden.count > 0) entries.push(viewEntry('Show Hidden Nodes', 'showHiddenNodes'));
  if (hidden.count > 0) entries.push(viewEntry('Unhide All', 'unhideAll'));
  if (nodes.some((n) => n.focus)) entries.push(centerEntry('Center on Focus', 'focus'));
  entries.push(centerEntry('Center on Graph', 'graph'));
  return entries;
}

function centerEntry(label: string, on: CenterOn['on']): MenuEntry {
  return { kind: 'action', label, message: { type: 'center', on } };
}

function viewEntry(label: string, action: ViewAction): MenuEntry {
  return { kind: 'action', label, message: { type: 'view', action } };
}
