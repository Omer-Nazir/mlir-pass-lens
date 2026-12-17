import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import { expandLevels, openRegion, wholeGraph } from '../../src/core/nav/actions';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { cellPlans } from '../../src/webview/cells';
import { type Layout, layoutGraph, type Point } from '../../src/webview/layout';
import { junctionNameSize, nodeSize, regionFrame, stripOf } from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const layOut = (model: GraphModel): Promise<Layout> =>
  layoutGraph(
    model,
    (node, loopVariable) => nodeSize(node, metrics, loopVariable),
    new ELK(),
    (node, names, loose) => regionFrame(node, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
    cellPlans(metrics),
  );

const read = (name: string) => buildGraph(new TextDecoder().decode(fixtureBytes(`nav/${name}`)));
const whole = (graph: SsaGraph): NavState => wholeGraph(graph, initialState(graph, undefined));

/** The layout of a whole dump, and how to find its nodes and edges by label. */
async function drawn(graph: SsaGraph, state: NavState = whole(graph)) {
  const model = graphModel(graph, state);
  const layout = await layOut(model);
  const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
  const end = (from: string, to: string): Point => {
    const e = layout.edges.find((e) => e.source === id(from) && e.target === id(to))!;
    return e.points.at(-1)!;
  };
  return { model, layout, id, end };
}

/** Which cell of an op's row a point's `x` is in, by caption; `-` for the one without. */
function cellAt(layout: Layout, op: string, x: number): string {
  const { cells } = layout.cells.get(op)!;
  const cell = [...cells].reverse().find((c) => c.x <= x)!;
  return cell.caption || '-';
}

describe('the cells of an op with ins and outs', () => {
  it('ends each line on a closed op in the cell of its group, on a band along the top', async () => {
    const graph = read('generic.mlir');
    const { model, layout, id, end } = await drawn(graph);
    const generic = id('%y = linalg.generic');
    const box = layout.boxes.get(generic)!;
    const row = layout.cells.get(generic)!;
    expect(row.cells.map((c) => c.caption)).toEqual(['ins', 'outs']);
    expect(row.y).toBe(box.y);
    const plain = nodeSize(
      model.nodes.find((n) => n.id === generic)!,
      metrics,
    ).height;
    expect(box.height).toBe(plain + row.height);
    const x = end('%x = arith.negf', '%y = linalg.generic');
    const b = layout.edges.find((e) => e.value === '%b' && e.target === generic)!.points.at(-1)!;
    expect([x.y, b.y]).toEqual([box.y, box.y]);
    expect(cellAt(layout, generic, x.x)).toBe('ins');
    expect(cellAt(layout, generic, b.x)).toBe('outs');
    expect(x.x).toBeLessThan(b.x);
    // Ops without them have none.
    expect([...layout.cells.keys()]).toEqual([generic]);
  });

  it('gives named ops the same cells, an empty group a narrow one', async () => {
    const graph = read('named.mlir');
    const { layout, id, end } = await drawn(graph);
    const matmul = id('%mm = linalg.matmul');
    const [a, b, f] = [
      end('%A', '%mm = linalg.matmul'),
      end('%B', '%mm = linalg.matmul'),
      end('%f = linalg.fill', '%mm = linalg.matmul'),
    ];
    expect([a, b, f].map((p) => cellAt(layout, matmul, p.x))).toEqual(['ins', 'ins', 'outs']);
    expect(a.x).toBeLessThan(b.x);
    const fill = id('%f = linalg.fill');
    const e = end('%e = tensor.empty', '%f = linalg.fill');
    expect(cellAt(layout, fill, e.x)).toBe('outs');
    expect(layout.cells.get(fill)!.cells.map((c) => c.caption)).toEqual(['ins', 'outs']);
  });

  it('draws a value in both groups as one line that forks above the op into both cells', async () => {
    const graph = read('named.mlir');
    const { layout, id } = await drawn(graph);
    const generic = id('%z = linalg.generic');
    const box = layout.boxes.get(generic)!;
    const lines = layout.edges.filter((e) => e.target === generic);
    expect(lines.map((e) => e.value)).toEqual(['%mm']);
    const end = lines[0]!.points.at(-1)!;
    const index = layout.edges.indexOf(lines[0]!);
    expect(cellAt(layout, generic, end.x)).toBe('ins');
    const [fork] = layout.forks;
    expect(layout.forks).toHaveLength(1);
    expect(fork!.edge).toBe(index);
    const [at, , into] = fork!.points;
    expect(at!.x).toBeCloseTo(end.x);
    expect(at!.y).toBeLessThan(box.y);
    expect(at!.y).toBeGreaterThan(box.y - 12);
    expect(into!.y).toBeCloseTo(box.y);
    expect(cellAt(layout, generic, into!.x)).toBe('outs');
    expect(layout.dots).toContainEqual({ at, modified: false, edges: [index] });
  });

  it('ends operands in neither group in a third cell, without a caption', async () => {
    const graph = read('ukernel.mlir');
    const { layout, id, end } = await drawn(graph);
    const kernel = id('%6:2 = …ukernel.generic');
    const row = layout.cells.get(kernel)!;
    expect(row.cells.map((c) => c.caption)).toEqual(['ins', 'outs', '']);
    const ends = ['%src', '%dst', '%c8 = arith.constant', '%c16 = arith.constant'].map((from) =>
      end(from, '%6:2 = …ukernel.generic'),
    );
    expect(ends.map((p) => cellAt(layout, kernel, p.x))).toEqual(['ins', 'outs', '-', '-']);
    expect(ends[2]!.x).toBeLessThan(ends[3]!.x);
  });

  it('keeps the cells of an op that modifies memrefs, with its lines round it', async () => {
    const graph = buildGraph(
      [
        'func.func @k(%src: memref<8xf32>, %n: index) {',
        '  %dst = memref.alloc() : memref<8xf32>',
        '  %s = iree_codegen.ukernel.generic "iree_uk_copy" ins(%src : memref<8xf32>) outs(%dst : memref<8xf32>) (%n : index) -> i32',
        '  %v = memref.load %dst[%n] : memref<8xf32>',
        '  return',
        '}',
      ].join('\n'),
    );
    const { layout, id, end } = await drawn(graph);
    const kernel = id('%s = …ukernel.generic');
    const box = layout.boxes.get(kernel)!;
    expect(layout.cells.get(kernel)!.y).toBe(box.y);
    const into = end('%dst = memref.alloc', '%s = …ukernel.generic');
    expect(into.y).toBeCloseTo(box.y);
    expect(cellAt(layout, kernel, into.x)).toBe('outs');
    const [detour] = layout.detours;
    expect(detour!.name).toBe('%dst');
    expect(detour!.round[0]!.x).toBeCloseTo(into.x);
  });

  it('keeps the cells when the op is a focus with its neighbours shown', async () => {
    const graph = read('named.mlir');
    const op = graph.structure.ops.find((o) => o.name === 'linalg.matmul')!;
    const node = { kind: 'op' as const, op };
    let state = initialState(graph, { node, value: undefined });
    state = expandLevels(graph, state, node, 'producers', 1);
    const { layout, id } = await drawn(graph, state);
    expect(layout.cells.has(id('%mm = linalg.matmul'))).toBe(true);
  });

  /** The whole dump with the op on `line` open. */
  const opened = (graph: SsaGraph, line: number): NavState => {
    const op = graph.structure.ops.find((o) => o.startLine === line)!;
    return openRegion(graph, whole(graph), {
      node: { kind: 'op', op },
      value: undefined,
      operand: undefined,
    });
  };

  it("splits an open op's strip into the same cells, each argument where its operand ends", async () => {
    const graph = read('generic.mlir');
    const closed = await drawn(graph);
    const open = await drawn(graph, opened(graph, 2));
    const generic = open.id('%y = linalg.generic');
    const box = open.layout.boxes.get(generic)!;
    const { header, strip } = stripOf(
      open.model.nodes.find((n) => n.id === generic)!,
      metrics,
    );
    const row = open.layout.cells.get(generic)!;
    expect(row.cells.map((c) => c.caption)).toEqual(['ins', 'outs']);
    expect([row.y, row.height]).toEqual([box.y + header, strip]);
    const names = open.layout.strips.get(generic)!;
    expect(names.map((n) => n.name)).toEqual(['%in', '%out']);
    expect(names.map((n) => cellAt(open.layout, generic, n.x!))).toEqual(['ins', 'outs']);
    // The operand's line ends at its argument, in the cell it ends in when the op is closed.
    for (const [from, arg] of [
      ['%x = arith.negf', '%in'],
      ['%b', '%out'],
    ] as const) {
      const end = open.end(from, arg);
      const name = names.find((n) => n.name === arg)!;
      expect(end).toEqual({ x: name.x, y: box.y + header });
      const before = closed.layout.edges.find(
        (e) => e.source === closed.id(from) && e.target === closed.id('%y = linalg.generic'),
      )!;
      expect(cellAt(closed.layout, closed.id('%y = linalg.generic'), before.points.at(-1)!.x)).toBe(
        cellAt(open.layout, generic, end.x),
      );
      // Its uses inside go on from there, through the strip.
      for (const use of open.layout.edges.filter((e) => e.source === open.id(arg)))
        expect(use.points[0]).toEqual(end);
    }
    // The strip is no box of its own.
    expect([...open.layout.boxes.keys()].some((k) => k.endsWith(':strip'))).toBe(false);
  });

  it('gives a value in both groups a line to each argument of an open op', async () => {
    const graph = read('named.mlir');
    const { layout, id, end } = await drawn(graph, opened(graph, 5));
    const generic = id('%z = linalg.generic');
    const names = layout.strips.get(generic)!;
    expect(names.map((n) => [n.name, cellAt(layout, generic, n.x!)])).toEqual([
      ['%arg3', 'ins'],
      ['%arg4', 'outs'],
    ]);
    expect(end('%mm = linalg.matmul', '%arg3').x).toBeLessThan(
      end('%mm = linalg.matmul', '%arg4').x,
    );
  });

  it('keeps an op that uses no argument under the strip, not beside it', async () => {
    const graph = buildGraph(
      [
        'func.func @i(%a: tensor<4xf32>, %b: tensor<4xf32>) -> tensor<4xf32> {',
        '  %r = linalg.generic ins(%a : tensor<4xf32>) outs(%b : tensor<4xf32>) {',
        '  ^bb0(%in: f32, %out: f32):',
        '    %i = linalg.index 0 : index',
        '    %c = arith.index_cast %i : index to i32',
        '    %f = arith.sitofp %c : i32 to f32',
        '    %s = arith.addf %in, %f : f32',
        '    linalg.yield %s : f32',
        '  } -> tensor<4xf32>',
        '  return %r : tensor<4xf32>',
        '}',
      ].join('\n'),
    );
    const { layout, id } = await drawn(graph, opened(graph, 1));
    const row = layout.cells.get(id('%r = linalg.generic'))!;
    const index = layout.boxes.get(id('%i = linalg.index'))!;
    expect(index.y).toBeGreaterThanOrEqual(row.y + row.height);
  });
});
