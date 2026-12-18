import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandRegions, openRegion, wholeGraph } from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import {
  type Box,
  type Layout,
  layoutGraph,
  type PlacedEdge,
  type Point,
} from '../../src/webview/layout';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';
import { caseGraph } from './memrefCases';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };

async function drawn(graph: SsaGraph, state: NavState) {
  const model = graphModel(graph, state);
  const layout = await layoutGraph(
    model,
    (node, loopVariable) => nodeSize(node, metrics, loopVariable),
    new ELK(),
    (node, names, loose) => regionFrame(node, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
  );
  const id = (label: string) => model.nodes.find((n) => n.label === label)!.id;
  const edge = (source: string, target: string, value?: string): PlacedEdge =>
    layout.edges.find(
      (e) =>
        e.source === id(source) &&
        e.target === id(target) &&
        (value === undefined || e.value === value),
    )!;
  return { model, layout, id, edge };
}

const whole = (graph: SsaGraph): NavState => wholeGraph(graph, initialState(graph, undefined));
const target = (graph: SsaGraph, line: number) => ({
  node: focusAt(graph, line, 0)!.node,
  value: undefined,
  operand: undefined,
});
const loopGraph = () => buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));
/** The loop fixture's function open, with the loops in it closed or open. */
const loopState = (graph: SsaGraph, open: boolean): NavState =>
  open
    ? expandRegions(graph, whole(graph), 'all')
    : openRegion(graph, whole(graph), target(graph, 0));

/** Where the lines of each value start, by `node: value`, memory edges left out. */
function startsOf(layout: Layout): Map<string, Point[]> {
  const starts = new Map<string, Point[]>();
  for (const e of layout.edges) {
    if (e.kind === 'memory') continue;
    const key = `${e.source}: ${e.operand ?? e.as ?? e.value}`;
    const at = e.points[0]!;
    const known = starts.get(key) ?? [];
    if (!known.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 0.5)) known.push(at);
    starts.set(key, known);
  }
  return starts;
}

const namesOf = (layout: Layout, source: string): string[] =>
  layout.labels
    .filter((l) => l.edges.every((i) => layout.edges[i]!.source === source))
    .map((l) => l.text);

