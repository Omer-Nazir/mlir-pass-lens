import ELK from 'elkjs/lib/elk.bundled.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import { expandRegions, wholeGraph } from '../../src/core/nav/actions';
import { initialState } from '../../src/core/nav/navState';
import { neighbourhood } from '../../src/core/nav/selection';
import { buildGraph } from '../../src/core/ssa/graph';
import { type Layout, layoutGraph } from '../../src/webview/layout';
import { paint } from '../../src/webview/paint';
import { paintLine } from '../../src/webview/paintLine';
import { pickLine } from '../../src/webview/pickedLine';
import { arrowMarkers, drawScene, SVG_NS } from '../../src/webview/scene';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';
import { fixtureBytes } from '../unit/fixture';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const CHANGE_IN = 'url(#arrow-modified)';
const CHANGE_OUT = 'url(#arrow-modified-out)';
const PICKED_IN = 'url(#arrow-picked)';
const PICKED_OUT = 'url(#arrow-picked-out)';

describe('the arrowheads of a memref an op modifies', () => {
  let model: GraphModel;
  let layout: Layout;
  let svg: SVGSVGElement;
  let layer: SVGGElement;
  /** The op on a line of the fixture, counted from 0. */
  const idAt = (line: number) => model.nodes.find((n) => n.line === line && n.kind === 'op')!.id;
  /** The drawn lines of the memrefs into the ops that modify them, by op. */
  const linesIn = () =>
    [...layer.querySelectorAll<SVGPathElement>('.edge[data-index]')].filter((path) => {
      const edge = layout.edges[Number(path.dataset['index'])]!;
      return layout.detours.some((d) => d.node === edge.target && d.name === edge.value);
    });
  const linesOut = () => [...layer.querySelectorAll<SVGPathElement>('.detour')];
  const repaint = (selected?: string) =>
    paint(
      layer,
      neighbourhood(model.nodes, model.edges, { id: selected, direct: false }, layout.edges),
      'dark',
    );

  beforeAll(async () => {
    const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/memory.mlir')));
    const state = expandRegions(graph, wholeGraph(graph, initialState(graph, undefined)), 'all');
    model = graphModel(graph, state);
    layout = await layoutGraph(
      model,
      (node, loopVariable) => nodeSize(node, metrics, loopVariable),
      new ELK(),
      (node, names, loose) => regionFrame(node, metrics, names, loose),
      (name) => junctionNameSize(name, metrics),
    );
  });

  const draw = () => {
    svg = document.createElementNS(SVG_NS, 'svg');
    const defs = document.createElementNS(SVG_NS, 'defs');
    defs.append(...arrowMarkers());
    layer = document.createElementNS(SVG_NS, 'g');
    svg.append(defs, layer);
    drawScene(layer, model, layout, metrics);
    repaint();
  };

  it('ends the line into the op in the change and starts the line out with one pointing out', () => {
    draw();
    // linalg.fill, memref.copy, the loop's vector.transfer_write and memref.store.
    expect(layout.detours.map((d) => d.node).sort()).toEqual(
      [idAt(5), idAt(6), idAt(12), idAt(21)].sort(),
    );
    const into = linesIn();
    expect(new Set(into.map((path) => path.dataset['target']))).toEqual(
      new Set(layout.detours.map((d) => d.node)),
    );
    for (const path of into) {
      expect(path.getAttribute('marker-end')).toBe(CHANGE_IN);
      expect(path.dataset['changes']).toBe('');
    }
    const out = linesOut();
    expect(out).toHaveLength(layout.detours.length);
    for (const path of out) expect(path.getAttribute('marker-start')).toBe(CHANGE_OUT);
    // Another line into those ops keeps its own arrowhead.
    const other = layer.querySelector(`.edge[data-target="${idAt(21)}"]:not([data-changes])`);
    expect(other?.getAttribute('marker-end')).toBe('url(#arrow)');
  });

  it('draws no line round the op and no dot where one would join', () => {
    draw();
    const dots = [...layer.querySelectorAll('circle.junction.modified')].map((dot) => ({
      x: Number(dot.getAttribute('cx')),
      y: Number(dot.getAttribute('cy')),
    }));
    for (const { out } of layout.detours) {
      expect(dots).not.toContainEqual(out[0]);
      expect(dots).not.toContainEqual(out[1]);
    }
    // One straight line out of each op.
    for (const path of linesOut())
      expect(path.getAttribute('d')).toMatch(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/);
  });

  it('has the arrowheads it names, the one out pointing along its line from its start', () => {
    draw();
    const markers = new Map(
      [...svg.querySelectorAll('defs marker')].map((marker) => [`url(#${marker.id})`, marker]),
    );
    for (const path of layer.querySelectorAll('[marker-start], [marker-end]'))
      for (const name of ['marker-start', 'marker-end']) {
        const url = path.getAttribute(name);
        if (url !== null) expect(markers.has(url)).toBe(true);
      }
    for (const url of [CHANGE_OUT, PICKED_OUT]) {
      const marker = markers.get(url)!;
      expect(marker.getAttribute('refX')).toBe('0');
      expect(marker.getAttribute('orient')).toBe('auto');
    }
    expect(markers.get(CHANGE_OUT)!.querySelector('path')!.getAttribute('class')).toContain(
      'modified',
    );
  });

  it('keeps them with the op selected, and after a repaint', () => {
    draw();
    for (const selected of [idAt(21), idAt(12), undefined]) {
      repaint(selected);
      for (const path of linesIn()) expect(path.getAttribute('marker-end')).toBe(CHANGE_IN);
      for (const path of linesOut()) expect(path.getAttribute('marker-start')).toBe(CHANGE_OUT);
    }
    // The selected op's lines are lit, the change's arrowheads still theirs.
    repaint(idAt(21));
    const store = layout.detours.find((d) => d.node === idAt(21))!;
    const out = linesOut().find((path) => path.dataset['edges'] === store.edges.join(' '))!;
    expect(out.classList.contains('linked')).toBe(true);
  });

  it('ends the next iteration’s line in an arrowhead, and draws the memref out of a region solid', () => {
    draw();
    const paths = (index: number) => [
      ...layer.querySelectorAll<SVGPathElement>(`.edge[data-index="${index}"]`),
    ];
    const next = layout.edges.findIndex((e) => e.kind === 'next');
    expect(layout.edges[next]!.open).toBe(true);
    const [line] = paths(next);
    expect(line!.classList.contains('edge-next')).toBe(true);
    expect(line!.getAttribute('marker-end')).toBe('url(#arrow)');
    // %buf out of the loop, and the yield's out of linalg.generic.
    const leaving = layout.edges.flatMap((e, i) => (e.kind === 'leave' ? [i] : []));
    expect(leaving.map((i) => layout.edges[i]!.target).sort()).toEqual([idAt(7), idAt(14)].sort());
    const solid = ['edge-use', 'edge-leave'];
    for (const i of leaving)
      for (const path of paths(i))
        expect(solid.some((kind) => path.classList.contains(kind))).toBe(true);
    for (const trunk of layer.querySelectorAll<SVGPathElement>('.edge[data-edges]')) {
      const of = trunk.dataset['edges']!.split(' ').map(Number);
      if (of.some((i) => leaving.includes(i)))
        expect(solid.some((kind) => trunk.classList.contains(kind))).toBe(true);
    }
  });

  it('gives a picked line the picked arrowheads, and the change its own back when let go', () => {
    draw();
    const store = layout.detours.find((d) => d.node === idAt(21))!;
    const into = linesIn().find((path) => path.dataset['target'] === store.node)!;
    const out = linesOut().find((path) => path.dataset['edges'] === store.edges.join(' '))!;
    const others = linesOut().filter((path) => path !== out);
    // The memref's line into memref.store.
    paintLine(layer, pickLine(layout, { edge: Number(into.dataset['index']) }));
    expect(into.getAttribute('marker-end')).toBe(PICKED_IN);
    expect(out.getAttribute('marker-start')).toBe(CHANGE_OUT);
    // Its line out, through the edge that goes on from it: the line out is picked with it.
    paintLine(layer, pickLine(layout, { edge: store.edges[0]! }));
    expect(out.classList.contains('picked')).toBe(true);
    expect(out.getAttribute('marker-start')).toBe(PICKED_OUT);
    for (const path of others) expect(path.getAttribute('marker-start')).toBe(CHANGE_OUT);
    // Let go: the selection's colours are painted afresh.
    paintLine(layer, undefined);
    repaint();
    expect(into.getAttribute('marker-end')).toBe(CHANGE_IN);
    expect(out.getAttribute('marker-start')).toBe(CHANGE_OUT);
  });
});
