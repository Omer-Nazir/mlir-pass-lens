import { describe, expect, it } from 'vitest';
import type { Tint } from '../../src/core/nav/nodeTint';
import { graphModel } from '../../src/core/graph/graphModel';
import { focusOfTarget, openRegion, wholeGraph } from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { initialState } from '../../src/core/nav/navState';
import { isProbe, neighbourhood, probed } from '../../src/core/nav/selection';
import { buildGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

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
  coFocus: false,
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

  it('marks what feeds an open region also where it is drawn only to what uses it inside', () => {
    const drawn = [{ source: 'a', target: 'inner' }, ...EDGES.slice(1)];
    const { marks, edges } = neighbourhood(NODES, EDGES, { id: 'b', direct: false }, drawn);
    expect([...marks.keys()].sort()).toEqual(['a', 'b', 'c', 'x']);
    expect([...edges].sort()).toEqual([1, 3]);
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

  it("marks only the focus's co-focus, and what is in its regions, while the focus is selected", () => {
    const coFocus = NODES.map((n) => ({
      ...n,
      coFocus: ['b', 'c'].includes(n.id),
      parent: n.id === 'x' ? 'b' : undefined,
    }));
    const all = { id: 'c', direct: false };
    const { marks, path } = neighbourhood(coFocus, EDGES, all);
    expect([...marks.keys()].sort()).toEqual(['b', 'c', 'x']);
    // The rest is grey, not faded.
    expect(path).toBeUndefined();
    // A trace, or another selection, wins.
    const traced = coFocus.map((n) => ({ ...n, traced: ['a', 'b', 'c'].includes(n.id) }));
    expect([...neighbourhood(traced, EDGES, all).marks.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(neighbourhood(coFocus, EDGES, { id: 'c', direct: true }).marks.has('d')).toBe(true);
  });

  it('marks nothing without a selection', () => {
    expect(neighbourhood(NODES, EDGES, { id: undefined, direct: false }).marks.size).toBe(0);
  });
});

describe('probed', () => {
  const all = { id: 'c', direct: false };

  it('switches the focus between only its direct ones and all', () => {
    const direct = probed(all, 'c', 'c');
    expect(direct).toEqual({ id: 'c', direct: true });
    expect(probed(direct, 'c', 'c')).toEqual(all);
    // From another probed node too.
    expect(probed({ id: 'b', direct: false }, 'c', 'c')).toEqual(direct);
  });

  it('probes another node, and keeps it probed when asked again', () => {
    const other = probed({ id: 'c', direct: true }, 'b', 'c');
    expect(other).toEqual({ id: 'b', direct: false });
    expect(probed(other, 'b', 'c')).toEqual(other);
    expect(probed({ id: undefined, direct: false }, 'b', undefined)).toEqual(other);
  });

  it('is a probe unless the colours are the focus’s own', () => {
    expect(isProbe(all, 'c')).toBe(false);
    expect(isProbe({ id: undefined, direct: false }, undefined)).toBe(false);
    expect(isProbe({ id: 'c', direct: true }, 'c')).toBe(true);
    expect(isProbe({ id: 'b', direct: false }, 'c')).toBe(true);
    expect(isProbe({ id: 'b', direct: false }, undefined)).toBe(true);
  });

  it('colours what feeds a loop and what it feeds, with the focus outlined', () => {
    const graph = buildGraph(fixtureBytes('nav/loop.mlir').toString());
    const node = (name: string): Node => ({
      kind: 'op',
      op: graph.structure.ops.find((o) => graph.info[o.id]!.results.some((r) => r.name === name))!,
    });
    const out = node('%out');
    const target = (n: Node) => ({ node: n, value: undefined, operand: undefined });
    const whole = wholeGraph(graph, initialState(graph, focusOfTarget(graph, target(out))));
    const { nodes, edges } = graphModel(graph, openRegion(graph, whole, target(node('%r#0'))));
    const focus = nodeKey(out);
    const probe = probed({ id: focus, direct: false }, nodeKey(node('%r#0')), focus);
    const hood = neighbourhood(nodes, edges, probe);
    const roleOf = (name: string) => hood.marks.get(nodeKey(node(name)))?.role;
    expect(['%r#0', '%zero', '%out', '%res'].map(roleOf)).toEqual([
      'selected',
      'producer',
      'consumer',
      undefined,
    ]);
    expect(hood.focus).toBe(focus);
  });
});
