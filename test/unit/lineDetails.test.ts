import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { openRegion, wholeGraph } from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { layoutGraph } from '../../src/webview/layout';
import { lineDetails } from '../../src/webview/lineDetails';
import {
  lineName,
  lineOfName,
  pickLine,
  pickOn,
  togglePick,
  unionOf,
} from '../../src/webview/pickedLine';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';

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
  /** The index of the edge from one node to another, carrying `value` if given. */
  const edge = (source: string, target: string, value?: string): number =>
    layout.edges.findIndex(
      (e) =>
        e.source === id(source) &&
        e.target === id(target) &&
        (value === undefined || e.value === value),
    );
  const box = (edges: Iterable<number>) =>
    lineDetails(model, layout, edges)
      .map((row) => row.text)
      .join('\n');
  return { model, layout, id, edge, box };
}

const fixture = (name: string) => buildGraph(new TextDecoder().decode(fixtureBytes(name)));
const whole = (graph: SsaGraph): NavState => wholeGraph(graph, initialState(graph, undefined));
/** The loop fixture, whole, with `%r`'s loop expanded. */
function loopOpen(graph: SsaGraph): NavState {
  const node = focusAt(graph, 2, 2)!.node;
  return openRegion(graph, whole(graph), { node, value: undefined, operand: undefined });
}

describe('the name of a drawn line', () => {
  it('reads back as the line it names', () => {
    expect(lineOfName(lineName({ edge: 3 }))).toEqual({ edge: 3 });
    expect(lineOfName(lineName({ trunk: 12 }))).toEqual({ trunk: 12 });
  });

  it('is nothing for other text', () => {
    for (const text of [undefined, '', 'e', 'x3', 'e-1', 'e3 ', 't1.5'])
      expect(lineOfName(text)).toBeUndefined();
  });
});

describe('a double-clicked line', () => {
  it('names the result each of two lines between the same ops carries', async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout, id, edge, box } = await drawn(graph, whole(graph));
    const first = edge('%r:2 = scf.for', '%out = arith.addf', '%r#0');
    const second = edge('%r:2 = scf.for', '%out = arith.addf', '%r#1');
    expect(box([first])).toBe('%r:2 = scf.for\n  ↓ %r#0\n%out = arith.addf');
    expect(box([second])).toBe('%r:2 = scf.for\n  ↓ %r#1\n%out = arith.addf');
    const picked = pickLine(layout, { edge: first })!;
    expect([...picked.edges]).toEqual([first]);
    expect([...picked.ends].sort()).toEqual([id('%r:2 = scf.for'), id('%out = arith.addf')].sort());
  });

  it('into an open loop, names the argument the value is bound to', async () => {
    const graph = fixture('nav/loop.mlir');
    const { edge, box } = await drawn(graph, loopOpen(graph));
    expect(box([edge('%zero = arith.constant', '%sum')])).toBe(
      ['%zero = arith.constant', '  ↓ %zero', '%sum', 'argument of %r:2 = scf.for'].join('\n'),
    );
  });

  it('on the part a yield passes on two ways, names both, and the branch only its own', async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout, id, edge, box } = await drawn(graph, loopOpen(graph));
    const back = edge('scf.yield', '%acc');
    const out = edge('scf.yield', '%r:2 = scf.for', '%r#0');
    const trunk = layout.trunks.findIndex(
      (t) => [...t.edges].sort().join() === [back, out].sort().join(),
    );
    expect(trunk).not.toBe(-1);
    const shared = pickLine(layout, { trunk })!;
    expect([...shared.edges].sort()).toEqual([back, out].sort());
    expect(box(shared.edges)).toBe(
      [
        'scf.yield',
        '  ↓ %next',
        '%acc',
        'argument of %r:2 = scf.for, next iteration',
        '%r#0',
        'result of %r:2 = scf.for',
      ].join('\n'),
    );
    expect([...shared.ends].sort()).toEqual(
      [id('scf.yield'), id('%acc'), id('%r:2 = scf.for')].sort(),
    );
    const branch = pickLine(layout, { edge: back })!;
    expect([...branch.edges]).toEqual([back]);
    expect(box(branch.edges)).toBe(
      ['scf.yield', '  ↓ %next', '%acc', 'argument of %r:2 = scf.for, next iteration'].join('\n'),
    );
  });

  it("into a loop's start, names the loop and joins its variable", async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout, id, edge, box } = await drawn(graph, loopOpen(graph));
    const start = layout.edges.findIndex(
      (e) => e.target === id('%r:2 = scf.for') && e.bound?.role === 'start',
    );
    expect(box([start])).toBe(
      ['%lb', 'argument of func.func', '  ↓ %lb', '%r:2 = scf.for', 'as its start'].join('\n'),
    );
    expect(pickLine(layout, { edge: start })!.ends).toContain(id('%i'));
    expect(edge('%lb', '%r:2 = scf.for')).toBe(start);
  });

  it('through memory, names the op that changed the buffer and the op that reads it', async () => {
    const graph = fixture('nav/memory.mlir');
    const { layout, box } = await drawn(graph, whole(graph));
    const change = layout.edges.findIndex((e) => e.kind === 'memory');
    expect(box([change])).toBe(
      ['linalg.fill', '  ↓ %buf, modified as %a', 'memref.copy'].join('\n'),
    );
  });

  it('is nothing the layout lacks', async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout } = await drawn(graph, whole(graph));
    expect(pickLine(layout, { edge: layout.edges.length })).toBeUndefined();
    expect(pickLine(layout, { trunk: layout.trunks.length })).toBeUndefined();
  });
});

