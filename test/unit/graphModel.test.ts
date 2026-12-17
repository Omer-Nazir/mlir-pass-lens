import { describe, expect, it } from 'vitest';
import {
  expandLevels,
  expandProducers,
  expandConsumers,
  openRegion,
  targetAt,
} from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { graphModel, type GraphModel } from '../../src/core/graph/graphModel';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

function setup(lines: string[], line: number, column: number) {
  const graph = buildGraph(lines.join('\n'));
  const focus = focusAt(graph, line, column)!;
  return { graph, focus, state: initialState(graph, focus) };
}

/** Edges as `source label -> target label (kind)`, in model order. */
function edgesOf(model: GraphModel): string[] {
  const label = new Map(model.nodes.map((n) => [n.id, n.label]));
  return model.edges.map((e) => `${label.get(e.source)} -> ${label.get(e.target)} (${e.kind})`);
}

function node(model: GraphModel, label: string) {
  return model.nodes.find((n) => n.label === label)!;
}

function all(graph: SsaGraph, state: NavState, way: 'producers' | 'consumers'): NavState {
  return expandLevels(graph, state, state.focus!.node, way, 'all');
}

describe('graphModel', () => {
  const CHAIN = [
    'func.func @f(%a: f32) -> f32 {', // 0
    '  %0 = arith.negf %a : f32', // 1
    '  %1 = arith.addf %0, %0 : f32', // 2
    '  %2 = arith.mulf %1, %1 : f32', // 3
    '  return %2 : f32', // 4
    '}',
  ];

  it('shows a chain as nodes in source order with one edge per value and user', () => {
    const { graph, state } = setup(CHAIN, 2, 3); // %1
    const model = graphModel(graph, state);
    expect(model.nodes.map((n) => n.label)).toEqual([
      '%0 = arith.negf',
      '%1 = arith.addf',
      '%2 = arith.mulf',
    ]);
    expect(model.nodes.map((n) => n.focus)).toEqual([false, true, false]);
    expect(model.nodes.map((n) => n.line)).toEqual([1, 2, 3]);
    expect(node(model, '%0 = arith.negf').types).toEqual([{ name: '%0', type: 'f32' }]);
    // %0 is used twice by the focus: still one arrow.
    expect(edgesOf(model)).toEqual([
      '%0 = arith.negf -> %1 = arith.addf (use)',
      '%1 = arith.addf -> %2 = arith.mulf (use)',
    ]);
  });

  it('tints nodes as the navigation view does: role and level from the focus', () => {
    const FORK = [
      'func.func @f(%a: f32) -> f32 {', // 0
      '  %0 = arith.negf %a : f32', // 1
      '  %1 = arith.addf %0, %0 : f32', // 2
      '  %2 = arith.mulf %0, %0 : f32', // 3
      '  %3 = arith.subf %1, %1 : f32', // 4
      '  return %3 : f32', // 5
      '}',
    ];
    const { graph, state } = setup(FORK, 2, 3); // %1
    const both = all(graph, all(graph, state, 'producers'), 'consumers');
    // %0's other user, %2, is only related to the focus.
    const wide = expandConsumers(graph, both, targetAt(graph, 1, 3)!);
    const tints = graphModel(graph, wide).nodes.map((n) => [n.label, n.tint]);
    expect(Object.fromEntries(tints)).toEqual({
      '%a': { role: 'producer', level: 2 },
      '%0 = arith.negf': { role: 'producer', level: 1 },
      '%1 = arith.addf': { role: 'focus', level: undefined },
      '%2 = arith.mulf': { role: 'related', level: undefined },
      '%3 = arith.subf': { role: 'consumer', level: 1 },
      'func.return': { role: 'consumer', level: 2 },
    });
  });

  it('offers only the ways a node can be expanded, and says which are', () => {
    const { graph, state } = setup(CHAIN, 2, 3);
    const model = graphModel(graph, all(graph, state, 'producers'));
    expect(node(model, '%0 = arith.negf')).toMatchObject({
      ways: ['producers', 'consumers'],
      expanded: ['producers'],
    });
    expect(node(model, '%2 = arith.mulf').expanded).toEqual([]);
    // The function argument has no producers at all.
    expect(node(model, '%a')).toMatchObject({
      kind: 'argument',
      ways: ['consumers'],
      types: [{ name: '%a', type: 'f32' }],
    });
    expect(edgesOf(model)[0]).toBe('%a -> %0 = arith.negf (use)');
  });

  it('draws a diamond with fan-out and fan-in, edges in operand order', () => {
    const DIAMOND = [
      'func.func @d(%a: f32) -> f32 {', // 0
      '  %0 = arith.negf %a : f32', // 1
      '  %1 = arith.addf %0, %0 : f32', // 2
      '  %2 = arith.mulf %0, %0 : f32', // 3
      '  %3 = arith.subf %2, %1 : f32', // 4
      '  return %3 : f32', // 5
      '}',
    ];
    const { graph, state } = setup(DIAMOND, 1, 3); // %0
    const model = graphModel(graph, all(graph, state, 'consumers'));
    const edges = edgesOf(model);
    // The focus's own producer comes first; %3's operands follow its operand order.
    expect(edges.slice(0, 5)).toEqual([
      '%a -> %0 = arith.negf (use)',
      '%0 = arith.negf -> %1 = arith.addf (use)',
      '%0 = arith.negf -> %2 = arith.mulf (use)',
      '%2 = arith.mulf -> %3 = arith.subf (use)',
      '%1 = arith.addf -> %3 = arith.subf (use)',
    ]);
    expect(edges).toHaveLength(6); // and %3 into the return
  });

  it('binds dispatch arguments to their operands with binding edges', () => {
    const DISPATCH = [
      'func.func @f(%x: f32, %y: f32) -> f32 {', // 0
      '  %r = flow.dispatch.workgroups(%x, %y) : (f32, f32) -> f32 =', // 1
      '      (%a: f32, %b: f32, %out: f32) {', // 2
      '    %v = arith.addf %b, %a : f32', // 3
      '    flow.return', // 4
      '  }',
      '  return %r : f32',
      '}',
    ];
    const { graph, state } = setup(DISPATCH, 3, 5); // %v
    const model = graphModel(graph, all(graph, state, 'producers'));
    expect(model.nodes.map((n) => n.label)).toEqual(['%x', '%y', '%a', '%b', '%v = arith.addf']);
    expect(edgesOf(model)).toEqual([
      '%x -> %a (binding)',
      '%y -> %b (binding)',
      '%b -> %v = arith.addf (use)',
      '%a -> %v = arith.addf (use)',
    ]);
    // The dispatch itself is not shown, so nothing encloses the arguments.
    expect(node(model, '%a').parent).toBeUndefined();
  });

  it('links a captured value to the op that captures it, and nests the inner user', () => {
    const CAPTURE = [
      'func.func @f(%a: f32) -> f32 {', // 0
      '  %0 = arith.negf %a : f32', // 1
      '  %1 = scf.execute_region -> f32 {', // 2
      '    %in = arith.addf %0, %0 : f32', // 3
      '    scf.yield %in : f32', // 4
      '  }',
      '  return %1 : f32', // 6
      '}',
    ];
    const { graph, state } = setup(CAPTURE, 3, 5); // %in
    let shown = expandProducers(graph, state, targetAt(graph, 3, 5)!);
    shown = expandConsumers(graph, shown, targetAt(graph, 1, 3)!); // %0's users: the region op
    const model = graphModel(graph, shown);
    expect(edgesOf(model)).toEqual([
      '%0 = arith.negf -> %1 = scf.execute_region (capture)',
      '%0 = arith.negf -> %in = arith.addf (use)',
      '%in = arith.addf -> scf.yield (use)',
      'scf.yield -> %1 = scf.execute_region (exit)',
    ]);
    const region = node(model, '%1 = scf.execute_region');
    expect(node(model, '%in = arith.addf').parent).toBe(region.id);
    expect(node(model, 'scf.yield').parent).toBe(region.id);
    expect(node(model, '%0 = arith.negf').parent).toBeUndefined();
  });

  it('sums up an op by its header without locations, and an argument by its owner', () => {
    const LONG = [
      'func.func @f(%a: f32) -> f32 {', // 0
      '  %0 = arith.negf %a : f32 loc("x.py":1:2)', // 1
      `  %1 = arith.addf %0, %0 {big = "${'x'.repeat(700)}"} : f32`, // 2
      '  return %1 : f32', // 3
      '}',
    ];
    const { graph, state } = setup(LONG, 2, 3); // %1
    const model = graphModel(graph, all(graph, state, 'producers'));
    expect(node(model, '%0 = arith.negf').summary).toBe('%0 = arith.negf %a : f32');
    const long = node(model, '%1 = arith.addf').summary;
    expect(long).toHaveLength(600);
    expect(long.startsWith('%1 = arith.addf %0, %0 {big = "xxx')).toBe(true);
    expect(long.endsWith('…')).toBe(true);
    expect(node(model, '%a').summary).toBe('%a: argument of func.func');
  });

  it('shows a focus without producers with no edges into it', () => {
    const SOURCE = [
      'func.func @f() -> f32 {', // 0
      '  %c = arith.constant 1.0 : f32', // 1
      '  %0 = arith.negf %c : f32', // 2
      '  return %0 : f32', // 3
      '}',
    ];
    const { graph, state } = setup(SOURCE, 1, 3); // %c
    const model = graphModel(graph, state);
    const focus = model.nodes.find((n) => n.focus)!;
    expect(focus).toMatchObject({ label: '%c = arith.constant', ways: ['consumers'] });
    expect(model.edges.filter((e) => e.target === focus.id)).toEqual([]);
    expect(edgesOf(model)).toEqual(['%c = arith.constant -> %0 = arith.negf (use)']);
  });

  const LOOP = [
    'func.func @f(%t: tensor<?xf32>, %init: f32, %n: index) -> f32 {', // 0
    '  %c1 = arith.constant 1 : index', // 1
    '  %r = scf.for %i = %c1 to %n step %c1 iter_args(%acc = %init) -> (f32) {', // 2
    '    %e = tensor.extract %t[%i] : tensor<?xf32>', // 3
    '    %next = arith.addf %acc, %e : f32', // 4
    '    scf.yield %next : f32', // 5
    '  }', // 6
    '  return %r : f32', // 7
    '}', // 8
  ];
  const boundsOf = (model: GraphModel) => {
    const label = (id: string | undefined) => model.nodes.find((n) => n.id === id)?.label;
    return model.edges.flatMap((e) =>
      e.bound
        ? [[e.value, e.bound.role, label(e.target), label(e.bound.variable)].join(' | ')]
        : [],
    );
  };

  it("says which operand is an open loop's start, step and end, and joins them to its variable", () => {
    const { graph, state } = setup(LOOP, 2, 3);
    const closed = all(graph, state, 'producers');
    // Closed, they are operands as any other: one arrow for %c1, used twice.
    const before = graphModel(graph, closed);
    expect(boundsOf(before)).toEqual([]);
    expect(before.edges.filter((e) => e.value === '%c1')).toHaveLength(1);
    const model = graphModel(graph, openRegion(graph, closed, targetAt(graph, 2, 3)!));
    // %c1 is both the start and the step: a line for each.
    expect(boundsOf(model)).toEqual([
      '%c1 | start | %r = scf.for | %i',
      '%n | end | %r = scf.for | %i',
      '%c1 | step | %r = scf.for | %i',
    ]);
    expect(model.edges.filter((e) => e.value === '%c1')).toHaveLength(2);
  });

  it('names no start, step or end of a loop drawn around the focus without its variable', () => {
    const graph = buildGraph(fixtureBytes('nav/loop.mlir').toString());
    const inner = graph.structure.ops.filter((o) => o.name === 'scf.for')[1]!;
    const state = initialState(graph, focusAt(graph, inner.startLine, 5)!);
    const target = targetAt(graph, inner.startLine, 5)!;
    const model = graphModel(graph, openRegion(graph, all(graph, state, 'consumers'), target));
    const labels = model.nodes.map((n) => n.label);
    expect(labels).toContain('%r:2 = scf.for');
    expect(labels).not.toContain('%i');
    expect(boundsOf(model).filter((b) => !b.includes('| %in = scf.for |'))).toEqual([]);
    expect(boundsOf(model)).toHaveLength(3);
    expect(edgesOf(model)).toContain('%lb -> %r:2 = scf.for (use)');
  });

  it('reads the start, step and end of a loop in the generic form', () => {
    const GENERIC = [
      'func.func @f(%lb: index, %ub: index, %st: index) {', // 0
      '  "scf.for"(%lb, %ub, %st) ({', // 1
      '  ^bb0(%i: index):', // 2
      '    "test.use"(%i) : (index) -> ()', // 3
      '    "scf.yield"() : () -> ()', // 4
      '  }) : (index, index, index) -> ()', // 5
      '  return', // 6
      '}', // 7
    ];
    const { graph, state } = setup(GENERIC, 1, 4);
    const open = openRegion(graph, all(graph, state, 'producers'), targetAt(graph, 1, 4)!);
    expect(
      boundsOf(graphModel(graph, open))
        .map((b) => b.split(' | '))
        .map(([v, r, , i]) => [v, r, i]),
    ).toEqual([
      ['%lb', 'start', '%i'],
      ['%ub', 'end', '%i'],
      ['%st', 'step', '%i'],
    ]);
  });

  describe('an op that wraps another by name', () => {
    const QUOTED = new TextDecoder().decode(fixtureBytes('nav/quoted.mlir')).split('\n');

    it('is labelled by the name it wraps, cut as op names are', () => {
      const { graph, state } = setup(QUOTED, 6, 3); // %5
      const model = graphModel(graph, all(graph, state, 'producers'));
      expect(model.nodes.map((n) => n.label)).toEqual([
        '%x',
        '%s',
        '%z',
        '%0 = "onnx.DequantizeLinear"',
        '%1 = "onnx.Relu"',
        '%2 = "onnx.Relu"',
        '%3 = "…DynamicQuantizeLinear"',
        '%5 = "onnx.QuantizeLinear"',
        'func.return',
      ]);
      expect(node(model, '%1 = "onnx.Relu"').summary).toMatch(
        /^%1 = torch\.operator "onnx\.Relu"\(%0\)/,
      );
    });

    it('keeps its label when the string is a value, or the op is not listed', () => {
      const { graph, state } = setup(QUOTED, 5, 3); // %4 = torch.constant.str "none"
      expect(graphModel(graph, state).nodes.map((n) => n.label)).toEqual([
        '%4 = torch.constant.str',
      ]);
      // %1 and its consumers: %2 in the generic form, %3 in the usual one.
      const unlisted = setup(QUOTED, 3, 3);
      expect(
        graphModel(unlisted.graph, unlisted.state, new Map()).nodes.map((n) => n.label),
      ).toEqual(['%1 = torch.operator', '%2 = torch.operator', '%3 = torch.operator']);
    });
  });
});
