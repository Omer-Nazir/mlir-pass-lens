import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import { hideNodes, wholeGraph } from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { opsWithBody } from '../../src/core/nav/regions';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { arrowEnds } from '../../src/webview/arrowEnds';
import { isNear } from '../../src/webview/branches';
import { type Box, type Layout, layoutGraph, type Point } from '../../src/webview/layout';
import { fixtureBytes } from './fixture';

function load(fixture: string): SsaGraph {
  return buildGraph(new TextDecoder().decode(fixtureBytes(fixture)));
}
/** The whole graph without a focus, every region expanded. */
function expanded(graph: SsaGraph): NavState {
  const whole = wholeGraph(graph, initialState(graph, undefined));
  const opened = new Map(opsWithBody(graph).map((op) => [nodeKey({ kind: 'op', op }), op]));
  return { ...whole, opened };
}
/** Each edge as `kind source -> target value`, by the nodes' labels. */
function lines(model: GraphModel): string[] {
  const label = (id: string) => model.nodes.find((n) => n.id === id)?.label ?? id;
  return model.edges.map((e) => `${e.kind} ${label(e.source)} -> ${label(e.target)} ${e.value}`);
}
async function placed(model: GraphModel) {
  return layoutGraph(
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
}

describe('the lines into and out of regions', () => {
  const loop = load('nav/loop.mlir');

  it('bind start values to the arguments and carry the rest round the loop', () => {
    const into = lines(graphModel(loop, expanded(loop))).filter((l) =>
      / -> %(acc|sum|a|v|u) /.test(l),
    );
    expect(into).toEqual([
      'binding %init -> %acc %init',
      'carry scf.yield -> %acc %next',
      'binding %zero = arith.constant -> %sum %zero',
      'carry scf.yield -> %sum %s',
      'binding %m = arith.mulf -> %a %m',
      'carry scf.yield -> %a %q',
      'binding %out = arith.addf -> %v %out',
      'carry scf.yield -> %v %d',
      'carry scf.condition -> %u %v',
    ]);
  });

  it('leave a loop as an exit, not as a carried value', () => {
    const out = lines(graphModel(loop, expanded(loop))).filter((l) => l.startsWith('exit '));
    expect(out).toEqual([
      'exit scf.yield -> %in = scf.for %in',
      'exit scf.yield -> %r:2 = scf.for %r#0',
      'exit scf.yield -> %r:2 = scf.for %r#1',
      'exit scf.condition -> %w = scf.while %w',
    ]);
  });

  it('carry from the op that makes the value when the terminator is hidden', () => {
    const state = expanded(loop);
    const yields = loop.structure.ops.filter((op) => op.name === 'scf.yield');
    const hidden = hideNodes(
      loop,
      state,
      yields.map((op) => ({ kind: 'op', op })),
    );
    const carried = lines(graphModel(loop, hidden)).filter((l) => l.startsWith('carry '));
    expect(carried).toEqual([
      'carry %next = arith.addf -> %acc %next',
      'carry %s = arith.addf -> %sum %s',
      'carry %q = arith.addf -> %a %q',
      'carry %d = arith.mulf -> %v %d',
      'carry scf.condition -> %u %v',
    ]);
  });

  it('bind a linalg.generic’s ins and outs, and leave it as an exit', () => {
    const generic = load('nav/generic.mlir');
    const all = lines(graphModel(generic, expanded(generic)));
    expect(all.filter((l) => !l.startsWith('use ') && !l.startsWith('capture '))).toEqual([
      'binding %x = arith.negf -> %in %x',
      'binding %b -> %out %b',
      'exit linalg.yield -> %y = linalg.generic %y',
    ]);
  });
});

const yields = (graph: SsaGraph, state: NavState): NavState =>
  hideNodes(
    graph,
    state,
    graph.structure.ops.filter((op) => op.name === 'scf.yield').map((op) => ({ kind: 'op', op })),
  );

/** Whether `p` is on one of the straight runs of `points`. */
function onPath(points: readonly Point[], p: Point): boolean {
  const between = (v: number, a: number, b: number) =>
    v >= Math.min(a, b) - 0.5 && v <= Math.max(a, b) + 0.5;
  return points.some((a, i) => {
    const b = points[i + 1];
    return b !== undefined && between(p.x, a.x, b.x) && between(p.y, a.y, b.y);
  });
}

function isIn(p: Point, box: Box): boolean {
  return (
    p.x >= box.x - 0.5 &&
    p.x <= box.x + box.width + 0.5 &&
    p.y >= box.y - 0.5 &&
    p.y <= box.y + box.height + 0.5
  );
}

/** The lines a for loop carries round, each with its loop's box and the argument's lines inside. */
function forLoopCarries(model: GraphModel, layout: Layout) {
  const node = (id: string) => model.nodes.find((n) => n.id === id)!;
  return layout.edges.flatMap((edge, index) => {
    const argument = node(edge.target);
    const loop = argument.box === undefined ? undefined : node(argument.box);
    if (edge.kind !== 'carry' || !loop?.label.includes('scf.for')) return [];
    const box = layout.boxes.get(loop.id)!;
    const uses = layout.edges.filter((e) => e.source === edge.target);
    return [{ edge, index, box, uses, name: argument.label }];
  });
}

describe('the line a for loop carries round', () => {
  const loop = load('nav/loop.mlir');
  const states = { shown: expanded(loop), hidden: yields(loop, expanded(loop)) };

  for (const [terminators, state] of Object.entries(states))
    it(`stays inside its loop's box, with the yields ${terminators}`, async () => {
      const model = graphModel(loop, state);
      const carries = forLoopCarries(model, await placed(model));
      // Two round the outer loop and one round the inner one, each in its own box.
      expect(carries.map((c) => c.name)).toEqual(['%acc', '%sum', '%a']);
      for (const { edge, box } of carries)
        for (const p of edge.points) expect(isIn(p, box)).toBe(true);
    });

  for (const [terminators, state] of Object.entries(states))
    it(`meets its argument's line under the strip, before that parts to its uses, with the yields ${terminators}`, async () => {
      const model = graphModel(loop, state);
      const layout = await placed(model);
      const arrows = arrowEnds(layout);
      for (const { edge, index, box, uses } of forLoopCarries(model, layout)) {
        const end = edge.points.at(-1)!;
        expect(uses.length).toBeGreaterThan(0);
        // On the line to each use, so above the first: the carried value reaches them all.
        for (const use of uses) {
          expect(onPath(use.points, end)).toBe(true);
          expect(end.y).toBeLessThan(use.points.at(-1)!.y);
        }
        // Under the strip, which ends 24 + 20 below the box's top.
        expect(end.y).toBeGreaterThan(box.y + 24 + 20);
        expect(layout.dots.some((d) => d.edges.includes(index) && isNear(d.at, end))).toBe(true);
        expect(arrows[index]).toBe(true);
      }
    });

  it('shares the yield’s line with the result it also is, then goes up inside', async () => {
    const model = graphModel(loop, expanded(loop));
    const layout = await placed(model);
    const outer = forLoopCarries(model, layout).find((c) => c.name === '%acc')!;
    const exit = layout.edges.findIndex(
      (e) => e.kind === 'exit' && e.source === outer.edge.source && e.value === '%r#0',
    );
    const trunk = layout.trunks.find(
      (t) => t.edges.includes(exit) && t.edges.includes(outer.index),
    )!;
    expect(trunk).toBeDefined();
    const split = trunk.points.at(-1)!;
    expect(
      layout.dots.some(
        (d) => isNear(d.at, split) && d.edges.includes(exit) && d.edges.includes(outer.index),
      ),
    ).toBe(true);
    // One branch leaves through the box's bottom; the other goes up and stays inside.
    const { box } = outer;
    expect(layout.edges[exit]!.points.at(-1)!.y).toBeCloseTo(box.y + box.height);
    expect(isIn(split, box)).toBe(true);
    const up = outer.edge.points.slice(outer.edge.branch);
    expect(Math.min(...up.map((p) => p.y))).toBeLessThan(split.y);
    for (const p of up) expect(isIn(p, box)).toBe(true);
  });

  it('ends at the argument’s name when nothing in the loop uses it', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %s: index) -> f32 {',
        '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {',
        '    %n = arith.mulf %x, %x : f32',
        '    scf.yield %n : f32',
        '  }',
        '  return %r : f32',
        '}',
      ].join('\n'),
    );
    const model = graphModel(graph, expanded(graph));
    const layout = await placed(model);
    const [carried] = forLoopCarries(model, layout);
    expect(carried!.uses).toEqual([]);
    const end = carried!.edge.points.at(-1)!;
    for (const p of carried!.edge.points) expect(isIn(p, carried!.box)).toBe(true);
    expect(end.y).toBeCloseTo(carried!.box.y);
    expect(end.x).toBeCloseTo(
      layout.strips.get(model.nodes.find((n) => n.label === '%r = scf.for')!.id)![0]!.x!,
    );
    expect(arrowEnds(layout)[carried!.index]).toBe(true);
  });

  it('leaves the line from a while loop’s condition as it was: into do’s top', async () => {
    for (const state of Object.values(states)) {
      const model = graphModel(loop, state);
      const layout = await placed(model);
      const node = (id: string) => model.nodes.find((n) => n.id === id)!;
      const into = layout.edges.filter((e) => e.kind === 'carry' && node(e.target).section === 1);
      expect(into.map((e) => node(e.target).label)).toEqual(['%u']);
      const argument = node(into[0]!.target);
      const section = layout.boxes.get(`${argument.box}#${argument.section}`)!;
      expect(into[0]!.open).toBe(false);
      expect(into[0]!.points.at(-1)!.y).toBeCloseTo(section.y);
      for (const p of into[0]!.points) expect(isIn(p, layout.boxes.get(argument.box!)!)).toBe(true);
    }
  });
});

