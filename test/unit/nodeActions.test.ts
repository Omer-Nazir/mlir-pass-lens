import { describe, expect, it } from 'vitest';
import type { GraphNode } from '../../src/core/graph/graphModel';
import { menuEntries } from '../../src/webview/nodeActions';

const NODE: GraphNode = {
  id: 'op:4',
  kind: 'op',
  label: '%4 = linalg.generic',
  ways: ['producers', 'consumers'],
  expanded: [],
  region: undefined,
  focus: false,
  tint: { role: 'producer', level: 1 },
  loopLevels: undefined,
  traced: false,
  summary: '',
  types: [],
  line: 4,
  parent: undefined,
  section: undefined,
  sections: undefined,
};

const labels = (node: GraphNode) => menuEntries(node, true).map((e) => e.label);

describe('node actions', () => {
  it('offers Focus Here, Trace to Focus and Hide on any node but the focus', () => {
    expect(labels(NODE)).toEqual(['Focus Here', 'Trace to Focus', 'Hide']);
    expect(menuEntries(NODE, true)[2]).toEqual({
      kind: 'action',
      label: 'Hide',
      message: { type: 'act', id: 'op:4', action: 'hide' },
    });
  });

  it('offers no trace without a focus', () => {
    expect(menuEntries(NODE, false).map((e) => e.label)).toEqual(['Focus Here', 'Hide']);
  });

  it('offers Clear Trace on a traced node, the focus too', () => {
    const traced = { ...NODE, traced: true };
    expect(labels(traced)).toEqual(['Focus Here', 'Trace to Focus', 'Hide', 'Clear Trace']);
    expect(menuEntries(traced, true)[3]).toEqual({
      kind: 'action',
      label: 'Clear Trace',
      message: { type: 'act', id: 'op:4', action: 'clearTrace' },
    });
    expect(labels({ ...traced, focus: true })).toEqual(['▲ Levels', '▼ Levels', 'Clear Trace']);
  });

  it('offers levels each way the focus has', () => {
    const focus = { ...NODE, role: 'focus' as const, focus: true };
    expect(labels(focus)).toEqual(['▲ Levels', '▼ Levels']);
    expect(labels({ ...focus, ways: ['consumers'] })).toEqual(['▼ Levels']);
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
