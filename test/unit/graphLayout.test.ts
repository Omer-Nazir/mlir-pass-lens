import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandLevels, openRegion } from '../../src/core/nav/actions';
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
    state = expandLevels(graph, state, state.focus.node, 'consumers', 'all');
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

  it('draws opened regions as boxes around their bodies, arguments at the top', async () => {
    const graph = buildGraph(DISPATCH.join('\n'));
    const op = (line: number): Node => ({
      kind: 'op',
      op: graph.structure.ops.find((o) => o.startLine === line)!,
    });
    const on = (line: number) => ({ node: op(line), value: undefined, operand: undefined });
    let state = initialState(graph, focusAt(graph, 1, 3)!);
    state = expandLevels(graph, state, state.focus.node, 'consumers', 'all');
    state = openRegion(openRegion(state, on(2)), on(5));
    const model = graphModel(graph, state);
    const layout = await layoutGraph(
      model,
      () => ({ width: 100, height: 24 }),
      new ELK(),
      () => ({ header: 24, minWidth: 100 }),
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
    for (const label of ['%arg1', '%arg2', '%3 = dispatch.tensor.load', '%4 = linalg.generic'])
      expect(inside(label, dispatch)).toBe(true);
    for (const label of ['%in', '%out', '%5 = arith.addf', 'linalg.yield'])
      expect(inside(label, generic)).toBe(true);
    expect(inside('%0 = arith.negf', dispatch)).toBe(false);
    // Arguments head their box.
    const top = (outer: string) =>
      Math.min(
        ...model.nodes.filter((n) => n.parent === outer).map((n) => layout.boxes.get(n.id)!.y),
      );
    expect(box('%arg1').y).toBe(top(dispatch));
    expect(box('%arg2').y).toBe(top(dispatch));
    expect(box('%in').y).toBe(top(generic));
    // A binding comes in through the box's top and ends on the argument.
    const binding = layout.edges.find((e) => e.kind === 'binding' && e.target === id('%arg1'))!;
    const outer = layout.boxes.get(dispatch)!;
    expect(binding.points.some((p) => p.y === outer.y)).toBe(true);
    expect(binding.points.at(-1)!.y).toBe(box('%arg1').y);
    // The way out ends on the box's bottom; its users are reached from there.
    const exit = layout.edges.find((e) => e.kind === 'exit' && e.target === dispatch)!;
    expect(exit.points.at(-1)!.y).toBe(outer.y + outer.height);
    const user = layout.edges.find((e) => e.source === dispatch)!;
    expect(user.points[0]!.y).toBe(outer.y + outer.height);
    // The operand drawn to the argument it binds is not drawn to the box as well.
    expect(layout.edges.filter((e) => e.target === dispatch && e.kind !== 'exit')).toEqual([]);
  });
});
