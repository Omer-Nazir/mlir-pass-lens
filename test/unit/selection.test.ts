import { describe, expect, it } from 'vitest';
import type { Tint } from '../../src/core/nav/nodeTint';
import { neighbourhood } from '../../src/webview/selection';

const EDGES = [
  { source: 'a', target: 'b' },
  { source: 'b', target: 'c' },
  { source: 'c', target: 'd' },
  { source: 'x', target: 'b' },
];

const node = (id: string, tint: Tint) => ({ id, focus: tint.role === 'focus', tint });

/** The focus is `c`: its producers and their levels, its consumer, and what it has no data flow with. */
const NODES = [
  node('a', { role: 'producer', level: 2 }),
  node('b', { role: 'producer', level: 1 }),
  node('c', { role: 'focus', level: undefined }),
  node('d', { role: 'consumer', level: 1 }),
  node('x', { role: 'loop', level: 2, steps: [1] }),
  node('y', { role: 'related', level: undefined }),
  node('z', { role: 'plain', level: undefined }),
];

describe('neighbourhood', () => {
  it('marks every producer, consumer and loop node of the selected focus at its level', () => {
    const { marks, edges, focus } = neighbourhood(NODES, EDGES, 'c');
    expect(Object.fromEntries(marks)).toEqual({
      a: { role: 'producer', level: 2 },
      b: { role: 'producer', level: 1 },
      c: { role: 'selected' },
      d: { role: 'consumer', level: 1 },
      x: { role: 'loop', level: 2, steps: [1] },
    });
    // The edges are still only the focus's own.
    expect([...edges].sort()).toEqual([1, 2]);
    expect(focus).toBeUndefined();
  });

  it('marks only what the edges of another selected node come from and go to, and names the focus', () => {
    const { marks, edges, focus } = neighbourhood(NODES, EDGES, 'b');
    expect(Object.fromEntries(marks)).toEqual({
      a: { role: 'producer', level: 1 },
      b: { role: 'selected' },
      c: { role: 'consumer', level: 1 },
      x: { role: 'producer', level: 1 },
    });
    expect([...edges].sort()).toEqual([0, 1, 3]);
    expect(focus).toBe('c');
  });

  it('keeps a node on both sides of a selected node a producer', () => {
    const { marks } = neighbourhood(NODES, [...EDGES, { source: 'c', target: 'b' }], 'b');
    expect(marks.get('c')).toEqual({ role: 'producer', level: 1 });
  });

  it('marks nothing without a selection', () => {
    expect(neighbourhood(NODES, EDGES, undefined).marks.size).toBe(0);
  });
});
