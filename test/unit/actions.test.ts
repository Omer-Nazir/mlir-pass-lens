import { describe, expect, it } from 'vitest';
import {
  collapseConsumers,
  collapseOperand,
  collapseProducers,
  expandConsumers,
  expandProducers,
  focusHere,
  focusOfTarget,
  resetView,
  targetAt,
} from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%a: f32, %b: f32) -> f32 {', // 0
  '  %0 = arith.addf %a, %a : f32', // 1
  '  %1 = arith.negf %b : f32', // 2
  '  %2 = arith.mulf %0, %1 : f32', // 3
  '  %3 = arith.subf %2, %0 : f32', // 4
  '  %4 = arith.addf %3, %3 : f32', // 5
  '  return %4 : f32', // 6
  '}', // 7
];
const graph = buildGraph(TEXT.join('\n'));
const at = (line: number, column: number) => targetAt(graph, line, column)!;
const visibleLines = (state: NavState) =>
  [...visibleNodes(graph, state).values()]
    .map((n) => (n.kind === 'op' ? n.op.startLine : n.value.span.line * 100))
    .sort((a, b) => a - b);
const start = (line: number) => initialState(graph, focusAt(graph, line, 2)!, 'gaps');

describe('navigation actions', () => {
  it('expands producers of an op one step at a time', () => {
    let state = start(4); // %3: shows %2, %0, %4
    expect(visibleLines(state)).toEqual([1, 3, 4, 5]);
    state = expandProducers(graph, state, at(3, 2)); // %2's producers: %0, %1
    expect(visibleLines(state)).toEqual([1, 2, 3, 4, 5]);
  });

  it('expands only the operand under the cursor', () => {
    const state = expandProducers(graph, start(5), at(4, 18)); // cursor on %2 in %3's operands
    expect(visibleLines(state)).toEqual([3, 4, 5, 6]);
    expect(visibleLines(collapseOperand(state, at(4, 18)))).toEqual([4, 5, 6]);
  });

  it('expands consumers of an op or of one result', () => {
    const state = expandConsumers(graph, start(2), at(3, 2)); // %1 shows %b and %2; %2's users add %3
    expect(visibleLines(start(2))).toEqual([0, 2, 3]);
    expect(visibleLines(state)).toEqual([0, 2, 3, 4]);
  });

  it('keeps what another expanded path still reaches when collapsing', () => {
    let state = start(4); // %3 reaches %0 directly and through %2
    state = expandProducers(graph, state, at(3, 2));
    expect(visibleLines(state)).toContain(1);
    state = collapseProducers(state, at(3, 2));
    expect(visibleLines(state)).toEqual([1, 3, 4, 5]); // %0 stays (direct producer of %3), %1 goes
    state = collapseConsumers(graph, state, at(4, 2));
    expect(visibleLines(state)).toEqual([1, 3, 4]);
  });

  it('keeps reachable expansion points on Focus Here and expands the new focus', () => {
    let state = start(4);
    state = expandProducers(graph, state, at(3, 2)); // point on %2
    state = focusHere(graph, state, focusOfTarget(graph, at(3, 2)));
    expect(state.focus.value!.name).toBe('%2');
    // %2 is expanded both ways now; the old %3 points are still reachable through %2's consumers.
    expect(visibleLines(state)).toEqual([1, 2, 3, 4, 5]);
    const far = focusHere(graph, state, focusOfTarget(graph, at(6, 2)));
    expect(visibleLines(far)).toEqual([5, 6]);
  });

  it('resets to the initial state of the current focus', () => {
    let state = start(4);
    state = expandProducers(graph, state, at(3, 2));
    state = { ...state, remaining: 'hidden' };
    const reset = resetView(graph, state);
    expect(visibleLines(reset)).toEqual(visibleLines(start(4)));
    expect(reset.remaining).toBe('hidden');
  });
});
