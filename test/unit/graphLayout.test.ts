import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  expandLevels,
  expandProducers,
  expandRegions,
  hideNode,
  openRegion,
  pinNode,
  wholeGraph,
} from '../../src/core/nav/actions';
import { type Node, nodeOfValue } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { type Box, layoutGraph, type Point, type StripName } from '../../src/webview/layout';
import {
  junctionNameSize,
  NAME_GAP,
  nameStarts,
  nodeSize,
  regionFrame,
} from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';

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
    // %a is named on the function's box, not drawn.
    const ops = model.nodes.filter((n) => n.kind === 'op');
    expect(model.boxes).toHaveLength(1);
    expect([...layout.boxes.keys()].sort()).toEqual(
      [...ops, ...model.boxes].map((n) => n.id).sort(),
    );
    expect(layout.edges).toHaveLength(model.edges.length);
    for (const edge of layout.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      expect(edge.points[0]!.y).toBeLessThan(layout.boxes.get(edge.target)!.y);
      expect(edge.points.at(-1)!.y).toBeCloseTo(layout.boxes.get(edge.target)!.y, 0);
    }
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it('drops edges to nodes the model does not have', async () => {
    const model = {
      nodes: [],
      boxes: [],
      edges: [
        {
          source: 'op:1',
          target: 'op:2',
          kind: 'use' as const,
          value: '%0',
          operand: undefined,
          bound: undefined,
          as: undefined,
          section: undefined,
          loop: undefined,
        },
      ],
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
    const on = (line: number) => ({
      node: op(line),
      value: undefined,
      operand: undefined,
    });
    let state = initialState(graph, focusAt(graph, 1, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(graph, openRegion(graph, state, on(2)), on(5));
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
    // Lines into a box with a strip are far enough apart for the names beside them; an op with
    // ins and outs places its own in its cells.
    expect([...layout.cells.keys()]).toEqual([generic]);
    const plain = [...layout.strips].filter(([owner]) => !layout.cells.has(owner));
    for (const [, names] of plain) {
      const xs = names.flatMap((n) => (n.x === undefined ? [] : [n.x])).sort((p, q) => p - q);
      xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeGreaterThanOrEqual(60));
    }
    // The last name fits inside its box.
    for (const [owner, names] of plain) {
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
    state = openRegion(graph, openRegion(graph, openRegion(graph, state, on(2)), on(4)), on(9));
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
    state = expandProducers(graph, openRegion(graph, state, on(1)), on(2));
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
    state = expandLevels(
      graph,
      openRegion(graph, state, on(1)),
      state.focus!.node,
      'consumers',
      'all',
    );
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

  it('makes an open box at least as wide as its header, and no taller than its body needs', async () => {
    const text = [
      'func.func @f(%a: tensor<4xf32>) -> tensor<4xf32> {', // 0
      '  %0 = flow.dispatch.region -> (tensor<4xf32>) {', // 1
      '    %1 = scf.for %i = %a to %a step %a iter_args(%acc = %a) -> (tensor<4xf32>) {', // 2
      '      %2 = arith.negf %acc : tensor<4xf32>', // 3
      '      scf.yield %2 : tensor<4xf32>', // 4
      '    }', // 5
      '    flow.return %1 : tensor<4xf32>', // 6
      '  }', // 7
      '  return %0 : tensor<4xf32>', // 8
      '}', // 9
    ];
    const graph = buildGraph(text.join('\n'));
    const on = (line: number) => ({
      node: { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! } as const,
      value: undefined,
      operand: undefined,
    });
    let state = initialState(graph, focusAt(graph, 0, 13)!); // %a
    state = openRegion(graph, openRegion(graph, state, on(1)), on(2));
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    const model = graphModel(graph, state);
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    const outer = id('%0 = flow.dispatch.region');
    const inner = id('%1 = scf.for');
    const widths = new Map([
      [outer, 600],
      [inner, 500],
    ]);
    const place = (minWidth: (id: string) => number) =>
      layoutGraph(
        model,
        () => ({ width: 40, height: 24 }),
        new ELK(),
        (n, args) => ({
          header: 24,
          minWidth: 'owner' in n ? 0 : minWidth(n.id),
          strip: args.length > 0 ? 20 : 0,
          portGap: args.length > 0 ? 30 : 0,
        }),
      );
    const narrow = await place(() => 0);
    const layout = await place((box) => widths.get(box)!);
    expect([...layout.regions].sort()).toEqual([outer, inner].sort());
    for (const [box, width] of widths) {
      // The body alone is narrower than the header.
      expect(narrow.boxes.get(box)!.width).toBeLessThan(width);
      expect(layout.boxes.get(box)!.width).toBeGreaterThanOrEqual(width);
      expect(layout.boxes.get(box)!.height).toBeLessThan(width);
    }
  });

  it('makes an open box with only arguments to show at least as wide as its header', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %lb: index, %ub: index, %s: index) -> f32 {', // 0
        '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
        '    %m = arith.negf %acc : f32', // 2
        '    scf.yield %m : f32', // 3
        '  }', // 4
        '  return %r : f32', // 5
        '}', // 6
      ].join('\n'),
    );
    const loop: Node = { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === 1)! };
    let state = initialState(graph, focusAt(graph, 1, 3)!); // %r
    state = openRegion(graph, state, {
      node: loop,
      value: undefined,
      operand: undefined,
    });
    const { nodes, edges } = graphModel(graph, state);
    const shown = nodes.filter((n) => ['%r = scf.for', '%acc'].includes(n.label));
    expect(shown).toHaveLength(2);
    const layout = await layoutGraph(
      { nodes: shown, boxes: [], edges },
      () => ({ width: 40, height: 24 }),
      new ELK(),
      () => ({ header: 24, minWidth: 300, strip: 20, portGap: 30 }),
    );
    const box = layout.boxes.get(shown.find((n) => n.kind === 'op')!.id)!;
    expect([...layout.regions]).toHaveLength(1);
    expect(box.width).toBeGreaterThanOrEqual(300);
  });

  it('draws a loop-carried value up inside the loop box to its argument’s line', async () => {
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
    state = openRegion(graph, state, {
      node: loop,
      value: undefined,
      operand: undefined,
    });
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
    // From the yield carrying it back.
    const carried = layout.edges.find((e) => e.target === id('%acc') && e.value === '%next')!;
    expect(carried).toMatchObject({ source: id('scf.yield'), kind: 'carry' });
    // Round inside the box, up to the argument's line under the strip.
    for (const p of carried.points) {
      expect(p.x).toBeGreaterThanOrEqual(box.x);
      expect(p.x).toBeLessThanOrEqual(box.x + box.width);
      expect(p.y).toBeGreaterThanOrEqual(box.y + 24 + 20);
      expect(p.y).toBeLessThan(box.y + box.height);
    }
    const use = layout.edges.find((e) => e.source === id('%acc'))!;
    expect(onPath(use.points, carried.points.at(-1)!)).toBe(true);
  });

  it('lays out an open scf.while in two sections side by side, before left of do', async () => {
    const graph = buildGraph(
      [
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
      ].join('\n'),
    );
    const loop: Node = { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === 1)! };
    let state = initialState(graph, focusAt(graph, 6, 5)!); // %next
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(graph, state, {
      node: loop,
      value: undefined,
      operand: undefined,
    });
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      (n, args) => ({
        header: 24,
        label: 'owner' in n ? 60 : 0,
        minWidth: 100,
        strip: args.length > 0 ? 20 : 0,
        portGap: args.length > 0 ? 60 : 0,
      }),
    );
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    const sections = [...layout.sections].map(([key, s]) => ({
      ...s,
      box: layout.boxes.get(key)!,
    }));
    expect(sections.map((s) => [s.owner, s.index, s.name])).toEqual([
      [id('%res = scf.while'), 0, 'before'],
      [id('%res = scf.while'), 1, 'do'],
    ]);
    const [before, after] = sections.map((s) => s.box) as [Box, Box];
    // before stands left of do, their tops level, both inside the loop's box.
    expect(before.x + before.width).toBeLessThan(after.x);
    expect(after.y).toBeCloseTo(before.y, 0);
    const box = layout.boxes.get(id('%res = scf.while'))!;
    for (const s of [before, after]) expect(within(s, box)).toBe(true);
    // Each region's argument is named in its own section's strip.
    const functions = model.boxes.map((b) => b.id);
    expect([...layout.strips.keys()]).toEqual([...functions, ...layout.sections.keys()]);
    const edge = (source: string, target: string) =>
      layout.edges.find((e) => e.source === id(source) && e.target === id(target))!;
    const last = (e: { points: Point[] }) => e.points[e.points.length - 1]!;
    // The condition passes %arg1 into do: up through the gap, and down into do's top.
    const into = edge('scf.condition', '%arg2');
    expect(into).toMatchObject({ kind: 'carry', value: '%arg1' });
    expectCarried(into.points, before, after, box);
    const gap = (p: Point) => p.x > before.x + before.width && p.x < after.x;
    const up = into.points.findIndex((p, i) => {
      const next = into.points[i + 1];
      return next !== undefined && gap(p) && p.x === next.x && next.y < after.y && p.y > after.y;
    });
    expect(up).toBeGreaterThan(-1);
    // The yield carries %next back into before, out of do's bottom and round.
    const back = edge('scf.yield', '%arg1');
    expect(back).toMatchObject({ kind: 'carry', value: '%next' });
    expectCarried(back.points, after, before, box);
    // The start value comes in at the loop's top, straight into before.
    const start = layout.edges.find((e) => e.target === id('%arg1') && e.value === '%init')!;
    expect(start.points.some((p) => Math.abs(p.y - box.y) < 0.5)).toBe(true);
    expect(last(start).y).toBeCloseTo(before.y, 0);
    expect(crossesAny(start.points, [before, after])).toBe(false);
    // The exit ends where the line to the result's user starts, at the loop's bottom.
    const exit = edge('scf.condition', '%res = scf.while');
    const use = edge('%res = scf.while', '%out = arith.negf');
    expect(exit.kind).toBe('exit');
    expect(last(exit)).toEqual(use.points[0]);
    expect(last(exit).y).toBeCloseTo(box.y + box.height, 0);
    expect(layout.edges.some((e) => e.source === id('scf.yield') && e.kind === 'exit')).toBe(false);
  });

  it('sets the scf.while of the whole loop graph side by side, every region open', async () => {
    const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));
    const state = expandRegions(graph, wholeGraph(graph, initialState(graph, undefined)), 'all');
    const model = graphModel(graph, state);
    const metrics = { measure: (text: string) => text.length * 8.4, lineHeight: 18 };
    const layout = await layoutGraph(
      model,
      (node, loopVariable) => nodeSize(node, metrics, loopVariable),
      new ELK(),
      (node, names, loose) => regionFrame(node, metrics, names, loose),
      (name) => junctionNameSize(name, metrics),
    );
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    const loop = id('%w = scf.while');
    const [before, after] = [...layout.sections]
      .filter(([, s]) => s.owner === loop)
      .map(([key]) => layout.boxes.get(key)!) as [Box, Box];
    expect(before.x + before.width).toBeLessThan(after.x);
    expect(after.y).toBeCloseTo(before.y, 0);
    // The loop is no taller than its taller section and the room round them.
    const box = layout.boxes.get(loop)!;
    expect(box.height).toBeLessThan(before.height + after.height);
    const edge = (source: string, target: string) =>
      layout.edges.find((e) => e.source === id(source) && e.target === id(target))!;
    expectCarried(edge('scf.condition', '%u').points, before, after, box);
    const yields = model.nodes.filter((n) => n.label === 'scf.yield').map((n) => n.id);
    const back = layout.edges.find((e) => yields.includes(e.source) && e.target === id('%v'))!;
    expectCarried(back.points, after, before, box);
  });

  describe('an open scf.while nested in a loop', () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %x: f32, %lim: f32, %lb: index, %ub: index, %st: index) -> f32 {', // 0
        '  %r = scf.for %i = %lb to %ub step %st iter_args(%acc = %init) -> (f32) {', // 1
        '    %w:2 = scf.while (%v = %acc, %t = %x) : (f32, f32) -> (f32, f32) {', // 2
        '      %c = arith.cmpf olt, %v, %lim : f32', // 3
        '      scf.condition(%c) %v, %t : f32, f32', // 4
        '    } do {', // 5
        '    ^bb0(%u: f32, %k: f32):', // 6
        '      %d = arith.mulf %u, %x : f32', // 7
        '      scf.yield %d, %k : f32, f32', // 8
        '    }', // 9
        '    %s = arith.addf %w#0, %w#1 : f32', // 10
        '    scf.yield %s : f32', // 11
        '  }', // 12
        '  return %r : f32', // 13
        '}', // 14
      ].join('\n'),
    );
    const metrics = { measure: (text: string) => text.length * 8.4, lineHeight: 18 };
    const terminator = (line: number): Node => ({
      kind: 'op',
      op: graph.structure.ops.find((o) => o.startLine === line)!,
    });

    it.each([
      ['both terminators', []],
      ['scf.condition hidden', [4]],
      ['scf.yield hidden', [8]],
      ['both terminators hidden', [4, 8]],
    ])('stands side by side with %s', async (_, hidden) => {
      const whole = expandRegions(graph, wholeGraph(graph, initialState(graph, undefined)), 'all');
      const state = hidden.reduce(
        (s, line) =>
          hideNode(graph, s, { node: terminator(line), value: undefined, operand: undefined }),
        whole,
      );
      const model = graphModel(graph, state);
      const layout = await layoutGraph(
        model,
        (node, loopVariable) => nodeSize(node, metrics, loopVariable),
        new ELK(),
        (node, names, loose) => regionFrame(node, metrics, names, loose),
        (name) => junctionNameSize(name, metrics),
      );
      const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
      const loop = id('%w:2 = scf.while');
      const [before, after] = [...layout.sections]
        .filter(([, s]) => s.owner === loop)
        .map(([key]) => layout.boxes.get(key)!) as [Box, Box];
      expect(before.x + before.width).toBeLessThan(after.x);
      expect(after.y).toBeCloseTo(before.y, 0);
      const box = layout.boxes.get(loop)!;
      expect(within(box, layout.boxes.get(id('%r = scf.for'))!)).toBe(true);
      // Each value carried between the regions, both ways, keeps to the loop's box.
      const args = (names: string[]) => names.map(id);
      const carried = (targets: string[]) =>
        layout.edges.filter((e) => e.kind === 'carry' && args(targets).includes(e.target));
      const forth = carried(['%u', '%k']);
      const round = carried(['%v', '%t']).filter((e) => !['%acc', '%x'].includes(e.value));
      expect(forth).toHaveLength(2);
      expect(round).toHaveLength(2);
      for (const e of forth) expectCarried(e.points, before, after, box);
      for (const e of round) expectCarried(e.points, after, before, box);
    });
  });

  it('lays out an open scf.if in then and else sections', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%c: i1, %p: f32, %q: f32) -> f32 {', // 0
        '  %r = scf.if %c -> (f32) {', // 1
        '    %a = arith.addf %p, %q : f32', // 2
        '    scf.yield %a : f32', // 3
        '  } else {', // 4
        '    %b = arith.mulf %p, %q : f32', // 5
        '    scf.yield %b : f32', // 6
        '  }', // 7
        '  %out = arith.negf %r : f32', // 8
        '  return %out : f32', // 9
        '}', // 10
      ].join('\n'),
    );
    const branch: Node = { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === 1)! };
    let state = initialState(graph, focusAt(graph, 8, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = openRegion(graph, state, {
      node: branch,
      value: undefined,
      operand: undefined,
    });
    const model = graphModel(graph, state);
    const layout = await layoutGraph(model, () => ({ width: 100, height: 24 }), new ELK());
    expect([...layout.sections.values()].map((s) => s.name)).toEqual(['then', 'else']);
    // Both yields leave through the one port of %r, where its user's line starts.
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    const ends = layout.edges
      .filter((e) => e.kind === 'exit')
      .map((e) => e.points[e.points.length - 1]);
    const start = layout.edges.find((e) => e.source === id('%r = scf.if'))!.points[0];
    expect(ends).toEqual([start, start]);
  });

  it('sends a value a terminator passes two ways out once, splitting at a junction', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %st: index) -> f32 {', // 0
        '  %zero = arith.constant 0.0 : f32', // 1
        '  %r:2 = scf.for %i = %lb to %ub step %st iter_args(%acc = %init, %sum = %zero) -> (f32, f32) {', // 2
        '    %next = arith.addf %acc, %x : f32', // 3
        '    %s = arith.addf %sum, %next : f32', // 4
        '    scf.yield %next, %s : f32, f32', // 5
        '  }', // 6
        '  %out = arith.addf %r#0, %r#1 : f32', // 7
        '  return %out : f32', // 8
        '}', // 9
      ].join('\n'),
    );
    const loop: Node = { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === 2)! };
    let state = initialState(graph, focusAt(graph, 5, 4)!); // scf.yield
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(graph, state, {
      node: loop,
      value: undefined,
      operand: undefined,
    });
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      undefined,
      (name) => ({ width: name.length * 8, height: 16 }),
    );
    const yieldId = model.nodes.find((n) => n.label === 'scf.yield')!.id;
    const yieldBox = layout.boxes.get(yieldId)!;
    // One named line per value: each goes out to its result and back to its argument.
    const passed = layout.labels.filter((l) => layout.edges[l.edges[0]!]!.source === yieldId);
    expect(passed.map((l) => l.text)).toEqual(['%next', '%s']);
    for (const { text, box, edges: indices } of passed) {
      const edges = indices.map((i) => layout.edges[i]!);
      expect(edges.map((e) => e.kind).sort()).toEqual(['carry', 'exit']);
      // They leave the yield's bottom together, from the one point, and pass the dot.
      const start = edges[0]!.points[0]!;
      const dot = layout.dots.find((d) => d.edges.join() === indices.join())!;
      expect(start.y).toBeCloseTo(yieldBox.y + yieldBox.height, 0);
      for (const edge of edges) {
        expect(edge.points[0]).toEqual(start);
        expect(edge.points[edge.branch]).toEqual(dot.at);
      }
      // The dot is below the yield, with room kept there for the value's name.
      expect(dot.at.y).toBeGreaterThan(start.y);
      expect(box).toMatchObject({ width: text.length * 8, height: 16 });
      expect(box.y).toBeGreaterThanOrEqual(yieldBox.y + yieldBox.height - 0.5);
    }
  });

  it('splits the value scf.condition passes between the do region and the loop result', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %lim: f32) -> f32 {', // 0
        '  %res = scf.while (%arg1 = %init) : (f32) -> f32 {', // 1
        '    %c = arith.cmpf olt, %arg1, %lim : f32', // 2
        '    scf.condition(%c) %arg1 : f32', // 3
        '  } do {', // 4
        '  ^bb0(%arg2: f32):', // 5
        '    %next = arith.addf %arg2, %arg2 : f32', // 6
        '    scf.yield %next : f32', // 7
        '  }', // 8
        '  return %res : f32', // 9
        '}', // 10
      ].join('\n'),
    );
    const loop: Node = { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === 1)! };
    let state = initialState(graph, focusAt(graph, 3, 4)!);
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    state = expandLevels(graph, state, state.focus!.node, 'consumers', 'all');
    state = openRegion(graph, state, {
      node: loop,
      value: undefined,
      operand: undefined,
    });
    const model = graphModel(graph, state);
    const layout = await layoutGraph(model, () => ({ width: 100, height: 24 }), new ELK());
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    // The yield passes %next one way only, back round the loop: it isn't named, and has no dot.
    expect(layout.labels.map((l) => l.text)).toEqual(['%arg1']);
    const from = (dot: { edges: number[] }) => layout.edges[dot.edges[0]!]!.source;
    const dots = layout.dots.filter((d) => from(d) === id('scf.condition'));
    expect(dots).toHaveLength(1);
    const targets = dots[0]!.edges.map((i) => layout.edges[i]!.target).sort();
    expect(targets).toEqual([id('%arg2'), id('%res = scf.while')].sort());
    expect(layout.dots.some((d) => from(d) === id('scf.yield'))).toBe(false);
  });

  /** Two loops, one in the other, sharing their start and step. */
  const NESTED = [
    'func.func @f(%t: tensor<?x?xf32>, %init: f32, %rows: index, %cols: index) -> f32 {', // 0
    '  %c0 = arith.constant 0 : index', // 1
    '  %c1 = arith.constant 1 : index', // 2
    '  %r = scf.for %i = %c0 to %rows step %c1 iter_args(%acc = %init) -> (f32) {', // 3
    '    %row = scf.for %j = %c0 to %cols step %c1 iter_args(%sum = %acc) -> (f32) {', // 4
    '      %e = tensor.extract %t[%i, %j] : tensor<?x?xf32>', // 5
    '      %s = arith.addf %sum, %e : f32', // 6
    '      scf.yield %s : f32', // 7
    '    }', // 8
    '    scf.yield %row : f32', // 9
    '  }', // 10
    '  return %r : f32', // 11
    '}', // 12
  ];

  async function nested(change: (graph: SsaGraph, state: NavState) => NavState = (_, s) => s) {
    const graph = buildGraph(NESTED.join('\n'));
    let state = initialState(graph, focusAt(graph, 3, 3)!);
    state = expandLevels(graph, state, state.focus!.node, 'producers', 'all');
    for (const line of [3, 4]) {
      const op = graph.structure.ops.find((o) => o.startLine === line)!;
      state = openRegion(graph, state, {
        node: { kind: 'op', op },
        value: undefined,
        operand: undefined,
      });
    }
    const model = graphModel(graph, change(graph, state));
    const layout = await layoutGraph(
      model,
      (_, loopVariable) => ({ width: loopVariable ? 60 : 100, height: 24 }),
      new ELK(),
      (_, names) => ({
        header: 24,
        minWidth: 100,
        strip: names.length > 0 ? 20 : 0,
        portGap: names.length > 0 ? 60 : 0,
      }),
    );
    const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
    return { layout, id };
  }

  it("joins each loop's start, step and end into its variable, also from shared constants", async () => {
    const { layout, id } = await nested();
    const loops = [
      ['%r = scf.for', '%i', '%acc'],
      ['%row = scf.for', '%j', '%sum'],
    ] as const;
    expect(layout.joins.map((j) => j.variable)).toEqual([id('%i'), id('%j')]);
    for (const [label, name, carried] of loops) {
      const box = layout.boxes.get(id(label))!;
      const variable = layout.boxes.get(id(name))!;
      // The variable is a node in the box; the other arguments stay in its strip.
      expect(variable.width).toBe(60);
      expect(variable.y).toBeGreaterThan(box.y + 24 + 20);
      expect(variable.y + variable.height).toBeLessThan(box.y + box.height);
      expect(layout.strips.get(id(label))!.map((n) => n.name)).toEqual([carried]);
      // Each line crosses the box's top beside its name, with room for it.
      const bounds = layout.bounds.filter((b) => b.box === id(label));
      expect(bounds.map((b) => b.role).sort()).toEqual(['end', 'start', 'step']);
      const xs = [...bounds.map((b) => b.x), layout.strips.get(id(label))![0]!.x!];
      xs.sort((a, b) => a - b);
      // ELK spaces them by the gap, give or take rounding.
      xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeGreaterThan(60 - 1e-6));
      // They end at one point on the variable's top, meeting at the dot above it.
      const join = layout.joins.find((j) => j.variable === id(name))!;
      expect(join.edges).toEqual(bounds.map((b) => b.edge));
      const ends = bounds.map((b) => layout.edges[b.edge]!.points.at(-1)!);
      expect(ends[0]!.y).toBeCloseTo(variable.y, 0);
      for (const end of ends) expect(end).toEqual(ends[0]);
      for (const b of bounds) {
        expect(onPath(layout.edges[b.edge]!.points, { x: b.x, y: box.y })).toBe(true);
        expect(onPath(layout.edges[b.edge]!.points, join.at!)).toBe(true);
      }
      expect(join.at!.y).toBeLessThan(variable.y);
      expect(join.at!.y).toBeGreaterThan(box.y + 24 + 20);
    }
  });

  it('gives each start, step and end the node of the value it is set to', async () => {
    const { layout, id } = await nested();
    const set = (loop: string) =>
      Object.fromEntries(
        layout.bounds.filter((b) => b.box === id(loop)).map((b) => [b.role, [b.value, b.node]]),
      );
    const c0 = ['%c0', id('%c0 = arith.constant')];
    const c1 = ['%c1', id('%c1 = arith.constant')];
    // The two loops share their start and step.
    expect(set('%r = scf.for')).toEqual({ start: c0, step: c1, end: ['%rows', id('%rows')] });
    expect(set('%row = scf.for')).toEqual({ start: c0, step: c1, end: ['%cols', id('%cols')] });
  });

  it('names no start, step or end of a loop drawn without its variable: its lines end at its box', async () => {
    const { layout, id } = await nested((graph, state) => {
      const value = graph.values.find((v) => v.name === '%i')!;
      return hideNode(graph, state, {
        node: nodeOfValue(value),
        value: undefined,
        operand: undefined,
      });
    });
    const outer = id('%r = scf.for');
    expect(layout.joins.map((j) => j.variable)).toEqual([id('%j')]);
    expect(layout.bounds.map((b) => b.box)).not.toContain(outer);
    const end = layout.edges.find((e) => e.source === id('%rows') && e.target === outer)!;
    expect(end.points.at(-1)!.y).toBe(layout.boxes.get(outer)!.y);
  });

  it("joins a single bound without a dot, and leaves a loop's variable in the strip without any", async () => {
    const hide = (names: string[]) => (graph: SsaGraph, state: NavState) =>
      names.reduce((s, name) => {
        const value = graph.values.find((v) => v.name === name)!;
        return hideNode(graph, s, {
          node: nodeOfValue(value),
          value: undefined,
          operand: undefined,
        });
      }, state);
    const one = await nested(hide(['%c0', '%c1']));
    const join = one.layout.joins.find((j) => j.variable === one.id('%i'))!;
    expect(join).toMatchObject({ at: undefined });
    expect(join.edges).toHaveLength(1);
    const none = await nested(hide(['%c0', '%c1', '%rows', '%cols']));
    expect(none.layout.joins).toEqual([]);
    expect(none.layout.strips.get(none.id('%r = scf.for'))!.map((n) => n.name)).toEqual([
      '%i',
      '%acc',
    ]);
  });

  describe('arguments nothing uses', () => {
    const graph = buildGraph(
      [
        'func.func @f(%x: f32, %w: f32, %unused: f32, %other: f32, %last: f32) -> f32 {',
        '  %0 = arith.mulf %x, %w : f32',
        '  return %0 : f32',
        '}',
      ].join('\n'),
    );
    const metrics = { measure: (text: string) => text.length * 8.4, lineHeight: 18 };
    const argument = (name: string) => ({
      node: nodeOfValue(graph.values.find((v) => v.name === name)!),
      value: undefined,
      operand: undefined,
    });
    const whole = (column?: number) =>
      wholeGraph(
        graph,
        initialState(graph, column === undefined ? undefined : focusAt(graph, 0, column)),
      );
    async function strip(state: NavState) {
      const model = graphModel(graph, state);
      const layout = await layoutGraph(
        model,
        (node, loopVariable) => nodeSize(node, metrics, loopVariable),
        new ELK(),
        (node, names, loose) => regionFrame(node, metrics, names, loose),
      );
      const [[id, names]] = [...layout.strips] as [[string, StripName[]]];
      const box = layout.boxes.get(id)!;
      const starts = nameStarts(names, [], box.x, metrics);
      const placed = names
        .map(({ name }, i) => ({ name, from: starts[i]!, to: starts[i]! + metrics.measure(name) }))
        .sort((a, b) => a.from - b.from);
      for (const { name, from, to } of placed) {
        expect(from, name).toBeGreaterThan(box.x);
        expect(to, name).toBeLessThan(box.x + box.width);
      }
      placed.slice(1).forEach((p, i) => expect(p.from).toBeGreaterThan(placed[i]!.to));
      return names.map((n) => n.name);
    }

    it('are not named', async () => {
      expect(await strip(whole())).toEqual(['%x', '%w']);
    });

    it('are named, inside the box, when in focus or pinned', async () => {
      const focused = whole('func.func @f(%x: f32, %w: f32, %'.length);
      expect(focused.focus?.value?.name).toBe('%unused');
      expect(await strip(focused)).toEqual(['%x', '%w', '%unused']);
      const pinned = pinNode(graph, pinNode(graph, focused, argument('%other')), argument('%last'));
      expect(await strip(pinned)).toEqual(['%x', '%w', '%unused', '%other', '%last']);
      // With nothing else in the box, too.
      const alone = ['%x', '%w'].reduce(
        (state, name) => hideNode(graph, state, argument(name)),
        pinned,
      );
      expect(await strip(alone)).toEqual(['%unused', '%other', '%last']);
    });
  });

  it.each([7.8, 8.4, 9.6, 10.2])(
    'overlaps no two names in a strip, with characters %f px wide',
    async (charWidth) => {
      const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));
      const whole = wholeGraph(graph, initialState(graph, undefined));
      const model = graphModel(graph, expandRegions(graph, whole, 'all'));
      const metrics = { measure: (text: string) => text.length * charWidth, lineHeight: 18 };
      const layout = await layoutGraph(
        model,
        (node, loopVariable) => nodeSize(node, metrics, loopVariable),
        new ELK(),
        (node, names, loose) => regionFrame(node, metrics, names, loose),
        (name) => junctionNameSize(name, metrics),
      );
      const boxes = new Set([...layout.strips.keys(), ...layout.bounds.map((b) => b.box)]);
      // func.func, both scf.for and both regions of scf.while.
      expect(boxes.size).toBe(5);
      const overlaps: string[] = [];
      for (const box of boxes) {
        const names = [
          ...(layout.strips.get(box) ?? []).flatMap(({ name, x }) =>
            x === undefined ? [] : [{ name, x }],
          ),
          ...layout.bounds.filter((b) => b.box === box).map(({ role, x }) => ({ name: role, x })),
        ].sort((a, b) => a.x - b.x);
        names.slice(1).forEach((next, i) => {
          const { name, x } = names[i]!;
          // A name starts after its own line, and ends before the next one.
          if (x + NAME_GAP + metrics.measure(name) > next.x) overlaps.push(`${name} ${next.name}`);
        });
      }
      expect(overlaps).toEqual([]);
    },
  );
});

