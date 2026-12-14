import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandLevels, expandProducers, openRegion } from '../../src/core/nav/actions';
import type { Node } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { layoutGraph } from '../../src/webview/layout';

const TEXT = [
  'func.func @d(%a: f32) -> f32 {',
  '  %0 = arith.negf %a : f32',
  '  %1 = arith.addf %0, %0 : f32',
  '  %2 = arith.mulf %0, %0 : f32',
  '  %3 = arith.subf %2, %1 : f32',
  '  return %3 : f32',
  '}',
];

describe('layoutGraph', () => {
  it('places every node and routes every edge downwards', async () => {
    const graph = buildGraph(TEXT.join('\n'));
    let state = initialState(graph, focusAt(graph, 1, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    const model = graphModel(graph, state);
    const layout = await layoutGraph(model, () => ({ width: 120, height: 24 }), new ELK());
    expect([...layout.boxes.keys()].sort()).toEqual(model.nodes.map((n) => n.id).sort());
    expect(layout.edges).toHaveLength(model.edges.length);
    for (const edge of layout.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      expect(layout.boxes.get(edge.source)!.y).toBeLessThan(layout.boxes.get(edge.target)!.y);
    }
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it('drops edges to nodes the model does not have', async () => {
    const model = {
      nodes: [],
      edges: [{ source: 'op:1', target: 'op:2', kind: 'use' as const, value: '%0' }],
    };
    const layout = await layoutGraph(model, () => ({ width: 1, height: 1 }), new ELK());
    expect(layout.edges).toEqual([]);
  });

  const DISPATCH = [
    'util.func public @f(%arg0: tensor<4xf32>) -> tensor<4xf32> {', // 0
    '  %0 = arith.negf %arg0 : tensor<4xf32>', // 1
    '  %1 = flow.dispatch.workgroups(%0) : (tensor<4xf32>) -> tensor<4xf32> =', // 2
    '      (%arg1: !t<readonly>, %arg2: !t<writeonly>) {', // 3
    '    %3 = dispatch.tensor.load %arg1 : !t<readonly> -> tensor<4xf32>', // 4
    '    %4 = linalg.generic ins(%3 : tensor<4xf32>) outs(%3 : tensor<4xf32>) {', // 5
    '    ^bb0(%in: f32, %out: f32):', // 6
    '      %5 = arith.addf %in, %out : f32', // 7
    '      linalg.yield %5 : f32', // 8
    '    } -> tensor<4xf32>', // 9
    '    dispatch.tensor.store %4, %arg2 : tensor<4xf32> -> !t<writeonly>', // 10
    '    flow.return', // 11
    '  }', // 12
    '  %2 = hal.tensor.export %1 : tensor<4xf32>', // 13
    '  util.return %2 : tensor<4xf32>', // 14
    '}', // 15
  ];

  it('draws opened regions as boxes around their bodies, their arguments named in a strip', async () => {
    const graph = buildGraph(DISPATCH.join('\n'));
    const op = (line: number): Node => ({
      kind: 'op',
      op: graph.structure.ops.find((o) => o.startLine === line)!,
    });
    const on = (line: number) => ({ node: op(line), value: undefined, operand: undefined });
    let state = initialState(graph, focusAt(graph, 1, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(openRegion(state, on(2)), on(5));
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      (_, args) => ({
        header: 24,
        minWidth: 100,
        strip: args.length > 0 ? 20 : 0,
        portGap: args.length > 0 ? 60 : 0,
      }),
    );
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    const box = (label: string) => layout.boxes.get(id(label))!;
    const dispatch = id('%1 = flow.dispatch.workgroups');
    const generic = id('%4 = linalg.generic');
    expect([...layout.regions].sort()).toEqual([dispatch, generic].sort());
    const inside = (inner: string, outer: string) => {
      const a = box(inner);
      const b = layout.boxes.get(outer)!;
      return (
        a.x >= b.x &&
        a.y >= b.y &&
        a.x + a.width <= b.x + b.width &&
        a.y + a.height <= b.y + b.height
      );
    };
    for (const label of ['%3 = dispatch.tensor.load', '%4 = linalg.generic'])
      expect(inside(label, dispatch)).toBe(true);
    for (const label of ['%5 = arith.addf', 'linalg.yield'])
      expect(inside(label, generic)).toBe(true);
    expect(inside('%0 = arith.negf', dispatch)).toBe(false);
    // Arguments are not drawn: they are named in their box's strip, under its header.
    for (const label of ['%arg1', '%arg2', '%in', '%out'])
      expect(layout.boxes.has(id(label))).toBe(false);
    expect(layout.strips.get(dispatch)!.map((n) => n.name)).toEqual(['%arg1', '%arg2']);
    expect(layout.strips.get(generic)!.map((n) => n.name)).toEqual(['%in', '%out']);
    // Lines into a box with a strip are far enough apart for the names beside them.
    for (const names of layout.strips.values()) {
      const xs = names.flatMap((n) => (n.x === undefined ? [] : [n.x])).sort((p, q) => p - q);
      xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeGreaterThanOrEqual(60));
    }
    // The last name fits inside its box.
    for (const [owner, names] of layout.strips) {
      const b = layout.boxes.get(owner)!;
      for (const n of names)
        if (n.x !== undefined) expect(n.x + 60).toBeLessThanOrEqual(b.x + b.width);
    }
    const outer = layout.boxes.get(dispatch)!;
    for (const b of [box('%3 = dispatch.tensor.load'), box('%4 = linalg.generic')])
      expect(b.y).toBeGreaterThanOrEqual(outer.y + 24 + 20);
    // A binding ends on the box's top, where the argument's uses start, beside its name.
    const binding = layout.edges.find((e) => e.kind === 'binding' && e.target === id('%arg1'))!;
    const end = binding.points.at(-1)!;
    expect(end.y).toBe(outer.y);
    const name = layout.strips.get(dispatch)!.find((n) => n.id === id('%arg1'))!;
    expect(name.x).toBe(end.x);
    for (const use of layout.edges.filter((e) => e.source === id('%arg1')))
      expect(use.points[0]).toEqual(end);
    // The way out ends on the box's bottom; its users are reached from there.
    const exit = layout.edges.find((e) => e.kind === 'exit' && e.target === dispatch)!;
    expect(exit.points.at(-1)!.y).toBe(outer.y + outer.height);
    const user = layout.edges.find((e) => e.source === dispatch)!;
    expect(user.points[0]!.y).toBe(outer.y + outer.height);
    // The operand drawn to the argument it binds is not drawn to the box as well.
    expect(layout.edges.filter((e) => e.target === dispatch && e.kind !== 'exit')).toEqual([]);
  });

  const FORALL = [
    'func.func @f(%t: tensor<8xf32>) -> tensor<8xf32> {', // 0
    '  %e = tensor.empty() : tensor<8xf32>', // 1
    '  %r = scf.forall (%i) in (8) shared_outs(%arg1 = %e) -> (tensor<8xf32>) {', // 2
    '    %s = tensor.extract_slice %t[%i] [1] [1] : tensor<8xf32> to tensor<1xf32>', // 3
    '    %g = linalg.generic ins(%s : tensor<1xf32>) outs(%s : tensor<1xf32>) {', // 4
    '    ^bb0(%in: f32, %out: f32):', // 5
    '      %a = arith.addf %in, %out : f32', // 6
    '      linalg.yield %a : f32', // 7
    '    } -> tensor<1xf32>', // 8
    '    scf.forall.in_parallel {', // 9
    '      tensor.parallel_insert_slice %g into %arg1[%i] [1] [1] : tensor<1xf32> into tensor<8xf32>', // 10
    '    }', // 11
    '  }', // 12
    '  return %r : tensor<8xf32>', // 13
    '}', // 14
  ];

  it('lays out edges from one open box into another beside it', async () => {
    const graph = buildGraph(FORALL.join('\n'));
    const on = (line: number) => ({
      node: { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! } as const,
      value: undefined,
      operand: undefined,
    });
    let state = initialState(graph, focusAt(graph, 1, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = openRegion(openRegion(openRegion(state, on(2)), on(4)), on(9));
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      (_, args) => ({
        header: 24,
        minWidth: 100,
        strip: args.length > 0 ? 20 : 0,
        portGap: args.length > 0 ? 60 : 0,
      }),
    );
    expect(layout.regions.size).toBe(3);
    const generic = model.nodes.find((n) => n.label === '%g = linalg.generic')!.id;
    const insert = model.nodes.find((n) =>
      n.summary.startsWith('tensor.parallel_insert_slice'),
    )!.id;
    const edge = layout.edges.find((e) => e.source === generic && e.target === insert)!;
    // From the generic box's bottom to the insert, inside the in_parallel box.
    const from = layout.boxes.get(generic)!;
    expect(edge.points[0]!.y).toBe(from.y + from.height);
    expect(edge.points.at(-1)!.y).toBe(layout.boxes.get(insert)!.y);
    for (const e of layout.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
  });

  it('brings each edge into a box across its border on a line of its own', async () => {
    const text = [
      'func.func @f(%a: tensor<4xf32>, %b: tensor<4xf32>, %c: tensor<4xf32>) -> tensor<4xf32> {', // 0
      '  %0 = flow.dispatch.region -> (tensor<4xf32>) {', // 1
      '    %1 = linalg.matmul ins(%a, %b : tensor<4xf32>, tensor<4xf32>) outs(%c : tensor<4xf32>) -> tensor<4xf32>', // 2
      '    flow.return %1 : tensor<4xf32>', // 3
      '  }', // 4
      '  return %0 : tensor<4xf32>', // 5
      '}', // 6
    ];
    const graph = buildGraph(text.join('\n'));
    const on = (line: number) => ({
      node: { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! } as const,
      value: undefined,
      operand: undefined,
    });
    let state = initialState(graph, focusAt(graph, 0, 13)!); // %a
    state = expandProducers(graph, openRegion(state, on(1)), on(2));
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      (_, args) => ({
        header: 24,
        minWidth: 100,
        strip: args.length > 0 ? 20 : 0,
        portGap: args.length > 0 ? 60 : 0,
      }),
    );
    const matmul = model.nodes.find((n) => n.label === '%1 = linalg.matmul')!.id;
    const top = layout.boxes.get(
      model.nodes.find((n) => n.label === '%0 = flow.dispatch.region')!.id,
    )!.y;
    const into = layout.edges.filter((e) => e.target === matmul);
    expect(into).toHaveLength(3);
    // Where each crosses the box's top: never the same place for two of them.
    const crossings = into.map((e) => e.points.find((p) => p.y === top)!.x);
    expect(new Set(crossings).size).toBe(3);
  });
  it('brings a value used several times inside a box across its border once', async () => {
    const text = [
      'func.func @f(%a: tensor<4xf32>) -> tensor<4xf32> {', // 0
      '  %0 = flow.dispatch.region -> (tensor<4xf32>) {', // 1
      '    %1 = arith.addf %a, %a : tensor<4xf32>', // 2
      '    %2 = arith.mulf %a, %1 : tensor<4xf32>', // 3
      '    flow.return %2 : tensor<4xf32>', // 4
      '  }', // 5
      '  return %0 : tensor<4xf32>', // 6
      '}', // 7
    ];
    const graph = buildGraph(text.join('\n'));
    const on = (line: number) => ({
      node: { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! } as const,
      value: undefined,
      operand: undefined,
    });
    let state = initialState(graph, focusAt(graph, 0, 13)!); // %a
    state = expandLevels(graph, openRegion(state, on(1)), state.focus!.node, 'consumers', 'all');
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      (_, args) => ({
        header: 24,
        minWidth: 100,
        strip: args.length > 0 ? 20 : 0,
        portGap: args.length > 0 ? 60 : 0,
      }),
    );
    const region = model.nodes.find((n) => n.label === '%0 = flow.dispatch.region')!.id;
    const top = layout.boxes.get(region)!.y;
    const into = layout.edges.filter(
      (e) => e.source === model.nodes.find((n) => n.label === '%a')!.id && e.target !== region,
    );
    expect(into.length).toBeGreaterThanOrEqual(2);
    const crossings = into.map((e) => e.points.find((p) => p.y === top)!.x);
    expect(new Set(crossings).size).toBe(1);
  });

  it('draws a loop-carried value out of the loop box and back in at its argument', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %s: index) -> f32 {', // 0
        '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
        '    %m = arith.mulf %acc, %x : f32', // 2
        '    %next = arith.addf %m, %x : f32', // 3
        '    scf.yield %next : f32', // 4
        '  }', // 5
        '  %out = arith.negf %r : f32', // 6
        '  return %out : f32', // 7
        '}', // 8
      ].join('\n'),
    );
    const loop: Node = { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === 1)! };
    let state = initialState(graph, focusAt(graph, 6, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = openRegion(state, { node: loop, value: undefined, operand: undefined });
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      (_, args) => ({
        header: 24,
        minWidth: 100,
        strip: args.length > 0 ? 20 : 0,
        portGap: args.length > 0 ? 60 : 0,
      }),
    );
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    const box = layout.boxes.get(id('%r = scf.for'))!;
    const carried = layout.edges.find((e) => e.source === id('%next = arith.addf'))!;
    expect(carried).toMatchObject({ target: id('%acc'), kind: 'binding', value: '%next' });
    const ys = carried.points.map((p) => p.y);
    // Out through the box's bottom, round, and in at the argument's port on its top.
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(box.y + box.height);
    expect(ys[ys.length - 1]).toBeCloseTo(box.y, 0);
  });
});
