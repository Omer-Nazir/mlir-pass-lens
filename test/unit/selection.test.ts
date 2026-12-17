import { describe, expect, it } from 'vitest';
import type { Tint } from '../../src/core/nav/nodeTint';
import { clicked, neighbourhood } from '../../src/core/nav/selection';

const EDGES = [
  { source: 'a', target: 'b' },
  { source: 'b', target: 'c' },
  { source: 'c', target: 'd' },
  { source: 'x', target: 'b' },
];

const node = (id: string, tint: Tint) => ({
  id,
  focus: tint.role === 'focus',
  tint,
  traced: false,
  grouped: false,
  parent: undefined as string | undefined,
});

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
  it("colours a loop's start, step and end for the loop and for the variable they join into", () => {
    const edges = [
      { source: 'lb', target: 'loop', bound: { role: 'start' as const, variable: 'i' } },
      { source: 'init', target: 'loop' },
      { source: 'i', target: 'use' },
    ];
    const marked = (id: string) => {
      const { marks, edges: linked } = neighbourhood([], edges, { id, direct: false });
      return { marks: Object.fromEntries(marks), linked: [...linked] };
    };
    expect(marked('i')).toEqual({
      marks: {
        i: { role: 'selected' },
        lb: { role: 'producer', level: 1 },
        use: { role: 'consumer', level: 1 },
      },
      linked: [0, 2],
    });
    expect(marked('loop').linked).toEqual([0, 1]);
  });

  it('marks every producer, consumer and loop node of the selected focus at its level', () => {
    const { marks, edges, focus } = neighbourhood(NODES, EDGES, { id: 'c', direct: false });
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

  it('marks only the direct ones of the focus when asked to', () => {
    const { marks, focus } = neighbourhood(NODES, EDGES, { id: 'c', direct: true });
    expect(Object.fromEntries(marks)).toEqual({
      b: { role: 'producer', level: 1 },
      c: { role: 'selected' },
      d: { role: 'consumer', level: 1 },
    });
    expect(focus).toBeUndefined();
  });

  it('marks only what the edges of another selected node come from and go to, and names the focus', () => {
    const { marks, edges, focus } = neighbourhood(NODES, EDGES, { id: 'b', direct: false });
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
    const { marks } = neighbourhood(NODES, [...EDGES, { source: 'c', target: 'b' }], {
      id: 'b',
      direct: false,
    });
    expect(marks.get('c')).toEqual({ role: 'producer', level: 1 });
  });

  it('marks only the traced nodes while the focus is selected, and names them as the path', () => {
    const traced = NODES.map((n) => ({ ...n, traced: ['a', 'b', 'c'].includes(n.id) }));
    const { marks, path } = neighbourhood(traced, EDGES, { id: 'c', direct: false });
    expect([...marks.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(marks.get('a')).toEqual({ role: 'producer', level: 2 });
    expect([...path!].sort()).toEqual(['a', 'b', 'c']);
    // Another selection wins over the trace.
    expect(neighbourhood(traced, EDGES, { id: 'b', direct: false }).path).toBeUndefined();
    expect(neighbourhood(traced, EDGES, { id: 'c', direct: true }).path).toBeUndefined();
  });

  it("marks only the focus's group, and what is in its regions, while the focus is selected", () => {
    const grouped = NODES.map((n) => ({
      ...n,
      grouped: ['b', 'c'].includes(n.id),
      parent: n.id === 'x' ? 'b' : undefined,
    }));
    const all = { id: 'c', direct: false };
    const { marks, path } = neighbourhood(grouped, EDGES, all);
    expect([...marks.keys()].sort()).toEqual(['b', 'c', 'x']);
    // The rest is grey, not faded.
    expect(path).toBeUndefined();
    // A trace, or another selection, wins.
    const traced = grouped.map((n) => ({ ...n, traced: ['a', 'b', 'c'].includes(n.id) }));
    expect([...neighbourhood(traced, EDGES, all).marks.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(neighbourhood(grouped, EDGES, { id: 'c', direct: true }).marks.has('d')).toBe(true);
  });

  it('marks nothing without a selection', () => {
    expect(neighbourhood(NODES, EDGES, { id: undefined, direct: false }).marks.size).toBe(0);
  });
});

describe('clicked', () => {
  it('switches the selected focus between all and only the direct ones', () => {
    const all = { id: 'c', direct: false };
    const direct = clicked(all, 'c', 'c');
    expect(direct).toEqual({ id: 'c', direct: true });
    expect(clicked(direct, 'c', 'c')).toEqual(all);
  });

  it('selects another node, and then the focus with all again', () => {
    const other = clicked({ id: 'c', direct: true }, 'b', 'c');
    expect(other).toEqual({ id: 'b', direct: false });
    expect(clicked(other, 'b', 'c')).toEqual(other);
    expect(clicked(other, 'c', 'c')).toEqual({ id: 'c', direct: false });
  });

  it('selects the focus with all on a click on empty space', () => {
    expect(clicked({ id: 'c', direct: true }, undefined, 'c')).toEqual({ id: 'c', direct: false });
    expect(clicked({ id: 'b', direct: false }, undefined, undefined).id).toBeUndefined();
  });
});