/**
 * The lines a while loop carries back from `do` to the arguments of `before`, each with the
 * loop's box, `before`'s and `do`'s, and the argument's lines inside.
 */
function whileLoopCarries(model: GraphModel, layout: Layout) {
  const node = (id: string) => model.nodes.find((n) => n.id === id)!;
  return layout.edges.flatMap((edge, index) => {
    const argument = node(edge.target);
    if (edge.kind !== 'carry' || argument.section !== 0 || argument.box === undefined) return [];
    const box = layout.boxes.get(argument.box)!;
    const before = layout.boxes.get(`${argument.box}#0`)!;
    const after = layout.boxes.get(`${argument.box}#1`)!;
    const uses = layout.edges.filter((e) => e.source === edge.target);
    return [{ edge, index, box, before, after, uses, name: argument.label }];
  });
}

/** Checks a line carried back into `before`: it meets the argument's line under the strip, inside the loop. */
function meetsUnderTheStrip(layout: Layout, carry: ReturnType<typeof whileLoopCarries>[number]) {
  const { edge, index, box, before, uses } = carry;
  for (const p of edge.points) expect(isIn(p, box)).toBe(true);
  // Never over `before`'s top or through its strip, which ends 24 + 20 below the section's top.
  const strip = before.y + 24 + 20;
  expect(Math.min(...edge.points.map((p) => p.y))).toBeGreaterThan(strip);
  const end = edge.points.at(-1)!;
  expect(isIn(end, before)).toBe(true);
  expect(uses.length).toBeGreaterThan(0);
  // On the line to each use, so above the first: the carried value reaches them all.
  for (const use of uses) {
    expect(onPath(use.points, end)).toBe(true);
    expect(end.y).toBeLessThan(use.points.at(-1)!.y);
  }
  expect(edge.open).toBe(true);
  expect(layout.dots.some((d) => d.edges.includes(index) && isNear(d.at, end))).toBe(true);
  expect(arrowEnds(layout)[index]).toBe(true);
}

