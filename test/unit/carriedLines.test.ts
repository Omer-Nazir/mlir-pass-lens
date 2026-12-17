import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import { hideNodes, wholeGraph } from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { opsWithBody } from '../../src/core/nav/regions';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { arrowEnds } from '../../src/webview/arrowEnds';
import { layoutGraph } from '../../src/webview/layout';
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
      let met = 0;
      for (const i of carried) {
        expect(arrows[i]).toBe(true);
        // Where the start value's line runs on into the region as the argument's.
        const edge = layout.edges[i]!;
        const start = layout.edges.find((e) => e.kind === 'binding' && e.target === edge.target);
        if (!start) continue;
        expect(edge.points.at(-1)).toEqual(start.points.at(-1));
        met++;
      }
      // All but the while's do argument, which has no start value.
      expect(met).toBe(4);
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
