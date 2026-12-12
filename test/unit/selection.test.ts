import { describe, expect, it } from 'vitest';
import { neighbourhood } from '../../src/webview/selection';

const EDGES = [
  { source: 'a', target: 'b' },
  { source: 'b', target: 'c' },
  { source: 'c', target: 'd' },
  { source: 'x', target: 'b' },
];

describe('neighbourhood', () => {
  it('marks the selected node, what its edges come from and go to, and those edges', () => {
    const { marks, edges } = neighbourhood(EDGES, 'b');
    expect([...marks].sort()).toEqual([
      ['a', 'producer'],
      ['b', 'selected'],
      ['c', 'consumer'],
      ['x', 'producer'],
    ]);
    expect([...edges].sort()).toEqual([0, 1, 3]);
  });

  it('keeps a node on both sides a producer', () => {
    const { marks } = neighbourhood([...EDGES, { source: 'c', target: 'b' }], 'b');
    expect(marks.get('c')).toBe('producer');
  });

  it('marks nothing without a selection', () => {
    expect(neighbourhood(EDGES, undefined).marks.size).toBe(0);
  });
});
