import { describe, expect, it } from 'vitest';
import type { Box, Layout } from '../../src/webview/layout';
import { inRegionOf, regionAt } from '../../src/webview/regionAt';

const layout = (boxes: Record<string, Box>, regions: string[]): Layout => ({
  width: 500,
  height: 500,
  boxes: new Map(Object.entries(boxes)),
  regions: new Set(regions),
  edges: [],
  strips: new Map(),
  sections: new Map(),
  trunks: [],
  bounds: [],
  joins: [],
  detours: [],
  dots: [],
  labels: [],
  cells: new Map(),
  forks: [],
});

const nested = layout(
  {
    outer: { x: 0, y: 0, width: 300, height: 300 },
    inner: { x: 50, y: 50, width: 100, height: 100 },
    op: { x: 60, y: 60, width: 40, height: 20 },
  },
  ['outer', 'inner'],
);

describe('regionAt', () => {
  it('finds the innermost open box around a point', () => {
    expect(regionAt(nested, { x: 70, y: 70 })).toBe('inner');
    expect(regionAt(nested, { x: 250, y: 250 })).toBe('outer');
  });

  it('finds nothing outside every box, and never a plain node', () => {
    expect(regionAt(nested, { x: 400, y: 10 })).toBeUndefined();
    expect(
      regionAt(layout({ op: { x: 0, y: 0, width: 40, height: 20 } }, []), { x: 5, y: 5 }),
    ).toBeUndefined();
  });
});

describe('inRegionOf', () => {
  it('holds in the open box of an op, also in one nested in it', () => {
    expect(inRegionOf(nested, 'outer', { x: 250, y: 250 })).toBe(true);
    expect(inRegionOf(nested, 'outer', { x: 140, y: 140 })).toBe(true);
    expect(inRegionOf(nested, 'inner', { x: 140, y: 140 })).toBe(true);
  });

  it('does not hold outside it, for a plain node, or for a node not drawn', () => {
    expect(inRegionOf(nested, 'inner', { x: 250, y: 250 })).toBe(false);
    expect(inRegionOf(nested, 'outer', { x: 400, y: 10 })).toBe(false);
    expect(inRegionOf(nested, 'op', { x: 70, y: 70 })).toBe(false);
    expect(inRegionOf(nested, 'gone', { x: 70, y: 70 })).toBe(false);
  });
});
