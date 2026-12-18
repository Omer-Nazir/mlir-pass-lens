import { describe, expect, it } from 'vitest';
import { parseFromWebview } from '../../src/core/graph/graphMessages';
import type { GraphNode } from '../../src/core/graph/graphModel';
import { markedEntries, menuEntries, viewEntries } from '../../src/webview/nodeActions';

const NODE: GraphNode = {
  id: 'op:4',
  kind: 'op',
  label: '%4 = linalg.generic',
  ways: ['producers', 'consumers'],
  expanded: [],
  region: undefined,
  subRegions: [],
  focus: false,
  tint: { role: 'producer', level: 1 },
  loopLevels: undefined,
  traced: false,
  pinned: false,
  hidden: false,
  coFocus: false,
  tags: [],
  summary: '',
  types: [],
  line: 4,
  parent: undefined,
  box: undefined,
  section: undefined,
  sections: undefined,
  modifies: [],
  operandGroups: undefined,
  argumentGroup: undefined,
};

const labels = (node: GraphNode) => menuEntries(node, true).map((e) => e.label);

describe('node actions', () => {
  it('offers Focus Here, Show Only This Node, Trace to Focus and Hide on any node but the focus', () => {
    expect(labels(NODE)).toEqual([
      'Focus Here',
      'Show Only This Node',
      'Trace to Focus',
      'Hide',
      'Pin',
      'Add Tag…',
    ]);
    expect(menuEntries(NODE, true)[1]).toEqual({
      kind: 'action',
      label: 'Show Only This Node',
      message: { type: 'act', id: 'op:4', action: 'showOnlyThis' },
    });
    expect(menuEntries(NODE, true)[3]).toEqual({
      kind: 'action',
      label: 'Hide',
      message: { type: 'act', id: 'op:4', action: 'hide' },
    });
  });

  it('offers Unpin on a pinned node, the focus too', () => {
    expect(labels({ ...NODE, pinned: true })).toEqual([
      'Focus Here',
      'Show Only This Node',
      'Trace to Focus',
      'Hide',
      'Unpin',
      'Add Tag…',
    ]);
    expect(menuEntries({ ...NODE, pinned: true, focus: true, ways: [] }, true)[1]).toEqual({
      kind: 'action',
      label: 'Unpin',
      message: { type: 'act', id: 'op:4', action: 'unpin' },
    });
  });

  it('offers Add Tag on any node, and Edit Tags on a tagged one, for the extension to ask', () => {
    const tagged = { ...NODE, tags: ['check'] };
    expect(labels(tagged)).toEqual([
      'Focus Here',
      'Show Only This Node',
      'Trace to Focus',
      'Hide',
      'Pin',
      'Add Tag…',
      'Edit Tags…',
    ]);
    const messages = menuEntries(tagged, true)
      .slice(-2)
      .map((e) => e.kind === 'action' && e.message);
    expect(messages).toEqual([
      { type: 'act', id: 'op:4', action: 'addTag' },
      { type: 'act', id: 'op:4', action: 'editTags' },
    ]);
    for (const message of messages) expect(parseFromWebview(message)).toEqual(message);
  });

  it('offers to hide and pin several marked nodes, with how many each changes', () => {
    const on = (...nodes: Partial<GraphNode>[]) =>
      markedEntries(nodes.map((n, i) => ({ ...NODE, id: `op:${i}`, ...n })));
    const names = (...nodes: Partial<GraphNode>[]) => on(...nodes).map((e) => e.label);
    expect(names({}, {}, {})).toEqual(['Hide 3 Nodes', 'Pin 3 Nodes']);
    expect(names({ pinned: true }, { pinned: true })).toEqual(['Hide 2 Nodes', 'Unpin 2 Nodes']);
    // The focus can be pinned, not hidden.
    expect(names({ focus: true }, {})).toEqual(['Hide 1 Node', 'Pin 2 Nodes']);
    expect(names({ pinned: true }, {}, {})).toEqual([
      'Hide 3 Nodes',
      'Pin 2 Nodes',
      'Unpin 1 Node',
    ]);
    expect(on({ focus: true }, {}, {})[0]).toEqual({
      kind: 'action',
      label: 'Hide 2 Nodes',
      message: { type: 'actOnAll', ids: ['op:1', 'op:2'], action: 'hide' },
    });
  });

  it('offers what applies to the view on empty space', () => {
    const on = (...nodes: GraphNode[]) => viewEntries(nodes).map((e) => e.label);
    expect(on(NODE)).toEqual(['Show Whole Graph', 'Center on Graph']);
    expect(on(NODE, { ...NODE, focus: true })).toEqual([
      'Show Whole Graph',
      'Show Only Focus',
      'Show Only Producers and Consumers',
      'Unfocus',
      'Center on Focus',
      'Center on Graph',
    ]);
    expect(on({ ...NODE, pinned: true })).toEqual([
      'Show Whole Graph',
      'Unpin All',
      'Center on Graph',
    ]);
  });

  it('offers only Unhide on a hidden node the view shows', () => {
    expect(menuEntries({ ...NODE, hidden: true, pinned: true }, true)).toEqual([
      { kind: 'action', label: 'Unhide', message: { type: 'act', id: 'op:4', action: 'unhide' } },
    ]);
  });

  it('offers to show hidden nodes, put them away and unhide them all, when the view has some', () => {
    const on = (shown: boolean, count: number) =>
      viewEntries([NODE], undefined, { shown, count }).map((e) => e.label);
    expect(on(false, 0)).toEqual(['Show Whole Graph', 'Center on Graph']);
    expect(on(false, 2)).toEqual([
      'Show Whole Graph',
      'Show Hidden Nodes',
      'Unhide All',
      'Center on Graph',
    ]);
    expect(on(true, 2)).toEqual([
      'Show Whole Graph',
      'Hide Hidden Nodes',
      'Unhide All',
      'Center on Graph',
    ]);
    // Shown, it can always be put away again.
    expect(on(true, 0)).toEqual(['Show Whole Graph', 'Hide Hidden Nodes', 'Center on Graph']);
  });

  it('centers without a message to the view', () => {
    const entries = viewEntries([{ ...NODE, focus: true }]).slice(-2);
    expect(entries.map((e) => e.kind === 'action' && e.message)).toEqual([
      { type: 'center', on: 'focus' },
      { type: 'center', on: 'graph' },
    ]);
    // The page's own: the extension would ignore it.
    for (const e of entries)
      expect(e.kind === 'action' && parseFromWebview(e.message)).toBeUndefined();
  });

  it('offers to collapse and expand what is in a region op, on its node and in its box', () => {
    const every: GraphNode = {
      ...NODE,
      region: 'open',
      subRegions: ['expandAll', 'collapse', 'expand', 'collapseAll'],
    };
    const names = [
      'Collapse Sub-Regions',
      'Collapse All Sub-Regions',
      'Expand Sub-Regions',
      'Expand All Sub-Regions',
    ];
    expect(labels(every).slice(-4)).toEqual(names);
    const inBox = viewEntries([every], every.id);
    expect(inBox.map((e) => e.label)).toEqual([...names, 'Show Whole Graph', 'Center on Graph']);
    expect(inBox.slice(0, 4).map((e) => e.kind === 'action' && e.message)).toEqual(
      [
        'collapseSubRegions',
        'collapseAllSubRegions',
        'expandSubRegions',
        'expandAllSubRegions',
      ].map((action) => ({ type: 'act', id: every.id, action })),
    );
    const some: GraphNode = { ...every, subRegions: ['expandAll'] };
    expect(labels(some).slice(-1)).toEqual(['Expand All Sub-Regions']);
    expect(viewEntries([{ ...every, subRegions: [] }], every.id).map((e) => e.label)).toEqual([
      'Show Whole Graph',
      'Center on Graph',
    ]);
  });

  it('offers to collapse and expand the regions of the graph outside every box', () => {
    const on = (...nodes: Partial<GraphNode>[]) =>
      viewEntries(nodes.map((n) => ({ ...NODE, ...n })))
        .map((e) => e.label)
        .slice(0, -2);
    expect(on({ region: 'open' })).toEqual(['Collapse Regions', 'Collapse All Regions']);
    expect(on({ region: 'closed' })).toEqual(['Expand Regions', 'Expand All Regions']);
    // One level is the ops in no box.
    expect(
      on(
        { id: 'op:1', region: 'open', subRegions: ['expandAll'] },
        { parent: 'op:1', region: 'closed' },
      ),
    ).toEqual(['Collapse Regions', 'Collapse All Regions', 'Expand All Regions']);
    expect(on({ region: 'closed' }, { parent: 'op:4', region: 'open' })).toEqual([
      'Collapse All Regions',
      'Expand Regions',
      'Expand All Regions',
    ]);
  });

  it('offers no trace without a focus', () => {
    expect(menuEntries(NODE, false).map((e) => e.label)).toEqual([
      'Focus Here',
      'Show Only This Node',
      'Hide',
      'Pin',
      'Add Tag…',
    ]);
  });

  it('offers Clear Trace on a traced node, the focus too', () => {
    const traced = { ...NODE, traced: true };
    expect(labels(traced)).toEqual([
      'Focus Here',
      'Show Only This Node',
      'Trace to Focus',
      'Hide',
      'Pin',
      'Add Tag…',
      'Clear Trace',
    ]);
    expect(menuEntries(traced, true)[6]).toEqual({
      kind: 'action',
      label: 'Clear Trace',
      message: { type: 'act', id: 'op:4', action: 'clearTrace' },
    });
    expect(labels({ ...traced, focus: true })).toEqual([
      '▲ Levels',
      '▼ Levels',
      'Show Only This Node',
      'Pin',
      'Add Tag…',
      'Clear Trace',
      'Unfocus',
    ]);
  });

  it('offers levels each way the focus has', () => {
    const focus = { ...NODE, role: 'focus' as const, focus: true };
    expect(labels(focus)).toEqual([
      '▲ Levels',
      '▼ Levels',
      'Show Only This Node',
      'Pin',
      'Add Tag…',
      'Unfocus',
    ]);
    expect(labels({ ...focus, ways: ['consumers'] })).toEqual([
      '▼ Levels',
      'Show Only This Node',
      'Pin',
      'Add Tag…',
      'Unfocus',
    ]);
    const [up] = menuEntries(focus, true);
    expect(up?.kind === 'levels' && up.choices.map((c) => c.label)).toEqual([
      '1',
      '3',
      '5',
      'All',
      'Custom…',
    ]);
    expect(up?.kind === 'levels' && up.choices[3]?.message).toEqual({
      type: 'levels',
      id: 'op:4',
      way: 'producers',
      levels: 'all',
    });
  });

  it('offers to open a closed region and to close an opened one', () => {
    expect(labels({ ...NODE, region: 'closed' })).toContain('Open Region');
    expect(labels({ ...NODE, region: 'open' })).toContain('Close Region');
    expect(labels({ ...NODE, region: 'open' })).not.toContain('Open Region');
  });
});
