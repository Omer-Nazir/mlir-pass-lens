import { describe, expect, it } from 'vitest';
import { expandConsumers, targetAt } from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { viewLines } from '../../src/core/nav/viewLines';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%init: f32, %x: f32, %n: index) -> f32 {',
  '  %c0 = arith.constant 0 : index',
  '  %c1 = arith.constant 1 : index',
  '  %r = scf.for %i = %c0 to %n step %c1 iter_args(%acc = %init) -> (f32) {',
  '    %s = arith.addf %acc, %x : f32',
  '    scf.yield %s : f32',
  '  }',
  '  return %r : f32',
  '}',
];

describe("a loop's header line", () => {
  it('shows the loop op, even when its iter_args argument was reached first', () => {
    const graph = buildGraph(TEXT.join('\n'));
    const focused = initialState(graph, focusAt(graph, 4, 4));
    const state = expandConsumers(graph, focused, targetAt(graph, 5, 4)!);
    const { nodeLines, arguments: args } = viewLines(graph, state);

    const header = nodeLines.get(3);
    expect(header?.kind).toBe('op');
    expect(header?.kind === 'op' && header.op.name).toBe('scf.for');
    expect(args.some((a) => a.kind === 'argument')).toBe(true);
  });
});
