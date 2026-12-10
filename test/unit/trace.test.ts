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
import { type Node, nodeLabel } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, traceOf, visibleNodes } from '../../src/core/nav/navState';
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
const start = (line: number) => initialState(graph, focusAt(graph, line, 2)!, 'gaps');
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
  it('outlines the lines of traced ops', async () => {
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
