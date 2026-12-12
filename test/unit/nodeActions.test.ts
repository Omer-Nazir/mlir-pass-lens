import { describe, expect, it } from 'vitest';
import type { GraphNode } from '../../src/core/graph/graphModel';
import { badgeWay, menuEntries } from '../../src/webview/nodeActions';

const NODE: GraphNode = {
  id: 'op:4',
  kind: 'op',
  label: '%4 = linalg.generic',
  role: 'consumer',
  level: 2,
  steps: [],
  chainEnd: false,
  expanded: false,
  ways: ['producers', 'consumers'],
  region: undefined,
  focus: false,
  traced: false,
  summary: '',
  types: [],
  line: 4,
  parent: undefined,
};

const labels = (node: GraphNode) => menuEntries(node).map((e) => e.label);

describe('node actions', () => {
  it('lets a producer or consumer badge expand its way, except on a chain end', () => {
    expect(badgeWay(NODE)).toBe('consumers');
    expect(badgeWay({ ...NODE, role: 'producer' })).toBe('producers');
    expect(badgeWay({ ...NODE, chainEnd: true })).toBeUndefined();
    expect(badgeWay({ ...NODE, role: 'related' })).toBeUndefined();
    expect(badgeWay({ ...NODE, role: 'focus', focus: true })).toBeUndefined();
  });

  it('offers Focus Here, Trace to Focus and Hide on any node but the focus', () => {
    expect(labels(NODE)).toEqual(['Focus Here', 'Trace to Focus', 'Hide']);
    expect(menuEntries(NODE)[2]).toEqual({
      kind: 'action',
      label: 'Hide',
      message: { type: 'act', id: 'op:4', action: 'hide' },
    });
  });

  it('offers levels each way the focus has', () => {
    const focus = { ...NODE, role: 'focus' as const, focus: true };
    expect(labels(focus)).toEqual(['▲ Levels', '▼ Levels']);
    expect(labels({ ...focus, ways: ['consumers'] })).toEqual(['▼ Levels']);
    const [up] = menuEntries(focus);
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
