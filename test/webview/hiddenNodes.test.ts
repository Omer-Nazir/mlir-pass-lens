import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandProducers, hideNode, targetAt } from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { neighbourhood } from '../../src/core/nav/selection';
import { buildGraph } from '../../src/core/ssa/graph';
import { layoutGraph } from '../../src/webview/layout';
import { paint } from '../../src/webview/paint';
import { arrowMarkers, drawScene, SVG_NS } from '../../src/webview/scene';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };

const TEXT = [
  'func.func @f(%a: f32, %b: f32) -> f32 {',
  '  %0 = arith.addf %a, %a : f32',
  '  %1 = arith.negf %b : f32',
  '  %2 = arith.mulf %0, %1 : f32',
  '  %3 = arith.subf %2, %0 : f32',
  '  %4 = arith.addf %3, %3 : f32',
  '  return %4 : f32',
  '}',
];

describe('a hidden node the graph shows', () => {
  it('is faded with its lines, whatever the colours are about', async () => {
    const graph = buildGraph(TEXT.join('\n'));
    const at = (line: number) => targetAt(graph, line, 2)!;
    const focused = initialState(graph, focusAt(graph, 4, 2));
    const state = hideNode(graph, expandProducers(graph, focused, at(3)), at(3));
    const model = graphModel(graph, state, undefined, true);
    const layout = await layoutGraph(
      model,
      (node, loopVariable) => nodeSize(node, metrics, loopVariable),
      new ELK(),
      (node, names, loose) => regionFrame(node, metrics, names, loose),
      (name) => junctionNameSize(name, metrics),
    );
    const svg = document.createElementNS(SVG_NS, 'svg');
    const defs = document.createElementNS(SVG_NS, 'defs');
    defs.append(...arrowMarkers());
    const layer = document.createElementNS(SVG_NS, 'g');
    svg.append(defs, layer);
    drawScene(layer, model, layout, metrics);

    const hidden = nodeKey(at(3).node);
    const focus = nodeKey(at(4).node);
    for (const selected of [undefined, focus]) {
      const hood = neighbourhood(
        model.nodes,
        model.edges,
        { id: selected, direct: false },
        layout.edges,
      );
      paint(layer, hood, 'dark', new Set([hidden]));
      const faded = [...layer.querySelectorAll<SVGGElement>('.node.faded')].map(
        (n) => n.dataset['id'],
      );
      expect(faded).toEqual([hidden]);
      const edges = [...layer.querySelectorAll<SVGPathElement>('.edge[data-index]')];
      const out = edges.filter((e) => e.dataset['source'] === hidden);
      expect(out.length).toBeGreaterThan(0);
      for (const edge of edges)
        expect(edge.classList.contains('faded')).toBe(
          edge.dataset['source'] === hidden || edge.dataset['target'] === hidden,
        );
    }
  });
});
