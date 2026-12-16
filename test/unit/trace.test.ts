import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clearTrace,
  focusHere,
  focusOfTarget,
  nextConnection,
  targetAt,
  traceOptions,
} from '../../src/core/nav/actions';
import { type Node, nodeKey, nodeLabel, nodeOfValue } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, traceOf, visibleNodes } from '../../src/core/nav/navState';
import { computeTrace } from '../../src/core/nav/trace';
import { buildGraph } from '../../src/core/ssa/graph';
import { FIXTURES } from './fixture';

// The function @t of the fixture, plus an unrelated function for no-connection cases.
const TEXT = [
  ...readFileSync(join(FIXTURES, 'nav/trace.mlir'), 'utf8').trimEnd().split('\n'),
  'func.func @other() -> f32 {', // 11
  '  %x = arith.constant 2.0 : f32', // 12
  '  return %x : f32', // 13
  '}', // 14
];
const graph = buildGraph(TEXT.join('\n'));
const outcome = (state: NavState, target: Node) => traceOptions(graph, state, target, true).kind;
const directedTrace = (state: NavState, target: Node): NavState => {
  const found = traceOptions(graph, state, target, true);
  if (found.kind !== 'directed') throw new Error(`expected a directed trace, got ${found.kind}`);
  return found.state;
};
const question = (state: NavState, target: Node, kind: 'source' | 'meeting', skip: boolean) => {
  const found = traceOptions(graph, state, target, skip);
  return found.kind === 'ask' ? found.options.find((o) => o.question === kind)?.state : undefined;
};
const start = (line: number) => initialState(graph, focusAt(graph, line, 2)!);
const node = (line: number) => targetAt(graph, line, 2)!.node;
const chain = (state: NavState) => {
  const trace = traceOf(graph, state)!;
  return trace.chain
    .map(
      (s) =>
        `${s.direction === 'producer' ? '◀ ' : s.direction === 'consumer' ? '▶ ' : ''}${nodeLabel(graph, s.node)}`,
    )
    .join(' ');
};
const lines = (state: NavState) =>
  [...traceOf(graph, state)!.nodes.values()]
    .map((n) => (n.kind === 'op' ? n.op.startLine : -1))
    .sort((a, b) => a - b);

describe('directed trace', () => {
  it('shows every op on every path, with one shortest chain', () => {
    const state = directedTrace(start(5), node(2)); // focus %3, trace %0
    expect(state.trace?.kind).toBe('directed');
    expect(lines(state)).toEqual([2, 3, 4, 5]);
    expect(chain(state)).toMatch(/^%3 ◀ %[12] ◀ %0$/);
    expect(traceOf(graph, state)!.more).toBe(1);
  });

  it('works downstream too and makes the traced ops visible', () => {
    const state = directedTrace(start(2), node(8)); // focus %0, trace %6
    expect(lines(state)).toEqual([2, 3, 4, 6, 7, 8]);
    const visible = [...visibleNodes(graph, state).values()].filter((n) => n.kind === 'op');
    expect(visible.map((n) => (n.kind === 'op' ? n.op.startLine : 0))).toContain(8);
  });
});

describe('directed trace across a region', () => {
  const loop = buildGraph(readFileSync(join(FIXTURES, 'nav/loop.mlir'), 'utf8'));
  const named = (name: string) => nodeOfValue(loop.values.find((v) => v.name === name)!);
  const trace = (focus: Node, target: Node) => {
    const found = traceOptions(
      loop,
      initialState(loop, { node: focus, value: undefined }),
      target,
      true,
    );
    if (found.kind !== 'directed') throw new Error(`expected a directed trace, got ${found.kind}`);
    return traceOf(loop, found.state)!;
  };
  const steps = (focus: Node, target: Node) =>
    trace(focus, target).chain.map((s) => [s.direction, nodeLabel(loop, s.node)]);
  const traced = (focus: Node, target: Node) =>
    [...trace(focus, target).nodes.values()].map((n) => nodeLabel(loop, n)).sort();

  it('connects an inner loop and the loop around it, whichever is the focus', () => {
    const outer = named('%r#0');
    const inner = named('%in');
    expect(steps(inner, outer)).toEqual([
      [undefined, '%in'],
      ['consumer', '%next'],
      ['consumer', 'scf.yield'],
      ['consumer', '%r#0'],
    ]);
    expect(steps(outer, inner)).toEqual([
      [undefined, '%r#0'],
      ['producer', 'scf.yield'],
      ['producer', '%next'],
      ['producer', '%in'],
    ]);
    expect(traced(outer, inner)).toEqual(traced(inner, outer));
    expect(traced(outer, inner)).toEqual(
      expect.arrayContaining(['%in', '%next', 'scf.yield', '%r#0']),
    );
  });

  it('connects a loop argument and its initial value, whichever is the focus', () => {
    expect(steps(named('%acc'), named('%init'))).toEqual([
      [undefined, '%acc'],
      ['producer', '%init'],
    ]);
    expect(steps(named('%init'), named('%acc'))).toEqual([
      [undefined, '%init'],
      ['consumer', '%acc'],
    ]);
  });

  it.each(['loop', 'memory', 'trace', 'generic'])(
    'finds a path from both ends or neither, with its chain on the trace (%s.mlir)',
    (name) => {
      const g = buildGraph(readFileSync(join(FIXTURES, `nav/${name}.mlir`), 'utf8'));
      const nodes = new Map<string, Node>();
      for (const op of g.structure.ops) nodes.set(`op:${op.id}`, { kind: 'op', op });
      for (const value of g.values) nodes.set(nodeKey(nodeOfValue(value)), nodeOfValue(value));
      for (const focus of nodes.values()) {
        for (const target of nodes.values()) {
          if (focus === target) continue;
          const found = computeTrace(g, focus, { kind: 'directed', target });
          const back = computeTrace(g, target, { kind: 'directed', target: focus });
          expect(found === undefined).toBe(back === undefined);
          if (!found) continue;
          const ends = [found.chain[0]!, found.chain[found.chain.length - 1]!];
          expect(ends.map((s) => nodeKey(s.node))).toEqual([nodeKey(focus), nodeKey(target)]);
          for (const step of found.chain) expect(found.nodes.has(nodeKey(step.node))).toBe(true);
          expect(found.more).toBe(found.nodes.size - found.chain.length);
        }
      }
    },
  );
});