describe('several double-clicked lines', () => {
  it('adds each new line, and lets go of a picked one double-clicked again', async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout, edge } = await drawn(graph, whole(graph));
    const first = edge('%r:2 = scf.for', '%out = arith.addf', '%r#0');
    const second = edge('%r:2 = scf.for', '%out = arith.addf', '%r#1');
    const one = togglePick(layout, [], { edge: first });
    const two = togglePick(layout, one, { edge: second });
    expect(two.map((p) => p.ref)).toEqual([{ edge: first }, { edge: second }]);
    expect([...unionOf(two)!.edges].sort()).toEqual([first, second].sort());
    // The one left is the same pick, so what its box says is kept.
    const left = togglePick(layout, two, { edge: first });
    expect(left).toEqual([two[1]]);
    expect(left[0]).toBe(two[1]);
    expect(unionOf(togglePick(layout, left, { edge: second }))).toBeUndefined();
  });

  it('changes nothing for a line the layout lacks', async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout, edge } = await drawn(graph, whole(graph));
    const picks = togglePick(layout, [], {
      edge: edge('%r:2 = scf.for', '%out = arith.addf', '%r#0'),
    });
    expect(togglePick(layout, picks, { edge: layout.edges.length })).toEqual(picks);
  });

  it('gives the box of the line under the pointer, or of the first picked line it is part of', async () => {
    const graph = fixture('nav/loop.mlir');
    const { layout, edge } = await drawn(graph, loopOpen(graph));
    const back = edge('scf.yield', '%acc');
    const out = edge('scf.yield', '%r:2 = scf.for', '%r#0');
    const trunk = layout.trunks.findIndex(
      (t) => [...t.edges].sort().join() === [back, out].sort().join(),
    );
    const picks = togglePick(layout, togglePick(layout, [], { edge: back }), { edge: out });
    expect(pickOn(layout, picks, { edge: out })).toBe(picks[1]);
    // The part both branches share: the branch double-clicked first.
    expect(pickOn(layout, picks, { trunk })).toBe(picks[0]);
    const other = layout.edges.findIndex((_, i) => i !== back && i !== out);
    expect(pickOn(layout, picks, { edge: other })).toBeUndefined();
  });
});