/** Whether a point lies on a path of horizontal and vertical segments. */
function onPath(points: { x: number; y: number }[], p: { x: number; y: number }): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const between = (v: number, a: number, b: number) =>
    v >= Math.min(a, b) - 0.5 && v <= Math.max(a, b) + 0.5;
  return points.some((a, i) => {
    const b = points[i + 1];
    if (!b) return false;
    return (
      (near(a.x, b.x) && near(p.x, a.x) && between(p.y, a.y, b.y)) ||
      (near(a.y, b.y) && near(p.y, a.y) && between(p.x, a.x, b.x))
    );
  });
}

/** Whether `a` lies in `b`. */
function within(a: Box, b: Box): boolean {
  return (
    a.x >= b.x - 0.5 &&
    a.y >= b.y - 0.5 &&
    a.x + a.width <= b.x + b.width + 0.5 &&
    a.y + a.height <= b.y + b.height + 0.5
  );
}

/** Whether a line of level and upright runs passes through the inside of one of `boxes`. */
function crossesAny(points: readonly Point[], boxes: readonly Box[]): boolean {
  return points.some((a, i) => {
    const b = points[i + 1];
    return b !== undefined && boxes.some((box) => runThrough(a, b, box));
  });
}

function runThrough(a: Point, b: Point, box: Box): boolean {
  const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [top, bottom] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  return (
    right > box.x + 0.5 &&
    left < box.x + box.width - 0.5 &&
    bottom > box.y + 0.5 &&
    top < box.y + box.height - 0.5
  );
}

/**
 * A line carried from one section of a loop to the other: once out of the
 * one it starts in, it runs through neither, never leaves the loop's box,
 * and comes down into the other's top.
 */
function expectCarried(points: readonly Point[], from: Box, to: Box, loop: Box): void {
  const out = points.findIndex((p, i) => i > 0 && !within({ ...p, width: 0, height: 0 }, from));
  const rest = points.slice(Math.max(0, out - 1));
  const onBorder = (p: Point) =>
    Math.abs(p.y - from.y) < 0.5 || Math.abs(p.y - from.y - from.height) < 0.5;
  expect(onBorder(rest[0]!)).toBe(true);
  expect(crossesAny(rest, [from, to])).toBe(false);
  for (const p of points) expect(within({ ...p, width: 0, height: 0 }, loop)).toBe(true);
  const [above, end] = points.slice(-2) as [Point, Point];
  expect(end.y).toBeCloseTo(to.y, 0);
  expect(above.x).toBeCloseTo(end.x, 0);
  expect(above.y).toBeLessThan(end.y);
}
