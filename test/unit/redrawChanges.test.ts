import { describe, expect, it } from 'vitest';
import type { Box, Layout, PlacedEdge } from '../../src/webview/layout';
import { changes } from '../../src/webview/redrawChanges';

const box = (x: number, y: number): Box => ({ x, y, width: 10, height: 10 });
const edge = (source: string, target: string): PlacedEdge => ({
  source,
  target,
  kind: 'use',
  value: '%0',
  operand: undefined,
  bound: undefined,
  as: undefined,
  section: undefined,
  loop: undefined,
  points: [],
  branch: 0,
  open: false,
  leaves: undefined,
});
const layout = (boxes: Record<string, Box>, edges: PlacedEdge[] = []): Layout => ({
  width: 100,
  height: 100,
  boxes: new Map(Object.entries(boxes)),
  regions: new Set(),
  edges,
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
const still = { x: 0, y: 0, scale: 1 };

describe('changes', () => {
  it('finds no move when the view makes up for the new layout', () => {
    const before = layout({ a: box(0, 0), b: box(0, 50) });
    // Everything shifted 20 down, and the view 20 up: nothing moved on screen.
    const after = layout({ a: box(0, 20), b: box(0, 70), c: box(0, 120) });
    const change = changes(before, still, after, { x: 0, y: -20, scale: 1 });
    expect([...change.moved.keys()]).toEqual([]);
    expect([...change.added]).toEqual(['c']);
  });

  it('starts a moved node from its old place on screen, in the new coordinates', () => {
    const before = layout({ a: box(0, 0), b: box(40, 50) });
    const after = layout({ a: box(0, 0), b: box(10, 50) });
    const change = changes(before, { x: 5, y: 5, scale: 2 }, after, { x: 5, y: 5, scale: 2 });
    expect(change.moved.get('b')).toEqual({ x: 40, y: 50 });
    expect(change.moved.has('a')).toBe(false);
  });

  it('maps through a change of scale', () => {
    const before = layout({ a: box(10, 10) });
    const after = layout({ a: box(10, 10) });
    // Screen 30,30 before; at scale 1 with no pan that is 30,30 in the new drawing.
    const change = changes(before, { x: 10, y: 10, scale: 2 }, after, still);
    expect(change.moved.get('a')).toEqual({ x: 30, y: 30 });
  });

  it('marks edges the old drawing did not have', () => {
    const before = layout({ a: box(0, 0), b: box(0, 50) }, [edge('a', 'b')]);
    const after = layout({ a: box(0, 0), b: box(0, 50), c: box(0, 90) }, [
      edge('a', 'b'),
      edge('b', 'c'),
    ]);
    expect([...changes(before, still, after, still).addedEdges]).toEqual([1]);
  });
});