describe('the line a while loop carries back', () => {
  const loop = load('nav/loop.mlir');
  const states = { shown: expanded(loop), hidden: yields(loop, expanded(loop)) };

  for (const [terminators, state] of Object.entries(states))
    it(`meets its argument's line under before's strip, inside the loop, with the yields ${terminators}`, async () => {
      const model = graphModel(loop, state);
      const layout = await placed(model);
      const carries = whileLoopCarries(model, layout);
      expect(carries.map((c) => c.name)).toEqual(['%v']);
      meetsUnderTheStrip(layout, carries[0]!);
    });

  const unchanged = buildGraph(
    [
      'func.func @f(%x: f32, %y: f32, %lim: f32) -> f32 {',
      '  %w:2 = scf.while (%v = %x, %k = %y) : (f32, f32) -> (f32, f32) {',
      '    %c = arith.cmpf olt, %v, %k : f32',
      '    scf.condition(%c) %v, %k : f32, f32',
      '  } do {',
      '  ^bb0(%u: f32, %t: f32):',
      '    %d = arith.mulf %u, %lim : f32',
      '    scf.yield %d, %t : f32, f32',
      '  }',
      '  return %w#0 : f32',
      '}',
    ].join('\n'),
  );
  const kept = { shown: expanded(unchanged), hidden: yields(unchanged, expanded(unchanged)) };
  for (const [terminators, state] of Object.entries(kept))
    it(`does so for an argument carried round unchanged, with the yields ${terminators}`, async () => {
      const model = graphModel(unchanged, state);
      const layout = await placed(model);
      const carries = whileLoopCarries(model, layout);
      expect(carries.map((c) => c.name)).toEqual(['%v', '%k']);
      for (const carry of carries) meetsUnderTheStrip(layout, carry);
    });

  it('starts an argument carried round unchanged on its own line in do', async () => {
    const model = graphModel(unchanged, yields(unchanged, expanded(unchanged)));
    const layout = await placed(model);
    const carry = whileLoopCarries(model, layout).find((c) => c.name === '%k')!;
    const source = model.nodes.find((n) => n.id === carry.edge.source)!;
    expect(source.label).toBe('%t');
    const { points } = carry.edge;
    // From its name in do's strip.
    const name = layout.strips.get(`${source.box}#1`)!.find((n) => n.id === source.id)!;
    expect(points[0]!.y).toBeCloseTo(carry.after.y);
    expect(points[0]!.x).toBeCloseTo(name.x!);
    // Down inside do and out of its bottom, not round its top.
    expect(points[1]!.y).toBeGreaterThan(points[0]!.y);
    const out = points.findIndex((p) => !isIn(p, carry.after));
    expect(out).toBeGreaterThan(0);
    expect(points[out]!.y).toBeGreaterThan(carry.after.y + carry.after.height);
  });

  it('ends at the argument’s name when nothing in before uses it', async () => {
    const graph = buildGraph(
      [
        'func.func @f(%x: f32, %y: f32, %lim: f32) -> f32 {',
        '  %w = scf.while (%v = %x, %n = %y) : (f32, f32) -> f32 {',
        '    %c = arith.cmpf olt, %v, %lim : f32',
        '    scf.condition(%c) %v : f32',
        '  } do {',
        '  ^bb0(%u: f32):',
        '    %d = arith.mulf %u, %lim : f32',
        '    scf.yield %d, %u : f32, f32',
        '  }',
        '  return %w : f32',
        '}',
      ].join('\n'),
    );
    for (const state of [expanded(graph), yields(graph, expanded(graph))]) {
      const model = graphModel(graph, state);
      const layout = await placed(model);
      const carries = whileLoopCarries(model, layout);
      expect(carries.map((c) => c.name)).toEqual(['%v', '%n']);
      meetsUnderTheStrip(layout, carries[0]!);
      const unused = carries[1]!;
      expect(unused.uses).toEqual([]);
      for (const p of unused.edge.points) expect(isIn(p, unused.box)).toBe(true);
      const end = unused.edge.points.at(-1)!;
      expect(end.y).toBeCloseTo(unused.before.y);
      const section = `${model.nodes.find((n) => n.id === unused.edge.target)!.box}#0`;
      const name = layout.strips.get(section)!.find((n) => n.id === unused.edge.target)!;
      expect(end.x).toBeCloseTo(name.x!);
      expect(arrowEnds(layout)[unused.index]).toBe(true);
    }
  });
});

