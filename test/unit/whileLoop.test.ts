import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandLevels, openRegion } from '../../src/core/nav/actions';
import {
  carriedInto,
  carriedFrom,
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
import { regionExit, whileLoop } from '../../src/core/ssa/regionExit';

const WHILE = [
  'func.func @f(%init: f32, %lim: f32) -> f32 {', // 0
  '  %res = scf.while (%arg1 = %init) : (f32) -> f32 {', // 1
  '    %c = arith.cmpf olt, %arg1, %lim : f32', // 2
  '    scf.condition(%c) %arg1 : f32', // 3
  '  } do {', // 4
  '  ^bb0(%arg2: f32):', // 5
  '    %next = arith.addf %arg2, %arg2 : f32', // 6
  '    scf.yield %next : f32', // 7
  '  }', // 8
  '  %out = arith.negf %res : f32', // 9
  '  return %out : f32', // 10
  '}', // 11
];

const valueNamed = (graph: SsaGraph, name: string): Value =>
  graph.values.find((v) => v.name === name)!;
const opAt = (graph: SsaGraph, line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});
const arg = (graph: SsaGraph, name: string): Node => ({
  kind: 'argument',
  value: valueNamed(graph, name),
});
const names = (graph: SsaGraph, nodes: Node[]): string[] =>
  nodes.map((n) =>
    n.kind === 'op' ? (graph.info[n.op.id]!.results[0]?.name ?? n.op.name) : n.value.name,
  );

