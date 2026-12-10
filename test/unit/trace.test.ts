import { describe, expect, it } from 'vitest';
import {
  clearTrace,
  focusHere,
  focusOfTarget,
  nextConnection,
  targetAt,
  traceQuestion,
  traceToFocus,
} from '../../src/core/nav/actions';
import { nodeLabel } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, traceOf, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @t(%a: f32) -> f32 {', // 0
  '  %c = arith.constant 1.0 : f32', // 1
  '  %0 = arith.addf %a, %c : f32', // 2
  '  %1 = arith.mulf %0, %0 : f32', // 3
  '  %2 = arith.negf %0 : f32', // 4
  '  %3 = arith.addf %1, %2 : f32', // 5
  '  %4 = arith.subf %1, %c : f32', // 6
  '  %5 = arith.divf %2, %c : f32', // 7
  '  %6 = arith.addf %4, %5 : f32', // 8
  '  return %6 : f32', // 9
  '}', // 10
  'func.func @other() -> f32 {', // 11
  '  %x = arith.constant 2.0 : f32', // 12
  '  return %x : f32', // 13
  '}', // 14
];
const graph = buildGraph(TEXT.join('\n'));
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
    const state = traceToFocus(graph, start(5), node(2)) as NavState; // focus %3, trace %0
    expect(state.trace?.kind).toBe('directed');
    expect(lines(state)).toEqual([2, 3, 4, 5]);
    expect(chain(state)).toMatch(/^%3 ◀ %[12] ◀ %0$/);
    expect(traceOf(graph, state)!.more).toBe(1);
  });

  it('works downstream too and makes the traced ops visible', () => {
    const state = traceToFocus(graph, start(2), node(8)) as NavState; // focus %0, trace %6
    expect(lines(state)).toEqual([2, 3, 4, 6, 7, 8]);
    const visible = [...visibleNodes(graph, state).values()].filter((n) => n.kind === 'op');
    expect(visible.map((n) => (n.kind === 'op' ? n.op.startLine : 0))).toContain(8);
  });
});

describe('common source and meeting point', () => {
  it('asks when there is no directed connection', () => {
    expect(traceToFocus(graph, start(6), node(7))).toBe('ask');
  });

  it('finds the nearest common source, skipping constants and function arguments by default', () => {
    const skipped = traceQuestion(graph, start(6), node(7), 'source', true)!;
    expect(chain(skipped)).toBe('%4 ◀ %1 ◀ %0 ▶ %2 ▶ %5');
    const all = traceQuestion(graph, start(6), node(7), 'source', false)!;
    expect(chain(all)).toBe('%4 ◀ %c ▶ %5');
    expect(traceOf(graph, all)!.candidates).toBe(3);
  });

  it('finds meeting points in order of distance and cycles through them', () => {
    const first = traceQuestion(graph, start(3), node(4), 'meeting', true)!; // %1 and %2
    expect(chain(first)).toBe('%1 ▶ %3 ◀ %2');
    const second = nextConnection(graph, first)!;
    expect(chain(second)).toMatch(/^%1 ▶ %4 ▶ %6 ◀ %5 ◀ %2$/);
    // The third is `return` (through %6); then it wraps around.
    const third = nextConnection(graph, second)!;
    expect(traceOf(graph, third)!.candidates).toBe(3);
    expect(nextConnection(graph, third)!.trace!.candidate).toBe(0);
  });

  it('reports no connection', () => {
    expect(traceToFocus(graph, start(12), node(5))).toBe('ask');
    expect(traceQuestion(graph, start(12), node(5), 'source', false)).toBeUndefined();
    expect(traceQuestion(graph, start(12), node(5), 'meeting', false)).toBeUndefined();
  });
});

describe('trace and other actions', () => {
  it('is cleared by Clear Trace and Focus Here', () => {
    const traced = traceToFocus(graph, start(5), node(2)) as NavState;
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
    const state = traceToFocus(graph, start(8), node(2)) as NavState; // focus %6, trace %0
    const { lines, rendered } = layoutView(graph, state);
    const styles = lineStyles(graph, state, lines, rendered);
    const traced = [...styles.traceLines]
      .map((d) => rendered.lines[d])
      .map((l) => (l?.kind === 'source' ? l.source : -1));
    expect(traced.sort((a, b) => a - b)).toEqual([2, 3, 4, 6, 7, 8]);
  });
});