describe('the lines out of an op', () => {
  it('are one for a result used twice, which branches at a dot', async () => {
    const graph = loopGraph();
    const { layout, id, edge } = await drawn(graph, loopState(graph, true));
    const next = '%next = arith.addf';
    const uses = layout.edges.filter((e) => e.source === id(next));
    expect(uses).toHaveLength(2);
    expect(uses[0]!.points[0]).toEqual(uses[1]!.points[0]);
    const indices = uses.map((e) => layout.edges.indexOf(e));
    const dots = layout.dots.filter((d) => d.edges.join() === indices.join());
    expect(dots).toHaveLength(1);
    expect(dots[0]!.modified).toBe(false);
    // Below the op; the part above it is drawn once, for both.
    const box = layout.boxes.get(id(next))!;
    expect(dots[0]!.at.y).toBeGreaterThan(box.y + box.height);
    const trunks = layout.trunks.filter((t) => t.edges.join() === indices.join());
    expect(trunks).toHaveLength(1);
    expect(trunks[0]!.points.at(-1)).toEqual(dots[0]!.at);
    for (const use of uses) expect(use.points[use.branch]).toEqual(dots[0]!.at);
    // An op with one result doesn't name it.
    expect(namesOf(layout, id(next))).toEqual([]);
    expect(edge(next, '%s = arith.addf')).toBeDefined();
  });

  it.each([
    ['closed', false],
    ['open', true],
  ])('are one for each result of a %s loop, with its name', async (_, open) => {
    const graph = loopGraph();
    const { layout, id, edge } = await drawn(graph, loopState(graph, open));
    const loop = id('%r:2 = scf.for');
    expect(namesOf(layout, loop).sort()).toEqual(['%r#0', '%r#1']);
    const box = layout.boxes.get(loop)!;
    const starts = ['%r#0', '%r#1'].map((value) => {
      const [start] = edge('%r:2 = scf.for', '%out = arith.addf', value).points;
      expect(start!.y).toBeCloseTo(box.y + box.height, 0);
      // Its name is right of its line, below the op.
      const label = layout.labels.find((l) => l.text === value)!.box;
      expect(label.x).toBeGreaterThanOrEqual(start!.x);
      expect(label.x).toBeLessThan(start!.x + 8);
      expect(label.y).toBeGreaterThanOrEqual(start!.y - 0.5);
      return start!.x;
    });
    expect(Math.abs(starts[0]! - starts[1]!)).toBeGreaterThanOrEqual(metrics.measure('%r#0'));
  });

  const SEVERAL = buildGraph(
    [
      'func.func @f(%a: f32) -> f32 {', // 0
      '  %r:4 = "x.split"(%a) : (f32) -> (f32, f32, f32, f32)', // 1
      '  %0 = arith.negf %r#2 : f32', // 2
      '  %1 = arith.addf %r#0, %0 : f32', // 3
      '  %2 = arith.mulf %r#2, %1 : f32', // 4
      '  %b, %c = "x.two"(%2, %r#3) : (f32, f32) -> (f32, f32)', // 5
      '  return %b : f32', // 6
      '}', // 7
    ].join('\n'),
  );

  it('are only for the results something in the graph uses, in their order', async () => {
    const { layout, id } = await drawn(SEVERAL, whole(SEVERAL));
    const split = id('%r:4 = x.split');
    const labels = layout.labels
      .filter((l) => layout.edges[l.edges[0]!]!.source === split)
      .sort((a, b) => a.box.x - b.box.x);
    expect(labels.map((l) => l.text)).toEqual(['%r#0', '%r#2', '%r#3']);
    // No name reaches the next one's line.
    labels.slice(1).forEach((l, i) => {
      const { x, width } = labels[i]!.box;
      expect(l.box.x).toBeGreaterThanOrEqual(x + width - 10);
    });
    // Results written out are named by their own names, also when only one is used.
    expect(namesOf(layout, id('%b, %c = x.two'))).toEqual(['%b']);
  });

  it('start at one place for each value, and no two values share one', async () => {
    const states = [
      [loopGraph(), loopState],
      [SEVERAL, whole],
    ] as const;
    for (const [graph, state] of states)
      for (const open of [false, true]) {
        const { layout } = await drawn(graph, state(graph, open));
        const all = [...startsOf(layout)].map(([key, starts]) => {
          expect(starts, key).toHaveLength(1);
          return `${starts[0]!.x} ${starts[0]!.y}`;
        });
        expect(new Set(all).size).toBe(all.length);
      }
  });

  it('go into an open box as two for two results used in it', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%a: f32) -> f32 {', // 0
        '  %r:2 = "x.split"(%a) : (f32) -> (f32, f32)', // 1
        '  %0 = flow.dispatch.region -> (f32) {', // 2
        '    %1 = arith.addf %r#0, %r#1 : f32', // 3
        '    flow.return %1 : f32', // 4
        '  }', // 5
        '  return %0 : f32', // 6
        '}', // 7
      ].join('\n'),
    );
    const { layout, id, edge } = await drawn(graph, expandRegions(graph, whole(graph), 'all'));
    const top = layout.boxes.get(id('%0 = flow.dispatch.region'))!.y;
    const crossings = ['%r#0', '%r#1'].map(
      (value) =>
        edge('%r:2 = x.split', '%1 = arith.addf', value).points.find(
          (p) => Math.abs(p.y - top) < 0.5,
        )!.x,
    );
    expect(Math.abs(crossings[0]! - crossings[1]!)).toBeGreaterThan(5);
  });

  it('name the results of a loop that also modifies a memref, clear of its name', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%m: memref<8xf32>, %v: f32, %lb: index, %ub: index, %st: index) -> f32 {', // 0
        '  %r:2 = scf.for %k = %lb to %ub step %st iter_args(%a = %v, %b = %v) -> (f32, f32) {', // 1
        '    memref.store %a, %m[%k] : memref<8xf32>', // 2
        '    scf.yield %b, %a : f32, f32', // 3
        '  }', // 4
        '  %x = memref.load %m[%lb] : memref<8xf32>', // 5
        '  %0 = arith.addf %r#1, %x : f32', // 6
        '  %1 = arith.addf %r#1, %r#0 : f32', // 7
        '  %2 = arith.addf %1, %0 : f32', // 8
        '  return %2 : f32', // 9
        '}', // 10
      ].join('\n'),
      { memory: true },
    );
    const { layout, id, edge } = await drawn(
      graph,
      openRegion(graph, whole(graph), target(graph, 0)),
    );
    const loop = '%r:2 = scf.for';
    expect(namesOf(layout, id(loop)).sort()).toEqual(['%r#0', '%r#1']);
    const [detour] = layout.detours;
    expect(detour!.name).toBe('%m');
    // Each name beside its own line, none over another.
    const { label } = detour!;
    const { width, height } = junctionNameSize('%m', metrics);
    const boxes = [
      ...['%r#0', '%r#1'].map((name) => layout.labels.find((l) => l.text === name)!.box),
      { x: label.x, y: label.y - height / 2, width, height },
    ];
    const overlap = (a: Box, b: Box) =>
      a.x < b.x + b.width - 0.5 &&
      b.x < a.x + a.width - 0.5 &&
      a.y < b.y + b.height - 0.5 &&
      b.y < a.y + a.height - 0.5;
    for (const [k, a] of boxes.entries())
      for (const b of boxes.slice(k + 1)) expect(overlap(a, b)).toBe(false);
    // %r#1 is used twice: one line, with a dot.
    const uses = ['%0', '%1'].map((user) => edge(loop, `${user} = arith.addf`, '%r#1'));
    expect(uses[0]!.points[0]).toEqual(uses[1]!.points[0]);
    expect(uses[0]!.points[uses[0]!.branch]).toEqual(uses[1]!.points[uses[1]!.branch]);
  });

  it('leave a change to a memref as a line of its own', async () => {
    const graph = caseGraph(26);
    const { layout } = await drawn(graph, openRegion(graph, whole(graph), target(graph, 0)));
    const index = layout.edges.findIndex((e) => e.kind === 'memory');
    expect(layout.edges[index]).toMatchObject({ as: '%0', branch: 0 });
    expect(layout.trunks.some((t) => t.edges.includes(index))).toBe(false);
    // It starts at a dot of its own colour on the result's line.
    expect(layout.dots.find((d) => d.edges.includes(index))).toMatchObject({
      modified: true,
      at: layout.edges[index]!.points[0],
    });
  });
});
