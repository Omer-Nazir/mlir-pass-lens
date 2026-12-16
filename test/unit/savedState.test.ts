import { describe, expect, it } from 'vitest';
import {
  collapseOperand,
  expandProducers,
  focusHere,
  focusOfTarget,
  hideNode,
  openRegion,
  targetAt,
  traceOptions,
} from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, sameState, traceOf } from '../../src/core/nav/navState';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';

const CHAIN = [
  'func.func @f(%arg0: f32) -> f32 {', // 0
  '  %0 = arith.addf %arg0, %arg0 : f32', // 1
  '  %1 = arith.mulf %0, %0 : f32', // 2
  '  %2 = arith.subf %1, %0 : f32', // 3
  '  %3 = arith.negf %2 : f32', // 4
  '  return %3 : f32', // 5
  '}', // 6
];

const LOOP = [
  'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %s: index) -> f32 {', // 0
  '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
  '    %m = arith.mulf %acc, %x : f32', // 2
  '    scf.yield %m : f32', // 3
  '  }', // 4
  '  %out = arith.negf %r : f32', // 5
  '  return %out : f32', // 6
  '}', // 7
];

const graphOf = (lines: string[]) => buildGraph(lines.join('\n'));
const stateAt = (graph: SsaGraph, line: number, column = 2) =>
  initialState(graph, focusAt(graph, line, column));

/** Saved, stored as JSON, and loaded on a graph of its own, as after a window reload. */
function reloaded(graph: SsaGraph, state: NavState, lines: string[]) {
  const json = JSON.stringify(saveState(graph, state));
  const to = graphOf(lines);
  return { json, to, state: loadState(to, JSON.parse(json)) };
}

function expectKept(graph: SsaGraph, state: NavState, lines: string[]): void {
  const after = reloaded(graph, state, lines);
  expect(after.state).toBeDefined();
  // Saving it again gives the same; so does the same state compared on one graph.
  expect(JSON.stringify(saveState(after.to, after.state!))).toBe(after.json);
  expect(sameState(loadState(graph, JSON.parse(after.json))!, state)).toBe(true);
}

describe('saved view state', () => {
  it('keeps the focus, expansions by operand, hidden nodes and earlier foci', () => {
    const graph = graphOf(CHAIN);
    let state = stateAt(graph, 3); // %2 = arith.subf %1, %0
    state = expandProducers(graph, state, targetAt(graph, 2, 2)!);
    state = collapseOperand(graph, state, targetAt(graph, 3, CHAIN[3]!.indexOf('%0'))!);
    expectKept(graph, state, CHAIN);
    expectKept(graph, hideNode(graph, state, targetAt(graph, 4, 2)!), CHAIN);
    const moved = focusHere(graph, state, focusOfTarget(graph, targetAt(graph, 2, 2)!));
    expectKept(graph, moved, CHAIN);
  });

  it('keeps a block argument in focus and an opened region', () => {
    const graph = graphOf(LOOP);
    expectKept(graph, stateAt(graph, 1, LOOP[1]!.indexOf('%acc')), LOOP);
    const state = openRegion(graph, stateAt(graph, 5), targetAt(graph, 1, 2)!);
    expect(state.opened.size).toBe(1);
    expectKept(graph, state, LOOP);
  });

  it('keeps a trace', () => {
    const graph = graphOf(CHAIN);
    const found = traceOptions(graph, stateAt(graph, 4), targetAt(graph, 1, 2)!.node, true);
    if (found.kind !== 'directed') throw new Error(found.kind);
    expectKept(graph, found.state, CHAIN);
    const after = reloaded(graph, found.state, CHAIN);
    expect(traceOf(after.to, after.state!)?.nodes.size).toBeGreaterThan(2);
  });

  it('keeps a view with no focus', () => {
    const graph = graphOf(CHAIN);
    expectKept(graph, initialState(graph, undefined), CHAIN);
  });

  it('drops what a changed file no longer has, and the state with its focus', () => {
    const graph = graphOf(CHAIN);
    const state = hideNode(graph, stateAt(graph, 3), targetAt(graph, 4, 2)!);
    const without = (op: string) => CHAIN.filter((l) => !l.includes(op));
    const kept = reloaded(graph, state, without('arith.negf')).state;
    expect(kept?.focus?.value?.name).toBe('%2');
    expect(kept?.hidden.size).toBe(0);
    expect(reloaded(graph, state, without('arith.subf')).state).toBeUndefined();
  });

  it('ignores anything that is not a saved state', () => {
    const graph = graphOf(CHAIN);
    expect(loadState(graph, undefined)).toBeUndefined();
    expect(loadState(graph, { focus: 3 })).toBeUndefined();
    const odd = loadState(graph, { points: [1, { kind: 'x', key: 'y' }], hidden: 'no' });
    expect(odd?.points.size).toBe(0);
    expect(odd?.hidden.size).toBe(0);
  });
});
