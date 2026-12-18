import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import { expandLevels, openRegion, wholeGraph } from '../../src/core/nav/actions';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import type { InsAndOuts } from '../../src/core/graph/operandGroups';
import { cellPlans } from '../../src/webview/cells';
import { type Layout, layoutGraph, type Point } from '../../src/webview/layout';
import {
  junctionNameSize,
  NAME_GAP,
  nodeSize,
  regionFrame,
  stripOf,
} from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const layOut = (model: GraphModel, insAndOuts: InsAndOuts = 'ordered'): Promise<Layout> =>
  layoutGraph(
    model,
    (node, loopVariable) => nodeSize(node, metrics, loopVariable),
    new ELK(),
    (node, names, loose) => regionFrame(node, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
    cellPlans(metrics),
    insAndOuts,
  );

const read = (name: string) => buildGraph(new TextDecoder().decode(fixtureBytes(`nav/${name}`)));
const whole = (graph: SsaGraph): NavState => wholeGraph(graph, initialState(graph, undefined));

/** The layout of a whole dump, and how to find its nodes and edges by label. */
async function drawn(
  graph: SsaGraph,
  state: NavState = whole(graph),
  insAndOuts: InsAndOuts = 'ordered',
) {
  const model = graphModel(graph, state);
  const layout = await layOut(model, insAndOuts);
  const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
  const end = (from: string, to: string): Point => {
    const e = layout.edges.find((e) => e.source === id(from) && e.target === id(to))!;
    return e.points.at(-1)!;
  };
  return { model, layout, id, end };
}

/** Which group of an op a point's `x` is in: right of the tick that starts it. */
function groupAt(layout: Layout, op: string, x: number): string {
  const { cells } = layout.cells.get(op)!;
  return [...cells].reverse().find((c) => c.x <= x)!.group;
}

const groupsOf = (layout: Layout, op: string) => layout.cells.get(op)!.cells.map((c) => c.group);

describe('the ins and outs of an op', () => {
  it('ends ins lines left of a tick on the top edge and outs lines right of it', async () => {
    const graph = read('generic.mlir');
    const { model, layout, id, end } = await drawn(graph);
    const generic = id('%y = linalg.generic');
    const box = layout.boxes.get(generic)!;
    const row = layout.cells.get(generic)!;
    expect(groupsOf(layout, generic)).toEqual(['ins', 'outs']);
    expect(row.y).toBe(box.y);
    // As tall as any op.
    expect(box.height).toBe(
      nodeSize(
        model.nodes.find((n) => n.id === generic)!,
        metrics,
      ).height,
    );
    const x = end('%x = arith.negf', '%y = linalg.generic');
    const b = layout.edges.find((e) => e.value === '%b' && e.target === generic)!.points.at(-1)!;
    expect([x.y, b.y]).toEqual([box.y, box.y]);
    expect(groupAt(layout, generic, x.x)).toBe('ins');
    expect(groupAt(layout, generic, b.x)).toBe('outs');
    expect(x.x).toBeLessThan(b.x);
    // Ops without them have none.
    expect([...layout.cells.keys()]).toEqual([generic]);
  });

  it('gives named ops the same groups', async () => {
    const graph = read('named.mlir');
    const { layout, id, end } = await drawn(graph);
    const matmul = id('%mm = linalg.matmul');
    const [a, b, f] = [
      end('%A', '%mm = linalg.matmul'),
      end('%B', '%mm = linalg.matmul'),
      end('%f = linalg.fill', '%mm = linalg.matmul'),
    ];
    expect([a, b, f].map((p) => groupAt(layout, matmul, p.x))).toEqual(['ins', 'ins', 'outs']);
    expect(a.x).toBeLessThan(b.x);
    const fill = id('%f = linalg.fill');
    const [cst, e] = [
      end('%cst = arith.constant', '%f = linalg.fill'),
      end('%e = tensor.empty', '%f = linalg.fill'),
    ];
    expect([cst, e].map((p) => groupAt(layout, fill, p.x))).toEqual(['ins', 'outs']);
  });

  it("starts a grouped op's only line at the middle of its bottom, as on any other op", async () => {
    const graph = read('named.mlir');
    const { layout, id } = await drawn(graph);
    for (const label of ['%cst = arith.constant', '%f = linalg.fill', '%mm = linalg.matmul']) {
      const box = layout.boxes.get(id(label))!;
      const out = layout.edges.filter((e) => e.source === id(label));
      expect(out).toHaveLength(1);
      expect(out[0]!.points[0]).toEqual({ x: box.x + box.width / 2, y: box.y + box.height });
    }
  });

  it('gives an empty group a little room, so its tick is near the end', async () => {
    const graph = buildGraph(
      [
        'func.func @o(%e: tensor<4xf32>) -> tensor<4xf32> {',
        '  %f = linalg.generic {iterator_types = ["parallel"]} outs(%e : tensor<4xf32>) {',
        '  ^bb0(%out: f32):',
        '    linalg.yield %out : f32',
        '  } -> tensor<4xf32>',
        '  return %f : tensor<4xf32>',
        '}',
      ].join('\n'),
    );
    const { layout, id, end } = await drawn(graph);
    const op = id('%f = linalg.generic');
    const box = layout.boxes.get(op)!;
    expect(groupsOf(layout, op)).toEqual(['ins', 'outs']);
    const tick = layout.cells.get(op)!.cells[1]!.x - box.x;
    expect(tick).toBeGreaterThan(0);
    expect(tick).toBeLessThan(20);
    expect(end('%e', '%f = linalg.generic').x - box.x).toBeGreaterThan(tick);
  });

  it('draws a value in both groups as one line that forks above the op to both sides of the tick', async () => {
    const graph = read('named.mlir');
    const { layout, id } = await drawn(graph);
    const generic = id('%z = linalg.generic');
    const box = layout.boxes.get(generic)!;
    const lines = layout.edges.filter((e) => e.target === generic);
    expect(lines.map((e) => e.value)).toEqual(['%mm']);
    const end = lines[0]!.points.at(-1)!;
    const index = layout.edges.indexOf(lines[0]!);
    expect(groupAt(layout, generic, end.x)).toBe('ins');
    const [fork] = layout.forks;
    expect(layout.forks).toHaveLength(1);
    expect(fork!.edge).toBe(index);
    const [at, , into] = fork!.points;
    expect(at!.x).toBeCloseTo(end.x);
    expect(at!.y).toBeLessThan(box.y);
    expect(at!.y).toBeGreaterThan(box.y - 12);
    expect(into!.y).toBeCloseTo(box.y);
    expect(groupAt(layout, generic, into!.x)).toBe('outs');
    expect(layout.dots).toContainEqual({ at, modified: false, edges: [index] });
  });

  it('ends operands in neither group after the outs, past a second tick', async () => {
    const graph = read('ukernel.mlir');
    const { layout, id, end } = await drawn(graph);
    const kernel = id('%6:2 = …ukernel.generic');
    const row = layout.cells.get(kernel)!;
    expect(row.cells.map((c) => c.group)).toEqual(['ins', 'outs', 'other']);
    const ends = ['%src', '%dst', '%c8 = arith.constant', '%c16 = arith.constant'].map((from) =>
      end(from, '%6:2 = …ukernel.generic'),
    );
    expect(ends.map((p) => groupAt(layout, kernel, p.x))).toEqual([
      'ins',
      'outs',
      'other',
      'other',
    ]);
    expect(ends[2]!.x).toBeLessThan(ends[3]!.x);
  });

  it('keeps the groups of an op that modifies memrefs, with the change out of its bottom', async () => {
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
    expect(groupAt(layout, kernel, into.x)).toBe('outs');
    const [detour] = layout.detours;
    expect(detour!.name).toBe('%dst');
    expect(detour!.out[0]!.x).toBeGreaterThan(box.x);
    expect(detour!.out[0]!.x).toBeLessThan(box.x + box.width);
    expect(detour!.out[0]!.y).toBeCloseTo(box.y + box.height);
  });

  it('places the lines into an op that modifies memrefs as the setting says', async () => {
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
    const kernel = '%s = …ukernel.generic';
    for (const mode of ['ordered', 'grouped'] as const) {
      const { layout, id, end } = await drawn(graph, undefined, mode);
      expect(groupsOf(layout, id(kernel))).toEqual(['ins', 'outs', 'other']);
      expect(groupAt(layout, id(kernel), end('%dst = memref.alloc', kernel).x)).toBe('outs');
      expect(layout.detours.map((d) => d.node)).toEqual([id(kernel)]);
    }
    const { layout, id } = await drawn(graph, undefined, 'free');
    expect(layout.cells.has(id(kernel))).toBe(false);
    expect(layout.detours.map((d) => d.node)).toEqual([id(kernel)]);
  });

  it('keeps the groups when the op is a focus with its neighbours shown', async () => {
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

  it("splits an open op's strip at the same tick, each argument where its operand ends", async () => {
    const graph = read('generic.mlir');
    const closed = await drawn(graph);
    const open = await drawn(graph, opened(graph, 2));
    const generic = open.id('%y = linalg.generic');
    const box = open.layout.boxes.get(generic)!;
    const { header } = stripOf(
      open.model.nodes.find((n) => n.id === generic)!,
      metrics,
    );
    const row = open.layout.cells.get(generic)!;
    expect(groupsOf(open.layout, generic)).toEqual(['ins', 'outs']);
    // On the box's top edge, as on the closed op.
    expect(row.y).toBe(box.y);
    const names = open.layout.strips.get(generic)!;
    expect(names.map((n) => n.name)).toEqual(['%in', '%out']);
    expect(names.map((n) => groupAt(open.layout, generic, n.x!))).toEqual(['ins', 'outs']);
    // The operand's line ends at its argument, on the side it ends on when the op is closed.
    for (const [from, arg] of [
      ['%x = arith.negf', '%in'],
      ['%b', '%out'],
    ] as const) {
      const end = open.end(from, arg);
      const name = names.find((n) => n.name === arg)!;
      expect(end).toEqual({ x: name.x, y: box.y + header });
      // Straight down from above the box: no line crosses another between its top and the strip.
      const line = open.layout.edges.find(
        (e) => e.source === open.id(from) && e.target === open.id(arg),
      )!;
      const above = line.points.at(-2)!;
      expect(above.x).toBe(name.x);
      expect(above.y).toBeLessThan(box.y);
      const before = closed.layout.edges.find(
        (e) => e.source === closed.id(from) && e.target === closed.id('%y = linalg.generic'),
      )!;
      expect(
        groupAt(closed.layout, closed.id('%y = linalg.generic'), before.points.at(-1)!.x),
      ).toBe(groupAt(open.layout, generic, end.x));
      // Its uses inside go on from there, through the strip.
      for (const use of open.layout.edges.filter((e) => e.source === open.id(arg)))
        expect(use.points[0]).toEqual(end);
    }
    // The strip is no box of its own.
    expect([...open.layout.boxes.keys()].some((k) => k.endsWith(':strip'))).toBe(false);
  });

  it('turns the lines into an open strip above the box, even a value used outside it too', async () => {
    const graph = read('generic-shared.mlir');
    const open = await drawn(graph, opened(graph, 4));
    const generic = open.id('%y = linalg.generic');
    const box = open.layout.boxes.get(generic)!;
    const names = open.layout.strips.get(generic)!;
    for (const [from, arg] of [
      ['%x = arith.negf', '%in'],
      ['%w = arith.negf', '%in2'],
      ['%o = tensor.empty', '%out'],
    ] as const) {
      const { points } = open.layout.edges.find(
        (e) => e.source === open.id(from) && e.target === open.id(arg),
      )!;
      const x = names.find((n) => n.name === arg)!.x;
      // Every point inside the box is on the one straight run down to the argument.
      for (const p of points.filter((p) => p.y >= box.y)) expect(p.x).toBe(x);
      expect(points.at(-2)!.y).toBeLessThan(box.y);
    }
  });

  it('puts the ops under an open strip little lower than in any other box', async () => {
    const graph = read('generic.mlir');
    const { model, layout, id } = await drawn(graph, opened(graph, 2));
    const generic = id('%y = linalg.generic');
    const box = layout.boxes.get(generic)!;
    const { header, strip } = stripOf(
      model.nodes.find((n) => n.id === generic)!,
      metrics,
    );
    const inside = model.nodes.filter((n) => n.box === generic && layout.boxes.has(n.id));
    const top = Math.min(...inside.map((n) => layout.boxes.get(n.id)!.y));
    // The box's padding under its strip, as in a box without ins and outs, and room for
    // the lines to bend under the strip.
    expect(top - (box.y + header + strip)).toBe(24);
  });

  it("runs the lines of an open op's arguments straight through its header and strip", async () => {
    const indexed = buildGraph(
      [
        'func.func @i(%a: tensor<4xf32>, %b: tensor<4xf32>) -> tensor<4xf32> {',
        '  %r = linalg.generic ins(%a, %b : tensor<4xf32>, tensor<4xf32>) outs(%b : tensor<4xf32>) {',
        '  ^bb0(%in: f32, %in2: f32, %out: f32):',
        '    %s = arith.addf %in2, %out : f32',
        '    %t = arith.mulf %s, %in : f32',
        '    linalg.yield %t : f32',
        '  } -> tensor<4xf32>',
        '  return %r : tensor<4xf32>',
        '}',
      ].join('\n'),
    );
    const cases = [
      [read('generic.mlir'), 2, '%y = linalg.generic'],
      [read('named.mlir'), 5, '%z = linalg.generic'],
      [indexed, 1, '%r = linalg.generic'],
    ] as const;
    for (const [graph, line, label] of cases) {
      const { model, layout, id } = await drawn(graph, opened(graph, line));
      const op = id(label);
      const box = layout.boxes.get(op)!;
      const { header, strip } = stripOf(
        model.nodes.find((n) => n.id === op)!,
        metrics,
      );
      const [top, bottom] = [box.y + header, box.y + header + strip];
      for (const name of layout.strips.get(op)!) {
        const into = layout.edges.filter((e) => e.target === name.id);
        const out = layout.edges.filter((e) => e.source === name.id);
        expect(into.length + out.length).toBeGreaterThan(0);
        const left = name.x! + NAME_GAP;
        const right = left + metrics.measure(name.name);
        for (const e of [...into, ...out]) {
          // From the box's top for a line in, from the strip's for one out: no bend down to
          // under the strip, only its argument's line.
          const from = into.includes(e) ? box.y : top;
          e.points.forEach((p, i) => {
            expect(p.x > left && p.x < right && p.y > top && p.y < bottom).toBe(false);
            const q = e.points[i + 1];
            if (!q || Math.max(p.y, q.y) <= from || Math.min(p.y, q.y) >= bottom) return;
            expect([p.x, q.x]).toEqual([name.x, name.x]);
          });
        }
      }
    }
  });

  it('gives a value in both groups a line to each argument of an open op', async () => {
    const graph = read('named.mlir');
    const { layout, id, end } = await drawn(graph, opened(graph, 5));
    const generic = id('%z = linalg.generic');
    const names = layout.strips.get(generic)!;
    expect(names.map((n) => [n.name, groupAt(layout, generic, n.x!)])).toEqual([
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
    const { model, layout, id } = await drawn(graph, opened(graph, 1));
    const generic = id('%r = linalg.generic');
    const row = layout.cells.get(generic)!;
    const { strip } = stripOf(
      model.nodes.find((n) => n.id === generic)!,
      metrics,
    );
    const index = layout.boxes.get(id('%i = linalg.index'))!;
    expect(index.y).toBeGreaterThanOrEqual(row.y + strip);
  });

  describe('as the setting places them', () => {
    const generics = ['%y = linalg.generic', '%z = linalg.generic'];
    /** For each generic, whether `%a`'s line ends on the same side of `%b`'s as `%a` is of `%b`. */
    const inOrder = async (insAndOuts: InsAndOuts) => {
      const { layout, id, end } = await drawn(read('generic-order.mlir'), undefined, insAndOuts);
      const x = (label: string) => layout.boxes.get(id(label))!.x;
      const leftOf = x('%a = arith.negf') < x('%b = arith.negf');
      return generics.map(
        (to) => end('%a = arith.negf', to).x < end('%b = arith.negf', to).x === leftOf,
      );
    };

    it('keeps operand order when ordered, so one of two ops taking the same values the other way crosses', async () => {
      expect(await inOrder('ordered')).toContain(false);
    });

    it('orders the lines in a group as they come when grouped, still left and right of the tick', async () => {
      expect(await inOrder('grouped')).toEqual([true, true]);
      const { layout, id, end } = await drawn(read('generic-order.mlir'), undefined, 'grouped');
      for (const to of generics) {
        expect(groupsOf(layout, id(to))).toEqual(['ins', 'outs']);
        for (const from of ['%a = arith.negf', '%b = arith.negf'])
          expect(groupAt(layout, id(to), end(from, to).x)).toBe('ins');
      }
      expect(groupAt(layout, id(generics[1]!), end(generics[0]!, generics[1]!).x)).toBe('outs');
    });

    it('draws no tick when free, on a closed op or an open one', async () => {
      const graph = read('generic-order.mlir');
      expect((await drawn(graph, undefined, 'free')).layout.cells.size).toBe(0);
      const open = await drawn(graph, opened(graph, 3), 'free');
      expect(open.layout.cells.size).toBe(0);
      // Its arguments are still named in the strip, where the lines end.
      expect(open.layout.strips.get(open.id(generics[0]!))!.map((n) => n.name)).toEqual([
        '%i',
        '%j',
        '%o',
      ]);
    });
  });
});