describe('arrowEnds', () => {
  it('ends a carried line in an arrowhead where it meets the argument’s line', async () => {
    const loop = load('nav/loop.mlir');
    for (const state of [
      expanded(loop),
      hideNodes(
        loop,
        expanded(loop),
        loop.structure.ops
          .filter((op) => op.name === 'scf.yield')
          .map((op) => ({ kind: 'op', op })),
      ),
    ]) {
      const layout = await placed(graphModel(loop, state));
      const arrows = arrowEnds(layout);
      const carried = layout.edges.flatMap((e, i) => (e.kind === 'carry' ? [i] : []));
      expect(carried).toHaveLength(5);
      for (const i of carried) expect(arrows[i]).toBe(true);
    }
  });

  it('gives no arrowhead to an operand’s line into an argument used inside', async () => {
    const loop = load('nav/loop.mlir');
    const layout = await placed(graphModel(loop, expanded(loop)));
    const used = new Set(
      [...layout.strips.values()].flat().flatMap((name) => (name.used ? [name.id] : [])),
    );
    const arrows = arrowEnds(layout);
    const bound = layout.edges.flatMap((e, i) =>
      e.kind === 'binding' && used.has(e.target) ? [i] : [],
    );
    expect(bound).toHaveLength(4);
    for (const i of bound) expect(arrows[i]).toBe(false);
  });
});
