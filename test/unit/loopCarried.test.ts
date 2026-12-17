import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandLevels, openRegion, traceOptions } from '../../src/core/nav/actions';
import {
  carriedInto,
  carriedFrom,
  computeLevels,
  computeRoles,
  consumerNeighbours,
  type Node,
  nodeKey,
  producerNeighbours,
} from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { nodeTint } from '../../src/core/nav/nodeTint';
import { buildGraph, type SsaGraph, type Value } from '../../src/core/ssa/graph';

const LOOP = [
  'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %s: index) -> f32 {', // 0
  '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
  '    %m = arith.mulf %acc, %x : f32', // 2
  '    %next = arith.addf %m, %x : f32', // 3
  '    scf.yield %next : f32', // 4
  '  }', // 5
  '  %out = arith.negf %r : f32', // 6
  '  return %out : f32', // 7
  '}', // 8
];

const valueNamed = (graph: SsaGraph, name: string): Value =>
  graph.values.find((v) => v.name === name)!;
const opAt = (graph: SsaGraph, line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});
const names = (graph: SsaGraph, nodes: Node[]): string[] =>
  nodes.map((n) =>
    n.kind === 'op' ? (graph.info[n.op.id]!.results[0]?.name ?? n.op.name) : n.value.name,
  );

describe('loop-carried values', () => {
  it('leads an iter_args argument to its initial value and to what scf.yield carries back', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const acc = valueNamed(graph, '%acc');
    expect(carriedFrom(graph, acc)?.value.name).toBe('%next');
    expect(names(graph, producerNeighbours(graph, { kind: 'argument', value: acc }))).toEqual([
      '%init',
      '%next',
    ]);
  });

  it('marks a shown scf.yield as a producer of what depends on the argument it carries into', () => {
    const lines = [...LOOP];
    lines.splice(3, 1, '    %next = arith.addf %x, %x : f32'); // not from %acc or %m
    const graph = buildGraph(lines.join('\n'));
    const state = initialState(graph, focusAt(graph, 2, 5)!); // %m
    const tint = nodeTint(graph, state, opAt(graph, 4));
    expect(tint).toEqual({ role: 'producer', level: 1 }); // with %acc
    // No walk goes through it, so a trace still asks how the two are connected.
    expect(computeRoles(graph, opAt(graph, 2)).has(nodeKey(opAt(graph, 4)))).toBe(false);
    expect(traceOptions(graph, state, opAt(graph, 4), false).kind).toBe('ask');
  });

  it('reaches the body ops a value carried around the loop depends on', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const roles = computeRoles(graph, opAt(graph, 2)); // focus on %m
    // %m ← %acc ← %next ← %m: the walk goes around the loop and out to %init.
    expect(roles.get(nodeKey({ kind: 'argument', value: valueNamed(graph, '%acc') }))).toBe('loop');
    expect(roles.get(nodeKey(opAt(graph, 3)))).toBe('loop');
    expect(roles.get(nodeKey({ kind: 'argument', value: valueNamed(graph, '%init') }))).toBe(
      'producer',
    );
  });

  it('walks consumers on through a loop node, out of the loop', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const focus = opAt(graph, 2); // %m
    const roles = computeRoles(graph, focus);
    const levels = computeLevels(graph, focus);
    // %next is a producer (around the loop) and a consumer, and the consumer walk
    // goes on through it: the yield, the loop and what follows are consumers.
    expect(roles.get(nodeKey(opAt(graph, 3)))).toBe('loop');
    for (const [line, level] of [
      [4, 2],
      [1, 3],
      [6, 4],
    ] as const) {
      expect(roles.get(nodeKey(opAt(graph, line)))).toBe('consumer');
      expect(levels.get(nodeKey(opAt(graph, line)))).toBe(level);
    }
  });

  it('leads the carried value on to the iter_args argument as well as out through the yield', () => {
    const graph = buildGraph(LOOP.join('\n'));
    expect(names(graph, consumerNeighbours(graph, opAt(graph, 3)))).toEqual(['scf.yield', '%acc']);
    expect(names(graph, consumerNeighbours(graph, opAt(graph, 4)))).toEqual(['%r']);
    expect(carriedInto(graph, valueNamed(graph, '%next')).map((v) => v.name)).toEqual(['%acc']);
  });

  it('reaches the next iteration from the carried value, and stays out of the loop from outside', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const roles = computeRoles(graph, opAt(graph, 3)); // focus on %next
    const acc = nodeKey({ kind: 'argument', value: valueNamed(graph, '%acc') });
    // %next is computed from %m, which comes from %acc, which %next is carried into.
    expect(roles.get(acc)).toBe('loop');
    expect(roles.get(nodeKey(opAt(graph, 6)))).toBe('consumer'); // %out, after the loop
    // A value from outside the loop that it yields is used by the loop, not carried into it.
    const outside = buildGraph(
      [
        'func.func @f(%init: f32, %c: f32, %lb: index, %ub: index, %s: index) -> f32 {',
        '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {',
        '    scf.yield %c : f32',
        '  }',
        '  return %r : f32',
        '}',
      ].join('\n'),
    );
    expect(carriedFrom(outside, valueNamed(outside, '%acc'))?.value.name).toBe('%c');
    expect(carriedInto(outside, valueNamed(outside, '%c'))).toEqual([]);
  });

  it('matches by position among several iter_args, in affine.for too', () => {
    const graph = buildGraph(
      [
        '%r:2 = affine.for %i = 0 to 4 iter_args(%a = %p, %b = %q) -> (f32, f32) {', // 0
        '  %s = arith.addf %a, %b : f32', // 1
        '  affine.yield %b, %s : f32, f32', // 2
        '}', // 3
      ].join('\n'),
    );
    expect(carriedFrom(graph, valueNamed(graph, '%a'))?.value.name).toBe('%b');
    expect(carriedFrom(graph, valueNamed(graph, '%b'))?.value.name).toBe('%s');
  });

  it('carries nothing back for an argument yielded unchanged, or other bindings', () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %lb: index, %ub: index, %s: index, %e: tensor<4xf32>, %v: tensor<1xf32>) {', // 0
        '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
        '    scf.yield %acc : f32', // 2
        '  }', // 3
        '  %t = scf.forall (%j) in (4) shared_outs(%o = %e) -> (tensor<4xf32>) {', // 4
        '    scf.forall.in_parallel {', // 5
        '      tensor.parallel_insert_slice %v into %o[%j] [1] [1] : tensor<1xf32> into tensor<4xf32>', // 6
        '    }', // 7
        '  }', // 8
        '  return', // 9
        '}', // 10
      ].join('\n'),
    );
    const acc = valueNamed(graph, '%acc');
    expect(carriedFrom(graph, acc)).toBeUndefined();
    expect(names(graph, producerNeighbours(graph, { kind: 'argument', value: acc }))).toEqual([
      '%init',
    ]);
    expect(carriedFrom(graph, valueNamed(graph, '%o'))).toBeUndefined();
    expect(carriedFrom(graph, valueNamed(graph, '%i'))).toBeUndefined();
  });

  it('draws the start value into the argument as a binding, the carried one as a carry', () => {
    const graph = buildGraph(LOOP.join('\n'));
    let state = initialState(graph, focusAt(graph, 2, 5)!);
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    const acc = nodeKey({ kind: 'argument', value: valueNamed(graph, '%acc') });
    const into = graphModel(graph, state)
      .edges.filter((e) => e.target === acc)
      .map((e) => [e.kind, e.value]);
    expect(into).toEqual([
      ['binding', '%init'],
      ['carry', '%next'],
    ]);
  });

  it("still numbers an opened producer loop's body back from the yield", () => {
    const graph = buildGraph(LOOP.join('\n'));
    let state = initialState(graph, focusAt(graph, 6, 3)!); // %out
    state = openRegion(graph, state, {
      node: opAt(graph, 1),
      value: undefined,
      operand: undefined,
    });
    const steps = (node: Node) => nodeTint(graph, state, node).steps;
    // The loop is ▲1; its body is ▲1.1 (the yield), ▲1.2, … back around the loop.
    expect(steps(opAt(graph, 4))).toEqual([1]); // scf.yield
    expect(steps(opAt(graph, 3))).toEqual([2]); // %next
    expect(steps(opAt(graph, 2))).toEqual([3]); // %m
    expect(steps({ kind: 'argument', value: valueNamed(graph, '%acc') })).toEqual([4]);
  });
});