describe('scf.while', () => {
  it('leaves through scf.condition, not through the do region’s scf.yield', () => {
    const graph = buildGraph(WHILE.join('\n'));
    const exit = (line: number) => {
      const op = opAt(graph, line);
      return op.kind === 'op' ? regionExit(graph, op.op) : undefined;
    };
    expect(exit(3)?.results.map((r) => r.name)).toEqual(['%res']);
    expect(exit(3)?.owner.startLine).toBe(1);
    expect(exit(7)).toBeUndefined();
    expect(names(graph, consumerNeighbours(graph, opAt(graph, 3)))).toEqual(['%res']);
    expect(consumerNeighbours(graph, opAt(graph, 7))).toEqual([]);
  });

  it('passes the condition’s operands on to the do region’s arguments', () => {
    const graph = buildGraph(WHILE.join('\n'));
    expect(carriedFrom(graph, valueNamed(graph, '%arg2'))?.value.name).toBe('%arg1');
    expect(names(graph, producerNeighbours(graph, arg(graph, '%arg2')))).toEqual(['%arg1']);
    expect(names(graph, consumerNeighbours(graph, arg(graph, '%arg1')))).toEqual([
      '%c',
      'scf.condition',
      '%arg2',
    ]);
  });

  it('carries the do region’s yield back into the before region’s arguments', () => {
    const graph = buildGraph(WHILE.join('\n'));
    expect(carriedFrom(graph, valueNamed(graph, '%arg1'))?.value.name).toBe('%next');
    expect(names(graph, producerNeighbours(graph, arg(graph, '%arg1')))).toEqual([
      '%init',
      '%next',
    ]);
    expect(carriedInto(graph, valueNamed(graph, '%next')).map((v) => v.name)).toEqual(['%arg1']);
    expect(names(graph, consumerNeighbours(graph, opAt(graph, 6)))).toEqual(['scf.yield', '%arg1']);
  });

  it('walks producers from the do region back through the condition to the initial value', () => {
    const graph = buildGraph(WHILE.join('\n'));
    const roles = computeRoles(graph, opAt(graph, 6)); // %next
    // %next is carried back into %arg1 and on into %arg2: both are on the loop with it.
    expect(roles.get(nodeKey(arg(graph, '%arg2')))).toBe('loop');
    expect(roles.get(nodeKey(arg(graph, '%arg1')))).toBe('loop');
    expect(roles.get(nodeKey(arg(graph, '%init')))).toBe('producer');
  });

  it('marks the yield as a producer with the argument it carries into, in an opened region', () => {
    const graph = buildGraph(WHILE.join('\n'));
    const tintsFrom = (line: number, column: number) => {
      let state = initialState(graph, focusAt(graph, line, column)!);
      state = openRegion(graph, state, {
        node: opAt(graph, 1),
        value: undefined,
        operand: undefined,
      });
      return (node: Node) => nodeTint(graph, state, node);
    };
    const own = tintsFrom(1, 3); // %res
    expect(own(opAt(graph, 3))).toEqual({ role: 'producer', level: 0, steps: [1] }); // scf.condition
    expect(own(arg(graph, '%arg1'))).toEqual({ role: 'producer', level: 0, steps: [2] });
    expect(own(opAt(graph, 7))).toEqual({ role: 'producer', level: 0, steps: [2] }); // scf.yield
    expect(own(opAt(graph, 6))).toEqual({ role: 'producer', level: 0, steps: [3] }); // %next
    const below = tintsFrom(9, 3); // %out
    expect(below(opAt(graph, 7))).toEqual({ role: 'producer', level: 1, steps: [2] });
    // From above, the data goes through the yield: one step on from %next.
    const above = tintsFrom(0, 14); // %init
    const { steps } = above(opAt(graph, 6));
    expect(above(opAt(graph, 7))).toEqual({
      role: 'consumer',
      level: 1,
      steps: [steps![0]! + 1],
    });
  });

  it('walks consumers from the before region into the do region and out of the loop', () => {
    const graph = buildGraph(WHILE.join('\n'));
    const roles = computeRoles(graph, opAt(graph, 2)); // %c
    expect(roles.get(nodeKey(opAt(graph, 3)))).toBe('consumer'); // scf.condition
    expect(roles.get(nodeKey(opAt(graph, 1)))).toBe('consumer'); // %res
    expect(roles.get(nodeKey(opAt(graph, 9)))).toBe('consumer'); // %out
    // From %arg1 the do region is reached both ways (around the loop), and the
    // consumer walk goes on through it and out.
    const fromArg = computeRoles(graph, arg(graph, '%arg1'));
    expect(fromArg.get(nodeKey(arg(graph, '%arg2')))).toBe('loop');
    expect(fromArg.get(nodeKey(opAt(graph, 7)))).toBe('consumer'); // scf.yield
    expect(fromArg.get(nodeKey(opAt(graph, 9)))).toBe('consumer'); // %out
  });

  it('keeps the loop and what follows it out of the yielded value’s consumers', () => {
    const graph = buildGraph(WHILE.join('\n'));
    const roles = computeRoles(graph, opAt(graph, 6)); // %next
    // %next goes back to %arg1, which is also its producer; the walk goes on through it
    // and the condition out of the loop, but never straight from the yield.
    expect(roles.get(nodeKey(opAt(graph, 7)))).toBe('consumer'); // scf.yield
    expect(roles.get(nodeKey(opAt(graph, 1)))).toBe('consumer'); // %res, via the condition
    const edges = graphModel(
      graph,
      expandLevels(
        graph,
        initialState(graph, focusAt(graph, 6, 5)!),
        opAt(graph, 6),
        'consumers',
        'all',
      ),
    ).edges.filter((e) => e.kind === 'exit');
    const yieldKey = nodeKey(opAt(graph, 7));
    expect(edges.filter((e) => e.source === yieldKey)).toEqual([]);
  });

  it('draws the start value as a binding and the carried values as carry edges', () => {
    const graph = buildGraph(WHILE.join('\n'));
    let state = initialState(graph, focusAt(graph, 6, 5)!); // %next
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    const edges = graphModel(graph, state).edges;
    const into = (name: string) =>
      edges.filter((e) => e.target === nodeKey(arg(graph, name))).map((e) => [e.kind, e.value]);
    expect(into('%arg1')).toEqual([
      ['binding', '%init'],
      ['carry', '%next'],
    ]);
    expect(into('%arg2')).toEqual([['carry', '%arg1']]);
  });

  it('draws the edge into the do region from the condition when it is shown', () => {
    const graph = buildGraph(WHILE.join('\n'));
    const arg2 = nodeKey(arg(graph, '%arg2'));
    const sources = (state: ReturnType<typeof initialState>) =>
      graphModel(graph, state)
        .edges.filter((e) => e.target === arg2)
        .map((e) => [e.source, e.value]);
    const focus = initialState(graph, focusAt(graph, 6, 5)!); // %next
    // Two levels up: %arg2, then %arg1; the condition is not among them.
    const near = expandLevels(graph, focus, focus.focus!.node, 'producers', 2);
    expect(sources(near)).toEqual([[nodeKey(arg(graph, '%arg1')), '%arg1']]);
    // Focused on the condition, both ways: it and %arg2 are shown.
    let open = initialState(graph, focusAt(graph, 3, 4)!);
    open = expandLevels(graph, open, open.focus!.node, 'producers', 'all');
    open = expandLevels(graph, open, open.focus!.node, 'consumers', 'all');
    open = openRegion(graph, open, { node: opAt(graph, 1), value: undefined, operand: undefined });
    expect(sources(open)).toEqual([[nodeKey(opAt(graph, 3)), '%arg1']]);
  });

  it('draws the value carried back into before from the yield when it is shown', () => {
    const graph = buildGraph(WHILE.join('\n'));
    let state = initialState(graph, focusAt(graph, 6, 5)!); // %next
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    const arg1 = nodeKey(arg(graph, '%arg1'));
    const into = graphModel(graph, state).edges.filter(
      (e) => e.target === arg1 && e.value === '%next',
    );
    expect(into).toMatchObject([{ source: nodeKey(opAt(graph, 7)), kind: 'carry' }]);
  });

  it('marks the condition’s two edges as passing the one operand', () => {
    const graph = buildGraph(WHILE.join('\n'));
    let state = initialState(graph, focusAt(graph, 3, 4)!); // scf.condition
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(graph, state, {
      node: opAt(graph, 1),
      value: undefined,
      operand: undefined,
    });
    const condition = nodeKey(opAt(graph, 3));
    const passed = graphModel(graph, state)
      .edges.filter((e) => e.source === condition && e.operand !== undefined)
      .map((e) => [e.kind, e.operand])
      .sort();
    expect(passed).toEqual([
      ['carry', '%arg1'],
      ['exit', '%arg1'],
    ]);
    // Plain uses pass nothing on.
    expect(
      graphModel(graph, state).edges.filter((e) => e.kind === 'use' && e.operand !== undefined),
    ).toEqual([]);
  });

  it('names its regions before and do, and places each node in one', () => {
    const graph = buildGraph(WHILE.join('\n'));
    let state = initialState(graph, focusAt(graph, 3, 4)!); // scf.condition
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(graph, state, {
      node: opAt(graph, 1),
      value: undefined,
      operand: undefined,
    });
    const nodes = graphModel(graph, state).nodes;
    const node = (key: string) => nodes.find((n) => n.id === key)!;
    expect(node(nodeKey(opAt(graph, 1))).sections).toEqual(['before', 'do']);
    expect(node(nodeKey(arg(graph, '%arg1'))).section).toBe(0);
    expect(node(nodeKey(opAt(graph, 3))).section).toBe(0);
    expect(node(nodeKey(arg(graph, '%arg2'))).section).toBe(1);
    expect(node(nodeKey(opAt(graph, 6))).section).toBe(1);
    // Outside the loop, and ops of one region, have none.
    expect(node(nodeKey(arg(graph, '%init'))).section).toBeUndefined();
    expect(node(nodeKey(opAt(graph, 2))).sections).toBeUndefined();
  });

  it('numbers an opened producer loop’s body back from scf.condition', () => {
    const graph = buildGraph(WHILE.join('\n'));
    let state = initialState(graph, focusAt(graph, 9, 3)!); // %out
    state = openRegion(graph, state, {
      node: opAt(graph, 1),
      value: undefined,
      operand: undefined,
    });
    const steps = (node: Node) => nodeTint(graph, state, node).steps;
    expect(steps(opAt(graph, 3))).toEqual([1]); // scf.condition
    expect(steps(opAt(graph, 2))).toEqual([2]); // %c
    expect(steps(arg(graph, '%arg1'))).toEqual([2]);
    expect(steps(opAt(graph, 6))).toEqual([3]); // %next
    expect(steps(arg(graph, '%arg2'))).toEqual([4]);
    expect(steps(opAt(graph, 7))).toEqual([2]); // scf.yield: with %arg1, which it carries into
  });

  it('matches by position among several values, and is told apart from scf.if', () => {
    const graph = buildGraph(
      [
        '%r:2 = scf.while (%a = %p, %b = %q) : (f32, i32) -> (i32, f32) {', // 0
        '  scf.condition(%c) %b, %a : i32, f32', // 1
        '} do {', // 2
        '^bb0(%x: i32, %y: f32):', // 3
        '  scf.yield %y, %x : f32, i32', // 4
        '}', // 5
        '%s:2 = scf.if %c -> (f32, f32) {', // 6
        '  scf.yield %p, %q : f32, f32', // 7
        '} else {', // 8
        '  scf.yield %q, %p : f32, f32', // 9
        '}', // 10
      ].join('\n'),
    );
    const carried = (name: string) => carriedFrom(graph, valueNamed(graph, name))?.value.name;
    expect([carried('%a'), carried('%b'), carried('%x'), carried('%y')]).toEqual([
      '%y',
      '%x',
      '%b',
      '%a',
    ]);
    const ifOp = opAt(graph, 6);
    expect(ifOp.kind === 'op' && whileLoop(graph, ifOp.op)).toBe(undefined);
    const whileOp = opAt(graph, 0);
    expect(whileOp.kind === 'op' && whileLoop(graph, whileOp.op)?.condition.startLine).toBe(1);
  });

  it('passes a value from outside the loop to the do region, used by the loop rather than carried', () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %k: f32, %c: i1) -> f32 {', // 0
        '  %res = scf.while (%a = %init) : (f32) -> f32 {', // 1
        '    scf.condition(%c) %k : f32', // 2
        '  } do {', // 3
        '  ^bb0(%b: f32):', // 4
        '    scf.yield %b : f32', // 5
        '  }', // 6
        '  return %res : f32', // 7
        '}', // 8
      ].join('\n'),
    );
    expect(carriedFrom(graph, valueNamed(graph, '%b'))?.value.name).toBe('%k');
    expect(carriedInto(graph, valueNamed(graph, '%k'))).toEqual([]);
  });
});