describe('common source and meeting point', () => {
  it('asks when there is no directed connection', () => {
    expect(outcome(start(6), node(7))).toBe('ask');
  });

  it('finds the nearest common source, skipping constants and function arguments by default', () => {
    const skipped = question(start(6), node(7), 'source', true)!;
    expect(chain(skipped)).toBe('%4 ◀ %1 ◀ %0 ▶ %2 ▶ %5');
    const all = question(start(6), node(7), 'source', false)!;
    expect(chain(all)).toBe('%4 ◀ %c ▶ %5');
    expect(traceOf(graph, all)!.candidates).toHaveLength(3);
  });

  it('finds meeting points in order of distance and cycles through them', () => {
    const first = question(start(3), node(4), 'meeting', true)!; // %1 and %2
    expect(chain(first)).toBe('%1 ▶ %3 ◀ %2');
    const second = nextConnection(graph, first)!;
    expect(chain(second)).toMatch(/^%1 ▶ %4 ▶ %6 ◀ %5 ◀ %2$/);
    // The third is `return` (through %6); then it wraps around.
    const third = nextConnection(graph, second)!;
    expect(traceOf(graph, third)!.candidates).toHaveLength(3);
    expect(chain(nextConnection(graph, third)!)).toBe(chain(first));
  });

  it('reports no connection', () => {
    expect(outcome(start(12), node(5))).toBe('none');
    expect(outcome(start(5), node(5))).toBe('none'); // the focus itself
    expect(question(start(12), node(5), 'source', false)).toBeUndefined();
    expect(question(start(12), node(5), 'meeting', false)).toBeUndefined();
  });
});

describe('trace and other actions', () => {
  it('is cleared by Clear Trace and Focus Here', () => {
    const traced = directedTrace(start(5), node(2));
    expect(clearTrace(traced).trace).toBeUndefined();
    expect(
      focusHere(graph, traced, focusOfTarget(graph, targetAt(graph, 3, 2)!)).trace,
    ).toBeUndefined();
  });
});

describe('trace display', () => {
  it('marks the lines of traced ops', async () => {
    const { layoutView } = await import('../../src/core/nav/viewLines');
    const { lineStyles } = await import('../../src/core/nav/lineStyles');
    const state = directedTrace(start(8), node(2)); // focus %6, trace %0
    const { lines, rendered } = layoutView(graph, state);
    const styles = lineStyles(graph, state, lines, rendered);
    const traced = [...styles.traceLines]
      .map((d) => rendered.lines[d])
      .map((l) => (l?.kind === 'source' ? l.source : -1));
    expect(traced.sort((a, b) => a - b)).toEqual([2, 3, 4, 6, 7, 8]);
  });
});

describe('trace with expansion and rebuilds', () => {
  it('lets expansion points on traced ops take effect', async () => {
    const { expandConsumers } = await import('../../src/core/nav/actions');
    const traced = directedTrace(start(5), node(2)); // focus %3, trace %0
    const before = visibleNodes(graph, traced).size;
    const expanded = expandConsumers(graph, traced, targetAt(graph, 4, 2)!); // %2's consumers include %5
    expect(visibleNodes(graph, expanded).size).toBeGreaterThan(before);
  });

  it('keeps the picked candidate across a rebuild and drops a trace that no longer connects', async () => {
    const { rebaseState } = await import('../../src/core/nav/rebase');
    const picked = nextConnection(graph, question(start(3), node(4), 'meeting', true)!)!; // %1/%2 → second join
    const moved = buildGraph(['// note', ...TEXT].join('\n'));
    const rebased = rebaseState(graph, moved, picked)!;
    expect(rebased.trace?.kind).toBe('meeting');
    expect(
      rebased.trace && rebased.trace.kind !== 'directed' && rebased.trace.pick.kind === 'op'
        ? rebased.trace.pick.op.startLine
        : -1,
    ).toBe(9); // the second join, %6, moved down one line

    const cut = buildGraph(
      TEXT.filter((l) => !l.includes('%3 = ') && !l.includes('%4 = ')).join('\n'),
    );
    const meeting = question(start(3), node(4), 'meeting', true)!; // picks %3
    expect(rebaseState(graph, cut, meeting)?.trace).toBeUndefined();
  });
});

describe('reached path through a trace', () => {
  it('credits the traced op, not the focus, for what it reaches', async () => {
    const { expandConsumers } = await import('../../src/core/nav/actions');
    const { reachedPath } = await import('../../src/core/nav/navState');
    // Focus %6, trace %0: %1 is visible only as part of the trace.
    const traced = directedTrace(start(8), node(2));
    const expanded = expandConsumers(graph, traced, targetAt(graph, 3, 2)!); // %1's consumers add %3
    const path = reachedPath(graph, expanded, node(5)); // %3
    expect(path.map((s) => s.direction)).toEqual(['trace', 'consumer']);
    expect(nodeLabel(graph, path[0]!.node)).toBe('%1');
  });
});
