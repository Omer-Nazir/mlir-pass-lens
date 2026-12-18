import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import {
  expandRegions,
  hideNode,
  hideNodes,
  openRegion,
  wholeGraph,
} from '../../src/core/nav/actions';
import type { Node } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { arrowEnds } from '../../src/webview/arrowEnds';
import { changeStub } from '../../src/webview/detours';
import { type Layout, layoutGraph, type PlacedEdge, type Point } from '../../src/webview/layout';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';
import { caseGraph, CASES, graphOf } from './memrefCases';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const MEMREF = 'memref<8xf32>';
const ALLOCATED = `%m = memref.alloc() : ${MEMREF}`;
/** How long an arrowhead is along its line. */
const ARROWHEAD = 8;
const layOut = (model: GraphModel): Promise<Layout> =>
  layoutGraph(
    model,
    (node, loopVariable) => nodeSize(node, metrics, loopVariable),
    new ELK(),
    (node, names, loose) => regionFrame(node, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
  );

const target = (node: Node) => ({ node, value: undefined, operand: undefined });
const opAt = (graph: SsaGraph, line: number): Node => focusAt(graph, line, 0)!.node;
const closed = (graph: SsaGraph): NavState => wholeGraph(graph, initialState(graph, undefined));
const open = (graph: SsaGraph): NavState => expandRegions(graph, closed(graph), 'all');
const without = (graph: SsaGraph, line: number): NavState =>
  hideNode(graph, closed(graph), target(opAt(graph, line)));

/** A model's edges for memrefs as `3>4 use %m`, by the lines of their ends. */
function edgesOf(model: GraphModel, names = /^%[mnsab0]$|^%acc$/): string[] {
  const line = new Map(model.nodes.map((n) => [n.id, n.line]));
  return model.edges
    .filter((e) => names.test(e.value))
    .map((e) =>
      [
        `${line.get(e.source)}>${line.get(e.target)} ${e.kind} ${e.value}`,
        ...(e.as === undefined ? [] : [`as ${e.as}`]),
        ...(e.section === undefined ? [] : [`past region ${e.section}`]),
      ].join(' '),
    )
    .sort();
}

/** The ops with lines round them, as `3: %m`. */
const modifiersOf = (model: GraphModel): string[] =>
  model.nodes.flatMap((n) =>
    n.modifies.length > 0 ? [`${n.line}: ${n.modifies.join(', ')}`] : [],
  );

describe("the graph's lines for memrefs", () => {
  it.each<[string, number, (graph: SsaGraph) => NavState, string[], string[]]>([
    ['modified', 2, closed, ['1>2 use %m', '2>3 use %m'], ['2: %m']],
    ['never used after', 6, closed, ['1>2 use %m'], []],
    ['modified twice', 3, closed, ['1>2 use %m', '2>3 use %m', '3>4 use %m'], ['2: %m', '3: %m']],
    [
      'two at once',
      13,
      closed,
      ['1>3 use %m', '2>3 use %n', '3>7 use %m', '3>8 use %n'],
      ['3: %m, %n'],
    ],
    [
      'under another name',
      18,
      closed,
      ['1>2 use %m', '1>4 use %m', '2>3 use %s', '3>4 memory %m as %s'],
      ['3: %s'],
    ],
    ['in a closed loop', 23, closed, ['1>2 capture %m', '2>5 use %m'], ['2: %m']],
    [
      'in an open loop',
      23,
      open,
      ['1>2 capture %m', '1>3 use %m', '2>5 use %m', '3>2 leave %m'],
      ['3: %m'],
    ],
    [
      'for the next iteration',
      24,
      open,
      ['1>2 capture %m', '1>3 use %m', '1>5 use %m', '2>7 use %m', '5>2 leave %m', '5>3 next %m'],
      ['5: %m'],
    ],
    [
      'returned by the loop',
      26,
      closed,
      ['1>2 use %m', '1>7 use %m', '2>6 use %0', '2>7 memory %m as %0'],
      [],
    ],
    [
      'by a linalg body',
      28,
      open,
      [
        '1>3 use %m',
        '1>4 binding %m',
        '2>3 use %n',
        '2>4 binding %n',
        '3>8 use %n',
        '5>6 use %s',
        '6>3 leave %n',
      ],
      [],
    ],
    [
      'through a view made in the loop',
      29,
      open,
      [
        '1>2 capture %m',
        '1>2 leave %m past region 0',
        '1>3 use %m',
        '2>6 use %m',
        '3>4 use %s',
        '4>2 memory %m as %s',
      ],
      ['4: %s'],
    ],
    [
      'in both branches',
      32,
      open,
      ['1>2 capture %m', '1>3 use %m', '1>5 use %m', '2>7 use %m', '3>2 leave %m', '5>2 leave %m'],
      ['3: %m', '5: %m'],
    ],
    ['with no line in (case 39)', 39, (g) => without(g, 1), ['2>3 memory %m'], []],
    ['by a hidden op (case 40)', 40, (g) => without(g, 2), [], []],
  ])('%s: case %i', (_, number, state, edges, modifiers) => {
    const graph = caseGraph(number);
    const model = graphModel(graph, state(graph));
    expect(edgesOf(model)).toEqual(edges);
    expect(modifiersOf(model)).toEqual(modifiers);
  });

  it('follow only the names with memory flow off (case 41)', () => {
    const graph = caseGraph(41, false);
    const model = graphModel(graph, closed(graph));
    expect(edgesOf(model)).toEqual(['1>2 use %m', '1>3 use %m']);
    expect(modifiersOf(model)).toEqual([]);
  });
});

describe('drawing the lines for memrefs', () => {
  const flat = (a: Point, b: Point) => Math.abs(a.y - b.y) < 0.5;
  /** Whether a point is on a line. */
  const isOn = (p: Point, points: readonly Point[]) =>
    points.some((a, i) => {
      const b = points[i + 1];
      return (
        b !== undefined &&
        p.x >= Math.min(a.x, b.x) - 1.5 &&
        p.x <= Math.max(a.x, b.x) + 1.5 &&
        p.y >= Math.min(a.y, b.y) - 1.5 &&
        p.y <= Math.max(a.y, b.y) + 1.5
      );
    });
  /** How far two lines run along each other, as they are drawn: each from where it leaves the lines it shares. */
  const sharedRun = (a: PlacedEdge, b: PlacedEdge): number => {
    const pieces = (e: PlacedEdge) =>
      e.points
        .slice(e.branch)
        .slice(1)
        .map((p, i) => [e.points[e.branch + i]!, p] as const);
    let run = 0;
    for (const [a0, a1] of pieces(a))
      for (const [b0, b1] of pieces(b)) {
        const vertical = Math.abs(a0.x - a1.x) < 0.5 && Math.abs(b0.x - b1.x) < 0.5;
        const horizontal = Math.abs(a0.y - a1.y) < 0.5 && Math.abs(b0.y - b1.y) < 0.5;
        if (vertical && Math.abs(a0.x - b0.x) < 1.5)
          run += Math.max(
            0,
            Math.min(Math.max(a0.y, a1.y), Math.max(b0.y, b1.y)) -
              Math.max(Math.min(a0.y, a1.y), Math.min(b0.y, b1.y)),
          );
        else if (horizontal && Math.abs(a0.y - b0.y) < 1.5)
          run += Math.max(
            0,
            Math.min(Math.max(a0.x, a1.x), Math.max(b0.x, b1.x)) -
              Math.max(Math.min(a0.x, a1.x), Math.min(b0.x, b1.x)),
          );
      }
    return run;
  };
  /** The pairs of a change to a memref and a line of another kind drawn along each other. */
  const overlapsOf = (layout: Layout): string[] =>
    layout.edges.flatMap((m) =>
      m.kind !== 'memory'
        ? []
        : layout.edges.flatMap((o) =>
            o.kind === 'memory' || sharedRun(m, o) < 1
              ? []
              : [`${m.value} ${o.kind} ${sharedRun(m, o)}`],
          ),
    );
  async function drawn(number: number, state: (graph: SsaGraph) => NavState) {
    const graph = caseGraph(number);
    const model = graphModel(graph, state(graph));
    const layout = await layOut(model);
    const idAt = (line: number) => model.nodes.find((n) => n.line === line && n.kind === 'op')!.id;
    const edge = (from: number, to: number, kind: string): PlacedEdge =>
      layout.edges.find(
        (e) => e.source === idAt(from) && e.target === idAt(to) && e.kind === kind,
      )!;
    return { layout, idAt, edge };
  }
  const everything = Object.keys(CASES).map(Number);

  it.each(everything)('keeps its rules in case %i', async (number) => {
    for (const state of [closed, open]) {
      const graph = caseGraph(number);
      const model = graphModel(graph, state(graph));
      const layout = await layOut(model);
      for (const edge of layout.edges) {
        expect(edge.points.length).toBeGreaterThan(1);
        for (const p of edge.points) expect(Number.isFinite(p.x + p.y)).toBe(true);
      }
      for (const { node, name, out, edges } of layout.detours) {
        const box = layout.boxes.get(node)!;
        // The change goes straight down out of the op's bottom, long enough for its arrowhead.
        expect(out).toHaveLength(2);
        expect(out[0]!.y).toBeCloseTo(box.y + box.height);
        expect(out[0]!.x).toBeGreaterThan(box.x);
        expect(out[0]!.x).toBeLessThan(box.x + box.width);
        expect(out[1]!.x).toBeCloseTo(out[0]!.x);
        expect(out[1]!.y).toBeGreaterThan(out[0]!.y + ARROWHEAD);
        // The memref's line ends at the op's top, its last piece long enough for its arrowhead.
        const into = layout.edges.filter((e) => e.target === node && e.value === name);
        const ends = into.map((e) => e.points.slice(-2));
        expect(
          ends.some(
            ([before, end]) =>
              Math.abs(end!.y - box.y) < 0.5 &&
              Math.abs(before!.x - end!.x) < 0.5 &&
              end!.y - before!.y >= ARROWHEAD,
          ),
        ).toBe(true);
        // What uses the memref next starts where the change's line ends.
        expect(edges.length).toBeGreaterThan(0);
        for (const i of edges) {
          const start = layout.edges[i]!.points[0]!;
          expect(Math.hypot(start.x - out[1]!.x, start.y - out[1]!.y)).toBeLessThan(0.5);
        }
        // No other line leaves the op along it.
        for (const [i, e] of layout.edges.entries())
          if (e.source === node && !edges.includes(i))
            expect(isOn(e.points[0]!, out) || isOn(out[1]!, e.points.slice(0, 2))).toBe(false);
      }
      expect(overlapsOf(layout)).toEqual([]);
      // A change under another name runs sideways into the line of the name used.
      for (const edge of layout.edges.filter((e) => e.kind === 'memory' && e.as)) {
        const [before, end] = edge.points.slice(-2);
        expect(flat(before!, end!)).toBe(true);
        const lines = layout.edges.filter(
          (e) => e !== edge && e.target === edge.target && e.value === edge.value,
        );
        expect(lines.some((line) => isOn(end!, line.points))).toBe(true);
        expect(edge.open).toBe(false);
      }
    }
  });

  it('starts each change of an op that writes two memrefs on a line of its own', async () => {
    const { layout, idAt } = await drawn(13, closed);
    const box = layout.boxes.get(idAt(3))!;
    const [m, n] = layout.detours;
    expect([m!.name, n!.name].sort()).toEqual(['%m', '%n']);
    expect(Math.abs(m!.out[0]!.x - n!.out[0]!.x)).toBeGreaterThan(ARROWHEAD);
    for (const { out } of [m!, n!]) {
      expect(out[0]!.x).toBeGreaterThan(box.x);
      expect(out[0]!.x).toBeLessThan(box.x + box.width);
    }
    expect(m!.edges.filter((i) => n!.edges.includes(i))).toEqual([]);
    for (const i of m!.edges)
      for (const k of n!.edges) expect(sharedRun(layout.edges[i]!, layout.edges[k]!)).toBe(0);
  });

  it("starts a change apart from the line of the op's result", async () => {
    const graph = graphOf([
      ALLOCATED,
      `%s = iree_codegen.ukernel.generic "k" ins(%v : f32) outs(%m : ${MEMREF}) -> i32`,
      `%x = memref.load %m[%i] : ${MEMREF}`,
      '%y = arith.index_cast %s : i32 to index',
    ]);
    const model = graphModel(graph, closed(graph));
    const layout = await layOut(model);
    const kernel = model.nodes.find((n) => n.label.includes('ukernel'))!.id;
    const [change] = layout.detours;
    expect(change!.node).toBe(kernel);
    const result = layout.edges.find((e) => e.source === kernel && e.value === '%s')!;
    const start = result.points[0]!;
    expect(Math.abs(start.x - change!.out[0]!.x)).toBeGreaterThan(ARROWHEAD);
    for (const i of change!.edges) expect(sharedRun(layout.edges[i]!, result)).toBe(0);
  });

  it('orders the lines into an op that modifies a memref as their producers sit', async () => {
    // The kernel's groups have %c left of %u; the store's operands come the other way round.
    const graph = graphOf([
      ALLOCATED,
      `%n = memref.alloc() : ${MEMREF}`,
      '%u = arith.constant 1.0 : f32',
      '%c = arith.constant 0 : index',
      `%s = iree_codegen.ukernel.generic "k" ins(%c, %u : index, f32) outs(%n : ${MEMREF}) -> i32`,
      `memref.store %u, %m[%c] : ${MEMREF}`,
      `%x = memref.load %m[%j] : ${MEMREF}`,
    ]);
    const model = graphModel(graph, closed(graph));
    const layout = await layOut(model);
    const store = model.nodes.find((n) => n.label.startsWith('memref.store'))!.id;
    expect(layout.detours.map((d) => d.node)).toContain(store);
    // Two lines into one op cross when they end the other way round from how
    // they start: with the store's places fixed, either its lines or the kernel's would.
    const ends = (e: PlacedEdge) => [e.points[0]!.x, e.points.slice(-1)[0]!.x] as const;
    const crossing = (a: PlacedEdge, b: PlacedEdge) => {
      const [[a0, a1], [b0, b1]] = [ends(a), ends(b)];
      return a0 < b0 - 0.5 && a1 > b1 + 0.5;
    };
    const lines = layout.edges.filter((e) => ['%c', '%u', '%m'].includes(e.value));
    const crossings = lines.flatMap((a) =>
      lines.flatMap((b) =>
        a.target === b.target && crossing(a, b) ? [`${a.value} ${b.value}`] : [],
      ),
    );
    expect(crossings).toEqual([]);
  });

  it('starts a change under another name and one read next time round at the op', async () => {
    const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/memory.mlir')));
    const model = graphModel(graph, open(graph));
    const layout = await layOut(model);
    const idAt = (line: number) => model.nodes.find((n) => n.line === line && n.kind === 'op')!.id;
    const detourOf = (line: number) => layout.detours.find((d) => d.node === idAt(line))!;
    const startsAt = (e: PlacedEdge, at: Point) =>
      Math.hypot(e.points[0]!.x - at.x, e.points[0]!.y - at.y) < 0.5;
    // linalg.fill writes %a, which is %buf: the change runs into the side of %buf's line.
    const fill = detourOf(5);
    expect(fill.name).toBe('%a');
    const linked = layout.edges.filter((e) => e.source === idAt(5) && e.kind === 'memory');
    expect(linked.map((e) => [e.value, e.as])).toEqual([['%buf', '%a']]);
    const change = linked[0]!;
    expect(fill.edges).toContain(layout.edges.indexOf(change));
    expect(startsAt(change, fill.out[1]!)).toBe(true);
    const [before, end] = change.points.slice(-2);
    expect(flat(before!, end!)).toBe(true);
    const bufLines = layout.edges.filter(
      (e) => e !== change && e.target === change.target && e.value === change.value,
    );
    expect(bufLines.some((line) => isOn(end!, line.points))).toBe(true);
    // The loop's write to %s: the next iteration's line goes from the op round to the loop's top.
    const write = detourOf(12);
    expect(write.name).toBe('%s');
    const next = layout.edges.find((e) => e.source === idAt(12) && e.kind === 'next')!;
    expect(write.edges).toContain(layout.edges.indexOf(next));
    expect(startsAt(next, write.out[1]!)).toBe(true);
    const top = next.points.slice(-1)[0]!;
    expect(next.open).toBe(true);
    expect(layout.dots.map((d) => d.at)).toContainEqual(top);
    const [loop, subview] = [layout.boxes.get(idAt(7))!, layout.boxes.get(idAt(8))!];
    expect(top.y).toBeGreaterThan(loop.y);
    expect(top.y).toBeLessThan(subview.y);
  });

  it('brings a change round to where its line enters the loop, for the next iteration', async () => {
    const { layout, idAt, edge } = await drawn(24, open);
    const loop = layout.boxes.get(idAt(2))!;
    const next = edge(5, 3, 'next');
    const end = next.points.slice(-1)[0]!;
    expect(next.open).toBe(true);
    // It ends in an arrowhead where it meets the line, as a value the loop carries does.
    expect(arrowEnds(layout)[layout.edges.indexOf(next)]).toBe(true);
    expect([3, 5].some((line) => isOn(end, edge(1, line, 'use').points))).toBe(true);
    expect(end.y).toBeLessThan(layout.boxes.get(idAt(5))!.y);
    for (const p of next.points) {
      expect(p.x).toBeGreaterThan(loop.x);
      expect(p.x).toBeLessThan(loop.x + loop.width);
    }
    expect(layout.dots.map((d) => d.at)).toContainEqual(end);
    // The dashed line back to the top says it is the next iteration's: no text beside it.
    expect(layout.labels).toEqual([]);
  });

  it('goes all the way to the op when the line it would join is not shown', async () => {
    const graph = caseGraph(24);
    const shown = open(graph);
    const layout = await layOut(graphModel(graph, hideNode(graph, shown, target(opAt(graph, 1)))));
    const next = layout.edges.find((e) => e.kind === 'next')!;
    expect(next.open).toBe(false);
    expect(next.points.slice(-1)[0]!.y).toBeCloseTo(layout.boxes.get(next.target)!.y);
  });

  it('takes the line past the ops of a loop and out, leaving from the change on', async () => {
    const { layout, idAt, edge } = await drawn(29, open);
    const loop = layout.boxes.get(idAt(2))!;
    const past = edge(1, 2, 'leave');
    const change = edge(4, 2, 'memory').points.slice(-1)[0]!;
    expect(past.points.slice(-1)[0]!.y).toBeCloseTo(loop.y + loop.height);
    expect(past.points[past.leaves!]!.y).toBeCloseTo(change.y);
    // The line goes on below the loop.
    expect(past.open).toBe(true);
    expect(edge(2, 6, 'use').points[0]).toEqual(past.points.slice(-1)[0]);
  });

  it('links from a dot on the line of the name a loop returns it under', async () => {
    for (const state of [closed, open]) {
      const { layout, edge } = await drawn(26, state);
      const link = edge(2, 7, 'memory');
      const dot = layout.dots.find((d) => d.modified)!;
      expect(link.points[0]).toEqual(dot.at);
      expect(isOn(dot.at, edge(2, 6, 'use').points)).toBe(true);
    }
  });

  it('draws a change once with the lines it starts with, and leaves them at a dot of its own', async () => {
    const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/memory.mlir')));
    const shown = open(graph);
    // Hiding what made the memref leaves its copy with a change and no line in.
    const copied = hideNodes(graph, shown, [opAt(graph, 3), opAt(graph, 5)]);
    for (const state of [shown, copied]) {
      const layout = await layOut(graphModel(graph, state));
      expect(overlapsOf(layout)).toEqual([]);
      const changes = layout.edges.flatMap((e, i) => (e.kind === 'memory' ? [i] : []));
      for (const trunk of layout.trunks.filter((t) => t.edges.some((i) => changes.includes(i)))) {
        const end = trunk.points.slice(-1)[0]!;
        expect(layout.dots).toContainEqual(expect.objectContaining({ at: end, modified: true }));
      }
    }
    // Into the loop, and out of the write: each pair of lines shares a trunk.
    const layout = await layOut(graphModel(graph, copied));
    const kinds = layout.trunks.map((t) => t.edges.map((i) => layout.edges[i]!.kind).sort());
    expect(kinds).toContainEqual(['leave', 'memory']);
    expect(kinds).toContainEqual(['memory', 'next']);
  });

  it('brings two uses of a value into a loop as one line', async () => {
    const { edge } = await drawn(24, open);
    expect(edge(1, 3, 'use').points.slice(0, 2)).toEqual(edge(1, 5, 'use').points.slice(0, 2));
  });

  it('keeps apart two memrefs an open loop modifies and another one uses', async () => {
    const T = 'memref<8xf32>';
    const graph = graphOf([
      `%m = memref.alloc() : ${T}`,
      `%n = memref.alloc() : ${T}`,
      'scf.for %k = %lb to %ub step %c1 {',
      `  memref.store %v, %m[%k] : ${T}`,
      `  memref.store %w, %n[%k] : ${T}`,
      '}',
      'scf.for %l = %lb to %ub step %c1 {',
      `  %x = memref.load %m[%l] : ${T}`,
      `  %y = memref.load %n[%l] : ${T}`,
      '}',
    ]);
    const layout = await layOut(graphModel(graph, open(graph)));
    const first = layout.boxes.get(`op:${graph.structure.ops.find((o) => o.startLine === 3)!.id}`)!;
    const starts = layout.edges
      .filter((e) => /^%[mn]$/.test(e.value) && e.points[0]!.y >= first.y + first.height - 1)
      .map((e) => e.points[0]!.x);
    expect(new Set(starts).size).toBe(2);
    const loads = layout.edges.filter((e) => /^%[mn]$/.test(e.value) && e.kind === 'use');
    const [m, n] = ['%m', '%n'].map((name) => loads.filter((e) => e.value === name).pop()!);
    for (const p of m!.points.slice(0, -2)) expect(isOn(p, n!.points)).toBe(false);
  });

  it('shows a closed loop inside an open one as the op that modifies it (case 25)', async () => {
    const graph = caseGraph(25);
    const state = openRegion(graph, closed(graph), target(opAt(graph, 2)));
    expect(modifiersOf(graphModel(graph, state))).toEqual(['3: %m']);
  });
});

describe('changeStub', () => {
  it('goes straight down from the op, room for its arrowhead', () => {
    const out = changeStub({ x: 40, y: 100 }, [{ x: 40, y: 160 }]);
    expect(out[0]).toEqual({ x: 40, y: 100 });
    expect(out[1]!.x).toBe(40);
    expect(out[1]!.y - 100).toBeGreaterThan(ARROWHEAD);
    expect(out[1]!.y).toBeLessThan(160);
  });

  it('stops where the first of its lines turns', () => {
    const out = changeStub({ x: 40, y: 100 }, [
      { x: 40, y: 160 },
      { x: 40, y: 110 },
    ]);
    expect(out[1]).toEqual({ x: 40, y: 110 });
  });

  it('keeps its length when a line starts off to the side', () => {
    const out = changeStub({ x: 40, y: 100 }, [{ x: 90, y: 100 }]);
    expect(out[1]!.y - 100).toBeGreaterThan(ARROWHEAD);
  });
});
